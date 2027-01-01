import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { GlowApp } from '../src/pages/GlowApp';
import { FINGERPRINT_PROMPT, Phone, TEST_PIN } from './device';

/**
 * What the workflow hands the checks (.github/workflows/android.yml):
 * the newest Play build and, when glow-app still keeps one, the build before
 * it; the wallets' words; where wallet B's helper writes how the wallets were
 * set up; and where the report goes.
 */
export const env = {
  apk: process.env.GLOW_APK ?? '',
  apkBefore: process.env.GLOW_APK_BEFORE ?? '',
  wallets: process.env.GLOW_WALLETS ?? '',
  state: process.env.GLOW_ANDROID_STATE ?? '',
  report: process.env.GLOW_ANDROID_REPORT ?? 'android-report',
  version: process.env.GLOW_APP_VERSION ?? '',
};

/** Wallet A's words. Typed into Glow, never printed. */
export function phraseA(): string {
  return JSON.parse(readFileSync(env.wallets, 'utf8')).a.phrase;
}

/** How the wallets' setup went: A's and B's balances once A was funded, or why it failed. */
export async function walletsReady(timeoutMs = 10 * 60_000): Promise<{ a: number; b: number }> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const failed = path.join(env.state, 'failed.txt');
    if (existsSync(failed)) throw new Error(`The wallets could not be set up: ${readFileSync(failed, 'utf8')}`);
    const ready = path.join(env.state, 'ready.json');
    if (existsSync(ready)) return JSON.parse(readFileSync(ready, 'utf8'));
    await new Promise((r) => setTimeout(r, 5_000));
  }
  throw new Error('The wallets were still being set up after 10 minutes.');
}

/** Wallet B, the Breez SDK wallet android/wallets.mjs keeps open on this machine. */
export const walletB = {
  async call<T>(route: string, params: Record<string, string | number> = {}, method = 'GET'): Promise<T> {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const res = await fetch(`http://127.0.0.1:7777${route}?${query}`, { method, signal: AbortSignal.timeout(120_000) });
    const body = await res.json();
    if (!res.ok) throw new Error(`Wallet B: ${body.error}`);
    return body as T;
  },
  invoice: async (sats: number, desc: string) => (await walletB.call<{ invoice: string }>('/invoice', { sats, desc })).invoice,
  address: async () => (await walletB.call<{ address: string }>('/address')).address,
  balance: async () => (await walletB.call<{ sats: number }>('/balance')).sats,
  pay: async (to: string, sats?: number) => walletB.call<{ status: string }>('/pay', sats ? { to, sats } : { to }, 'POST'),
  lnbitsLink: async (min: number, max: number) => (await walletB.call<{ link: string }>('/lnbits', { min, max })).link,
  keyauthLink: async () => (await walletB.call<{ link: string }>('/keyauth')).link,
  mainnetInvoice: async (sats: number) => (await walletB.call<{ invoice: string }>('/mainnet-invoice', { sats })).invoice,
};

/** A small note kept between checks, in the report folder (a failed check restarts the worker). */
export const notes = {
  file: () => path.join(env.report, 'notes.json'),
  read(): Record<string, unknown> {
    try {
      return JSON.parse(readFileSync(notes.file(), 'utf8'));
    } catch {
      return {};
    }
  },
  write(key: string, value: unknown): void {
    mkdirSync(env.report, { recursive: true });
    writeFileSync(notes.file(), JSON.stringify({ ...notes.read(), [key]: value }, null, 2));
  },
};

/** The lock screen's pad: six digit taps. */
export async function enterPin(glow: GlowApp, pin = TEST_PIN, { timeout }: { timeout?: number } = {}): Promise<void> {
  for (const digit of pin) {
    await glow.page.getByRole('button', { name: digit, exact: true }).click({ timeout });
  }
}

export function lockScreen(glow: GlowApp) {
  return glow.page.getByText(/^Enter your PIN to (unlock|continue)$/);
}

/**
 * Glow's lock, over everything: its PIN pad, or, with fingerprint unlock on,
 * only Glow's logo while Android's fingerprint prompt is up.
 */
export function lockLayer(glow: GlowApp) {
  return glow.page.locator('div.fixed.inset-0[class*="z-[100000]"]');
}

/**
 * Opens Glow's lock if it is up, for up to a minute: the finger whenever
 * Android's prompt is up, the PIN whenever the pad takes it (it is greyed out
 * while the fingerprint prompt runs, and for a while after wrong PINs).
 */
export async function unlock(phone: Phone, glow: GlowApp): Promise<void> {
  const layer = lockLayer(glow);
  const pad = lockScreen(glow);
  const key = glow.page.getByRole('button', { name: TEST_PIN[0]!, exact: true });
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    if (!(await layer.isVisible().catch(() => false))) return;
    if (await phone.waitForNative(FINGERPRINT_PROMPT, 1_000)) {
      await phone.adb('emu', 'finger', 'touch', '1');
      await new Promise((r) => setTimeout(r, 2_000));
      continue;
    }
    if ((await pad.isVisible().catch(() => false)) && (await key.isEnabled().catch(() => false))) {
      await enterPin(glow, TEST_PIN, { timeout: 5_000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1_500));
      continue;
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  const showing = (await layer.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 120);
  throw new Error(`Glow's lock did not open in a minute${showing ? ` (it shows: ${showing})` : ''}`);
}

/** From the start screen to Restore from Backup, whichever shape the start screen has. */
export async function openRestore(glow: GlowApp): Promise<void> {
  await glow.landing.waitForReady();
  await glow.landing.restoreWallet.click();
  // With passkeys on offer, the recovery-phrase way leads to Get Started and Restore from Backup first.
  if (!(await glow.restore.phraseInput.isVisible({ timeout: 3_000 }).catch(() => false))) {
    await glow.landing.restoreFromBackup.click();
  }
  await glow.restore.phraseInput.waitFor();
}

/**
 * A wallet opened on mainnet is given a Lightning address on breez.cash, so
 * the workflow blocks breez.cash for the emulator. Checked from the
 * emulator's own shell before any wallet is opened: glow-app.co must resolve
 * (the network is up) and breez.cash must not. Glow's page cannot tell the
 * two apart: its security headers refuse test requests to other sites.
 */
let blockChecked = false;
export async function breezCashBlocked(phone: Phone): Promise<void> {
  if (blockChecked) return;
  const resolves = async (host: string) => {
    const out = await phone.shell(`ping -c1 -W3 ${host} 2>&1`);
    const ip = /PING \S+ \(([\d.]+)\)/.exec(out)?.[1];
    return ip && ip !== '0.0.0.0' ? ip : null;
  };
  let up: string | null = null;
  for (let i = 0; i < 20 && !up; i++) {
    up = await resolves('glow-app.co');
    if (!up) await new Promise((r) => setTimeout(r, 3_000));
  }
  if (!up) throw new Error('The emulator could not look up glow-app.co, so the block on breez.cash could not be checked: no wallet was opened.');
  const cash = await resolves('breez.cash');
  if (cash) throw new Error(`The emulator can reach breez.cash (${cash}), where a wallet opened on mainnet is given a Lightning address: no wallet was opened.`);
  blockChecked = true;
}

/** Brings wallet A back from its words, on whatever network Glow is on. */
export async function restoreA(phone: Phone, glow: GlowApp): Promise<void> {
  await breezCashBlocked(phone);
  await openRestore(glow);
  await glow.restore.phraseInput.fill(phraseA());
  await glow.restore.confirm.click();
  await glow.wallet.balance.waitFor({ timeout: 120_000 });
}

/**
 * Onto regtest. A Glow that was closed starts again on mainnet, and its
 * Settings switches network by reloading the page with the network named in
 * the address: the same reload, done directly.
 */
export async function toRegtest(phone: Phone, { reload = false }: { reload?: boolean } = {}): Promise<GlowApp> {
  const page = await phone.page();
  if (reload || !new URL(page.url()).searchParams.has('network')) {
    await page.goto('https://localhost/?network=regtest', { waitUntil: 'domcontentloaded' });
  }
  const glow = await phone.glow();
  // A reload starts Glow's page afresh, which locks it when a PIN is set.
  await expect(glow.wallet.balance.or(lockScreen(glow)).or(lockLayer(glow)).first()).toBeVisible({ timeout: 120_000 });
  await unlock(phone, glow);
  await glow.wallet.balance.waitFor({ timeout: 60_000 });
  return glow;
}

export async function onRegtest(glow: GlowApp): Promise<boolean> {
  return new URL(glow.page.url()).searchParams.get('network') === 'regtest';
}

/**
 * Where every check starts: Glow open and in front, wallet A on regtest, on
 * the home screen, not locked. Whatever the check before left behind is put
 * right here, so one failure does not take the next checks down with it.
 */
export async function ready(phone: Phone): Promise<GlowApp> {
  // The newest build, whatever a check before left installed (A50 puts an older one on).
  if (!(await phone.installed()) || (env.version && (await phone.version()) !== env.version)) {
    await phone.uninstall();
    await phone.install(env.apk);
  }
  if (!(await phone.pid()) || !(await phone.inFront())) {
    await phone.launch();
    await new Promise((r) => setTimeout(r, 3_000));
  }
  let glow = await phone.glow();
  const signedOut = glow.landing.createWallet;
  const locked = lockScreen(glow).or(lockLayer(glow));
  await expect(signedOut.or(locked).or(glow.wallet.balance).first(), 'Glow opens on its start screen, its lock or the wallet').toBeVisible({ timeout: 120_000 });
  await unlock(phone, glow);
  if (await signedOut.isVisible()) {
    await walletsReady();
    await restoreA(phone, glow);
  }
  glow = await toRegtest(phone);
  // Whatever the check before left open over the wallet (Settings or one of its
  // pages, the scanner) goes with a fresh load of Glow's page.
  const covered = glow.page.getByRole('heading', { level: 1 }).or(glow.page.getByRole('button', { name: 'Pick image from gallery' }));
  if (!(await glow.wallet.sendButton.isVisible()) || (await covered.first().isVisible())) {
    glow = await toRegtest(phone, { reload: true });
  }
  await glow.dismissAnySheet();
  return glow;
}

type Fixtures = { phone: Phone; glow: GlowApp; failurePicture: void };
type WorkerFixtures = { phoneWorker: Phone };

export const test = base.extend<Fixtures, WorkerFixtures>({
  phoneWorker: [
    async ({}, use) => {
      const phone = await Phone.connect();
      await use(phone);
      await phone.close();
    },
    { scope: 'worker' },
  ],
  phone: async ({ phoneWorker }, use) => {
    await use(phoneWorker);
  },
  // Every check but the update's and the restore's starts from ready(); those set up their own Glow.
  glow: async ({ phone }, use) => {
    await use(await ready(phone));
  },
  /**
   * A picture of the screen when a check fails, unless the words of a wallet
   * may be on it: the restore screen and a revealed recovery phrase are never
   * pictured, nor any check tagged @words.
   */
  failurePicture: [
    async ({ phone }, use, testInfo) => {
      await use();
      if (testInfo.status === testInfo.expectedStatus || testInfo.tags.includes('@words')) return;
      const page = await phone.page(5_000).catch(() => null);
      if (page) {
        const words = page.getByTestId('mnemonic-input').or(page.getByText(/^\d{1,2}\.$/));
        if (await words.first().isVisible().catch(() => true)) return;
      }
      const shot = await phone.screenshot().catch(() => null);
      if (shot) await testInfo.attach('screen', { body: shot, contentType: 'image/png' });
      // The page's text as it stood, for the run's live progress.
      const text = page ? await page.locator('body').ariaSnapshot({ timeout: 5_000 }).catch(() => '') : '';
      if (text) await testInfo.attach('screen-text', { body: text, contentType: 'text/plain' });
    },
    { auto: true },
  ],
});

export { expect };

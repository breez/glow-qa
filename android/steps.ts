import type { Locator, Page } from '@playwright/test';
import type { GlowApp } from '../src/pages/GlowApp';
import { topSheet } from '../src/pages/sheet';
import { FINGERPRINT_PROMPT, Phone, TEST_PIN } from './device';
import { enterPin, expect, lockScreen } from './fixtures';
import { decodePng, type Box, type Pixels } from './png';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What Glow last copied, read from the phone's clipboard through the app's own bridge. */
export async function readCopied(page: Page): Promise<string> {
  const value = await page.evaluate(async () => {
    type Read = Promise<{ value?: string }>;
    const cap = (window as unknown as {
      Capacitor?: { Plugins?: { Clipboard?: { read(): Read } }; nativePromise?(plugin: string, method: string, options: object): Read };
    }).Capacitor;
    if (cap?.Plugins?.Clipboard?.read) return (await cap.Plugins.Clipboard.read()).value ?? '';
    if (cap?.nativePromise) return (await cap.nativePromise('Clipboard', 'read', {})).value ?? '';
    return '';
  });
  return value.trim();
}

/** An invoice of the app's own wallet, made on Receive and copied from there. Leaves Receive open. */
export async function ownInvoice(glow: GlowApp, sats: number, description?: string): Promise<string> {
  await glow.openReceive();
  await glow.receive.showAmountPanel.click();
  await glow.receive.amountInput.fill(String(sats));
  if (description !== undefined) await glow.receive.descriptionInput.fill(description);
  await glow.receive.generateInvoice.click();
  await glow.receive.invoiceText.waitFor({ timeout: 60_000 });
  await glow.receive.invoiceText.getByTestId('copy-button').or(glow.receive.copyButton).first().click();
  await expect.poll(() => readCopied(glow.page), { message: 'the invoice is copied', timeout: 10_000 }).toMatch(/^ln/);
  return readCopied(glow.page);
}

/** The amount an invoice asks for, in sats, from its prefix (lnbcrt12340n… is 1 234 sats). */
export function invoiceSats(invoice: string): number | null {
  const m = /^ln(?:bcrt|bc|tb)(\d+)([munp]?)1/i.exec(invoice);
  if (!m) return null;
  const btc = Number(m[1]) * ({ m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, '': 1 } as Record<string, number>)[m[2]!.toLowerCase()]!;
  return Math.round(btc * 1e8);
}

/** Back to Glow's page after Android's own screens, and the page objects on it. */
export async function backToGlow(phone: Phone): Promise<GlowApp> {
  if (!(await phone.inFront())) {
    await phone.launch();
    await sleep(2_000);
  }
  return phone.glow();
}

/** If Glow asks for the PIN, gives it. */
export async function unlockIfAsked(glow: GlowApp, wait = 5_000): Promise<void> {
  const lock = lockScreen(glow);
  if (await lock.isVisible({ timeout: wait }).catch(() => false)) {
    await enterPin(glow);
    await lock.waitFor({ state: 'hidden' });
  }
}

/**
 * Settings → Lock Screen, through its PIN gate when a PIN is set. From the
 * wallet, from Settings, or from Lock Screen itself: the menu button is not
 * in reach while Settings is open.
 */
export async function openLockScreen(glow: GlowApp, { pin = TEST_PIN }: { pin?: string | null } = {}): Promise<void> {
  const create = glow.page.getByRole('button', { name: 'Create PIN' });
  const gate = glow.page.getByText('Enter your PIN to continue');
  const options = glow.page.getByText('Deactivate PIN');
  // Left on its PIN screen (after a mismatch Glow asks for a new PIN again): Android's Back, as a
  // person would, since the PIN screen covers the page's own back button.
  const pinScreen = glow.page.getByText(/^(Choose a PIN|Confirm your PIN)$/);
  for (let i = 0; i < 2 && Phone.current && (await pinScreen.isVisible().catch(() => false)); i++) {
    await Phone.current.key('BACK');
    await sleep(800);
  }
  if (!(await create.or(options).first().isVisible().catch(() => false))) {
    const row = glow.page.getByRole('button', { name: 'Lock Screen', exact: true });
    if (!(await row.isVisible().catch(() => false))) await glow.openSettings();
    await row.click();
  }
  // With fingerprint unlock on, the gate asks with Android's prompt first: the finger passes it.
  const shown = create.or(gate).or(options).first();
  if (!(await shown.waitFor({ timeout: 5_000 }).then(() => true, () => false)) && Phone.current) {
    if (await Phone.current.waitForNative(FINGERPRINT_PROMPT, 10_000)) await Phone.current.adb('emu', 'finger', 'touch', '1');
  }
  await expect(shown).toBeVisible();
  if (pin && (await gate.isVisible())) {
    await enterPin(glow, pin);
    await options.waitFor();
  }
}

export async function pinIsSet(glow: GlowApp): Promise<boolean> {
  await openLockScreen(glow);
  const set = await glow.page.getByText('Deactivate PIN').isVisible();
  await glow.dismissAnySheet();
  await closeSlideIns(glow);
  return set;
}

/** Lock Screen's own pages slide in over Settings: their back buttons, until the wallet shows. */
export async function closeSlideIns(glow: GlowApp): Promise<void> {
  for (let i = 0; i < 4; i++) {
    if (await glow.wallet.sendButton.isVisible().catch(() => false)) {
      const covered = await glow.page.getByRole('heading', { level: 1 }).filter({ hasText: /Settings|Lock Screen|Backup|Fiat Currencies|Language/ }).count();
      if (!covered) return;
    }
    const back = glow.page.getByRole('button', { name: /^(Go back|Close|Back)$/ }).last();
    if (!(await back.isVisible().catch(() => false))) return;
    await back.click();
    await sleep(600);
  }
}

/** Create PIN: the PIN, then the same again. Ends on Lock Screen's options. */
export async function setPin(glow: GlowApp): Promise<void> {
  await openLockScreen(glow);
  if (await glow.page.getByText('Deactivate PIN').isVisible()) return;
  await glow.page.getByRole('button', { name: 'Create PIN' }).click();
  await glow.page.getByText('Choose a PIN').waitFor();
  await enterPin(glow);
  await glow.page.getByText('Confirm your PIN').waitFor();
  await enterPin(glow);
  await glow.page.getByText('Deactivate PIN').waitFor();
}

/** Deactivate PIN, from wherever Glow is. Ends on Lock Screen, offering Create PIN. */
export async function removePin(glow: GlowApp): Promise<void> {
  await openLockScreen(glow);
  const off = glow.page.getByText('Deactivate PIN');
  if (await off.isVisible()) {
    await switchFor(glow.page, 'Deactivate PIN').click();
  }
  await glow.page.getByRole('button', { name: 'Create PIN' }).waitFor();
}

/** The switch in the row that carries this text (Glow's switches have no name of their own). */
export function switchFor(page: Page, label: string | RegExp): Locator {
  return page
    .locator('div')
    .filter({ has: page.getByText(label, { exact: typeof label === 'string' }) })
    .filter({ has: page.getByRole('switch') })
    .last()
    .getByRole('switch');
}

/** Lock Automatically, on Lock Screen's options: 0 is Immediately, else seconds. */
export async function lockAfter(glow: GlowApp, seconds: number): Promise<void> {
  await openLockScreen(glow);
  await glow.page.getByRole('combobox', { name: 'Lock automatically' }).selectOption(String(seconds));
}

/**
 * Whether Glow's page was told it went to the background (Glow's lock on
 * leaving listens for exactly that), from a mark set before leaving.
 */
export async function watchVisibility(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __qaVisibility?: string[] };
    w.__qaVisibility = [];
    document.addEventListener('visibilitychange', () => w.__qaVisibility?.push(document.visibilityState));
  });
}

export async function visibilitySeen(page: Page): Promise<string[] | null> {
  return page.evaluate(() => (window as unknown as { __qaVisibility?: string[] }).__qaVisibility ?? null).catch(() => null);
}

/** Leaves Glow for the home screen, waits, and comes back to it from its icon. */
export async function leaveAndReturn(phone: Phone, seconds: number): Promise<GlowApp> {
  await phone.key('HOME');
  await sleep(seconds * 1_000);
  await phone.launch();
  await sleep(1_500);
  return phone.glow();
}

/**
 * Turns the screen off, waits, and turns it on again, back to Glow: Android's
 * own screen lock (the emulator's PIN, set for the fingerprint) is passed.
 */
export async function screenOffAndBack(phone: Phone, seconds: number): Promise<GlowApp> {
  await phone.shell('input keyevent KEYCODE_SLEEP');
  await sleep(seconds * 1_000);
  await phone.shell('input keyevent KEYCODE_WAKEUP');
  await sleep(1_500);
  if (/mKeyguardShowing=true/.test(await phone.shell('dumpsys activity activities'))) {
    await phone.shell('wm dismiss-keyguard');
    await phone.shell('input keyevent 82');
    await sleep(1_000);
    await phone.shell('input text 1111');
    await phone.key('ENTER');
    await sleep(1_500);
  }
  if (!(await phone.inFront())) await phone.launch();
  await sleep(1_500);
  return phone.glow();
}

/** Closes Glow altogether and opens it again from its icon. */
export async function closeAndReopen(phone: Phone): Promise<GlowApp> {
  await phone.forceStop();
  await sleep(1_000);
  await phone.launch();
  return phone.glow();
}

/** Where a page element sits on the phone's screen, in the screen's own pixels. */
export async function onScreen(phone: Phone, target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (!box) throw new Error('The element is not on screen.');
  const ratio = await target.page().evaluate(() => window.devicePixelRatio);
  const view = await phone.webViewBounds();
  return { x: view.x + box.x * ratio, y: view.y + box.y * ratio, width: box.width * ratio, height: box.height * ratio };
}

export async function screen(phone: Phone): Promise<Pixels> {
  return decodePng(await phone.screenshot());
}

/**
 * A fingerprint the emulator can play, enrolled once per run in Android's
 * settings: the device needs a screen lock first (a PIN of its own, not
 * Glow's). The emulator's finger 1 is then touched on the sensor.
 */
export async function enrollFingerprint(phone: Phone): Promise<void> {
  if ((await phone.shell('dumpsys fingerprint')).match(/"count":\s*[1-9]|count=\s*[1-9]|enrolled[^\n]*[1-9]/i)) return;
  await phone.shell('settings put system screen_off_timeout 2147483647');
  await phone.shell('svc power stayon true');
  await phone.shell('locksettings set-pin 1111').catch(() => '');
  await phone.shell('am start -a android.settings.FINGERPRINT_ENROLL');
  await sleep(3_000);
  // Android asks for the device PIN, then shows its introduction, then asks for touches.
  if (await phone.waitForNative(/PIN/i, 8_000)) {
    await phone.shell('input text 1111');
    await phone.key('ENTER');
    await sleep(2_000);
  }
  for (const step of [/^(I agree|Agree|More|MORE|I AGREE)$/, /^(I agree|Agree|I AGREE)$/, /^(Start|START|Next|NEXT)$/]) {
    const hit = await phone.waitForNative(step, 4_000);
    if (hit) {
      await phone.tap(hit.x, hit.y);
      await sleep(1_500);
    }
  }
  for (let i = 0; i < 20; i++) {
    await phone.adb('emu', 'finger', 'touch', '1');
    await sleep(700);
    if (await phone.waitForNative(/^(Done|DONE)$|Fingerprint added/, 500)) break;
  }
  const done = await phone.waitForNative(/^(Done|DONE)$/, 5_000);
  if (done) await phone.tap(done.x, done.y);
  await phone.key('HOME');
  if (!(await phone.shell('dumpsys fingerprint')).match(/"count":\s*[1-9]|count=\s*[1-9]|enrolled[^\n]*[1-9]/i)) {
    throw new Error('A fingerprint could not be enrolled on the emulator.');
  }
}

export async function touchFinger(phone: Phone): Promise<void> {
  await phone.adb('emu', 'finger', 'touch', '1');
}

/** Android's fingerprint prompt, if it is on screen. */
export async function fingerprintPrompt(phone: Phone, timeout = 10_000) {
  return phone.waitForNative(FINGERPRINT_PROMPT, timeout);
}

/**
 * The scanner's camera picture replaced by a still image. The emulator's
 * camera cannot be aimed at a code: its 3D room does not draw on the test
 * machine. Glow's scanner reads the camera through the page, so the picture
 * is handed over there, until the page loads again.
 */
export async function feedScanner(page: Page, png: Buffer): Promise<void> {
  await page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 720;
      const ctx = canvas.getContext('2d')!;
      const draw = () => {
        // Half the picture's width, in the middle: the scanner reads the middle two thirds, and a
        // code that fills them leaves its reader no white margin to find the code's edges by.
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 720, 720);
        ctx.drawImage(image, 180, 180, 360, 360);
      };
      draw();
      const timer = setInterval(draw, 100);
      const stream = canvas.captureStream(10);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => clearInterval(timer));
      return stream;
    };
    // The scanner reads with the browser's own code reader when there is one; on the emulator that
    // reader depends on a Google Play services part that is there in some runs and not others.
    // Without it, the scanner reads with its own.
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  }, `data:image/png;base64,${png.toString('base64')}`);
}

/** The open sheet's text that matches, for the link checks. */
export function inSheet(glow: GlowApp, text: string | RegExp): Locator {
  return topSheet(glow.page).getByText(text, { exact: typeof text === 'string' }).first();
}

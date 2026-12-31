import { test as base, expect, type Browser, type Page, type TestInfo } from '@playwright/test';
import { GlowApp, type Network } from '../pages/GlowApp';
import { inspect, type InspectOptions } from '../checks/appearance';
import { labelWindow, moveWindow, pairBounds } from '../utils/windows';
import { maskedScreenshot, redactPhrase } from '../utils/redact';
import { clipboardPermissions, recordClipboardWrites } from '../utils/clipboard';
import { SharedWallets, type SharedKind } from './shared-wallets';
import { runStopped } from '../utils/stop';
import { serveBuild } from '../utils/localBuild';
import { attachGlowLogs } from '../utils/glowLogs';

export type { Network };

export interface GlowOptions {
  /**
   * Set per project in playwright.config.ts. Worker-wide, because the shared
   * wallets are opened once per worker and have to know which network.
   */
  network: Network;
}

interface GlowWorkerFixtures {
  sharedWallets: SharedWallets;
}

export interface View {
  /**
   * Check the screen on view against the appearance rules. Name it the way a
   * person would: "wallet home", "send, invalid destination". Nothing is saved
   * to disk (2026-10-18): what is advised rather than enforced goes on
   * the test as a note.
   *
   * Which screen: the test's own page if it has one, else the empty wallet,
   * else the funded one. Pass `of` when the screen that matters is another,
   * such as the peer that was just paid.
   */
  check(name: string, options?: InspectOptions & { of?: GlowApp }): Promise<void>;
}

/**
 * Three ways to start a test. Which one a test takes is in its signature, so
 * where it begins is never a guess:
 *
 *   async ({ glow }) => { await glow.open(); ... }       a page of its own
 *   async ({ emptyWallet: glow }) => { ... }             already on the home
 *   async ({ fundedWallet: glow }) => { ... }            screen, shared
 *   async ({ fundedWallet: glow, fundedPeer: payee }) => { ... }
 *
 * `fundedWallet` and `fundedPeer` are a pair: a payment from one to the other
 * keeps the money in the pair. `glow` is for group A only, getting in:
 * creating, restoring, logging out, passkeys. The regtest halves of group D
 * use it too, each needing a deposit of its own. Everything else borrows; see
 * src/fixtures/shared-wallets.ts for how a borrowed wallet is put back.
 */
export interface GlowFixtures {
  /** A blank page of its own: the test opens the site itself. */
  glow: GlowApp;
  /** A wallet that never holds money, open on the home screen. */
  emptyWallet: GlowApp;
  /** The faucet-funded wallet, open on the home screen with a working balance. */
  fundedWallet: GlowApp;
  /** The other half of the funded pair, for tests to pay and be paid by. */
  fundedPeer: GlowApp;
  view: View;
  /** Console errors and uncaught exceptions seen so far on this page. */
  consoleErrors: string[];
  /** Which pages this test has on screen, for `view`. */
  onScreen: Partial<Record<'own' | SharedKind, Page>>;
  /** Skips every test once the run has been stopped (src/utils/stop.ts). */
  runStop: void;
}


export const test = base.extend<GlowFixtures, GlowOptions & GlowWorkerFixtures>({
  network: ['regtest', { option: true, scope: 'worker' }],

  runStop: [
    async ({}, use, testInfo) => {
      // The exit's start and its timer are not part of a run and go on regardless.
      const reason = /^exit-(start|watch)$/.test(testInfo.project.name) ? null : runStopped();
      if (reason) testInfo.skip(true, `The run was stopped: ${reason}`);
      await use();
    },
    { auto: true },
  ],

  sharedWallets: [
    async ({ browser, playwright, network }, use, workerInfo) => {
      const wallets = new SharedWallets(browser, playwright, network, workerInfo);
      await use(wallets);
      await wallets.closeAll();
    },
    { scope: 'worker' },
  ],

  /**
   * Every context records what the page copies, so a browser that will not let
   * a test read the clipboard back can still be asked what was copied. See
   * src/utils/clipboard.ts for why the two browsers differ here.
   */
  context: async ({ context }, use) => {
    await recordClipboardWrites(context);
    await serveBuild(context);
    await use(context);
  },

  consoleErrors: async ({ page }: { page: Page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(redactPhrase(m.text()));
    });
    page.on('pageerror', (e) => errors.push(redactPhrase(String(e))));
    await use(errors);
  },

  onScreen: async ({}, use) => {
    await use({});
  },

  glow: async ({ page, network, onScreen }, use, testInfo) => {
    onScreen.own = page;
    const glow = new GlowApp(page, network);
    await use(glow);
    // Playwright has its screenshot of the failure by now, except on mainnet, where it is off.
    if (testInfo.status !== testInfo.expectedStatus) {
      if (network === 'mainnet') {
        const shot = await maskedScreenshot(page, { timeout: 10_000 }).catch(() => null);
        if (shot) await testInfo.attach('screenshot', { body: shot, contentType: 'image/png' });
      }
      await attachGlowLogs(glow, testInfo);
    }
  },

  emptyWallet: async ({ sharedWallets, onScreen }, use, testInfo) => {
    await borrow('empty', sharedWallets, onScreen, use, testInfo);
  },

  // Opening one of the pair, and topping it up from the faucet when it has run
  // low, is the wallet's time, not the test's: a peer found empty took three
  // minutes to open and fund, and left B9 none of its own (2026-11-12). Each
  // step of it has a limit of its own (src/utils/funding.ts); this one only
  // has to outlast them all.
  fundedWallet: [
    async ({ sharedWallets, onScreen }, use, testInfo) => {
      await borrow('funded', sharedWallets, onScreen, use, testInfo);
    },
    { timeout: 12 * 60_000 },
  ],

  fundedPeer: [
    async ({ sharedWallets, onScreen }, use, testInfo) => {
      await borrow('peer', sharedWallets, onScreen, use, testInfo);
    },
    { timeout: 12 * 60_000 },
  ],

  view: async ({ onScreen }, use, testInfo) => {
    await use({
      check: (name, { of, ...options } = {}) => {
        const page = of?.page ?? onScreen.own ?? onScreen.empty ?? onScreen.funded ?? onScreen.peer;
        if (!page) throw new Error('view.check needs a wallet on screen');
        return checkScreen(page, testInfo, name, options);
      },
    });
  },
});

async function borrow(
  kind: SharedKind,
  wallets: SharedWallets,
  onScreen: GlowFixtures['onScreen'],
  use: (glow: GlowApp) => Promise<void>,
  testInfo: TestInfo
): Promise<void> {
  // `chain` is the regtest on-chain run, one test at a time like the pair projects.
  if (kind !== 'empty' && !/^(pair|mainnet)-/.test(testInfo.project.name) && testInfo.project.name !== 'chain') {
    // Outside the pair projects, other tests run at the same time and would
    // spend from the same two wallets. On mainnet the pair is A and B, and
    // only the mainnet pair projects and the mainnet steps may touch them.
    throw new Error(
      `"${testInfo.title}" uses the funded pair: tag it @pair ` +
        'so it runs where the pair is used one test at a time.'
    );
  }
  const glow = await wallets.take(kind);
  onScreen[kind] = glow.page;
  await use(glow);
  // Trial only: what a failed send or receive test had on its sheet.
  if (testInfo.status !== testInfo.expectedStatus && /^(DEV-)?[BC]\d+ /.test(testInfo.title)) {
    const text = await glow.page.locator('[data-sheet-state="open"], [data-testid^="payment-"]').allInnerTexts().catch(() => []);
    console.log(`SAYS ${testInfo.title} [${kind}]: ${JSON.stringify(text)}`);
  }
  await wallets.giveBack(kind, testInfo);
}

async function checkScreen(
  page: Page,
  testInfo: TestInfo,
  name: string,
  options?: InspectOptions
): Promise<void> {
  const { blocking, advisory } = await inspect(page, options);

  for (const f of advisory) {
    testInfo.annotations.push({ type: 'appearance note', description: `${name}: ${f.rule}: ${f.element}` });
  }

  const report = blocking
    .map((f) => `  ${f.rule}: ${f.element}\n    ${f.detail}`)
    .join('\n');

  expect(blocking, `"${name}" has ${blocking.length} appearance problem(s):\n${report}`).toEqual([]);
}

/**
 * Place two wallets side by side, so both halves of a payment can be watched.
 * For a pair that already exists, such as a test's own wallet and the shared
 * funded one paying it.
 */
export async function sideBySide(left: GlowApp, right: GlowApp): Promise<void> {
  const viewport = left.page.viewportSize();
  if (!viewport) return;
  const [leftBounds, rightBounds] = pairBounds(viewport);
  await moveWindow(left.page, leftBounds);
  await moveWindow(right.page, rightBounds);
}

/**
 * Two wallets on screen at once, one paying and one being paid.
 *
 * Both sides of a payment are one event, so they are one test: a send that
 * leaves one wallet and never arrives in the other has failed, and splitting
 * that across two tests would mean neither could say so. The windows are
 * placed side by side and captioned so a watcher can see both halves happen.
 *
 * Separate browser contexts, so the two hold genuinely separate wallets.
 */
export async function openPair(
  browser: Browser,
  payer: GlowApp,
  network: Network
): Promise<{ payee: GlowApp; close: () => Promise<void> }> {
  const context = await browser.newContext({
    permissions: clipboardPermissions(browser.browserType().name()),
    viewport: payer.page.viewportSize(),
  });
  await recordClipboardWrites(context);
  await serveBuild(context);
  const payee = new GlowApp(await context.newPage(), network);
  await sideBySide(payer, payee);

  return { payee, close: () => context.close() };
}

/** Caption both windows so it is obvious which is which while watching. */
export async function labelPair(payer: GlowApp, payee: GlowApp): Promise<void> {
  await labelWindow(payer.page, 'Sending');
  await labelWindow(payee.page, 'Receiving');
}

/**
 * A second wallet with no window placement, for tests that only need another
 * wallet to address rather than a payment to watch.
 */
export async function openSecondWallet(
  browser: Browser,
  network: Network
): Promise<{ glow: GlowApp; close: () => Promise<void> }> {
  const context = await browser.newContext({
    permissions: clipboardPermissions(browser.browserType().name()),
  });
  await recordClipboardWrites(context);
  await serveBuild(context);
  const glow = new GlowApp(await context.newPage(), network);
  return { glow, close: () => context.close() };
}

export { expect };

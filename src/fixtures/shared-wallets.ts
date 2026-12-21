import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  PlaywrightWorkerArgs,
  TestInfo,
  WorkerInfo,
} from '@playwright/test';
import { GlowApp, type Network } from '../pages/GlowApp';
import { recordClipboardWrites } from '../utils/clipboard';
import { serveBuild } from '../utils/localBuild';
import { attachGlowLogs } from '../utils/glowLogs';
import { maskedScreenshot } from '../utils/redact';
import { ensureWorkingBalance, openFundedWallet, pairKey, openEmptyWallet } from '../utils/funding';
import { holdDeposits, openMainnetWallet } from '../utils/mainnet';
import { PHONES, otherEngine, type Engine } from './phones';

/**
 * Wallets that stay open from one test to the next.
 *
 * Opening the site, making a wallet and, for the money tests, restoring the
 * funded one and waiting for it to sync is time spent before a test has checked
 * anything. Only some tests are about that part: getting in, restoring, logging
 * out. The rest just need a wallet on screen, so each worker keeps three open
 * and lends them out:
 *
 * - **empty**: never receives money, so it reads zero for every test that
 *   borrows it. For screens, input checks and refusals.
 * - **funded** and **peer**: the funded pair (src/utils/funding.ts). Wallet A
 *   always lives in Chrome and wallet B always in Safari. `funded` is the one
 *   in this project's browser and `peer` the other, opened in its own browser
 *   alongside, so in `pair-chrome` A pays B and in `pair-safari` B pays A. A
 *   brand new wallet is the other side only when a test needs one that
 *   remembers nothing.
 *
 * The two are never evened out by paying each other. A wallet that has run
 * low gets 100 000 sats from the faucet, at three points only: before a test
 * is handed it, after D19 has emptied each into the other, and once at the end
 * of a run (`pair-top-up`). Never in the on-chain run, which holds every
 * deposit for approval, the faucet's included.
 *
 * On mainnet the same three kinds are the mainnet wallets (src/utils/mainnet.ts):
 * empty is the stored empty wallet, funded is always A and peer always B, so
 * only A ever pays: in `mainnet-pair-chrome` A is in Chrome, in
 * `mainnet-pair-safari` in Safari. Nothing tops them up; A holds what the tester put
 * in.
 *
 * Every borrower gets the wallet back on the home screen. Only two kinds of
 * test make their own with the `glow` fixture (2026-10-13):
 *
 * - group A, getting in: creating, restoring, logging out, passkeys;
 * - the regtest halves of group D, each of which needs a faucet deposit of
 *   its own. On mainnet the same flows borrow A and B.
 *
 * Everything else borrows, and what it changes is put back:
 *
 * - **Setup** (fee limit, currencies, developer mode, an exit's saved plan):
 *   read when the wallet is lent and written back when it returns, then the
 *   page reloads so Glow reads it again. `SETUP_KEYS` below.
 * - **The dollar receive flow**: Glow keeps its step, amount and quote in
 *   memory while the sheet is closed, on purpose, so those tests reload the
 *   page first (`reopen()`).
 * - **Developer mode** for one visit (`?dev=true`): `reopen({ dev: true })`;
 *   the next borrower is taken back to the plain address by `goHome()`.
 *
 * What the page remembers between opens is otherwise put back by the page
 * objects: `openReceive()` returns to Lightning, the tab a fresh page shows.
 * Send is remounted on every open by Glow itself.
 *
 * A failed test discards the wallet it borrowed, with a screenshot, a trace
 * and Glow's own logs of that test attached (src/utils/glowLogs.ts). Playwright then starts a new worker anyway, so
 * the next test opens clean wallets and one failure cannot spoil the rest.
 */

export type SharedKind = 'empty' | 'funded' | 'peer';

interface Session {
  context: BrowserContext;
  glow: GlowApp;
  /** The wallet's setup when it was lent, to be put back when it returns. */
  setup?: Setup;
}

/**
 * Where Glow keeps how a wallet is set up, in the browser's storage: the claim
 * fee limit and developer options (`user_settings_v1`), the chosen currencies,
 * the buy providers, developer mode, and a unilateral exit's saved plan.
 * glow-web src/services/settings.ts and src/features/unilateral-exit/.
 *
 * On mainnet this is also what keeps A and B from buying fast delivery: their
 * fee limit of zero is in `user_settings_v1`, so a test that changed it would
 * have it put back.
 */
const SETUP_KEYS = [
  'user_settings_v1',
  'fiat_settings_v1',
  'fiat_active_currency',
  'buy_providers_v1',
  'spark-dev-mode',
  // Whether this browser has seen the Stable Balance explanation (E1).
  'stable_balance_disclaimer_accepted',
  // A conversion Glow last saw fail (E10, E11): left behind, it would show
  // "Not converted" in every test after.
  'stable_balance_conversion_failure',
];
const SETUP_PREFIXES = ['recovery-plan:', 'unilateral-exit-pending:', 'unilateral-exit-archive:'];

type Setup = Record<string, string>;

async function readSetup(glow: GlowApp): Promise<Setup> {
  return glow.page.evaluate(
    ([keys, prefixes]) => {
      const found: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key === null) continue;
        if (keys.includes(key) || prefixes.some((p) => key.startsWith(p))) {
          found[key] = localStorage.getItem(key) ?? '';
        }
      }
      return found;
    },
    [SETUP_KEYS, SETUP_PREFIXES] as const
  );
}

const sameSetup = (a: Setup, b: Setup) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/** The `use` options a new browser context takes. */
const CONTEXT_OPTIONS = [
  'viewport',
  'screen',
  'userAgent',
  'deviceScaleFactor',
  'isMobile',
  'hasTouch',
  'permissions',
  'baseURL',
  'locale',
  'timezoneId',
  'colorScheme',
  'acceptDownloads',
] as const;

export class SharedWallets {
  private readonly open = new Map<SharedKind, Session>();
  private readonly use: Record<string, unknown>;
  /** This project's browser engine. The peer lives in the other one. */
  private readonly engine: Engine;
  /** The other engine's browser, launched the first time the peer is needed. */
  private otherBrowser: Browser | null = null;
  /**
   * The on-chain run holds every deposit for approval, on regtest as on
   * mainnet: A and B open with Glow's claim limit at zero.
   */
  private readonly holdsDeposits: boolean;

  constructor(
    private readonly browser: Browser,
    private readonly playwright: PlaywrightWorkerArgs['playwright'],
    private readonly network: Network,
    worker: WorkerInfo
  ) {
    this.use = worker.project.use as Record<string, unknown>;
    this.engine = browser.browserType().name() as Engine;
    this.holdsDeposits = worker.project.name === 'chain';
  }

  /**
   * The wallet, on the home screen, ready for the next test. A funded one that
   * has run low is topped up first; opening one does the same.
   */
  async take(kind: SharedKind): Promise<GlowApp> {
    const reused = await this.reuse(kind);
    const glow = reused ?? (await this.start(kind));
    // Mainnet has no faucet: its pair holds what the tester put in, and no more.
    // A wallet just opened has had its balance seen to already.
    if (reused && kind !== 'empty' && this.network !== 'mainnet') {
      await ensureWorkingBalance(reused, { holdsDeposits: this.holdsDeposits });
    }
    // Lent only once its balance can be believed: a test's first reading is
    // otherwise the 0 or stale number Glow shows before it syncs. Noted, so
    // a reload soon after money moved waits for the wallet (GlowApp SETTLE_MS).
    if (kind !== 'empty') glow.noteBalance(await glow.wallet.balanceSats());
    const session = this.open.get(kind);
    if (session) session.setup = await readSetup(glow);
    return glow;
  }

  /** The wallet already open, brought home; or nothing, if it will not come. */
  private async reuse(kind: SharedKind): Promise<GlowApp | null> {
    const existing = this.open.get(kind);
    if (!existing) return null;
    try {
      await this.restartTrace(existing.context);
      await existing.glow.goHome();
      return existing.glow;
    } catch {
      // It could not be brought home: start again rather than hand it on.
      await this.discard(kind);
      return null;
    }
  }

  /**
   * Keep the wallet for the next test, or, after a failure, attach what it
   * looked like and its logs, and throw it away.
   */
  async giveBack(kind: SharedKind, testInfo: TestInfo): Promise<void> {
    const session = this.open.get(kind);
    if (!session) return;
    if (testInfo.status === testInfo.expectedStatus) {
      // Passed: put back whatever setup the test changed, so the next
      // borrower finds the wallet as this one did. A wallet whose setup will
      // not go back is thrown away like a failed one.
      if (await this.putSetupBack(session)) return;
    }

    const shot = await maskedScreenshot(session.glow.page, { timeout: 10_000 }).catch(() => null);
    if (shot) {
      await testInfo.attach(`${kind} wallet at failure`, { body: shot, contentType: 'image/png' });
    }
    if (this.tracing) {
      const path = testInfo.outputPath(`${kind}-wallet-trace.zip`);
      const saved = await session.context.tracing
        .stop({ path })
        .then(() => true)
        .catch(() => false);
      if (saved) await testInfo.attach(`${kind} wallet trace`, { path, contentType: 'application/zip' });
    }
    // Last, once the screenshot and the trace have the screen as the test left it.
    if (testInfo.status !== testInfo.expectedStatus) await attachGlowLogs(session.glow, testInfo, kind);
    await this.discard(kind);
  }

  /**
   * Write the setup recorded when the wallet was lent back over whatever the
   * test left, and reload so Glow reads it again. True when the wallet is
   * fine to lend again; false when it could not be put back, so it is thrown
   * away instead.
   */
  private async putSetupBack(session: Session): Promise<boolean> {
    const before = session.setup;
    if (!before) return true;
    try {
      const now = await readSetup(session.glow);
      if (sameSetup(before, now)) return true;
      await session.glow.page.evaluate(
        ([before, keys, prefixes]) => {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key !== null && (keys.includes(key) || prefixes.some((p) => key.startsWith(p))) && !(key in before)) {
              localStorage.removeItem(key);
            }
          }
          for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
        },
        [before, SETUP_KEYS, SETUP_PREFIXES] as const
      );
      await session.glow.reopen();
      return sameSetup(before, await readSetup(session.glow));
    } catch {
      return false;
    }
  }

  async closeAll(): Promise<void> {
    for (const kind of [...this.open.keys()]) await this.discard(kind);
    await this.otherBrowser?.close().catch(() => {});
  }

  private async start(kind: SharedKind): Promise<GlowApp> {
    const browser = kind === 'peer' ? await this.peerBrowser() : this.browser;
    const context = await browser.newContext(this.contextOptions(kind));
    try {
      const { actionTimeout, navigationTimeout } = this.use;
      if (typeof actionTimeout === 'number') context.setDefaultTimeout(actionTimeout);
      if (typeof navigationTimeout === 'number') context.setDefaultNavigationTimeout(navigationTimeout);
      await recordClipboardWrites(context);
      await serveBuild(context);
      // Playwright may already be recording a context made during a test.
      if (this.tracing) {
        await context.tracing.start({ screenshots: true, snapshots: true }).catch((error: unknown) => {
          if (!/already started/i.test(String(error))) throw error;
        });
      }

      const glow = new GlowApp(await context.newPage(), this.network);
      if (kind !== 'empty') {
        if (this.network === 'mainnet') {
          // Funded by the tester by hand, never from here. See src/utils/mainnet.ts.
          await glow.open();
          await openMainnetWallet(glow, kind === 'funded' ? 'mainnet:a' : 'mainnet:b');
        } else {
          const engine = kind === 'funded' ? this.engine : otherEngine(this.engine);
          if (this.holdsDeposits) {
            await glow.open();
            await holdDeposits(glow);
          }
          await openFundedWallet(glow, pairKey(engine, this.network), { holdsDeposits: this.holdsDeposits });
        }
      } else if (this.network === 'mainnet') {
        await glow.open();
        await glow.createWallet();
      } else {
        // Stored and reused like mainnet's: only group A makes new wallets.
        await openEmptyWallet(glow);
      }
      // The trace so far is the setup. Start it again so a failure's trace
      // holds the test, not the wallet being made.
      await this.restartTrace(context);

      this.open.set(kind, { context, glow });
      return glow;
    } catch (error) {
      await context.close().catch(() => {});
      throw error;
    }
  }

  private async peerBrowser(): Promise<Browser> {
    if (!this.otherBrowser) {
      const other = otherEngine(this.engine);
      // Playwright lays this project's launch options under every launch made
      // in a test, so the other engine would inherit Chrome's window
      // arguments, which WebKit refuses. Its own arguments, even none, win.
      this.otherBrowser = await this.playwright[other].launch({
        args: [],
        ...PHONES[other].launch,
        headless: this.use.headless !== false,
      });
    }
    return this.otherBrowser;
  }

  private async discard(kind: SharedKind): Promise<void> {
    const session = this.open.get(kind);
    this.open.delete(kind);
    await session?.context.close().catch(() => {});
  }

  /** Stop without saving, then start again: only the latest test's trace is kept. */
  private async restartTrace(context: BrowserContext): Promise<void> {
    if (!this.tracing) return;
    await context.tracing.stop().catch(() => {});
    await context.tracing.start({ screenshots: true, snapshots: true }).catch((error: unknown) => {
      if (!/already started/i.test(String(error))) throw error;
    });
  }

  /** The suite's own trace setting decides; anything but "off" records. */
  private get tracing(): boolean {
    const trace = this.use.trace as string | { mode?: string } | undefined;
    const mode = typeof trace === 'string' ? trace : trace?.mode;
    return mode !== undefined && mode !== 'off';
  }

  /**
   * This project's own settings, or, for the peer, the other phone's, with the
   * same site and permissions handling.
   */
  private contextOptions(kind: SharedKind): BrowserContextOptions {
    const source: Record<string, unknown> =
      kind === 'peer'
        ? { ...PHONES[otherEngine(this.engine)].context, baseURL: this.use.baseURL }
        : this.use;
    // As with launching: the project's own options sit under every context
    // made in a test, so the other engine would get Chrome's clipboard
    // permissions, which WebKit refuses. None of its own means none.
    const options: Record<string, unknown> = kind === 'peer' ? { permissions: [] } : {};
    for (const key of CONTEXT_OPTIONS) {
      if (source[key] !== undefined) options[key] = source[key];
    }
    return options as BrowserContextOptions;
  }
}

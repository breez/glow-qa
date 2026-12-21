import { createHash } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { LandingPage } from './LandingPage';
import { GeneratePage } from './GeneratePage';
import { RestorePage } from './RestorePage';
import { WalletPage } from './WalletPage';
import { ReceiveSheet } from './ReceiveSheet';
import { SendSheet } from './SendSheet';
import { SideMenu } from './SideMenu';
import { SettingsPage } from './SettingsPage';
import { BackupPage } from './BackupPage';
import { FiatCurrenciesPage } from './FiatCurrenciesPage';
import { BuyPage } from './BuyPage';
import { PasskeyHub } from './PasskeyHub';
import { LabelsPage } from './LabelsPage';
import { Contacts } from './Contacts';
import { Deposits } from './Deposits';
import { Refunds } from './Refunds';
import { PaymentDetails } from './PaymentDetails';
import { StableBalance } from './StableBalance';
import { UnilateralExit } from './UnilateralExit';
import { closeTopSheet, closeAllSheets, stoppedMoving } from './sheet';
import { openMainnetWallet } from '../utils/mainnet';

export type Network = 'mainnet' | 'regtest';

/**
 * How long a wallet whose balance moved is left alone before its page is
 * loaded again. After money moves, the SDK swaps the wallet's coins with the
 * service in the background ("leaf optimization", up to about 40 s). A reload
 * in the middle cuts the swap off, and for the next 5 minutes the wallet
 * counts those coins as taken: a payment made with them does not show (the
 * double tap on Send, 18 Dec). Glow's live site writes nothing about the swap
 * where a test could watch it, so a fixed minute, as Roei's Roxy advised
 * (#qa-testing, 2026-12-20).
 */
const SETTLE_MS = 60_000;

export interface OpenOptions {
  /**
   * ?dev=true reveals the developer rows in Settings (database export, the
   * network switch, the LNURL domain). It is read once per page load and is
   * never persisted, so it has to be asked for on every visit that needs it.
   */
  dev?: boolean;
  /**
   * A payment link: glow-app.co/?pay=… opens Send on it, the way an installed
   * Glow is handed a `bitcoin:` link. Read once on load, then wiped from the
   * address bar, so a reload does not open it again.
   */
  pay?: string;
}

/** Root of the page objects: navigation plus the flows every test starts from. */
export class GlowApp {
  readonly landing: LandingPage;
  readonly generate: GeneratePage;
  readonly restore: RestorePage;
  readonly wallet: WalletPage;
  readonly receive: ReceiveSheet;
  readonly send: SendSheet;
  readonly menu: SideMenu;
  readonly settings: SettingsPage;
  readonly backup: BackupPage;
  readonly fiat: FiatCurrenciesPage;
  readonly buy: BuyPage;
  readonly passkeys: PasskeyHub;
  readonly labels: LabelsPage;
  readonly contacts: Contacts;
  readonly deposits: Deposits;
  readonly refunds: Refunds;
  readonly paymentDetails: PaymentDetails;
  readonly stable: StableBalance;
  readonly exit: UnilateralExit;
  /** Shown while the browser reports no connection. */
  readonly offlineBanner: Locator;
  /**
   * Which stored mainnet wallet is open on this page, once one is: A, B or the
   * empty one. Only what A and B show on Receive may be paid on mainnet
   * (src/utils/safety.ts).
   */
  walletKey: string | null = null;
  /**
   * The balance last seen on this page and when it last moved, for the
   * shared wallets that hold money (src/fixtures/shared-wallets.ts). Null:
   * not watched, and never kept waiting.
   */
  private knownSats: number | null = null;
  private movedAt = 0;

  constructor(
    readonly page: Page,
    readonly network: Network
  ) {
    this.landing = new LandingPage(page);
    this.generate = new GeneratePage(page);
    this.restore = new RestorePage(page);
    this.wallet = new WalletPage(page);
    this.receive = new ReceiveSheet(page, () => this.walletKey);
    this.send = new SendSheet(page, network);
    this.menu = new SideMenu(page);
    this.settings = new SettingsPage(page);
    this.backup = new BackupPage(page);
    this.fiat = new FiatCurrenciesPage(page);
    this.buy = new BuyPage(page);
    this.passkeys = new PasskeyHub(page);
    this.labels = new LabelsPage(page);
    this.contacts = new Contacts(page);
    this.deposits = new Deposits(page, network);
    this.refunds = new Refunds(page, network);
    this.paymentDetails = new PaymentDetails(page);
    this.stable = new StableBalance(page);
    this.exit = new UnilateralExit(page);
    this.offlineBanner = page.getByText(/offline|no connection|no internet/i).first();
  }

  /** The app picks its network from the query string, not from a build flag. */
  url({ dev = false, pay }: OpenOptions = {}): string {
    const params = new URLSearchParams();
    if (this.network !== 'mainnet') params.set('network', this.network);
    if (dev) params.set('dev', 'true');
    if (pay) params.set('pay', pay);
    const query = params.toString();
    return query === '' ? '/' : `/?${query}`;
  }

  async open(options: OpenOptions = {}): Promise<void> {
    await this.page.goto(this.url(options), { waitUntil: 'domcontentloaded' });
    await this.landing.waitForReady();
  }

  /**
   * Load the wallet already open again, on its home screen: the wallet lives
   * in the browser's storage, so this is a reload, not a sign-in. For a
   * borrowed wallet that needs `?dev=true`, or a page with nothing kept in
   * memory from the test before (Glow keeps the dollar receive flow's step
   * while its sheet is closed, on purpose).
   */
  async reopen(options: OpenOptions = {}): Promise<void> {
    await this.letCoinsSettle();
    await this.page.goto(this.url(options), { waitUntil: 'domcontentloaded' });
    await this.wallet.balance.waitFor({ timeout: 90_000 });
  }

  /**
   * Note the balance a shared wallet shows. A change from the last one
   * noted, or the first one, starts the wait of SETTLE_MS before a reload.
   */
  noteBalance(sats: number): void {
    if (sats !== this.knownSats) this.movedAt = Date.now();
    this.knownSats = sats;
  }

  /**
   * Before a reload: if the balance moved, wait until SETTLE_MS has passed
   * since it was seen to. The wait is added to the test's time limit, so it
   * never makes a test run out of time.
   */
  private async letCoinsSettle(): Promise<void> {
    if (this.knownSats === null) return;
    const shown = await this.wallet.balance
      .innerText({ timeout: 2_000 })
      .then((text) => Number(text.replace(/[^\d]/g, '') || '0'))
      .catch(() => null);
    // Not on screen: it may have moved.
    if (shown === null) this.movedAt = Date.now();
    else this.noteBalance(shown);
    const wait = this.movedAt + SETTLE_MS - Date.now();
    if (wait <= 0) return;
    try {
      test.info().setTimeout(test.info().timeout + wait);
    } catch {
      // Outside a test: no limit to stretch.
    }
    await this.page.waitForTimeout(wait);
  }

  /**
   * A brand new wallet. On regtest these are worthless by construction. Only
   * group A, getting in, makes its own, plus the regtest halves of group D,
   * which each need a deposit of their own; the rest borrow one already open
   * (src/fixtures/shared-wallets.ts).
   *
   * On mainnet it is the stored empty wallet instead, restored: every new
   * mainnet wallet registers a Lightning address on breez.cash, and a run must
   * not leave a trail of them behind. See src/utils/mainnet.ts.
   */
  async createWallet(): Promise<void> {
    if (this.network === 'mainnet') return openMainnetWallet(this, 'mainnet:empty');
    await this.landing.createWallet.click();
    await this.generate.confirmSaved.click();
    await this.wallet.balance.waitFor();
  }

  async restoreWallet(phrase: string): Promise<void> {
    await this.landing.restoreWallet.click();
    await this.restore.phraseInput.fill(phrase);
    await this.restore.confirm.click();
  }

  /**
   * Open Receive on Lightning, the tab a fresh page shows.
   *
   * The sheet stays mounted between opens and its `reset()` leaves the active
   * tab alone, so a page that has been open a while reopens Receive on
   * whatever tab was last used. A borrowed wallet would then start a test on
   * Bitcoin or USD, so it is brought back here. On a fresh page this costs
   * nothing: the amount button is already there.
   */
  async openReceive(): Promise<void> {
    await this.dismissAnySheet();
    await this.wallet.receiveButton.click();
    await this.receive.heading.waitFor();

    const onLightning = () =>
      this.receive.showAmountPanel
        .waitFor({ timeout: 3_000 })
        .then(() => true)
        .catch(() => false);
    if (await onLightning()) return;
    // Both clicks are harmless when that tab is already the active one.
    if (await this.receive.btcTab.isVisible()) await this.receive.btcTab.click();
    if (await this.receive.lightningTab.isVisible()) await this.receive.lightningTab.click();
    await onLightning();
  }

  async openSend(): Promise<void> {
    await this.dismissAnySheet();
    this.send.forgetDestination();
    await this.wallet.sendButton.click();
    await this.send.destinationInput.waitFor();
  }

  async openMenu(): Promise<void> {
    await this.dismissAnySheet();
    await this.wallet.menuButton.click();
    await this.menu.settings.waitFor();
    await this.menu.opened();
  }

  /** The menu closes on the way to Settings, so by the time Settings shows its layer is gone. */
  async openSettings(): Promise<void> {
    await this.openMenu();
    await this.menu.settings.click();
    await this.settings.heading.waitFor();
    await this.menu.closed();
    // Settings is in the page before it slides in, and on Safari it has sat
    // off screen for seconds before moving (H49, 2026-12-16): a check made
    // then finds the whole page left of the screen.
    await expect(this.settings.heading).toBeInViewport({ ratio: 1, timeout: 10_000 });
  }

  /**
   * Choose one currency alone in Settings and come back to the wallet: the
   * balance and the amount fields are then in it.
   */
  async showOnlyCurrency(code: string): Promise<void> {
    await this.openSettings();
    await this.settings.fiatCurrencies.click();
    await this.fiat.heading.waitFor();
    await this.fiat.chooseOnly(code);
    await this.fiat.close();
    await this.settings.close();
  }

  /**
   * Back to dollars alone, as a new wallet starts. Every test that changes
   * the currencies ends with this, on screen, so the next test finds the
   * wallet in dollars (2026-10-15).
   */
  async backToUsd(): Promise<void> {
    await this.showOnlyCurrency('USD');
  }

  /**
   * Turn Prefer Spark on or off in the developer settings and save. Needs the
   * page opened with `reopen({ dev: true })`; saving reloads the page, which
   * is how Glow applies it.
   */
  async setPreferSpark(on: boolean): Promise<void> {
    await this.openSettings();
    const control = this.settings.preferSpark;
    await control.waitFor();
    if (((await control.getAttribute('aria-checked')) === 'true') !== on) await control.click();
    await this.settings.saveChanges.click();
    await this.wallet.balance.waitFor({ timeout: 90_000 });
  }

  /** Sign out through the menu, confirming the warning. */
  async logOut(): Promise<void> {
    await this.openMenu();
    await this.menu.logout.click();
    await this.menu.logoutDialogShown();
    await this.menu.confirmLogout.click();
    // Log out waits for the SDK to disconnect, with no limit of its own. Just
    // after a wallet is created its first sync is still running, and the
    // start screen once took over 30 s to come back (A21, 2026-11-10).
    await this.landing.createWallet.waitFor({ timeout: 90_000 });
  }

  async openPasskeyHub(): Promise<void> {
    await this.openSettings();
    await this.settings.passkeyAndLabels.click();
    await this.passkeys.labels.waitFor();
  }

  /**
   * Which wallet this is, taken from its recovery phrase.
   *
   * Receive addresses cannot do this job: a fresh one is issued per request,
   * which is right for privacy and useless as a fingerprint. The phrase is the
   * wallet itself, and a passkey wallet has one too, derived from the passkey.
   *
   * Compared by callers, never logged.
   */
  async walletIdentity(): Promise<string> {
    await this.openSettings();
    await this.settings.recoveryPhrase.click();
    await this.backup.heading.waitFor({ timeout: 30_000 });
    const phrase = await this.backup.revealedPhrase();
    await this.backup.goBack.click();
    await this.settings.close();
    // A fingerprint, never the phrase: a failed comparison prints both sides
    // into the log and the report.
    return createHash('sha256').update(phrase).digest('hex').slice(0, 16);
  }

  /** The wallet's on-chain address, in full, with the sheet closed after. */
  async receiveAddress(): Promise<string> {
    await this.openReceive();
    await this.receive.bitcoinTab.click();
    await this.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
    const address = await this.receive.copyValue();
    await this.closeSheet();
    return address;
  }

  /**
   * Open the most recent payment in the history list. Deposits still waiting
   * (confirming, or held for approval) are listed above the payments and open
   * a different sheet, so they are passed over.
   */
  async openLatestPayment(): Promise<void> {
    // The send flow ends on its own success screen. Left open, its backdrop
    // swallows the click on the payment behind it.
    await closeAllSheets(this.page);
    const latest = this.wallet.transactions
      .filter({ hasNotText: /Confirming|Processing|Tap to claim/ })
      .first();
    await latest.waitFor({ timeout: 90_000 });
    await latest.click();
    await this.paymentDetails.amount.waitFor({ timeout: 30_000 });
  }

  /** Settings, then the last-resort exit. Developer mode reveals the entry. */
  async openUnilateralExit(): Promise<void> {
    await this.openSettings();
    // The entry sits at the foot of Settings, so the tap first scrolls to it.
    // In Safari that scroll glides: a tap aimed mid-glide landed on the version
    // line below the entry, and nothing opened (I11, Safari, 2026-11-24). In
    // view and standing still first.
    await this.settings.unilateralExit.scrollIntoViewIfNeeded();
    await stoppedMoving(this.settings.unilateralExit);
    await this.settings.unilateralExit.click();
    await this.exit.heading.waitFor({ timeout: 30_000 });
  }

  /**
   * Back to the home screen of the wallet already open, which is where every
   * test that borrows a shared wallet starts.
   *
   * Whatever the last test left behind goes: other tabs, a caption, blocked
   * requests, a dropped connection, open sheets. If the home screen still is
   * not clear after that, or the page is not the plain wallet address (a
   * `?dev=true` visit, say), it is loaded again. The wallet lives in the
   * browser's storage, so a reload keeps it.
   */
  async goHome(): Promise<void> {
    const context = this.page.context();
    await context.setOffline(false);
    await this.page.unrouteAll({ behavior: 'ignoreErrors' });
    for (const other of context.pages()) {
      if (other !== this.page) await other.close().catch(() => {});
    }
    await this.page
      .evaluate(() => document.getElementById('qa-window-label')?.remove())
      .catch(() => {});

    if (this.onPlainUrl()) await closeAllSheets(this.page).catch(() => {});
    if (!this.onPlainUrl() || !(await this.atHome())) {
      await this.letCoinsSettle();
      await this.page.goto(this.url(), { waitUntil: 'domcontentloaded' });
    }
    await this.wallet.balance.waitFor({ timeout: 90_000 });

    // A list scrolled by the last test can fold the header away.
    await this.page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelectorAll<HTMLElement>('[class*="overflow-y-auto"]').forEach((el) => {
        el.scrollTop = 0;
      });
    });
  }

  /**
   * The wallet screen with nothing over it: no sheet open, and a tap on Send
   * would land on Send rather than on a dialog, toast or backdrop above it.
   */
  async atHome(): Promise<boolean> {
    if ((await this.page.locator('[data-sheet-state="open"]').count()) > 0) return false;
    if (!(await this.wallet.balance.isVisible().catch(() => false))) return false;
    return this.wallet.sendButton
      .evaluate(
        (el) => {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) return false;
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return !!hit && (hit === el || el.contains(hit));
        },
        undefined,
        { timeout: 5_000 }
      )
      .catch(() => false);
  }

  /** On the address `open()` uses, with no extra query such as `?dev=true`. */
  private onPlainUrl(): boolean {
    try {
      const current = new URL(this.page.url());
      const expected = new URL(this.url(), current.origin);
      return current.pathname === expected.pathname && current.search === expected.search;
    } catch {
      // about:blank, or anything else that is not the app.
      return false;
    }
  }

  async closeSheet(): Promise<void> {
    await closeTopSheet(this.page);
  }

  /**
   * Close whatever is open over the wallet. A sheet's backdrop swallows every
   * click aimed behind it, so a test that leaves one open fails on the next
   * action with a timeout that looks nothing like the real cause.
   */
  async dismissAnySheet(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const open = this.page.locator('[data-sheet-state="open"]');
      if ((await open.count()) === 0) return;
      await closeTopSheet(this.page).catch(() => {});
      await this.page.waitForTimeout(500);
    }
  }
}

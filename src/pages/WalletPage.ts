import type { Locator, Page } from '@playwright/test';

/** The signed-in home screen. */
export class WalletPage {
  readonly balance: Locator;
  readonly balanceToggle: Locator;
  readonly menuButton: Locator;
  readonly buyButton: Locator;
  readonly sendButton: Locator;
  readonly receiveButton: Locator;
  readonly scanButton: Locator;
  readonly emptyState: Locator;
  readonly emptyStateHeading: Locator;
  readonly transactions: Locator;
  /** Sends whose outcome Glow does not know yet, in their own part at the top of the list. */
  readonly unconfirmedSends: Locator;
  readonly syncingLabel: Locator;
  /** Funds found outside the balance, offered for recovery at the top of the list. */
  readonly recoverableFunds: Locator;
  /**
   * The converted amount under the balance. Tapping it cycles through the
   * currencies chosen in Settings, and it only responds when more than one is
   * selected. This is a different control from the pill beside the balance,
   * which converts the wallet rather than changing what it is shown in.
   */
  readonly fiatAmount: Locator;

  constructor(private readonly page: Page) {
    this.balance = page.getByTestId('wallet-balance');
    this.balanceToggle = page.getByRole('button', { name: /^Switch balance to/ });
    this.menuButton = page.getByTestId('menu-button');
    this.buyButton = page.getByRole('button', { name: 'Buy' });
    this.sendButton = page.getByTestId('send-button');
    this.receiveButton = page.getByTestId('receive-button');
    this.scanButton = page.getByTestId('scan-button');
    this.emptyState = page.getByTestId('empty-state');
    this.emptyStateHeading = page.getByRole('heading', { name: 'No payments yet' });
    this.transactions = page.getByTestId('transaction-item');
    this.unconfirmedSends = page
      .getByRole('heading', { name: 'Unconfirmed', exact: true })
      .locator('xpath=../following-sibling::ul[1]')
      .getByTestId('transaction-item');
    this.syncingLabel = page.getByText('Syncing', { exact: false });
    this.recoverableFunds = page.getByTestId('recoverable-funds-entry');
    /*
     * The secondary line under the balance: the fiat equivalent, and the thing
     * tapped to cycle through the chosen currencies. It is the sibling of the
     * balance itself, which carries `wallet-balance`. Climbing two levels from
     * `.balance-display` and guessing at the text — what this did before —
     * landed on whatever matched last and then waited out its timeout.
     */
    this.fiatAmount = page
      .getByTestId('wallet-balance')
      .locator('xpath=following-sibling::div[1]');
  }

  /**
   * How visible the syncing label is. Both it and the balance label are always
   * in the DOM and cross-faded, so presence proves nothing and opacity is the
   * only honest reading.
   */
  async syncingOpacity(): Promise<number> {
    return this.syncingLabel
      .first()
      .evaluate((el) => Number(getComputedStyle(el).opacity))
      .catch(() => 1);
  }

  /** The currency symbol or code currently shown under the balance. */
  async displayedFiat(): Promise<string> {
    const text = await this.fiatAmount.innerText().catch(() => '');
    return (text.match(/[^\d\s.,]+/)?.[0] ?? '').trim();
  }

  /**
   * Balance in sats, once it can be believed. Straight after a restore or a
   * reload Glow shows 0 or the last stored balance, then counts up to the real
   * one, with no "Syncing" label after a reload (mainnet run, 2026-10-27). So
   * this waits for Glow's own mark that this page load has synced (the one
   * Glow's e2e tests wait for), then for two equal readings 1.5 s apart. A page
   * that never syncs (offline from the start) is read as it stands after 60 s.
   */
  async balanceSats(): Promise<number> {
    await this.page
      .locator('body[data-wallet-synced="true"]')
      .waitFor({ state: 'attached', timeout: 60_000 })
      .catch(() => {});
    let last = await this.shownSats();
    for (let i = 0; i < 10; i++) {
      await this.page.waitForTimeout(1_500);
      const now = await this.shownSats();
      if (now === last) return now;
      last = now;
    }
    return last;
  }

  /** The balance on screen this instant, group separators removed, believed or not. */
  async shownSats(): Promise<number> {
    const text = await this.balance.innerText();
    const digits = text.replace(/[^\d]/g, '');
    return digits === '' ? 0 : Number(digits);
  }
}

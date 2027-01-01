import type { Locator, Page } from '@playwright/test';
import type { Network } from './GlowApp';
import { assertMayPay } from '../utils/safety';

/**
 * Getting money back out of a deposit the wallet rejected. The last step
 * broadcasts a transaction, which cannot be undone, so everything before it
 * has to be right.
 *
 * Getting here is a full-screen overlay, not one of the bottom sheets, so
 * `topSheet` does not apply and nothing here may be scoped to it.
 *
 * The buttons are named exactly. A loose /Refund/ matched the header's own
 * "Refund" button — the refund queue's entry point, already active once the
 * overlay is open — and clicking it changed nothing, so the click sat out its
 * full timeout against an element that was visible and enabled the whole
 * time.
 */
export class Refunds {
  readonly heading: Locator;
  readonly empty: Locator;
  readonly rows: Locator;
  readonly destination: Locator;
  readonly destinationError: Locator;
  readonly continueButton: Locator;
  readonly transactionId: Locator;
  /** The success state after broadcasting. */
  readonly sent: Locator;
  readonly error: Locator;
  readonly broadcasting: Locator;
  /** Where the refund is going, kept for the mainnet safety lock. */
  private destinationEntered: string | null = null;

  constructor(
    private readonly page: Page,
    private readonly network: Network = 'regtest'
  ) {
    this.heading = page.getByRole('heading', { name: /Refund/i }).first();
    this.empty = page.getByText(/All Clear|No rejected deposits pending refund/i);
    this.rows = page.getByText(/BTC Transfer|Amount/i);
    this.destination = this.sheet().getByPlaceholder(/bc1q/i);
    this.destinationError = page.getByText(/not an on-chain Bitcoin address/i);
    this.continueButton = this.sheet().getByRole('button', { name: /^(Continue|Next)$/ });
    // The result screen says "Refund Sent!" and offers a collapsible
    // "Transaction ID" — not "Refund Transaction ID", which only a dollar
    // payment's details show.
    // Scoped to the refund sheet so it cannot match the deposit detail's own
    // Transaction ID row sitting behind it.
    this.sent = page.getByRole('heading', { name: /Refund Sent/i });
    this.transactionId = this.sheet().getByRole('button', { name: 'Transaction ID' });
    this.error = page
      .getByText(/not an on-chain Bitcoin address|Refund Failed|Could not read the current fee rates/i)
      .first();
    this.broadcasting = page.getByText('Broadcasting');
  }

  /**
   * The refund sheet, and only it.
   *
   * The deposit card behind the sheet carries its own Continue button, and the
   * page it sits on is an opaque overlay the sheet portals out of — so the
   * card's Continue is visible and enabled but stacked behind, and can never be
   * clicked. A page-wide `.first()` picks exactly that dead button and waits
   * out its timeout against it. Glow's own component tests scope the same way,
   * for the same reason.
   */
  private sheet(): Locator {
    return this.page
      .locator('.react-modal-sheet-root')
      .filter({ has: this.page.getByText('Refund to Bitcoin') })
      .last();
  }

  async start(): Promise<void> {
    await this.page.getByRole('button', { name: 'Continue', exact: true }).first().click();
    await this.destination.waitFor({ timeout: 30_000 });
  }

  /** The address the refund goes to. Entered here so `confirm()` can check it. */
  async enterDestination(address: string): Promise<void> {
    this.destinationEntered = address;
    await this.destination.fill(address);
  }

  async submitDestination(): Promise<void> {
    await this.continueButton.click();
  }

  /** What a rate costs, read off its card ("Medium ₿ 120") before choosing. */
  async feeFor(rate: 'Slow' | 'Medium' | 'Fast'): Promise<number> {
    const card = this.sheet().getByRole('button', { name: new RegExp(`^${rate}\\b`) });
    await card.waitFor({ timeout: 60_000 });
    return Number((await card.innerText()).replace(/[^\d]/g, ''));
  }

  /**
   * Slow, Medium and Fast, from the shared FeeRateSelector, then on.
   *
   * Named with the price attached — "Medium ₿ 120" — so an exact match on the
   * word alone never resolves. Picking a rate does not advance by itself: the
   * fee step has its own Continue, and the confirmation is the step after it.
   */
  async chooseFee(rate: 'Slow' | 'Medium' | 'Fast'): Promise<void> {
    await this.sheet().getByRole('button', { name: new RegExp(`^${rate}\\b`) }).click();
    await this.continueButton.click();
  }

  /**
   * The last step, which broadcasts. It states the address, the amount, the
   * network fee and what will arrive, and its button is "Refund".
   */
  async confirm(): Promise<void> {
    // The refund leaves for good: on mainnet only to A, B or the tester.
    assertMayPay(this.network, this.destinationEntered, 'broadcast a refund');
    await this.sheet()
      .getByRole('button', { name: /^(Refund|Confirm|Broadcast|Send)$/ })
      .first()
      .click();
  }
}

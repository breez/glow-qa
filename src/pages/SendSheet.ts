import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';
import type { Network } from './GlowApp';
import { assertMayPay, assertMayPayCrossChain, CASHAPP_CAP_SATS, CASHAPP_CASHTAG } from '../utils/safety';

/**
 * Send validates on Continue, not while typing: the button enables as soon as
 * the field is non-empty, and a bad destination is rejected one step later.
 */
export class SendSheet {
  readonly heading: Locator;
  readonly destinationInput: Locator;
  readonly continueButton: Locator;
  readonly pasteButton: Locator;
  readonly scanButton: Locator;
  readonly contactsButton: Locator;
  readonly errorBanner: Locator;

  readonly destinationSummary: Locator;
  readonly amountInput: Locator;
  /**
   * The unit beside the send amount, named by its sign alone: ₿, then the
   * currency the balance shows, each other one chosen, then ₿ again.
   */
  readonly amountUnit: Locator;
  /** What the amount step says is being paid, under its "Destination" label. */
  readonly amountStepDestination: Locator;
  readonly confirmButton: Locator;
  readonly deliverySpeed: Locator;
  /** The Slow / Medium / Fast cards themselves. */
  readonly feeOptions: Locator;
  readonly failure: Locator;
  readonly success: Locator;
  /** "Payment Processing": the send may have gone out, and Glow can't tell yet. */
  readonly unconfirmed: Locator;
  /**
   * The amount on a Lightning address or LNURL payment. A different screen
   * from the invoice and on-chain amount step, with no test id: its field is
   * known by the range it states, "Between 1 and 1 000 000 sats".
   */
  readonly lnurlAmountInput: Locator;
  readonly insufficientFunds: Locator;
  /** Empties the wallet. Only offered when there is something to empty. */
  readonly sendAll: Locator;
  /**
   * What was entered on the destination step, kept so `confirm()` can check
   * it against the mainnet safety lock. Forgotten each time Send opens.
   */
  private destination: string | null = null;

  /**
   * Sending dollars to Ethereum or Tron. A different screen from a bitcoin
   * send: it prices in dollars and has to find a route across chains before
   * it can quote anything.
   */
  readonly usdHeading: Locator;
  readonly noRoutes: Locator;
  /**
   * The dollar screen's own Continue. It carries no test id, so it is found by
   * name inside the sheet. Addressing it by the bitcoin screen's id matches
   * nothing, and an absent element reads as disabled to a careless check.
   */
  readonly usdContinue: Locator;

  /** The confirm screen's breakdown: what is sent, what it costs, the total. */
  readonly amountRow: Locator;
  readonly feeRow: Locator;
  readonly totalRow: Locator;
  /**
   * The confirm screen's line under the total in sats: the same total in the
   * currency the balance shows, "~$0.09". Absent when there is nothing to
   * show: no currency chosen, no rate, or a total under half a cent.
   */
  readonly fiatEquivalent: Locator;

  /**
   * A withdraw link's screen, reached from Send: Glow takes a withdraw link
   * where it takes a destination, and money comes in rather than going out.
   * Its amount field states the range the same way the LNURL pay screen's
   * does, so it is that same field; it starts at the most the link offers.
   */
  readonly withdrawAmountInput: Locator;
  readonly withdrawReceive: Locator;
  /** "This withdraw link has no valid amount Glow can receive." */
  readonly withdrawNoAmount: Locator;
  /** Shown while Glow waits for the service to pay. */
  readonly withdrawWaiting: Locator;

  constructor(
    private readonly page: Page,
    private readonly network: Network = 'regtest'
  ) {
    this.heading = page.getByRole('heading', { name: 'Send BTC or USD' });
    this.destinationInput = page.getByTestId('payment-input');
    // Only the destination step (InputStep) carries this testid, and it is
    // gone the moment the flow advances. The amount step and the on-chain fee
    // step each render an untagged "Continue": that is `stepContinue`.
    this.continueButton = page.getByTestId('continue-button');
    // Scoped to the sheet: the wallet screen behind it carries its own Scan.
    const sheet = topSheet(page);
    this.pasteButton = sheet.getByRole('button', { name: 'Paste', exact: true });
    this.scanButton = sheet.getByRole('button', { name: 'Scan', exact: true });
    this.contactsButton = sheet.getByRole('button', { name: 'Contacts', exact: true });
    this.errorBanner = page.getByTestId('send-error-banner');

    this.destinationSummary = page.getByTestId('send-destination');
    this.amountInput = page.getByTestId('amount-input');
    this.amountUnit = sheet.getByRole('button', { name: /^[₿$€£¥₫]$/ });
    this.amountStepDestination = sheet.getByText('Destination', { exact: true }).locator('xpath=following-sibling::div[1]');
    this.confirmButton = page.getByTestId('send-confirm-button');
    // The on-chain send fee step is the shared FeeRateSelector: three
    // cards named Slow, Medium and Fast, with no testid of its own. The
    // `delivery-speed` testid belongs to the deposit claim screen alone.
    // FeeRateSelector renders each card with its price in the accessible
    // name — "Slow ₿ 1 950" — so an exact match on the word alone finds
    // nothing. The group is the cards' shared parent.
    this.feeOptions = page.getByRole('button', { name: /^(Slow|Medium|Fast)\b/ });
    this.deliverySpeed = this.feeOptions.first().locator('xpath=..');
    this.failure = page.getByTestId('payment-failure');
    this.success = page.getByTestId('payment-success');
    this.unconfirmed = page.getByTestId('payment-unconfirmed');
    this.lnurlAmountInput = sheet.getByPlaceholder(/^Between .* sats$/);
    this.insufficientFunds = page.getByText('Insufficient funds');
    this.sendAll = topSheet(page).getByRole('button', { name: 'Send All' });
    this.usdHeading = page.getByRole('heading', { name: /Send USD/i });
    this.noRoutes = page.getByText(/no cross-chain routes available/i);
    this.usdContinue = sheet.getByRole('button', { name: 'Continue', exact: true });

    this.amountRow = sheet.getByText('Amount', { exact: true });
    this.feeRow = sheet.getByText(/^Network fee$|^Fee$/);
    this.totalRow = sheet.getByText('Total', { exact: true });
    this.fiatEquivalent = page.getByTestId('send-fiat-equivalent');

    this.withdrawAmountInput = this.lnurlAmountInput;
    this.withdrawReceive = sheet.getByRole('button', { name: 'Receive', exact: true });
    this.withdrawNoAmount = sheet.getByText('This withdraw link has no valid amount Glow can receive.');
    this.withdrawWaiting = sheet.getByText('Waiting for payment...');
  }

  /** The withdraw screen's range, "10 to 20 sats". */
  withdrawRange(minSats: number, maxSats: number): Locator {
    const grouped = (n: number) => n.toLocaleString('en-US').replace(/,/g, ' ');
    return topSheet(this.page).getByText(`${grouped(minSats)} to ${grouped(maxSats)} sats`, { exact: true });
  }

  /** "from demo.lnbits.com": where the withdraw screen says the money comes from. */
  withdrawSource(host: string): Locator {
    return topSheet(this.page).getByText(`from ${host}`, { exact: true });
  }

  /** A message in the open sheet, such as "Amount must be at least ₿100". */
  message(text: string | RegExp): Locator {
    return topSheet(this.page).getByText(text);
  }

  /** The comment box on a Lightning address payment, when the service takes one. */
  get comment(): Locator {
    return topSheet(this.page).getByPlaceholder('Add a message...');
  }

  /** A message on the withdraw screen, such as "Amount must be at least ₿10". */
  withdrawMessage(text: string | RegExp): Locator {
    return topSheet(this.page).getByText(text);
  }

  /** Clear the withdraw amount and type a new one key by key, as a user does. */
  async typeWithdrawAmount(sats: number): Promise<void> {
    await this.withdrawAmountInput.clear();
    await this.withdrawAmountInput.pressSequentially(String(sats), { delay: 150 });
  }

  /**
   * A quick-amount button by the value it offers. The values are not fixed:
   * they come from a ladder scaled to what the wallet can spend, so they are
   * read off the screen rather than assumed.
   */
  quickAmount(sats: number): Locator {
    const grouped = sats.toLocaleString('en-US').replace(/,/g, ' ');
    return topSheet(this.page).getByRole('button', { name: new RegExp(`${grouped}$`) }).first();
  }

  /** The amounts currently offered, in the order they are shown. */
  async quickAmountValues(): Promise<number[]> {
    const labels = await topSheet(this.page)
      .getByRole('button')
      .filter({ hasText: /^₿\s*[\d\s]+$/ })
      .allInnerTexts();
    return labels
      .map((label) => Number(label.replace(/[^\d]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
  }

  /**
   * Whether the confirm screen's own arithmetic holds: the amount plus the fee
   * is the total leaving the wallet. A breakdown that does not add up is worse
   * than none, because it is believed.
   */
  async breakdownAddsUp(): Promise<boolean> {
    const [amount, fee, total] = await Promise.all([
      this.rowSats(this.amountRow),
      this.rowSats(this.feeRow),
      this.rowSats(this.totalRow),
    ]);
    if (amount === null || fee === null || total === null) return false;
    return amount + fee === total;
  }

  /** The fee on the confirm screen, in sats; null when none is shown. */
  async feeSats(): Promise<number | null> {
    return this.rowSats(this.feeRow);
  }

  /** The total on the confirm screen's breakdown, in sats; null when none is shown. */
  async totalSats(): Promise<number | null> {
    return this.rowSats(this.totalRow);
  }

  private async rowSats(row: Locator): Promise<number | null> {
    const line = await row
      .locator('xpath=..')
      .innerText()
      .catch(() => '');
    const digits = line.replace(/[^\d]/g, '');
    return digits === '' ? null : Number(digits);
  }

  /** A dollar preset on the USD send screen, for example $5. */
  usdPreset(dollars: number): Locator {
    return topSheet(this.page).getByRole('button', { name: `$${dollars}`, exact: true });
  }

  /** The dollar presets currently offered, in the order shown. */
  async usdQuickAmountValues(): Promise<number[]> {
    const labels = await topSheet(this.page)
      .getByRole('button')
      .filter({ hasText: /^\$\d+(\.\d+)?$/ })
      .allInnerTexts();
    return labels
      .map((label) => Number(label.replace(/[^\d.]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
  }

  async enterDestination(destination: string): Promise<void> {
    this.destination = destination;
    await this.destinationInput.fill(destination);
    await this.continueButton.click();
  }

  /**
   * Paste a destination into the field, as a long press and Paste does. Glow
   * takes a paste straight on, with no Continue: a destination that names its
   * own amount goes on by itself to its confirm or delivery-speed step.
   */
  async pasteDestination(destination: string): Promise<void> {
    this.destination = destination;
    await this.destinationInput.focus();
    await this.destinationInput.evaluate((field, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, destination);
  }

  forgetDestination(): void {
    this.destination = null;
  }

  /**
   * Confirm the payment on screen: the one tap on Send that moves money. On
   * mainnet it is refused unless the destination is wallet A, wallet B or one
   * of the tester's own (src/utils/safety.ts). Tests press Confirm only through
   * here; the planner refuses mainnet while any test does otherwise.
   */
  async confirm(options: { timeout?: number } = {}): Promise<void> {
    assertMayPay(this.network, this.destination, 'confirm a payment');
    await this.confirmButton.click(options);
  }

  /**
   * Send the quoted dollars to another chain: the quote's Send, which has no
   * test id (CrossChainWorkflow). The one way tests tap it, behind its own
   * lock (`assertMayPayCrossChain`): the tester's Ethereum address, their yes for the
   * run, and the dollar cap, or Send All's own yes.
   */
  async sendDollars(usd: number | 'all'): Promise<void> {
    assertMayPayCrossChain(this.network, this.destination, usd);
    await topSheet(this.page).getByRole('button', { name: 'Send', exact: true }).click();
  }

  /** An impatient double tap on Confirm, the second one forced through. */
  async confirmTwice(): Promise<void> {
    assertMayPay(this.network, this.destination, 'confirm a payment');
    await this.confirmButton.click();
    await this.confirmButton.click({ force: true, timeout: 5_000 }).catch(() => {});
  }
  /**
   * The Continue that belongs to whichever step is on screen.
   *
   * The destination step has `continue-button`; the amount step and the
   * on-chain fee step do not, and are reached by the button's name instead.
   */
  get stepContinue(): Locator {
    return topSheet(this.page).getByRole('button', { name: 'Continue', exact: true }).last();
  }

  /** Enter an amount and move on, from the amount step. */
  async enterAmount(sats: number | string): Promise<void> {
    await this.amountInput.fill(String(sats));
    await this.stepContinue.click();
  }

  /**
   * Pay a Lightning address, from Send already open: the address, an amount,
   * Continue, Confirm. Returns once Glow says the payment went through.
   */
  async payLightningAddress(address: string, sats: number): Promise<void> {
    // The lock sees where, not how much: Cash App's cap is held here.
    if (address.trim().toLowerCase() === CASHAPP_CASHTAG && sats > CASHAPP_CAP_SATS) {
      throw new Error(`Safety lock: ${sats} sats to ${CASHAPP_CASHTAG}, at most ${CASHAPP_CAP_SATS}. Nothing was paid.`);
    }
    await this.enterDestination(address);
    await this.lnurlAmountInput.fill(String(sats));
    await this.stepContinue.click();
    await this.confirm({ timeout: 60_000 });
    await this.success.or(this.failure).first().waitFor({ timeout: 180_000 });
    if (await this.failure.isVisible()) {
      throw new Error(`Paying ${address} failed: ${(await this.failure.innerText()).trim()}`);
    }
  }

  /** Pick a fee rate on the on-chain fee step, then move on. */
  async chooseFee(rate: 'Slow' | 'Medium' | 'Fast'): Promise<void> {
    await this.page.getByRole('button', { name: new RegExp(`^${rate}\\b`) }).click();
    await this.stepContinue.click();
  }

  /**
   * What a rate costs on the on-chain fee step, read off its card ("Medium
   * ₿ 1 950") before anything is chosen.
   */
  async feeFor(rate: 'Slow' | 'Medium' | 'Fast'): Promise<number> {
    const card = this.page.getByRole('button', { name: new RegExp(`^${rate}\\b`) });
    await card.waitFor({ timeout: 60_000 });
    return Number((await card.innerText()).replace(/[^\d]/g, ''));
  }

}

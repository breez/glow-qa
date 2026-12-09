import type { Locator, Page } from '@playwright/test';
import type { Network } from './GlowApp';

/** The sats in the last "₿ 1 950" on a piece of text, which may carry other numbers too. */
export function satsShown(text: string): number | null {
  const all = [...text.matchAll(/₿\s*(\d[\d \u00a0\u202f]*)/g)];
  const last = all.at(-1)?.[1];
  return last ? Number(last.replace(/\D/g, '')) : null;
}

type Speed = 'Instant delivery' | 'Expedited delivery' | 'Standard delivery';

/**
 * An on-chain deposit waiting for the user, and what they can do about it.
 *
 * A deposit claims itself while the network fee stays under the limit in
 * Settings. Above it, the deposit is not an error and Glow does not present it
 * as one: it sits under "Pending Approval" reading "Tap to claim", and the
 * user either waits for fees to fall — it claims itself then — or opens it and
 * pays the higher fee knowingly.
 *
 * These locators first looked for failure wording ("Claim Failed", "did not go
 * through"), which appears nowhere in the app and failed 27 tests across the
 * whole spec while the feature worked correctly.
 */
export class Deposits {
  /** A deposit awaiting the user: "Pending Approval" / "Tap to claim". */
  readonly pending: Locator;
  /**
   * The deposit row itself. "Pending Approval" is a heading and swallows a
   * click, so opening the detail has to go through the row under it.
   */
  readonly pendingRow: Locator;
  /** A deposit row that is still confirming: present from the first sync, with no prompt on it. */
  readonly unclaimedRow: Locator;
  readonly amount: Locator;
  readonly transactionId: Locator;
  /** Why it is waiting, stated as the action available rather than a failure. */
  readonly claimPrompt: Locator;
  readonly speed: Locator;
  readonly claim: Locator;
  readonly rejectButton: Locator;
  /** Only present once a rejected deposit is waiting to be refunded. */
  readonly getRefundEntry: Locator;
  /** Deposit rows that have not reached the balance yet, in either section. */
  readonly unsettled: Locator;

  constructor(
    private readonly page: Page,
    private readonly network: Network = 'regtest'
  ) {
    /*
     * "Tap to claim" is NOT the unclaimed state. `depositNeedsAction` is
     * `deposit.isMature && deposit.claimError`, so that wording appears only
     * once a deposit has matured *and* failed to claim. A deposit still
     * gaining confirmations is `isMature === false` and carries no subtitle at
     * all — no prompt, no time-ago, because it has no time of its own yet.
     *
     * Waiting on the prompt therefore waits for the opposite of zero
     * confirmations, which is why the instant-claim flow was never reached.
     * `pending` keeps the old meaning for the fee-blocked tests that want it;
     * `unclaimedRow` is the one that finds a deposit still in the mempool.
     */
    this.pending = page.getByText(/Tap to claim|Pending Approval/i);
    this.pendingRow = page
      .getByRole('listitem')
      .filter({ hasText: /Tap to claim/i })
      .first();
    this.unclaimedRow = page.getByTestId('transaction-item').first();
    this.amount = page.getByText(/sats|₿/).first();
    this.transactionId = page.getByText(/Transaction ID/i);
    this.claimPrompt = page.getByText(/Tap to claim/i).first();
    this.speed = page.getByTestId('delivery-speed');
    // The detail sheet offers "Approve" and "Reject", not a "Claim" button.
    this.claim = page.getByRole('button', { name: /^(Approve|Claim)/i }).first();
    this.rejectButton = page.getByRole('button', { name: /Reject/i }).first();
    this.getRefundEntry = page.getByRole('button', { name: /Get Refund|Refund/i }).first();
    this.unsettled = page
      .getByTestId('transaction-item')
      .filter({ hasText: /Confirming|Processing|Tap to claim/ });
  }

  /**
   * The deposit row for an exact amount, "+₿ 3 001": how the mainnet on-chain
   * flows tell their two deposits apart.
   */
  row(sats: number): Locator {
    const grouped = sats.toLocaleString('en-US').replace(/,/g, '\\s?');
    return this.unsettled.filter({
      has: this.page.getByTestId('transaction-amount').filter({ hasText: new RegExp(`₿\\s*${grouped}$`) }),
    });
  }

  /** Open the deposit of that amount, whatever state it is in. */
  async openRow(sats: number): Promise<void> {
    await this.row(sats).first().click();
    await this.transactionId.waitFor({ timeout: 60_000 });
  }

  /**
   * What the two speeds cost, read off their rows without touching either:
   * on mainnet a tap on the early row can commit to paying for it.
   */
  async speedFees(): Promise<{ standard: number | null; early: number | null }> {
    const read = async (row: Locator) =>
      (await row.isVisible().catch(() => false)) ? satsShown(await row.innerText()) : null;
    return { standard: await read(this.speedOption('Standard delivery')), early: await read(this.earlyOption) };
  }

  /** The figure on the breakdown's "Network fee" row, once a deposit is priced or held. */
  async networkFee(): Promise<number | null> {
    const label = this.page.getByText('Network fee', { exact: true }).last();
    await label.waitFor({ timeout: 60_000 });
    const row = await label.locator('xpath=..').innerText();
    // A zero is printed as a bare "0", without the ₿.
    return satsShown(row) ?? (/(^|\s)0\s*$/.test(row) ? 0 : null);
  }

  /**
   * Choose a speed on a confirming deposit.
   *
   * On mainnet the early rows are refused here: tapping Expedited commits the
   * deposit to being fronted at that price once it is deep enough, and the tester
   * ruled fast delivery out on mainnet (2026-10-12). The planner refuses
   * mainnet while any test taps a speed row directly.
   */
  async chooseSpeed(speed: Speed): Promise<void> {
    if (this.network === 'mainnet' && speed !== 'Standard delivery') {
      throw new Error(`Safety lock: ${speed} is never chosen on mainnet. It is paid for.`);
    }
    await this.speedOption(speed).click();
  }

  /**
   * Approve a held deposit at the fee its panel quotes, if that fee is no more
   * than `maxFee`. Returns the fee, and whether it was approved. Matured, a
   * deposit has only the Standard claim left, so this never buys speed.
   */
  async approve(maxFee = Infinity): Promise<{ fee: number | null; approved: boolean }> {
    const approve = this.page.getByRole('button', { name: 'Approve', exact: true });
    await approve.waitFor({ timeout: 60_000 });
    const fee = await this.networkFee();
    // An unread fee is only a reason to stop when there is a cap to keep.
    const tooDear = fee === null ? maxFee !== Infinity : fee > maxFee;
    if (tooDear) return { fee, approved: false };
    await approve.click();
    return { fee, approved: true };
  }

  /**
   * A delivery-speed row.
   *
   * The early route is labelled "Instant delivery" only once it can actually
   * be claimed; before that it reads "Expedited delivery". A deposit sitting at
   * zero confirmations is often in that second state, so leaving it out made
   * the row unfindable in exactly the case worth testing.
   */
  speedOption(name: 'Instant delivery' | 'Expedited delivery' | 'Standard delivery'): Locator {
    // `<button role="radio" aria-checked>` inside the "Speed" radiogroup, named
    // by its own text. Looking for a button role, or a label, found nothing.
    return this.page.getByRole('radio', { name: new RegExp(name) }).first();
  }

  /** Either wording of the early row, for when readiness is what is being measured. */
  get earlyOption(): Locator {
    return this.speedOption('Instant delivery').or(this.speedOption('Expedited delivery')).first();
  }

  /** The Standard row's detail, which names the confirmations still to wait. */
  get standardWait(): Locator {
    return this.speedOption('Standard delivery');
  }

  async open(): Promise<void> {
    await this.pendingRow.click();
    await this.transactionId.waitFor({ timeout: 60_000 });
  }

  /** Open a deposit that has not matured yet, where the speed choice lives. */
  async openUnclaimed(): Promise<void> {
    await this.unclaimedRow.click();
    await this.transactionId.waitFor({ timeout: 60_000 });
  }

  /** Rejecting hands the deposit to the refund queue, so it is confirmed. */
  async reject(): Promise<void> {
    await this.rejectButton.click();
    const confirm = this.page.getByRole('button', { name: /^(Reject|Confirm|Yes)$/i }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await this.page.waitForTimeout(3_000);
  }
}

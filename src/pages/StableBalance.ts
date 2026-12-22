import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';

/**
 * The USD balance feature, reached from the pill beside the balance.
 *
 * This converts the wallet's actual balance between bitcoin and a USD-pegged
 * token. It is not a display preference: money moves and a fee is charged, so
 * the disclaimer and the fee confirmation are part of the flow rather than
 * decoration.
 */
export class StableBalance {
  /** The pill beside the balance. Its name says which way it would convert. */
  readonly toggle: Locator;
  readonly feeConfirm: Locator;
  readonly confirmButton: Locator;
  readonly cancelButton: Locator;
  readonly balanceLabel: Locator;
  /** The first-time disclaimer's way on, and the fee step's. */
  readonly enable: Locator;
  readonly confirm: Locator;
  /** "Conversion fee: …" on the fee step, once the estimate is in. */
  readonly feeLine: Locator;
  /** Said instead of a fee when there is nothing worth converting. */
  readonly tooLow: Locator;
  /** The explanation's title, shown until a browser has tapped Enable once. */
  readonly explanation: Locator;
  /** Glow's question when the wallet holds dollars this browser is not in USD mode for. */
  readonly restorePrompt: Locator;

  constructor(private readonly page: Page) {
    this.toggle = page.getByRole('button', { name: /^Switch balance to/ });
    this.feeConfirm = page.getByText(/fee/i).first();
    // StableBalanceDisclaimer offers exactly Cancel and Enable, in a dialog
    // rather than a sheet, so it is neither named "Confirm" nor inside
    // topSheet. Accepting only Confirm/Continue/Convert failed 28 tests on
    // a warning the app shows correctly.
    this.confirmButton = page.getByRole('button', { name: /^(Enable|Confirm|Convert)$/ }).first();
    // The disclaimer is a dialog, not a sheet, so it has no sheet Close: it
    // offers Cancel beside Enable, and that is the way back out.
    this.cancelButton = page.getByRole('button', { name: 'Cancel', exact: true }).first();
    this.balanceLabel = page.getByText(/^(SATS|USDB|USD)$/);
    this.enable = page.getByRole('button', { name: 'Enable', exact: true });
    this.confirm = page.getByRole('button', { name: 'Confirm', exact: true });
    this.feeLine = page.getByText(/^Conversion fee:/);
    this.tooLow = page.getByText('Balance too low to convert: it will remain as change');
    this.explanation = page.getByText('Stable Balance', { exact: true });
    this.restorePrompt = page.getByText('USD Balance Detected', { exact: true });
  }

  /** Forget this browser's answer to "USD Balance Detected", so Glow asks again on the next load. */
  async forgetRestoreAnswer(): Promise<void> {
    await this.page.evaluate(() => {
      localStorage.removeItem('stable_balance_restore_acknowledged');
      localStorage.removeItem('stable_balance_restore_prompted');
    });
  }

  /** Remember the explanation as seen, so the pill goes straight to converting. */
  async acceptExplanation(): Promise<void> {
    await this.page.evaluate(() => localStorage.setItem('stable_balance_disclaimer_accepted', 'true'));
  }

  /** Forget that this browser has seen the explanation, as on a first visit. */
  async forgetExplanation(): Promise<void> {
    await this.page.evaluate(() => localStorage.removeItem('stable_balance_disclaimer_accepted'));
  }

  /**
   * Convert the whole balance the way a user does: the pill, the disclaimer
   * if this browser has not accepted it yet, then the fee step, then Confirm.
   *
   * Real money: the fee on screen is read before anything is confirmed, and a
   * fee above `max` (dollars or sats, whichever the screen shows) is cancelled
   * rather than paid. Says which happened, and the fee as shown.
   */
  async convert(
    max: { usd: number; sats: number },
    { allowNothingToConvert = false } = {}
  ): Promise<{ fee: string; paid: boolean }> {
    await this.toggle.click();
    await this.enable.or(this.feeLine).or(this.tooLow).first().waitFor({ timeout: 60_000 });
    if (await this.enable.isVisible()) await this.enable.click();

    await this.feeLine.or(this.tooLow).first().waitFor({ timeout: 90_000 });
    // Nothing held in the unit being left: Confirm only switches the mode, and
    // no money moves. Taken only when the caller says so (E6 switching back).
    if (await this.tooLow.isVisible()) {
      if (!allowNothingToConvert) {
        await this.cancelButton.click();
        return { fee: 'none: nothing to convert', paid: false };
      }
      await this.confirm.click();
      return { fee: 'none: nothing to convert', paid: true };
    }
    const fee = (await this.feeLine.innerText()).replace(/^Conversion fee:\s*/, '').trim();
    const amount = Number(fee.replace(/[^\d.]/g, ''));
    const inDollars = /\$|USD/i.test(fee);
    const tooHigh = !Number.isFinite(amount) || amount > (inDollars ? max.usd : max.sats);
    if (tooHigh) {
      await this.cancelButton.click();
      return { fee, paid: false };
    }
    await this.confirm.click();
    return { fee, paid: true };
  }

  /** Which unit the balance is being held in, read off the pill. */
  async currentUnit(): Promise<string> {
    const label = (await this.toggle.getAttribute('aria-label')) ?? (await this.toggle.innerText());
    // The pill offers the other unit, so the one it names is not the current one.
    return /USD/i.test(label) ? 'SATS' : 'USD';
  }
}

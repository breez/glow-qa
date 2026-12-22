import type { Download, Locator, Page } from '@playwright/test';
import { stoppedMoving, topSheet } from './sheet';

/**
 * Moving the balance on-chain without the Spark operators.
 *
 * A last resort, used when Spark stops operating. The app is honest about the
 * cost up front: fees paid from another wallet, a destination address, and
 * days of waiting on timelocks. Those warnings are the part most worth
 * testing, because someone reaching this screen is already in trouble.
 */
export class UnilateralExit {
  readonly heading: Locator;
  readonly warning: Locator;
  readonly requirements: Locator;
  readonly advanced: Locator;

  readonly start: Locator;
  readonly destinationInput: Locator;
  readonly destinationContinue: Locator;
  readonly paste: Locator;
  readonly scan: Locator;

  readonly getQuote: Locator;
  readonly quoteContinue: Locator;
  readonly quoteDestination: Locator;
  readonly fundingAddress: Locator;
  readonly build: Locator;
  readonly rebuild: Locator;
  readonly stages: Locator;
  readonly status: Locator;
  readonly tracker: Locator;
  readonly eta: Locator;
  readonly refusal: Locator;

  /** Advanced, wherever an exit can be started or is running: the exit's data as a file. */
  readonly saveBackup: Locator;
  readonly restoreBackup: Locator;
  readonly backupFile: Locator;
  readonly backupResult: Locator;
  readonly backupError: Locator;

  /** Waiting for the exit fee, then starting the exit. */
  readonly sendFromAnotherWallet: Locator;
  readonly waitingForPayment: Locator;
  readonly feeReceived: Locator;
  readonly startExit: Locator;
  readonly cancel: Locator;
  readonly copyFeeAddress: Locator;
  /** What has reached the fee address so far, under the amount still asked for. */
  readonly feeStatus: Locator;
  readonly nothingToExit: Locator;
  /** A running exit, at a higher fee: Advanced, the top-up it asks for, and Continue Exit. */
  readonly bumpFee: Locator;
  readonly needsMore: Locator;
  readonly topUp: Locator;
  /** Why the build Glow ran by itself on the top-up screen failed, for a reason other than a shortfall. */
  readonly buildError: Locator;
  /** Said once, under the tracker of an exit just started. */
  readonly closeHint: Locator;
  /** An exit Glow could not check on-chain, on a wallet whose rebuild waits for a tap (#527). */
  readonly couldNotCheck: Locator;
  /** Why the tap on Update & Continue Exit failed, in place of what it explained. */
  readonly updateError: Locator;
  /** The activity row of an exit under way, and a finished exit's details. */
  readonly activeRow: Locator;
  readonly inProgressRow: Locator;
  readonly finishedRow: Locator;
  readonly details: Locator;

  constructor(private readonly page: Page) {
    // Scoped to the sheet: while an exit runs, the wallet's activity list
    // behind it heads that exit's row with the same words.
    this.heading = topSheet(page).getByRole('heading', { name: 'Unilateral Exit' });
    this.warning = page.getByText('Use this only if Spark stops operating');
    this.requirements = page.getByText('What you need');
    this.advanced = page.getByRole('button', { name: 'Advanced' });

    this.start = page.getByTestId('unilateral-exit-start');
    this.destinationInput = page.getByRole('textbox').first();
    this.destinationContinue = page.getByTestId('unilateral-exit-destination-continue');
    // Scoped to the sheet and matched exactly: the wallet screen behind the
    // exit carries its own scan control, labelled "Scan QR Code", and an
    // unanchored name match resolves to both of them.
    this.paste = topSheet(page).getByRole('button', { name: 'Paste', exact: true });
    this.scan = topSheet(page).getByRole('button', { name: 'Scan', exact: true });

    this.getQuote = page.getByTestId('unilateral-exit-get-quote');
    this.quoteContinue = page.getByTestId('unilateral-exit-quote-continue');
    this.quoteDestination = page.getByTestId('unilateral-exit-quote-destination');
    this.fundingAddress = page.getByTestId('unilateral-exit-funding-address');
    this.build = page.getByTestId('unilateral-exit-build');
    // "Update & Continue Exit", under an exit that waits for the user to update it.
    this.rebuild = page.getByTestId('unilateral-exit-rebuild');
    this.stages = page.getByTestId('unilateral-exit-stages');
    this.status = page.getByTestId('unilateral-exit-status');
    this.tracker = page.getByTestId('unilateral-exit-tracker');
    this.eta = page.getByTestId('unilateral-exit-eta');
    // There is no test id for this. `submitDestination` sets one of two
    // strings and `DestinationField` renders it in a plain error alert, so the
    // wording is the only handle the app offers.
    /*
     * #451 (merged 2026-09-21) added a network check with its own wording:
     * `That is a <network> address. Enter a <network> Bitcoin address.` The
     * older messages are kept because the shape-only failures still use them.
     */
    this.refusal = page.getByText(
      /That is a \w+ address\. Enter a \w+ Bitcoin address|That is not an on-chain Bitcoin address|Enter a Bitcoin address/,
    );

    this.saveBackup = page.getByTestId('unilateral-exit-backup-save');
    this.restoreBackup = page.getByTestId('unilateral-exit-backup-restore');
    this.backupFile = page.getByTestId('unilateral-exit-backup-file');
    this.backupResult = page.getByTestId('unilateral-exit-backup-result');
    this.backupError = page.getByTestId('unilateral-exit-backup-error');

    this.sendFromAnotherWallet = page.getByText('Send from another wallet');
    this.waitingForPayment = page.getByText('Waiting for your payment');
    this.feeReceived = page.getByRole('heading', { name: 'Exit fee received' });
    this.startExit = page.getByTestId('unilateral-exit-start-exit');
    this.cancel = page.getByTestId('unilateral-exit-cancel');
    this.copyFeeAddress = this.fundingAddress.getByTestId('copy-button');
    this.feeStatus = page.getByTestId('unilateral-exit-pending-status');
    this.bumpFee = page.getByTestId('unilateral-exit-bump-fee');
    // "Network fees went up" when the network rose past the exit's own rate.
    this.needsMore = page.getByText(/^(The exit needs more|Network fees went up)$/);
    this.topUp = page.getByTestId('unilateral-exit-top-up');
    this.buildError = page.getByTestId('unilateral-exit-build-error');
    this.nothingToExit = page.getByText('Nothing here to exit');
    this.closeHint = page.getByText('You can close this. Open Glow regularly until the exit finishes.');
    this.updateError = page.getByTestId('unilateral-exit-continue-error');
    this.couldNotCheck = page.getByText(
      /Glow couldn.t check part of your exit on-chain\. Please update your unilateral exit to continue\./,
    );
    // "Update needed" / "Tap to update" when it waits for the tap, else "Transactions in progress".
    this.activeRow = page.getByTestId('unilateral-exit-entry');
    this.inProgressRow = page.getByText('Transactions in progress');
    // Listed as "BTC Transfer", the same name a deposit gets: the test id is what tells them apart.
    this.finishedRow = page.getByTestId('unilateral-exit-complete');
    this.details = page.getByTestId('unilateral-exit-details');
  }

  /** One of the three fee rates on the fee step. */
  speed(name: 'Slow' | 'Medium' | 'Fast'): Locator {
    return topSheet(this.page).getByText(name, { exact: true });
  }

  /** One fee rate's sat/vB, as its card on the fee step reads. */
  async rate(name: 'Slow' | 'Medium' | 'Fast'): Promise<number> {
    const card = topSheet(this.page).getByRole('button', { name: new RegExp(`^${name}`) });
    const rate = (await card.innerText()).match(/(\d+(?:\.\d+)?)\s*sat\/vB/)?.[1];
    if (!rate) throw new Error(`No sat/vB on the ${name} card`);
    return Number(rate);
  }

  /** The sats Glow asks to be sent to the exit fee address: for a new exit, or to continue one at a higher fee. */
  async askedSats(label: 'Send from another wallet' | 'Send to Continue Exit' = 'Send from another wallet'): Promise<number> {
    const text = await topSheet(this.page).innerText();
    const after = text.slice(text.indexOf(label));
    const digits = after.match(/₿\s*(\d[\d \u00a0\u202f]*)/)?.[1];
    if (!digits) throw new Error(`No amount beside "${label}"`);
    return Number(digits.replace(/\D/g, ''));
  }

  /**
   * Opening Advanced grows the sheet, which then slides up to fit. A tap made
   * while it moves is pressed on Save and released about 50 px higher, on
   * Restore, so nothing is tapped at all: no file, no message (I10, I11,
   * Safari, 2026-11-10). Both buttons showing and standing still come first.
   */
  private async advancedOpen(button: Locator): Promise<void> {
    await this.restoreBackup.waitFor();
    await stoppedMoving(button);
  }

  /** Save exit data, from an open Advanced section. The file is the test's to delete. */
  async saveBackupFile(): Promise<Download> {
    await this.advancedOpen(this.saveBackup);
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.saveBackup.click()]);
    return download;
  }

  /** Restore exit data, from an open Advanced section, picking the file as a user would. */
  async restoreBackupFile(file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
    await this.advancedOpen(this.restoreBackup);
    const [chooser] = await Promise.all([this.page.waitForEvent('filechooser'), this.restoreBackup.click()]);
    await chooser.setFiles(file);
  }

  /** What the tracker says, as read off the screen. */
  async trackerReading(): Promise<TrackerReading> {
    const text = await this.tracker.innerText();
    const processed = text.match(/Processed transactions\s*(\d+)\s*\/\s*(\d+)/);
    const amount = text.match(/(?:Processing|Paused)\D*?(\d[\d \u00a0\u202f]*)/)?.[1];
    return {
      paused: /^\s*Paused/m.test(text),
      amountSat: amount ? Number(amount.replace(/\D/g, '')) : null,
      // Gone while Glow retries what an exit left behind: nothing left to count down.
      daysLeft: (await this.eta.count()) ? (await this.eta.innerText()).trim() : null,
      processed: processed ? Number(processed[1]) : null,
      total: processed ? Number(processed[2]) : null,
      status: (await this.status.innerText()).trim(),
    };
  }
}

export interface TrackerReading {
  paused: boolean;
  amountSat: number | null;
  daysLeft: string | null;
  processed: number | null;
  total: number | null;
  status: string;
}

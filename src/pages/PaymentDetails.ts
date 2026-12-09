import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';

/**
 * What a payment shows once it is in the history and the user taps it.
 *
 * Different kinds of payment carry different fields, and this is where the
 * description of a payment lives: it is deliberately not on the confirm
 * screen, so this is the only place it can be checked.
 */
export class PaymentDetails {
  /** The sheet's own title: whatever the payment is called. Always present. */
  readonly heading: Locator;
  readonly amount: Locator;
  readonly fee: Locator;
  readonly dateTime: Locator;
  readonly network: Locator;

  /** Lightning */
  readonly description: Locator;
  readonly invoice: Locator;
  readonly preimage: Locator;
  readonly destinationPubkey: Locator;
  readonly lightningAddress: Locator;
  /** The Lightning address a received payment came in on. */
  readonly receivedOnAddress: Locator;

  /** LNURL */
  readonly lnurlPayment: Locator;
  readonly comment: Locator;
  readonly message: Locator;
  readonly url: Locator;
  readonly successAction: Locator;

  /** On-chain */
  readonly transactionId: Locator;
  readonly recipientAddress: Locator;

  /** Tokens and stable balance */
  readonly conversionDetails: Locator;
  readonly convertedAmount: Locator;
  readonly initialAmount: Locator;
  readonly receivedAmount: Locator;
  readonly provider: Locator;
  readonly conversionId: Locator;

  /**
   * The value beside a labelled row.
   *
   * `PaymentInfoRow` is a flex row: the label sits in a span inside a left
   * div, the value in a `font-mono` span that is that div's next sibling.
   * Needed because a value like a description also appears in the list row
   * behind the sheet and in the sheet heading, so matching on its text alone
   * is a strict-mode violation.
   */
  valueFor(label: string): Locator {
    return this.page
      .getByText(label, { exact: true })
      .locator('xpath=../following-sibling::span');
  }

  constructor(private readonly page: Page) {
    const field = (label: string) => page.getByText(label, { exact: true });

    this.heading = topSheet(page).getByRole('heading').first();
    this.amount = field('Amount');
    this.fee = field('Fee');
    this.dateTime = field('Date & Time');
    this.network = field('Network');

    this.description = field('Description');
    this.invoice = field('Invoice');
    this.preimage = field('Payment Preimage');
    this.destinationPubkey = field('Destination Public Key');
    this.lightningAddress = field('Lightning Address');
    this.receivedOnAddress = field('Address');

    this.lnurlPayment = field('LNURL Payment');
    this.comment = field('Comment');
    this.message = field('Message');
    this.url = field('URL');
    this.successAction = field('Success Action');

    this.transactionId = field('Transaction ID');
    this.recipientAddress = field('Recipient Address');

    this.conversionDetails = field('Conversion Details');
    this.convertedAmount = field('Converted Amount');
    this.initialAmount = field('Initial Amount');
    this.receivedAmount = field('Received Amount');
    this.provider = field('Provider');
    this.conversionId = field('Conversion ID');
  }

  /** The value shown beside a labelled field. */
  value(label: string): Locator {
    return this.page
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .last();
  }

  async close(): Promise<void> {
    await this.page.getByRole('button', { name: 'Close' }).last().click();
  }
}

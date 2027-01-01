import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';
import { readClipboard } from '../utils/clipboard';
import { rememberOwn } from '../utils/safety';

/**
 * Receive offers Lightning and Bitcoin. On regtest the Lightning tab cannot
 * serve a lightning address (the address service is mainnet only) and says so,
 * but invoices and on-chain addresses both work.
 */
export class ReceiveSheet {
  readonly heading: Locator;

  /** Top level: which asset is being received. */
  readonly btcTab: Locator;
  readonly usdTab: Locator;

  /** Inside BTC: how the bitcoin should arrive. */
  readonly lightningTab: Locator;
  readonly bitcoinTab: Locator;
  readonly methodSwitch: Locator;

  /** USD is a cross-chain receive, which needs a route to exist. */
  readonly usdAmountInput: Locator;
  readonly usdContinue: Locator;
  readonly noRoutes: Locator;

  readonly lightningAddress: Locator;
  readonly lightningAddressUnsupported: Locator;
  readonly unsupportedHeading: Locator;

  readonly showAmountPanel: Locator;
  readonly amountInput: Locator;
  readonly descriptionInput: Locator;
  readonly generateInvoice: Locator;
  readonly invoiceHeading: Locator;
  readonly invoiceText: Locator;
  readonly invoiceError: Locator;
  /**
   * The unit beside the amount: ₿ while typing sats, the chosen currency's
   * symbol after a tap. Only there once that currency's rate has loaded.
   */
  readonly amountUnit: Locator;

  /** The sheet header's arrow: the way back from a created invoice (#497). */
  readonly headerBack: Locator;

  /**
   * Editing the Lightning address's name, mainnet only. Save on a wallet that
   * already has an address asks first ("will stop receiving payments"), then
   * checks the name is free before taking it.
   */
  readonly editAddress: Locator;
  readonly usernameInput: Locator;
  readonly saveAddress: Locator;
  readonly confirmAddressChange: Locator;
  readonly usernameTaken: Locator;

  readonly bitcoinAddress: Locator;
  readonly sparkAddress: Locator;
  readonly copyButton: Locator;
  /** The truncated value on screen, without the Copy label beside it. */
  readonly displayedValue: Locator;

  /**
   * `owner` says which mainnet wallet is on this page, so what A and B hand
   * out here is what the safety lock lets the suite pay (src/utils/safety.ts).
   */
  constructor(
    private readonly page: Page,
    private readonly owner: () => string | null = () => null
  ) {
    this.heading = page.getByRole('heading', { name: 'Receive' });
    this.btcTab = page.getByTestId('btc-tab');
    this.usdTab = page.getByTestId('usd-tab');
    this.lightningTab = page.getByTestId('lightning-tab');
    this.bitcoinTab = page.getByTestId('bitcoin-tab');
    // The switch beside the code says which way it would flip, like the
    // balance pill: "Switch to On-chain" means Lightning is showing.
    this.methodSwitch = topSheet(page).getByRole('button', { name: /^Switch to / });

    this.usdAmountInput = page.getByTestId('cross-chain-receive-amount-input');
    this.usdContinue = page.getByTestId('cross-chain-receive-continue');
    this.noRoutes = page.getByText(/no cross-chain routes available/i);

    this.lightningAddress = page.getByTestId('lightning-address-text');
    this.lightningAddressUnsupported = page.getByTestId('lightning-address-unsupported');
    this.unsupportedHeading = page.getByRole('heading', { name: 'Lightning addresses unavailable' });

    this.showAmountPanel = page.getByTestId('show-amount-panel-button');
    this.amountInput = page.getByTestId('invoice-amount-input');
    this.descriptionInput = page.getByPlaceholder("What's this for?");
    this.generateInvoice = page.getByTestId('generate-invoice-button');
    this.invoiceHeading = page.getByRole('heading', { name: 'Create Invoice' });
    this.invoiceText = page.getByTestId('lightning-invoice-text');
    // Glow tags this message `invoice-error-message`, but the component it
    // goes on drops the tag, so the message is known by its wording: every
    // one the invoice panel can say.
    this.invoiceError = topSheet(page).getByText(
      /^(Could not reach the network|Failed to create invoice|Invalid amount|Please enter a valid amount|Amount must be at least)/,
    );
    this.amountUnit = this.amountInput.locator('xpath=following-sibling::button[1]');

    this.headerBack = topSheet(page).getByRole('button', { name: 'Back', exact: true });

    this.editAddress = topSheet(page).getByRole('button', { name: 'Edit', exact: true });
    this.usernameInput = page.getByPlaceholder('satoshi');
    this.saveAddress = page.getByTestId('save-address-button');
    this.confirmAddressChange = page.getByRole('button', { name: 'Change', exact: true });
    this.usernameTaken = page.getByText('This username is not available');

    this.bitcoinAddress = page.getByTestId('bitcoin-address-text');
    this.sparkAddress = page.getByTestId('spark-address-text');
    this.copyButton = page.getByTestId('copy-button');
    this.displayedValue = page.getByTestId('copyable-text-content');
  }

  /**
   * The wallet's Lightning address, in full: it is shown shortened. Mainnet
   * only; regtest has no address service.
   */
  async copyLightningAddress(): Promise<string> {
    await this.lightningAddress.getByTestId('copy-button').click();
    const address = await readClipboard(this.page);
    rememberOwn(address, this.owner());
    return address;
  }

  /** A dollar preset on the USD tab, for example $50. */
  usdPreset(dollars: number): Locator {
    return topSheet(this.page).getByRole('button', { name: `$${dollars}`, exact: true });
  }

  /** Which way bitcoin is currently set to arrive, read off the switch. */
  async receiveMethod(): Promise<'Lightning' | 'On-chain'> {
    const name = (await this.methodSwitch.getAttribute('aria-label'))
      ?? (await this.methodSwitch.innerText());
    return /On-chain/i.test(name) ? 'Lightning' : 'On-chain';
  }

  /** A named preset above the amount field, for example 10 000 sats. */
  amountPreset(sats: number): Locator {
    return topSheet(this.page).getByRole('button', {
      name: `₿ ${sats.toLocaleString('en-US').replace(/,/g, ' ')}`,
      exact: true,
    });
  }

  /**
   * Copies the value on screen and reads it back. Addresses and invoices are
   * always rendered truncated, so the clipboard is the only route to the whole
   * string.
   */
  async copyValue(): Promise<string> {
    await this.copyButton.first().click();
    const value = await readClipboard(this.page);
    rememberOwn(value, this.owner());
    return value;
  }

  /**
   * The preset amounts currently offered. They follow the exchange rate rather
   * than being fixed numbers, so they are read rather than assumed.
   */
  async presetValues(): Promise<number[]> {
    // Not scoped to the top sheet: in Safari the amount panel and the Receive
    // sheet under it are both open, and only the panel has ₿ presets anyway.
    const labels = await this.page
      .getByRole('button')
      .filter({ hasText: /^₿\s*[\d\s]+$/ })
      .allInnerTexts();
    return labels
      .map((label) => Number(label.replace(/[^\d]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
  }

  async createInvoice(sats: number, description?: string): Promise<string> {
    await this.showAmountPanel.click();
    await this.amountInput.fill(String(sats));
    if (description !== undefined) await this.descriptionInput.fill(description);
    await this.generateInvoice.click();
    await this.invoiceText.waitFor();
    return this.copyValue();
  }
}

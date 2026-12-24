import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';

/**
 * Buying, two places.
 *
 * Buy on the wallet screen: on mainnet the web app offers MoonPay, Cash App and
 * Mt Pelerin in a sheet to choose from. Each asks for an amount first: MoonPay
 * in dollars, at least $20, then opens its checkout (#540); Mt Pelerin in the
 * currency the balance shows, or in sats. Off mainnet Cash App and Mt Pelerin
 * are filtered out, and a lone MoonPay opens straight on its amount.
 *
 * Settings → Buy Bitcoin: no buying at all, only the providers to switch on or
 * off and put in order. Cash App and Mt Pelerin are listed on every network,
 * marked "Mainnet only" off mainnet.
 */
export class BuyPage {
  readonly heading: Locator;
  /** The tick boxes on Settings → Buy Bitcoin, one a provider. */
  readonly providerSwitches: Locator;
  readonly mainnetOnly: Locator;
  /** Cash App: the amount, the unit it is in, and the link it gives back. */
  readonly cashAppAmount: Locator;
  readonly cashAppUnit: Locator;
  readonly cashAppContinue: Locator;
  readonly cashAppLink: Locator;
  readonly cashAppQr: Locator;
  /** MoonPay: the dollar amount, Continue, and the line saying where it arrives. */
  readonly moonpayAmount: Locator;
  readonly moonpayContinue: Locator;
  readonly moonpayArrives: Locator;
  /** Mt Pelerin: the amount, Continue, and the line saying where it arrives. */
  readonly mtPelerinAmount: Locator;
  readonly mtPelerinContinue: Locator;
  readonly mtPelerinArrives: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Buy Bitcoin' });
    this.providerSwitches = page.getByRole('checkbox');
    this.mainnetOnly = page.getByText('Mainnet only');
    this.cashAppAmount = page.getByTestId('cashapp-amount-input');
    this.cashAppUnit = topSheet(page).getByRole('button', { name: '₿', exact: true });
    this.cashAppContinue = page.getByTestId('cashapp-continue-button');
    this.cashAppLink = page.getByTestId('cashapp-open-link');
    this.cashAppQr = page.getByTestId('cashapp-open-qr');
    this.moonpayAmount = page.getByTestId('moonpay-amount-input');
    this.moonpayContinue = page.getByTestId('moonpay-continue-button');
    this.mtPelerinAmount = page.getByTestId('mtpelerin-amount-input');
    this.mtPelerinContinue = page.getByTestId('mtpelerin-continue-button');
    this.mtPelerinArrives = topSheet(page).getByText(/^Arrives (as bitcoin|in your USD balance)\. Mt Pelerin shows its fees at checkout\.$/);
    this.moonpayArrives = topSheet(page).getByText(/^Arrives (as bitcoin|in your USD balance) within minutes\. MoonPay shows its fees at checkout\.$/);
  }

  /** A provider in the Buy sheet: 'MoonPay', 'Cash App' or 'Mt Pelerin'. */
  provider(name: 'MoonPay' | 'Cash App' | 'Mt Pelerin'): Locator {
    return topSheet(this.page).getByRole('button', { name });
  }

  /** One of MoonPay's quick amounts: $50, $100 or $200. */
  moonpayQuick(dollars: number): Locator {
    return topSheet(this.page).getByRole('button', { name: `$${dollars}`, exact: true });
  }

  /** One of Mt Pelerin's quick amounts, in the currency its amount is in: $50, $100 or $200 in dollars. */
  mtPelerinQuick(dollars: number): Locator {
    return topSheet(this.page).getByRole('button', { name: `$${dollars}`, exact: true });
  }

  /** A provider's name on Settings → Buy Bitcoin. */
  listed(name: 'MoonPay' | 'Cash App' | 'Mt Pelerin'): Locator {
    return this.page.getByText(name, { exact: true });
  }
}

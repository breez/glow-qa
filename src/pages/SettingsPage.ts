import type { Locator, Page } from '@playwright/test';

/**
 * Several rows here only exist in dev mode, which the suite turns on with
 * ?dev=true. Anything gated that way is marked below, because its absence on a
 * plain visit is correct rather than a regression.
 */
export class SettingsPage {
  readonly heading: Locator;
  readonly recoveryPhrase: Locator;
  readonly fiatCurrencies: Locator;
  readonly buyBitcoin: Locator;
  readonly maxFeeType: Locator;
  /** The Language row under Display, offered to everyone: it opens the Language page. */
  readonly languageRow: Locator;
  /** Every language the Language page offers, one button each. */
  readonly languageChoices: Locator;
  /** The one the Language page marks as chosen. */
  readonly languageChosen: Locator;
  readonly downloadLogs: Locator;
  readonly saveChanges: Locator;
  readonly version: Locator;
  readonly deleteAccountGuide: Locator;
  readonly maxFeeValue: Locator;
  readonly maxFeeRate: Locator;
  readonly getRefund: Locator;
  readonly passkeyAndLabels: Locator;
  readonly closeButton: Locator;

  /** Dev mode only. */
  readonly exportDatabase: Locator;
  readonly mainnetButton: Locator;
  readonly regtestButton: Locator;
  readonly syncInterval: Locator;
  readonly lnurlDomain: Locator;
  readonly unilateralExit: Locator;
  readonly preferSpark: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Settings', level: 1 });
    this.recoveryPhrase = page.getByRole('button', { name: 'Recovery Phrase' });
    this.fiatCurrencies = page.getByRole('button', { name: 'Fiat Currencies' });
    this.buyBitcoin = page.getByRole('button', { name: 'Buy Bitcoin' });
    this.maxFeeType = page.getByRole('combobox', { name: 'Max fee type' });
    // The row's label is in whichever language is chosen, and the tests about
    // languages change that: Glow's own word for it in each language they use
    // (English, German, Arabic; src/locales in glow-web). The row also shows
    // the language in use, after the label.
    this.languageRow = page.getByRole('button', { name: /^(Language|Sprache|اللغة)/ });
    // Each language is a button in the page's list, and only these carry
    // aria-current, true on the chosen one.
    this.languageChoices = page.locator('li > button[aria-current]');
    this.languageChosen = page.locator('li > button[aria-current="true"]');
    this.downloadLogs = page.getByRole('button', { name: 'Download Logs' });
    this.saveChanges = page.getByRole('button', { name: 'Save Changes' });
    this.version = page.getByRole('button', { name: /^Glow v\d/ });
    this.deleteAccountGuide = page.getByRole('button', { name: 'How to delete your account' });
    // The claim limit is a sats figure for a fixed fee and a percentage for a
    // rate, so which input is on screen follows the type beside it.
    this.maxFeeValue = page.getByRole('spinbutton').first();
    this.maxFeeRate = page.getByRole('textbox').filter({ hasText: /%/ }).first();
    this.getRefund = page.getByRole('button', { name: /Get Refund/ });
    this.passkeyAndLabels = page.getByRole('button', { name: 'Passkey & Labels' });
    this.closeButton = page.getByRole('banner').getByRole('button', { name: 'Close' });

    this.exportDatabase = page.getByRole('button', { name: 'Export Database' });
    this.mainnetButton = page.getByRole('button', { name: 'Mainnet', exact: true });
    this.regtestButton = page.getByRole('button', { name: 'Regtest', exact: true });
    this.syncInterval = page.getByRole('spinbutton', { name: 'Sync interval (seconds)' });
    this.lnurlDomain = page.getByRole('textbox', { name: 'Custom domain' });
    this.unilateralExit = page.getByTestId('settings-unilateral-exit');
    // The switches carry no label of their own, so each is found through the
    // row it sits in rather than by position, which would shuffle on a change.
    this.preferSpark = this.switchFor('Prefer Spark');
  }

  /**
   * Saving closes Settings on its own, so closing again is not a failure.
   *
   * It closes a moment after the tap, though: Settings can still be up when it
   * is checked and gone before Close is tapped, which then waited 30 s for a
   * button no longer there (H4 on Safari, 2026-11-19). A Close that cannot be
   * tapped because Settings went away by itself is fine; one that cannot be
   * tapped with Settings still open is not.
   */
  async close(): Promise<void> {
    if (await this.heading.isVisible().catch(() => false)) {
      await this.closeButton.click({ timeout: 10_000 }).catch(async (error) => {
        if (await this.heading.isVisible().catch(() => false)) throw error;
      });
    }
    await this.heading.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
  }

  /**
   * Which network the app says it is on. The chosen one is the button carrying
   * the primary fill; the other is a plain surface.
   */
  async selectedNetwork(): Promise<string> {
    for (const [name, button] of [
      ['mainnet', this.mainnetButton],
      ['regtest', this.regtestButton],
    ] as const) {
      const className = (await button.getAttribute('class')) ?? '';
      if (className.includes('bg-spark-primary')) return name;
    }
    return 'unknown';
  }

  /** The switch belonging to a named settings row. */
  switchFor(label: string): Locator {
    return this.page
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .filter({ has: this.page.getByRole('switch') })
      .last()
      .getByRole('switch');
  }

  /** The fee-limit types this build offers, as the user reads them. */
  async maxFeeTypes(): Promise<string[]> {
    return this.maxFeeType.locator('option').allInnerTexts();
  }

  section(name: string): Locator {
    return this.page.getByRole('heading', { name, level: 3 });
  }

  /**
   * One language on the Language page, by the name it is listed under, which
   * is the language's own name for itself ("Deutsch", "English").
   */
  languageChoice(name: RegExp): Locator {
    return this.languageChoices.filter({ hasText: name });
  }
  /**
   * A currency's checkbox, found by its code.
   *
   * Each row is a `role="checkbox"` button with no accessible name, beside the
   * code, the symbol and the full name. There is no button called "EUR".
   */
  currencyToggle(code: string): Locator {
    return this.page
      .getByText(code, { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"gap-3")][1]')
      .getByRole('checkbox');
  }

  /** The row itself, for reading whether it is selected or reordering it. */
  currencyRow(code: string): Locator {
    return this.page
      .getByText(code, { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"gap-3")][1]');
  }

}

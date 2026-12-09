import type { Locator, Page } from '@playwright/test';

export class RestorePage {
  readonly heading: Locator;
  readonly instruction: Locator;
  readonly phraseInput: Locator;
  readonly confirm: Locator;
  readonly goBack: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Restore from Backup', level: 1 });
    this.instruction = page.getByText('Enter your 12 or 24-word recovery phrase');
    this.phraseInput = page.getByTestId('mnemonic-input');
    this.confirm = page.getByTestId('restore-confirm-button');
    this.goBack = page.getByRole('button', { name: 'Go back' });
  }
}

import type { Locator, Page } from '@playwright/test';
import { readClipboard } from '../utils/clipboard';

/**
 * The recovery phrase, reached from Settings. On a passkey wallet the phrase
 * is derived from the passkey and stays hidden behind a deliberate reveal, so
 * it cannot be read over someone's shoulder by opening Settings.
 */
export class BackupPage {
  readonly heading: Locator;
  readonly goBack: Locator;
  readonly passkeyNotice: Locator;
  readonly reveal: Locator;
  readonly wordPositions: Locator;
  readonly copyPhrase: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Backup', level: 1 });
    this.goBack = page.getByRole('button', { name: 'Go back' });
    this.passkeyNotice = page.getByRole('heading', { name: 'Passkey Protected' });
    this.reveal = page.getByRole('button', { name: /Tap to reveal phrase/ });
    this.wordPositions = page.getByText(/^\d{1,2}\.$/);
    this.copyPhrase = page.getByRole('button', { name: /Copy/ });
  }

  /**
   * Reveals the phrase and reads it back. Returned rather than logged: the
   * caller compares it and never prints it.
   */
  async revealedPhrase(): Promise<string> {
    if (await this.reveal.isVisible().catch(() => false)) await this.reveal.click();
    await this.copyPhrase.first().waitFor();
    await this.copyPhrase.first().click();
    return readClipboard(this.page);
  }
}

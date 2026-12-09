import type { Locator, Page } from '@playwright/test';
import { readClipboard } from '../utils/clipboard';

/**
 * The recovery phrase screen. It carries no test ids, so everything here is
 * addressed by its accessible name.
 */
export class GeneratePage {
  readonly heading: Locator;
  readonly instruction: Locator;
  readonly warningHeading: Locator;
  readonly copyPhrase: Locator;
  readonly confirmSaved: Locator;
  readonly goBack: Locator;
  readonly wordPositions: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Get Started', level: 1 });
    this.instruction = page.getByText('Write down these words in order');
    this.warningHeading = page.getByRole('heading', { name: 'Keep it Secret' });
    this.copyPhrase = page.getByRole('button', { name: 'Copy to Clipboard' });
    this.confirmSaved = page.getByRole('button', { name: "I've Saved My Phrase" });
    this.goBack = page.getByRole('button', { name: 'Go back' });
    // Each word renders as its position and the word in separate spans. The
    // position spans are the only elements whose whole text is "N.".
    this.wordPositions = page.getByText(/^\d{1,2}\.$/);
  }

  /**
   * Reads the phrase out of the clipboard. Nothing else can see the whole
   * phrase at once, and the copy button is itself worth exercising: it is the
   * only route a user has to a backup they can paste.
   */
  async copiedPhrase(): Promise<string> {
    await this.copyPhrase.click();
    return readClipboard(this.page);
  }
}

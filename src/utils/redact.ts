import type { Locator, Page } from '@playwright/test';

/**
 * Keeps phrases out of what a run leaves behind: console lines, failure text
 * and screenshots. Mainnet projects also record no traces (playwright.config.ts),
 * and scripts/phrase-scan.mjs checks a report before it is published.
 */

const PHRASE = /\b(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}\b/gi;

/**
 * Where Glow shows a phrase: the restore field, and the numbered word grid on
 * Backup and on a new wallet. Every screenshot the suite takes covers these.
 */
export function phraseMasks(page: Page): Locator[] {
  return [page.getByTestId('mnemonic-input'), page.locator('div.grid').filter({ has: page.getByText(/^\d{1,2}\.$/) })];
}

/** A screenshot with every phrase covered. */
export function maskedScreenshot(page: Page, options: { path?: string; timeout?: number } = {}): Promise<Buffer> {
  return page.screenshot({ ...options, mask: phraseMasks(page) });
}

export function redactPhrase(text: string): string {
  return text.replace(PHRASE, '<recovery phrase redacted>');
}

/** Enough of a long value to identify it, with the middle dropped. */
export function abbreviate(value: string, edge = 10): string {
  return value.length <= edge * 2 + 3
    ? value
    : `${value.slice(0, edge)}...${value.slice(-edge)}`;
}

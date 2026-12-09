import type { Locator, Page } from '@playwright/test';

/**
 * Sheets stack: opening the amount panel over the receive sheet leaves two
 * open at once. The last one is the one on top, and the one a Close button or
 * a backdrop click applies to.
 */
export function topSheet(page: Page): Locator {
  return page.locator('[data-sheet-state="open"]').last();
}

/**
 * Wait for an element to stop moving: the same place twice in a row, 150 ms
 * apart, for at most three seconds, as the appearance check waits for the
 * whole screen. Sheets grow and drawers slide, and a tap made mid-move is
 * pressed in one place and released in another, so nothing is tapped
 * (2026-11-10).
 */
export async function stoppedMoving(target: Locator): Promise<void> {
  const where = async () => JSON.stringify(await target.boundingBox());
  let before = await where();
  for (let i = 0; i < 20; i++) {
    await target.page().waitForTimeout(150);
    const now = await where();
    if (now === before) return;
    before = now;
  }
}

/**
 * Escape does not dismiss these sheets. The header Close button does, and
 * clicking anywhere else while one is open hits its backdrop instead of the
 * element aimed at.
 */
export async function closeTopSheet(page: Page): Promise<void> {
  await topSheet(page).getByRole('button', { name: 'Close' }).click();
}

/**
 * Dismiss every sheet that is still open.
 *
 * A sheet left open covers the screen with `react-modal-sheet-backdrop`, and
 * Playwright reports the click as intercepted rather than failing on the
 * target, so the real cause reads as a 30s timeout on a perfectly good
 * locator. Anything that reaches for the wallet screen behind a flow calls
 * this first.
 */
export async function closeAllSheets(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const open = page.locator('[data-sheet-state="open"]');
    if (await open.count() === 0) return;
    const close = topSheet(page).getByRole('button', { name: 'Close' });
    if (await close.count() === 0) return;
    await close.click();
    await page.waitForTimeout(300);
  }
}

import { expect, type CDPSession, type Locator, type Page } from '@playwright/test';

/**
 * Choosing which fiat currencies the balance can be shown in.
 *
 * A row is a `role="checkbox"` button with no accessible name, sitting beside
 * the code, the symbol and the currency's full name. There is no button called
 * "EUR": rows are reached through their code, and their state read from
 * `aria-checked`, which the checkbox always carries.
 */
export class FiatCurrenciesPage {
  readonly heading: Locator;
  readonly goBack: Locator;
  readonly rows: Locator;
  readonly reorderControls: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: /Fiat Currencies|Currencies/ });
    this.goBack = page.getByRole('button', { name: 'Go back' });
    this.rows = page.getByRole('checkbox');
    this.reorderControls = page.getByRole('button', { name: /move (up|down)/i });
  }

  /*
   * Scoping to a container was tried and dropped: the only checkboxes Glow
   * renders anywhere are these currency rows — Settings itself has none — so
   * the page-wide query is already exact, and every attempt to narrow it by
   * ancestor picked the header instead of the list.
   */

  /** The list is fetched, so it is not there the instant the page opens. */
  async waitForList(): Promise<void> {
    await this.rows.first().waitFor({ timeout: 30_000 });
  }

  /** The row for a currency, found by its three-letter code. */
  row(code: string): Locator {
    return this.page
      .getByText(code, { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"gap-3")][1]');
  }

  /** The checkbox that selects or deselects it. */
  currency(code: string): Locator {
    return this.row(code).getByRole('checkbox');
  }

  async isSelected(code: string): Promise<boolean> {
    return (await this.currency(code).getAttribute('aria-checked')) === 'true';
  }

  /**
   * Currency codes in the order they are listed as selected. The selected ones
   * are rendered as their own list above the rest, so their order is the order
   * their checked rows appear in.
   */
  async selectedOrder(): Promise<string[]> {
    await this.waitForList();
    const codes: string[] = [];
    const boxes = await this.rows.all();
    for (const box of boxes) {
      if ((await box.getAttribute('aria-checked')) !== 'true') continue;
      const text = await box
        .locator('xpath=ancestor::div[contains(@class,"gap-3")][1]')
        .innerText()
        .catch(() => '');
      const code = text.match(/\b[A-Z]{3}\b/)?.[0];
      if (code) codes.push(code);
    }
    return codes;
  }

  async deselectAll(): Promise<void> {
    for (const code of await this.selectedOrder()) {
      await this.currency(code).click();
    }
  }

  /**
   * Leave one currency chosen and no other, tapped the way a user would.
   * With nothing else chosen it is the one the balance and the amount fields
   * use, whatever was last cycled to on the balance screen.
   */
  async chooseOnly(code: string): Promise<void> {
    await this.waitForList();
    // A tap can miss (Safari, 2026-10-27); unticking the rest then left no
    // currency at all. So the choice is checked before anything is unticked.
    await expect(async () => {
      if (!(await this.isSelected(code))) await this.currency(code).click();
      expect(await this.isSelected(code)).toBe(true);
    }).toPass({ timeout: 15_000 });
    for (const other of await this.selectedOrder()) {
      if (other !== code) await this.currency(other).click();
    }
  }

  async close(): Promise<void> {
    await this.goBack.click();
  }
  /**
   * The reorder controls for one currency.
   *
   * Taking `reorderControls.first()` always lands on the top row's "Move up",
   * which is disabled precisely because it is already top — so the click waits
   * out its timeout every time. Moving a row means naming which row.
   */
  moveUp(code: string): Locator {
    return this.row(code).getByRole('button', { name: /move up/i });
  }

  moveDown(code: string): Locator {
    return this.row(code).getByRole('button', { name: /move down/i });
  }

  /** The handle on the right of a chosen currency's row, which reorders it by dragging. */
  dragHandle(code: string): Locator {
    return this.page.getByTestId(`fiat-drag-${code}`);
  }

  /**
   * Drag a chosen currency by its handle down onto another's row and let go,
   * as a finger does. In Chrome it is a real touch, made through Chrome's own
   * touch input; Safari's engine lets a test make no touch that moves, so
   * there it is the mouse, which Glow follows the same way. Returns which of
   * the two it was.
   */
  async drag(code: string, onto: string): Promise<'touch' | 'mouse'> {
    // Ticking a currency lower down leaves the list scrolled there, with the
    // chosen ones above the screen; a finger can only drag what it can see.
    await this.dragHandle(code).scrollIntoViewIfNeeded();
    await expect(this.dragHandle(code), 'the dragged handle should be on screen').toBeInViewport();
    await expect(this.dragHandle(onto), 'the handle it is dropped on should be on screen').toBeInViewport();
    const from = await this.dragHandle(code).boundingBox();
    const to = await this.dragHandle(onto).boundingBox();
    if (!from || !to) throw new Error(`No drag handle on screen for ${from ? onto : code}`);
    const x = from.x + from.width / 2;
    const y0 = from.y + from.height / 2;
    const y1 = to.y + to.height / 2;
    const steps = 12;

    let cdp: CDPSession | null = null;
    try {
      cdp = await this.page.context().newCDPSession(this.page);
    } catch {
      cdp = null; // not Chrome
    }

    if (cdp) {
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
        cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] });
      await touch('touchStart', y0);
      for (let i = 1; i <= steps; i++) {
        await touch('touchMove', y0 + ((y1 - y0) * i) / steps);
        await this.page.waitForTimeout(40);
      }
      await touch('touchEnd');
      await cdp.detach().catch(() => {});
      return 'touch';
    }

    // Paced like the touch above: one quick burst of moves and an instant
    // release left Safari's row a place short of the drop (2026-12-03).
    await this.page.mouse.move(x, y0);
    await this.page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await this.page.mouse.move(x, y0 + ((y1 - y0) * i) / steps);
      await this.page.waitForTimeout(40);
    }
    await this.page.mouse.up();
    return 'mouse';
  }

}

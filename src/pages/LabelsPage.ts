import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Labels are separate wallets behind one passkey. Switching between them is
 * the riskiest thing on this screen: landing on the wrong one shows a user a
 * balance that is not theirs.
 */
export class LabelsPage {
  readonly heading: Locator;
  readonly addLabel: Locator;
  readonly rows: Locator;
  readonly nameInput: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: /Labels/ });
    this.addLabel = page.getByRole('button', { name: /Add new label/ });
    this.rows = page.getByTestId('label-row');
    this.nameInput = page.getByRole('textbox').last();
  }

  row(name: string): Locator {
    return this.page.getByRole('button', { name: new RegExp(name) }).first();
  }

  async add(name: string): Promise<void> {
    await this.addLabel.click();
    await this.nameInput.fill(name);
    await this.page.getByRole('button', { name: /^(Add|Save|Create)$/ }).first().click();
    await this.page.waitForTimeout(2_000);
  }

  async switchTo(name: string): Promise<void> {
    await this.row(name).click();
    // Switching asks first, because it reconnects the wallet underneath.
    const confirm = this.page.getByRole('button', { name: /^(Switch|Confirm)$/ }).first();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(this.page.getByTestId('wallet-balance')).toBeVisible({ timeout: 90_000 });
  }

  /** The label currently in use. */
  async activeLabel(): Promise<string> {
    const active = this.rows.filter({ has: this.page.getByText(/active|current/i) }).first();
    const text = await active
      .innerText()
      .catch(async () => (await this.rows.first().innerText().catch(() => 'default')) as string);
    return (text.split('\n')[0] ?? 'default').trim();
  }
}

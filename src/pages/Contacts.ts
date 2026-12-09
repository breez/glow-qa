import type { Locator, Page } from '@playwright/test';
import { topSheet } from './sheet';

/**
 * Saving who you paid.
 *
 * Offered after paying a Lightning address, as a toast: "Save as contact?"
 * with the address under it and a Save action. Tapping Save opens a sheet
 * asking for a name, with Cancel and Save. Ignoring the toast, or cancelling
 * the sheet, saves nothing.
 *
 * A contact can also be added by hand: Send → Contacts → Add opens a form
 * with a name and a Lightning address, checked on Save.
 */
export class Contacts {
  readonly savePrompt: Locator;
  /** The toast's own Save, which opens the naming sheet. */
  readonly promptSave: Locator;
  readonly nameInput: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;
  readonly saved: Locator;

  /** Send → Contacts: the list's Add, and the form it opens. */
  readonly addButton: Locator;
  readonly formName: Locator;
  readonly formAddress: Locator;
  readonly emptyList: Locator;
  /** Each saved contact carries an Edit button named after it. */
  readonly rows: Locator;
  /** The arrow beside the "Contacts" heading, back to the destination step. */
  readonly listBack: Locator;

  constructor(private readonly page: Page) {
    this.savePrompt = page.getByText('Save as contact?', { exact: true });
    this.promptSave = page.getByRole('button', { name: 'Save', exact: true }).first();
    this.nameInput = page.getByPlaceholder('Contact name');
    this.saveButton = topSheet(page).getByRole('button', { name: 'Save', exact: true });
    this.cancelButton = topSheet(page).getByRole('button', { name: 'Cancel', exact: true });
    this.saved = page.getByText('Contact saved', { exact: true });

    this.addButton = topSheet(page).getByRole('button', { name: 'Add contact' });
    this.formName = page.locator('#subview-contact-name');
    this.formAddress = page.locator('#subview-contact-address');
    this.emptyList = page.getByText('Add contacts to quickly send payments.', { exact: true });
    this.rows = topSheet(page).getByRole('button', { name: /^Edit / });
    this.listBack = topSheet(page)
      .getByRole('heading', { name: 'Contacts', exact: true })
      .locator('xpath=preceding-sibling::button[1]');
  }

  /** A message under the form, such as "Name is required". */
  formMessage(text: string): Locator {
    return topSheet(this.page).getByText(text, { exact: true });
  }

  async save(name: string): Promise<void> {
    await this.promptSave.click();
    await this.nameInput.fill(name);
    await this.saveButton.click();
    await this.saved.waitFor({ timeout: 30_000 });
  }

  /** Open the naming sheet, then back out of it. */
  async decline(): Promise<void> {
    await this.promptSave.click();
    await this.nameInput.waitFor();
    await this.cancelButton.click();
    await this.nameInput.waitFor({ state: 'hidden' });
  }
}

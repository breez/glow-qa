import type { Locator, Page } from '@playwright/test';

/** Settings, Passkey & Labels: the hub and the pages under it. */
export class PasskeyHub {
  readonly heading: Locator;
  readonly manage: Locator;
  readonly labels: Locator;
  readonly localState: Locator;

  readonly credentials: Locator;
  readonly hide: Locator;

  constructor(page: Page) {
    this.heading = page.getByRole('heading', { name: /Passkey/ });
    this.manage = page.getByRole('button', { name: 'Passkey', exact: true });
    this.labels = page.getByRole('button', { name: 'Labels', exact: true });
    this.localState = page.getByRole('button', { name: /Local State/ });

    this.credentials = page.getByTestId('passkey-credential');
    this.hide = page.getByRole('button', { name: /Hide/ });
  }
}

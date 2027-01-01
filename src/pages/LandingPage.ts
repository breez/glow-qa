import type { Locator, Page } from '@playwright/test';

/**
 * The signed-out screen, which comes in three shapes.
 *
 * On a device with no passkey it offers Get Started and Restore from Backup.
 * Once the browser reports a platform authenticator it swaps to the passkey
 * screen: Create Passkey, Use Existing Passkey, Use Recovery Phrase Instead.
 * The swap happens after load, so a test that reads the screen too early sees
 * the first shape and the wrong one. The Android app opens on a third: a
 * Get Started that leads to passkeys, and Use Recovery Phrase Instead.
 */
export class LandingPage {
  readonly heading: Locator;
  readonly tagline: Locator;

  /** Without passkeys. */
  readonly getStarted: Locator;
  readonly restoreFromBackup: Locator;

  /** With passkeys. */
  readonly passkeyGetStarted: Locator;
  readonly createPasskey: Locator;
  readonly useExistingPasskey: Locator;
  readonly useRecoveryPhrase: Locator;

  /** Whichever this device offers: the way to a new wallet, and to an old one. */
  readonly createWallet: Locator;
  readonly restoreWallet: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Glow', level: 1 });
    this.tagline = page.getByText('Powered by Breez SDK');

    this.getStarted = page.getByTestId('create-wallet-button');
    this.restoreFromBackup = page.getByTestId('restore-wallet-button');

    this.passkeyGetStarted = page.getByTestId('get-started-button');
    this.createPasskey = page.getByRole('button', { name: 'Create Passkey' });
    this.useExistingPasskey = page.getByRole('button', { name: 'Use Existing Passkey' });
    this.useRecoveryPhrase = page.getByRole('button', { name: 'Use Recovery Phrase Instead' });

    this.createWallet = this.getStarted.or(this.createPasskey).or(this.passkeyGetStarted).first();
    this.restoreWallet = this.restoreFromBackup.or(this.useRecoveryPhrase).first();
  }

  /** True once this device is being offered passkeys. */
  async offersPasskeys(): Promise<boolean> {
    return this.createPasskey.isVisible().catch(() => false);
  }

  /** Wait for whichever shape this device settles on. */
  async waitForReady(timeout = 45_000): Promise<void> {
    await this.createWallet.waitFor({ timeout });
    // The passkey swap lands a moment after the first paint, so give it that
    // moment before a test decides which screen it is looking at.
    await this.page.waitForTimeout(1_000);
  }
}

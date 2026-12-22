import { test, expect } from '../../src/fixtures/glow';
import { addPasskeyDevice, PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group A: a passkey prompt the user cancels. Creating a wallet with a passkey
 * is A2, signing back in with it A21. Chrome only, because a passkey device can
 * only be simulated there.
 *
 * Passkey management and wallet labels live behind developer mode, so they are
 * in passkey-hub.spec.ts, part of the developer-mode run.
 */

test.describe('A. Getting in and staying signed in: with a passkey', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', PASSKEY_CHROME_ONLY);

  test('A28 a cancelled passkey prompt leaves a way forward', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, browserName }) => {
    test.slow();
    test.skip(browserName !== 'chromium', PASSKEY_CHROME_ONLY);

    // A device whose user does not confirm: what dismissing the prompt looks
    // like to the page.
    await addPasskeyDevice(glow.page, { verified: false });

    await glow.open();
    await glow.landing.createWallet.click();

    // Told so, with three ways on, and no wallet.
    await expect(glow.page.getByText('Sign-in cancelled. Please try again.')).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    await expect(glow.page.getByRole('button', { name: 'Continue with Recovery Phrase' })).toBeVisible();
    await expect(glow.page.getByRole('button', { name: 'Go Back', exact: true })).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });
});

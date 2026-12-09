import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { addPasskeyDevice, PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';

/**
 * Passkey Local State: four ways to throw away what this device remembers
 * about its passkeys.
 *
 * Every one is destructive and none can be undone, so the question each test
 * asks is the same: does it warn first, and does Cancel really cancel. A
 * confirmation that acts anyway is worse than no confirmation, because it is
 * trusted.
 */

const ACTIONS = [
  { row: 'Forget history', confirm: 'Forget', done: 'Passkey history cleared' },
  { row: 'Wipe tracked passkeys', confirm: 'Wipe', done: 'Tracked passkeys wiped' },
  { row: 'Clear provider info', confirm: 'Clear', done: 'Provider info cleared' },
  { row: 'Reset migration state', confirm: 'Reset', done: 'Migration state reset' },
] as const;

test.describe('A. Getting in and staying signed in: passkey local state @dev', regtestOnly(NOT_ON_MAINNET.devMode), () => {
  test.skip(({ browserName }) => browserName !== 'chromium', PASSKEY_CHROME_ONLY);

  test.beforeEach(async ({ glow }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openPasskeyHub();
    await glow.passkeys.localState.click();
  });

  test('DEV-A36 the page offers every action it can take @smoke', async ({ glow, view }) => {
    for (const action of ACTIONS) {
      await expect(glow.page.getByRole('button', { name: action.row })).toBeVisible();
    }

    await view.check('passkey local state');
  });

  for (const action of ACTIONS) {
    test(`DEV-A37 ${action.row} asks before it does anything`, async ({ glow }) => {
      await glow.page.getByRole('button', { name: action.row }).click();

      // The question, and a way out of it.
      await expect(glow.page.getByText(new RegExp(`${action.row}\\?`, 'i'))).toBeVisible();
      await expect(glow.page.getByRole('button', { name: 'Cancel' })).toBeVisible();
      await expect(
        glow.page.getByRole('button', { name: action.confirm, exact: true })
      ).toBeVisible();
    });

    test(`DEV-A38 cancelling ${action.row} changes nothing`, async ({ glow }) => {
      await glow.page.getByRole('button', { name: action.row }).click();
      await expect(glow.page.getByRole('button', { name: 'Cancel' })).toBeVisible();
      await glow.page.getByRole('button', { name: 'Cancel' }).click();

      // Back where we started, and nothing reported as done.
      await expect(glow.page.getByRole('button', { name: action.row })).toBeVisible();
      await expect(glow.page.getByText(action.done)).toHaveCount(0);
    });
  }

  test('DEV-A39 forgetting the history reports that it happened', async ({ glow }) => {
    await glow.page.getByRole('button', { name: 'Forget history' }).click();
    await glow.page.getByRole('button', { name: 'Forget', exact: true }).click();

    // A destructive action that says nothing leaves the user unsure whether to
    // do it again.
    await expect(glow.page.getByText('Passkey history cleared')).toBeVisible({ timeout: 30_000 });
  });

  test('DEV-A40 wiping tracked passkeys says so', async ({ glow }) => {
    // On the web the tracked passkeys live in the browser, so the wipe has
    // nothing to fail on.
    await glow.page.getByRole('button', { name: 'Wipe tracked passkeys' }).click();
    await glow.page.getByRole('button', { name: 'Wipe', exact: true }).click();

    await expect(glow.page.getByText('Tracked passkeys wiped')).toBeVisible({ timeout: 30_000 });
  });
});

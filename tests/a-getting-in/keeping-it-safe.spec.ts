import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group A: keeping the wallet safe.
 *
 * A27 goes with A8. The logout warning is only honest if the data really is
 * erased (A27), and only safe if the phrase really does bring it back (A8).
 */

test.describe('A. Getting in and staying signed in: keeping the wallet safe', () => {
  test('A24 the recovery phrase is the one the wallet was made with', regtestOnly(NOT_ON_MAINNET.newWallet), async ({ glow, view }) => {
    await glow.open();
    await glow.landing.createWallet.click();
    const created = await glow.generate.copiedPhrase();
    await glow.generate.confirmSaved.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openSettings();
    await glow.settings.recoveryPhrase.click();

    const shown = await glow.backup.revealedPhrase();
    // Compared, never printed: a mismatch here means the backup screen would
    // hand someone a phrase that does not open their wallet.
    expect(shown).toBe(created);

    await view.check('settings, recovery phrase', { skip: ['readable-contrast'] });
  });

  test('A25 logging out warns before it destroys anything @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    await glow.open();
    await glow.createWallet();
    await glow.openMenu();
    await glow.menu.logout.click();

    await expect(glow.menu.logoutWarning).toBeVisible();
    await expect(glow.menu.cancelLogout).toBeVisible();
    await expect(glow.menu.confirmLogout).toBeVisible();

    await view.check('logout warning');
  });

  test('A26 cancelling the logout changes nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.createWallet();
    await glow.openMenu();
    await glow.menu.logout.click();
    await glow.menu.logoutDialogShown();
    await glow.menu.cancelLogout.click();

    await expect(glow.menu.logoutWarning).toBeHidden();
    await expect(glow.wallet.balance).toBeVisible();
  });

  test('A27 logging out really does erase the wallet @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.createWallet();
    await glow.logOut();

    await expect(glow.landing.createWallet).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);

    // A reload must not bring it back. If it did, the warning would be a lie
    // and the wallet would still be sitting on a shared machine.
    await glow.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(glow.landing.createWallet).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });
});

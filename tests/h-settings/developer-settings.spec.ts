import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group H: developer options.
 *
 * Everything here sits behind ?dev=true and a normal user never sees it. Kept
 * out of a normal run on purpose: a failure in this file says nothing about
 * what users experience. Run it with `npm run qa:dev` when Breez is about to
 * expose one of these, or when asked.
 *
 * That these rows stay hidden from a normal user is a user-facing rule, and is
 * tested where it belongs, in settings.spec.ts.
 *
 * On the shared empty wallet; what each changes is put back when it is handed
 * on (src/fixtures/shared-wallets.ts).
 */

test.describe('H. Settings, buying bitcoin, error messages: developer options @dev', () => {
  test.beforeEach(async ({ emptyWallet: glow }) => {
    await glow.reopen({ dev: true });
  });

  test('DEV-H33 a changed sync interval is kept', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    await expect(glow.settings.syncInterval).toBeVisible();
    await glow.settings.syncInterval.fill('120');
    await glow.settings.saveChanges.click();

    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.syncInterval).toHaveValue('120');
  });

  test('DEV-H35 the database exports as a file', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    await expect(glow.settings.exportDatabase).toBeVisible();
    const download = glow.page.waitForEvent('download', { timeout: 60_000 });
    await glow.settings.exportDatabase.click();

    expect((await download).suggestedFilename()).toBeTruthy();
  });

  test('DEV-H36 the network switch says which network is in use', async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    await expect(glow.settings.section('Network')).toBeVisible();
    await expect(glow.settings.mainnetButton).toBeVisible();
    await expect(glow.settings.regtestButton).toBeVisible();

    // The screen has to agree with the network the wallet is actually on.
    // Being told the wrong network is how someone sends real money by mistake.
    await expect(glow.page.getByText('Changing network will reload the app')).toBeVisible();
    expect(await glow.settings.selectedNetwork()).toBe(glow.network);
  });

  // Receive USD and Priority deposit claim were here too, until Glow removed
  // both switches (gone from glow-web main by 2026-10-12).
  test('DEV-H37 the Prefer Spark switch holds what it is set to', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    const control = glow.settings.preferSpark;
    await expect(control).toBeVisible();
    const before = await control.getAttribute('aria-checked');

    await control.click();
    await expect(control).not.toHaveAttribute('aria-checked', before ?? '');
    await glow.settings.saveChanges.click();

    // A setting that forgets itself on the next visit was never set.
    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.preferSpark).not.toHaveAttribute('aria-checked', before ?? '');
  });

  test('DEV-H38 the network-aware fee type is developer only', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // Three fee types in developer mode, two without it: "Network + leeway"
    // is gated, so a normal user is never offered it.
    await glow.openSettings();
    const options = await glow.settings.maxFeeTypes();
    expect(options).toContain('Network + leeway');

    await glow.page.goto(glow.url(), { waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openSettings();
    expect(await glow.settings.maxFeeTypes()).not.toContain('Network + leeway');
  });

  /*
   * Save keeps only what was changed (#629, #630). Left empty, Sync interval
   * and Custom domain follow the SDK's defaults, shown only as hints, so a
   * later change to a default still reaches the device. Prefer Spark is the
   * one change here; the put-back keys undo it after.
   */
  test('DEV-H53 saving one change leaves the other developer settings on their defaults', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    const control = glow.settings.preferSpark;
    await expect(control).toBeVisible();
    const before = await control.getAttribute('aria-checked');
    await control.click();
    await expect(control).not.toHaveAttribute('aria-checked', before ?? '');
    await glow.settings.saveChanges.click();

    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.syncInterval).toHaveValue('');
    await expect(glow.settings.syncInterval).toHaveAttribute('placeholder', /\S/);
    await expect(glow.settings.lnurlDomain).toHaveValue('');
    await expect(glow.settings.lnurlDomain).toHaveAttribute('placeholder', glow.network === 'mainnet' ? 'breez.cash' : /\S/);
  });

});

/**
 * The custom LNURL domain is the wallet's Lightning address: a domain Breez
 * does not serve leaves it without one, so this stays on regtest.
 */
test.describe('H. Settings, buying bitcoin, error messages: LNURL domain @dev', regtestOnly(NOT_ON_MAINNET.lnurlDomain), () => {
  test.beforeEach(async ({ emptyWallet: glow }) => {
    await glow.reopen({ dev: true });
  });

  test('DEV-H34 a custom LNURL domain is kept', async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    await expect(glow.settings.lnurlDomain).toBeVisible();
    await glow.settings.lnurlDomain.fill('qa.example.com');
    await glow.settings.saveChanges.click();

    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.lnurlDomain).toHaveValue('qa.example.com');

    // A domain Breez does not serve leaves the wallet without a working
    // Lightning address, so it is cleared again before the wallet goes on.
    await glow.settings.lnurlDomain.fill('');
    await glow.settings.saveChanges.click();
    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.lnurlDomain).toHaveValue('');
  });
});

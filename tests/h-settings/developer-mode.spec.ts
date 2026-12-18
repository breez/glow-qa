import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group H: turning developer mode on and off.
 *
 * On the shared empty wallet: developer mode switched on by tapping is put
 * back off when the wallet is handed on (src/fixtures/shared-wallets.ts).
 *
 * Two ways in, and they behave differently on purpose. Five taps on the
 * version row is the deliberate one and it sticks; ?dev=true in the address
 * bar is the temporary one and must not, because a link would otherwise leave
 * the database export and the network switch on for the life of the install
 * with nothing on screen saying so.
 */

test.describe('H. Settings, buying bitcoin, error messages: developer mode @dev', () => {
  test.beforeEach(async ({ emptyWallet: glow }) => {
    await glow.openSettings();
  });

  // Won't fix (#556, 2026-11-04): the countdown sits half under the Save Changes
  // bar; that is accepted, so only that it shows is checked.
  test('DEV-H27 tapping the version counts down to developer mode @wontfix-556', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.settings.version.click();
    await glow.settings.version.click();

    // The count is the only sign anything is happening, so a user who started
    // by accident can see it and stop.
    await expect(glow.page.getByText(/more taps to enable dev mode/i)).toBeVisible();

    await view.check('settings, dev mode countdown');
  });

  test('DEV-H28 five taps turn developer mode on', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    for (let i = 0; i < 5; i++) await glow.settings.version.click();

    await expect(glow.settings.version).toHaveText(/\(dev\)/);
    await expect(glow.settings.section('Network')).toBeVisible();
    await expect(glow.settings.exportDatabase).toBeVisible();
  });

  test('DEV-H29 developer mode turned on by tapping is remembered', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    for (let i = 0; i < 5; i++) await glow.settings.version.click();
    await expect(glow.settings.version).toHaveText(/\(dev\)/);

    await glow.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openSettings();

    await expect(glow.settings.version).toHaveText(/\(dev\)/);
    await expect(glow.settings.exportDatabase).toBeVisible();
  });

  // Won't fix (#555, 2026-11-04): after a network switch, developer mode comes
  // back on when Settings reopens; that is accepted, so no network switch here.
  test('DEV-H30 five more taps turn it off again @wontfix-555', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    for (let i = 0; i < 5; i++) await glow.settings.version.click();
    await expect(glow.settings.version).toHaveText(/\(dev\)/);

    for (let i = 0; i < 5; i++) await glow.settings.version.click();

    await expect(glow.settings.version).not.toHaveText(/\(dev\)/);
    await expect(glow.settings.exportDatabase).toBeHidden();
  });

  test('DEV-H31 taps stop counting if they are too slow', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.settings.version.click();
    await glow.settings.version.click();
    // The counter resets after a couple of seconds, so a stray tap today and
    // another next week never adds up to switching this on.
    await glow.page.waitForTimeout(3_000);
    await glow.settings.version.click();

    await expect(glow.settings.version).not.toHaveText(/\(dev\)/);
    await expect(glow.settings.exportDatabase).toBeHidden();
  });

  test('DEV-H32 ?dev=true works but is deliberately forgotten', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.page.goto(glow.url({ dev: true }), { waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openSettings();
    await expect(glow.settings.exportDatabase).toBeVisible();
    await glow.settings.close();

    // Back without the parameter: a shared link must not leave the developer
    // surfaces switched on for good.
    await glow.page.goto(glow.url(), { waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openSettings();
    await expect(glow.settings.exportDatabase).toBeHidden();
  });
});

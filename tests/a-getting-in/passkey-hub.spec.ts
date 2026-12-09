import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { addPasskeyDevice, PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';

/**
 * The Passkey & Labels hub.
 *
 * Behind ?dev=true and `isPasskeyMode`, so no normal user reaches it. Kept out
 * of a normal run: a failure here says nothing about what users experience.
 *
 * Labels are separate wallets behind one passkey, which makes switching the
 * dangerous part: landing on the wrong one would show someone a balance that
 * is not theirs, or none of their own. Worth having ready for whenever Breez
 * takes this out of developer mode.
 */

test.describe('A. Getting in and staying signed in: passkey hub and labels @dev', regtestOnly(NOT_ON_MAINNET.devMode), () => {
  test.skip(({ browserName }) => browserName !== 'chromium', PASSKEY_CHROME_ONLY);

  test('DEV-A30 passkey management shows the passkey and where it came from', async ({ glow, view }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openPasskeyHub();
    await glow.passkeys.manage.click();

    await expect(glow.passkeys.credentials.first()).toBeVisible({ timeout: 30_000 });
    await view.check('passkey management');
  });

  test('DEV-A31 a hidden passkey stays hidden after a reload', async ({ glow }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openPasskeyHub();
    await glow.passkeys.manage.click();
    await expect(glow.passkeys.credentials.first()).toBeVisible({ timeout: 30_000 });

    const before = await glow.passkeys.credentials.count();
    await expect(glow.passkeys.hide.first()).toBeVisible();

    await glow.passkeys.hide.first().click();
    await expect(glow.passkeys.credentials).toHaveCount(before - 1);

    await glow.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await glow.openPasskeyHub();
    await glow.passkeys.manage.click();
    await expect(glow.passkeys.credentials).toHaveCount(before - 1);
  });

  test('DEV-A32 a second label is listed alongside the first', async ({ glow, view }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openPasskeyHub();
    await glow.passkeys.labels.click();
    await expect(glow.labels.addLabel).toBeVisible({ timeout: 30_000 });

    const before = await glow.labels.rows.count();
    await glow.labels.add('qa-second');

    await expect(glow.labels.rows).toHaveCount(before + 1);
    await expect(glow.labels.row('qa-second')).toBeVisible();

    await view.check('labels');
  });

  test('DEV-A33 switching label reaches a different wallet', async ({ glow }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    const first = await glow.walletIdentity();

    await glow.openPasskeyHub();
    await glow.passkeys.labels.click();
    await glow.labels.add('qa-second');
    await glow.labels.switchTo('qa-second');

    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    const second = await glow.walletIdentity();

    // A separate wallet, or the label means nothing.
    expect(second).not.toBe(first);
  });

  test('DEV-A34 switching back returns the first wallet intact', async ({ glow }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    const first = await glow.walletIdentity();

    await glow.openPasskeyHub();
    await glow.passkeys.labels.click();
    const original = await glow.labels.activeLabel();
    await glow.labels.add('qa-second');
    await glow.labels.switchTo('qa-second');
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openPasskeyHub();
    await glow.passkeys.labels.click();
    await glow.labels.switchTo(original);
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    expect(await glow.walletIdentity()).toBe(first);
  });

  test('DEV-A35 a duplicate label is refused', async ({ glow }) => {
    await addPasskeyDevice(glow.page);
    await glow.open({ dev: true });
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.openPasskeyHub();
    await glow.passkeys.labels.click();
    await expect(glow.labels.addLabel).toBeVisible({ timeout: 30_000 });

    const existing = await glow.labels.activeLabel();
    const before = await glow.labels.rows.count();
    await glow.labels.add(existing);

    // Refused with a message, or simply not added. Silently replacing the
    // existing label would put a second wallet behind a name already in use.
    await expect(glow.labels.rows).toHaveCount(before);
  });

});

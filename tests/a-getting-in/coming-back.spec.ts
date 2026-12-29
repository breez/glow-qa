import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { addPasskeyDevice, PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';
import { GlowApp } from '../../src/pages/GlowApp';
import { syncedBalance } from '../../src/utils/mainnet';

/** Group A: coming back later, and staying signed in. */

/** A page on another site, answered by the test itself, for leaving Glow. */
const ELSEWHERE = 'https://elsewhere.test/';

test.describe('A. Getting in and staying signed in: coming back', () => {
  test('A19 a refresh keeps the wallet signed in @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.createWallet();

    await glow.page.reload({ waitUntil: 'domcontentloaded' });

    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await expect(glow.landing.createWallet).toBeHidden();
  });

  test('A20 leaving and coming back keeps the wallet signed in', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.createWallet();

    // Navigating away and back is the closest a test gets to closing the tab
    // while keeping the same storage behind it. Away means another site,
    // answered inside the browser: in WebKit, about:blank in the same tab
    // never lets go of a page with a wallet open (the page stops answering and
    // the browser process aborts), while another site loads at once
    // (2026-12-29). Going to another site is also what a person leaving does.
    await glow.page.route(ELSEWHERE, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Elsewhere</title>' }));
    await glow.page.goto(ELSEWHERE);
    await glow.page.goto(glow.url(), { waitUntil: 'domcontentloaded' });

    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
  });

  test('A21 a passkey signs back into the same wallet', regtestOnly(NOT_ON_MAINNET.newWallet), async ({ glow, browserName }) => {
    test.skip(browserName !== 'chromium', PASSKEY_CHROME_ONLY);
    await addPasskeyDevice(glow.page);
    await glow.open();
    await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    const before = await glow.walletIdentity();

    await glow.logOut();
    // Signing back in uses the same simulated device, so it should land on the
    // same wallet rather than making a new one. A browser Glow cannot ask
    // silently offers Create Passkey and Use Existing Passkey side by side;
    // signing back in is the second.
    await glow.landing.waitForReady();
    if (await glow.landing.offersPasskeys()) await glow.landing.useExistingPasskey.click();
    else await glow.landing.createWallet.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    expect(await glow.walletIdentity()).toBe(before);
  });

  test('A22 two tabs show the same wallet', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    // Read once synced: mid-sync the balance can show only part of the
    // wallet for a moment (₿151 746 of ₿155 608 once, 2026-10-22).
    const balance = await syncedBalance(glow);
    const payments = await glow.wallet.transactions.count();

    // A second tab in the same context: the same storage, the same wallet.
    const second = await glow.page.context().newPage();
    const other = new GlowApp(second, glow.network);
    await second.goto(other.url(), { waitUntil: 'domcontentloaded' });
    await expect(other.wallet.balance).toBeVisible({ timeout: 90_000 });

    // Compared on balance and history, not on a receive address: a fresh
    // address is issued per request, so two tabs are meant to differ there.
    await expect
      .poll(() => other.wallet.balanceSats(), { timeout: 90_000 })
      .toBe(balance);
    await expect(other.wallet.transactions).toHaveCount(payments);

    await second.close();
  });

  test('A23 logging out in one tab signs the other out too', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    test.slow();
    await glow.open();
    await glow.createWallet();

    const second = await glow.page.context().newPage();
    const { GlowApp } = await import('../../src/pages/GlowApp');
    const other = new GlowApp(second, glow.network);
    await second.goto(other.url(), { waitUntil: 'domcontentloaded' });
    await expect(other.wallet.balance).toBeVisible({ timeout: 90_000 });

    await glow.logOut();

    // The wallet was erased from this device. A second tab still showing it,
    // and still able to spend, would mean it was not erased at all.
    await second.reload({ waitUntil: 'domcontentloaded' });
    await expect(other.landing.createWallet).toBeVisible({ timeout: 90_000 });
    await expect(other.wallet.balance).toHaveCount(0);

    await second.close();
  });
});

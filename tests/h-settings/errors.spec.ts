import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/** Group H: when things go wrong, and what the app says. */

test.describe('H. Settings, buying bitcoin, error messages: when things go wrong', () => {
  test('H17 going offline is announced, not hidden @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    const before = await glow.wallet.balanceSats();

    await glow.page.context().setOffline(true);
    try {
      await expect(glow.offlineBanner).toBeVisible({ timeout: 60_000 });
      // The balance may go stale, but it must not change on its own while
      // there is nothing to sync with.
      expect(await glow.wallet.balanceSats()).toBe(before);

      await view.check('offline');
    } finally {
      await glow.page.context().setOffline(false);
    }
  });

  test('H18 coming back online clears the warning without a refresh', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.page.context().setOffline(true);
    await expect(glow.offlineBanner).toBeVisible({ timeout: 60_000 });

    await glow.page.context().setOffline(false);
    await expect(glow.offlineBanner).toBeHidden({ timeout: 90_000 });
    await expect(glow.wallet.balance).toBeVisible();
  });

  test('H19 a crash while Glow starts shows the crash screen, not the loading screen', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    const page = glow.page;
    // Every read of the wallet's saved settings fails, as when the browser
    // blocks site data. Armed per tab, so the page is normal again once the
    // flag is gone.
    await page.addInitScript(() => {
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (this === localStorage && original.call(sessionStorage, 'qa_block_storage') === '1') {
          throw new DOMException('The browser blocks site data', 'SecurityError');
        }
        return original.call(this, key);
      };
    });

    try {
      await page.evaluate(() => sessionStorage.setItem('qa_block_storage', '1'));
      await page.reload({ waitUntil: 'domcontentloaded' });

      await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText('Could not open Glow', { exact: true })).toBeVisible();

      // The details sit under the Error row. A tap only lands if nothing, the
      // loading screen included, lies over the crash screen.
      await page.getByRole('button', { name: 'Error', exact: true }).click({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Copy Error' })).toBeVisible();
      await expect(page.locator('code').first()).not.toBeEmpty();

      await view.check('crash screen');
    } finally {
      await page.evaluate(() => sessionStorage.removeItem('qa_block_storage')).catch(() => {});
      await glow.reopen();
    }
  });

  test('H20 a toast is readable and goes away on its own', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, browserName }) => {
    test.skip(browserName !== 'chromium', 'Copying is what raises a toast, and that needs Chrome.');
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible();

    await glow.receive.copyButton.first().click();

    // Copying with no feedback leaves the user unsure it worked, so the toast
    // is the feature, not a nicety.
    const toast = glow.page.getByText(/copied/i).first();
    await expect(toast).toBeVisible({ timeout: 10_000 });
    await expect(toast).toBeHidden({ timeout: 30_000 });
  });

  test("H21 no screen breaks Glow's security rules", async ({ emptyWallet: glow }) => {
    // Glow tells the browser what it may load and from where. Anything outside
    // those rules is blocked, and whatever needed it quietly breaks.
    await glow.page.addInitScript(() => {
      const w = window as unknown as { __qaBlocked: string[] };
      w.__qaBlocked = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        w.__qaBlocked.push(`${e.effectiveDirective} ${e.blockedURI}`);
      });
    });
    await glow.reopen();

    await glow.openReceive();
    await glow.closeSheet();
    await glow.openSend();
    await glow.closeSheet();
    await glow.openSettings();
    await glow.settings.close();

    const blocked = await glow.page.evaluate(() => (window as unknown as { __qaBlocked: string[] }).__qaBlocked);
    expect(blocked, "the browser blocked something under Glow's security rules").toEqual([]);
  });

  test('H40 only values can be selected, not the words around them', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    const address = await glow.receiveAddress();
    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });

    // A double click selects as a long press does on the phone.
    const selected = () => glow.page.evaluate(() => window.getSelection()?.toString().trim() ?? '');
    await glow.page.getByText('Destination', { exact: true }).dblclick();
    expect(await selected(), 'a label should not be selectable').toBe('');

    // The destination stays selectable, so it can be checked or copied.
    await glow.page.getByText(address, { exact: true }).dblclick();
    expect(await selected(), 'the destination should be selectable').toBe(address);
    await glow.closeSheet();
  });
});

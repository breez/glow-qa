import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { invoiceDescription } from '../../src/utils/bolt11';

/**
 * Group H: buying bitcoin.
 *
 * On mainnet Buy opens a sheet with MoonPay, Cash App and Mt Pelerin to choose
 * from. Each asks for an amount first. MoonPay's is in dollars, at least $20, with quick
 * amounts; Continue opens MoonPay's checkout in a new tab, delivering USDC to
 * the USD balance or bitcoin, by the mode the wallet is in (#540).
 *
 * Glow opens a blank tab as Continue is tapped and points it at MoonPay once
 * the SDK has the link, so what to wait for is a new page, not a sheet. No
 * purchase is ever completed: MoonPay's flow is MoonPay's, but sending the
 * user to the wrong place is Glow's. Mt Pelerin works the same way: an amount
 * in the currency the balance shows (dollars by default), or in sats, then its
 * checkout in a new tab (glow-web #633).
 */

const MOONPAY_TAB_WAIT = 30_000;

/** Buy, MoonPay, $50, Continue: the tab MoonPay's checkout opens in, or null. */
async function openMoonpay(glow: GlowApp) {
  await glow.wallet.buyButton.click();
  await glow.buy.provider('MoonPay').click();
  await glow.buy.moonpayQuick(50).click();
  const opened = glow.page.context().waitForEvent('page', { timeout: MOONPAY_TAB_WAIT }).catch(() => null);
  await glow.buy.moonpayContinue.click();
  return opened;
}

test.describe('H. Settings, buying bitcoin, error messages: buying bitcoin', () => {
  test('H14 Buy offers MoonPay, Cash App and Mt Pelerin @smoke', { tag: '@mainnet' }, async ({ emptyWallet: glow, view }) => {
    await glow.wallet.buyButton.click();

    await expect(glow.buy.heading).toBeVisible();
    await expect(glow.buy.provider('MoonPay')).toBeVisible();
    await expect(glow.buy.provider('Cash App')).toBeVisible();
    await expect(glow.buy.provider('Mt Pelerin')).toBeVisible();

    await view.check('buy');
  });

  test('H15 MoonPay with an amount lands on moonpay.com', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    const provider = await openMoonpay(glow);

    expect(provider, 'Choosing MoonPay opened no window').not.toBeNull();
    await provider!.waitForLoadState('domcontentloaded').catch(() => {});
    await expect(provider!).toHaveURL(/moonpay\.com/i);
    await provider!.close();
  });

  test('H16 coming back from MoonPay leaves the wallet untouched', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    const before = await glow.wallet.balanceSats();

    const provider = await openMoonpay(glow);
    expect(provider, 'Choosing MoonPay opened no window').not.toBeNull();
    await provider!.close();

    // Leaving and returning starts no purchase and moves no money.
    await glow.page.bringToFront();
    await expect(glow.wallet.buyButton).toBeVisible();
    expect(await glow.wallet.balanceSats()).toBe(before);
  });

  test('H24 MoonPay asks for an amount in dollars and says it arrives as bitcoin', { tag: '@mainnet' }, async ({ emptyWallet: glow, view }) => {
    await glow.wallet.buyButton.click();
    await glow.buy.provider('MoonPay').click();

    await expect(glow.buy.moonpayAmount).toHaveAttribute('placeholder', 'Enter amount in USD');
    for (const dollars of [50, 100, 200]) await expect(glow.buy.moonpayQuick(dollars)).toBeVisible();
    await expect(glow.buy.moonpayArrives).toHaveText('Arrives as bitcoin within minutes. MoonPay shows its fees at checkout.');
    await view.check('buy, moonpay amount');
    await glow.closeSheet();
  });

  test('H25 a MoonPay amount under $20 is refused before MoonPay opens', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    await glow.wallet.buyButton.click();
    await glow.buy.provider('MoonPay').click();
    await glow.buy.moonpayAmount.click();
    await glow.page.keyboard.type('10');

    const opened = glow.page.context().waitForEvent('page', { timeout: 5_000 }).catch(() => null);
    await glow.buy.moonpayContinue.click();
    await expect(glow.page.getByText('Amount must be at least $20', { exact: true })).toBeVisible({ timeout: 10_000 });
    expect(await opened, 'MoonPay must not open for less than $20').toBeNull();
    await glow.closeSheet();
  });

  test('H26 in USD mode MoonPay says the purchase arrives in the USD balance', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    /*
     * The empty wallet switched to USD: nothing to convert, so Confirm only
     * changes the mode (E8 is the same screen, cancelled). Switched back at
     * the end, whatever happens: the mode stays with this browser.
     */
    await glow.stable.acceptExplanation();
    await glow.reopen();
    try {
      await glow.stable.toggle.click();
      await expect(glow.stable.tooLow).toBeVisible({ timeout: 60_000 });
      await glow.stable.confirm.click();
      await expect.poll(() => glow.stable.currentUnit(), { timeout: 60_000 }).toBe('USD');

      await glow.wallet.buyButton.click();
      await glow.buy.provider('MoonPay').click();
      await expect(glow.buy.moonpayArrives).toHaveText('Arrives in your USD balance within minutes. MoonPay shows its fees at checkout.');
      await glow.closeSheet();
    } finally {
      await glow.dismissAnySheet().catch(() => {});
      if ((await glow.stable.currentUnit()) === 'USD') {
        await glow.stable.toggle.click();
        await expect(glow.stable.tooLow).toBeVisible({ timeout: 60_000 });
        await glow.stable.confirm.click();
        await expect.poll(() => glow.stable.currentUnit(), { timeout: 60_000 }).toBe('SATS');
      }
    }
  });

  test('H53 Mt Pelerin asks for an amount in dollars and says it arrives as bitcoin', { tag: '@mainnet' }, async ({ emptyWallet: glow, view }) => {
    await glow.wallet.buyButton.click();
    await glow.buy.provider('Mt Pelerin').click();

    // The balance shows dollars, a currency Mt Pelerin takes, so it starts there.
    await expect(glow.buy.mtPelerinAmount).toHaveAttribute('placeholder', 'Enter amount in USD');
    for (const dollars of [50, 100, 200]) await expect(glow.buy.mtPelerinQuick(dollars)).toBeVisible();
    await expect(glow.buy.mtPelerinArrives).toHaveText('Arrives as bitcoin. Mt Pelerin shows its fees at checkout.');
    await view.check('buy, mt pelerin amount');
    await glow.closeSheet();
  });

  test('H54 Mt Pelerin with an amount lands on mtpelerin.com', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    await glow.wallet.buyButton.click();
    await glow.buy.provider('Mt Pelerin').click();
    await glow.buy.mtPelerinQuick(50).click();
    const opened = glow.page.context().waitForEvent('page', { timeout: MOONPAY_TAB_WAIT }).catch(() => null);
    await glow.buy.mtPelerinContinue.click();
    const provider = await opened;

    expect(provider, 'Choosing Mt Pelerin opened no window').not.toBeNull();
    await provider!.waitForLoadState('domcontentloaded').catch(() => {});
    await expect(provider!).toHaveURL(/mtpelerin\.com/i);
    await provider!.close();
  });

  test.describe('a Cash App amount', () => {
    for (const [label, value] of [
      ['zero', '0'],
      ['letters', 'abc'],
    ] as const) {
      test(`H22 ${label} is refused`, { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
        // Tapped just after the last test's Buy sheet closed, Buy can fall
        // straight back to closing (Safari, 2026-10-27): tapped again then.
        await expect(async () => {
          if (await glow.buy.provider('Cash App').isHidden()) await glow.wallet.buyButton.click();
          await expect(glow.buy.provider('Cash App')).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 20_000 });
        await glow.buy.provider('Cash App').click();
        await expect(glow.buy.cashAppAmount).toBeVisible();

        // The field says what it counts in, so nobody types dollars into sats.
        await expect(glow.buy.cashAppAmount).toHaveAttribute('placeholder', 'Enter amount in sats');
        await expect(glow.buy.cashAppUnit).toBeVisible();

        await glow.buy.cashAppAmount.click();
        await glow.page.keyboard.type(value);
        await expect(glow.buy.cashAppContinue).toBeDisabled();
      });
    }
  });

  test('H23 a Cash App amount gives a link and a QR, and nothing is paid', { tag: '@mainnet' }, async ({ emptyWallet: glow, view }) => {
    const before = await glow.wallet.balanceSats();

    await glow.wallet.buyButton.click();
    await glow.buy.provider('Cash App').click();
    await glow.buy.cashAppAmount.click();
    await glow.page.keyboard.type('10000');
    await glow.buy.cashAppContinue.click();

    // What Cash App is handed: a link to open, or a QR for another device.
    await expect(glow.buy.cashAppLink).toBeVisible({ timeout: 30_000 });
    await expect(glow.buy.cashAppLink).toHaveAttribute('href', /^https:\/\/[^/]*cash\.app\//);
    await expect(glow.buy.cashAppQr).toBeVisible();
    await view.check('buy, cash app link');

    // The invoice is a Flashnet order's, not one the wallet made itself: Cash
    // App refused the wallet's own, so Glow buys through a swap (#557).
    const href = (await glow.buy.cashAppLink.getAttribute('href'))!;
    const invoice = href.split('/').pop()!;
    expect(invoiceDescription(invoice), 'the invoice should be a Flashnet Cash App order').toMatch(/^flashnet-cashapp-ord_/);

    // Asking for the link pays nothing: the money only moves in Cash App.
    await glow.closeSheet();
    expect(await glow.wallet.balanceSats()).toBe(before);
  });
});

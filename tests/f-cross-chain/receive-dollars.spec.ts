import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group F: being paid in dollars, cross-chain.
 *
 * New on the receive sheet: a USD tab beside the BTC one. It is a cross-chain
 * receive, so it needs a route to exist between the chain the money comes from
 * and Spark. Regtest has none, which makes the whole point of these tests what
 * the app says when it cannot do the thing it is offering.
 *
 * A tab that takes an amount, thinks, and then says nothing would be worse
 * than no tab at all.
 */

test.describe('F. Cross-chain USDC/USDT: being paid in dollars', () => {
  test.beforeEach(async ({ emptyWallet: glow }) => {
    // Glow keeps the dollar flow's step and amount in memory while the sheet
    // is closed, so a borrowed wallet starts from a fresh load.
    await glow.reopen();
    await glow.openReceive();
  });

  test('F1 the USD tab asks how much, and Continue waits for an amount @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.receive.usdTab.click();

    await expect(glow.receive.usdAmountInput).toBeVisible();
    await expect(glow.receive.usdContinue).toBeDisabled();
    await view.check('receive, usd tab');

    await glow.receive.usdAmountInput.pressSequentially('25', { delay: 100 });
    await expect(glow.receive.usdContinue).toBeEnabled();
    await glow.receive.usdAmountInput.clear();
    await expect(glow.receive.usdContinue).toBeDisabled();
  });

  test('F2 the dollar presets fill the amount', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.receive.usdTab.click();
    await expect(glow.receive.usdAmountInput).toBeVisible();

    for (const dollars of [10, 50, 200]) {
      await glow.receive.usdPreset(dollars).click();
      await expect(glow.receive.usdAmountInput).toHaveValue(String(dollars));
    }
  });

  test('F3 switching back to bitcoin after the dollar step still works', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('25');
    await glow.receive.usdContinue.click();
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });

    // Back out of the dollar flow: a user who changes their mind must still
    // reach bitcoin.
    await sheet.getByRole('button', { name: 'Back', exact: true }).click();
    await glow.receive.btcTab.click();
    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible({ timeout: 60_000 });
  });

  test('F5 a minus typed into the USD amount is dropped', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // #472 cleans the amount as it is typed: "-10" stands as "10", so the
    // minus can never reach a request.
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('-10');
    await expect(glow.receive.usdAmountInput).toHaveValue('10');
  });

  test('F6 a comma is taken as the decimal point', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // #472: "5,50" is how most of Europe types five and a half.
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('5,50');
    await expect(glow.receive.usdAmountInput).toHaveValue('5.50');
  });

  for (const [label, typed, kept] of [
    ['zero', '0', '0'],
    ['letters', 'abc', ''],
  ] as const) {
    test(`F4 a USD amount of ${label} cannot continue`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      await glow.receive.usdTab.click();
      await glow.receive.usdAmountInput.pressSequentially(typed, { delay: 100 });

      // Letters are not taken at all; zero is, and is no amount.
      await expect(glow.receive.usdAmountInput).toHaveValue(kept);
      await expect(glow.receive.usdContinue).toBeDisabled();
    });
  }

});

/**
 * Where cross-chain is switched off, as it is off mainnet, the SDK refuses to
 * look up routes, and Glow says so in words a user can read (#517) instead of
 * the SDK's note to developers. The send side is in send-dollars.spec.ts.
 */
test.describe('F. Cross-chain USDC/USDT: switched off', () => {
  test('F29 asking for dollars where they are switched off says so', regtestOnly(NOT_ON_MAINNET.crossChainOff), async ({ emptyWallet: glow }) => {
    await glow.reopen();
    await glow.openReceive();
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('25');
    await glow.receive.usdContinue.click();
    await expect(glow.page.getByText('USD payments are disabled', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.getByText('Select coin'), 'no route is offered').toHaveCount(0);
  });
});

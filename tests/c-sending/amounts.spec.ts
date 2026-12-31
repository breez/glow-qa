import { test, expect, sideBySide, labelPair } from '../../src/fixtures/glow';
import { playLightningAddress, PLAYED_LIGHTNING_ADDRESS } from '../../src/utils/lnurl';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group C: choosing how much to send.
 *
 * Send All is the highest-risk action in the wallet: it empties it, and the
 * amount it works out has to leave exactly enough behind for the fee. Too much
 * and money is stranded, too little and the payment fails after the user
 * believed it was sent.
 *
 * The quick amounts are not fixed buttons. They are picked from a ladder
 * scaled to what the wallet can actually spend, so a wallet with more money
 * must be offered larger ones, and a Lightning address's own limits cap them.
 */

test.describe('C. Sending bitcoin: choosing an amount', () => {
  test.slow();

  /*
   * Typed key by key into the sats amount. The field keeps digits only: a
   * minus or a point is dropped as it is typed, the way the receive amount
   * does (B16), so those two leave a plain positive amount behind.
   */
  for (const [label, typed, kept, canContinue] of [
    ['zero', '0', '0', false],
    ['a negative number', '-1000', '1000', true],
    ['letters', 'abc', '', false],
    ['a decimal', '12.5', '125', true],
  ] as [string, string, string, boolean][]) {
    test(`C49 typing ${label} as the amount`, regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      const address = await payee.receiveAddress();

      await glow.openSend();
      await glow.send.enterDestination(address);
      await expect(glow.send.amountInput).toBeVisible({ timeout: 60_000 });
      await glow.send.amountInput.pressSequentially(typed, { delay: 150 });

      await expect(glow.send.amountInput).toHaveValue(kept);
      if (canContinue) await expect(glow.send.stepContinue).toBeEnabled();
      else await expect(glow.send.stepContinue).toBeDisabled();
      await glow.closeSheet();
    });
  }

  test('C50 the quick amounts fit inside the balance @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const balance = await glow.wallet.balanceSats();

    await sideBySide(glow, payee);
    await labelPair(glow, payee);
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput).toBeVisible();

    const amounts = await glow.send.quickAmountValues();
    expect(amounts.length).toBeGreaterThan(0);
    await glow.closeSheet();

    /*
     * Read again. Every project shares one funded regtest wallet — the
     * phrase is stored per network, not per project — so chrome-desktop and
     * chrome-phone spend and top up the same balance while running side by
     * side. A top-up landing between the first read and the amount step made
     * the app offer 10 000 against a balance this test had recorded as
     * 8 102, which looked like an over-offer and was not one.
     */
    const after = await glow.wallet.balanceSats();
    const available = Math.max(balance, after);

    // Offering an amount the wallet cannot cover is the failure here. Glow
    // offers up to three and keeps the largest within 98% of what can be
    // spent, leaving room for the fee and off Send All's own amount.
    expect(amounts.length).toBeLessThanOrEqual(3);
    for (const amount of amounts) expect(amount).toBeLessThanOrEqual(available * 0.98);
    // Ascending, so the three read as a range rather than an arbitrary set.
    expect([...amounts].sort((a, b) => a - b)).toEqual(amounts);
  });

  test('C51 a quick amount fills the field with exactly that amount', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await sideBySide(glow, payee);
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput).toBeVisible();

    const amounts = await glow.send.quickAmountValues();
    const first = amounts[0];
    expect(first).toBeDefined();

    await glow.send.quickAmount(first!).click();
    const entered = (await glow.send.amountInput.inputValue()).replace(/[^\d]/g, '');
    expect(Number(entered)).toBe(first);
  });

  test('C52 the quick amounts grow with the balance', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ emptyWallet, fundedWallet, fundedPeer: payee }) => {
    // A near-empty wallet and a funded one, asked for quick amounts on the
    // same kind of destination. The funded one must be offered more.
    await sideBySide(fundedWallet, payee);
    const address = await payee.receiveAddress();

    await emptyWallet.openSend();
    await emptyWallet.send.enterDestination(address);
    const poor = (await emptyWallet.send.quickAmountValues().catch(() => [])) as number[];
    await emptyWallet.closeSheet();

    await fundedWallet.openSend();
    await fundedWallet.send.enterDestination(address);
    await expect(fundedWallet.send.amountInput).toBeVisible();
    const rich = await fundedWallet.send.quickAmountValues();

    expect(rich.length).toBeGreaterThan(0);
    if (poor.length) {
      expect(Math.max(...rich)).toBeGreaterThan(Math.max(...poor));
    }
  });

  test('C53 paying a Lightning address, the quick amounts stay inside its limits', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    // A played service, answered inside the browser: looked up, never paid.
    // It takes 1 500 to 2 500 sats, under the wallet's balance, so its own
    // limits are what bind.
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1_500, maxSats: 2_500 });
    try {
      await glow.openSend();
      await glow.send.enterDestination(PLAYED_LIGHTNING_ADDRESS);
      await expect(glow.send.lnurlAmountInput).toBeVisible({ timeout: 45_000 });

      const amounts = await glow.send.quickAmountValues();
      expect(amounts.length).toBeGreaterThan(0);
      for (const amount of amounts) {
        expect(amount).toBeGreaterThanOrEqual(1_500);
        expect(amount).toBeLessThanOrEqual(2_500);
      }
      await glow.closeSheet();
    } finally {
      // The borrowed wallet's page outlives this test.
      await stop();
    }
  });

  test('C54 Send All is offered when there is a balance, and not when there is not', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
    emptyWallet,
    fundedWallet,
    fundedPeer: payee,
  }) => {
    await sideBySide(fundedWallet, payee);
    const address = await payee.receiveAddress();

    await emptyWallet.openSend();
    await emptyWallet.send.enterDestination(address);
    await expect(emptyWallet.send.sendAll).toHaveCount(0);
    await emptyWallet.closeSheet();

    await fundedWallet.openSend();
    await fundedWallet.send.enterDestination(address);
    await expect(fundedWallet.send.sendAll).toBeVisible();
  });

  test('C55 Send All fills in an amount the wallet can actually pay', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
    fundedWallet: glow,
    fundedPeer: payee,
    view,
  }) => {
    const balance = await glow.wallet.balanceSats();

    await sideBySide(glow, payee);
    await labelPair(glow, payee);
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.sendAll).toBeVisible();
    await glow.send.sendAll.click();

    const entered = Number((await glow.send.amountInput.inputValue()).replace(/[^\d]/g, ''));
    /*
     * Not so far under that money is stranded. There is deliberately no
     * upper bound against `balance`: the funded regtest wallet is shared by
     * every project, so a top-up from another one can raise the real balance
     * between this read and Send All — that is how 54 009 came to be
     * "more than" a balance recorded as 44 108. What Send All must get right
     * is that the wallet can actually pay it, and the app answers that
     * itself below: Confirm enabled and no insufficient-funds warning.
     */
    expect(entered).toBeGreaterThan(0);
    expect(entered).toBeGreaterThan(balance * 0.9);

    await glow.send.stepContinue.click();
    // Right after money has moved, Glow may hold part of the balance for a few
    // minutes and says so (#535, #537): waited out, as a user is told to.
    const settling = glow.send.message(/while your balance settles/);
    for (let i = 0; i < 6 && (await settling.isVisible({ timeout: 5_000 }).catch(() => false)); i++) {
      await glow.page.waitForTimeout(60_000);
      await glow.send.stepContinue.click();
    }
    // The destination is an on-chain address, so a fee step sits between the
    // amount and the confirmation and Confirm does not exist until a rate is
    // picked.
    await glow.send.chooseFee('Medium');
    await expect(glow.send.confirmButton).toBeEnabled();
    await expect(glow.send.insufficientFunds).toHaveCount(0);

    await view.check('send all, confirm');
  });

  test('C56 an amount larger than the balance is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const balance = await glow.wallet.balanceSats();

    await sideBySide(glow, payee);
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await glow.send.amountInput.fill(String(balance * 10));

    /*
     * The app refuses by disabling Continue, so there is nothing to click.
     * `stepContinue` is the amount step's own; `continue-button` belongs to
     * the destination step.
     */
    await expect(glow.send.stepContinue).toBeDisabled();

    // And it must not have carried on as though the payment can be made.
    await expect(glow.send.confirmButton).toHaveCount(0);

    // Said as it is typed, not left to a dead button.
    await expect(glow.send.message('Amount exceeds available balance')).toBeVisible();
  });

  test('C57 the whole balance typed by hand is refused: the fee does not fit', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
    // Typed, not Send All: only Send All leaves room for the fee. Never sent.
    const address = await payee.receiveAddress();
    const balance = await glow.wallet.balanceSats();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 60_000 });
    await glow.send.amountInput.pressSequentially(String(balance), { delay: 50 });
    await glow.send.stepContinue.click();
    await glow.send.chooseFee('Medium');

    await expect(glow.send.insufficientFunds).toBeVisible({ timeout: 60_000 });
    await expect(glow.send.confirmButton).toBeDisabled();
    await glow.closeSheet();
  });

  test('C58 an on-chain amount below the minimum is refused', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
    // 100 sats, below what a Bitcoin address can be paid at all.
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 60_000 });
    await glow.send.amountInput.pressSequentially('100', { delay: 50 });
    await glow.send.stepContinue.click();

    // Refused on the amount step, before any fee is quoted.
    await expect(glow.send.message('Could not prepare the payment. Please try again.')).toBeVisible({ timeout: 60_000 });
    await expect(glow.send.feeOptions).toHaveCount(0);
    await glow.closeSheet();
  });

});

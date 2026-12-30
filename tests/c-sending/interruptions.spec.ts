import { test, expect } from '../../src/fixtures/glow';
import { LIGHTNING_FEE_CAP, LIGHTNING_SATS, lightningCost, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

import { expectNothingLostOnceFinal, reading, settle } from '../../src/utils/conservation';

/**
 * Group C: things going wrong mid-payment.
 *
 * Users lose connection, close tabs, tap twice, and walk away halfway. None of
 * that is unusual, and all of it lands on a wallet while it is holding money.
 *
 * Every test here asks the same question, and it is not "did the payment go
 * through". A Lightning payment is atomic: it settles or it does not, and
 * there is no half. So what is checked is that the two sides agree. The
 * receiver gained the amount and the sender lost it plus a fee, or neither
 * moved. A sender short with nothing received is money destroyed; a receiver
 * paid from a sender still holding the balance is money invented. Either would
 * be a serious defect, and an interruption is when they would show.
 */

test.describe('C. Sending bitcoin: interrupted', () => {
  test.slow();

  // Costed as two payments: what it would cost if the second tap went through.
  test('C59 a double tap on Send does not pay twice @smoke', { tag: '@pair', annotation: lightningCost(2) }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const amount = LIGHTNING_SATS;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(amount);

    const before = await reading(glow, payee);
    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await expect(glow.send.confirmButton).toBeEnabled();

    // An impatient tap, or a slow phone registering one press as two.
    await glow.send.confirmTwice();

    // Paid once, and only once: the first tap pays, and the receiver holding
    // twice the amount would mean the second paid an invoice already settled.
    const after = await settle(glow, payee);
    expect(after.receiver - before.receiver, 'the amount arrives exactly once').toBe(amount);
    expect(before.sender - after.sender, 'the sender pays the amount once').toBeGreaterThanOrEqual(amount);
    expect(before.sender - after.sender, 'and one fee, not two payments').toBeLessThanOrEqual(amount + LIGHTNING_FEE_CAP);
  });

  test('C60 losing connection mid-payment leaves the balance honest @smoke', { tag: '@pair', annotation: lightningCost() }, async ({
    fundedWallet: glow,
    fundedPeer: payee,
  }) => {
    // Judged once the outcome is final, which can take minutes: up to ten
    // when a mismatch is read again, more than test.slow() gives.
    test.setTimeout(15 * 60_000);
    const amount = LIGHTNING_SATS;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(amount);

    const before = await reading(glow, payee);
    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await expect(glow.send.confirmButton).toBeEnabled();
    await glow.send.confirm();

    // Pull the connection out from under it.
    await glow.page.context().setOffline(true);
    await glow.page.waitForTimeout(10_000);
    await glow.page.context().setOffline(false);

    await expectNothingLostOnceFinal(glow, payee, before, amount, LIGHTNING_FEE_CAP);
  });

  test('C61 a refresh mid-payment does not lose the money', { tag: '@pair', annotation: lightningCost() }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
    // Judged once the outcome is final, which can take over seven minutes
    // (below), more than test.slow() gives.
    test.setTimeout(20 * 60_000);
    const amount = LIGHTNING_SATS;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(amount);

    const before = await reading(glow, payee);
    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await glow.send.confirm();
    await glow.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    // A send cut short by the reload finishes after Glow comes back, which can
    // take longer than a payment that was left alone, and the payee's open page
    // may not hear of it. So the payee reloads too, and both balances must hold
    // still for a minute, not 15 seconds, before they are compared.
    //
    // Or the send never goes out. Then the SDK holds the money it set aside for
    // it for five minutes (its reservation timeout) before giving it back, and
    // the balances sit still in between: sender short, payee unpaid, nothing
    // lost yet. So a mismatch is read again five minutes later before it
    // counts (2026-12-29: on regtest, the 7 sats came back 5 min 20 s after the
    // reload in each of three runs watched that long; the payment never arrived).
    await payee.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(payee.wallet.balance).toBeVisible({ timeout: 90_000 });
    await expectNothingLostOnceFinal(glow, payee, before, amount, LIGHTNING_FEE_CAP, 5 * 60_000);
  });

  test('C62 walking away from Send sends nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const before = await reading(glow, payee);

    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);

    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await expect(glow.send.confirmButton).toBeEnabled();

    // Stopped one tap short, and the tab reloaded later.
    await glow.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    const after = await settle(glow, payee);
    expect(after.receiver, 'nothing was confirmed, so nothing may arrive').toBe(before.receiver);
    expect(after.sender, 'nothing was confirmed, so nothing may leave').toBe(before.sender);
  });

  test('C63 closing the send sheet mid-flow and reopening starts clean', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
    fundedWallet: glow,
    fundedPeer: payee,
  }) => {
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);

    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await expect(glow.send.confirmButton).toBeEnabled();
    await glow.closeSheet();

    await glow.openSend();
    // A destination left over from last time is how someone pays the wrong
    // person by pressing Send out of habit.
    await expect(glow.send.destinationInput).toHaveValue('');
    await expect(glow.send.continueButton).toBeDisabled();
  });
});

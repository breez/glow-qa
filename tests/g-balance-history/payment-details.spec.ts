import { test, expect, labelPair, sideBySide } from '../../src/fixtures/glow';
import { ensureHistory, HISTORY_ROWS } from '../../src/utils/history';
import { LIGHTNING_SATS, lightningCost, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group G: what a payment says about itself afterwards.
 *
 * The confirm screen deliberately does not carry the description: this is
 * where it lives, and where a user goes to remember what a payment was for.
 * Each kind of payment carries a different set of fields, so each is checked
 * on a payment of that kind rather than assuming one shape fits all.
 */

test.describe('G. Balance and payment history: payment details', () => {
  test.slow();

  test('G10 a Lightning payment sent shows what it was for, emojis and all @smoke', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[lightningCost()].flat()] }, async ({
    fundedWallet: glow,
    fundedPeer: payee,
  }) => {
    const amount = LIGHTNING_SATS;
    await sideBySide(glow, payee);
    await labelPair(glow, payee);
    const received = await payee.wallet.balanceSats();
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(amount, 'Lunch with Ana 🍝☕');
    await payee.closeSheet();

    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await glow.send.confirm();
    await expect.poll(() => payee.wallet.balanceSats(), { timeout: 180_000 }).toBe(received + amount);

    await glow.openLatestPayment();

    await expect(glow.paymentDetails.description).toBeVisible();
    // Same strict-mode trap as G11: the description shows in every list row
    // behind the sheet, in the sheet heading, and as the Description value.
    await expect(glow.paymentDetails.valueFor('Description')).toHaveText('Lunch with Ana 🍝☕');
    await expect(glow.paymentDetails.amount).toBeVisible();
    await expect(glow.paymentDetails.fee).toBeVisible();
    await expect(glow.paymentDetails.dateTime).toBeVisible();
    await expect(glow.paymentDetails.invoice).toBeVisible();
    await expect(glow.paymentDetails.preimage).toBeVisible();
  });

  test('G11 a Lightning payment received shows what it was for, emojis and all', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[lightningCost()].flat()] }, async ({
    fundedPeer: glow,
    fundedWallet: payer,
    view,
  }) => {
    const amount = LIGHTNING_SATS;
    await sideBySide(payer, glow);
    const before = await glow.wallet.balanceSats();
    await glow.openReceive();
    const invoice = await glow.receive.createInvoice(amount, 'Refund from Ana 💸✅');
    await glow.closeSheet();

    await labelPair(payer, glow);
    await payer.openSend();
    await payer.send.enterDestination(invoice);
    await payer.send.confirm();
    await expect.poll(() => glow.wallet.balanceSats(), { timeout: 180_000 }).toBe(before + amount);

    await glow.openLatestPayment();

    await expect(glow.paymentDetails.description).toBeVisible();
    // The text is on screen three times over — the list row behind the
    // sheet, the sheet heading, and the Description value — so an unscoped
    // match is a strict-mode violation. The value beside the label is the
    // one this test is about.
    await expect(glow.paymentDetails.valueFor('Description')).toHaveText('Refund from Ana 💸✅');
    await expect(glow.paymentDetails.amount).toBeVisible();

    await view.check('payment detail, lightning received', { of: glow });
  });

  /*
   * There are two, not four. Read against `PaymentDetailsDialog`: only Amount
   * and Date & Time are rendered unconditionally. Fee is behind
   * `!dest && feeDisplay`, so a cross-chain payment has none. Network and the
   * external Transaction ID live inside the cross-chain branches, guarded by
   * the destination's chain name. The old name and its four assertions came
   * from assuming one shape fits every payment.
   */
  test('G12 every payment carries an amount and a time', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    await glow.openLatestPayment();

    await expect(glow.paymentDetails.amount).toBeVisible();
    await expect(glow.paymentDetails.dateTime).toBeVisible();

    // The header always names the payment, whatever kind it is.
    await expect(glow.paymentDetails.heading).toBeVisible();

    // Not universal, and asserted here so the boundary stays documented: a
    // plain Lightning payment is not cross-chain, so it carries no Network row.
    await expect(glow.paymentDetails.network).toHaveCount(0);
  });

  test('G13 the payment list survives a wallet with many payments', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await ensureHistory(glow, payee);
    const count = await glow.wallet.transactions.count();
    expect(count, 'many payments').toBeGreaterThanOrEqual(HISTORY_ROWS);

    // Every row has to say how much it was, or the list cannot be read.
    for (let i = 0; i < count; i++) {
      await expect(glow.wallet.transactions.nth(i).getByTestId('transaction-amount')).toBeVisible();
    }
  });
});

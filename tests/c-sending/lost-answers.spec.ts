import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { playLightningAddress, PLAYED_LIGHTNING_ADDRESS } from '../../src/utils/lnurl';
import { cutOffDuringSend } from '../../src/utils/lostAnswers';
import { LIGHTNING_SATS, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { topSheet } from '../../src/pages/sheet';

/**
 * Group C: a send Glow gets no answer to.
 *
 * Glow is cut off from Spark in the middle of a send, so it cannot know
 * whether the money went out. It has to say so rather than call it failed,
 * which is what leads to paying twice.
 */
test.describe('C. Sending bitcoin: no answer', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), () => {
  test.slow();

  /** Send on `invoice` and lose the connection as the payment is about to leave. Ends on the result screen. */
  async function sendUnanswered(glow: GlowApp, invoice: string): Promise<() => Promise<void>> {
    // Waits out the swap of coins that follows an earlier payment: cut off
    // halfway, it leaves coins counted as taken for minutes.
    await glow.reopen();
    const cutOff = await cutOffDuringSend(glow.page);
    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await glow.send.confirm({ timeout: 60_000 });
    await expect(glow.send.unconfirmed.or(glow.send.failure).or(glow.send.success)).toBeVisible({ timeout: 180_000 });
    expect(cutOff.happened(), 'the connection was lost during the send').toBe(true);
    return cutOff.undo;
  }

  const close = (glow: GlowApp) => glow.send.unconfirmed.getByRole('button', { name: 'Close', exact: true }).click();

  /** Back online, Glow learns the send never left and drops it, so the next test finds a clean list. */
  async function reconnect(glow: GlowApp, undo: () => Promise<void>): Promise<void> {
    await undo();
    await glow.reopen();
    await expect(glow.wallet.unconfirmedSends, 'a send that never left is dropped').toHaveCount(0, { timeout: 120_000 });
  }

  test('C98 a send that gets no answer says Payment Processing, not failed', async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await payee.openReceive();
    const undo = await sendUnanswered(glow, await payee.receive.createInvoice(LIGHTNING_SATS));

    await expect(glow.send.unconfirmed).toContainText(/Payment Processing.*Please don't send it again\./s);

    await reconnect(glow, undo);
  });

  test('C99 a send that gets no answer is listed under Unconfirmed', async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await payee.openReceive();
    const undo = await sendUnanswered(glow, await payee.receive.createInvoice(LIGHTNING_SATS, 'Unanswered'));
    await close(glow);

    await expect(glow.wallet.unconfirmedSends).toHaveText([new RegExp(`Unanswered.*-₿\\s*${LIGHTNING_SATS}$`, 's')]);

    await reconnect(glow, undo);
  });

  test("C100 a Lightning address's thank-you message is in the payment's details", async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const message = `Glow QA voucher ${Date.now()}`;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, payment: { invoice, successMessage: message } });
    try {
      await glow.openSend();
      await glow.send.payLightningAddress(PLAYED_LIGHTNING_ADDRESS, LIGHTNING_SATS);
      await glow.openLatestPayment();

      await expect(glow.paymentDetails.valueFor('Message')).toHaveText(message);
    } finally {
      await stop();
    }
  });

  test('C101 a send that fails with Spark out of reach leaves the balance as it was', async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const before = await glow.wallet.balanceSats();
    await payee.openReceive();
    const undo = await sendUnanswered(glow, await payee.receive.createInvoice(LIGHTNING_SATS));
    await close(glow);

    // Read while still cut off, and for a while: back online, a sync puts the
    // balance right whatever the failed send did to it.
    await expect.poll(() => glow.wallet.shownSats(), { timeout: 30_000 }).toBe(before);
    await glow.page.waitForTimeout(10_000);
    expect(await glow.wallet.shownSats(), 'the money set aside for the send is still in the balance').toBe(before);

    await reconnect(glow, undo);
  });

  test('C102 a payment that went out without an answer comes back with its thank-you message', async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const message = `Glow QA voucher ${Date.now()}`;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    await glow.reopen();
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, payment: { invoice, successMessage: message } });
    const cutOff = await cutOffDuringSend(glow.page, { delivered: true });
    try {
      await glow.openSend();
      await glow.send.enterDestination(PLAYED_LIGHTNING_ADDRESS);
      await glow.send.lnurlAmountInput.fill(String(LIGHTNING_SATS));
      await glow.send.stepContinue.click();
      await glow.send.confirm({ timeout: 60_000 });
      await expect(glow.send.unconfirmed).toBeVisible({ timeout: 180_000 });
      expect(cutOff.happened(), 'the payment went out before its answer was lost').toBe(true);

      await cutOff.undo();
      await glow.reopen();
      await expect(glow.wallet.unconfirmedSends).toHaveCount(0, { timeout: 180_000 });
      await glow.openLatestPayment();
      await expect(glow.paymentDetails.valueFor('Message')).toHaveText(message);
    } finally {
      await cutOff.undo();
      await stop();
    }
  });

  test("C103 a Lightning address's thank-you message is on the Payment Sent screen", async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const message = `Glow QA voucher ${Date.now()}`;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, payment: { invoice, successMessage: message } });
    try {
      await glow.openSend();
      await glow.send.payLightningAddress(PLAYED_LIGHTNING_ADDRESS, LIGHTNING_SATS);

      await expect(topSheet(glow.page).getByText(message, { exact: true })).toBeVisible();
    } finally {
      await stop();
    }
  });
});

import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { playLightningAddress, PLAYED_LIGHTNING_ADDRESS } from '../../src/utils/lnurl';
import { blockOperators, loseSendAnswer } from '../../src/utils/lostAnswers';
import { LIGHTNING_SATS, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group C: a send Glow gets no answer to.
 *
 * Spark's operators are cut off in the browser right before Send is tapped. The
 * send never leaves, but Glow cannot know that: it has to say so rather than
 * call it failed, which is what leads to paying twice.
 */

/** Tap Send on `invoice` with the operators cut off. Returns the undo. */
async function sendUnanswered(glow: GlowApp, invoice: string): Promise<() => Promise<void>> {
  // Waits out the swap of coins that follows a payment: cut off halfway, it
  // leaves coins counted as taken for minutes, and the send waits for them.
  await glow.reopen();
  await glow.openSend();
  await glow.send.enterDestination(invoice);
  await expect(glow.send.confirmButton).toBeEnabled();
  const unblock = await blockOperators(glow.page);
  await glow.send.confirm();
  return unblock;
}

/** Close the result screen, back to the wallet. */
const close = (glow: GlowApp) => glow.send.unconfirmed.getByRole('button', { name: 'Close', exact: true }).click();

/** Reconnect, and wait until Glow has learned the send never left, so the next test finds a clean list. */
async function reconnect(glow: GlowApp, unblock: () => Promise<void>): Promise<void> {
  await unblock();
  await glow.reopen();
  await expect(glow.wallet.unconfirmedSends, 'back online, the send that never left is dropped').toHaveCount(0, { timeout: 120_000 });
}

test.describe('C. Sending bitcoin: no answer', () => {
  test.slow();

  test('C98 a send the network never answers says Payment Processing, not failed', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await payee.openReceive();
    const unblock = await sendUnanswered(glow, await payee.receive.createInvoice(LIGHTNING_SATS));
    try {
      await expect(glow.send.unconfirmed.or(glow.send.failure).or(glow.send.success)).toBeVisible({ timeout: 180_000 });
      await expect(glow.send.unconfirmed).toContainText(/Payment Processing.*Please don't send it again\./s);
      await close(glow);
    } finally {
      await reconnect(glow, unblock);
    }
  });

  test('C99 a send the network never answers is listed under Unconfirmed', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await payee.openReceive();
    const unblock = await sendUnanswered(glow, await payee.receive.createInvoice(LIGHTNING_SATS, 'Unanswered'));
    try {
      await expect(glow.send.unconfirmed).toBeVisible({ timeout: 180_000 });
      await close(glow);
      await expect(glow.wallet.unconfirmedSends).toHaveText([new RegExp(`Unanswered.*-₿\\s*${LIGHTNING_SATS}$`, 's')]);
    } finally {
      await reconnect(glow, unblock);
    }
  });

  test('C101 a send that fails while the operators are down leaves the balance as it was', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    const before = await glow.wallet.balanceSats();
    const unblock = await sendUnanswered(glow, invoice);
    try {
      await expect(glow.send.unconfirmed).toBeVisible({ timeout: 180_000 });
      await close(glow);
      // Read while the operators are still down: back online, a sync would put
      // the balance right whatever the failed send did to it.
      await expect.poll(() => glow.wallet.shownSats(), { timeout: 30_000 }).toBe(before);
      await glow.page.waitForTimeout(10_000);
      expect(await glow.wallet.shownSats(), 'the money set aside for the send is back').toBe(before);
    } finally {
      await reconnect(glow, unblock);
    }
  });

  test('C100 paying a Lightning address, its thank-you message is in the payment details', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const message = 'Glow QA voucher 1234';
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, payment: { invoice, successMessage: message } });
    try {
      await glow.openSend();
      await glow.send.payLightningAddress(PLAYED_LIGHTNING_ADDRESS, LIGHTNING_SATS);
      await glow.openLatestPayment();
      await expect(glow.paymentDetails.valueFor('Message')).toHaveText(message);
      await glow.closeSheet();
    } finally {
      await stop();
    }
  });

  test('C102 a payment whose answer was lost comes back with its thank-you message', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
    const message = `Glow QA voucher ${Date.now()}`;
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, payment: { invoice, successMessage: message } });
    const lost = await loseSendAnswer(glow.page);
    try {
      await glow.openSend();
      await glow.send.enterDestination(PLAYED_LIGHTNING_ADDRESS);
      await glow.send.lnurlAmountInput.fill(String(LIGHTNING_SATS));
      await glow.send.stepContinue.click();
      await glow.send.confirm({ timeout: 60_000 });
      await expect(glow.send.unconfirmed).toBeVisible({ timeout: 180_000 });
      expect(lost.taken(), 'the send went out before its answer was lost').toBe(true);
      await close(glow);

      await lost.undo();
      await glow.reopen();
      await expect(glow.wallet.unconfirmedSends).toHaveCount(0, { timeout: 180_000 });
      await glow.openLatestPayment();
      await expect(glow.paymentDetails.valueFor('Message')).toHaveText(message);
      await glow.closeSheet();
    } finally {
      await lost.undo();
      await stop();
    }
  });
});

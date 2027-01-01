import { expect, test, walletB, walletsReady } from '../fixtures';
import { invoiceSats, leaveAndReturn, ownInvoice, readCopied, sleep } from '../steps';

/** Receiving and paying inside the app, between wallet A (the app) and wallet B. */

test('A20 Leaves and returns', async ({ phone, glow }) => {
  await expect(glow.wallet.balance).toBeVisible();
  glow = await leaveAndReturn(phone, 5);
  await expect(glow.wallet.balance, 'still signed in: the wallet, not the start screen').toBeVisible({ timeout: 30_000 });
  await expect(glow.landing.createWallet).toBeHidden();
});

test('H39 Presses Back on the home screen with nothing open, then reopens Glow', async ({ phone, glow }) => {
  const pid = await phone.pid();
  // A mark on the page: a page loaded again would not have it.
  await glow.page.evaluate(() => ((window as unknown as Record<string, unknown>).__qaStillHere = true));
  await phone.key('BACK');
  await sleep(2_000);
  expect(await phone.inFront(), 'Back on the home screen puts Glow in the background').toBe(false);
  expect(await phone.pid(), 'Glow is still running in the background, not closed').toBe(pid);
  await phone.launch();
  await sleep(1_500);
  glow = await phone.glow();
  await expect(glow.wallet.balance, 'it comes back on the wallet').toBeVisible({ timeout: 10_000 });
  const same = await glow.page.evaluate(() => (window as unknown as Record<string, unknown>).__qaStillHere === true);
  expect(same, 'it comes back without loading again').toBe(true);
});

test('B2 Asks for an invoice for a set amount', async ({ glow }) => {
  const invoice = await ownInvoice(glow, 1234, 'Glow QA Android B2');
  expect(invoice.slice(0, 6), 'an invoice on regtest').toBe('lnbcrt');
  expect(invoiceSats(invoice), 'an invoice for exactly 1 234 sats').toBe(1234);
});

test('B5 Asks for a Bitcoin address', async ({ glow }) => {
  await glow.openReceive();
  await glow.receive.methodSwitch.click();
  await glow.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
  await glow.receive.bitcoinAddress.getByTestId('copy-button').or(glow.receive.copyButton).first().click();
  await expect.poll(() => readCopied(glow.page), { message: 'a Bitcoin address on regtest (bcrt1…)', timeout: 10_000 }).toMatch(/^bcrt1[a-z0-9]{20,}$/);
});

test('B9 Is paid while the app is open', async ({ glow }) => {
  await walletsReady();
  const invoice = await ownInvoice(glow, 500, 'Glow QA Android B9');
  await glow.dismissAnySheet();
  const before = await glow.wallet.balanceSats();
  await walletB.pay(invoice);
  await expect
    .poll(() => glow.wallet.shownSats(), { message: 'the balance rises by 500 sats without a refresh', timeout: 120_000 })
    .toBe(before + 500);
  await expect(glow.wallet.transactions.first(), 'the payment appears in the list').toContainText(/500/);
});

test('C39 Confirms a payment to B\'s invoice', async ({ glow }) => {
  await walletsReady();
  const bBefore = await walletB.balance();
  const invoice = await walletB.invoice(1000, 'Glow QA Android C39');
  const aBefore = await glow.wallet.balanceSats();
  await glow.openSend();
  await glow.send.enterDestination(invoice);
  await expect(glow.send.confirmButton, 'the confirm step for B\'s invoice').toBeVisible({ timeout: 60_000 });
  await expect(glow.send.amountRow).toBeVisible();
  await glow.send.confirmButton.click();
  await expect(glow.send.success, 'Payment Sent').toBeVisible({ timeout: 120_000 });
  await expect.poll(() => walletB.balance(), { message: 'it lands in wallet B', timeout: 120_000 }).toBe(bBefore + 1000);
  await glow.dismissAnySheet();
  await expect.poll(() => glow.wallet.shownSats(), { message: 'it leaves wallet A', timeout: 60_000 }).toBeLessThanOrEqual(aBefore - 1000);
});

test('G3 Opens a payment', async ({ glow }) => {
  await glow.openLatestPayment();
  await expect(glow.paymentDetails.amount, 'how much').toBeVisible();
  await expect(glow.paymentDetails.dateTime, 'when').toBeVisible();
});

test('G14 Presses Back on a payment\'s details', async ({ phone, glow }) => {
  await expect(glow.wallet.transactions.first()).toBeVisible({ timeout: 60_000 });
  const where = async () => (await glow.wallet.transactions.first().boundingBox())?.y ?? -1;
  const before = await where();
  await glow.openLatestPayment();
  await phone.key('BACK');
  await expect(glow.paymentDetails.amount, 'the details close').toBeHidden({ timeout: 10_000 });
  expect(await phone.inFront(), 'Glow stays open').toBe(true);
  await expect(glow.wallet.transactions.first()).toBeVisible();
  expect(Math.abs((await where()) - before), 'the list is where it was').toBeLessThan(4);
});

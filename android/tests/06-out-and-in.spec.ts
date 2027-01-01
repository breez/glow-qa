import { env, expect, notes, restoreA, test, toRegtest, walletB } from '../fixtures';
import { closeAndReopen, sleep } from '../steps';

/**
 * Near the end, because each leaves Glow somewhere else: C81 on mainnet (a
 * closed Glow starts there), A27 logged out, A8 back in from the words.
 */

test('C81 Opens a lightning: link from another app, Glow closed', async ({ phone, glow }) => {
  let invoice: string;
  try {
    invoice = await walletB.mainnetInvoice(10);
  } catch {
    test.skip(true, 'the public Lightning address gave no mainnet invoice');
    return;
  }
  await glow.dismissAnySheet();
  await phone.forceStop();
  await sleep(1_000);
  await phone.openLink(`lightning:${invoice}`);
  glow = await phone.glow();
  // A closed Glow starts on mainnet, where this invoice belongs. Wallet A holds nothing there.
  await expect(glow.send.confirmButton.or(glow.send.insufficientFunds).first(), 'Glow opens on Send with the invoice').toBeVisible({ timeout: 120_000 });
  await expect(glow.page.getByText(/\b10\b/).first(), 'how much: 10 sats').toBeVisible();
  expect(new URL(glow.page.url()).searchParams.get('network'), 'on mainnet').toBeNull();
});

test('A27 Logs out: taps Logout and confirms', async ({ phone, glow }) => {
  notes.write('balanceBeforeLogout', await glow.wallet.balanceSats());
  await glow.logOut();
  glow = await closeAndReopen(phone);
  await expect(glow.landing.createWallet, 'reopening Glow shows the start screen').toBeVisible({ timeout: 90_000 });
  await expect(glow.wallet.balance, 'the wallet does not come back').toBeHidden();
});

test('A8 Restores with their phrase', { tag: '@words' }, async ({ phone }) => {
  test.skip(!env.wallets, 'no wallet words were handed to the run');
  let glow = await phone.glow();
  if (!(await glow.landing.createWallet.isVisible({ timeout: 30_000 }).catch(() => false))) {
    await glow.logOut();
  }
  await restoreA(phone, glow);
  glow = await toRegtest(phone);
  const expected = notes.read().balanceBeforeLogout;
  await expect.poll(() => glow.wallet.balanceSats(), { message: 'the same wallet comes back, with its balance', timeout: 90_000 }).toBe(
    typeof expected === 'number' ? expected : await glow.wallet.balanceSats()
  );
  expect(await glow.wallet.balanceSats(), 'not a new empty one').toBeGreaterThan(0);
});

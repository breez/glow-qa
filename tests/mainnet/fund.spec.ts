import { test, expect } from '../../src/fixtures/glow';
import { syncedBalance } from '../../src/utils/mainnet';

/**
 * Not a check on Glow: how the tester puts money into wallet A before a run that
 * spends (`npm run mainnet:fund`). They pay from their phone (2026-10-19),
 * and this waits until the money has arrived. With an amount
 * (`npm run mainnet:fund -- 15000`) A's Receive screen shows an invoice for
 * exactly that, QR and all (2026-10-27); without, A's Lightning address,
 * and any amount will do.
 */
test('wallet A is funded', async ({ fundedWallet: a }) => {
  const asked = Number(process.env.GLOW_FUND_SATS) || 0;
  test.setTimeout(20 * 60_000);

  const before = await syncedBalance(a, 20_000);

  await a.openReceive();
  let shown: string;
  if (asked) {
    const invoice = await a.receive.createInvoice(asked, 'Glow QA: funding wallet A');
    shown = `Pay the invoice on wallet A's Receive screen, ${asked} sats:\n\n    ${invoice}`;
  } else {
    await expect(a.receive.lightningAddress).toBeVisible({ timeout: 60_000 });
    shown = `Send the sats to wallet A's Lightning address:\n\n    ${await a.receive.copyLightningAddress()}`;
  }

  // A picture of the Receive screen, so the QR can be shown to the tester in chat too.
  if (process.env.GLOW_FUND_SHOT) await a.page.screenshot({ path: process.env.GLOW_FUND_SHOT });
  console.log(`\nWallet A holds ${before} sats.\n${shown}\n\nWaiting up to 15 minutes for it to arrive...\n`);

  await expect
    .poll(() => a.wallet.balanceSats(), { timeout: 15 * 60_000, intervals: [5_000] })
    .toBeGreaterThanOrEqual(before + Math.max(asked, 1));
  console.log(`Wallet A now holds ${await a.wallet.balanceSats()} sats.`);
});

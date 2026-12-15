import { expect } from '@playwright/test';
import type { GlowApp } from '../pages/GlowApp';
import { LIGHTNING_SATS } from './places';

/** Enough rows to scroll on a phone, well under the 100 Glow lists. */
export const HISTORY_ROWS = 15;

/**
 * Pays the peer 5 sats at a time until the payer's list holds `rows` payments.
 * The pair is new each CI run, so group G run on its own finds almost no
 * history. Regtest only: on mainnet the pair already has a long one, and the
 * budget counts no setup payments.
 */
export async function ensureHistory(glow: GlowApp, payee: GlowApp, rows = HISTORY_ROWS): Promise<void> {
  await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
  if (glow.network !== 'regtest') return;
  let count = await glow.wallet.transactions.count();
  for (let paid = 0; count < rows; paid++) {
    if (paid >= rows) throw new Error(`The list still shows ${count} payments after ${paid} setup payments`);
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(LIGHTNING_SATS, 'History');
    await payee.closeSheet();
    await glow.openSend();
    await glow.send.enterDestination(invoice);
    await glow.send.confirm();
    await expect.poll(() => glow.wallet.transactions.count(), { timeout: 180_000 }).toBeGreaterThan(count);
    count = await glow.wallet.transactions.count();
  }
}

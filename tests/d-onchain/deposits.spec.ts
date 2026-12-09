import { test, expect } from '../../src/fixtures/glow';

/**
 * Group D: the one deposit flow outside the on-chain run
 * (onchain-run.spec.ts), because it needs no deposit at all.
 */

test.describe('D. On-chain deposits and refunds: nothing to refund', () => {
  test('D21 no Get Refund in a wallet that never rejected a deposit', async ({ emptyWallet: glow }) => {
    // A wallet with nothing rejected must not be offered a refund it cannot
    // make: the entry is expected to be absent, not empty. The shared empty
    // wallet has never received anything, on either network.
    await expect(glow.wallet.balance).toBeVisible();
    await expect(glow.deposits.getRefundEntry).toHaveCount(0);
  });
});

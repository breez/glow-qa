import { test } from '../../src/fixtures/glow';
import { ensureWorkingBalance } from '../../src/utils/funding';

/**
 * Not a check on Glow: the end of a run. Either wallet of the pair that has run
 * low gets 100 000 sats from the faucet, so the next run starts with both
 * ready. The two are never evened out by paying each other. The runner runs
 * this last.
 */
test('the funded pair is topped up for the next run', { tag: '@pair' }, async ({
  fundedWallet,
  fundedPeer,
}) => {
  await ensureWorkingBalance(fundedWallet);
  await ensureWorkingBalance(fundedPeer);
});

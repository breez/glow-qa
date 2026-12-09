import { test } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, ONCHAIN_SATS, regtestOnly } from '../../src/utils/places';
import { fundAddress } from '../../src/utils/faucet';

/**
 * Does the regtest operator offer an instant route at all? @dev
 *
 * Every attempt to catch the speed choice on screen has landed in a different
 * state — auto-claimed, or matured and blocked. An absent element cannot tell
 * a declined route from a window that closed too fast, so this reads the SDK's
 * own account instead: it logs `Instant quote: …` when a route is offered and
 * `Instant claim declined for utxo …` when the operator refuses.
 */
test.describe('A. Getting in and staying signed in: a new wallet asking about early delivery @dev', regtestOnly(NOT_ON_MAINNET.faucet), () => {
  test('what the operator says about fronting a deposit @dev', async ({ glow }) => {
    test.setTimeout(8 * 60_000);

    const log: string[] = [];
    glow.page.on('console', m => log.push(`${m.type()}: ${m.text()}`));
    glow.page.on('pageerror', e => log.push(`pageerror: ${e.message}`));

    await glow.open();
    await glow.createWallet();
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await glow.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
    const address = await glow.receive.copyValue();
    await glow.closeSheet();

    const txid = await fundAddress(address, ONCHAIN_SATS);
    console.log(`\n[probe] funded, txid ${txid}. Watching the SDK for 3 minutes.\n`);

    // Sample the deposit state as it goes, so the timeline is visible too.
    for (let i = 0; i < 18; i++) {
      await glow.page.waitForTimeout(10_000);
      const rows = await glow.page.getByTestId('transaction-item').count().catch(() => -1);
      const prompt = await glow.deposits.pending.count().catch(() => -1);
      const speed = await glow.deposits.speed.count().catch(() => -1);
      const balance = await glow.wallet.balanceSats().catch(() => -1);
      console.log(`[probe] +${(i + 1) * 10}s  rows=${rows} tapToClaim=${prompt} speedChoice=${speed} balance=${balance}`);
      if (speed > 0) console.log('[probe] *** the delivery choice is on screen ***');
    }

    const interesting = log.filter(l => /instant|quote|claim|deposit|confirm|utxo/i.test(l));
    console.log(`\n[probe] ${interesting.length} relevant console lines of ${log.length}:`);
    for (const l of interesting.slice(0, 60)) console.log(`[probe]   ${l.slice(0, 220)}`);
    console.log('');
  });
});

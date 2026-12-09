import { mkdir, writeFile } from 'node:fs/promises';
import { test } from '../../src/fixtures/glow';
import { syncedBalance } from '../../src/utils/mainnet';

/**
 * Not a check on Glow: the start of a mainnet run that may spend, and
 * `npm run mainnet:wallets`. Opens the three mainnet wallets, making any that
 * do not exist yet, and records what A and B hold so the plan can tell what
 * can run on mainnet. Nothing is paid.
 */
test('the mainnet wallets are open and read', async ({ fundedWallet: a, fundedPeer: b, emptyWallet }) => {
  await emptyWallet.wallet.balance.waitFor();
  const held = {
    a: await syncedBalance(a, 30_000),
    b: await syncedBalance(b, 15_000),
    // Deposits not yet in a balance: an earlier run's refund or Send All on
    // its way to A, or a deposit left on B. B must have none before the
    // on-chain flows send it new ones, or the two could be confused.
    aPending: await a.deposits.unsettled.count(),
    bPending: await b.deposits.unsettled.count(),
    // Left in dollars by a run that stopped in E (src/utils/stop.ts).
    aUnit: await a.stable.currentUnit(),
    at: new Date().toISOString(),
  };
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/mainnet-start.json', JSON.stringify(held, null, 2));
  const pending = (n: number) => (n ? `, plus ${n} deposit${n === 1 ? '' : 's'} not yet claimed` : '');
  console.log(
    `Mainnet: wallet A holds ${held.a} sats${pending(held.aPending)}; wallet B holds ${held.b}${pending(held.bPending)}.`
  );
});

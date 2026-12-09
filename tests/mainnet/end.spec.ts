import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from '../../src/fixtures/glow';
import { syncedBalance } from '../../src/utils/mainnet';
import { fundedWalletIfAny, noteFunded } from '../../src/utils/lnbits';

/**
 * Not a check on Glow: the end of a mainnet run. Both wallets are read so the
 * report can say what the run cost. Nothing is moved: what B received stays in
 * B until the tester says where it goes (2026-10-15), since after a run they may
 * want to recheck things in either wallet.
 */
test('what the run cost', async ({ fundedWallet: a, fundedPeer: b }) => {
  const start = JSON.parse(await readFile('artifacts/mainnet-start.json', 'utf8').catch(() => 'null'));
  const end = { a: await syncedBalance(a, 30_000), b: await syncedBalance(b, 20_000), at: new Date().toISOString() };
  await mkdir('artifacts', { recursive: true });

  // Money sent on-chain back to A (a refund, B's Send All) is not in A's
  // balance until its deposit is claimed, which can outlast the run.
  const confirming = await a.deposits.unsettled.count();
  await writeFile('artifacts/mainnet-end.json', JSON.stringify({ ...end, aPending: confirming }, null, 2));

  // What B27 left in its LNbits wallet, for the report. Only read.
  const lnbits = await fundedWalletIfAny();
  if (lnbits) await noteFunded(lnbits);

  const spent = start ? start.a + start.b - end.a - end.b : null;
  console.log(
    `Mainnet: wallet A holds ${end.a} sats, wallet B ${end.b}.` +
      (spent === null ? '' : ` This run spent ${spent} sats`) +
      (confirming
        ? `, counting ${confirming} deposit${confirming === 1 ? '' : 's'} on their way back to A as spent: ` +
          'they are claimed in a later run.'
        : '.')
  );
});

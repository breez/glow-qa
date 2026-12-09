import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { ownLightningAddress, OWN_LN_MISSING, syncedBalance } from '../../src/utils/mainnet';

/**
 * Not a check on Glow: after a full mainnet run, what is left in A and B goes
 * where the tester says (2026-10-19). They are asked at the end of the run:
 *
 *   npm run mainnet:sweep -- home   A and B both pay everything to their own
 *                                   Lightning address (GLOW_OWN_LN_ADDRESS)
 *   npm run mainnet:sweep -- keep   B pays everything to A, so A holds it all,
 *                                   ready for the next run
 *   npm run mainnet:sweep -- home 1000
 *                                   B pays everything to A, then A pays their
 *                                   address all but 1 000 sats (2026-11-18)
 *   npm run mainnet:sweep -- b 100  A pays B 100 sats, for when B is low
 *                                   before a run
 *
 * B is never emptied: in every way above it keeps about 100 sats, give or
 * take a few, so the next run can start with B paying A (2026-11-30).
 *
 * Over Lightning, each payment's fee read off the confirm screen first. A fee
 * over 1% of what it would send stops the sweep and leaves the money where it
 * is: ask the tester. A few sats can stay behind, the fee's own rounding.
 */
/** What B keeps after every sweep (2026-11-30). */
const B_KEEPS = 100;

test('the mainnet wallets are emptied where the tester says', async ({ fundedWallet: a, fundedPeer: b }) => {
  test.setTimeout(15 * 60_000);
  const where = process.env.GLOW_SWEEP;
  test.skip(where !== 'home' && where !== 'keep' && where !== 'b', 'Say where: npm run mainnet:sweep -- home, -- keep, or -- b 100');

  const leave = Number(process.env.GLOW_SWEEP_LEAVE) || 0;
  if (where === 'b') {
    await b.openReceive();
    const bAddress = await b.receive.copyLightningAddress();
    await b.closeSheet();
    console.log(`  A paid ${await payExactly(a, bAddress, leave)} sats to wallet B`);
  } else if (where === 'home' && leave) {
    const home = ownLightningAddress();
    test.skip(!home, OWN_LN_MISSING);
    await a.openReceive();
    const aAddress = await a.receive.copyLightningAddress();
    await a.closeSheet();
    console.log(`  B paid ${await payAll(b, aAddress, B_KEEPS)} sats to wallet A, keeping about ${B_KEEPS}`);
    await a.reopen();
    console.log(`  A paid ${await payAll(a, home!, leave)} sats to ${home}, keeping about ${leave}`);
  } else if (where === 'home') {
    const home = ownLightningAddress();
    test.skip(!home, OWN_LN_MISSING);
    console.log(`  B paid ${await payAll(b, home!, B_KEEPS)} sats to ${home}, keeping about ${B_KEEPS}`);
    console.log(`  A paid ${await payAll(a, home!)} sats to ${home}`);
  } else {
    await a.openReceive();
    const aAddress = await a.receive.copyLightningAddress();
    await a.closeSheet();
    console.log(`  B paid ${await payAll(b, aAddress, B_KEEPS)} sats to wallet A, keeping about ${B_KEEPS}`);
  }

  await a.reopen();
  await b.reopen();
  console.log(`Mainnet: wallet A now holds ${await syncedBalance(a, 20_000)} sats, wallet B ${await syncedBalance(b, 10_000)}.`);
});

/** Pay exactly `sats` to a Lightning address, the fee on top, read off the confirm screen first. Returns what was sent. */
async function payExactly(from: GlowApp, to: string, sats: number): Promise<number> {
  if (!(sats > 0)) throw new Error('Say how many sats: npm run mainnet:sweep -- b 100');
  await from.openSend();
  await from.send.enterDestination(to);
  await from.send.lnurlAmountInput.fill(String(sats));
  await from.send.stepContinue.click();
  await expect(from.send.confirmButton).toBeEnabled({ timeout: 60_000 });
  const fee = (await from.send.feeSats()) ?? 0;
  if (fee > Math.max(5, sats / 100)) {
    throw new Error(`Sending ${sats} sats to ${to} would cost ${fee} sats in fees, over 1%. Nothing was sent: ask the tester.`);
  }
  await from.send.confirm({ timeout: 60_000 });
  await from.send.success.or(from.send.failure).first().waitFor({ timeout: 180_000 });
  if (await from.send.failure.isVisible()) {
    throw new Error(`Paying ${to} failed: ${(await from.send.failure.innerText()).trim()}`);
  }
  await from.closeSheet();
  return sats;
}

/** Pay everything the wallet holds but `keep` sats to a Lightning address, less the fee. Returns what was sent. */
async function payAll(from: GlowApp, to: string, keep = 0): Promise<number> {
  const balance = (await syncedBalance(from, 20_000)) - keep;
  // A first guess at the fee; the confirm screen gives the real one.
  let amount = balance - Math.max(10, Math.ceil(balance / 200));
  if (amount < 10) return 0;
  for (let attempt = 0; attempt < 3 && amount > 0; attempt++) {
    await from.openSend();
    await from.send.enterDestination(to);
    await from.send.lnurlAmountInput.fill(String(amount));
    await from.send.stepContinue.click();
    await expect(from.send.confirmButton).toBeEnabled({ timeout: 60_000 });

    const fee = (await from.send.feeSats()) ?? 0;
    if (fee > Math.max(5, amount / 100)) {
      throw new Error(`Sending ${amount} sats to ${to} would cost ${fee} sats in fees, over 1%. Nothing was sent: ask the tester.`);
    }
    const most = balance - fee;
    // Close enough, or the most this fee allows: pay it.
    if (amount === most || (amount < most && attempt === 2)) {
      await from.send.confirm({ timeout: 60_000 });
      await from.send.success.or(from.send.failure).first().waitFor({ timeout: 180_000 });
      if (await from.send.failure.isVisible()) {
        throw new Error(`Paying ${to} failed: ${(await from.send.failure.innerText()).trim()}`);
      }
      await from.closeSheet();
      return amount;
    }
    await from.closeSheet();
    amount = most;
  }
  return 0;
}

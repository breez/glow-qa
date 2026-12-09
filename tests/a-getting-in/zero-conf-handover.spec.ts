import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, ONCHAIN_SATS, regtestOnly } from '../../src/utils/places';
import { fundAddress } from '../../src/utils/faucet';

/**
 * A wallet set up to the moment a deposit lands, then handed to a person.
 *
 * Tagged @dev so it never runs in a normal sweep: it stops and waits for a
 * human, which would hang an unattended run.
 *
 * It does everything up to the deposit arriving and then calls `page.pause()`.
 * The browser stays live and interactive — the SDK keeps syncing, the deposit
 * keeps confirming — so the claim can be made by hand at whatever depth it is
 * at. The Playwright Inspector opens alongside it, and its record button
 * writes out every click and locator, which is the point: what a person
 * actually touches on that screen is the part this suite has been guessing at.
 *
 * The automatic-claim limit is set above the standard fee and below the
 * instant one. Without that the SDK claims the deposit itself within seconds
 * and there is nothing left to press.
 */

const DEPOSIT_SATS = ONCHAIN_SATS;
/*
 * Zero, so the SDK can never take the deposit out from under the person.
 *
 * 200 was wrong: it sits above the standard fee (99 sats measured), so the
 * moment the deposit matured the SDK claimed it and the row vanished mid-look.
 * At zero it claims nothing. Before maturity the speed choice is on offer;
 * after it, the deposit falls into the Approve/Reject branch rather than
 * disappearing, so a slow hand loses the instant route but not the deposit.
 */
const FEE_LIMIT_SATS = '0';

test.describe('A. Getting in and staying signed in: a new wallet with a deposit in the mempool, claimed by hand @dev', regtestOnly(NOT_ON_MAINNET.faucet), () => {
  test('hands over a wallet with a deposit in the mempool @dev', async ({ glow }) => {
    test.setTimeout(30 * 60_000);

    await glow.open();
    await glow.createWallet();

    await test.step('leave the claim decision to the person', async () => {
      await glow.openSettings();
      await glow.settings.maxFeeValue.fill(FEE_LIMIT_SATS);
      await glow.settings.saveChanges.click();
      await glow.settings.close();
    });

    const address = await test.step('take the deposit address', async () => {
      await glow.openReceive();
      await glow.receive.bitcoinTab.click();
      await glow.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
      const value = await glow.receive.copyValue();
      await glow.closeSheet();
      return value;
    });

    console.log(`\n[handover] deposit address: ${address}`);
    const txid = await fundAddress(address, DEPOSIT_SATS);
    console.log(`[handover] broadcast ${DEPOSIT_SATS} sats, txid ${txid}`);
    console.log('[handover] in the mempool now, zero confirmations.');

    /*
     * Wait for the row, not for "Tap to claim". That prompt is
     * `isMature && claimError` — the opposite of what is wanted here. A
     * confirming deposit is a plain row carrying no subtitle at all.
     */
    await glow.deposits.unclaimedRow.waitFor({ timeout: 240_000 });
    console.log('[handover] the deposit is on screen. Click the row: the speed choice is inside it.');
    console.log('[handover] the window is yours. Press Resume in the Inspector when done.\n');

    await glow.page.pause();

    // Whatever was done by hand, say where it ended up.
    const balance = await glow.wallet.balanceSats().catch(() => -1);
    console.log(`\n[handover] balance afterwards: ${balance} sats (deposit was ${DEPOSIT_SATS})\n`);
    expect(balance).toBeGreaterThanOrEqual(0);
  });
});

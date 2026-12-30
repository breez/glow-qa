import type { Page } from '@playwright/test';
import { test, expect, check, newTab, phoneTab, APP } from './phone';
import { indexerOff, indexerOn } from './indexer';
import { TIMEOUTS } from '../constants/timeouts';
import {
  addressBalanceSats,
  holdTransaction,
  mempoolTxids,
  mineBlocks,
  newAddress,
  releaseTransaction,
  sendSats,
  tipHeight,
} from '../utils/bitcoind';
import { txConfirmed, waitFor } from '../utils/esplora';
import { blocksToNextStep, nodesConfirmed, openUnilateralExit, openWallet, storedPlan } from '../utils/exitWizard';
import { freshMnemonic, fundTestWallet } from '../utils/fund';
import {
  amountUnder,
  closeSheet,
  exitLeaf,
  expectAfterSync,
  fakeFeeRates,
  giveRecoverableFunds,
  keptRecoveryTxid,
  quoteAtSlowRate,
  quoteRecovery,
  renewedLeaf as clusterRenewedLeaf,
  sat,
  setOperators,
  storedPending,
} from '../utils/recoverable';

/**
 * The cases docs/recoverable-funds-testing.md leaves to a person, on the
 * laptop at phone size (on the phone with LOCAL_PHONE=1). The checks that need
 * a service proven off run as probes (probe-*.spec.ts).
 * Each scenario sets up once and runs its checks in the guide's order; a
 * failed check is recorded and the scenario goes on.
 */


/**
 * The cluster's renewed leaf, asked once more when its scratch wallet saw no
 * leaf: right after a deposit, one operator can lag a few milliseconds behind
 * the others, and the wallet ignores the leaf until all three hold it
 * ("Ignoring leaf due to missing from operator 2", 2026-12-17). Nothing in the
 * app has run by then.
 */
async function renewedLeaf(mnemonic: string, sats: number, renewals: number): Promise<string> {
  try {
    return await clusterRenewedLeaf(mnemonic, sats, renewals);
  } catch (e) {
    if (!/expected one leaf, the wallet holds 0/.test(String(e))) throw e;
    await new Promise(resolve => setTimeout(resolve, 5_000));
    return clusterRenewedLeaf(mnemonic, sats, renewals);
  }
}

const row = (page: Page) => page.getByTestId('recoverable-funds-entry');
const pendingRow = (page: Page) => page.getByTestId('unilateral-exit-entry');
const sentRow = (page: Page) => page.getByTestId('recovery-entry');
const tracker = (page: Page) => page.getByTestId('unilateral-exit-tracker');
const quoteContinue = (page: Page) => page.getByTestId('unilateral-exit-quote-continue');
const startButton = (page: Page) => page.getByTestId('unilateral-exit-start-exit');
const advanced = (page: Page) => page.getByRole('button', { name: 'Advanced' });
const rebuildAtHigherFee = (page: Page) => page.getByText('Rebuild at a higher fee', { exact: true });
const updateButton = (page: Page) => page.getByRole('button', { name: /^Update & Continue/ });
const UPDATE_CARD = 'Some of your funds were moved on-chain to keep them safe.';

/** The exit wizard to its tracker, its fee paid from the node. */
async function startUnilateralExit(page: Page, destination: string): Promise<void> {
  await openUnilateralExit(page);
  await page.getByTestId('unilateral-exit-start').click();
  await page.getByPlaceholder('bc1q...').fill(destination);
  await page.getByTestId('unilateral-exit-destination-continue').click();
  await quoteAtSlowRate(page);
  await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  const fee = await amountUnder(page, 'Send from another wallet');
  await sendSats((await storedPending(page))!.fundingAddress, fee);
  await mineBlocks(1);
  await startButton(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  await expect(tracker(page)).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
}

/** Quote a recovery, continue to its pending screen, and return what it asks for and where. */
async function toPendingRecovery(page: Page, destination: string): Promise<{ fee: number; address: string }> {
  await quoteRecovery(page, destination);
  await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  const fee = await amountUnder(page, 'Send from another wallet');
  return { fee, address: (await storedPending(page))!.fundingAddress };
}

async function openRow(page: Page, locator = pendingRow(page)): Promise<void> {
  await locator.first().click();
}

test('I27 Case 2a: the row beside a running unilateral exit', async ({ page }) => {
  const S = 'Case 2a';
  const mnemonic = freshMnemonic();
  await fundTestWallet(mnemonic, 200_000, 2);
  await openWallet(page, mnemonic);
  await expectAfterSync(page, page.getByTestId('wallet-balance'), '400 000');
  await startUnilateralExit(page, await newAddress('manual-2a'));
  await closeSheet(page);
  const leaf = await renewedLeaf(mnemonic, 200_000, 2);
  await exitLeaf('watchtower-exit', leaf);
  await expectAfterSync(page, row(page), sat(200_000));

  await check(page, S, 'the group heading reads "Unilateral Exit"', async () => {
    await expect(page.getByRole('heading', { name: /^unilateral exit$/i })).toBeVisible();
  });
  await check(page, S, 'the row shows only the new funds, without "Tap to recover"', async () => {
    await expect(row(page)).toContainText(sat(200_000));
    await expect(row(page)).not.toContainText('Tap to recover');
  });
});

test('I28 Case 2b: co-signed funds when things go wrong', async ({ page }) => {
  const S = 'Case 2b';
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned']);
  const destination = await newAddress('manual-2b');

  await check(page, S, 'sheet closed during the build: the recovery is kept', async () => {
    await quoteRecovery(page, destination);
    await expect(quoteContinue(page)).toHaveText('Recover Funds', { timeout: TIMEOUTS.BALANCE_SYNC });
    // Closed straight after the tap: a co-signed build takes about a second.
    await quoteContinue(page).click();
    await page.getByRole('button', { name: 'Close', exact: true }).click({ timeout: 2_000 });
    await expect(page.getByRole('heading', { name: 'Funds sent' }), 'the sheet stayed open to the end').toHaveCount(0);
    await expect(sentRow(page)).toContainText('BTC Transfer', { timeout: 2 * 60_000 });
  });
});

test('I29 Case 2c: funds that need an exit fee, when things go wrong', async ({ page }) => {
  const S = 'Case 2c';
  await giveRecoverableFunds(page, freshMnemonic(), ['exit-fee']);
  const destination = await newAddress('manual-2c');
  const { fee, address } = await toPendingRecovery(page, destination);
  const part = Math.floor(fee / 2);

  await check(page, S, 'reloaded while pending: still there, with its amounts', async () => {
    await page.reload();
    await expect(pendingRow(page)).toContainText('Waiting for exit fee', { timeout: 60_000 });
    await expect(pendingRow(page)).toContainText(`Send ${sat(fee)} to start`);
  });

  await check(page, S, 'half the fee paid: "₿Y received" and "Send ₿Z more"', async () => {
    await sendSats(address, part);
    await mineBlocks(1);
    await expect(pendingRow(page)).toContainText(/Send ₿[\d\s ]+ more/, { timeout: 2 * 60_000 });
    const more = Number((await pendingRow(page).innerText()).match(/Send ₿([\d\s ]+) more/)![1].replace(/\D/g, ''));
    expect(more).toBeGreaterThanOrEqual(fee - part);
    await openRow(page);
    const status = page.getByTestId('unilateral-exit-pending-status');
    await expect(status).toContainText('received', { timeout: 30_000 });
    // Amounts count up from 0 when they appear.
    await expect.poll(async () => Number((await status.innerText()).replace(/\D/g, '')), { timeout: 15_000 }).toBe(part);
  });

  await check(page, S, 'recovery cancelled: the sheet closes, the coins stay at the fee address', async () => {
    await advanced(page).click();
    await page.getByText('Cancel recovery', { exact: true }).click();
    await expect(page.getByTestId('unilateral-exit-pending-status')).toHaveCount(0, { timeout: 30_000 });
    await expect(row(page)).toContainText('Tap to recover', { timeout: 30_000 });
    expect(await addressBalanceSats(address)).toBe(part);
  });

});

test('I29 Case 2c: the watchtower wins while the recovery runs', async ({ page }) => {
  const S = 'Case 2c watchtower';
  const mnemonic = freshMnemonic();
  const first = await renewedLeaf(mnemonic, 200_000, 2);
  const second = await renewedLeaf(mnemonic, 200_000, 2);
  await openWallet(page, mnemonic, { devMode: false });
  await expectAfterSync(page, page.getByTestId('wallet-balance'), '400 000');
  await exitLeaf('parent-exit', first);
  await exitLeaf('parent-exit', second);
  await expectAfterSync(page, row(page), sat(400_000));
  const { fee, address } = await toPendingRecovery(page, await newAddress('manual-2c-wt'));
  await sendSats(address, fee);
  await mineBlocks(1);
  await startButton(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  await expect(tracker(page)).toBeVisible({ timeout: TIMEOUTS.PAYMENT });

  await check(page, S, 'Glow rebuilds on its own: no card, the recovery carries on', async () => {
    await page.waitForTimeout(5_000);
    const context = page.context();
    await page.close();
    await exitLeaf('watchtower-exit', first);
    page = phoneTab(await context.newPage());
    await openWallet(page, mnemonic, { devMode: false });
    await waitFor(
      () => storedPlan(page),
      plan => !!plan?.exit.transactions.some(t => t.kind === 'cooperative'),
      { timeoutMs: 3 * 60_000, everyMs: 3_000, what: 'the rebuild to take the leaf in as co-signed' },
    );
    await expect(page.getByText(UPDATE_CARD)).toHaveCount(0);
    await expect(pendingRow(page)).toContainText('Transactions in progress');
  });

  // The rest lands first: its leaf transactions, then the refunds' timelock.
  // Only then does Glow ask for a leaf left out that needs its own exit fee.
  await waitFor(
    async () => {
      await mineBlocks(1);
      return nodesConfirmed(page);
    },
    done => done,
    { timeoutMs: 180_000, everyMs: 4_000, what: 'the leaf transactions to confirm' },
  );
  await mineBlocks(await blocksToNextStep(page, await tipHeight()));
  const finished = page.getByTestId('unilateral-exit-complete');
  const asking = pendingRow(page).filter({ hasText: 'Waiting for exit fee' });
  await waitFor(
    async () => {
      if ((await asking.isVisible()) || (await finished.isVisible())) return true;
      await mineBlocks(1);
      return false;
    },
    done => done,
    { timeoutMs: 300_000, everyMs: 6_000, what: 'the rest of the recovery to land' },
  );
  // Not a pass: a recovery that finished whole never showed the case.
  if (!(await asking.isVisible())) {
    console.log(`  NOT REACHED  ${S} · a leaf left out that needs its own exit fee: the recovery finished whole`);
    test.info().annotations.push({ type: 'not reached', description: `${S}: no leaf was left out this time` });
    return;
  }

  await check(page, S, 'a leaf left out that needs its own exit fee: asked for once the rest has landed, then it joins the recovery', async () => {
    // Kept inside the recovery, never dropped to Recoverable Funds meanwhile.
    await expect(row(page)).toHaveCount(0);
    await expect(asking).toContainText(/Send ₿[\d\s ]+ more/);
    const more = Number((await asking.innerText()).match(/Send ₿([\d\s ]+) more/)![1].replace(/\D/g, ''));
    await openRow(page);
    await expect(page.getByText('The recovery needs more').first()).toBeVisible({ timeout: 60_000 });
    // The recovery's own fee address, the one its first exit fee went to.
    await sendSats(address, more);
    await mineBlocks(1);
    await waitFor(
      () => storedPlan(page),
      plan => !!plan && plan.status.type !== 'needsExitFee',
      { timeoutMs: 3 * 60_000, everyMs: 3_000, what: 'the leaf to join the recovery' },
    );
    await expect(row(page)).toHaveCount(0);
  });
});

test('I30 Case 2d: the exit fee is already at the address', async ({ page }) => {
  const S = 'Case 2d';
  await giveRecoverableFunds(page, freshMnemonic(), ['exit-fee']);
  const destination = await newAddress('manual-2d');
  const { fee, address } = await toPendingRecovery(page, destination);
  await sendSats(address, fee);
  await mineBlocks(1);
  await expect(startButton(page)).toBeVisible({ timeout: TIMEOUTS.BALANCE_SYNC });
  await advanced(page).click();
  await page.getByText('Cancel recovery', { exact: true }).click();
  await expect(row(page)).toContainText('Tap to recover', { timeout: 30_000 });

  await check(page, S, 'the same rate again opens on "Exit fee received", nothing to send', async () => {
    await quoteRecovery(page, destination);
    await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
    await expect(page.getByRole('heading', { name: 'Exit fee received' })).toBeVisible({ timeout: 60_000 });
    await expect(startButton(page)).toHaveText('Recover Funds');
    await expect(page.getByText('Send from another wallet')).toHaveCount(0);
    await closeSheet(page);
    await expect(pendingRow(page)).toContainText('Exit fee received');
    await expect(pendingRow(page)).toContainText('Tap to start');
  });

  await check(page, S, 'Recover Funds starts it', async () => {
    await openRow(page);
    await startButton(page).click();
    await expect(tracker(page)).toBeVisible({ timeout: 2 * 60_000 });
  });
});

test('I31 Case 2e: both kinds, when things go wrong', async ({ page }) => {
  const S = 'Case 2e';
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned', 'exit-fee']);
  const destination = await newAddress('manual-2e');

  await check(page, S, 'operators refuse to co-sign: Glow goes on with the exit-fee part only', async () => {
    await quoteRecovery(page, destination);
    await expect(quoteContinue(page)).toHaveText('Recover Funds', { timeout: TIMEOUTS.BALANCE_SYNC });
    await setOperators('down');
    try {
      await quoteContinue(page).click();
      await expect(page.getByText('Send from another wallet')).toBeVisible({ timeout: 2 * 60_000 });
    } finally {
      await setOperators('up');
    }
    await closeSheet(page);
    await expect(pendingRow(page)).toContainText(sat(150_000));
    await expect(sentRow(page), 'nothing co-signed went out').toHaveCount(0);
  });

  await check(page, S, 'sheet closed after the co-signed part: both rows listed', async () => {
    await openRow(page);
    await advanced(page).click();
    await page.getByText('Cancel recovery', { exact: true }).click();
    await expect(row(page)).toContainText('Tap to recover', { timeout: 30_000 });
    await quoteRecovery(page, destination);
    await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
    await expect(sentRow(page)).toContainText('BTC Transfer', { timeout: 2 * 60_000 });
    await closeSheet(page);
    await expect(sentRow(page)).toContainText('BTC Transfer');
    await expect(pendingRow(page)).toContainText(sat(150_000), { timeout: 60_000 });
  });
});

test('I32 Case 2f: already recovered elsewhere', async ({ page }) => {
  const S = 'Case 2f';
  const mnemonic = freshMnemonic();
  await giveRecoverableFunds(page, mnemonic, ['cosigned']);
  const destination = await newAddress('manual-2f');

  await check(page, S, 'already recovered in another tab: "Nothing left to recover"', async () => {
    const other = await newTab(page, APP.replace('localhost', '127.0.0.1'));
    await openWallet(other, mnemonic, { devMode: false });
    await expect(row(other)).toContainText('Tap to recover', { timeout: TIMEOUTS.BALANCE_SYNC });
    await page.bringToFront();
    await quoteRecovery(page, destination);
    await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
    await expect(page.getByRole('heading', { name: 'Funds sent' })).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
    // The other tab can only tell once the indexer has the recovery confirmed:
    // waited for, not assumed after a fixed pause.
    const recovery = await keptRecoveryTxid(page);
    await waitFor(mempoolTxids, txids => txids.includes(recovery), { what: 'the recovery to reach the mempool' });
    await mineBlocks(1);
    await waitFor(() => txConfirmed(recovery), confirmed => confirmed, { timeoutMs: 60_000, what: 'the indexer to see the recovery confirmed' });
    await page.waitForTimeout(10_000);
    await other.bringToFront();
    await quoteRecovery(other, destination);
    await expect(other.getByText('Nothing left to recover')).toBeVisible({ timeout: 2 * 60_000 });
    await expect(other.getByText('These funds were already recovered.')).toBeVisible();
    await other.close();
  });
});

test('I32 Case 2f: some funds left out at a high rate', async ({ page }) => {
  const S = 'Case 2f left out';
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned', 'exit-fee']);
  await check(page, S, 'about 1 000 sat/vB: "Some funds stay behind"', async () => {
    await fakeFeeRates(page, 1_000);
    await quoteRecovery(page, await newAddress('manual-2f-left'));
    await expect(page.getByText('Some funds stay behind')).toBeVisible({ timeout: 2 * 60_000 });
    await expect(page.getByText(/is left out of this recovery/)).toBeVisible();
  });
});

test('I33 Case 2g: speeding up a co-signed recovery, when things go wrong', async ({ page }) => {
  const S = 'Case 2g co-signed';
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned']);
  await quoteRecovery(page, await newAddress('manual-2g'));
  await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  await expect(page.getByRole('heading', { name: 'Funds sent' })).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
  await page.getByTestId('unilateral-exit-sent-done').click();
  const held = await keptRecoveryTxid(page);
  await waitFor(mempoolTxids, txids => txids.includes(held), { what: 'the recovery to reach the mempool' });
  await holdTransaction(held);

  const toRebuildQuote = async () => {
    await sentRow(page).click();
    await advanced(page).click();
    await rebuildAtHigherFee(page).click();
    await quoteAtSlowRate(page);
  };

  try {
    await check(page, S, 'operators refuse: "Could not continue the recovery"', async () => {
      await toRebuildQuote();
      await expect(quoteContinue(page)).toHaveText('Continue Recovery', { timeout: TIMEOUTS.BALANCE_SYNC });
      await setOperators('down');
      try {
        await quoteContinue(page).click();
        await expect(page.getByText('Could not continue the recovery')).toBeVisible({ timeout: 2 * 60_000 });
        await expect(page.getByText('Please try again.')).toBeVisible();
      } finally {
        await setOperators('up');
      }
      await closeSheet(page);
    });

    await check(page, S, 'the rate eats a leaf: "Nothing to rebuild right now"', async () => {
      await fakeFeeRates(page, 50_000);
      try {
        await toRebuildQuote();
        await expect(page.getByText('Nothing to rebuild right now')).toBeVisible({ timeout: 2 * 60_000 });
        await expect(page.getByText('Glow keeps your recovery moving on its own.')).toBeVisible();
      } finally {
        await page.unroute('**/v1/fees/recommended');
      }
      await closeSheet(page);
    });

    await check(page, S, 'the original confirms first: the sheet closes', async () => {
      await sentRow(page).click();
      await advanced(page).click();
      await rebuildAtHigherFee(page).click();
      await expect(page.getByText('Slow', { exact: true })).toBeVisible({ timeout: 60_000 });
      await releaseTransaction(held);
      await mineBlocks(1);
      await expect(page.getByText('Slow', { exact: true })).toHaveCount(0, { timeout: 2 * 60_000 });
    });
  } finally {
    await releaseTransaction(held).catch(() => {});
  }
});

test('I33 Case 2g: speeding up a recovery with an exit-fee part', async ({ page }) => {
  const S = 'Case 2g exit fee';
  await giveRecoverableFunds(page, freshMnemonic(), ['exit-fee']);
  const { fee, address } = await toPendingRecovery(page, await newAddress('manual-2g-fee'));
  await sendSats(address, fee);
  await mineBlocks(1);
  await startButton(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  await expect(tracker(page)).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
  await page.waitForTimeout(5_000);
  // The node refuses to hold a transaction with a dust output, which the
  // recovery's own transactions have; holding the child that pays for them
  // keeps the package out of blocks just the same.
  const held: string[] = [];
  for (const txid of await mempoolTxids()) {
    if (await holdTransaction(txid).then(() => true, () => false)) held.push(txid);
  }
  if (held.length === 0) throw new Error('nothing in the mempool could be held');

  const toRebuildFund = async () => {
    await advanced(page).click();
    await rebuildAtHigherFee(page).click();
    await quoteAtSlowRate(page);
    await quoteContinue(page).click({ timeout: TIMEOUTS.BALANCE_SYNC });
  };

  try {
    await check(page, S, 'a higher rate: "The recovery needs more", with the breakdown', async () => {
      await toRebuildFund();
      await expect(page.getByText('The recovery needs more').first()).toBeVisible({ timeout: 2 * 60_000 });
      for (const label of ["You've already sent", 'Still to send']) {
        await expect(page.getByText(label, { exact: true })).toBeVisible();
      }
      await expect(page.getByText(/^Exit fee at [\d.]+ sat\/vB$/)).toBeVisible();
      await expect(page.getByTestId('unilateral-exit-top-up')).toHaveText('Top Up to Continue');
      await closeSheet(page);
    });

    await check(page, S, 'network fees above the recovery\'s rate: "Network fees went up"', async () => {
      await fakeFeeRates(page, 5);
      if (await page.getByRole('button', { name: 'Close', exact: true }).isVisible()) await closeSheet(page);
      await openRow(page);
      await toRebuildFund();
      await expect(page.getByText('Network fees went up').first()).toBeVisible({ timeout: 2 * 60_000 });
    });

    await check(page, S, 'top up unconfirmed: "Exit fee sent", Continue Recovery waits; confirmed: it continues by itself', async () => {
      await page.getByTestId('unilateral-exit-top-up').click();
      const more = await amountUnder(page, 'Send to Continue Recovery');
      // The recovery's own fee address, the one its exit fee went to.
      await sendSats(address, more);
      await expect(page.getByText('Exit fee sent')).toBeVisible({ timeout: 2 * 60_000 });
      await expect(page.getByText('Waiting for a confirmation')).toBeVisible();
      await expect(page.getByTestId('unilateral-exit-build')).toBeDisabled();
      await mineBlocks(1);
      // No tap: since glow-web #642 (2026-12-18) the pay screen builds behind
      // itself once the payment confirms, as a unilateral exit does (I23).
      await expect(tracker(page)).toBeVisible({ timeout: 2 * 60_000 });
    });
  } finally {
    await page.unroute('**/v1/fees/recommended').catch(() => {});
    for (const txid of held) await releaseTransaction(txid).catch(() => {});
  }
});

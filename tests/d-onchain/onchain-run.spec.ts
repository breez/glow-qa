import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test, expect, sideBySide, labelPair } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { satsShown } from '../../src/pages/Deposits';
import { topSheet } from '../../src/pages/sheet';
import { OTHER_NETWORK_ADDRESS, OTHER_NETWORK_MESSAGE, typo } from '../../src/utils/addresses';
import { playLightningAddress, PLAYED_LIGHTNING_ADDRESS } from '../../src/utils/lnurl';
import { costs, LIGHTNING_SATS, ONCHAIN_SATS } from '../../src/utils/places';
import {
  feeRateAllowed,
  networkFeeRate,
  ONCHAIN_CLAIM_FEE_CAP,
  GLOW_DEFAULT_CLAIM_LIMIT,
  ONCHAIN_SPEED,
  ONCHAIN_SEND_FEE_CAP,
  syncedBalance,
} from '../../src/utils/mainnet';
import { recordToasts, toastsSeen } from '../../src/utils/toasts';
import { rowsSeen, watchRows } from '../../src/utils/rows';

/**
 * The on-chain run: real Bitcoin transactions, shared by as few as possible.
 * The same run on mainnet (project `mainnet-chain`, real fees and real blocks)
 * and on regtest (project `chain`, the regtest pair on faucet coins), in the
 * same order with the same checks (2026-10-18). The few that need a
 * deposit still confirming carry `@mainnet`: a regtest deposit shows up
 * already confirmed.
 *
 * The tester's rules:
 * - Money only moves between wallets A and B. A pays and B is paid; B's Send
 *   All goes back to A.
 * - 3 000 sats to a Bitcoin address. The two deposits are 3 000 and 3 001,
 *   which is how the flows tell them apart.
 * - A and B open with Glow's claim limit at zero (src/utils/mainnet.ts), so B's
 *   deposits wait for approval. The one deposit allowed to be fronted early
 *   is D20's, at Glow's default limit of 500 sats.
 * - Every send and the refund go at the slowest, cheapest delivery, unless
 *   The tester picks another for the run (GLOW_ONCHAIN_SPEED).
 * - Above 5 sats per vbyte nothing is broadcast without their yes
 *   (GLOW_FEE_RATE_OK), checked again right before every broadcast.
 * - Every fee is read off the screen first and nothing is sent when it is over
 *   the cap (ONCHAIN_SEND_FEE_CAP, ONCHAIN_CLAIM_FEE_CAP).
 *
 * The run, in order, one to three hours:
 *   1. A sends B 3 000 and 3 001 (D1).
 *   2. While they confirm: D2 to D6 look, and touch nothing.
 *   3. Three blocks later B holds both for approval (D7, D8, D9). 3 000 is
 *      approved (D10, D11); 3 001 is rejected (D12, D13), its refund refused
 *      to bad addresses (D14 to D17), then refunded to A (D18).
 *   4. B sends everything it holds to A's Bitcoin address (D19).
 *   5. A, at Glow's default limit, has the refund and the Send All credited by
 *      themselves (D20).
 *
 * The flows hand state to each other through a file rather than memory: a
 * failure restarts the worker, and the deposits waiting on B must not be
 * forgotten because D5 disliked a word. Each later flow checks the state it
 * needs and skips, with the reason, when an earlier one did not get there.
 */

const APPROVE = ONCHAIN_SATS;
const REFUND = ONCHAIN_SATS + 1;

/** Below this a Bitcoin output is dust, which nobody can send. */
const DUST_SATS = 546;

/** One state file per run: mainnet's and regtest's never mix. */
const stateFile = () => `artifacts/onchain-${test.info().project.name}.json`;

interface ChainState {
  /** When A's first send was confirmed, for timing what B saw. */
  sentAt?: number;
  /** When B first listed that deposit, watched from before the send (D2). */
  appearedAt?: number;
  /**
   * Mainnet: whether mempool.space still had that payment unconfirmed at the
   * moment B listed it (D2). Asked then, not when D2 runs minutes later, by
   * which time a block may have confirmed it (2026-10-27). Null: no answer.
   */
  unconfirmedWhenSeen?: boolean | null;
  /** B's balance before either deposit, and B's Bitcoin address. */
  bBefore?: number;
  bAddress?: string;
  sent?: { approve?: boolean; refund?: boolean };
  approved?: { fee: number };
  rejected?: boolean;
  /**
   * B's record of the refused deposit (Glow's `rejected_deposits_v1`). Glow
   * keeps it in the browser alone, so a failure that restarts B's browser
   * loses it; the refund flows put it back (`refusalRemembered`).
   */
  refusal?: string;
  refunded?: boolean;
  sentAll?: boolean;
  /** D20 saw the money sent to A credited to its balance. */
  credited?: boolean;
}

async function state(): Promise<ChainState> {
  return JSON.parse(await readFile(stateFile(), 'utf8').catch(() => '{}'));
}

/** Writes one at a time: D1 notes B's deposit while it is still sending. */
let writing: Promise<unknown> = Promise.resolve();

async function update(change: Partial<ChainState>): Promise<ChainState> {
  const write = writing.then(async () => {
    const next = { ...(await state()), ...change };
    await mkdir('artifacts', { recursive: true });
    await writeFile(stateFile(), JSON.stringify(next, null, 2));
    return next;
  });
  writing = write.catch(() => {});
  return write;
}

/** Stop before a broadcast when mainnet costs more than the tester has agreed to. */
async function feesAllowBroadcast(glow: GlowApp): Promise<void> {
  if (glow.network !== 'mainnet') return;
  const rate = await networkFeeRate();
  const allowed = feeRateAllowed();
  test.skip(rate === null, 'mainnet fees could not be read from mempool.space, so nothing was broadcast.');
  test.skip(
    rate! > allowed,
    `Network fees are ${rate} sats/vbyte, above ${allowed}: nothing was broadcast. Ask the tester (GLOW_FEE_RATE_OK=${rate}).`
  );
}

/**
 * Send on-chain from Send, at the run's delivery speed, once its fee has been
 * read and found within the cap. Returns the fee.
 */
async function sendOnChain(from: GlowApp, address: string, amount: number | 'all'): Promise<number> {
  await feesAllowBroadcast(from);
  await from.openSend();
  await from.send.enterDestination(address);
  if (amount === 'all') {
    await expect(from.send.sendAll).toBeVisible({ timeout: 30_000 });
    await from.send.sendAll.click();
    await from.send.stepContinue.click();
  } else {
    await from.send.enterAmount(amount);
  }
  // Right after money has moved (D10's claim lands on B minutes before D19),
  // Glow may hold part of the balance for a few minutes and says so (#535,
  // #537): waited out, as a user is told to, the way C55 does.
  const settling = from.send.message(/while your balance settles/);
  for (let i = 0; i < 6; i++) {
    await expect(from.send.feeOptions.first().or(settling).first()).toBeVisible({ timeout: 60_000 });
    if (!(await settling.isVisible())) break;
    await from.page.waitForTimeout(60_000);
    if (await from.send.feeOptions.first().isVisible()) break;
    // The balance can move while it settles, and Send All's amount is the one
    // it had when tapped: tapped again, as a user would, for what it holds now
    // (2026-11-18: 4 096 sats lower two minutes on, the old amount refused).
    if (amount === 'all') await from.send.sendAll.click();
    await from.send.stepContinue.click();
  }

  const fee = await from.send.feeFor(ONCHAIN_SPEED);
  if (fee > ONCHAIN_SEND_FEE_CAP) {
    await from.closeSheet();
    console.log(`  on-chain send stopped: ${fee} sats in fees, over the ${ONCHAIN_SEND_FEE_CAP} cap`);
    test.skip(true, `This send would cost ${fee} sats in network fees, over the ${ONCHAIN_SEND_FEE_CAP} cap. Nothing was sent: ask the tester.`);
  }
  await from.send.chooseFee(ONCHAIN_SPEED);
  await expect(from.send.confirmButton).toBeEnabled({ timeout: 30_000 });
  await expect(from.send.insufficientFunds).toHaveCount(0);
  await from.send.confirm();

  await from.send.success.or(from.send.failure).first().waitFor({ timeout: 180_000 }).catch(() => {});
  if (await from.send.failure.isVisible().catch(() => false)) {
    throw new Error(`The on-chain send failed: ${(await from.send.failure.innerText()).trim()}`);
  }
  await from.goHome();
  console.log(`  sent ${amount === 'all' ? 'everything' : `${amount} sats`} on-chain, ${fee} sats in fees`);
  return fee;
}

/**
 * Whether the network still has this payment to `address` unconfirmed, by
 * mempool.space. Null when that cannot be read.
 */
async function stillUnconfirmed(address: string, sats: number): Promise<boolean | null> {
  try {
    const res = await fetch(`https://mempool.space/api/address/${address}/txs`, {
      signal: AbortSignal.timeout(10_000),
    });
    const txs = (await res.json()) as {
      status: { confirmed: boolean };
      vout: { scriptpubkey_address?: string; value: number }[];
    }[];
    const tx = txs.find((t) => t.vout.some((o) => o.scriptpubkey_address === address && o.value === sats));
    return tx ? !tx.status.confirmed : null;
  } catch {
    return null;
  }
}

/** A deposit row of that amount, on screen, with its sheet open. */
async function openDeposit(glow: GlowApp, sats: number): Promise<void> {
  await expect(glow.deposits.row(sats).first()).toBeVisible({ timeout: 120_000 });
  await glow.deposits.openRow(sats);
}

/**
 * Why the network's fees, not Glow, keep every deposit held on `glow`, or
 * null if any one of them could have been claimed within Glow's default.
 * Each held deposit's panel is read for its claim fee: over the default, or
 * leaving less than dust after it (the SDK's DepositTooSmall, which clears
 * once fees fall), nothing could claim it. 2026-12-16: fees went from 1 to
 * 6 sat/vB during the run and left D19's 805 sats too small to claim.
 */
async function heldByNetworkFees(glow: GlowApp): Promise<string | null> {
  const held = glow.deposits.unsettled.filter({ hasText: 'Tap to claim' });
  const reasons: string[] = [];
  for (let i = 0; i < (await held.count()); i++) {
    const amount = satsShown(await held.nth(i).getByTestId('transaction-amount').innerText());
    await held.nth(i).click();
    const fee = await glow.deposits.networkFee().catch(() => null);
    await glow.closeSheet().catch(() => {});
    if (amount === null || fee === null) return null;
    if (fee > GLOW_DEFAULT_CLAIM_LIMIT) {
      reasons.push(`the ${amount}-sat deposit costs ${fee} sats to claim, over Glow's ${GLOW_DEFAULT_CLAIM_LIMIT}-sat default`);
    } else if (amount - fee < DUST_SATS) {
      reasons.push(`the ${amount}-sat deposit would leave ${amount - fee} sats after its ${fee}-sat claim fee, under the ${DUST_SATS}-sat dust limit`);
    } else {
      return null;
    }
  }
  return reasons.length ? `Held by the network's fees, not Glow: ${reasons.join('; ')}.` : null;
}

/** Where Glow keeps the deposits this browser refused: glow-web src/services/depositState.ts. */
const REJECTED_KEY = 'rejected_deposits_v1';

/**
 * B remembers refusing the deposit, as the browser that refused it does.
 * Glow keeps a refusal in the browser alone, so after a failure has restarted
 * B's browser it is put back from the run's state and Glow is reopened to read
 * it. Without it the refused deposit is offered for approval again and Get
 * Refund is gone, which is the restart, not Glow.
 */
async function refusalRemembered(b: GlowApp): Promise<void> {
  const { refusal } = await state();
  if (!refusal) return;
  const kept = await b.page.evaluate((key) => localStorage.getItem(key), REJECTED_KEY);
  if (kept) return;
  await b.page.evaluate(([key, value]) => localStorage.setItem(key, value), [REJECTED_KEY, refusal] as const);
  await b.reopen();
}

const NOTHING_SENT = 'A sent B nothing on-chain this run (see D1), so there is no deposit to look at.';

test.describe('D. On-chain deposits and refunds: the on-chain run', { tag: ['@chain'] }, () => {
  test('D1 an on-chain payment sent shows the address it went to', {
    annotation: costs(APPROVE + REFUND, 2 * ONCHAIN_SEND_FEE_CAP),
  }, async ({ fundedWallet: a, fundedPeer: b }) => {
    test.setTimeout(20 * 60_000);
    await sideBySide(a, b);
    await labelPair(a, b);

    await expect(
      b.deposits.unsettled,
      'wallet B still holds a deposit from an earlier run: tidy it before sending new ones'
    ).toHaveCount(0);
    // D9 reads what B was told while its deposits were held.
    await recordToasts(b);

    const bAddress = await b.receiveAddress();
    await update({ bBefore: await syncedBalance(b), bAddress, sent: {} });

    // The send is listed at once, pending until Spark takes it, which can
    // be a matter of seconds: the list is watched from before it.
    await watchRows(a);
    // D2 times how soon B lists the deposit, so B's list is watched from
    // before the send too, while A carries on with the second one.
    const appeared = expect(b.deposits.row(APPROVE).first())
      .toBeVisible({ timeout: 10 * 60_000 })
      .then(
        async () => {
          const appearedAt = Date.now();
          const unconfirmedWhenSeen = b.network === 'mainnet' ? await stillUnconfirmed(bAddress, APPROVE) : null;
          await update({ appearedAt, unconfirmedWhenSeen });
        },
        () => null
      );
    await test.step(`A sends B ${APPROVE} sats`, async () => {
      await sendOnChain(a, bAddress, APPROVE);
      await update({ sentAt: Date.now(), sent: { approve: true } });
    });
    await test.step(`and ${REFUND} more`, async () => {
      await sendOnChain(a, bAddress, REFUND);
      await update({ sent: { approve: true, refund: true } });
    });

    // The Transaction ID row fills only once the send has broadcast, a beat
    // after the payment itself is listed, so the payment is reopened until
    // the row lands (as on regtest).
    await expect
      .poll(
        async () => {
          await a.openLatestPayment();
          const shown = await a.paymentDetails.recipientAddress
            .or(a.paymentDetails.transactionId)
            .first()
            .isVisible()
            .catch(() => false);
          if (!shown) await a.closeSheet();
          return shown;
        },
        { timeout: 180_000, intervals: [2_000, 5_000, 10_000], message: 'an on-chain send must say where it went' }
      )
      .toBe(true);
    await expect(a.paymentDetails.amount).toBeVisible();

    // While it was in flight the send carried the pending dot. It keeps it
    // until the network confirms the send, which at the slowest speed can
    // take an hour or more (half an hour on 2026-12-16), so the dot going is
    // checked after D7, three blocks on. Waiting for it here held up D2 to
    // D5, which need B's deposit still unconfirmed.
    expect(
      (await rowsSeen(a)).some((row) => /BTC Transfer/.test(row.text) && row.pending),
      'the send should show as pending while in flight'
    ).toBe(true);
    await a.closeSheet().catch(() => {});
    await appeared;
  });

  test('D2 a deposit appears before the network confirms it', async ({ fundedPeer: b, view }) => {
    const s = await state();
    test.skip(!s.sent?.approve, NOTHING_SENT);
    test.setTimeout(15 * 60_000);

    // #438. The row is there while the network still has the payment
    // unconfirmed. On mainnet, where a block is ten minutes on average,
    // mempool.space says so; on regtest a block comes about every 70 seconds,
    // so the row has to appear sooner than that. D1 noted when B first listed
    // it; D2 itself only starts once D1's second send is done, minutes later.
    await expect(b.deposits.row(APPROVE).first()).toBeVisible({ timeout: 10 * 60_000 });
    const appearedAt = s.appearedAt ?? Date.now();
    const seconds = Math.max(0, Math.round((appearedAt - (s.sentAt ?? appearedAt)) / 1000));
    console.log(`  the deposit appeared ${seconds}s after broadcast`);

    if (b.network === 'mainnet') {
      const unconfirmed = s.unconfirmedWhenSeen ?? null;
      test.skip(unconfirmed === null, 'mempool.space could not say, when the deposit appeared, whether it had confirmed.');
      expect(unconfirmed, 'the deposit only appeared once the network had confirmed it').toBe(true);
    } else {
      expect(seconds, `the deposit took ${seconds}s to appear, past a regtest block`).toBeLessThan(70);
    }
    await view.check('claim sheet, deposit before confirmation', { of: b });
  });

  test('D3 an unconfirmed deposit shows Confirming', { tag: '@mainnet' }, async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    // #433. The chip only exists while the deposit is short of its three blocks.
    await expect(
      b.deposits.row(APPROVE).first().getByText('Confirming', { exact: true }),
      'a deposit that has not matured should wear a Confirming chip'
    ).toBeVisible({ timeout: 10 * 60_000 });
    await expect(b.page.getByText('Pending Confirmation', { exact: true }), 'listed under its own heading').toBeVisible();
    await view.check('deposit row, confirming', { of: b });
  });

  test('D4 the deposit screen keeps its layout while the fees load', { tag: '@mainnet' }, async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    /*
     * While a deposit confirms, Glow asks Lightspark (Spark's operator) for the
     * two speeds' prices, and holds their space with "Checking delivery
     * options" so nothing moves when they land (#453, #454). The answer comes
     * in under half a second, so it is held back for 4 seconds to see that
     * screen every time. Lightspark not offering early delivery fails this:
     * the held space then empties and the screen shrinks (2026-10-18).
     */
    const lightspark = 'https://api.lightspark.com/graphql/spark/**';
    await b.page.route(lightspark, async (route) => {
      if (route.request().method() === 'POST') await new Promise((done) => setTimeout(done, 4_000));
      await route.continue();
    });
    try {
      await openDeposit(b, APPROVE);
      const claim = topSheet(b.page).getByRole('button', { name: 'Claim', exact: true });
      await expect(b.page.getByText('Checking delivery options')).toBeVisible({ timeout: 10_000 });
      await expect(claim).toBeVisible();
      const loading = (await claim.boundingBox())!.y;
      await view.check('claim sheet, checking delivery options', { of: b });

      await expect(b.deposits.speedOption('Standard delivery')).toBeVisible({ timeout: 60_000 });
      await expect(b.deposits.earlyOption, 'Lightspark should offer early delivery').toBeVisible();
      const priced = (await claim.boundingBox())!.y;
      expect(Math.round(priced), 'the Claim button must not move when the fees land').toBe(Math.round(loading));
    } finally {
      await b.page.unroute(lightspark);
    }
  });

  test('D5 the two speeds are named with their fees', { tag: '@mainnet' }, async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    // #408 and #444. Looked at, never tapped: on mainnet the early row is paid for.
    await openDeposit(b, APPROVE);
    const offered = await b.deposits.speed
      .waitFor({ timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    test.skip(!offered, 'The provider is not offering early delivery on this deposit, so there are not two routes.');

    const standard = await b.deposits.standardWait.innerText();
    const early = await b.deposits.earlyOption.innerText();
    console.log(`  standard: ${standard.replace(/\n/g, ' | ')}`);
    console.log(`  early:    ${early.replace(/\n/g, ' | ')}`);
    await expect(b.page.getByRole('radiogroup', { name: 'Speed' })).toBeVisible();
    expect(standard, 'the standard route should name its wait or say it is automatic').toMatch(
      /confirmation|block|Claimed automatically|min|hour/i
    );
    expect(early, 'the early route should say what it buys').toMatch(/Arrives in seconds|Unlocks in/i);
    await view.check('claim sheet, both routes priced', { of: b });
  });

  test('D6 early delivery costs more than Standard', { tag: '@mainnet' }, async ({ fundedPeer: b }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    await openDeposit(b, APPROVE);
    await expect(b.page.getByTestId('delivery-speed-pending')).toHaveCount(0, { timeout: 60_000 });
    test.skip(
      !(await b.deposits.speed.isVisible().catch(() => false)),
      'The provider is not offering early delivery on this deposit, so there is nothing to compare.'
    );

    // Read off the rows, never tapped. With the limit at zero nothing is
    // fronted, so Standard is what will happen and is what is selected.
    await expect(b.deposits.speedOption('Standard delivery')).toHaveAttribute('aria-checked', 'true');
    const { standard, early } = await b.deposits.speedFees();
    console.log(`  standard ${standard} sats, early ${early} sats`);
    test.info().annotations.push({ type: 'claim prices', description: `standard ${standard}, early ${early}` });
    expect(standard, 'Standard should show its price').not.toBeNull();
    expect(early, 'the early route should show its price').not.toBeNull();
    // Early delivery is priced as its own thing, or the choice means nothing.
    expect(early!, 'early delivery should cost more than waiting').toBeGreaterThan(standard!);
  });

  test('D7 a deposit held by the fee limit shows Tap to claim and leaves the balance alone @smoke', async ({ fundedPeer: b, view }) => {
    const s = await state();
    test.skip(!s.sent?.approve, NOTHING_SENT);
    // Three blocks: half an hour on average, sometimes much longer.
    test.setTimeout(150 * 60_000);

    await expect(
      b.deposits.row(APPROVE).filter({ hasText: 'Tap to claim' }),
      'three blocks on, the deposit should be held for approval'
    ).toBeVisible({ timeout: 140 * 60_000 });
    // Read once B has synced: a browser that has just reopened shows a part
    // of the balance for a moment (161 642 of 168 284 once, 2026-10-22).
    expect(await syncedBalance(b), 'nothing should have been claimed').toBe(s.bBefore);
    await expect(b.page.getByText('Pending Approval', { exact: true }), 'listed under its own heading').toBeVisible();
    await view.check('deposit, claim blocked', { of: b });
  });

  test('D1 a confirmed on-chain send no longer shows as pending', async ({ fundedWallet: a }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    // After D7: B's deposit has three blocks, so A's sends have confirmed.
    // The two sends, by their amounts: a deposit held on A from an earlier
    // run sits above them with a dot of its own.
    const sends = a.wallet.transactions.filter({
      has: a.page.getByTestId('transaction-amount').filter({ hasText: /^[-−]₿\s*3\s?00[01]$/ }),
    });
    await expect(sends.first()).toBeVisible({ timeout: 60_000 });
    await expect(
      sends.locator('.bg-spark-warning.animate-pulse'),
      'a send the network has confirmed should no longer show as pending'
    ).toHaveCount(0, { timeout: 10 * 60_000 });
  });

  test('D8 a held deposit shows its amount, its transaction and Tap to claim', async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    await openDeposit(b, APPROVE);
    // The three things a user needs: how much, which transaction, and why.
    await expect(b.deposits.amount).toBeVisible();
    await expect(b.deposits.transactionId).toBeVisible();
    await expect(b.deposits.claimPrompt).toBeVisible();
    await view.check('unclaimed deposit detail', { of: b });
  });

  test('D9 a deposit held by the fee limit asks for approval and is reported as not claimed', async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.approve, NOTHING_SENT);
    // D1 started listening, but a failure since then restarts B's browser
    // and the listener with it. Glow says it again on every sync.
    await recordToasts(b);
    // The approval panel and what it says; D10 is the approval itself.
    await openDeposit(b, APPROVE);
    await expect(b.page.getByText('Amount', { exact: true })).toBeVisible();
    await expect(b.page.getByText('Network fee', { exact: true })).toBeVisible();
    await expect(b.page.getByText(/You receive/i)).toBeVisible();
    await expect(b.page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
    await view.check('claiming, what the claim will cost', { of: b });

    // Glow answers every held deposit with its red failure message, whatever
    // held it: "Failed to Claim Deposits", "1 deposit could not be claimed".
    // Each sync retries the claim and says it again.
    await expect
      .poll(async () => (await toastsSeen(b)).join(' | '), { timeout: 180_000, message: 'the held deposit is reported as not claimed' })
      .toMatch(/^(?=.*Failed to Claim Deposits)(?=.*\d+ deposits? could not be claimed)/);
  });

  test('D10 approving a held deposit claims it', {
    annotation: costs(0, ONCHAIN_CLAIM_FEE_CAP),
  }, async ({ fundedPeer: b }) => {
    const s = await state();
    test.skip(!s.sent?.approve, NOTHING_SENT);
    test.setTimeout(10 * 60_000);
    await openDeposit(b, APPROVE);

    // Matured, a deposit has only the Standard claim left: this cannot buy speed.
    const { fee, approved } = await b.deposits.approve(ONCHAIN_CLAIM_FEE_CAP);
    test.skip(
      !approved,
      fee === null
        ? 'The claim fee could not be read off the panel, so it was not approved. Left held on B.'
        : `The Standard claim would cost ${fee} sats, over the ${ONCHAIN_CLAIM_FEE_CAP} cap. Left held on B: ask the tester.`
    );
    console.log(`  approved at ${fee} sats`);
    await update({ approved: { fee: fee! } });

    await expect
      .poll(() => b.wallet.balanceSats(), { timeout: 5 * 60_000, message: 'the approved deposit reaches the balance' })
      .toBeGreaterThanOrEqual(s.bBefore! + APPROVE - fee!);
  });

  test('D11 a claimed deposit shows its transaction, not an invoice', async ({ fundedPeer: b }) => {
    test.skip(!(await state()).approved, 'No deposit was claimed this run (see D10).');
    await b.openLatestPayment();
    // An on-chain payment is identified by its transaction, not an invoice.
    await expect(b.paymentDetails.transactionId).toBeVisible();
    await expect(b.paymentDetails.amount).toBeVisible();
    await expect(b.paymentDetails.invoice).toHaveCount(0);
  });

  test('D12 rejecting a held deposit claims nothing and offers Get Refund', async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).sent?.refund, 'A did not send the second deposit (see D1).');
    test.setTimeout(150 * 60_000);
    await expect(
      b.deposits.row(REFUND).filter({ hasText: 'Tap to claim' }),
      'the second deposit should be held for approval too'
    ).toBeVisible({ timeout: 140 * 60_000 });

    const before = await b.wallet.balanceSats();
    await openDeposit(b, REFUND);
    await expect(b.page.getByRole('button', { name: /^Reject$/ })).toBeEnabled();
    await b.deposits.reject();
    await view.check('claiming, refused', { of: b });
    const refusal = await b.page.evaluate((key) => localStorage.getItem(key), REJECTED_KEY);
    await update({ rejected: true, refusal: refusal ?? undefined });

    // The fee was never paid, so the balance must not have moved.
    expect(await b.wallet.balanceSats(), 'refusing a deposit must not claim it').toBe(before);
    await expect(b.deposits.getRefundEntry, 'a refused deposit should offer a way to get the money back').toBeVisible({
      timeout: 120_000,
    });
  });

  test('D13 Get Refund lists the rejected deposit', async ({ fundedPeer: b, view }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    await refusalRemembered(b);
    await expect(b.deposits.getRefundEntry).toBeVisible({ timeout: 120_000 });
    await b.deposits.getRefundEntry.click();
    await expect(b.refunds.rows.first()).toBeVisible({ timeout: 60_000 });
    await view.check('get refund, one pending', { of: b });
  });

  test('D14 a refund to an invalid address is refused, nothing sent', async ({ fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    await refusalRemembered(b);
    await b.deposits.getRefundEntry.click();
    await expect(b.refunds.rows.first()).toBeVisible({ timeout: 60_000 });
    await b.refunds.start();

    // A broadcast cannot be taken back, so a destination that cannot receive
    // has to be caught here.
    await b.refunds.enterDestination('bc1qthisisnotavalidaddressatall');
    await b.refunds.submitDestination();
    await expect(b.refunds.destinationError).toBeVisible({ timeout: 30_000 });
    await expect(b.refunds.transactionId).toHaveCount(0);
  });

  /*
   * The same refund flow as D14, refused for an address that is not on-chain
   * at all, mistyped, or from another network. Nothing is broadcast; D18
   * refunds the deposit after.
   */
  async function refundAddressRefused(b: GlowApp, destination: string, said: string | RegExp): Promise<void> {
    await refusalRemembered(b);
    await b.deposits.getRefundEntry.click();
    await expect(b.refunds.rows.first()).toBeVisible({ timeout: 60_000 });
    await b.refunds.start();
    await b.refunds.enterDestination(destination);
    await b.refunds.submitDestination();
    await expect(b.page.getByText(said)).toBeVisible({ timeout: 30_000 });
    await expect(b.refunds.transactionId).toHaveCount(0);
  }

  test('D15 a refund to its own Lightning invoice is refused', async ({ fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    await b.openReceive();
    const invoice = await b.receive.createInvoice(LIGHTNING_SATS);
    await b.closeSheet();

    await refundAddressRefused(b, invoice, 'That is not an on-chain Bitcoin address');
  });

  test('D15 a refund to a Lightning address is refused', async ({ fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    const stop = await playLightningAddress(b.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000 });
    try {
      await refundAddressRefused(b, PLAYED_LIGHTNING_ADDRESS, 'That is not an on-chain Bitcoin address');
    } finally {
      await stop();
    }
  });

  test('D16 a refund address with one character changed is refused', async ({ fundedWallet: a, fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    // A's address, where D18 sends the refund, mistyped.
    const address = typo(await a.receiveAddress(), 5);

    await refundAddressRefused(b, address, 'That is not an on-chain Bitcoin address');
  });

  test('D17 a refund address from another network is refused, naming it', async ({ fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');

    const network = b.network === 'mainnet' ? 'mainnet' : 'regtest';
    await refundAddressRefused(b, OTHER_NETWORK_ADDRESS[network], OTHER_NETWORK_MESSAGE[network]);
  });

  test('D18 a refund to a valid address is sent', {
    // The refund's own network fee, then A's claim of it in D20.
    annotation: costs(0, ONCHAIN_SEND_FEE_CAP + ONCHAIN_CLAIM_FEE_CAP),
  }, async ({ fundedWallet: a, fundedPeer: b }) => {
    test.skip(!(await state()).rejected, 'No deposit was refused this run (see D12).');
    test.setTimeout(10 * 60_000);
    await sideBySide(a, b);

    // Back to A: the refund stays ours.
    const destination = await a.receiveAddress();
    await refusalRemembered(b);
    await b.deposits.getRefundEntry.click();
    await expect(b.refunds.rows.first()).toBeVisible({ timeout: 60_000 });
    await b.refunds.start();
    await b.refunds.enterDestination(destination);
    await b.refunds.submitDestination();

    await feesAllowBroadcast(b);
    const fee = await b.refunds.feeFor(ONCHAIN_SPEED);
    test.skip(
      fee > ONCHAIN_SEND_FEE_CAP,
      `The refund would cost ${fee} sats in network fees, over the ${ONCHAIN_SEND_FEE_CAP} cap. Not broadcast: ask the tester.`
    );
    await b.refunds.chooseFee(ONCHAIN_SPEED);
    await b.refunds.confirm();

    await expect(b.refunds.sent).toBeVisible({ timeout: 180_000 });
    await expect(b.refunds.transactionId).toBeVisible();
    console.log(`  refunded to A, ${fee} sats in fees`);
    await update({ refunded: true });
  });

  /*
   * Send All on mainnet goes one way: B, which only holds what A sent it this
   * run, empties itself into A's Bitcoin address. A's money is never the one
   * emptied.
   */
  test('D19 Send All to a Bitcoin address empties the wallet and the money arrives', {
    annotation: costs(0, ONCHAIN_SEND_FEE_CAP + ONCHAIN_CLAIM_FEE_CAP),
  }, async ({ fundedWallet: a, fundedPeer: b }) => {
    test.skip(!(await state()).approved, 'B was not credited on-chain this run (see D10), so there is nothing worth sending back.');
    test.setTimeout(20 * 60_000);
    await sideBySide(a, b);
    await labelPair(b, a);

    const holding = await b.wallet.balanceSats();
    // On mainnet B holds only what D10 credited, about 2 900 sats, so the fee
    // can be a large share of it (about 42% on 2026-10-27; Glow gives no
    // warning). The tester accepts that: D19 runs unless B holds dust. The fee
    // itself is still read first and capped (sendOnChain).
    test.skip(holding <= DUST_SATS, `B holds ${holding} sats, too little to send on-chain.`);
    console.log(`  B holds ${holding} sats before Send All`);
    const aPending = await a.deposits.unsettled.count();
    const destination = await a.receiveAddress();

    await sendOnChain(b, destination, 'all');
    await update({ sentAll: true });

    await expect
      .poll(() => b.wallet.balanceSats(), { timeout: 300_000, message: 'B is emptied' })
      .toBe(0);
    // On its way to A: a deposit A can see, credited in D20.
    await expect
      .poll(() => a.deposits.unsettled.count(), { timeout: 10 * 60_000, message: 'A sees the money coming' })
      .toBeGreaterThan(aPending);
  });

  /*
   * A deposit claimed by itself at Glow's default limit, 500 sats: the money
   * coming back to A, the D18 refund and D19's Send All. Lightspark fronts it
   * early if it offers to for 500 sats or less, or it waits for Standard;
   * either way it claims itself and nothing is said about it. Up to 500 sats
   * a deposit (2026-10-18), budgeted under D18 and D19.
   */
  test('D20 at the default limit a deposit claims itself and nothing reports a failure @smoke', async ({ fundedWallet: a }) => {
    const s = await state();
    test.skip(!s.refunded && !s.sentAll, 'Nothing was sent on-chain to A this run (see D18 and D19).');
    test.setTimeout(160 * 60_000);

    await expect(a.deposits.unsettled.first(), 'the money on its way to A should be listed').toBeVisible({
      timeout: 10 * 60_000,
    });
    const before = await a.wallet.balanceSats();

    await test.step("A back on Glow's default limit", async () => {
      await recordToasts(a);
      await a.openSettings();
      await a.settings.maxFeeValue.fill(String(GLOW_DEFAULT_CLAIM_LIMIT));
      await a.settings.saveChanges.click();
      // Saving reloads Glow so the wallet reconnects at the new limit.
      await a.wallet.balance.waitFor({ timeout: 90_000 });
    });

    await test.step('credited, untouched', async () => {
      const saved = Date.now();
      const deadline = saved + 150 * 60_000;
      while (Date.now() < deadline) {
        // One held by an earlier run is retried at the new limit on the next
        // sync, so a hold only counts once that has had time to happen.
        const settledIn = Date.now() - saved > 5 * 60_000;
        if (settledIn && (await a.deposits.unsettled.filter({ hasText: 'Tap to claim' }).count()) > 0) {
          // Glow is right to hold what the network's fees make unclaimable.
          const byFees = await heldByNetworkFees(a);
          test.skip(byFees !== null, byFees ?? '');
          throw new Error(
            `A deposit was held for approval instead of claimed: the claim cost more than Glow's ${GLOW_DEFAULT_CLAIM_LIMIT}-sat default by then.`
          );
        }
        if ((await a.deposits.unsettled.count()) === 0) break;
        await a.page.waitForTimeout(30_000);
      }
      expect(await a.deposits.unsettled.count(), 'every deposit on its way to A should be credited').toBe(0);
      expect(await a.wallet.balanceSats(), 'the money should be in the balance').toBeGreaterThan(before);
      await update({ credited: true });
    });

    await test.step('what A was told', async () => {
      const said = (await toastsSeen(a)).join(' | ');
      expect(said, 'nothing failed, so nothing may say it did').not.toMatch(/Failed to Claim|Claim Failed|could not be claimed/i);
      // A claim that worked shows in the balance and the list, not in a toast.
      expect(said, 'a claim that worked is not announced by a toast').not.toMatch(/Claimed Successfully|Claim Submitted/);
    });
  });
});

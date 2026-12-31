import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { topSheet } from '../../src/pages/sheet';
import { blockSeconds, isConfirmed, paidTo, tipHeight } from '../../src/utils/regtestChain';
import {
  EXIT_DIR,
  blocksToFinish,
  confirmedCount,
  daysLeftText,
  finishedExitProblems,
  logLine,
  nextTimelock,
  openExitWallet,
  readWatch,
  statusText,
  storedExit,
  writeWatch,
  type ExitPlan,
  type WatchState,
} from '../../src/utils/exitWallet';

/**
 * One visit to the regtest exit, made by the timer on this laptop
 * (scripts/exit.mjs) until the exit lands. Not a flow of its own: what it
 * proves is I24, which it reports once the money is back.
 *
 * Each visit opens the exit wallet, which is also what moves the exit on: Glow
 * sends each step only while the wallet is open. Then it reads the tracker and
 * holds it against the chain itself, writes one line to .qa-exit/log.txt, and
 * works out when the next step is due, so the next visit comes just after it.
 *
 * A problem fails the visit, saves a screenshot in .qa-exit/, and is written
 * to the state the timer reads, which tells the tester once.
 */

const BASE_URL = 'https://glow-app.co';
const MINUTE = 60_000;

test('exit check', { tag: '@exit-watch' }, async ({ browser }, testInfo) => {
  test.setTimeout(20 * MINUTE);
  const state = await readWatch();
  test.skip(!state || state.outcome.kind === 'finished', 'No exit is being followed.');
  const s = state!;
  const problems: string[] = [];

  let opened;
  try {
    opened = await openExitWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
  } catch (error) {
    s.openFailures += 1;
    s.nextCheck = Date.now() + 10 * MINUTE;
    if (s.openFailures >= 2) problem(s, 'Glow would not open the exit wallet, twice running');
    await logLine(`could not open the exit wallet (${s.openFailures} in a row): ${String(error).split('\n')[0]}`);
    await writeWatch(s);
    throw error;
  }
  s.openFailures = 0;
  const { glow } = opened;

  try {
    // Glow moves the exit on only while it is open: let it make its passes.
    await glow.page.waitForTimeout(45_000);
    const { plan } = await storedExit(glow.page);
    if (plan?.status.type === 'done') await visitFinishing(s, problems);
    else if (plan) await visitRunning(glow, s, problems);
    else await visitFinished(glow, s, problems);
  } finally {
    if (problems.length) {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
      await glow.page.screenshot({ path: `${EXIT_DIR}/problem-${stamp}.png` }).catch(() => {});
      problem(s, problems.join('; '));
    }
    await opened.save().catch(() => {});
    await opened.close();
    await writeWatch(s);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

function problem(s: WatchState, message: string): void {
  s.outcome = { kind: 'problem', message, at: new Date().toISOString() };
}

/** The exit under way: the tracker, held against the chain. */
async function visitRunning(glow: GlowApp, s: WatchState, problems: string[]): Promise<void> {
  await glow.openUnilateralExit();
  await expect(glow.exit.tracker).toBeVisible({ timeout: MINUTE });
  await expect(glow.exit.status).not.toHaveText('Checking the blockchain...', { timeout: MINUTE });

  const compare = async () => {
    const reading = await glow.exit.trackerReading();
    const plan = (await storedExit(glow.page)).plan as ExitPlan;
    const tip = await tipHeight();
    const total = plan.exit.transactions.length;
    const onChain = (await Promise.all(plan.exit.transactions.map((tx) => isConfirmed(tx.txid)))).filter(Boolean).length;
    // Glow read the chain a moment before this did: a block either side.
    const tips = [tip - 2, tip - 1, tip, tip + 1];
    const found: string[] = [];
    if (reading.total !== total) found.push(`the tracker says ${reading.total} transactions, the exit has ${total}`);
    if (reading.processed !== onChain) {
      found.push(`the tracker says ${reading.processed} processed, the chain has confirmed ${onChain}`);
    }
    if (reading.processed !== confirmedCount(plan)) {
      found.push(`the tracker says ${reading.processed} processed, Glow's own record ${confirmedCount(plan)}`);
    }
    if ((reading.processed ?? 0) < s.lastConfirmed) {
      found.push(`processed went down, from ${s.lastConfirmed} to ${reading.processed}`);
    }
    if (reading.amountSat !== s.amountSat) found.push(`the amount was ₿${s.amountSat}, now ₿${reading.amountSat}`);
    // While Glow retries what the exit left behind there is nothing to count down.
    const retrying = reading.status === 'Updating automatically';
    if (!retrying && !tips.some((t) => daysLeftText(blocksToFinish(plan, t)) === reading.daysLeft)) {
      found.push(`days left says ${reading.daysLeft}, the blocks left make it ${daysLeftText(blocksToFinish(plan, tip))}`);
    }
    // Shown over the status whenever Glow's look at the chain takes a moment, so it says nothing of the exit.
    const checking = reading.status === 'Checking the blockchain...';
    if (!reading.paused && !retrying && !checking && !tips.some((t) => statusText(plan, t) === reading.status)) {
      found.push(`the status says "${reading.status}", the exit is at "${statusText(plan, tip)}"`);
    }
    return { reading, plan, tip, found };
  };

  // The screen and the chain are read a few seconds apart: a mismatch is
  // believed when it is still there a minute later.
  let seen = await compare();
  if (seen.found.length) {
    await glow.page.waitForTimeout(MINUTE);
    seen = await compare();
  }
  const { reading, plan, tip } = seen;
  problems.push(...seen.found);

  // The exit's row in the activity list says the same as the tracker.
  await glow.closeSheet();
  // A step can confirm between the two, so the row may be ahead, as far as Glow's own record.
  const row = glow.page.getByText(/\d+ of \d+ processed/).first();
  const rowText = (await row.innerText({ timeout: 30_000 }).catch(() => '')).trim();
  const now = (await storedExit(glow.page)).plan ?? plan;
  const agrees = [`${reading.processed} of ${reading.total}`, `${confirmedCount(now)} of ${now.exit.transactions.length}`];
  if (!agrees.some((count) => rowText.startsWith(`${count} processed`))) {
    problems.push(`the activity row says "${rowText}", the tracker ${reading.processed}/${reading.total}`);
  }

  // A step that was due and has not moved, two visits running, is stuck.
  const processed = reading.processed ?? 0;
  const due = s.lastTip !== null && (s.lastNextBlocks === null || tip - s.lastTip >= s.lastNextBlocks + 3);
  s.stuck = processed <= s.lastConfirmed && due ? s.stuck + 1 : 0;
  if (s.stuck >= 2) problems.push('a step was due and has not moved in two checks');
  s.paused = reading.paused ? s.paused + 1 : 0;
  if (s.paused >= 2) problems.push('the exit is paused and has not recovered in two checks');

  const next = nextTimelock(plan, tip);
  // The operators may send a step of their own first, and Glow then builds the exit
  // again over what is on-chain. Routine (glow-web rebuild.ts), so logged, not a problem.
  const rebuilt = reading.total !== null && reading.total !== s.total ? `, rebuilt from ${s.total}` : '';
  s.total = reading.total ?? s.total;
  s.lastConfirmed = Math.max(s.lastConfirmed, processed);
  s.lastTip = tip;
  s.lastNextBlocks = next?.blocks ?? null;

  // Next visit: just after the next timelock frees a step, or in five minutes
  // while sent steps wait for their block. Never more than six hours.
  const waitSeconds = next && next.blocks > 0 ? next.blocks * (await blockSeconds()) + 180 : 300;
  s.nextCheck = Date.now() + Math.min(Math.max(waitSeconds, 300), 6 * 3600) * 1000;
  if (!problems.length) {
    s.outcome = { kind: 'progress', message: `${processed}/${reading.total} processed`, at: new Date().toISOString() };
  }

  const at = new Date(s.nextCheck).toISOString().slice(11, 16);
  await logLine(
    `${processed}/${reading.total} processed${rebuilt}, days left ${reading.daysLeft}, "${reading.status}"` +
      `${next ? `, next step in ${next.blocks} blocks` : ''}; next check ${at} UTC` +
      (problems.length ? ` | PROBLEM: ${problems.join('; ')}` : ' | screen matches the chain')
  );
}

/**
 * The exit done, not yet recorded: Glow sends what is left at the fee address
 * to the destination and records the exit once that lands, up to 144 blocks.
 */
async function visitFinishing(s: WatchState, problems: string[]): Promise<void> {
  s.stuck += 1;
  if (s.stuck >= 12) problems.push('the exit is done but Glow has not recorded it in two hours');
  s.nextCheck = Date.now() + 10 * MINUTE;
  if (!problems.length) {
    s.outcome = { kind: 'progress', message: 'done; Glow is recording it', at: new Date().toISOString() };
  }
  await logLine(`exit done; Glow is sending what is left at the fee address and recording it` +
    (problems.length ? ` | PROBLEM: ${problems.join('; ')}` : ''));
}

/** The exit gone from the tracker: finished, its money on-chain and back in the wallet. */
async function visitFinished(glow: GlowApp, s: WatchState, problems: string[]): Promise<void> {
  const { archive } = await storedExit(glow.page);
  const done = archive
    .filter((exit) => exit.destination === s.destination)
    .sort((a, b) => b.completedAt - a.completedAt)[0];
  if (!done || archive.length <= s.archivedBefore) {
    problems.push('Glow has no exit under way and no record of this one finishing');
    s.nextCheck = Date.now() + 30 * MINUTE;
    await logLine(`PROBLEM: ${problems.at(-1)}`);
    return;
  }

  // On-chain: the transactions Glow lists paid the destination what it says was delivered.
  const txids = done.txids ?? [done.id];
  const paid = await Promise.all(txids.map((txid) => paidTo(txid, s.destination)));
  const paidSat = paid.reduce<number>((sum, sat) => sum + (sat ?? 0), 0);
  if (paid.includes(null) || paidSat < done.deliveredSat) {
    problems.push(`the chain does not show ₿${done.deliveredSat} paid to the destination by ${txids.length} transaction(s)`);
  }

  // In Glow: the finished exit in the activity list, its details adding up.
  await expect(glow.exit.finishedRow.first()).toBeVisible({ timeout: MINUTE });
  problems.push(...(await finishedExitProblems(glow, done)));

  // Back in the wallet: the destination is its own address, so the sweep
  // arrives as a deposit. It can take a few visits to be seen and taken in.
  let arrived = false;
  for (const txid of txids) arrived ||= await depositShown(glow, txid);
  if (!arrived && !problems.length) {
    s.landingChecks += 1;
    if (s.landingChecks >= 3) {
      problems.push('the exit landed on-chain but has not shown up in the wallet in three checks');
    } else {
      s.nextCheck = Date.now() + 10 * MINUTE;
      s.outcome = { kind: 'progress', message: 'landed on-chain; waiting for it to show in the wallet', at: new Date().toISOString() };
      await logLine(`exit finished on-chain (₿${done.deliveredSat}); waiting for the deposit to show in the wallet`);
      return;
    }
  }

  if (problems.length) {
    s.nextCheck = Date.now() + 30 * MINUTE;
    await logLine(`exit finished | PROBLEM: ${problems.join('; ')}`);
    return;
  }
  s.outcome = { kind: 'finished', message: `Exit finished: ₿${done.deliveredSat} delivered`, at: new Date().toISOString() };
  await logLine(`exit finished: ₿${done.deliveredSat} delivered, back in the wallet as a deposit | I24 passed`);
}

/**
 * Whether one of the latest payments is the deposit the sweep made. The exit's
 * own row has a test id of its own, so these rows are payments only; the
 * deposit is listed as "BTC Transfer" like the exit.
 */
async function depositShown(glow: GlowApp, txid: string): Promise<boolean> {
  const rows = glow.wallet.transactions;
  const count = Math.min(await rows.count(), 6);
  for (let i = 0; i < count; i++) {
    await rows.nth(i).click();
    const sheet = topSheet(glow.page);
    await sheet.getByText('Date & Time', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => {});
    // The transaction id stays folded under its label until tapped.
    const fold = sheet.getByRole('button', { name: 'Transaction ID' });
    if (await fold.isVisible().catch(() => false)) {
      await fold.click();
      await sheet.locator('code').first().waitFor({ timeout: 10_000 }).catch(() => {});
    }
    const text = await sheet.innerText({ timeout: 30_000 }).catch(() => '');
    await glow.closeSheet();
    if (text.includes(txid)) return true;
  }
  return false;
}

import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { TIMEOUTS } from '../constants/timeouts';
import { mempoolTxids, mineBlocks, newAddress, sendSats, tipHeight } from '../utils/bitcoind';
import { waitFor } from '../utils/esplora';
import { openUnilateralExit, openWallet, storedPlan } from '../utils/exitWizard';
import { freshMnemonic, fundTestWallet } from '../utils/fund';
import { amountUnder, exitLeaf, expectAfterSync, renewedLeaf, setOperators, storedPending } from '../utils/recoverable';

/**
 * Case 1, "Operators down when the watchtower moves the leaf", as the guide
 * words it after the fix: every request the page makes, every log line Glow and
 * the SDK write, and Glow's saved exit after each block. Log for Erdem.
 */
const FULL = '../results/case-1-checks-full.log';
const UPDATE_CARD = 'Some of your funds were moved on-chain to keep them safe.';
const DOWN_BLOCKS = 10;
const UP_WITHIN = 6;
const UP_MAX = 12;
const GAP = 10_000;
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
const full = (line: string) => appendFileSync(FULL, `${at()}  ${line}\n`);
const say = (line: string) => {
  full(line);
  console.log(`${at()}  ${line}`);
};

const STATIC = /\/(src|node_modules|@vite|@fs|@id)\/|\.(css|svg|png|woff2?|wasm|ico|js)(\?|$)/;
const short = (url: string) => url.slice(0, 400);

function record(page: Page, tag: string) {
  page.on('requestfinished', async req => {
    if (!STATIC.test(req.url())) full(`${tag} REQ  ${req.method()} ${short(req.url())} -> ${(await req.response())?.status() ?? '?'}`);
  });
  page.on('requestfailed', req => {
    if (!STATIC.test(req.url())) full(`${tag} REQ  ${req.method()} ${short(req.url())} -> FAILED ${req.failure()?.errorText ?? ''}`);
  });
  page.on('console', msg => full(`${tag} LOG  ${msg.type()}: ${msg.text().slice(0, 6000)}`));
  page.on('pageerror', e => say(`${tag} PAGE ERROR ${e.message}`));
}

type Plan = NonNullable<Awaited<ReturnType<typeof storedPlan>>>;
const describe = (plan: Plan | null) => {
  if (!plan) return 'no exit saved';
  const p = plan as Plan & Record<string, unknown>;
  const ids = (list: { leafId: string; valueSats?: number }[] | undefined) =>
    (list ?? []).map(l => `${l.leafId}${l.valueSats !== undefined ? `:${l.valueSats}` : ''}`).join(' ') || '-';
  return [
    `status ${JSON.stringify(p.status)}`,
    `exit leaves ${ids(plan.exit.leaves)}`,
    `named ${ids(p.namedLeaves as never)}`,
    `dropped ${ids(p.droppedLeaves as never)}`,
    `stoppedSince ${JSON.stringify(p.stoppedSince ?? null)}`,
    `rebuildFailingSince ${p.rebuildFailingSince ?? '-'}`,
    `failed ${JSON.stringify(plan.exit.failed ?? [])}`,
    `transactions ${plan.exit.transactions.map(t => `${t.kind}:${(t as { nodeId?: string }).nodeId ?? '-'}:${t.txid}:${t.status.type}`).join(' ')}`,
  ].join(' | ');
};
const rows = async (page: Page) => {
  const text = async (id: string) => (await page.getByTestId(id).first().innerText().catch(() => '-')).replace(/\n+/g, ' / ');
  return `exit row [${await text('unilateral-exit-entry')}] recoverable row [${await text('recoverable-funds-entry')}]`;
};
const operatorsAnswer = () => {
  try {
    execFileSync('curl', ['-s', '-m', '3', '-o', '/dev/null', 'http://localhost:8080/']);
    return 'STILL ANSWER';
  } catch {
    return 'refuse';
  }
};

const amountOf = (row: string) => row.match(/₿[\d\s  ]*\d/)?.[0].replace(/[\s  ]/g, ' ') ?? '-';
const cosignedFor = (plan: Plan | null, leaf: string) =>
  plan?.exit.transactions.find(t => t.kind === 'cooperative' && (t as { nodeId?: string }).nodeId === leaf);

test('I26 Case 1: operators down when the watchtower moves the leaf', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  writeFileSync(FULL, '');
  record(page, 'A');
  say('-------- SETUP');
  const mnemonic = freshMnemonic();
  const destination = await newAddress('probe-1');
  await fundTestWallet(mnemonic, 200_000, 2);
  const leaf = await renewedLeaf(mnemonic, 200_000, 2);
  say(`SETUP    funded 2 x ₿200 000 and a renewed leaf ${leaf}`);
  await openWallet(page, mnemonic);
  await expectAfterSync(page, page.getByTestId('wallet-balance'), '600 000');
  await openUnilateralExit(page);
  await page.getByTestId('unilateral-exit-start').click();
  await page.getByPlaceholder('bc1q...').fill(destination);
  await page.getByTestId('unilateral-exit-destination-continue').click();
  await page.getByText('Slow', { exact: true }).click({ timeout: 60_000 });
  const parent = await exitLeaf('parent-exit', leaf);
  say(`SETUP    parent-exit: leaf ${parent.status}`);
  await page.getByTestId('unilateral-exit-get-quote').click();
  await page.getByTestId('unilateral-exit-quote-continue').click({ timeout: TIMEOUTS.BALANCE_SYNC });
  const fee = await amountUnder(page, 'Send from another wallet');
  await sendSats((await storedPending(page))!.fundingAddress, fee);
  await mineBlocks(1);
  await page.getByTestId('unilateral-exit-start-exit').click({ timeout: TIMEOUTS.BALANCE_SYNC });
  await expect(page.getByTestId('unilateral-exit-tracker')).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
  const built = await storedPlan(page);
  say(`EXIT     started, exit fee ${fee}: ${describe(built)}`);
  say(`EXIT     leaf in the exit: ${built!.exit.leaves.some(l => l.leafId === leaf)}`);
  full(`PLAN     ${JSON.stringify(built)}`);
  const fanOut = built!.exit.transactions.find(t => t.kind === 'fanOut');
  if (fanOut) await waitFor(mempoolTxids, txids => txids.includes(fanOut.txid), { timeoutMs: 60_000, what: 'the fan-out' });
  say(`EXIT     fan-out ${fanOut ? `${fanOut.txid} in the mempool` : 'none in this exit'}`);

  say('-------- GLOW CLOSED');
  const context = page.context();
  await page.close();
  say('-------- OPERATORS DOWN');
  await setOperators('down');
  await new Promise(r => setTimeout(r, 5_000));
  say(`CHECK    from this machine the operators ${operatorsAnswer()}`);
  const tower = await exitLeaf('watchtower-exit', leaf);
  say(`SETUP    watchtower-exit: leaf ${tower.status}; ${JSON.stringify(tower)}`);
  say(`CHAIN    tip ${await tipHeight()}, mempool ${JSON.stringify(await mempoolTxids())}`);

  say('-------- GLOW REOPENED (operators still down)');
  const glow = await context.newPage();
  record(glow, 'B');
  await openWallet(glow, mnemonic);
  const fromPage = await glow.evaluate(() =>
    fetch('http://localhost:8080/', { cache: 'no-store' }).then(r => `answer ${r.status}`).catch(() => 'refuse'),
  );
  say(`CHECK    from Glow's page the operators ${fromPage}`);
  await expect(glow.getByTestId('unilateral-exit-entry')).toBeVisible({ timeout: TIMEOUTS.BALANCE_SYNC });
  await glow.waitForTimeout(GAP);
  const opened = await rows(glow);
  const startAmount = amountOf(opened);
  say(`REOPEN   ${opened}`);
  say(`         ${describe(await storedPlan(glow))}`);

  const card = async () =>
    (await glow.getByText(UPDATE_CARD).count()) + (await glow.getByTestId('unilateral-exit-entry').filter({ hasText: 'Update needed' }).count()) > 0;
  const recoverableShown = async () => (await glow.getByTestId('recoverable-funds-entry').count()) > 0;
  const downProblems: string[] = [];
  let everRecoverable = false;
  let everCard = false;
  for (let i = 1; i <= DOWN_BLOCKS; i++) {
    await mineBlocks(1);
    await glow.waitForTimeout(GAP);
    const now = await rows(glow);
    const plan = await storedPlan(glow);
    say(`DOWN +${String(i).padStart(2)} tip ${await tipHeight()} ${now}`);
    say(`         ${describe(plan)}`);
    full(`PLAN     ${JSON.stringify(plan)}`);
    full(`CHAIN    mempool ${JSON.stringify(await mempoolTxids())}`);
    const carded = await card();
    const recoverable = await recoverableShown();
    everCard ||= carded;
    everRecoverable ||= recoverable;
    const amount = amountOf(now);
    const dropped = ((plan as Record<string, unknown> | null)?.droppedLeaves as { leafId: string }[] | undefined)?.some(l => l.leafId === leaf);
    if (carded) downProblems.push(`+${i} card shown`);
    if (!now.includes('Transactions in progress')) downProblems.push(`+${i} row not "Transactions in progress"`);
    if (amount !== startAmount) downProblems.push(`+${i} amount ${amount} (was ${startAmount})`);
    if (dropped) downProblems.push(`+${i} leaf dropped`);
    if (recoverable) downProblems.push(`+${i} Recoverable Funds row shown`);
  }
  await glow.screenshot({ path: '../results/case-1-operators-down.png' });
  say(
    `CHECK 1  operators down, ${DOWN_BLOCKS} blocks: no card, row "Transactions in progress" keeps ${startAmount}: ` +
      (downProblems.length ? `FAIL (${downProblems.join('; ')})` : 'PASS'),
  );

  say('-------- OPERATORS UP');
  await setOperators('up');
  await new Promise(r => setTimeout(r, 5_000));
  say(`CHECK    from this machine the operators ${operatorsAnswer()}`);
  let backAt = 0;
  for (let i = 1; i <= UP_MAX && (!backAt || i <= backAt + 2); i++) {
    await mineBlocks(1);
    await glow.waitForTimeout(GAP);
    const now = await rows(glow);
    const plan = await storedPlan(glow);
    const cosigned = cosignedFor(plan, leaf);
    say(`UP   +${String(i).padStart(2)} tip ${await tipHeight()} ${now}`);
    say(`         ${describe(plan)}`);
    say(`         leaf co-signed inside the exit: ${cosigned ? `yes, ${cosigned.txid} ${cosigned.status.type}` : 'no'}`);
    full(`PLAN     ${JSON.stringify(plan)}`);
    full(`CHAIN    mempool ${JSON.stringify(await mempoolTxids())}`);
    everCard ||= await card();
    everRecoverable ||= await recoverableShown();
    if (cosigned && !backAt) {
      backAt = i;
      await glow.screenshot({ path: '../results/case-1-came-back.png' });
    }
  }
  await glow.screenshot({ path: '../results/case-1-operators-up.png' });
  const upOk = backAt > 0 && backAt <= UP_WITHIN && !everRecoverable;
  say(
    `CHECK 2  operators back: the leaf comes back co-signed inside the exit within ${UP_WITHIN} blocks, never as Recoverable Funds: ` +
      `${upOk ? 'PASS' : 'FAIL'} (came back ${backAt ? `at block +${backAt}` : `not in ${UP_MAX} blocks`}; Recoverable Funds row ${everRecoverable ? 'SHOWN' : 'never shown'}; card ${everCard ? 'SHOWN' : 'never shown'})`,
  );
  say('-------- END');
  expect(downProblems, 'operators down: no card, nothing dropped, the row keeps its amount').toEqual([]);
  expect(upOk, 'operators back: the leaf comes back co-signed inside the exit, never as Recoverable Funds').toBe(true);
});

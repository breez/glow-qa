import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { TIMEOUTS } from '../constants/timeouts';
import { mempoolTxids, mineBlocks, newAddress, sendSats } from '../utils/bitcoind';
import { indexerTip, waitFor } from '../utils/esplora';
import { storedPlan } from '../utils/exitWizard';
import { freshMnemonic } from '../utils/fund';
import { amountUnder, giveRecoverableFunds, quoteRecovery, storedPending } from '../utils/recoverable';

/**
 * Case 2c, chain indexer down at the start, with the indexer confirmed gone
 * before the tap. Everything the page requests and logs goes to FULL; the
 * console gets the steps, the checks and Glow's warnings and errors.
 */
const FULL = '../results/probe-2c-full.log';
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
const full = (line: string) => appendFileSync(FULL, `${at()}  ${line}\n`);
const say = (line: string) => {
  full(line);
  console.log(`${at()}  ${line}`);
};

const outage = (state: 'down' | 'up') => execFileSync('node', ['local-regtest/outage.mjs', 'indexer', state], { stdio: 'ignore' });
const hostReaches = (): boolean => {
  try {
    execFileSync('curl', ['-s', '-m', '3', '-o', '/dev/null', '-w', '%{http_code}', 'http://localhost:3002/blocks/tip/height']);
    return true;
  } catch {
    return false;
  }
};
const pageReaches = (page: Page): Promise<string> =>
  page.evaluate(() =>
    fetch('http://localhost:3002/blocks/tip/height', { cache: 'no-store' })
      .then(r => `answered ${r.status}`)
      .catch(e => `refused (${e instanceof Error ? e.message : e})`),
  );

const STATIC = /\/(src|node_modules|@vite|@fs|@id)\/|\.(css|svg|png|woff2?|wasm|ico|js)(\?|$)/;
const short = (url: string) => url.replace(/[0-9a-f]{64}/g, '<txid>').replace(/bcrt1[0-9a-z]{20,}/g, '<addr>').slice(0, 140);

function record(page: Page) {
  page.on('requestfinished', async req => {
    if (STATIC.test(req.url())) return;
    full(`REQ  ${req.method()} ${short(req.url())} -> ${(await req.response())?.status() ?? '?'}`);
  });
  page.on('requestfailed', req => {
    if (STATIC.test(req.url())) return;
    full(`REQ  ${req.method()} ${short(req.url())} -> FAILED ${req.failure()?.errorText ?? ''}`);
  });
  page.on('console', msg => {
    const text = msg.text();
    full(`LOG  ${msg.type()}: ${text.slice(0, 400)}`);
    if ((msg.type() === 'warning' || msg.type() === 'error') && !/subscribe to server events|Flashnet|LNURL|Lightning address/.test(text)) {
      console.log(`${at()}  GLOW ${msg.type()}: ${text.slice(0, 200)}`);
    }
  });
  page.on('pageerror', e => say(`PAGE ERROR ${e.message}`));
}

const planLine = (plan: Awaited<ReturnType<typeof storedPlan>>) =>
  plan ? `status ${JSON.stringify(plan.status)}; transactions ${plan.exit.transactions.map(t => `${t.kind}:${t.status.type}`).join(' ')}` : 'none saved';

test('I29 Case 2c: chain indexer down at the start', async ({ page }) => {
  writeFileSync(FULL, '');
  record(page);
  say('-------- SETUP');
  const mnemonic = freshMnemonic();
  await giveRecoverableFunds(page, mnemonic, ['exit-fee']);
  const destination = await newAddress('probe-2c');
  await quoteRecovery(page, destination);
  await page.getByTestId('unilateral-exit-quote-continue').click({ timeout: TIMEOUTS.BALANCE_SYNC });
  const fee = await amountUnder(page, 'Send from another wallet');
  await sendSats((await storedPending(page))!.fundingAddress, fee);
  await mineBlocks(1);
  const start = page.getByTestId('unilateral-exit-start-exit');
  await expect(start).toHaveText('Recover Funds', { timeout: TIMEOUTS.BALANCE_SYNC });
  const before = new Set(await mempoolTxids());
  say(`SETUP    fee ₿${fee} paid and confirmed; button reads "Recover Funds"; node mempool holds ${before.size}`);

  say('-------- INDEXER DOWN');
  outage('down');
  await page.waitForTimeout(5_000);
  const host = hostReaches();
  const fromPage = await pageReaches(page);
  say(`CHECK    from the laptop the indexer ${host ? 'STILL ANSWERS' : 'refuses'}; from Glow's page it ${fromPage}`);
  expect(host, 'the indexer is gone before the tap').toBe(false);
  expect(fromPage, 'Glow cannot reach the indexer before the tap').toMatch(/^refused/);

  say('-------- TAP Recover Funds');
  await start.click();
  const skipped = page.getByText('Nothing can be recovered right now');
  const failed = page.getByText('Could not start the recovery');
  const tracker = page.getByTestId('unilateral-exit-tracker');
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(5_000);
    const screen = (await skipped.isVisible())
      ? '"Nothing can be recovered right now"'
      : (await failed.isVisible())
        ? '"Could not start the recovery"'
        : (await tracker.isVisible())
          ? 'TRACKER (recovery started)'
          : 'other';
    const fresh = (await mempoolTxids()).filter(txid => !before.has(txid));
    say(`STATE    screen ${screen}; Recover Funds button ${(await start.isVisible()) ? 'shown' : 'gone'}; new transactions in the node's mempool ${fresh.length}`);
  }
  const downFresh = (await mempoolTxids()).filter(txid => !before.has(txid));
  const downOk = (await skipped.isVisible()) && (await start.isVisible()) && downFresh.length === 0;
  say(`PLAN     ${planLine(await storedPlan(page))}`);
  await page.screenshot({ path: '../results/probe-2c-indexer-down.png' });

  say('-------- INDEXER UP');
  outage('up');
  await waitFor(() => indexerTip().catch(() => -1), tip => tip > 0, { timeoutMs: 120_000, everyMs: 2_000, what: 'the indexer' });
  say('CHECK    indexer answers again');
  await page.waitForTimeout(10_000);
  say('-------- TAP Recover Funds again');
  await start.click();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(10_000);
    const fresh = (await mempoolTxids()).filter(txid => !before.has(txid));
    say(`STATE    tracker ${(await tracker.isVisible()) ? 'shown (recovery started)' : 'not shown'}; "Nothing can be recovered" ${(await skipped.isVisible()) ? 'shown' : 'gone'}; new transactions in the node's mempool ${fresh.length}`);
  }
  say(`PLAN     ${planLine(await storedPlan(page))}`);
  await page.screenshot({ path: '../results/probe-2c-indexer-up.png' });
  say('-------- END');
  expect(downOk, 'indexer down: "Nothing can be recovered right now", the button kept, nothing sent').toBe(true);
  await expect(tracker, 'indexer back: the recovery starts').toBeVisible();
});

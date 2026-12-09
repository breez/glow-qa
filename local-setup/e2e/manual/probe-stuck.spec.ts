import { appendFileSync, writeFileSync } from 'node:fs';
import { test, expect, devices, type Page } from '@playwright/test';
import { TIMEOUTS } from '../constants/timeouts';
import { addressBalanceSats, mineBlocks, newAddress, sendSats } from '../utils/bitcoind';
import { indexerTip } from '../utils/esplora';
import { openWallet } from '../utils/exitWizard';
import { freshMnemonic } from '../utils/fund';
import {
  amountUnder,
  exitLeaf,
  expectAfterSync,
  fakeFeeRates,
  mineToFinish,
  openFinishedDetails,
  renewedLeaf,
  resync,
  sat,
  storedPending,
} from '../utils/recoverable';

/**
 * The stuck-funds fix (spark-sdk #1249): a leaf renewed at a zero timelock has
 * no direct refund, so once the watchtower confirms its own direct tx only a
 * recovery the operators co-sign can move it. Before the fix Glow hid it as
 * "can't be recovered".
 *
 * S: the plain case. One leaf, the watchtower takes it, the user recovers it.
 * R: the sequence reported on 2026-10-20. A and B parents on-chain 38 blocks
 *    apart, both reviewed at 20 sat/vB, exit fee paid, the watchtower takes A,
 *    then Recover Funds. A must not be lost.
 */
const RATE = 20;
const RESULTS = '../results';
const LOG = `${RESULTS}/probe-stuck-full.log`;
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s`;
const say = (line: string) => {
  appendFileSync(LOG, `${at()}  ${line}\n`);
  console.log(`${at()}  ${line}`);
};
const STATIC = /\/(src|node_modules|@vite|@fs|@id)\/|\.(css|svg|png|woff2?|wasm|ico|js)(\?|$)/;
const short = (url: string) => url.replace(/[0-9a-f]{64}/g, '<txid>').replace(/bcrt1[0-9a-z]{20,}/g, '<addr>').slice(0, 140);
function record(page: Page, w: string) {
  const full = (line: string) => appendFileSync(LOG, `${at()}  ${w} ${line}\n`);
  page.on('requestfinished', async req => {
    if (!STATIC.test(req.url())) full(`REQ ${req.method()} ${short(req.url())} -> ${(await req.response())?.status() ?? '?'}`);
  });
  page.on('requestfailed', req => {
    if (!STATIC.test(req.url())) full(`REQ ${req.method()} ${short(req.url())} -> FAILED ${req.failure()?.errorText ?? ''}`);
  });
  page.on('console', msg => full(`LOG ${msg.type()}: ${msg.text()}`));
  page.on('pageerror', e => say(`${w} PAGE ERROR ${e.message}`));
}

type Q = { leaves: { leafId: string }[]; skipped: { leafId: string; reason: { type: string } }[]; totalFeeSats: number; recoverableValueSats: number };
const quote = (page: Page, leafIds: string[], destination: string): Promise<Q> =>
  page.evaluate(
    async ([ids, dest, rate]) => {
      const state = await import('/src/features/unilateral-exit/engine/state.ts');
      return (await state.sdk!.prepareRecoverFunds({
        feeRateSatPerVbyte: rate,
        fundingKind: { type: 'p2wpkh' },
        destination: dest,
        selection: { type: 'specific', leafIds: ids },
      })) as unknown as Q;
    },
    [leafIds, destination, RATE] as const,
  );
const qline = (q: Q) =>
  `leaves ${q.leaves.length}, skipped ${JSON.stringify(q.skipped.map(s => s.reason.type))}, value ${q.recoverableValueSats}, fees ${q.totalFeeSats}`;
const sdkSays = async (page: Page, w: string, label: string, ids: string[], dest: string) =>
  say(`${w}  SDK ${label}: ${await quote(page, ids, dest).then(qline, e => `ERROR ${String(e).slice(0, 300)}`)}`);
const screen = async (page: Page) => (await page.locator('body').innerText()).replace(/\n+/g, ' | ').slice(-420);
const rows = async (page: Page) =>
  (await page.locator('[data-testid="recoverable-funds-entry"], [data-testid="unilateral-exit-entry"], [data-testid="recovery-entry"], [data-testid="unilateral-exit-complete"]').allInnerTexts())
    .map(r => r.replace(/\n+/g, ' / '))
    .join(' || ') || '-';

const nothingNow = (page: Page) => page.getByText('Nothing can be recovered right now');
const nothingLeft = (page: Page) => page.getByText('Nothing left to recover');

/** Mines one block every 10 s, so Glow and the indexer keep up. */
async function mineSlowly(blocks: number) {
  for (let i = 0; i < blocks; i++) {
    await mineBlocks(1);
    await new Promise(r => setTimeout(r, 10_000));
  }
}

/**
 * Recovers what the Recoverable Funds row offers, whichever way Glow takes:
 * co-signed (goes out at once) or with an exit fee. Returns false when Glow
 * says there is nothing it can recover.
 */
async function recoverOffered(page: Page, w: string, dest: string): Promise<boolean> {
  const entry = page.getByTestId('recoverable-funds-entry');
  for (let attempt = 1; attempt <= 3; attempt++) {
    await expect(entry).toBeVisible({ timeout: 180_000 });
    say(`${w}  row offered: ${(await entry.innerText()).replace(/\n+/g, ' / ')} at ${await indexerTip()}`);
    await entry.click();
    await page.getByPlaceholder('bc1q...').fill(dest);
    await page.getByTestId('unilateral-exit-destination-continue').click();
    await page.getByText('Slow', { exact: true }).click({ timeout: 60_000 });
    await page.getByTestId('unilateral-exit-get-quote').click();
    const review = page.getByTestId('unilateral-exit-quote-continue');
    await expect(review.or(nothingNow(page)).or(nothingLeft(page)).first()).toBeVisible({ timeout: TIMEOUTS.BALANCE_SYNC });
    say(`${w}  quote (#${attempt}): ${await screen(page)}`);
    if (await nothingLeft(page).isVisible()) {
      await page.screenshot({ path: `${RESULTS}/probe-stuck-${w}-nothing-left.png` });
      return false;
    }
    if (await nothingNow(page).isVisible()) {
      say(`${w}  "Nothing can be recovered right now": mining 7 blocks, one every 10 s, then again`);
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await mineSlowly(7);
      continue;
    }
    say(`${w}  review button reads "${await review.innerText()}"`);
    await review.click();
    const sent = page.getByRole('heading', { name: 'Funds sent' });
    const asks = page.getByText('Send from another wallet', { exact: true });
    await expect(sent.or(asks).first()).toBeVisible({ timeout: TIMEOUTS.PAYMENT });
    if (await sent.isVisible()) {
      say(`${w}  co-signed: "Funds sent" | ${await screen(page)}`);
      await page.getByTestId('unilateral-exit-sent-done').click();
      await mineBlocks(1);
      await expect(page.getByTestId('unilateral-exit-complete').first()).toBeVisible({ timeout: TIMEOUTS.BALANCE_SYNC });
    } else {
      const fee = await amountUnder(page, 'Send from another wallet');
      const pending = await storedPending(page);
      say(`${w}  needs an exit fee: ₿${fee} to the fee address; paying it`);
      await sendSats(pending!.fundingAddress, fee);
      await mineBlocks(1);
      const start = page.getByTestId('unilateral-exit-start-exit');
      await expect(start).toHaveText('Recover Funds', { timeout: TIMEOUTS.BALANCE_SYNC });
      await start.click();
      await expect(page.getByTestId('unilateral-exit-tracker')).toBeVisible({ timeout: 90_000 });
      say(`${w}  recovery started: ${await screen(page)}`);
      await mineToFinish(page);
    }
    say(`${w}  landed at ${await indexerTip()}; destination holds ₿${await addressBalanceSats(dest)}`);
    return true;
  }
  return false;
}

test('I28 Case 2b: funds the watchtower took by the leaf\'s own transaction come out (SDK #1249)', async ({ browser }, info) => {
  test.setTimeout(90 * 60_000);
  const baseURL = info.project.use.baseURL;
  writeFileSync(LOG, '');

  say('======== S: one leaf, the watchtower takes it, the user recovers it');
  const s = freshMnemonic();
  const A = await renewedLeaf(s, 150_000, 1);
  const sctx = await browser.newContext({ ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 }, baseURL });
  const sp = await sctx.newPage();
  record(sp, 'S');
  await fakeFeeRates(sp, RATE);
  await openWallet(sp, s, { devMode: false });
  const report = await exitLeaf('watchtower-exit', A);
  say(`S  watchtower took A at ${await indexerTip()}: ${JSON.stringify(report)}`);
  const sDest = await newAddress('probe-stuck-s');
  await resync(sp);
  await sp.waitForTimeout(15_000);
  say(`S  rows: ${await rows(sp)}`);
  await sdkSays(sp, 'S', 'A', [A], sDest);
  const sOk = await recoverOffered(sp, 'S', sDest);
  const sGot = await addressBalanceSats(sDest);
  say(`S  rows: ${await rows(sp)}`);
  if (sOk) say(`S  details: ${(await (await openFinishedDetails(sp)).innerText()).replace(/\n+/g, ' | ')}`);
  await sp.screenshot({ path: `${RESULTS}/probe-stuck-S-end.png` });
  await sdkSays(sp, 'S', 'A after', [A], sDest);
  say(`CHECK S  A recovered: ${sOk && sGot > 0 ? `YES, ₿${sGot} to the destination` : 'NO'}`);
  await sctx.close();

  say('======== R: the sequence reported on 2026-10-20');
  const r = freshMnemonic();
  const RA = await renewedLeaf(r, 150_000, 1);
  const RB = await renewedLeaf(r, 50_000, 1);
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 }, baseURL });
  const page = await ctx.newPage();
  record(page, 'R');
  await fakeFeeRates(page, RATE);
  await openWallet(page, r, { devMode: false });
  await exitLeaf('parent-exit', RA);
  say(`R  A (₿150 000) parent on-chain at ${await indexerTip()}; the watchtower takes it 50 blocks on`);
  await mineBlocks(38);
  await exitLeaf('parent-exit', RB);
  say(`R  B (₿50 000) parent on-chain at ${await indexerTip()}`);
  await expectAfterSync(page, page.getByTestId('recoverable-funds-entry'), sat(200_000));
  const dest = await newAddress('probe-stuck-r');

  say('-------- R  review both at 20 sat/vB and pay the exit fee');
  await page.getByTestId('recoverable-funds-entry').click();
  await page.getByPlaceholder('bc1q...').fill(dest);
  await page.getByTestId('unilateral-exit-destination-continue').click();
  await page.getByText('Slow', { exact: true }).click({ timeout: 60_000 });
  await page.getByTestId('unilateral-exit-get-quote').click();
  await expect(page.getByTestId('unilateral-exit-quote-continue')).toBeVisible({ timeout: TIMEOUTS.BALANCE_SYNC });
  say(`R  review: ${await screen(page)}`);
  await page.getByTestId('unilateral-exit-quote-continue').click();
  const fee = await amountUnder(page, 'Send from another wallet');
  const pending = await storedPending(page);
  await sendSats(pending!.fundingAddress, fee);
  await mineBlocks(1);
  const start = page.getByTestId('unilateral-exit-start-exit');
  await expect(start).toHaveText('Recover Funds', { timeout: TIMEOUTS.BALANCE_SYNC });
  say(`R  exit fee ₿${fee} confirmed at ${await indexerTip()}`);

  say('-------- R  the watchtower takes A, then Recover Funds');
  say(`R  watchtower took A at ${await indexerTip()}: ${JSON.stringify(await exitLeaf('watchtower-exit', RA))}`);
  await page.waitForTimeout(10_000);
  await sdkSays(page, 'R', 'A', [RA], dest);
  let started = false;
  for (let tap = 1; tap <= 3 && !started; tap++) {
    await start.click();
    const tracker = page.getByTestId('unilateral-exit-tracker');
    const notWorth = page.getByText('Nothing is worth recovering right now');
    await expect(tracker.or(nothingNow(page)).or(notWorth).first()).toBeVisible({ timeout: 90_000 });
    say(`R  tap #${tap} at ${await indexerTip()}: ${await screen(page)}`);
    started = await tracker.isVisible();
    if (!started && (await nothingNow(page).isVisible())) await mineSlowly(7);
    else if (!started) break;
  }
  say(`R  rows: ${await rows(page)}`);
  if (started) {
    await mineToFinish(page).catch(e => say(`R  mining to the end stopped: ${String(e).split('\n')[0]}`));
    say(`R  recovery landed at ${await indexerTip()}; destination holds ₿${await addressBalanceSats(dest)}`);
  }
  // B alone can deliver at most ₿50 000: anything above it is A, recovered inside the same run.
  const aInside = (await addressBalanceSats(dest)) > 50_000;
  await resync(page);
  await page.waitForTimeout(15_000);
  say(`R  rows after: ${await rows(page)}`);
  await sdkSays(page, 'R', 'A after', [RA], dest);
  const destA = await newAddress('probe-stuck-r-a');
  const aOffered = await page.getByTestId('recoverable-funds-entry').isVisible();
  const aOk = !aInside && aOffered ? await recoverOffered(page, 'R', destA) : false;
  const aGot = await addressBalanceSats(destA);
  say(`R  rows at the end: ${await rows(page)}`);
  await page.screenshot({ path: `${RESULTS}/probe-stuck-R-end.png` });
  await sdkSays(page, 'R', 'A at the end', [RA], destA);
  const total = (await addressBalanceSats(dest)) + aGot;
  const aRecovered = aInside || (aOk && aGot > 0);
  say(`CHECK R  B recovered: ${started ? 'YES' : 'NO'}; A inside that recovery: ${aInside ? 'YES' : 'NO'}; A offered afterwards: ${aOffered ? 'YES' : 'NO'}; A recovered: ${aRecovered ? 'YES' : 'NO'}; both destinations ₿${total}`);
  say('======== END');
  await ctx.close();

  expect(sOk && sGot > 0, 'S: the leaf the watchtower took is recovered').toBe(true);
  expect(started && aRecovered, 'R: B is recovered, and A with it or after it').toBe(true);
});

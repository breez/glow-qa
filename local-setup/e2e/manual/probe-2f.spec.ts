import { appendFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { newAddress } from '../utils/bitcoind';
import { freshMnemonic } from '../utils/fund';
import { giveRecoverableFunds } from '../utils/recoverable';
import { indexerOff, indexerOn } from './indexer';

/**
 * Case 2f, chain indexer down at the quote, with the indexer proven off right
 * before Get Quote. Everything the page requests and logs goes to FULL.
 */
const FULL = '../results/probe-2f-full.log';
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
const full = (line: string) => appendFileSync(FULL, `${at()}  ${line}\n`);
const say = (line: string) => {
  full(line);
  console.log(`${at()}  ${line}`);
};

const STATIC = /\/(src|node_modules|@vite|@fs|@id)\/|\.(css|svg|png|woff2?|wasm|ico|js)(\?|$)/;
const short = (url: string) => url.replace(/[0-9a-f]{64}/g, '<txid>').replace(/bcrt1[0-9a-z]{20,}/g, '<addr>').slice(0, 140);

function record(page: Page) {
  page.on('requestfinished', async req => {
    if (!STATIC.test(req.url())) full(`REQ  ${req.method()} ${short(req.url())} -> ${(await req.response())?.status() ?? '?'}`);
  });
  page.on('requestfailed', req => {
    if (!STATIC.test(req.url())) full(`REQ  ${req.method()} ${short(req.url())} -> FAILED ${req.failure()?.errorText ?? ''}`);
  });
  page.on('console', msg => {
    const text = msg.text();
    full(`LOG  ${msg.type()}: ${text.slice(0, 400)}`);
    if ((msg.type() === 'warning' || msg.type() === 'error') && !/subscribe to server events|Flashnet|LNURL|Lightning address|SSP error/.test(text)) {
      console.log(`${at()}  GLOW ${msg.type()}: ${text.slice(0, 200)}`);
    }
  });
  page.on('pageerror', e => say(`PAGE ERROR ${e.message}`));
}

test('I32 Case 2f: chain indexer down at the quote', async ({ page }) => {
  writeFileSync(FULL, '');
  record(page);
  say('-------- SETUP');
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned']);
  const destination = await newAddress('probe-2f');
  await page.getByTestId('recoverable-funds-entry').click();
  await page.getByPlaceholder('bc1q...').fill(destination);
  await page.getByTestId('unilateral-exit-destination-continue').click();
  await page.getByText('Slow', { exact: true }).click({ timeout: 60_000 });
  say('SETUP    co-signed funds ₿200 000 recoverable; address entered; Slow picked');

  say('-------- INDEXER DOWN');
  say(`CHECK    ${await indexerOff(page)}`);
  say('-------- TAP Get Quote');
  await page.getByTestId('unilateral-exit-get-quote').click();
  const review = page.getByText("You'll receive");
  const nothing = page.getByText('Nothing can be recovered right now');
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(5_000);
    const screen = (await review.isVisible())
      ? `REVIEW ("You'll receive"; Recover Funds button ${(await page.getByTestId('unilateral-exit-quote-continue').isVisible()) ? 'shown' : 'not shown'})`
      : (await nothing.isVisible())
        ? '"Nothing can be recovered right now"'
        : 'other';
    say(`STATE    screen ${screen}`);
    if (await review.isVisible()) break;
  }
  await page.screenshot({ path: '../results/probe-2f-indexer-down.png' });
  const passed = await review.isVisible();
  say(`RESULT   ${passed ? 'PASS: the usual review with the indexer off' : 'FAIL: no review with the indexer off'}`);
  say('-------- INDEXER UP');
  await indexerOn();
  say('-------- END');
  expect(passed).toBe(true);
});

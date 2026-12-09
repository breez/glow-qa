import { appendFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { newAddress } from '../utils/bitcoind';
import { freshMnemonic } from '../utils/fund';
import { giveRecoverableFunds, quoteAtSlowRate, setOperators } from '../utils/recoverable';

/**
 * Case 2b, operators down before the quote, on the laptop and on the code that
 * is live (SDK e462974). Since that SDK, a leaf it can't look up without the
 * operators is skipped as `operatorsUnavailable`, which Glow reads as "try
 * again later" (quote.ts). So: operators proven cut, Get Quote → "Nothing can
 * be recovered right now", "Try again later." and no Recover Funds; operators
 * back, Get Quote again → the funds are offered. Everything the page requests
 * and logs goes to FULL.
 */
const FULL = '../results/probe-operators-down-quote-full.log';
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
  page.on('console', msg => full(`LOG  ${msg.type()}: ${msg.text().slice(0, 400)}`));
  page.on('pageerror', e => say(`PAGE ERROR ${e.message}`));
}

/** The operators' addresses as the app has them, each refusing the laptop and the page. */
async function proveOperatorsCut(page: Page): Promise<string> {
  const { signingOperators } = JSON.parse(process.env.VITE_SPARK_LOCAL_CONFIG ?? '{}') as {
    signingOperators?: { address: string }[];
  };
  const addresses = (signingOperators ?? []).map(op => op.address);
  expect(addresses.length, 'the app has operators to cut').toBeGreaterThan(0);
  await page.waitForTimeout(5_000);
  for (const address of addresses) {
    const fromLaptop = await fetch(address, { signal: AbortSignal.timeout(3_000) }).then(() => 'answered', () => 'refused');
    const fromPage = await page.evaluate(
      url => fetch(url, { signal: AbortSignal.timeout(3_000) }).then(() => 'answered', () => 'refused'),
      address,
    );
    expect(fromLaptop, `${address} from the laptop`).toBe('refused');
    expect(fromPage, `${address} from Glow's page`).toBe('refused');
  }
  return `${addresses.length} operators refuse the laptop and Glow's page`;
}

test('I28 Case 2b: operators down before the quote, then back', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  writeFileSync(FULL, '');
  record(page);
  say('-------- SETUP');
  await giveRecoverableFunds(page, freshMnemonic(), ['cosigned']);
  const destination = await newAddress('probe-operators-down-quote');
  await page.getByTestId('recoverable-funds-entry').click();
  await page.getByPlaceholder('bc1q...').fill(destination);
  await page.getByTestId('unilateral-exit-destination-continue').click();
  await expect(page.getByText('Slow', { exact: true })).toBeVisible({ timeout: 60_000 });
  say('SETUP    co-signed funds ₿200 000 recoverable; address entered; fee step shown');

  say('-------- OPERATORS DOWN');
  await setOperators('down');
  try {
    say(`CHECK    ${await proveOperatorsCut(page)}`);
    say('-------- TAP Get Quote');
    await quoteAtSlowRate(page);
    await expect(page.getByText('Nothing can be recovered right now')).toBeVisible({ timeout: 2 * 60_000 });
    await expect(page.getByText('Try again later.')).toBeVisible();
    await expect(page.getByTestId('unilateral-exit-quote-continue'), 'only a Back button').toHaveCount(0);
    say('RESULT   "Nothing can be recovered right now", "Try again later.", no Recover Funds');
    await page.screenshot({ path: '../results/probe-operators-down-quote.png' });
  } finally {
    say('-------- OPERATORS UP');
    await setOperators('up');
  }

  say('-------- Back, TAP Get Quote again');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await quoteAtSlowRate(page);
  await expect(page.getByText("You'll receive")).toBeVisible({ timeout: 2 * 60_000 });
  await expect(page.getByTestId('unilateral-exit-quote-continue')).toHaveText('Recover Funds');
  say('RESULT   operators back: the funds are offered again');
  say('-------- END');
});

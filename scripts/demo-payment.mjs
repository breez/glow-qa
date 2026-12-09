#!/usr/bin/env node
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';

/**
 * A payment, shown rather than asserted.
 *
 * Two windows side by side: the right one asks to be paid, the left one pays.
 * Slow enough to follow by eye. Nothing here is a test; it exists to see with
 * your own eyes that Lightning works on regtest.
 *
 *   node scripts/demo-payment.mjs [amount]
 */

const AMOUNT = Number(process.argv[2] ?? 5_000);
const PAUSE = 900;
const SIZE = { width: 940, height: 860 };

const env = Object.fromEntries(
  (await readFile('.env', 'utf8'))
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
);

const say = (who, what) => console.log(`  ${who.padEnd(8)} ${what}`);

async function fundedPhrase() {
  const raw = JSON.parse(await readFile('.qa-wallet.json', 'utf8').catch(() => '{}'));
  if (raw.phrase) return raw.phrase;
  const first = Object.values(raw).find((w) => w?.phrase);
  return first?.phrase ?? null;
}

async function faucet(address, sats) {
  const auth = Buffer.from(`${env.FAUCET_USERNAME}:${env.FAUCET_PASSWORD}`).toString('base64');
  const res = await fetch(env.FAUCET_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({
      query: `mutation R($address: String!, $amount_sats: Long!) {
        request_regtest_funds(input: {address: $address, amount_sats: $amount_sats}) { transaction_hash }
      }`,
      variables: { address, amount_sats: sats },
    }),
  });
  if (!res.ok) throw new Error(`faucet ${res.status}`);
}

async function window_(browser, x, caption, colour) {
  const context = await browser.newContext({
    viewport: SIZE,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', {
    windowId,
    bounds: { left: x, top: 0, width: SIZE.width + 16, height: SIZE.height + 100, windowState: 'normal' },
  });

  const label = async () =>
    page
      .evaluate(
        ([text, bg]) => {
          document.getElementById('demo-label')?.remove();
          const tag = document.createElement('div');
          tag.id = 'demo-label';
          tag.textContent = text;
          tag.style.cssText = `position:fixed;top:0;left:0;right:0;z-index:2147483647;pointer-events:none;background:${bg};color:#0a0a0f;font:700 13px/24px system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;text-align:center`;
          document.documentElement.appendChild(tag);
        },
        [caption, colour]
      )
      .catch(() => {});

  page.on('load', label);
  return { context, page, label };
}

const balance = async (page) =>
  Number((await page.getByTestId('wallet-balance').innerText().catch(() => '0')).replace(/[^\d]/g, ''));

console.log(`\nA ${AMOUNT.toLocaleString('en-US')} sat Lightning payment on regtest, in two windows.\n`);

const browser = await chromium.launch({ headless: false, slowMo: PAUSE });
const payer = await window_(browser, 0, 'Sending', '#d4a574');
const payee = await window_(browser, SIZE.width + 30, 'Receiving', '#7df3ff');

try {
  // --- the receiver ---------------------------------------------------------
  say('receiver', 'opening Glow and making a wallet');
  await payee.page.goto('https://glow-app.co/?network=regtest', { waitUntil: 'domcontentloaded' });
  await payee.page.getByTestId('create-wallet-button').click({ timeout: 60_000 });
  await payee.page.getByRole('button', { name: /i've saved my phrase/i }).click({ timeout: 60_000 });
  await payee.page.getByTestId('wallet-balance').waitFor({ timeout: 90_000 });
  await payee.label();
  say('receiver', `balance ${await balance(payee.page)} sats`);

  // --- the sender -----------------------------------------------------------
  const known = await fundedPhrase();
  await payer.page.goto('https://glow-app.co/?network=regtest', { waitUntil: 'domcontentloaded' });
  if (known) {
    say('sender', 'restoring the wallet that already has money in it');
    await payer.page.getByTestId('restore-wallet-button').click({ timeout: 60_000 });
    await payer.page.getByTestId('mnemonic-input').fill(known);
    await payer.page.getByTestId('restore-confirm-button').click();
  } else {
    say('sender', 'making a wallet');
    await payer.page.getByTestId('create-wallet-button').click({ timeout: 60_000 });
    await payer.page.getByRole('button', { name: /i've saved my phrase/i }).click({ timeout: 60_000 });
  }
  await payer.page.getByTestId('wallet-balance').waitFor({ timeout: 90_000 });
  await payer.label();

  for (let i = 0; i < 20 && (await balance(payer.page)) === 0; i++) {
    await payer.page.waitForTimeout(3_000);
  }

  if ((await balance(payer.page)) < AMOUNT + 100) {
    say('sender', 'topping up from the faucet, this takes about a minute');
    await payer.page.getByTestId('receive-button').click();
    await payer.page.getByTestId('bitcoin-tab').click();
    await payer.page.getByTestId('bitcoin-address-text').waitFor({ timeout: 60_000 });
    await payer.page.getByTestId('copy-button').first().click();
    await payer.page.waitForTimeout(1_200);
    await faucet((await payer.page.evaluate(() => navigator.clipboard.readText())).trim(), 50_000);
    await payer.page.getByRole('button', { name: 'Close' }).last().click().catch(() => {});
    for (let i = 0; i < 60 && (await balance(payer.page)) < AMOUNT + 100; i++) {
      await payer.page.waitForTimeout(5_000);
    }
  }

  const before = { payer: await balance(payer.page), payee: await balance(payee.page) };
  say('sender', `balance ${before.payer.toLocaleString('en-US')} sats`);

  // --- the invoice ----------------------------------------------------------
  console.log();
  say('receiver', `asking for ${AMOUNT.toLocaleString('en-US')} sats`);
  await payee.page.getByTestId('receive-button').click();
  await payee.page.getByTestId('show-amount-panel-button').click({ timeout: 30_000 });
  await payee.page.getByTestId('invoice-amount-input').fill(String(AMOUNT));
  await payee.page.getByTestId('generate-invoice-button').click();
  await payee.page.getByTestId('lightning-invoice-text').waitFor({ timeout: 60_000 });
  await payee.page.getByTestId('copy-button').first().click();
  await payee.page.waitForTimeout(1_200);
  const invoice = (await payee.page.evaluate(() => navigator.clipboard.readText())).trim();
  say('receiver', `invoice ${invoice.slice(0, 12)}... (${invoice.startsWith('lnbcrt') ? 'lnbcrt = Lightning on regtest' : invoice.slice(0, 4)})`);

  // --- the payment ----------------------------------------------------------
  console.log();
  say('sender', 'pasting the invoice');
  await payer.page.getByTestId('send-button').click();
  await payer.page.getByTestId('payment-input').fill(invoice);
  await payer.page.getByTestId('continue-button').click();
  await payer.page.getByTestId('send-confirm-button').waitFor({ timeout: 60_000 });
  say('sender', 'confirming');
  await payer.page.getByTestId('send-confirm-button').click();

  console.log();
  for (let i = 0; i < 40; i++) {
    await payer.page.waitForTimeout(3_000);
    const now = { payer: await balance(payer.page), payee: await balance(payee.page) };
    if (now.payee !== before.payee) {
      console.log(`  receiver ${before.payee.toLocaleString('en-US')} -> ${now.payee.toLocaleString('en-US')} sats  (+${(now.payee - before.payee).toLocaleString('en-US')})`);
      console.log(`  sender   ${before.payer.toLocaleString('en-US')} -> ${now.payer.toLocaleString('en-US')} sats  (-${(before.payer - now.payer).toLocaleString('en-US')}, including the fee)`);
      const received = now.payee - before.payee;
      const spent = before.payer - now.payer;
      console.log(`\n  ${received === AMOUNT ? 'exactly what was asked for arrived' : `WRONG AMOUNT: ${received}`}`);
      console.log(`  fee ${spent - received} sats\n`);
      break;
    }
  }

  say('', 'leaving both windows open for 30 seconds so you can look');
  await payer.page.waitForTimeout(30_000);
} finally {
  await browser.close();
}

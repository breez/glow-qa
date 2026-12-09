#!/usr/bin/env node
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';

/**
 * Where lightning addresses stop working on regtest, shown in two windows.
 *
 * The right window tries to be paid at a lightning address. The left window
 * tries to send to one. Neither half is a test; this exists so the wall can be
 * seen rather than taken on trust.
 *
 *   node scripts/demo-lnurl.mjs
 */

const PAUSE = 900;
const SIZE = { width: 940, height: 860 };

const env = Object.fromEntries(
  (await readFile('.env', 'utf8'))
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
);
void env;

const say = (who, what) => console.log(`  ${who.padEnd(9)} ${what}`);

async function fundedPhrase() {
  const raw = JSON.parse(await readFile('.qa-wallet.json', 'utf8').catch(() => '{}'));
  return raw.phrase ?? Object.values(raw).find((w) => w?.phrase)?.phrase ?? null;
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
  const label = () =>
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
  return { page, label };
}

console.log('\nLightning addresses on regtest, in two windows.\n');

const browser = await chromium.launch({ headless: false, slowMo: PAUSE });
const sender = await window_(browser, 0, 'Sending', '#d4a574');
const receiver = await window_(browser, SIZE.width + 30, 'Receiving', '#7df3ff');

const seen = [];
sender.page.on('request', (r) => {
  if (/\.well-known\/lnurlp|lnurl/i.test(r.url())) seen.push(r.url());
});

try {
  // --- the receiving half ---------------------------------------------------
  say('receiver', 'making a wallet, then asking for a lightning address');
  await receiver.page.goto('https://glow-app.co/?network=regtest', { waitUntil: 'domcontentloaded' });
  await receiver.page.getByTestId('create-wallet-button').click({ timeout: 60_000 });
  await receiver.page.getByRole('button', { name: /i've saved my phrase/i }).click({ timeout: 60_000 });
  await receiver.page.getByTestId('wallet-balance').waitFor({ timeout: 90_000 });
  await receiver.label();

  await receiver.page.getByTestId('receive-button').click();
  await receiver.page.waitForTimeout(6_000);

  const unsupported = await receiver.page
    .getByTestId('lightning-address-unsupported')
    .isVisible()
    .catch(() => false);
  const address = await receiver.page
    .getByTestId('lightning-address-text')
    .innerText()
    .catch(() => null);

  if (address) {
    say('receiver', `has a lightning address: ${address}`);
  } else {
    const message = await receiver.page
      .getByText(/not supported|unavailable/i)
      .first()
      .innerText()
      .catch(() => '(no message)');
    say('receiver', `NO lightning address. The app says: "${message}"`);
    say('', unsupported ? 'the screen marks it unsupported outright' : '');
  }

  // --- the sending half -----------------------------------------------------
  console.log();
  const phrase = await fundedPhrase();
  say('sender', 'restoring the funded wallet');
  await sender.page.goto('https://glow-app.co/?network=regtest', { waitUntil: 'domcontentloaded' });
  await sender.page.getByTestId('restore-wallet-button').click({ timeout: 60_000 });
  await sender.page.getByTestId('mnemonic-input').fill(phrase);
  await sender.page.getByTestId('restore-confirm-button').click();
  await sender.page.getByTestId('wallet-balance').waitFor({ timeout: 90_000 });
  await sender.label();

  const target = address ?? 'hello@getalby.com';
  say('sender', `pasting ${target}${address ? '' : '  (an outside address, since the receiver has none)'}`);
  await sender.page.getByTestId('send-button').click();
  await sender.page.getByTestId('payment-input').fill(target);
  await sender.page.getByTestId('continue-button').click();
  await sender.page.waitForTimeout(20_000);

  const error = await sender.page.getByTestId('send-error-banner').innerText().catch(() => null);
  const reachedAmount = await sender.page
    .getByTestId('amount-input')
    .isVisible()
    .catch(() => false);
  const reachedConfirm = await sender.page
    .getByTestId('send-confirm-button')
    .isVisible()
    .catch(() => false);

  console.log();
  say('sender', `looked the address up: ${seen.length ? seen[0].slice(0, 72) : 'no request made'}`);
  say('sender', `error shown: ${error ?? 'none'}`);
  say('sender', `asked for an amount: ${reachedAmount}`);
  say('sender', `reached a confirm button: ${reachedConfirm}`);

  console.log();
  if (!address) {
    console.log('  Wallet to wallet over a lightning address is impossible here: the');
    console.log('  receiving side has no address to give. Breez runs no LNURL server on');
    console.log('  regtest, so there is nothing for a sender to look up.');
  }
  if (!error && !reachedAmount && !reachedConfirm) {
    console.log('\n  And the sending side went quiet: it resolved the address, then showed');
    console.log('  no error and no next step. That is the finding worth reporting.');
  }

  say('', '\nleaving both windows open for 30 seconds');
  await sender.page.waitForTimeout(30_000);
} finally {
  await browser.close();
}

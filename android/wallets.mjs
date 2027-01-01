#!/usr/bin/env node
/**
 * The Android run's two wallets, on regtest (docs/android-plan.md). Wallet A is
 * the app's, restored on the emulator from its words; wallet B is this Breez
 * SDK wallet on the same machine. Both are new every run.
 *
 *   node android/wallets.mjs new <file>
 *       Makes the words of A and B into <file> (owner-only) and hides them in
 *       the log. Prints nothing else of them.
 *
 *   node android/wallets.mjs serve <file> <dir>
 *       Writes B's Bitcoin address to <dir>/b-address.txt, funds A from the
 *       faucet, has A pay B a little, then closes A and writes <dir>/ready.json
 *       (or <dir>/failed.txt). Keeps B open and answers the checks on
 *       127.0.0.1:7777 until it is stopped.
 *
 * Regtest only: B refuses mainnet destinations. The outside services the
 * checks open (LNbits, Stacker News, a public Lightning address) are reached
 * from here too, so the checks need no keys of their own.
 */
import { randomBytes, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 7777;
/** What A gets from the faucet: one deposit, enough for the run's payments. */
const FUND_SATS = 30_000;
/** What A pays B at the start, so B can pay A back in B9 whatever C39 does. */
const B_START_SATS = 3_000;
const FAUCET_URL = process.env.FAUCET_URL || 'https://api.lightspark.com/graphql/spark/rc';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 12 words from 128 random bits, as BIP39 makes them. */
function newPhrase() {
  const words = readFileSync(path.join(HERE, 'bip39-english.txt'), 'utf8').split('\n').filter(Boolean);
  if (words.length !== 2048) throw new Error('The word list is not the 2048 BIP39 words.');
  const entropy = randomBytes(16);
  const check = createHash('sha256').update(entropy).digest()[0] >> 4;
  const bits = [...entropy].map((b) => b.toString(2).padStart(8, '0')).join('') + check.toString(2).padStart(4, '0');
  return bits.match(/.{11}/g).map((b) => words[parseInt(b, 2)]).join(' ');
}

async function open(phrase, name) {
  const { connect, defaultConfig } = await import('@breeztech/breez-sdk-spark');
  const config = defaultConfig('regtest');
  config.apiKey = process.env.BREEZ_API_KEY;
  config.realTimeSyncServerUrl = undefined;
  config.maxDepositClaimFee = { type: 'fixed', amount: 5_000 };
  const storageDir = mkdtempSync(path.join(os.tmpdir(), `glow-android-${name}-`));
  const sdk = await connect({ config, seed: { type: 'mnemonic', mnemonic: phrase }, storageDir });
  return { sdk, close: async () => { await sdk.disconnect().catch(() => {}); rmSync(storageDir, { recursive: true, force: true }); } };
}

async function balance(sdk) {
  await sdk.syncWallet({}).catch(() => {});
  return (await sdk.getInfo({ ensureSynced: true })).balanceSats;
}

async function fund(address, sats) {
  if (!/^bcrt1/.test(address)) throw new Error('Not a regtest address: nothing asked of the faucet.');
  const auth = Buffer.from(`${process.env.FAUCET_USERNAME}:${process.env.FAUCET_PASSWORD}`).toString('base64');
  const res = await fetch(FAUCET_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({
      query: 'mutation R($address: String!, $amount_sats: Long!) { request_regtest_funds(input: { address: $address, amount_sats: $amount_sats }) { transaction_hash } }',
      variables: { address, amount_sats: sats },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors?.length) throw new Error(`The faucet refused: ${body.errors?.[0]?.message ?? res.status}`);
}

/** Waits for A's deposit to be claimed, claiming it by hand if its fee is over the limit. */
async function waitForDeposit(sdk, atLeast, minutes = 8) {
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    const now = await balance(sdk);
    if (now >= atLeast) return now;
    const { deposits } = await sdk.listUnclaimedDeposits({}).catch(() => ({ deposits: [] }));
    for (const d of deposits) {
      if (d.isMature && d.claimError?.type === 'maxDepositClaimFeeExceeded') {
        await sdk.claimDeposit({ txid: d.txid, vout: d.vout, maxFee: { type: 'fixed', amount: d.claimError.requiredFeeSats + 10 } }).catch(() => {});
      }
    }
    await sleep(10_000);
  }
  throw new Error(`A's deposit from the faucet did not arrive within ${minutes} minutes.`);
}

async function pay(sdk, destination, sats) {
  const prepared = await sdk.prepareSendPayment({ paymentRequest: { type: 'input', input: destination }, amount: sats ? BigInt(sats) : undefined });
  const options = prepared.paymentMethod.type === 'bitcoinAddress' ? { type: 'bitcoinAddress', confirmationSpeed: 'slow' } : undefined;
  const sent = await sdk.sendPayment({ prepareResponse: prepared, options });
  return { status: sent.payment.status, amount: Number(sent.payment.amount), fees: Number(sent.payment.fees) };
}

// The outside services, for the checks that open their links.

async function lnbitsWithdrawLink(min, max) {
  const api = async (p, { method = 'GET', token, key, body } = {}) => {
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (key) headers['x-api-key'] = key;
    const res = await fetch(`https://demo.lnbits.com${p}`, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`LNbits answered ${res.status} to ${p}`);
    return res.json();
  };
  // An empty wallet of its own, opened for this run: its links are looked up, never paid out.
  const username = `glowqaandroid${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('base64url');
  const { access_token: token } = await api('/api/v1/auth/register', { method: 'POST', body: { username, password, password_repeat: password } });
  const [wallet] = await api('/api/v1/wallets', { token });
  await api('/api/v1/extension/withdraw/enable', { method: 'PUT', token });
  const link = await api('/withdraw/api/v1/links', {
    method: 'POST',
    key: wallet.adminkey,
    body: { title: 'Glow QA Android', min_withdrawable: min, max_withdrawable: max, uses: 1, wait_time: 1, is_unique: false },
  });
  return link.lnurl;
}

/** The URL inside a bech32 LNURL: its data part, five bits a letter. */
function lnurlToUrl(code) {
  const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const s = code.toLowerCase();
  let acc = 0, bits = 0;
  const out = [];
  for (const c of s.slice(s.lastIndexOf('1') + 1, -6)) {
    acc = (acc << 5) | CH.indexOf(c);
    bits += 5;
    while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  return Buffer.from(out).toString();
}

/** A fresh Stacker News login code, as a keyauth: link. */
async function keyauthLink() {
  const res = await fetch('https://stacker.news/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'mutation { createAuth { k1 encodedUrl } }' }),
    signal: AbortSignal.timeout(30_000),
  });
  const code = (await res.json()).data.createAuth.encodedUrl;
  return 'keyauth://' + lnurlToUrl(code).split('://')[1];
}

/** A real mainnet invoice from a public Lightning address, for C81. Nothing pays it. */
async function mainnetInvoice(sats) {
  const meta = await (await fetch('https://getalby.com/.well-known/lnurlp/hello', { signal: AbortSignal.timeout(30_000) })).json();
  const sep = meta.callback.includes('?') ? '&' : '?';
  const { pr } = await (await fetch(`${meta.callback}${sep}amount=${sats * 1000}`, { signal: AbortSignal.timeout(30_000) })).json();
  if (!/^lnbc(?!rt)/.test(pr ?? '')) throw new Error('The Lightning address gave no mainnet invoice.');
  return pr;
}

async function serve(file, dir) {
  const words = JSON.parse(readFileSync(file, 'utf8'));
  const b = await open(words.b.phrase, 'b');
  const bAddress = (await b.sdk.receivePayment({ paymentMethod: { type: 'bitcoinAddress', newAddress: true } })).paymentRequest;
  writeFileSync(path.join(dir, 'b-address.txt'), bAddress);

  const routes = {
    'GET /balance': async () => ({ sats: await balance(b.sdk) }),
    'GET /address': async () => ({ address: bAddress }),
    'GET /invoice': async (q) => ({
      invoice: (await b.sdk.receivePayment({ paymentMethod: { type: 'bolt11Invoice', description: q.get('desc') || 'Glow QA Android', amountSats: Number(q.get('sats')) || undefined, expirySecs: 900 } })).paymentRequest,
    }),
    'POST /pay': async (q) => {
      const destination = q.get('to') ?? '';
      if (/^(lnbc(?!rt)|bc1)/i.test(destination)) throw new Error('A mainnet destination: nothing paid.');
      return pay(b.sdk, destination, Number(q.get('sats')) || undefined);
    },
    'GET /payments': async (q) => {
      await b.sdk.syncWallet({}).catch(() => {});
      const { payments } = await b.sdk.listPayments({ limit: Number(q.get('limit')) || 5 });
      return payments.map((p) => ({ type: p.paymentType, status: p.status, amount: Number(p.amount), description: p.details?.description ?? '' }));
    },
    // As another app hands it over: lnurlw:// and the link's own address.
    'GET /lnbits': async (q) => ({ link: 'lnurlw://' + lnurlToUrl(await lnbitsWithdrawLink(Number(q.get('min')) || 10, Number(q.get('max')) || 20)).split('://')[1] }),
    'GET /keyauth': async () => ({ link: await keyauthLink() }),
    'GET /mainnet-invoice': async (q) => ({ invoice: await mainnetInvoice(Number(q.get('sats')) || 10) }),
  };
  createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const route = routes[`${req.method} ${url.pathname}`];
    try {
      if (!route) throw new Error(`no ${req.method} ${url.pathname}`);
      const body = JSON.stringify(await route(url.searchParams));
      res.writeHead(200, { 'content-type': 'application/json' }).end(body);
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(err?.message ?? err) }));
    }
  }).listen(PORT, '127.0.0.1');

  try {
    const a = await open(words.a.phrase, 'a');
    try {
      const aAddress = (await a.sdk.receivePayment({ paymentMethod: { type: 'bitcoinAddress' } })).paymentRequest;
      await fund(aAddress, FUND_SATS);
      await waitForDeposit(a.sdk, FUND_SATS - 5_000);
      const inv = (await b.sdk.receivePayment({ paymentMethod: { type: 'bolt11Invoice', description: 'Glow QA Android: B starts', amountSats: B_START_SATS } })).paymentRequest;
      await pay(a.sdk, inv);
      let bSats = 0;
      for (let i = 0; i < 12 && bSats < B_START_SATS; i++) { await sleep(5_000); bSats = await balance(b.sdk); }
      writeFileSync(path.join(dir, 'ready.json'), JSON.stringify({ a: await balance(a.sdk), b: bSats }));
    } finally {
      await a.close();
    }
  } catch (err) {
    writeFileSync(path.join(dir, 'failed.txt'), String(err?.message ?? err));
  }
}

const [cmd, file, dir] = process.argv.slice(2);
if (cmd === 'new') {
  // The shape scripts/phrase-scan.mjs reads, so the report can be checked against both.
  const words = { a: { phrase: newPhrase() }, b: { phrase: newPhrase() } };
  writeFileSync(file, JSON.stringify(words), { mode: 0o600 });
  // GitHub hides these from the log from here on.
  if (process.env.GITHUB_ACTIONS) for (const { phrase } of Object.values(words)) console.log(`::add-mask::${phrase}`);
} else if (cmd === 'serve') {
  await serve(file, dir);
} else {
  console.log('node android/wallets.mjs new <file> | serve <file> <dir>');
  process.exit(1);
}

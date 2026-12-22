import { readFile, writeFile } from 'node:fs/promises';
import { GlowApp, type Network } from '../pages/GlowApp';
import type { Engine } from '../fixtures/phones';
import { fundAddress, MAX_FUNDING_SATS } from './faucet';

/**
 * The two wallets the money tests pay between.
 *
 * Regtest is a real chain with real operators behind it, so a wallet's balance
 * and history survive: restoring the same phrase tomorrow gets the same wallet
 * back. That means funding is a one-off rather than something every run pays
 * for, so the phrases are kept on disk and reused.
 *
 * There are two: wallet A, which always lives in Chrome, and wallet B, which
 * always lives in Safari. Payments go back and forth between them, so the money
 * stays in the pair and only fees leave it; money sent to a brand new wallet
 * would be gone with it at the end of the test.
 *
 * The two are never evened out by paying each other. A wallet that runs low
 * gets TOP_UP_SATS from the faucet instead: regtest coins cost nothing, and a
 * deposit is one step where a rebalancing payment would be a test of its own.
 *
 * One pair for the whole suite, kept until it is deliberately replaced. The
 * tests that use it run one at a time (see `pair-*` in playwright.config.ts):
 * two tests spending from the same wallet at once would each see the other's
 * payments.
 *
 * The file is gitignored and holds regtest phrases guarding worthless coins.
 * No mainnet phrase ever goes near it.
 */

/** Below this, the wallet is topped up before a test is handed it. */
export const MIN_WORKING_BALANCE = 5_000;

/** What a top-up adds: enough for many runs of small payments. */
export const TOP_UP_SATS = 100_000;

const WALLET_FILE = '.qa-wallet.json';
const FUNDING_TIMEOUT_MS = 240_000;

interface StoredWallet {
  phrase: string;
  network: Network;
  createdAt: string;
}

type WalletFile = Record<string, StoredWallet>;

/** Avoids re-reading the file for every test in a worker. */
const cached = new Map<string, StoredWallet>();

/** Where each wallet of the pair is kept: A with Chrome, B with Safari. */
export function pairKey(engine: Engine, network: Network): string {
  return `pair:${engine === 'chromium' ? 'chrome' : 'safari'}:${network}`;
}

async function readAll(): Promise<WalletFile> {
  try {
    return JSON.parse(await readFile(WALLET_FILE, 'utf8')) as WalletFile;
  } catch {
    return {};
  }
}

async function load(key: string, network: Network): Promise<string | null> {
  const known = cached.get(key);
  if (known) return known.phrase;
  const stored = (await readAll())[key];
  if (!stored?.phrase || stored.network !== network) return null;
  cached.set(key, stored);
  return stored.phrase;
}

async function save(key: string, phrase: string, network: Network): Promise<void> {
  const stored = { phrase, network, createdAt: new Date().toISOString() };
  cached.set(key, stored);
  const all = await readAll();
  all[key] = stored;
  await writeFile(WALLET_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
}

/**
 * Put money in the wallet on screen and wait for it to arrive.
 *
 * The faucet caps a single deposit, so a larger top-up is sent as several,
 * each to a fresh address and all at once. Each deposit pays a claim fee as it
 * lands, so slightly less arrives than was asked for and no test should expect
 * an exact figure.
 */
export async function topUp(glow: GlowApp, sats = TOP_UP_SATS, settled?: number): Promise<void> {
  // What the wallet held once synced. A fresh read can catch the balance at
  // zero for a moment, and the wait below would then end before the top-up
  // had landed, leaving it to land in the middle of the next test (C39 and
  // C45 once saw ₿99 802 more than they paid, 2026-10-22). The higher of the
  // two is kept: a settled reading that was still too low is raised by the
  // balance that has come in since (2026-12-16, see settledBalance).
  const before = Math.max(settled ?? 0, await glow.wallet.balanceSats());
  const deposits: Promise<string>[] = [];
  for (let left = sats; left > 0; left -= MAX_FUNDING_SATS) {
    const address = await glow.receiveAddress();
    deposits.push(fundAddress(address, Math.min(left, MAX_FUNDING_SATS)));
  }
  await Promise.all(deposits);

  const deadline = Date.now() + FUNDING_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if ((await glow.wallet.balanceSats()) >= before + sats * 0.95) return;
    await glow.page.waitForTimeout(5_000);
  }
  throw new Error(`A top-up of ${sats} sats did not arrive within ${FUNDING_TIMEOUT_MS / 1000}s`);
}

/**
 * The balance once it has loaded. It arrives a moment after the wallet does,
 * so a zero is only believed after a while. A restored wallet can also show
 * zero again for a moment after its balance has landed (regtest, 2026-10-22),
 * so the reading taken once the wallet has stopped syncing is the one kept,
 * not a second look.
 *
 * A low reading is not believed at once either. Wallet B, holding over
 * 99 000 sats, was read low and topped up three times in one run when a retry
 * or the top-up run opened it in a new Safari, and each top-up landed later:
 * in the middle of C79 and G11, and held for approval in the on-chain run, so
 * D1 found deposits left over (2026-12-16). So a reading below what a test
 * needs is read again for up to three minutes, then once more after a reopen,
 * and only then believed.
 */
async function settledBalance(glow: GlowApp): Promise<number> {
  await glow.wallet.balance.waitFor({ timeout: 90_000 });
  const read = async (ms: number): Promise<number> => {
    const deadline = Date.now() + ms;
    let sats = await glow.wallet.balanceSats();
    while (sats < MIN_WORKING_BALANCE && Date.now() < deadline) {
      await glow.page.waitForTimeout(5_000);
      sats = await glow.wallet.balanceSats();
    }
    return sats;
  };
  const sats = await read(180_000);
  if (sats >= MIN_WORKING_BALANCE) return sats;
  await glow.reopen();
  return read(90_000);
}

/**
 * Top up from the faucet if earlier tests have spent it below what one test
 * needs. Not for a wallet holding its deposits for approval (the on-chain
 * run): the faucet's deposit would be held too and never reach the balance.
 */
export async function ensureWorkingBalance(glow: GlowApp, { holdsDeposits = false } = {}): Promise<void> {
  const sats = await settledBalance(glow);
  if (sats >= MIN_WORKING_BALANCE) return;
  if (holdsDeposits) {
    console.log(`  ${sats} sats, below ${MIN_WORKING_BALANCE}: not topped up, its deposits are held for approval`);
    return;
  }
  await topUp(glow, TOP_UP_SATS, sats);
}

/**
 * Open one of the pair from its stored phrase, creating and funding it the
 * first time. Tests borrow both already open through the `fundedWallet` and
 * `fundedPeer` fixtures rather than calling this themselves.
 */
/** Where regtest's empty wallet is kept: one for both browsers, never funded. */
export const EMPTY_KEY = 'empty:regtest';

/**
 * Open regtest's empty wallet: made once, kept, and reused every run, as
 * mainnet's stored empty wallet is (2026-10-18). Only group A makes new
 * wallets. Nothing ever pays into it.
 */
export async function openEmptyWallet(glow: GlowApp): Promise<void> {
  const known = await load(EMPTY_KEY, glow.network);
  await glow.open();
  if (known) {
    await glow.restoreWallet(known);
    await glow.wallet.balance.waitFor({ timeout: 90_000 });
    return;
  }
  await glow.landing.createWallet.click();
  const phrase = await glow.generate.copiedPhrase();
  await glow.generate.confirmSaved.click();
  await glow.wallet.balance.waitFor({ timeout: 90_000 });
  await save(EMPTY_KEY, phrase, glow.network);
}

export async function openFundedWallet(glow: GlowApp, key: string, { holdsDeposits = false } = {}): Promise<void> {
  const known = await load(key, glow.network);

  if (known) {
    await glow.open();
    await glow.restoreWallet(known);
    await ensureWorkingBalance(glow, { holdsDeposits });
    return;
  }

  await glow.open();
  await glow.landing.createWallet.click();
  const phrase = await glow.generate.copiedPhrase();
  await glow.generate.confirmSaved.click();
  await glow.wallet.balance.waitFor({ timeout: 90_000 });

  await topUp(glow);
  await save(key, phrase, glow.network);
}

/** A stored regtest wallet's phrase, for a wallet kept outside the pair (the exit's). */
export const storedPhrase = load;
export const storePhrase = save;

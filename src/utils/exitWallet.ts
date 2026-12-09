import { existsSync, mkdirSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import type { Browser, BrowserContext, Download, Page } from '@playwright/test';
import { PHONES } from '../fixtures/phones';
import { GlowApp } from '../pages/GlowApp';
import { recordClipboardWrites } from './clipboard';
import { storedPhrase, storePhrase, topUp } from './funding';
import { addPasskeyDevice } from './passkey';
import { openChainContext } from './regtestChain';

/**
 * The regtest wallet the exit is carried out on (2026-10-19).
 *
 * An exit takes the whole balance and holds the wallet for days, so it can be
 * neither A nor B. One wallet, kept from run to run like the others and used
 * for nothing else, refilled from the faucet when it runs low. Its exit pays
 * the wallet's own Bitcoin address, so the money comes back to it as a
 * deposit once the exit lands.
 *
 * Glow keeps a running exit in the browser's storage, not in the wallet: its
 * plan, its fee address, its record once finished. Lose that and the exit
 * cannot be finished. So this wallet's browser storage is kept too, in
 * .qa-exit/, and every visit (the run, the start, each check) opens it again.
 *
 * Only Chrome: the chain lookups are redirected (src/utils/regtestChain.ts).
 */

export const EXIT_KEY = 'exit:regtest';
export const EXIT_DIR = '.qa-exit';
const BROWSER_FILE = `${EXIT_DIR}/browser.json`;
export const WATCH_FILE = `${EXIT_DIR}/watch.json`;
export const LOG_FILE = `${EXIT_DIR}/log.txt`;

/** Below this the wallet is refilled before an exit: enough to be worth exiting. */
const EXIT_FLOOR = 20_000;
const EXIT_TOP_UP = 50_000;

export interface ExitWallet {
  glow: GlowApp;
  context: BrowserContext;
  /** Keep the browser's storage for the next visit. */
  save(): Promise<void>;
  close(): Promise<void>;
}

/** Open the exit wallet with developer mode on, its storage as the last visit left it. */
export async function openExitWallet(browser: Browser, baseURL: string): Promise<ExitWallet> {
  mkdirSync(EXIT_DIR, { recursive: true });
  const context = await openChainContext(browser, {
    ...PHONES.chromium.context,
    baseURL,
    storageState: existsSync(BROWSER_FILE) ? BROWSER_FILE : undefined,
  });
  context.setDefaultTimeout(30_000);
  await recordClipboardWrites(context);
  const glow = new GlowApp(await context.newPage(), 'regtest');
  const save = async () => {
    await context.storageState({ path: BROWSER_FILE, indexedDB: true });
  };

  try {
    await glow.page.goto(glow.url({ dev: true }), { waitUntil: 'domcontentloaded' });
    const opened = await glow.wallet.balance
      .or(glow.landing.restoreWallet)
      .first()
      .waitFor({ timeout: 90_000 })
      .then(() => glow.wallet.balance.isVisible());
    if (!opened) {
      const known = await storedPhrase(EXIT_KEY, 'regtest');
      if (known) {
        await glow.restoreWallet(known);
      } else {
        await glow.landing.createWallet.click();
        const phrase = await glow.generate.copiedPhrase();
        await glow.generate.confirmSaved.click();
        await storePhrase(EXIT_KEY, phrase, 'regtest');
      }
      await glow.wallet.balance.waitFor({ timeout: 90_000 });
      await glow.reopen({ dev: true });
    }
    await save();
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
  return { glow, context, save, close: () => context.close() };
}

/** Refill the wallet from the faucet when it holds too little to be worth exiting. */
export async function keepExitFunded(glow: GlowApp): Promise<void> {
  await glow.wallet.balance.waitFor({ timeout: 90_000 });
  // The balance arrives a moment after the wallet; a low figure is believed after a while.
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && (await glow.wallet.balanceSats()) < EXIT_FLOOR) {
    await glow.page.waitForTimeout(3_000);
  }
  if ((await glow.wallet.balanceSats()) < EXIT_FLOOR) await topUp(glow, EXIT_TOP_UP);
}

/**
 * The same, signed in with a passkey instead of twelve words (Chrome only: the
 * passkey is simulated). Glow keeps no copy of a web passkey wallet's phrase,
 * so its exit can only sign a rebuild once a tap lets it ask for the passkey.
 * Not opened again either: only the passkey would open it.
 */
export async function openThrowawayPasskeyWallet(browser: Browser, baseURL: string, sats = EXIT_TOP_UP): Promise<ExitWallet> {
  const context = await openChainContext(browser, { ...PHONES.chromium.context, baseURL });
  context.setDefaultTimeout(30_000);
  await recordClipboardWrites(context);
  const glow = new GlowApp(await context.newPage(), 'regtest');
  try {
    await addPasskeyDevice(glow.page);
    await glow.page.goto(glow.url({ dev: true }), { waitUntil: 'domcontentloaded' });
    // With a passkey device there is no phrase step: the wallet is simply there (A2).
    await glow.landing.createWallet.click({ timeout: 90_000 });
    await glow.wallet.balance.waitFor({ timeout: 90_000 });
    await topUp(glow, sats);
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
  return { glow, context, save: async () => {}, close: () => context.close() };
}

/** One transaction of an exit, as Glow stores it from the SDK. */
export interface ExitTransaction {
  txid: string;
  kind: string;
  status: { type: string; spendableAtHeight?: number };
  dependsOn: string[];
  csvTimelockBlocks?: number;
}

export interface ExitPlan {
  destination: string;
  feeRateSatPerVbyte: number;
  status: {
    type: 'running' | 'rebuilding' | 'needsUpdate' | 'needsExitFee' | 'done';
    /** On `needsUpdate`: 'signIn' when only a tap can ask for the passkey. */
    why?: string;
    /** On `needsUpdate`: 'unverified' when a step could not be checked on-chain. */
    cause?: string;
  };
  exit: { transactions: ExitTransaction[] };
}

/** A finished exit as Glow records it, the figures its details show. */
export interface ArchivedExit {
  id: string;
  destination: string;
  deliveredSat: number;
  completedAt: number;
  exitedSat?: number;
  recoverableFundsSat?: number;
  exitFeePaidSat?: number;
  networkFeeSat?: number;
  unspentExitFeeSat?: number;
  exitFeeAddress?: string;
  /** Every transaction that paid the destination; `id` alone on older records. */
  txids?: string[];
}

export interface StoredExit {
  plan: ExitPlan | null;
  pending: { fundingAddress: string; destination: string } | null;
  archive: ArchivedExit[];
}

/** What Glow has stored about this wallet's exit. One wallet lives in this storage. */
export async function storedExit(page: Page, network: 'regtest' | 'mainnet' = 'regtest'): Promise<StoredExit> {
  return page.evaluate((network) => {
    const read = (prefix: string) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith(prefix) && k.endsWith(`:${network}`));
      return key ? JSON.parse(localStorage.getItem(key) ?? 'null') : null;
    };
    return {
      plan: read('recovery-plan:'),
      pending: read('unilateral-exit-pending:'),
      archive: read('unilateral-exit-archive:') ?? [],
    };
  }, network);
}

/**
 * What is wrong with a finished exit's details, held against Glow's record of
 * it: every figure shown, and the figures adding up to what was received
 * (glow-web ArchivedExitDialog). Opens the exit's row and closes it again.
 */
export async function finishedExitProblems(glow: GlowApp, done: ArchivedExit): Promise<string[]> {
  const problems: string[] = [];
  const recorded = {
    'balance exited': done.exitedSat,
    'exit fee paid': done.exitFeePaidSat,
    'network fees': done.networkFeeSat,
    'exit fee address': done.exitFeeAddress,
    'transactions': done.txids,
  };
  for (const [what, value] of Object.entries(recorded)) {
    if (value === undefined) problems.push(`Glow recorded no ${what} for the finished exit`);
  }
  const recoverable = done.recoverableFundsSat ?? 0;
  const exited = (done.exitedSat ?? 0) - recoverable;
  const networkFee = done.networkFeeSat ?? 0;
  const unspent = done.unspentExitFeeSat ?? 0;
  const sum = exited + recoverable + (done.exitFeePaidSat ?? 0) - networkFee - unspent;
  if (sum !== done.deliveredSat) problems.push(`the figures add up to ₿${sum}, Glow says ₿${done.deliveredSat} was received`);

  await glow.exit.finishedRow.first().click();
  await glow.exit.details.waitFor({ timeout: 30_000 });
  const txids = done.txids ?? [done.id];
  // Addresses and transaction IDs stay folded under their labels until tapped.
  for (const label of ['Recipient Address', 'Exit Fee Address', txids.length > 1 ? 'Transaction IDs' : 'Transaction ID']) {
    const fold = glow.exit.details.getByRole('button', { name: label, exact: true });
    if (await fold.isVisible().catch(() => false)) await fold.click();
  }
  await glow.exit.details.locator('code').nth(txids.length).waitFor({ timeout: 10_000 }).catch(() => {});
  // ₿ and the digits are separate pieces and the digits are grouped by spaces,
  // so the text is read with every gap taken out: "Received₿41842".
  const text = (await glow.exit.details.innerText()).replace(/\s/g, '');
  const shown: [string, boolean][] = [
    [`BalanceExited₿${exited}`, done.exitedSat !== undefined],
    [`RecoverableFunds₿${recoverable}`, recoverable > 0],
    [`ExitFeePaid₿${done.exitFeePaidSat}`, done.exitFeePaidSat !== undefined],
    [`NetworkFees-₿${networkFee}`, networkFee > 0],
    [`UnspentExitFee-₿${unspent}`, unspent > 0],
    [`Received₿${done.deliveredSat}`, true],
    ['Date&Time', true],
    [done.destination, true],
    [done.exitFeeAddress ?? '', !!done.exitFeeAddress],
    ...txids.map((txid): [string, boolean] => [txid, true]),
  ];
  for (const [expected, applies] of shown) {
    if (applies && !text.includes(expected)) problems.push(`the finished exit does not show ${expected}`);
  }
  await glow.closeSheet();
  return problems;
}

/**
 * A file Save exit data produced: its name, and whether it is what Restore
 * reads back, a zip holding `exit-state.json` (glow-web backup.ts).
 */
export async function exitBackup(download: Download): Promise<{ name: string; isZip: boolean; holdsExitState: boolean }> {
  const bytes = await readFile(await download.path());
  return {
    name: download.suggestedFilename(),
    isZip: bytes.subarray(0, 2).toString() === 'PK',
    // Zip keeps each file's name uncompressed, so it can be read without unzipping.
    holdsExitState: bytes.includes('exit-state.json'),
  };
}

/**
 * A regtest wallet made for one test and never kept: an exit, once started,
 * cannot be cancelled, so a test that needs one running uses a wallet nothing
 * else will open again. Funded from the faucet, developer mode on, its chain
 * lookups reachable like the exit wallet's.
 */
export async function openThrowawayWallet(browser: Browser, baseURL: string, sats = EXIT_TOP_UP): Promise<ExitWallet> {
  const context = await openChainContext(browser, { ...PHONES.chromium.context, baseURL });
  context.setDefaultTimeout(30_000);
  await recordClipboardWrites(context);
  const glow = new GlowApp(await context.newPage(), 'regtest');
  try {
    await glow.page.goto(glow.url({ dev: true }), { waitUntil: 'domcontentloaded' });
    await glow.landing.createWallet.click({ timeout: 90_000 });
    // Never stored or printed: nothing will open this wallet again.
    await glow.generate.copiedPhrase();
    await glow.generate.confirmSaved.click();
    await glow.wallet.balance.waitFor({ timeout: 90_000 });
    await topUp(glow, sats);
    await glow.reopen({ dev: true });
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
  return { glow, context, save: async () => {}, close: () => context.close() };
}

/*
 * What the tracker should say, worked out from the stored exit and the chain's
 * height, by the rules glow-web's driver.ts states for them. The checker
 * compares these with what is on screen.
 */

export const confirmedCount = (plan: ExitPlan) =>
  plan.exit.transactions.filter((tx) => tx.status.type === 'confirmed').length;

/** Blocks until the next timelock frees a step, and how many it frees; null when nothing waits on one. */
export function nextTimelock(plan: ExitPlan, tip: number): { blocks: number; transactions: number } | null {
  const waits = plan.exit.transactions.flatMap((tx) =>
    tx.status.type === 'waitingForTimelock' && tx.status.spendableAtHeight !== undefined
      ? [Math.max(0, tx.status.spendableAtHeight - tip)]
      : []
  );
  if (!waits.length) return null;
  const blocks = Math.min(...waits);
  return { blocks, transactions: waits.filter((w) => w === blocks).length };
}

/** Blocks until the last step can confirm, along the longest path still ahead. */
export function blocksToFinish(plan: ExitPlan, tip: number): number | null {
  const after = new Map<string, number>();
  let longest: number | null = null;
  for (const tx of plan.exit.transactions) {
    if (tx.status.type === 'confirmed') {
      after.set(tx.txid, 0);
      continue;
    }
    const timelock =
      tx.status.type === 'ready'
        ? 0
        : tx.status.type === 'waitingForTimelock' && tx.status.spendableAtHeight !== undefined
          ? Math.max(0, tx.status.spendableAtHeight - tip)
          : (tx.csvTimelockBlocks ?? 0);
    const waits = tx.dependsOn.map((id) => after.get(id) ?? 0);
    const blocks = (waits.length ? Math.max(...waits) : 0) + timelock + 1;
    after.set(tx.txid, blocks);
    longest = longest === null ? blocks : Math.max(longest, blocks);
  }
  return longest;
}

/** Days left as the tracker writes them, at mainnet's 144 blocks a day. */
export function daysLeftText(blocks: number | null): string {
  if (blocks === null) return 'almost there';
  if (blocks <= 0) return '0';
  const days = Math.round(blocks / 144);
  return days < 1 ? '<1' : `~${days}`;
}

/** The tracker's status line for the exit as stored. */
export function statusText(plan: ExitPlan, tip: number): string {
  const next = nextTimelock(plan, tip);
  if (next === null) return 'Waiting for confirmations';
  if (next.blocks > 0) return 'Waiting for timelock';
  return `Sending ${next.transactions === 1 ? 'a transaction' : `${next.transactions} transactions`}`;
}

/** What the checker remembers from one visit to the next. */
export interface WatchState {
  startedAt: string;
  destination: string;
  amountSat: number;
  total: number;
  archivedBefore: number;
  lastConfirmed: number;
  /** The chain's height at the last visit, and the blocks the next step then still had to wait. */
  lastTip: number | null;
  lastNextBlocks: number | null;
  /** Epoch ms of the next visit. The timer looks every 10 minutes and does nothing before this. */
  nextCheck: number;
  /** Consecutive visits on which a due step had not moved, or the exit stayed paused. */
  stuck: number;
  paused: number;
  /** Consecutive visits on which the wallet would not open. */
  openFailures: number;
  /** Visits since the exit finished on which its money was not yet seen in Glow. */
  landingChecks: number;
  outcome: { kind: 'progress' | 'finished' | 'problem'; message: string; at: string };
  /** Problems already announced, so each is said once. */
  announced: string[];
}

export async function readWatch(): Promise<WatchState | null> {
  return JSON.parse(await readFile(WATCH_FILE, 'utf8').catch(() => 'null'));
}

export async function writeWatch(state: WatchState): Promise<void> {
  await writeFile(WATCH_FILE, JSON.stringify(state, null, 2));
}

export async function logLine(line: string): Promise<void> {
  mkdirSync(EXIT_DIR, { recursive: true });
  await appendFile(LOG_FILE, `${new Date().toISOString().slice(0, 16).replace('T', ' ')}  ${line}\n`);
}

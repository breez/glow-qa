import { readFile, writeFile } from 'node:fs/promises';
import type { GlowApp } from '../pages/GlowApp';

/**
 * The mainnet wallets. Real money, so nothing here is like the regtest pair.
 *
 * - **A** is the only one the tester funds, by hand, before a run that is allowed to
 *   spend (`npm run mainnet:fund`), and the only one that ever pays. The @pair
 *   flows run twice, A in Chrome then A in Safari, so each browser pays.
 * - **B** is the other side of every payment, in the other browser. What it
 *   receives stays in it until the tester says where it goes; nothing sends it back.
 * - **empty** never holds money. Every mainnet flow that needs no money runs
 *   on it, including those that ask for a page of their own (`createWallet`).
 *
 * Why a stored empty wallet rather than a fresh one per test, as on regtest:
 * on mainnet every new Glow wallet registers a Lightning address on
 * breez.cash the moment its home screen loads (`useLightningAddress`). Thirty
 * fresh wallets a run would be thirty usernames left behind on Breez's
 * production server. Restoring one stored wallet registers nothing.
 *
 * There is no faucet on mainnet and nothing here ever tops a wallet up.
 *
 * The phrases are kept in their own file, never in `.qa-wallet.json`, which
 * holds regtest phrases only. Both are gitignored and written owner-only.
 */

/** GLOW_MAINNET_FILE points elsewhere: the CI wallet sets (scripts/ci-wallets.mjs). */
const MAINNET_FILE = process.env.GLOW_MAINNET_FILE || '.qa-mainnet.json';

export type MainnetKey = 'mainnet:a' | 'mainnet:b' | 'mainnet:empty';

interface StoredWallet {
  phrase: string;
  createdAt: string;
}

const cached = new Map<MainnetKey, string>();

async function readAll(): Promise<Partial<Record<MainnetKey, StoredWallet>>> {
  try {
    return JSON.parse(await readFile(MAINNET_FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function load(key: MainnetKey): Promise<string | null> {
  const known = cached.get(key);
  if (known) return known;
  const phrase = (await readAll())[key]?.phrase ?? null;
  if (phrase) cached.set(key, phrase);
  return phrase;
}

async function save(key: MainnetKey, phrase: string): Promise<void> {
  cached.set(key, phrase);
  const all = await readAll();
  all[key] = { phrase, createdAt: new Date().toISOString() };
  await writeFile(MAINNET_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
}

/**
 * Open one of the mainnet wallets on the page, which must be on the landing
 * screen. Restored from its stored phrase, or created once and stored.
 *
 * Creating goes through the recovery-phrase path, never a passkey: a passkey
 * made by a simulated authenticator dies with the browser, and the money with
 * it.
 */
export async function openMainnetWallet(glow: GlowApp, key: MainnetKey): Promise<void> {
  if (glow.network !== 'mainnet') throw new Error(`${key} is a mainnet wallet`);
  if (key !== 'mainnet:empty') await holdDeposits(glow);
  const known = await load(key);

  if (known) {
    await glow.restoreWallet(known);
  } else {
    await glow.landing.getStarted.click();
    const phrase = await glow.generate.copiedPhrase();
    await glow.generate.confirmSaved.click();
    await save(key, phrase);
  }
  await glow.wallet.balance.waitFor({ timeout: 90_000 });
  glow.walletKey = key;
}

/**
 * Glow's own claim limit, as Settings stores it in the browser. Settings live
 * in the page's storage, not in the wallet, so every browser that opens A or B
 * starts from Glow's default: 500 sats.
 */
const SETTINGS_KEY = 'user_settings_v1';

/**
 * Sets A's or B's claim limit to nothing before the wallet connects.
 *
 * At Glow's default limit of 500 sats, a 3 000-sat deposit is fronted at the
 * Instant price, about 3% plus 100 sats, the moment the wallet sees it: that
 * is the fast delivery the tester ruled out on mainnet (2026-10-12). At zero, no
 * deposit is ever claimed by itself, so each one waits for the Standard claim
 * a test approves by hand, or for the limit D20 sets back to Glow's default:
the one deposit the tester lets be fronted, up to 500 sats (2026-10-18).
 *
 * Written before the wallet is restored and the page reloaded, because Glow
 * reads Settings once into a cache and connects the SDK with what it read.
 * Set afterwards, a deposit already waiting could be claimed at the default
 * in the first sync.
 */
export async function holdDeposits(glow: GlowApp): Promise<void> {
  await glow.page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [SETTINGS_KEY, JSON.stringify({ depositMaxFee: { type: 'fixed', amount: 0 } })] as const
  );
  await glow.page.reload({ waitUntil: 'domcontentloaded' });
  await glow.landing.waitForReady();
}

/** Whether a mainnet wallet has been made yet. */
export async function hasMainnetWallet(key: MainnetKey): Promise<boolean> {
  return (await load(key)) !== null;
}

/**
 * The balance once the wallet has synced (see `balanceSats`). A zero is only
 * believed after `patienceMs`: a wallet that holds money can still show zero
 * for a moment after its first sync.
 */
export async function syncedBalance(glow: GlowApp, patienceMs = 60_000): Promise<number> {
  await glow.wallet.balance.waitFor({ timeout: 90_000 });
  const deadline = Date.now() + patienceMs;
  let sats = await glow.wallet.balanceSats();
  while (sats === 0 && Date.now() < deadline) {
    await glow.page.waitForTimeout(2_000);
    sats = await glow.wallet.balanceSats();
  }
  return sats;
}

/**
 * The tester's own Lightning address, for C47: a wallet beyond the
 * pair, on Spark like them. Set in `.env` as GLOW_OWN_LN_ADDRESS. What is paid
 * there is theirs, not lost: 5 sats a run. A wallet outside Spark is never paid
 * on mainnet (2026-10-12); that waits for the local environment.
 */
export const ownLightningAddress = (): string | null =>
  process.env.GLOW_OWN_LN_ADDRESS?.trim() || null;

export const OWN_LN_MISSING =
  "Needs GLOW_OWN_LN_ADDRESS in .env: the tester's own Lightning address to pay.";

/**
 * The tester's own Bitcoin address of the bc1q kind (2026-10-14), typed into
 * Send on mainnet: Glow's own addresses are another kind. Never sent to: the
 * safety lock does not list it.
 */
export const ownBc1qAddress = (): string | null =>
  process.env.GLOW_OWN_BTC_BC1Q?.trim() || null;

export const OWN_BC1Q_MISSING =
  "Needs GLOW_OWN_BTC_BC1Q in .env: the tester's own bc1q address to type.";

/**
 * The tester's own dollar addresses on other chains, typed into Send on mainnet in
 * place of a stranger's so the dollar screens can be looked at. Never sent
 * to: the safety lock (src/utils/safety.ts) does not list them.
 */
export const OWN_USD_ADDRESS = {
  Ethereum: 'GLOW_OWN_USD_ETHEREUM',
  Solana: 'GLOW_OWN_USD_SOLANA',
} as const;

export function ownUsdAddress(chain: keyof typeof OWN_USD_ADDRESS): string | null {
  return process.env[OWN_USD_ADDRESS[chain]]?.trim() || null;
}

/**
 * On-chain money on mainnet. Each figure is the most one transaction may cost;
 * a test reads the real fee off the screen first and stops, sending nothing,
 * when it is higher. The planner reserves the same figures from the budget.
 *
 * - A send from Spark to a Bitcoin address (A to B, B's Send All, a refund).
 *   GLOW_ONCHAIN_FEE_CAP in .env changes it.
 * - A Standard claim of a deposit.
 */
export const ONCHAIN_SEND_FEE_CAP = Number(process.env.GLOW_ONCHAIN_FEE_CAP) || 2_500;

/**
 * The delivery speed every real on-chain send and refund uses: the slowest,
 * cheapest, unless the tester picks another for the run after seeing the fees
 * (2026-10-18). GLOW_ONCHAIN_SPEED=slow|medium|fast in .env.
 */
export const ONCHAIN_SPEED = (
  { slow: 'Slow', medium: 'Medium', fast: 'Fast' } as const
)[(process.env.GLOW_ONCHAIN_SPEED ?? 'slow').trim().toLowerCase() as 'slow' | 'medium' | 'fast'] ?? 'Slow';
export const ONCHAIN_CLAIM_FEE_CAP = 500;

/** Glow's own claim limit out of the box: a fixed 500 sats. */
export const GLOW_DEFAULT_CLAIM_LIMIT = 500;

/**
 * Above this many sats per vbyte the on-chain flows wait for the tester (2026-10-12):
 * the plan stops and asks, and a test about to broadcast stops too.
 * GLOW_FEE_RATE_OK=<rate> is their yes, up to that rate, for one run.
 */
export const FEE_RATE_LIMIT = 5;

export function feeRateAllowed(): number {
  const ok = Number(process.env.GLOW_FEE_RATE_OK);
  return Number.isFinite(ok) && ok > FEE_RATE_LIMIT ? ok : FEE_RATE_LIMIT;
}

/**
 * The network fee rate for the next half hour, in sats per vbyte, from
 * mempool.space: what a Medium send pays. Null when it cannot be read.
 */
export async function networkFeeRate(): Promise<number | null> {
  try {
    const res = await fetch('https://mempool.space/api/v1/fees/recommended', {
      signal: AbortSignal.timeout(10_000),
    });
    const fees = (await res.json()) as { halfHourFee?: number };
    return typeof fees.halfHourFee === 'number' ? fees.halfHourFee : null;
  } catch {
    return null;
  }
}

/** A stored mainnet wallet's phrase, for the Breez SDK to open it (C38 makes B's invoice). Never logged. */
export const storedMainnetPhrase = load;

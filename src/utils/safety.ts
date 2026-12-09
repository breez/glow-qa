import type { Network } from '../pages/GlowApp';

/**
 * The mainnet safety lock (2026-10-12): real money only ever goes to
 * wallet A, wallet B, or an address of the tester's own. Anything else is somewhere
 * nobody here controls, and money sent there is gone.
 *
 * Two halves:
 *
 * - **Here, at the moment of paying.** Every step that moves money (Confirm on
 *   Send, a refund's broadcast) goes through a page-object method that asks
 *   `assertMayPay` first. On mainnet it throws unless the destination is one
 *   that A or B produced on its own Receive screen during this run, or one of
 *   The tester's own addresses from `.env`.
 * - **Before a run, in scripts/plan.mjs.** A test that pressed Confirm
 *   directly would walk around the first half, so the planner reads the suite
 *   and refuses mainnet altogether while any test does.
 *
 * The tester's dollar addresses on other chains are not on the list: they are typed
 * into Send to look at the screens. Real dollars go to their Ethereum address
 * only through `assertMayPayCrossChain`, below, and only on their yes for the
 * run (F30 to F32; 2026-10-28).
 *
 * Two exceptions, the only places outside A, B and the tester's own that money may
 * go: invoices made by the suite's own LNbits demo wallet for B27, each checked
 * against `LNBITS_CAP_SATS` when it is let through (src/utils/lnbits.ts; the tester,
 * 2026-10-15); and Cash App's own account, `$cashapp`, for C76, at most
 * `CASHAPP_CAP_SATS` a payment (2026-10-28, on Erdem's suggestion).
 */

type Owner = 'mainnet:a' | 'mainnet:b';

/** What A and B have shown on their Receive screens in this worker. */
const ours = new Map<string, Owner>();

const normal = (value: string) => value.trim().toLowerCase();

/**
 * Breez's Lightning address service answers under two domains for the same
 * users: Glow gives out breez.cash since glow-web #550, and breez.tips, where
 * every address was before, is its alias. The first is the one Glow shows.
 */
export const BREEZ_LN_DOMAINS = ['breez.cash', 'breez.tips'] as const;

/** A Breez Lightning address under both its domains; anything else as it is. */
export function sameBreezAccount(value: string): string[] {
  const match = /^([^@\s]+)@(breez\.cash|breez\.tips)$/.exec(normal(value));
  return match ? BREEZ_LN_DOMAINS.map((domain) => `${match[1]}@${domain}`) : [normal(value)];
}

/** Called by the Receive sheet whenever A or B hands out a way to pay it. */
export function rememberOwn(value: string, owner: string | null): void {
  if (owner !== 'mainnet:a' && owner !== 'mainnet:b') return;
  if (value.trim()) for (const same of sameBreezAccount(value)) ours.set(same, owner);
}

/** The tester's own Lightning address. */
function testersOwn(): string[] {
  return [process.env.GLOW_OWN_LN_ADDRESS].filter((v): v is string => !!v?.trim()).flatMap(sameBreezAccount);
}

/** The LNbits invoices let through, the exception above. */
const lnbits = new Set<string>();

/**
 * What a Lightning invoice asks for, in sats, read from its prefix: lnbc300n
 * is 30 sats. Null when it names no amount.
 */
export function invoiceSats(invoice: string): number | null {
  const match = /^ln(?:bcrt|bc|tbs|tb)(\d+)([munp]?)1/.exec(normal(invoice));
  if (!match) return null;
  const amount = Number(match[1]);
  const perBitcoin = { '': 1, m: 1e3, u: 1e6, n: 1e9, p: 1e12 }[match[2] as '' | 'm' | 'u' | 'n' | 'p'];
  return (amount * 1e8) / perBitcoin;
}

/**
 * Let one invoice from the suite's LNbits wallet through the lock: only if it
 * asks for exactly `sats`, and no more than `cap`.
 */
export function allowLnbitsInvoice(invoice: string, sats: number, cap: number): void {
  const asked = invoiceSats(invoice);
  if (asked !== sats || sats > cap) {
    throw new Error(`Safety lock: an LNbits invoice for ${asked ?? 'no'} sats, expected ${sats}, at most ${cap}. Nothing was paid.`);
  }
  lnbits.add(normal(invoice));
}

/** Cash App's own account, the second exception, and the most C76 may pay it at once. */
export const CASHAPP_CASHTAG = '$cashapp';
export const CASHAPP_CAP_SATS = 3;
const cashApp = new Set<string>();

/** Let payments to `$cashapp` through the lock, for `sats` each, never above the cap. */
export function allowCashApp(sats: number): void {
  if (!(sats > 0 && sats <= CASHAPP_CAP_SATS)) {
    throw new Error(`Safety lock: ${sats} sats to ${CASHAPP_CASHTAG}, at most ${CASHAPP_CAP_SATS}. Nothing was paid.`);
  }
  cashApp.add(normal(CASHAPP_CASHTAG));
}

/**
 * Every place a destination would send money, taken apart: a BIP21 link
 * carries an address and maybe an invoice, a `lightning:` link an invoice.
 */
function parts(destination: string): string[] {
  const d = normal(destination);
  if (d.startsWith('lightning:')) return [d.slice('lightning:'.length)];
  if (d.startsWith('bitcoin:')) {
    const [address, query = ''] = d.slice('bitcoin:'.length).split('?');
    const found = address ? [address] : [];
    for (const pair of query.split('&')) {
      const [key, value] = pair.split('=');
      if (key === 'lightning' && value) found.push(decodeURIComponent(value));
    }
    return found;
  }
  return [d];
}

/** Whether paying this destination keeps the money with A, B or the tester, or is one of the two exceptions. */
export function mayPay(destination: string): boolean {
  const allowed = new Set([...ours.keys(), ...testersOwn(), ...lnbits, ...cashApp]);
  const all = parts(destination);
  return all.length > 0 && all.every((part) => allowed.has(part));
}

/** The most F30 and F31 may send in one go, in dollars. */
export const CROSS_CHAIN_CAP_USD = 2;

/**
 * Real dollars to another chain (F30 to F32), on mainnet. Only to the tester's own
 * Ethereum address, only when they said yes for this run (GLOW_CROSS_CHAIN_OK=1),
 * at most `CROSS_CHAIN_CAP_USD`; Send All, which empties the wallet, needs its
 * own yes (GLOW_CROSS_CHAIN_SEND_ALL_OK=1). Throws before the tap otherwise.
 */
export function assertMayPayCrossChain(network: Network, destination: string | null, usd: number | 'all'): void {
  if (network !== 'mainnet') return;
  const refuse = (why: string) => {
    throw new Error(`Safety lock: refusing to send dollars to another chain on mainnet: ${why} Nothing was sent.`);
  };
  if (process.env.GLOW_CROSS_CHAIN_OK !== '1') refuse("the tester has not said yes for this run (GLOW_CROSS_CHAIN_OK=1).");
  const own = process.env.GLOW_OWN_USD_ETHEREUM?.trim();
  if (!own || !destination || normal(destination) !== normal(own)) refuse("the destination is not the tester's own Ethereum address.");
  if (usd === 'all') {
    if (process.env.GLOW_CROSS_CHAIN_SEND_ALL_OK !== '1') refuse('Send All needs its own yes (GLOW_CROSS_CHAIN_SEND_ALL_OK=1).');
  } else if (!(usd > 0 && usd <= CROSS_CHAIN_CAP_USD)) {
    refuse(`$${usd} is more than the $${CROSS_CHAIN_CAP_USD} cap.`);
  }
}

/**
 * Throws, on mainnet, before money can go anywhere but A, B or the tester. On
 * regtest the coins are worthless and anything goes.
 */
export function assertMayPay(network: Network, destination: string | null, what: string): void {
  if (network !== 'mainnet') return;
  if (destination && mayPay(destination)) return;
  throw new Error(
    `Safety lock: refusing to ${what} on mainnet. ` +
      (destination
        ? `${destination.slice(0, 24)}… is not wallet A, wallet B, one of the tester's own addresses, an allowed LNbits invoice or an allowed payment to $cashapp.`
        : 'The destination was not entered through the page object, so it cannot be checked.')
  );
}

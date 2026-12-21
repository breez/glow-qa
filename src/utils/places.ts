import type { Network } from '../pages/GlowApp';

/**
 * Where a flow can run, and what it costs on mainnet, written on the flow
 * itself as tags and annotations. playwright.config.ts and scripts/plan.mjs
 * read them; nothing is worked out during a run.
 *
 *   no tag     mainnet and hosted regtest. Mainnet comes first: whenever a run
 *              includes mainnet and the flow can have what it needs there,
 *              mainnet is where it runs.
 *   @mainnet   mainnet only.
 *   @regtest   hosted regtest only, with the reason (`regtestOnly`).
 *   @pair      uses the funded pair, wallets A and B. On mainnet that is
 *              The tester's money, so a flow that pays runs there only when the run
 *              has a budget, and says what it costs (`costs`). One that only
 *              needs money to be there runs on what A already holds. Either
 *              way, without what it needs it runs on regtest instead, if it can.
 *   @chain     the on-chain run, in tests/d-onchain/onchain-run, on either
 *              network. Those flows share a handful of transactions between
 *              them, so they run together, once, in Chrome, or not at all.
 *   @exit      the regtest exit, on its own wallet (tests/i-exit/exit-run), in
 *              Chrome, one at a time. @exit-start and @exit-watch are what
 *              comes after the tester's yes (scripts/exit.mjs), never in a run.
 */

/** Why a flow cannot run on mainnet, shown in the plan and the results table. */
export const NOT_ON_MAINNET = {
  regtestWallet: 'about a regtest wallet refusing a mainnet address; C71 checks the mainnet side',
  exit: 'the unilateral exit is not tested on mainnet at all (2026-10-27)',
  exitCarriedOut: 'the exit carried out, its fee paid: never on mainnet',
  faucet: 'a developer probe that funds its deposits from the regtest faucet',
  newWallet: 'makes a new wallet, and every new mainnet wallet leaves a Lightning address on breez.cash; A2 and A3 make the mainnet ones',
  crossChainOff: 'about cross-chain being switched off, as it is everywhere but mainnet',
  devMode: 'a developer option on a passkey wallet, which every mainnet run would make anew, kept to regtest',
  lnurlDomain: "a developer option that changes the wallet's Lightning address, kept to regtest",
  catalogSplit: 'mainnet adds nothing here, so it runs on regtest only (catalog split, 2026-12-18)',
} as const;

export function regtestOnly(why: string, ...tags: string[]) {
  return { tag: ['@regtest', ...tags], annotation: { type: 'regtest only', description: why } };
}

/**
 * The amounts every payment uses, on mainnet and regtest alike: small,
 * because on mainnet it is real money.
 */
export const LIGHTNING_SATS = 5;
export const ONCHAIN_SATS = 3_000;

/**
 * The most a 5-sat Lightning payment between A and B may lose to fees. A fee
 * as large as the payment would be a finding of its own.
 */
export const LIGHTNING_FEE_CAP = 5;

/**
 * What a @pair or @chain flow costs on mainnet, each time it runs: `uses` is
 * what wallet A pays out to B (or to itself), which stays within the pair;
 * `spends` is the most that is gone for good, in fees or paid outside
 * the pair. The budget counts `spends` only. A flow with neither needs A to
 * hold money but spends none of it.
 */
export function costs(uses: number, spends: number) {
  return [
    { type: 'uses', description: String(uses) },
    { type: 'spends', description: String(spends) },
  ];
}

/**
 * A cost in dollars that leaves the pair (a dollar send): the plan books it in
 * sats at the day's bitcoin price, and books `fallbackSats` when it can't read
 * the price.
 */
export function costsUsd(usd: number, fallbackSats: number) {
  return [...costs(0, fallbackSats), { type: 'spends usd', description: String(usd) }];
}

/**
 * A flow that pays nothing but needs wallet A to hold a dollar amount (a
 * dollar quote): the plan checks it in sats at the day's bitcoin price, and
 * checks `fallbackSats` when it can't read the price.
 */
export function holdsUsd(usd: number, fallbackSats: number) {
  return [
    { type: 'holds', description: String(fallbackSats) },
    { type: 'holds usd', description: String(usd) },
  ];
}

/** A @pair flow that runs once a run, in one browser, so the plan books it once. */
export const ONCE = { type: 'once', description: 'once a run' };

/** The cost of `payments` Lightning payments from A to B on mainnet, 5 sats each. */
export function lightningCost(payments = 1) {
  return costs(payments * LIGHTNING_SATS, payments * LIGHTNING_FEE_CAP);
}

/**
 * Something a flow cannot do without on mainnet, set in `.env`: the tester's own
 * dollar address, say. Missing, the flow runs on regtest instead, which has
 * no need of it.
 */
export function mainnetNeeds(variable: string) {
  return { type: 'mainnet needs', description: variable };
}

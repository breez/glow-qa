/**
 * Opens one mainnet wallet with the Breez SDK, for the CI wallet scripts
 * (ci-wallets.mjs, ci-balances.mjs), runs `use` on it and closes it again.
 * Nothing runs in the background, so nothing moves while it is open.
 * Addresses come out on breez.cash, the domain Glow gives out.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LNURL_DOMAIN = 'breez.cash';

/**
 * What each CI wallet should hold at the start of a run, in sats. A holds
 * enough for the dollar quotes F20 and F21 ($3.50, about 8 000 sats) and lasts
 * several runs; B only needs a little for the first payment back; the empty
 * wallet must stay empty. Below LOW, a wallet is due a top-up.
 */
export const TARGETS = { 'mainnet:a': 10_000, 'mainnet:b': 100, 'mainnet:empty': 0 };
export const LOW = { 'mainnet:a': 8_000, 'mainnet:b': 50 };

/** 12 345 → "12 345", the way the suite writes amounts. */
export const sats = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export async function withWallet(phrase, apiKey, use) {
  const { connect, defaultConfig } = await import('@breeztech/breez-sdk-spark');
  const config = defaultConfig('mainnet');
  config.apiKey = apiKey;
  config.lnurlDomain = LNURL_DOMAIN;
  config.backgroundTasksEnabled = false;
  config.leafOptimizationConfig = { ...config.leafOptimizationConfig, autoEnabled: false };
  config.tokenOptimizationConfig = { ...config.tokenOptimizationConfig, autoEnabled: false };
  config.realTimeSyncServerUrl = undefined;
  const storageDir = mkdtempSync(path.join(os.tmpdir(), 'glow-qa-ci-'));
  try {
    const sdk = await connect({ config, seed: { type: 'mnemonic', mnemonic: phrase }, storageDir });
    try {
      return await use(sdk);
    } finally {
      await sdk.disconnect();
    }
  } finally {
    rmSync(storageDir, { recursive: true, force: true });
  }
}

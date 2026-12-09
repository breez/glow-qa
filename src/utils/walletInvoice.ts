import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Network } from '../pages/GlowApp';

/**
 * An invoice with no amount, made by one of the suite's own wallets (the tester,
 * 2026-10-19). Glow will not make one (B4), so the Breez SDK does it, opened
 * with the wallet's own stored phrase: the same wallet Glow shows, since the
 * phrase decides the wallet and the API key (BREEZ_API_KEY) only names the app.
 * No other receiver is named, so the invoice can only pay that wallet.
 *
 * The SDK is opened for these few seconds alone, in a folder of its own that
 * is deleted after, with everything that could move money switched off:
 * no background work, no deposit claims, no leaf swaps, no sync records
 * written for Glow to read back.
 *
 * Fresh each time, expiring in 10 minutes, and checked before it is handed
 * over: right network, no amount, the description asked for, time left.
 */
export const BREEZ_KEY_MISSING = 'Needs BREEZ_API_KEY in .env: the Breez SDK makes the invoice with it.';

export async function amountlessInvoice(phrase: string, network: Network, description: string): Promise<string> {
  return walletInvoice(phrase, network, { description, expirySecs: 600 });
}

/**
 * The same, for an amount or a lifetime of the test's choosing: C79 asks for
 * one that expires while Glow is still on its amount or confirm step.
 */
export async function walletInvoice(
  phrase: string,
  network: Network,
  ask: { description: string; amountSats?: number; expirySecs: number },
): Promise<string> {
  const { description, amountSats, expirySecs } = ask;
  const apiKey = process.env.BREEZ_API_KEY?.trim();
  if (!apiKey) throw new Error(BREEZ_KEY_MISSING);
  const { connect, defaultConfig } = await import('@breeztech/breez-sdk-spark');

  const config = defaultConfig(network);
  config.apiKey = apiKey;
  config.backgroundTasksEnabled = false;
  config.leafOptimizationConfig = { ...config.leafOptimizationConfig, autoEnabled: false };
  config.tokenOptimizationConfig = { ...config.tokenOptimizationConfig, autoEnabled: false };
  config.maxDepositClaimFee = { type: 'fixed', amount: 0 };
  config.realTimeSyncServerUrl = undefined;

  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'glow-qa-sdk-'));
  try {
    const sdk = await connect({ config, seed: { type: 'mnemonic', mnemonic: phrase }, storageDir });
    try {
      const { paymentRequest } = await sdk.receivePayment({
        paymentMethod: { type: 'bolt11Invoice', description, amountSats, expirySecs },
      });
      const parsed = (await sdk.parse(paymentRequest)) as {
        type: string;
        amountMsat?: number;
        description?: string;
        network?: string;
        expiry?: number;
        timestamp?: number;
      };
      const wrong = [
        parsed.type !== 'bolt11Invoice' && `it is a ${parsed.type}`,
        amountSats
          ? parsed.amountMsat !== amountSats * 1000 && 'it is not for the amount asked'
          : parsed.amountMsat ? 'it carries an amount' : null,
        parsed.description !== description && 'its description is not ours',
        parsed.network !== (network === 'mainnet' ? 'bitcoin' : network) && `it is for ${parsed.network}`,
        (parsed.timestamp ?? 0) + (parsed.expiry ?? 0) - Date.now() / 1000 < expirySecs * 0.9 && 'it has too little time left',
      ].filter(Boolean);
      if (wrong.length) throw new Error(`The invoice the SDK made is not the one asked for: ${wrong.join('; ')}`);
      return paymentRequest;
    } finally {
      await sdk.disconnect().catch(() => {});
    }
  } finally {
    await rm(storageDir, { recursive: true, force: true });
  }
}

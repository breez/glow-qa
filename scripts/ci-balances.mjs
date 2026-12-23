#!/usr/bin/env node
/**
 * What one CI wallet set holds, and what to send where to bring it back up
 * (.github/workflows/run.yml after each mainnet job, and ci-balances.yml).
 * Reads the set's wallet file, opens each wallet with the SDK, reads its
 * balance and Lightning address, and prints one JSON line:
 *
 *   node scripts/ci-balances.mjs <set> [wallet file]   (default .qa-mainnet.json)
 *   {"set":"1","wallets":[{"key":"mainnet:a","address":"glowqa-a1@breez.cash","sats":7400,"dollars":false,"topUp":2600}, ...]}
 *
 * topUp is what to send to reach the target when the wallet is under its low
 * mark, else 0. dollars says the wallet still holds a token (a conversion left
 * it in USD), which needs a hand, not a top-up. Never prints a phrase.
 * Needs BREEZ_API_KEY.
 */
import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';
import { LOW, TARGETS, withWallet } from './ci-sdk.mjs';

dotenv.config({ path: '.env', quiet: true });

// The SDK logs to the console while it connects: keep stdout for the one JSON
// line, which ci-slack.mjs reads, and send everything else to stderr.
const writeOut = (line) => process.stdout.write(`${line}\n`);
console.log = (...args) => console.error(...args);
console.info = console.log;

const set = process.argv[2];
const file = process.argv[3] ?? process.env.GLOW_MAINNET_FILE ?? '.qa-mainnet.json';
const apiKey = process.env.BREEZ_API_KEY?.trim();
if (!/^[1-9]$/.test(set ?? '') || !apiKey) {
  console.error('Usage: BREEZ_API_KEY=... node scripts/ci-balances.mjs <set 1-9> [wallet file]');
  process.exit(1);
}

const held = JSON.parse(readFileSync(file, 'utf8'));
const wallets = [];
for (const key of Object.keys(TARGETS)) {
  const phrase = held[key]?.phrase;
  if (!phrase) {
    wallets.push({ key, error: 'not in the wallet file' });
    continue;
  }
  try {
    wallets.push(
      await withWallet(phrase, apiKey, async (sdk) => {
        // Not getInfo's ensureSynced: the SDK refuses it with background tasks off.
        await sdk.syncWallet({});
        const info = await sdk.getInfo({});
        const address = (await sdk.getLightningAddress())?.lightningAddress ?? null;
        const tokens = [...(info.tokenBalances?.values?.() ?? [])].some((t) => BigInt(t.balance ?? 0) > 0n);
        const sats = info.balanceSats;
        const topUp = key in LOW && sats < LOW[key] ? TARGETS[key] - sats : 0;
        return { key, address, sats, dollars: tokens, topUp };
      })
    );
  } catch (error) {
    wallets.push({ key, error: String(error?.message ?? error).split('\n')[0].slice(0, 120) });
  }
}
writeOut(JSON.stringify({ set, wallets }));
// The SDK leaves connections open after disconnect, which would keep Node running.
process.exit(0);

#!/usr/bin/env node
/**
 * Makes one set of mainnet wallets for GitHub Actions (.github/workflows/run.yml)
 * and gives each a Lightning address that says what it is:
 *
 *   node scripts/ci-wallets.mjs 1     glowqa-a1, glowqa-b1, glowqa-empty1 @breez.cash
 *   node scripts/ci-wallets.mjs 2     glowqa-a2, glowqa-b2, glowqa-empty2 @breez.cash
 *
 * Run it on your own machine, never in Actions. The wallets are made in Glow,
 * as a user makes them, into .qa-ci-<set>.json (gitignored, owner-only), never
 * into your own .qa-mainnet.json. The phrases are never printed. At the end it
 * prints the addresses to fund and the command that stores the file as the
 * secret GLOW_QA_MAINNET_<set> in the `mainnet` environment. Delete the file
 * once it is stored.
 *
 * Needs BREEZ_API_KEY in .env, like the rest of the mainnet tools.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: '.env', quiet: true });

const set = process.argv[2];
if (!/^[1-9]$/.test(set ?? '')) {
  console.error('Say which set: node scripts/ci-wallets.mjs 1');
  process.exit(1);
}
const apiKey = process.env.BREEZ_API_KEY?.trim();
if (!apiKey) {
  console.error('Needs BREEZ_API_KEY in .env.');
  process.exit(1);
}

const file = `.qa-ci-${set}.json`;
const names = { 'mainnet:a': `glowqa-a${set}`, 'mainnet:b': `glowqa-b${set}`, 'mainnet:empty': `glowqa-empty${set}` };

// 1. Make the three wallets in Glow, into this set's own file.
if (!existsSync(file)) {
  console.log(`Making set ${set} in Glow (${file})...`);
  const made = spawnSync('node', ['scripts/run.mjs', 'wallets'], {
    stdio: 'inherit',
    env: { ...process.env, GLOW_MAINNET_FILE: file },
  });
  if (made.status !== 0) process.exit(made.status ?? 1);
}
const wallets = JSON.parse(readFileSync(file, 'utf8'));

// 2. Give each its name. Glow registered a random one when it first opened;
// registering again replaces it.
const { connect, defaultConfig } = await import('@breeztech/breez-sdk-spark');
const addresses = {};
for (const [key, username] of Object.entries(names)) {
  const phrase = wallets[key]?.phrase;
  if (!phrase) {
    console.error(`${file} has no ${key}. Delete the file and run this again.`);
    process.exit(1);
  }
  const config = defaultConfig('mainnet');
  config.apiKey = apiKey;
  config.backgroundTasksEnabled = false;
  config.leafOptimizationConfig = { ...config.leafOptimizationConfig, autoEnabled: false };
  config.tokenOptimizationConfig = { ...config.tokenOptimizationConfig, autoEnabled: false };
  config.realTimeSyncServerUrl = undefined;
  const storageDir = mkdtempSync(path.join(os.tmpdir(), 'glow-qa-ci-'));
  try {
    const sdk = await connect({ config, seed: { type: 'mnemonic', mnemonic: phrase }, storageDir });
    try {
      const current = await sdk.getLightningAddress();
      if (current?.username !== username) {
        if (!(await sdk.checkLightningAddressAvailable({ username }))) {
          console.error(`${username} is taken. Is set ${set} already made somewhere else?`);
          process.exit(1);
        }
        await sdk.registerLightningAddress({ username, description: `Glow QA CI wallet (${key.split(':')[1]}, set ${set})` });
      }
      addresses[key] = (await sdk.getLightningAddress())?.lightningAddress;
    } finally {
      await sdk.disconnect();
    }
  } finally {
    rmSync(storageDir, { recursive: true, force: true });
  }
}

console.log(`\nSet ${set} is ready:`);
console.log(`  A, fund with about 10 000 sats: ${addresses['mainnet:a']}`);
console.log(`  B, fund with about 100 sats:    ${addresses['mainnet:b']}`);
console.log(`  Empty, never fund:              ${addresses['mainnet:empty']}`);
console.log(`\nKeep a copy of ${file} in the team's password manager first: a secret can't be read back.`);
console.log(`Then store it for Actions and delete the file:`);
console.log(`  gh secret set GLOW_QA_MAINNET_${set} --repo breez/glow-qa --env mainnet < ${file}`);
console.log(`  rm ${file}`);

// The SDK leaves connections open after disconnect, which would keep Node running.
process.exit(0);

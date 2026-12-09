#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { printMoneyDestinations } from './money-destinations.mjs';

/**
 * Reruns the flows named, and nothing else, and records them like any run:
 *
 *   npm run qa:only -- C40 F19 E10
 *   npm run qa:only -- C40 --dry      only say where each would run
 *   npm run qa:only -- C40 --regtest  hosted regtest only, never mainnet
 *
 * For a test fixed after a failure, or a few items checked on their own
 * (a release's list, say). Where each goes (2026-10-28): a flow that
 * makes a payment runs on regtest when it can, else on mainnet; one that
 * moves no money runs on mainnet when it can, else on regtest. The safety
 * lock applies as in any run, and so do the flows' own conditions (a funded
 * wallet A, the tester's yes for dollar sends). No plan is made: the tags decide.
 * --regtest keeps every flow on hosted regtest and leaves out the ones that
 * only run on mainnet: the morning run reruns its fixed tests this way.
 *
 * The results go to a folder of their own, so nothing earlier is overwritten,
 * and into results/where-it-ran.md.
 */

const ids = process.argv.slice(2).filter((a) => /^(DEV-)?[A-I]\d+$/.test(a));
const regtestOnly = process.argv.includes('--regtest');
if (!ids.length) {
  console.error('Name the flows: npm run qa:only -- C40 F19');
  process.exit(1);
}

// Only the projects a flow is run in; the steps of a run are left out.
const MAINNET = ['chrome-phone-mainnet', 'safari-phone-mainnet', 'mainnet-pair-chrome', 'mainnet-pair-safari', 'mainnet-chain'];
const REGTEST = ['chrome-phone', 'safari-phone', 'pair-chrome', 'pair-safari', 'chain', 'exit'];

const listed = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json'], {
  env: { ...process.env, GLOW_PLAN: '' },
  maxBuffer: 256 * 1024 * 1024,
});
const report = JSON.parse(listed.stdout.toString());

/** Every listed test of the flows asked for: its ID, project and whether it pays. */
const found = [];
const walk = (suite) => {
  for (const spec of suite.specs ?? []) {
    const id = spec.title.match(/^((?:DEV-)?[A-I]\d+)\b/)?.[1];
    if (!id || !ids.includes(id)) continue;
    for (const t of spec.tests) {
      const notes = t.annotations ?? [];
      const amount = (type) => Number(notes.find((a) => a.type === type)?.description ?? 0) || 0;
      const pays = amount('uses') > 0 || amount('spends') > 0 || (spec.tags ?? []).includes('chain') || (spec.tags ?? []).includes('@chain');
      found.push({ id, project: t.projectName, pays });
    }
  }
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of report.suites ?? []) walk(suite);

const missing = ids.filter((id) => !found.some((f) => f.id === id));
if (missing.length) console.error(`Not in the suite: ${missing.join(', ')}`);

/** The projects each flow runs in: one place, by whether it pays. */
const runs = new Map();
for (const id of ids) {
  const mine = found.filter((f) => f.id === id);
  if (!mine.length) continue;
  const pays = mine.some((f) => f.pays);
  const on = (place) => mine.filter((f) => place.includes(f.project)).map((f) => f.project);
  const first = pays || regtestOnly ? REGTEST : MAINNET;
  const second = regtestOnly ? [] : pays ? MAINNET : REGTEST;
  const projects = on(first).length ? on(first) : on(second);
  if (!projects.length) {
    console.log(`${id}: runs only on mainnet, left out (--regtest)`);
    continue;
  }
  console.log(`${id}: ${pays ? 'pays' : 'moves no money'}, on ${MAINNET.includes(projects[0]) ? 'mainnet' : 'regtest'} (${[...new Set(projects)].join(', ')})`);
  for (const p of new Set(projects)) runs.set(p, [...(runs.get(p) ?? []), id]);
}

if (process.argv.includes('--dry')) process.exit(0);
if ([...runs.keys()].some((p) => MAINNET.includes(p))) printMoneyDestinations();

const dir = `artifacts/only-runs/${new Date().toISOString().replace(/[:.]/g, '-')}`;
await mkdir(dir, { recursive: true });
let failed = 0;
// One project at a time, in a fixed order: A and B pay each other in the pair
// projects, so two of them must never run at once.
for (const project of [...REGTEST, ...MAINNET].filter((p) => runs.has(p))) {
  const grep = `(^|\\s)(${runs.get(project).join('|')})\\s`;
  console.log(`\n=== ${project}: ${runs.get(project).join(', ')}`);
  const code = await new Promise((resolve) => {
    spawn('npx', ['playwright', 'test', `--project=${project}`, '--grep', grep, '--retries=0', '--workers=1',
      '--reporter=list,./src/reporters/results.ts'], {
      stdio: 'inherit',
      env: { ...process.env, GLOW_PLAN: '', GLOW_RUNS: dir, GLOW_PROJECT: project },
    }).on('exit', resolve);
  });
  if (code !== 0) failed += 1;
}

// No spend line: the wallets are read before and after a full run only, so
// the files it would print are an earlier run's.
spawnSync('node', ['scripts/report.mjs'], { stdio: 'inherit', env: { ...process.env, GLOW_RUNS: dir, GLOW_NO_SPEND: '1' } });
process.exit(failed ? 1 : 0);

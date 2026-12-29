#!/usr/bin/env node
/**
 * run.yml's Slack report: one message for the whole run, from the files that
 * each job wrote with `ci-summary.mjs --json`. Counts, then each failed or
 * flaky flow by title and project, then the link to the run. Titles and counts
 * only, as in the job summaries, and no emoji, as in the daily report.
 *
 *   node scripts/ci-slack.mjs <results dir> > slack.txt
 *
 * RUN_TITLE names the run (network and SDK), RUN_URL links it, BUILD is the
 * build job's result: when Glow could not be built, nothing ran.
 * REGTEST_JOBS and MAINNET_JOBS are the setup job's matrices: a job among them
 * that left no test results stopped before its tests, and the report names it.
 * RECOVERY=1 expects the recovery flows' job too (local-recovery.yml).
 *
 * Files from `ci-balances.mjs` add the CI wallets that need something: funding,
 * or a fix. The others are left out. With BALANCES_ONLY=1 (ci-balances.yml)
 * that is the whole message, and when no wallet needs anything it is empty.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const dir = process.argv[2] ?? 'results';
const title = process.env.RUN_TITLE ?? 'Glow QA run';
const url = process.env.RUN_URL ?? '';
const build = process.env.BUILD ?? 'success';

async function files(d) {
  const out = [];
  for (const entry of await readdir(d, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(d, entry.name);
    if (entry.isDirectory()) out.push(...(await files(p)));
    else if (entry.name.endsWith('.json')) out.push(p);
  }
  return out;
}

const jobs = [];
const sets = [];
for (const f of await files(dir)) {
  // The last JSON line: a file can carry log lines before it.
  const line = (await readFile(f, 'utf8')).split('\n').filter((l) => l.trim().startsWith('{')).pop();
  if (!line) continue;
  const data = JSON.parse(line);
  if (data.set) sets.push(data);
  else jobs.push(data);
}
const tests = jobs.flatMap((j) => j.tests);
const expected = [
  ...JSON.parse(process.env.REGTEST_JOBS || '[]').map((j) => `Regtest ${j.name}`),
  ...JSON.parse(process.env.MAINNET_JOBS || '[]').map((j) => `Mainnet ${j.name}`),
  ...(process.env.RECOVERY ? ['Local recovery'] : []),
];
const stopped = expected.filter((name) => !jobs.some((j) => j.job === name && j.tests.length));
const balancesOnly = process.env.BALANCES_ONLY === '1';
const count = (s) => tests.filter((t) => t.status === s).length;
const failed = tests.filter((t) => t.status === 'failed');
const flaky = tests.filter((t) => t.status === 'flaky');
const link = url ? ` <${url}|Run>` : '';
const MAX = 15;
const list = (rows) =>
  rows
    .slice(0, MAX)
    .map((t) => `• ${t.title} (${t.project})`)
    .concat(rows.length > MAX ? [`• and ${rows.length - MAX} more`] : [])
    .join('\n');

const NAMES = { 'mainnet:a': 'A', 'mainnet:b': 'B', 'mainnet:empty': 'Empty' };
const sats = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const needsHelp = (w) => w.error || w.dollars || w.topUp > 0 || (w.key === 'mainnet:empty' && w.sats > 0);
function walletLine({ set, wallets }) {
  const parts = wallets.map((w) => {
    const name = NAMES[w.key] ?? w.key;
    if (w.error) return `${name} could not be read (${w.error})`;
    let part = `${name} ${sats(w.sats)} sats`;
    if (w.dollars) part += ', still holds dollars: convert it back by hand';
    if (w.topUp > 0) part += `, send ${sats(w.topUp)} to ${w.address}`;
    if (w.key === 'mainnet:empty' && w.sats > 0) part += ', should be empty';
    return part;
  });
  return `• Wallet set ${set}: ${parts.join('. ')}.`;
}
const due = sets
  .map((s) => ({ ...s, wallets: s.wallets.filter(needsHelp) }))
  .filter((s) => s.wallets.length)
  .sort((a, b) => a.set.localeCompare(b.set));

const lines = [];
if (balancesOnly) {
  if (!sets.length) lines.push(`*CI wallets:* none could be read.${link}`);
  else if (due.length) lines.push(`*CI wallets that need funding or a fix:*${link}`);
} else if (build !== 'success') {
  lines.push(`*${title}:* Glow could not be built, so nothing ran.${link}`);
} else if (!tests.length) {
  lines.push(`*${title}:* nothing ran.${link}`);
} else {
  lines.push(`*${title}:* ${count('passed')} passed, ${failed.length} failed, ${flaky.length} flaky, ${count('skipped')} skipped.${link}`);
  if (failed.length) lines.push(`Failed:\n${list(failed)}`);
  if (flaky.length) lines.push(`Passed on retry:\n${list(flaky)}`);
}
if (!balancesOnly && build === 'success' && tests.length && stopped.length)
  lines.push(`Stopped before its tests ran: ${stopped.join(', ')}.`);
if (due.length) lines.push(`${balancesOnly ? '' : 'CI wallets that need funding or a fix:\n'}${due.map(walletLine).join('\n')}`);
if (lines.length) console.log(lines.join('\n'));

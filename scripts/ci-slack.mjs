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
for (const f of await files(dir)) jobs.push(JSON.parse(await readFile(f, 'utf8')));
const tests = jobs.flatMap((j) => j.tests);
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

const lines = [];
if (build !== 'success') {
  lines.push(`*${title}:* Glow could not be built, so nothing ran.${link}`);
} else if (!tests.length) {
  lines.push(`*${title}:* nothing ran.${link}`);
} else {
  lines.push(`*${title}:* ${count('passed')} passed, ${failed.length} failed, ${flaky.length} flaky, ${count('skipped')} skipped.${link}`);
  if (failed.length) lines.push(`Failed:\n${list(failed)}`);
  if (flaky.length) lines.push(`Passed on retry:\n${list(flaky)}`);
}
console.log(lines.join('\n'));

#!/usr/bin/env node
/**
 * One job's result for the GitHub Actions summary (.github/workflows/run.yml):
 * counts, then each failed or flaky flow by title and project. Reads what
 * src/reporters/results.ts wrote to artifacts/runs. Titles and counts only:
 * screenshots and traces show the run's wallets, so they never go here.
 *
 *   node scripts/ci-summary.mjs "Regtest Chrome 1/2" >> "$GITHUB_STEP_SUMMARY"
 *   node scripts/ci-summary.mjs --json "Regtest Chrome 1/2" > results.json
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const asJson = process.argv[2] === '--json';
const heading = (asJson ? process.argv[3] : process.argv[2]) ?? 'Glow QA';
const dir = process.env.GLOW_RUNS ?? 'artifacts/runs';
const tests = [];
for (const file of (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'))) {
  tests.push(...JSON.parse(await readFile(path.join(dir, file), 'utf8')));
}

// For run.yml's Slack report: the job's name, each test's title, project and
// status, and nothing else (no reasons, which can quote a wallet's details).
if (asJson) {
  const job = heading;
  console.log(JSON.stringify({ job, tests: tests.map(({ id, title, project, status }) => ({ id, title, project, status })) }));
  process.exit(0);
}

const count = (status) => tests.filter((t) => t.status === status).length;
const line = (t) => `- ${t.title} (${t.project})${t.reason ? `: ${t.reason.split('\n')[0].slice(0, 200)}` : ''}`;
const failed = tests.filter((t) => t.status === 'failed');
const flaky = tests.filter((t) => t.status === 'flaky');

console.log(`#### ${heading}`);
if (!tests.length) {
  console.log('Nothing ran.\n');
  process.exit(0);
}
console.log(`${count('passed')} passed, ${failed.length} failed, ${flaky.length} flaky, ${count('skipped')} skipped\n`);
if (failed.length) console.log(`Failed:\n${failed.map(line).join('\n')}\n`);
if (flaky.length) console.log(`Passed on retry:\n${flaky.map(line).join('\n')}\n`);

#!/usr/bin/env node
/**
 * Keeps the catalog (docs/test-plan.md) and the tests in step. Fails when:
 * - a test title starts with an ID that has no catalog row;
 * - a catalog row has no test, unless its "Runs on" is `manual` or `—`
 *   (phone-only flows, whose code is not in this repo);
 * - a group's count in the "The nine groups" table differs from its rows.
 * Stdlib only, no browser: runs in check.yml on every pull request.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ID = String.raw`(?:DEV-)?[A-I]\d+`;
const catalog = readFileSync('docs/test-plan.md', 'utf8');

// Catalog rows: | ID | User does | Must be true | Runs on | Phone |
const rows = new Map();
for (const line of catalog.split('\n')) {
  const m = line.match(new RegExp(`^\\| (${ID}) \\|`));
  if (!m) continue;
  const cells = line.split('|').map((c) => c.trim());
  if (rows.has(m[1])) fail(`${m[1]} has two catalog rows`);
  rows.set(m[1], { runsOn: cells[4] ?? '' });
}

// Test IDs: a string literal that is an ID or starts with one, as a test title
// does ('A24 the recovery phrase…'), or a title built in a loop (['F16', …]).
const files = (dir) =>
  readdirSync(dir, { recursive: true }).filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => join(dir, f));
const tested = new Set();
for (const file of [...files('tests'), ...files('local-setup'), 'scripts/local.mjs', 'scripts/exit.mjs']) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(new RegExp(`['"\`](${ID})['"\` ]`, 'g'))) tested.add(m[1]);
}

const problems = [];
for (const id of tested) if (!rows.has(id)) problems.push(`${id}: a test, but no catalog row`);
for (const [id, { runsOn }] of rows) {
  const untestedOk = /^(\*?manual\*?|—)/.test(runsOn);
  if (!tested.has(id) && !untestedOk) problems.push(`${id}: a catalog row, but no test (Runs on: "${runsOn}")`);
}

// "The nine groups" table: | A | Getting in ... | 51 |
for (const m of catalog.matchAll(/^\| ([A-I]) \| [^|]+ \| (\d+) \|$/gm)) {
  const actual = [...rows.keys()].filter((id) => id.replace('DEV-', '')[0] === m[1]).length;
  if (actual !== Number(m[2])) problems.push(`group ${m[1]}: the table says ${m[2]} flows, the catalog has ${actual}`);
}

if (problems.length) fail(problems.join('\n'));
console.log(`catalog ok: ${rows.size} flows, ${tested.size} with tests in this repo`);

function fail(msg) {
  console.error(`docs/test-plan.md is out of step with the tests:\n${msg}`);
  process.exit(1);
}

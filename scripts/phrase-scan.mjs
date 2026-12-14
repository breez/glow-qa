#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Fails when any file under the given paths holds a stored phrase, whole or
 * any 4 of its words in a row, so a report is checked before it leaves the
 * runner. Only phrase words count toward a row, so a phrase split across HTML
 * tags or a JSON array is still caught. Zips (traces, Glow's logs) are read inside.
 * Screenshots are pixels and cannot be read: those are masked when taken.
 *
 *   node scripts/phrase-scan.mjs .qa-mainnet.json report
 */

const RUN = 4;
const [walletFile, ...roots] = process.argv.slice(2);
if (!walletFile || !roots.length) {
  console.error('Usage: node scripts/phrase-scan.mjs <wallet file> <path>...');
  process.exit(2);
}

const phrases = Object.values(JSON.parse(readFileSync(walletFile, 'utf8')))
  .map((w) => w?.phrase)
  .filter(Boolean)
  .map((p) => p.toLowerCase().split(/\s+/));
const runs = new Set(phrases.flatMap((words) => words.slice(0, -RUN + 1 || undefined).map((_, i) => words.slice(i, i + RUN).join(' '))));

const known = new Set(phrases.flat());
// Phrase words only, so markup between them (tags, JSON) does not break a run, as long as
// each is within GAP characters of the last: Glow's grid puts about 200 between two words.
const GAP = 300;
const leaks = (text) => {
  let run = [];
  let last = -Infinity;
  for (const m of text.toLowerCase().matchAll(/[a-z]+/g)) {
    if (!known.has(m[0])) continue;
    run = m.index - last > GAP ? [m[0]] : [...run.slice(-RUN + 1), m[0]];
    last = m.index + m[0].length;
    if (run.length === RUN && runs.has(run.join(' '))) return true;
  }
  return false;
};
const contents = (file) =>
  file.endsWith('.zip')
    ? execFileSync('unzip', ['-p', file], { maxBuffer: 1 << 30 }).toString('latin1')
    : readFileSync(file).toString('latin1');
const files = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(path.join(p, f))) : [p]);

const found = roots.flatMap(files).filter((file) => leaks(contents(file)));
if (found.length) {
  // File names only: the words themselves must not reach the log either.
  console.error(`A recovery phrase is in ${found.length} file(s); nothing may be published:\n${found.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`No phrase found in ${roots.join(', ')} (${phrases.length} wallet(s) checked).`);

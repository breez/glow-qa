#!/usr/bin/env node
/**
 * The Android run's report, from the results the checks wrote:
 *
 *   node android/report.mjs <dir> <report url>
 *
 * Reads <dir>/results.json and writes <dir>/README.md (the page GitHub shows
 * in the reports repo, pictures beside it) and <dir>/slack.txt (what Vadim
 * posts). One report for the checks and the screen tour together.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, url = ''] = process.argv.slice(2);
const file = path.join(dir, 'results.json');
if (!existsSync(file)) {
  console.error(`No results in ${dir}.`);
  process.exit(1);
}
const run = JSON.parse(readFileSync(file, 'utf8'));
const checks = run.checks ?? [];
const screens = run.tour ?? [];

const failed = checks.filter((c) => c.status === 'failed');
const passed = checks.filter((c) => c.status === 'passed');
const skipped = checks.filter((c) => c.status === 'skipped');
const bad = screens.filter((s) => s.problems?.length);
const ran = passed.length + failed.length;

const day = new Date(run.started ?? Date.now()).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/Sofia' });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const verdict = [];
if (failed.length) verdict.push(`${plural(failed.length, 'check')} failed`);
if (bad.length) verdict.push(`${plural(bad.length, 'screen')} with a problem`);
if (!ran && !screens.length) verdict.push('stopped before its checks');
const headline = verdict.length ? verdict.join(', ') : `all ${ran} checks passed`;
const app = run.app ? `Glow ${run.app.version} (release build)` : 'Glow (release build)';
const stopped = run.stopped ? `\n_The run stopped early: ${run.stopped}_` : '';

// Slack: the news only, the rest behind the link.
const slack = [`*Glow Android · ${day}: ${headline}*`];
slack.push(`${passed.length} of ${ran} checks passed · ${app} · test network · screen tour: ${plural(screens.length, 'screen')}, ${bad.length} with a problem${stopped}`);
if (failed.length) {
  slack.push('', '*Failed*');
  for (const c of failed) slack.push(`• *${c.id}* ${c.title}: ${c.detail}`);
}
if (bad.length) {
  slack.push('', '*Screens with a problem*');
  for (const s of bad) slack.push(`• ${s.screen}: ${s.problems.join('; ')}`);
}
if (skipped.length) slack.push('', `_Not checked: ${skipped.map((c) => `${c.id} (${c.detail})`).join(', ')}._`);
if (url) slack.push('', `<${url}|Full report>`);
writeFileSync(path.join(dir, 'slack.txt'), slack.join('\n') + '\n');

// The page: every check, then the tour. Pictures only where something was wrong.
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const mark = { passed: '✅', failed: '❌', skipped: '⚪' };
const md = [
  `# Glow Android, ${day}`,
  '',
  `${headline[0].toUpperCase()}${headline.slice(1)}. ${passed.length} of ${ran} checks passed on ${app}, on an Android emulator, on the test network (regtest).${stopped}`,
  '',
  `The checks are in the [Android plan](https://github.com/breez/glow-qa/blob/main/docs/android-plan.md).`,
  '',
  '## Checks',
  '',
  '| | ID | Check | What happened |',
  '|---|---|---|---|',
  ...checks.map((c) => `| ${mark[c.status] ?? ''} | ${c.id} | ${cell(c.title)} | ${cell(c.status === 'passed' ? c.detail || 'As it should be' : c.detail)}${c.more ? ` (${cell(c.more)})` : ''} |`),
  '',
];
for (const c of failed.filter((c) => c.picture)) md.push(`### ${c.id}`, '', `![${c.id}](${c.picture})`, '');
md.push('## Screen tour', '');
if (!screens.length) md.push('The tour did not run.', '');
for (const s of screens) {
  md.push(`- ${s.problems?.length ? '❌' : '✅'} ${s.screen}${s.problems?.length ? `: ${s.problems.join('; ')}` : ''}`);
}
md.push('');
for (const s of bad.filter((s) => s.picture)) md.push(`### ${s.screen}`, '', `![${s.screen}](${s.picture})`, '');
writeFileSync(path.join(dir, 'README.md'), md.join('\n'));
console.log(slack.join('\n'));

#!/usr/bin/env node
import assert from 'node:assert/strict';
import { render } from './run-report.mjs';

// One run: an exit bug, a test that needed fixing, a flaky check, a service down.
const cell = (status, extra = {}) => ({ status, reason: status === 'failed' ? 'Timed out' : undefined, ...extra });
const run = {
  date: '2026-12-15T06:12:00.000Z',
  app: 'https://glow-app.co',
  sha: 'abcdef1234',
  runUrl: 'https://github.com/breez/glow-qa/actions/runs/1',
  reportUrl: 'https://github.com/breez/glow-qa-reports/tree/main/runs/x',
  places: { 'chrome-phone': 'regtest', 'safari-phone': 'regtest', exit: 'regtest' },
  rows: [
    { id: 'A20', title: 'A20 leaving and coming back keeps the wallet signed in', area: 'Getting in and staying signed in', cells: { 'chrome-phone': cell('passed'), 'safari-phone': cell('failed', { screenshot: 'files/A20-safari-phone.png' }) } },
    { id: 'B24', title: 'B24 withdraws from a link @regtest', area: 'Receiving bitcoin', cells: { 'chrome-phone': cell('failed'), 'safari-phone': cell('failed') } },
    { id: 'G16', title: 'G16 in yen, the amount under the balance is whole yen', area: 'Balance and payment history', cells: { 'chrome-phone': cell('passed'), 'safari-phone': cell('passed') } },
    { id: 'H46', title: 'H46 an explanation alone is sent as feedback', area: 'Settings, buying bitcoin, error messages', cells: { 'chrome-phone': cell('passed'), 'safari-phone': cell('flaky') } },
    { id: 'I23', title: 'I23 once topped up, the exit carries on at the higher fee', area: 'Unilateral exit', cells: { exit: cell('failed', { screenshot: 'files/I23-exit.png', trace: 'too large to publish', traceNote: 'big.wasm' }) } },
  ],
  findings: [],
};
const bugs = {
  bugs: [{
    id: 'I23', title: 'An exit does not carry on after its fee is topped up', severity: 'high',
    impact: 'Someone raising their exit fee cannot finish moving their funds out.',
    wrong: 'After the top-up and Continue Exit, the exit screen never came back', should: 'The exit carries on at the higher fee',
    action: 'Glow team: look into the exit rebuild after a top-up',
    steps: ['A wallet holding funds, on the test network', 'Start an exit at Slow and pay its fee', 'Under Advanced, choose a higher fee and top up what Glow asks', 'Tap Continue Exit'],
    description: 'After topping up the fee and tapping Continue Exit, the exit screen never comes back. It should carry on at the higher fee. Until it does, someone raising their exit fee cannot finish moving their funds out.',
  }],
  not_tested: [{ key: 'B24', what: 'Withdraw links', why: 'The LNbits demo was down.', fix: 'It comes back by itself.' }],
};
const previous = {
  'test:G16': { title: 'Yen amounts are not grouped', ids: ['G16'], since: '2026-12-10', severity: 'low' },
  I23: { title: 'old wording', ids: ['I23'], since: '2026-12-14', severity: 'high' },
};

const judged = render(run, { bugs, previous, fixesPr: 'https://github.com/breez/glow-qa/pull/12' });
assert.match(judged.slack, /^\*Glow QA · Tuesday 15 Dec: 1 still open\*/);
assert.match(judged.slack, /\*Still open\*\n• \*An exit does not carry on after its fee is topped up\* _\(High severity, Unilateral exit, Chrome\)_\. Since Monday 14 Dec\./);
assert.match(judged.slack, /• ~Yen amounts are not grouped~/, 'G16 passed, so it is fixed');
assert.match(judged.readme, /~~Yen amounts are not grouped~~/);
assert.match(judged.readme, /1 check failed because of the test, not Glow/, 'A20: failed, not a bug, not a service');
assert.match(judged.slack, /_Not checked: Withdraw links\. The LNbits demo was down\._/);
// New today: the full write-up.
const first = render(run, { bugs });
assert.match(first.slack, /: 1 new problem\*/);
assert.match(first.slack, /_\(High severity, Unilateral exit, Chrome\)_\n {4}After topping up the fee and tapping Continue Exit, the exit screen never comes back\. It should carry on/);
assert.doesNotMatch(first.slack + first.readme, /Why it matters|What happened/, 'prose, not labels');
assert.match(first.readme, /### An exit does not carry on after its fee is topped up\n\n> \[!CAUTION\]\n> \*\*High severity\*\*: money or access at risk · Unilateral exit · Chrome · test network · New today\n\nAfter topping up the fee/);
assert.match(first.readme, /\*\*Steps to reproduce\*\*\n\n1\. A wallet holding funds, on the test network\.\n2\. Start an exit/);
assert.match(first.readme, /- \*\*Expected:\*\* The exit carries on at the higher fee\.\n- \*\*Actual:\*\* After the top-up and Continue Exit, the exit screen never came back\.\n- \*\*Environment:\*\* Chrome at phone size, on the test network, glow-app\.co\n- \*\*Next step:\*\* Glow team/);
assert.match(first.readme, /^> \[!CAUTION\]\n> \*\*Action needed: 1 problem in Glow\*\*/m);
// Without the AI's paragraph, its parts still read as sentences.
const bare = render(run, { bugs: { bugs: [{ ...bugs.bugs[0], description: undefined }] } });
assert.match(bare.slack, /After the top-up and Continue Exit, the exit screen never came back\. Expected: The exit carries on at the higher fee\. Someone raising/);
assert.match(judged.readme, /Not checked: Withdraw links/);
assert.match(judged.readme, /1 check failed once, then passed on retry/);
assert.doesNotMatch(judged.slack, /\bI23\b|\bA20\b/, 'no IDs in Slack');
assert.match(judged.readme, /trace too large to publish\. What filled it:/);
assert.doesNotMatch(judged.summary, /exit/i, 'the public page names no problem');
assert.deepEqual(Object.keys(judged.open), ['I23']);
assert.equal(judged.open.I23.since, '2026-12-14');

// Nobody read the failures: each one shows, unjudged.
const raw = render(run);
assert.match(raw.slack, /\*Glow QA · Tuesday 15 Dec: 3 failures to review\*/);
assert.match(raw.slack, /Once topped up, the exit carries on at the higher fee/);
assert.match(raw.readme, /\*\*Next step.\*\* QA: decide whether this is Glow or the test/);

// Everything passed.
const clear = render({ ...run, rows: run.rows.filter((r) => r.id === 'G16') });
assert.match(clear.slack, /\*Glow QA · Tuesday 15 Dec: no problems\*/);
assert.match(clear.slack, /2 of 2 checks passed/);

// Fonts: today's changes in full, earlier ones in a line; a check that could not run stops nothing.
const fonts = { changes: [
  { text: 'Send dialog, button: 14px → 16px', file: 'src/SendDialog.tsx', since: '2026-12-15' },
  { text: 'Font file removed: Manrope', since: '2026-12-14' },
] };
const passing = { ...run, rows: run.rows.filter((r) => r.id === 'G16') };
const changed = render(passing, { fonts });
assert.match(changed.slack, /: no problems, fonts changed\*/);
assert.match(changed.slack, /\*Font changes to approve or report: 2\*\n• Send dialog, button: 14px → 16px\n• 1 waiting since Monday 14 Dec\n/);
assert.match(changed.slack, /approve-fonts\.yml\|Approve the fonts>/);
assert.match(changed.readme, /- Send dialog, button: 14px → 16px \(`src\/SendDialog\.tsx`\), since Tuesday 15 Dec\n- Font file removed: Manrope, since Monday 14 Dec/);
assert.doesNotMatch(render(passing, { fonts: { changes: [fonts.changes[1]] } }).slack, /fonts changed/);
assert.match(render(passing, { fonts: { changes: [], error: 'GitHub answered 502' } }).slack, /: no problems\*[^]*_Not checked: Glow's fonts\. GitHub answered 502\._/);
assert.equal(render(passing, { fonts: { changes: [] } }).slack, render(passing).slack, 'no changes, nothing said');

assert.match(clear.readme, /> \[!TIP\]\n> \*\*All clear/);
assert.match(raw.readme, /- \*\*Actual:\*\* the check failed with `Timed out`/);
assert.doesNotMatch(first.slack + judged.slack + judged.readme + raw.slack + clear.slack + judged.summary, /[\u{1F300}-\u{1FAFF}\u26AA]/u, 'no emojis');
if (process.argv.includes('--show')) console.log(first.slack, '\n-----\n', judged.slack, '\n-----\n', raw.slack, '\n-----\n', clear.slack);
console.log('run-report: ok');

// Mondays: how the weekend's exit ended, and only then.
const landed = render({ ...run, weekendExit: { ok: true, text: 'The weekend exit landed on Sunday 02:10 UTC: ₿41842 back in the wallet' } }, { bugs });
assert.match(landed.slack, /: 1 new problem\*\n.*\n\nThe weekend exit landed on Sunday 02:10 UTC: ₿41842 back in the wallet\.\n/);
assert.match(landed.readme, /## Weekend exit\n\nThe weekend exit landed/);
const stalled = render({ ...run, weekendExit: { ok: false, text: 'The weekend exit did not run' } }, { bugs: { bugs: [] } });
assert.match(stalled.slack, /^\*Glow QA · Tuesday 15 Dec: no problems, the weekend exit needs a look\*/);
assert.doesNotMatch(first.slack + first.readme, /weekend exit/i);

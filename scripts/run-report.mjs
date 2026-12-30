#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A run's report for people: Glow problems first, each with why it matters
 * and what to do next, then what needs nothing from the Glow team, then the
 * detail. Built from the run (run.json, written by scripts/report.mjs), the
 * AI's reading of its failures (bugs.json, optional), the problems still
 * open after the last run (open-problems.json, optional) and what the font
 * check found (font-check.mjs's --out, optional).
 *
 *   node scripts/run-report.mjs <report dir> [bugs.json] [previous open-problems.json] [fonts.json]
 *
 * Writes README.md (the private report), slack.txt, summary.md (the public run
 * page: verdict and counts only) and open-problems.json (for the next run).
 */

const SEVERITY = {
  high: { alert: 'CAUTION', rank: 0, label: 'High severity', means: 'money or access at risk' },
  medium: { alert: 'WARNING', rank: 1, label: 'Medium severity', means: 'a feature does not work' },
  low: { alert: 'NOTE', rank: 2, label: 'Low severity', means: 'wording or layout' },
  unreviewed: { alert: 'IMPORTANT', rank: 3, label: 'Not reviewed', means: 'a failure nobody has judged yet' },
};
const APPROVE_FONTS = 'https://github.com/breez/glow-qa/actions/workflows/approve-fonts.yml';
const NETWORK = { regtest: 'test network', mainnet: 'mainnet', local: 'local test network' };
const BROWSER = (project) => (/safari/.test(project) ? 'Safari' : 'Chrome');

const clean = (title) =>
  title
    .replace(/^(DEV-)?[A-Z]{1,3}\d+[a-z]?\s+/, '')
    .replace(/\s*@\S+/g, '')
    .replace(/^./, (c) => c.toUpperCase());
const day = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sentence = (text) => (/[.!?)]$/.test(text) ? text : `${text}.`);
/** A problem in prose: the AI's own paragraph, else its parts joined. An unreviewed failure has only a test error, so none. */
const prose = (p) =>
  p.severity === 'unreviewed'
    ? ''
    : p.description ?? [p.wrong && sentence(p.wrong), p.should && `Expected: ${sentence(p.should)}`, p.impact && sentence(p.impact)].filter(Boolean).join(' ');

export function render(run, { bugs = null, previous = {}, fixesPr = null, fonts = null } = {}) {
  const today = run.date.slice(0, 10);
  const rows = run.rows;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const status = (row) => {
    const s = Object.values(row.cells).map((c) => c.status);
    return s.includes('failed') ? 'failed' : s.includes('flaky') ? 'flaky' : s.every((x) => x === 'skipped') ? 'skipped' : 'passed';
  };
  const where = (ids) => {
    const cells = ids.flatMap((id) => Object.entries(byId.get(id)?.cells ?? {})).filter(([, c]) => c.status === 'failed' || c.status === 'flaky');
    return {
      browsers: [...new Set(cells.map(([p]) => BROWSER(p)))],
      networks: [...new Set(cells.map(([p]) => NETWORK[run.places[p]] ?? run.places[p]))],
      shots: cells.filter(([, c]) => c.screenshot || c.traceNote).map(([p, c]) => ({ browser: BROWSER(p), file: c.screenshot, trace: c.trace, traceNote: c.traceNote })),
      area: byId.get(ids[0])?.area,
    };
  };

  // Problems in Glow: what the AI confirmed, or every failure when nobody judged them.
  const judged = !!bugs;
  const problems = judged
    ? (bugs.bugs ?? []).map((b) => {
        const ids = b.ids ?? [b.id];
        return {
          key: b.id ?? `area:${b.area}`, ids, title: b.title, severity: SEVERITY[b.severity] ? b.severity : 'medium',
          description: b.description, steps: b.steps, impact: b.impact, wrong: b.wrong, should: b.should, action: b.action, flaky: b.flaky, ...where(ids),
        };
      })
    : rows.filter((r) => status(r) === 'failed').map((r) => ({
        key: `test:${r.id}`, ids: [r.id], title: clean(r.title), severity: 'unreviewed',
        wrong: Object.values(r.cells).find((c) => c.status === 'failed')?.reason, action: 'QA: decide whether this is Glow or the test', ...where([r.id]),
      }));
  problems.sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);
  for (const p of problems) p.since = previous[p.key]?.since ?? today;

  // Not Glow problems: the rest of what did not pass cleanly.
  const notTested = bugs?.not_tested ?? [];
  const covered = new Set([...problems.flatMap((p) => p.ids), ...notTested.flatMap((n) => String(n.key).split(/\s+/))]);
  const unexplained = judged ? rows.filter((r) => status(r) === 'failed' && !covered.has(r.id)) : [];
  const flaky = rows.filter((r) => status(r) === 'flaky' && !covered.has(r.id));
  const fixed = Object.entries(previous)
    .filter(([key]) => !problems.some((p) => p.key === key))
    .filter(([, p]) => p.ids.every((id) => byId.has(id) && status(byId.get(id)) === 'passed'))
    .map(([, p]) => p);

  const counted = rows.flatMap((r) => Object.values(r.cells)).filter((c) => c.status !== 'skipped');
  const passed = counted.filter((c) => c.status !== 'failed').length;
  const rate = counted.length ? Math.floor((passed / counted.length) * 100) : 0;
  const urgent = bugs?.urgent || (bugs?.regtest_down ? 'The test network was down for the whole run, so nothing could be judged' : null);
  const serious = problems.filter((p) => p.severity === 'high' || p.severity === 'medium').length;
  const verdict = urgent
    ? { text: urgent, short: 'nothing could be judged' }
    : serious
      ? { text: `Action needed: ${plural(serious, 'problem')} in Glow`, short: `${plural(serious, 'problem')} to fix` }
      : problems.some((p) => p.severity === 'unreviewed')
        ? { text: `${plural(problems.length, 'failure')} not reviewed yet`, short: `${plural(problems.length, 'failure')} to review` }
        : problems.length
          ? { text: `${plural(problems.length, 'minor problem')} in Glow`, short: plural(problems.length, 'minor problem') }
          : { text: 'All clear: no problems in Glow', short: 'no problems' };
  const scope = `${passed} of ${counted.length} checks passed (${rate}%) · ${run.app.replace(/^https?:\/\//, '')} · ${list([...new Set(Object.values(run.places).map((p) => NETWORK[p] ?? p))])}`;
  const sinceText = (p) => (p.since === today ? 'New today' : `Open since ${day(p.since)}`);
  const seen = (p) => [p.area, list(p.browsers), list(p.networks)].filter(Boolean).join(' · ');
  const noAction = [
    unexplained.length ? `${plural(unexplained.length, 'check')} failed because of the test, not Glow${fixesPr ? '. The fixes wait for review' : ''}` : null,
    ...notTested.map((n) => `Not checked: ${n.what}. ${n.why}`),
    flaky.length ? `${plural(flaky.length, 'check')} failed once, then passed on retry` : null,
    fonts?.error ? `Not checked: Glow's fonts. ${fonts.error}` : null,
  ].filter(Boolean);

  // Slack: the hook. New problems in full, ones already reported in a line, the rest in the report.
  const fresh = problems.filter((p) => p.since === today);
  const stale = problems.filter((p) => p.since !== today);
  const unreviewed = problems.every((p) => p.severity === 'unreviewed');
  const headline = urgent
    ? verdict.short
    : !problems.length
      ? `no problems${fixed.length ? `, ${plural(fixed.length, 'fixed')} since the last run` : ''}`
      : unreviewed
        ? verdict.short
        : [fresh.length && `${fresh.length} new ${fresh.length === 1 ? 'problem' : 'problems'}`, stale.length && `${stale.length} still open`].filter(Boolean).join(', ');
  // Font changes are neither problems nor fine: the tester approves or reports them.
  const fontChanges = fonts?.changes ?? [];
  const newFonts = fontChanges.filter((c) => c.since === today);
  const oldFonts = fontChanges.filter((c) => c.since !== today);
  const slack = [`*Glow QA · ${day(run.date)}: ${headline}${newFonts.length ? ', fonts changed' : ''}*`, scope];
  const tag = (p) => `_(${[SEVERITY[p.severity].label, p.area, list(p.browsers)].filter(Boolean).join(', ')}${p.flaky ? ', some of the time' : ''})_`;
  if (fresh.length) slack.push('', '*New*');
  for (const p of fresh) {
    slack.push(`• *${p.title}* ${tag(p)}`);
    if (prose(p)) slack.push(`    ${prose(p)}${p.flaky ? ' It happens some of the time.' : ''}`);
  }
  if (stale.length) slack.push('', '*Still open*', ...stale.map((p) => `• *${p.title}* ${tag(p)}. Since ${day(p.since)}.`));
  if (fixed.length) slack.push('', '*Fixed since the last run*', ...fixed.map((p) => `• ~${p.title}~`));
  if (fontChanges.length) {
    const plain = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    slack.push('', `*Font changes to approve or report: ${fontChanges.length}*`, ...newFonts.slice(0, 5).map((c) => `• ${plain(c.text)}`));
    if (newFonts.length > 5) slack.push(`• ${newFonts.length - 5} more in the full report`);
    if (oldFonts.length) slack.push(`• ${oldFonts.length} waiting since ${day(oldFonts.map((c) => c.since).sort()[0])}`);
  }
  if (noAction.length) slack.push('', ...noAction.map((n) => `_${sentence(n)}_`));
  const links = [fontChanges.length && `<${APPROVE_FONTS}|Approve the fonts>`, fixesPr && `<${fixesPr}|Test fixes to review>`, run.reportUrl && `<${run.reportUrl}|Full report>`].filter(Boolean);
  if (links.length) slack.push('', links.join(' · '));

  // Mondays: how the weekend's exit ended (scripts/weekend-exit.mjs), right under the headline.
  const exit = run.weekendExit;
  if (exit) slack.splice(2, 0, '', sentence(exit.text));
  if (exit && !exit.ok) slack[0] = slack[0].replace(/\*$/, ', the weekend exit needs a look*');

  // README
  const md = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  // GitHub's alert boxes carry the colour, so a severity is seen before it is read.
  const alert = (type, lines) => [`> [!${type}]`, ...lines.map((l) => `> ${l}`)];
  const verdictAlert = urgent ? 'IMPORTANT' : serious ? 'CAUTION' : problems.length ? (unreviewed ? 'IMPORTANT' : 'NOTE') : 'TIP';
  const out = [`# Glow QA · ${day(run.date)}`, '', ...alert(verdictAlert, [`**${verdict.text}**`, scope]), ''];
  out.push(
    '| Problems in Glow | Fixed since last run | No action needed | Observations |',
    '|:-:|:-:|:-:|:-:|',
    `| ${problems.length} | ${fixed.length} | ${noAction.length} | ${run.findings.length} |`,
  );
  if (exit) out.push('', '## Weekend exit', '', `${sentence(exit.text)} Checks I19 to I21 and I24: [log and screenshots](https://github.com/breez/glow-qa-reports/tree/weekend-exit).`);
  if (problems.length) {
    out.push('', '## Problems in Glow');
    for (const p of problems) {
      const s = SEVERITY[p.severity];
      out.push('', `### ${p.title}`, '', ...alert(s.alert, [`**${s.label}**: ${s.means} · ${seen(p)} · ${sinceText(p)}`]), '');
      if (prose(p)) out.push(`${prose(p)}${p.flaky ? ' This happens some of the time, not every run.' : ''}`, '');
      if (p.steps?.length) out.push('**Steps to reproduce**', '', ...p.steps.map((step, i) => `${i + 1}. ${sentence(step)}`), '');
      const environment = `${list(p.browsers)} at phone size, on the ${list(p.networks)}, ${run.app.replace(/^https?:\/\//, '')}`;
      out.push(
        ...[
          p.should && `- **Expected:** ${sentence(p.should)}`,
          p.severity === 'unreviewed' ? p.wrong && `- **Actual:** the check failed with \`${md(p.wrong)}\`` : p.wrong && `- **Actual:** ${sentence(p.wrong)}${p.flaky ? ' Some of the time.' : ''}`,
          `- **Environment:** ${environment}`,
          p.action && `- **Next step:** ${p.action}`,
        ].filter(Boolean),
        '',
      );
      const shots = p.shots.filter((x) => x.file);
      if (shots.length) out.push(`<table><tr>${shots.map((x) => `<td align="center"><img src="${x.file}" width="240" alt="${x.browser}"><br><sub>${x.browser}</sub></td>`).join('')}</tr></table>`, '');
      const traces = p.shots.filter((x) => x.trace && x.trace !== 'too large to publish');
      out.push('<details><summary>For QA: checks and traces</summary>', '', `Checks: ${p.ids.join(', ')}.`);
      if (traces.length) out.push('', `Traces: ${traces.map((x) => `[${x.browser}](${x.trace})`).join(', ')}. Open them in [trace.playwright.dev](https://trace.playwright.dev); the file stays on your machine.`);
      for (const x of p.shots.filter((x) => x.traceNote)) out.push('', `${x.browser} trace too large to publish. What filled it:`, '', '```', x.traceNote, '```');
      out.push('', '</details>');
    }
  }
  if (fixed.length) out.push('', '## Fixed since the last run', '', ...fixed.map((p) => `- ~~${p.title}~~ (open since ${day(p.since)})`));
  if (fontChanges.length)
    out.push('', '## Font changes to approve or report', '', `Glow's fonts differ from the approved list. If all of these are meant, [approve them](${APPROVE_FONTS}) with **Run workflow**. If one is not, report it: it leaves this list once Glow is fixed.`, '',
      ...fontChanges.map((c) => `- ${c.text}${c.file ? ` (\`${c.file}\`)` : ''}, since ${day(c.since)}`));
  if (noAction.length) out.push('', '## No action for the Glow team', '', ...noAction.map((n) => `- ${n}${fixesPr && n.includes('because of the test') ? ` ([review the fixes](${fixesPr}))` : ''}`));
  if (run.findings.length) {
    out.push('', '## Worth a look', '', 'Things passing checks noticed. Not failures.');
    for (const f of run.findings) out.push('', `- ${f.text} (${f.area}, ${BROWSER(f.project)})`, ...(f.shot ? ['', `  <img src="${f.shot}" width="240">`] : []));
  }

  const areas = [...new Set(rows.map((r) => r.area))];
  out.push('', '## By area', '', '| Area | Checks passed | Status |', '|---|:-:|---|');
  for (const area of areas) {
    const cells = rows.filter((r) => r.area === area).flatMap((r) => Object.values(r.cells)).filter((c) => c.status !== 'skipped');
    const open = problems.filter((p) => p.area === area);
    const failed = cells.some((c) => c.status === 'failed');
    const state = open.length
      ? `${plural(open.length, 'problem')} (${list([...new Set(open.map((p) => SEVERITY[p.severity].label))])})`
      : failed ? 'Failures, none in Glow' : 'OK';
    out.push(`| ${area} | ${cells.filter((c) => c.status !== 'failed').length} of ${cells.length} | ${state} |`);
  }

  const SIGN = { passed: '✓', failed: '✗', flaky: '~', skipped: '–' };
  const cols = Object.keys(run.places);
  out.push('', '<details><summary>Every check</summary>', '', `Columns: ${cols.map((c) => `${BROWSER(c)} on ${NETWORK[run.places[c]] ?? run.places[c]} (${c})`).join(', ')}. ✓ passed, ✗ failed, ~ passed on retry, – not run.`, '');
  out.push(`| ID | Check | ${cols.map((_, i) => i + 1).join(' | ')} |`, `|---|---|${cols.map(() => ':-:').join('|')}|`);
  for (const r of rows) out.push(`| ${r.id} | ${md(clean(r.title))} | ${cols.map((c) => SIGN[r.cells[c]?.status] ?? '').join(' | ')} |`);
  out.push('', '</details>', '', '<details><summary>Interactive report</summary>', '', "Playwright's own report, with every step and retry, is in `html/`. GitHub does not show it here. Pull this repo, then from a glow-qa checkout run `npx playwright show-report <this run folder>/html/<one folder>`.", '', '</details>', '', `<sub>${[`App: ${run.app}`, run.sha && `suite ${run.sha.slice(0, 7)}`, run.runUrl && `[run log](${run.runUrl})`].filter(Boolean).join(' · ')}</sub>`);

  // Public: counts only, the problems stay in the private report.
  const summary = [`### Glow QA · ${day(run.date)}: ${verdict.text}`, '', scope];
  if (run.reportUrl) summary.push('', `[Full report](${run.reportUrl}) (Breez members only)`);

  const open = Object.fromEntries(problems.map((p) => [p.key, { title: p.title, ids: p.ids, since: p.since, severity: p.severity }]));
  return { readme: out.join('\n') + '\n', slack: slack.join('\n') + '\n', summary: summary.join('\n') + '\n', open };
}

const readJson = (file) => (file ? readFile(file, 'utf8').then(JSON.parse, () => null) : Promise.resolve(null));

export async function writeReport(dir, { bugsFile, previousFile, fontsFile } = {}) {
  const run = JSON.parse(await readFile(path.join(dir, 'run.json'), 'utf8'));
  run.weekendExit = await readJson(process.env.WEEKEND_EXIT);
  const result = render(run, {
    bugs: await readJson(bugsFile),
    previous: (await readJson(previousFile)) ?? {},
    fixesPr: process.env.FIXES_PR || null,
    // Asked for but not there: the check was stopped before it could say.
    fonts: fontsFile ? ((await readJson(fontsFile)) ?? { error: 'The check did not finish' }) : null,
  });
  await writeFile(path.join(dir, 'README.md'), result.readme);
  await writeFile(path.join(dir, 'slack.txt'), result.slack);
  await writeFile(path.join(dir, 'summary.md'), result.summary);
  await writeFile(path.join(dir, 'open-problems.json'), JSON.stringify(result.open, null, 2) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, bugsFile, previousFile, fontsFile] = process.argv.slice(2);
  if (!dir) {
    console.error('usage: run-report.mjs <report dir> [bugs.json] [open-problems.json] [fonts.json]');
    process.exit(1);
  }
  await writeReport(dir, { bugsFile, previousFile, fontsFile });
}

#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Reads what every project recorded and lays it out as a grid: one row per
 * test, one column per project.
 *
 * The pattern is the point. Failing in both columns is the app; failing in one
 * is that browser. A flat list of failures hides the
 * difference, which is why an unattended run needs this and a watched one does
 * not.
 */

// The exit's start and its checks report on their own, days after the run
// they belong to, from their own folder (scripts/exit.mjs).
const RUNS = process.env.GLOW_RUNS ?? 'artifacts/runs';
const ORDER = [
  'chrome-phone',
  'safari-phone',
  'pair-chrome',
  'pair-safari',
  'chain',
  'chrome-phone-mainnet',
  'safari-phone-mainnet',
  'mainnet-pair-chrome',
  'mainnet-pair-safari',
  'mainnet-chain',
  'exit',
  'exit-start',
  'exit-watch',
  'local',
];

/** Which place each project runs in. The steps of a run belong to none. */
const PLACE = {
  'chrome-phone': 'regtest',
  'safari-phone': 'regtest',
  'pair-chrome': 'regtest',
  'pair-safari': 'regtest',
  chain: 'regtest',
  'chrome-phone-mainnet': 'mainnet',
  'safari-phone-mainnet': 'mainnet',
  'mainnet-pair-chrome': 'mainnet',
  'mainnet-pair-safari': 'mainnet',
  'mainnet-chain': 'mainnet',
  exit: 'regtest',
  'exit-start': 'regtest',
  'exit-watch': 'regtest',
  // Glow's own test network on this laptop (scripts/local.mjs).
  local: 'local',
};
const MARK = { passed: '  .  ', failed: ' FAIL', flaky: 'flaky', skipped: ' -   ' };

/** The nine group names, read from src/utils/groups.ts so they are written once. */
const GROUP_NAMES = Object.fromEntries(
  [...(await readFile('src/utils/groups.ts', 'utf8')).matchAll(/^\s+([A-Z]): '([^']+)',$/gm)].map((m) => [m[1], m[2]])
);
const groupOf = (id) => {
  const letter = id.replace(/^DEV-/, '').match(/^[A-Z]/)?.[0];
  return letter && GROUP_NAMES[letter] ? `${letter}. ${GROUP_NAMES[letter]}` : 'Other';
};

const runs = await readdir(RUNS).catch(() => []);
if (!runs.length) {
  console.log('No results to report.');
  await recordWhereItRan([]);
  process.exit(0);
}

const tests = [];
for (const file of runs.filter((f) => f.endsWith('.json'))) {
  tests.push(...JSON.parse(await readFile(path.join(RUNS, file), 'utf8')));
}
// The steps of a run (top-up, mainnet check and end) are not flows.
tests.splice(0, tests.length, ...tests.filter((t) => PLACE[t.project]));

const projects = ORDER.filter((p) => tests.some((t) => t.project === p));
const byId = new Map();
for (const t of tests) {
  const row = byId.get(t.id) ?? { id: t.id, title: t.title, group: t.group ?? groupOf(t.id), cells: {} };
  row.cells[t.project] = t;
  byId.set(t.id, row);
}

const rows = [...byId.values()].sort((a, b) => collate(a.id) - collate(b.id) || a.id.localeCompare(b.id));
const failing = rows.filter((r) => Object.values(r.cells).some((c) => c.status === 'failed'));

const width = Math.max(...rows.map((r) => label(r).length), 10);
const head = projects.map((p) => short(p).padStart(5)).join(' ');

console.log(`\n${''.padEnd(width)}  ${head}`);
console.log('-'.repeat(width + 2 + head.length));

let group = null;
for (const row of rows) {
  if (row.group !== group) {
    group = row.group;
    console.log(`\n${group}`);
  }
  const cells = projects.map((p) => (MARK[row.cells[p]?.status] ?? '     ').padStart(5)).join(' ');
  console.log(`${label(row).padEnd(width)}  ${cells}`);
}

console.log(`\n${'-'.repeat(width + 2 + head.length)}`);
for (const [status, mark] of [['passed', '.'], ['failed', 'FAIL'], ['flaky', 'flaky'], ['skipped', '-']]) {
  const n = tests.filter((t) => t.status === status).length;
  if (n) console.log(`${mark.padStart(5)}  ${n} ${status}`);
}

if (failing.length) {
  console.log(`\n${failing.length} test${failing.length === 1 ? '' : 's'} failing:\n`);
  for (const row of failing) {
    const where = projects.filter((p) => row.cells[p]?.status === 'failed');
    console.log(`  ${row.id}  ${row.title}`);
    const ran = projects.filter((p) => row.cells[p]);
    console.log(`      on: ${where.join(', ')}${pattern(where, ran)}`);
    const reason = row.cells[where[0]]?.reason;
    if (reason) console.log(`      ${reason}`);
    console.log();
  }
}

// What passing tests noted for the team, each with its screenshot.
const findings = tests.filter((t) => t.findings?.length);
if (findings.length) {
  console.log(`\nFindings to pass on (${findings.length}):\n`);
  for (const t of findings) for (const f of t.findings) console.log(`  ${t.id} (${short(t.project)})  ${f}`);
}

await writeFile('artifacts/matrix.json', JSON.stringify({ projects, rows }, null, 2));
if (process.env.GLOW_REPORT_DIR) await writeRunReport(process.env.GLOW_REPORT_DIR);

await recordWhereItRan(rows);
await reportMainnetSpend();
await reportLnbits();
await reportStackerNews();

/**
 * The table the plan asks for: one row per flow, one column per place, each
 * cell the last result there and when. Kept in results/ from run to run, so a
 * flow that ran on mainnet last week still shows it after today's regtest run.
 *
 * Within a place, a flow has passed only if every browser that ran it passed.
 */
async function recordWhereItRan(rows) {
  const FILE = 'results/where-it-ran.json';
  // A run's plan says what it skipped; the exit's own reports have none.
  const plan = process.env.GLOW_RUNS
    ? null
    : JSON.parse(await readFile('artifacts/plan.json', 'utf8').catch(() => 'null'));
  const table = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));
  const today = new Date().toISOString().slice(0, 10);

  for (const row of rows) {
    const byPlace = {};
    for (const [project, cell] of Object.entries(row.cells)) {
      (byPlace[PLACE[project]] ??= []).push({ project, ...cell });
    }
    const entry = (table[row.id] ??= { title: row.title });
    entry.title = row.title;
    // Outside a planned run (the local flows, a one-off), a flow that ran
    // somewhere can run there: the next plan says the rest.
    for (const place of Object.keys(byPlace)) {
      if (!(entry.places ?? []).includes(place)) entry.places = [...(entry.places ?? []), place];
    }
    for (const [place, cells] of Object.entries(byPlace)) {
      const ran = cells.filter((c) => c.status !== 'skipped');
      if (!ran.length) {
        entry[place] = { ...(entry[place] ?? {}), note: cells[0].reason ?? 'skipped', noteOn: today };
        continue;
      }
      const failed = ran.filter((c) => c.status === 'failed').map((c) => short(c.project));
      entry[place] = failed.length
        ? { result: 'failed', on: today, where: failed }
        : { result: 'passed', on: today };
    }
  }

  // Flows the plan skipped never reached a browser, and flows it moved down
  // their list never reached the place above: say why, keep the last result.
  for (const skip of plan?.skipped ?? []) {
    const entry = (table[skip.id] ??= { title: skip.title });
    for (const place of plan.flows[skip.id]?.places ?? []) {
      entry[place] = { ...(entry[place] ?? {}), note: skip.reason, noteOn: today };
    }
  }
  for (const move of plan?.moved ?? []) {
    const entry = (table[move.id] ??= { title: plan.flows[move.id]?.title ?? move.id });
    entry[move.place] = { ...(entry[move.place] ?? {}), note: move.reason, noteOn: today };
  }
  for (const [id, flow] of Object.entries(plan?.flows ?? {})) {
    if (!table[id]) continue;
    table[id].places = flow.places;
    table[id].why = flow.why ?? undefined;
  }

  await mkdir('results', { recursive: true });
  await writeFile(FILE, JSON.stringify(table, null, 2));
  await writeFile('results/where-it-ran.md', whereItRanTable(table));
  console.log(`Where each flow last ran: results/where-it-ran.md`);
}

function whereItRanTable(table) {
  const PLACES = [['mainnet', 'Mainnet'], ['regtest', 'Hosted regtest'], ['local', 'Local']];
  const cell = (entry, place) => {
    const at = entry[place];
    if (!(entry.places ?? ['regtest']).includes(place)) {
      // Only the few local-only flows run locally; every other row leaves the column empty.
      if (place === 'local') return '';
      return place === 'mainnet' && entry.why ? `can't run there (${entry.why})` : "can't run there";
    }
    if (!at?.result) return at?.note ? `not run yet (${at.note})` : 'not run yet';
    const mark = at.result === 'passed' ? `✓ ${at.on}` : `✗ ${at.on}${at.where ? ` (${at.where.join(', ')})` : ''}`;
    return at.note && at.noteOn > at.on ? `${mark}; last skipped: ${at.note}` : mark;
  };
  const ids = Object.keys(table).sort((a, b) => collate(a) - collate(b) || a.localeCompare(b));
  const rows = [];
  let group = null;
  for (const id of ids) {
    if (groupOf(id) !== group) {
      group = groupOf(id);
      rows.push(`| **${group}** |${PLACES.map(() => ' ').join('|')}|`);
    }
    const entry = table[id];
    const title = entry.title.replace(/\|/g, '/');
    rows.push(`| ${title} | ${PLACES.map(([place]) => cell(entry, place)).join(' | ')} |`);
  }
  const lines = [
    '# Where each flow last ran',
    '',
    `Updated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}.`,
    '',
    `| Flow | ${PLACES.map(([, label]) => label).join(' | ')} |`,
    `|---|${PLACES.map(() => '---').join('|')}|`,
    ...rows,
  ];
  return lines.join('\n') + '\n';
}

/** What the run cost, from the mainnet wallets read before and after. */
async function reportMainnetSpend() {
  if (process.env.GLOW_NO_SPEND === '1') return;
  const read = (f) => readFile(f, 'utf8').then(JSON.parse).catch(() => null);
  const [start, end] = await Promise.all([read('artifacts/mainnet-start.json'), read('artifacts/mainnet-end.json')]);
  if (!start || !end) return;
  const spent = start.a + start.b - end.a - end.b;
  const onTheWay = end.aPending
    ? ` That counts ${end.aPending} deposit${end.aPending === 1 ? '' : 's'} still on the way back to A as spent.`
    : '';
  console.log(
    `\nMainnet: wallet A went from ${start.a} to ${end.a} sats, B from ${start.b} to ${end.b}. ` +
      `This run spent ${spent} sats.${onTheWay}`
  );
}

/**
 * What a failure's spread suggests, among the projects the test ran in. A
 * pair test runs in `pair-chrome` and `pair-safari` (on mainnet,
 * `mainnet-pair-chrome` and `mainnet-pair-safari`), sending from a different
 * browser in each, so one failing there points at that browser too.
 */
function pattern(where, ran) {
  if (where.length === ran.length && ran.length > 1) return '  (everywhere: the app, not the browser)';
  if (where.length !== 1) return '';
  if (where[0].includes('chrome')) return '  (Chrome only)';
  if (where[0].includes('safari')) return '  (Safari only: an engine problem)';
  return '';
}

function label(row) {
  return `  ${row.id}`;
}

function short(project) {
  return {
    'chrome-phone': 'C',
    'safari-phone': 'S',
    'pair-chrome': 'P-C',
    'pair-safari': 'P-S',
    'chrome-phone-mainnet': 'MN-C',
    'safari-phone-mainnet': 'MN-S',
    'mainnet-pair-chrome': 'MNP-C',
    'mainnet-pair-safari': 'MNP-S',
    'mainnet-chain': 'MN-OC',
    exit: 'EX',
    'exit-start': 'EX-S',
    'exit-watch': 'EX-W',
    local: 'LOC',
  }[project] ?? project;
}

/**
 * Group letter first, then the number, so A2 sorts before A10. A developer
 * flow shares its group's numbering, so DEV-H27 sits right after H26.
 */
function collate(id) {
  const m = id.match(/^(DEV-)?([A-Z])(\d+)/);
  if (!m) return 1e9;
  return m[2].charCodeAt(0) * 1000 + Number(m[3]);
}

/**
 * The LNbits demo server (src/utils/lnbits.ts): whether it was down for any
 * test, and what B27's wallet there holds. The tester asked to hear about both at
 * the end of a run (2026-10-15).
 */
async function reportStackerNews() {
  const notes = await readFile('artifacts/stackernews.json', 'utf8').then(JSON.parse).catch(() => null);
  if (notes?.down?.length) {
    console.log(`\nStacker News was down: ${notes.down.join(', ')} could not use it.`);
  }
}


async function reportLnbits() {
  const notes = await readFile('artifacts/lnbits.json', 'utf8').then(JSON.parse).catch(() => null);
  if (!notes) return;
  if (notes.down?.length) {
    console.log(`\nLNbits demo server was down: ${notes.down.join(', ')} could not use it.`);
  }
  if (notes.wiped?.length) {
    console.log(`\nLNbits had wiped the ${notes.wiped.join(' and ')} wallet; a new one was opened.`);
  }
  if (typeof notes.fundedSats === 'number') {
    console.log(`\nLNbits: B27's wallet there holds ${notes.fundedSats} sats (lost when the demo is wiped each month).`);
  }
}

/**
 * The run's report when GLOW_REPORT_DIR is set: README.md for the private
 * reports repo, with each case's network and every failure and finding with its
 * screenshot, and summary.md for the public run page, which holds IDs and
 * counts only.
 */
/** Biggest entries and most-requested addresses of a trace, to see what made it too large. */
function traceBreakdown(zip) {
  try {
    const sh = (cmd) => execFileSync('sh', ['-c', cmd], { encoding: 'utf8', maxBuffer: 1e9 }).trim();
    const q = `'${zip.replace(/'/g, `'\\''`)}'`;
    const biggest = sh(`unzip -l ${q} | sort -rn | sed -n 2,11p`);
    const urls = sh(`unzip -p ${q} '*.network' | grep -o '"url":"[^"?]*' | cut -d'"' -f4 | sed -E 's/[0-9a-f]{64}/<txid>/g' | sort | uniq -c | sort -rn | head -10`);
    return `${biggest}\n\nRequests:\n${urls}`;
  } catch (error) {
    return `could not read it: ${error.message.split('\n')[0]}`;
  }
}

async function writeRunReport(dir) {
  await mkdir(path.join(dir, 'files'), { recursive: true });
  const copy = async (from, name) => {
    if (!from) return null;
    // GitHub refuses any file over 100 MB, which turns away the whole push.
    if ((await stat(from).catch(() => null))?.size > 95e6) return 'too large to publish';
    const to = `files/${name}`;
    return copyFile(from, path.join(dir, to)).then(() => to, () => null);
  };
  const allowedOn = (tags = []) =>
    tags.includes('@regtest') ? 'regtest only' : tags.includes('@mainnet') ? 'mainnet only' : 'mainnet + regtest';
  const ranOn = (row) => [...new Set(Object.values(row.cells).filter((c) => c.status !== 'skipped').map((c) => PLACE[c.project]))].join(', ') || 'not run';
  const md = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const SIGN = { passed: '✓', failed: '✗', flaky: '~', skipped: '–' };
  const count = (status) => tests.filter((t) => t.status === status).length;
  const totals = ['passed', 'failed', 'flaky', 'skipped'].filter(count).map((s) => `${count(s)} ${s}`).join(' · ');
  const networks = [...new Set(projects.map((p) => PLACE[p]))].join(' + ');
  const date = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const { GITHUB_SERVER_URL: gh, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_SHA: sha, GLOW_REPORT_URL: reportUrl } = process.env;
  const runLink = gh && repo && runId ? `[Run log](${gh}/${repo}/actions/runs/${runId})` : null;
  const legend = projects.map((p) => `\`${short(p)}\` ${p} (${PLACE[p]})`).join(', ');

  const out = [
    `# QA run ${date} UTC · ${networks}`,
    '',
    [`App: ${process.env.GLOW_URL ?? 'https://glow-app.co'}`, sha && `Suite: \`${sha.slice(0, 7)}\``, runLink].filter(Boolean).join(' · '),
    '',
    `**${totals}**`,
  ];
  const summary = [`### QA run ${date} UTC · ${networks}`, '', `**${totals}**`];

  if (failing.length) {
    out.push('', '## Failures');
    summary.push('', 'Failing:');
    for (const row of failing) {
      const where = projects.filter((p) => row.cells[p]?.status === 'failed');
      const cell = row.cells[where[0]];
      const why = pattern(where, projects.filter((p) => row.cells[p])).trim().replace(/^\((.*)\)$/, '$1');
      const places = [...new Set(where.map((p) => PLACE[p]))].join(', ');
      out.push(
        '',
        `### ${row.title}`,
        '',
        `Failed on: **${places}** (${where.map(short).join(', ')})${why ? `, ${why}` : ''} · Allowed on: ${allowedOn(cell.tags)}`
      );
      if (cell.reason) out.push('', `> ${cell.reason}`);
      for (const p of where) {
        const c = row.cells[p];
        const shot = await copy(c.screenshot, `${row.id}-${p}.png`);
        const trace = await copy(c.trace, `${row.id}-${p}-trace.zip`);
        if (shot) out.push('', `${short(p)}: <img src="${shot}" width="280">`);
        if (trace === 'too large to publish') out.push('', `${short(p)} trace: too large to publish. What filled it:`, '', '```', traceBreakdown(c.trace), '```');
        else if (trace) out.push('', `${short(p)} trace: [${trace}](${trace}) (open it in [trace.playwright.dev](https://trace.playwright.dev); the file stays on your machine)`);
      }
      summary.push(`- **${row.id}** on ${places} (${where.map(short).join(', ')})${why ? `, ${why}` : ''}`);
    }
  }

  const noted = tests.filter((t) => t.findings?.length);
  if (noted.length) {
    out.push('', '## Findings');
    for (const t of noted) {
      for (const f of t.findings) {
        const [, text, file] = f.match(/^(.*?)(?: \(screenshot: (.+)\))?$/);
        const shot = await copy(file, path.basename(file ?? ''));
        out.push('', `**${t.id}** on ${PLACE[t.project]} (${short(t.project)}): ${text}`);
        if (shot) out.push('', `<img src="${shot}" width="280">`);
      }
    }
    summary.push('', `${noted.length} finding${noted.length === 1 ? '' : 's'} in the full report.`);
  }

  out.push('', '## Every case', '', `Columns: ${legend}.`, '');
  out.push(`| Flow | Ran on | Allowed on | ${projects.map(short).join(' | ')} |`, `|---|---|---|${projects.map(() => ':-:').join('|')}|`);
  let heading = null;
  for (const row of rows) {
    if (row.group !== heading) {
      heading = row.group;
      out.push(`| **${heading}** | | |${projects.map(() => ' ').join('|')}|`);
    }
    const tags = Object.values(row.cells)[0]?.tags;
    out.push(`| ${md(row.title)} | ${ranOn(row)} | ${allowedOn(tags)} | ${projects.map((p) => SIGN[row.cells[p]?.status] ?? '').join(' | ')} |`);
  }

  if (reportUrl) summary.push('', `[Full report](${reportUrl}) (Breez members only)`);
  await writeFile(path.join(dir, 'README.md'), out.join('\n') + '\n');
  await writeFile(path.join(dir, 'summary.md'), summary.join('\n') + '\n');
}

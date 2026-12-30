#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/**
 * The regtest exit on GitHub, over the weekend (.github/workflows/weekend-exit.yml).
 *
 * An exit takes about 33 to 35 hours and moves on only while its wallet is open
 * in Glow; a GitHub job lives 6 hours at most. So the workflow looks in every
 * three hours from Friday to Monday. The first look starts the exit on a wallet
 * made for this weekend, and each later one opens that wallet when a step is
 * due. Between looks the wallet waits in the private reports repo
 * (scripts/weekend-exit-store.sh). Monday's regtest report says how it ended.
 *
 *   plan            what this look should do: start, visit or nothing
 *   start           makes the wallet, pays the exit's fee, starts the exit, follows it for a while
 *   visit           follows it for a while
 *   result <dir>    for Monday's report, from the save fetched into <dir>
 *
 * The tests are the ones the tester's laptop ran: I18, then exit-start (I19 to
 * I21) and exit-watch (I24). Everything they keep is in .qa-exit/.
 */

const DIR = '.qa-exit';
const WALLET = '.qa-wallet.json';
const MINUTE = 60_000;
/** A step due sooner than this is waited for; a later one is the next look's. */
const WAIT = 30 * MINUTE;
/** How long one look keeps following. */
const FOLLOW = 75 * MINUTE;
const TRIES = 3;
const I24 = 'I24 the exit lands and its money comes back to the wallet';

const read = (file) => readFile(file, 'utf8').then(JSON.parse, () => null);
const write = (file, value) => writeFile(file, JSON.stringify(value, null, 2));

/** The Friday this moment's weekend began on, as a date. */
export function fridayOf(now) {
  return '2026-12-30'; // TRIAL: started midweek
  const day = new Date(now);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 2) % 7));
  return day.toISOString().slice(0, 10);
}

/**
 * What a look at this moment does. Until Saturday noon it starts this
 * weekend's exit if none has started, up to three tries; an exit begun later
 * would not land by Monday. An exit of an earlier weekend, landed or not, is
 * left behind with its wallet.
 */
export function decide({ weekend, watch, now }) {
  const friday = fridayOf(now);
  const mine = weekend?.friday === friday ? weekend : null;
  if (mine && watch) {
    if (watch.outcome.kind === 'finished') return 'nothing';
    return watch.nextCheck - now <= WAIT ? 'visit' : 'nothing';
  }
  const inTime = now < Date.parse(`${friday}T12:00:00Z`) + 24 * 60 * MINUTE;
  return inTime && (mine?.tries ?? 0) < TRIES ? 'start' : 'nothing';
}

/** How the weekend's exit ended, in plain words for the report. */
export function outcome({ weekend, watch, now }) {
  const when = (iso) =>
    new Date(iso).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  const bad = (text) => ({ ok: false, text });
  if (weekend?.friday !== fridayOf(now)) return bad('The weekend exit did not run');
  if (!watch) return bad(`The weekend exit did not start, after ${weekend.tries} ${weekend.tries === 1 ? 'try' : 'tries'}`);
  const { kind, message, at } = watch.outcome;
  const failed = weekend.failed?.length ? `, but ${weekend.failed.length} of the checks at its start failed` : '';
  const seen = weekend.problems?.length ? `. On the way: ${weekend.problems.join('; ')}` : '';
  if (kind === 'finished') {
    const sats = message.match(/₿[\d ]+/)?.[0].trim();
    return { ok: !failed && !seen, text: `The weekend exit landed on ${when(at)}: ${sats} back in the wallet${failed}${seen}` };
  }
  if (kind === 'problem') return bad(`The weekend exit has not landed. Last look, ${when(at)}: ${message}`);
  return bad(`The weekend exit has not landed yet. Last look, ${when(at)}: ${message}${failed}${seen}`);
}

const state = async (dir = DIR) => ({
  weekend: await read(path.join(dir, 'weekend.json')),
  watch: await read(path.join(dir, 'watch.json')),
  now: Date.now(),
});

async function plan() {
  const s = await state();
  const todo = decide(s);
  if (todo === 'start') {
    // Saved before the start, so a runner that dies still counts as a try.
    const friday = fridayOf(s.now);
    const tries = s.weekend?.friday === friday ? s.weekend.tries + 1 : 1;
    await rm(DIR, { recursive: true, force: true });
    await mkdir(DIR, { recursive: true });
    await write(path.join(DIR, 'weekend.json'), { friday, tries });
  }
  return todo;
}

async function start() {
  await rm(WALLET, { force: true });
  await playwright('exit', 'start', ['--grep', 'I18 ']);
  await playwright('exit-start', 'start');
  await copyFile(WALLET, path.join(DIR, 'wallet.json')).catch(() => {});
  const { weekend, watch } = await state();
  weekend.failed = (await records('start')).filter((t) => t.status === 'failed').map((t) => t.id);
  await write(path.join(DIR, 'weekend.json'), weekend);
  if (!watch) {
    console.log('The exit did not start.');
    return 1;
  }
  return visit();
}

async function visit() {
  // The browser's storage opens the wallet; the phrase is for when it does not.
  await copyFile(path.join(DIR, 'wallet.json'), WALLET).catch(() => {});
  const until = Date.now() + FOLLOW;
  // A visit that breaks off leaves its old time behind: the next is still five minutes later.
  let soonest = 0;
  let wrong = 0;
  for (;;) {
    const { weekend, watch } = await state();
    if (watch.outcome.kind === 'problem' && !weekend.problems?.includes(watch.outcome.message)) {
      weekend.problems = [...(weekend.problems ?? []), watch.outcome.message];
      await write(path.join(DIR, 'weekend.json'), weekend);
    }
    if (watch.outcome.kind === 'finished') return 0;
    // Still wrong after another visit: the next look tries again.
    if (watch.outcome.kind === 'problem' && ++wrong > 2) return 0;
    const wait = Math.max(watch.nextCheck, soonest) - Date.now();
    if (wait > WAIT || Date.now() + Math.max(wait, 0) > until) return 0;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    await playwright('exit-watch', 'watch');
    soonest = Date.now() + 5 * MINUTE;
  }
}

/** The line for the report, and I19 to I21 and I24 for the table of where each flow last ran. */
async function result(dir) {
  const s = await state(dir);
  const { ok, text } = outcome(s);
  const mine = s.weekend?.friday === fridayOf(s.now);
  const runs = path.join(dir, 'monday');
  await mkdir(runs, { recursive: true });
  const records = mine ? ((await read(path.join(dir, 'runs/start/exit-start.json'))) ?? []) : [];
  if (mine && s.watch) {
    const status = s.watch.outcome.kind === 'finished' ? 'passed' : 'failed';
    records.push({ id: 'I24', title: I24, project: 'exit-watch', status, ms: 0, tags: [], reason: status === 'failed' ? text : undefined });
  }
  if (records.length) await write(path.join(runs, 'exit.json'), records);
  await write(path.join(dir, 'result.json'), { ok, text });
  console.log(text);
  return 0;
}

async function records(run) {
  const dir = path.join(DIR, 'runs', run);
  const files = await readdir(dir).catch(() => []);
  return (await Promise.all(files.map((f) => read(path.join(dir, f))))).flat().filter(Boolean);
}

/** One Playwright project, its output with any phrase taken out: this repo's logs are public. */
async function playwright(project, runs, args = []) {
  const { redactPhrase } = await import('../src/utils/redact.ts');
  const cli = path.join('node_modules', '@playwright', 'test', 'cli.js');
  const child = spawn(process.execPath, [cli, 'test', `--project=${project}`, '--workers=1', '--reporter=line,./src/reporters/results.ts', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GLOW_PROJECT: project, GLOW_RUNS: path.join(DIR, 'runs', runs), GLOW_SPEED: 'full' },
  });
  const print = async (stream) => {
    for await (const line of createInterface({ input: stream })) console.log(redactPhrase(line));
  };
  const closed = new Promise((resolve) => child.on('close', (code) => resolve(code ?? 1)));
  await Promise.all([print(child.stdout), print(child.stderr)]);
  return closed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir] = process.argv.slice(2);
  if (command === 'plan') console.log(await plan());
  else if (command === 'start') process.exitCode = await start();
  else if (command === 'visit') process.exitCode = await visit();
  else if (command === 'result' && dir) process.exitCode = await result(dir);
  else {
    console.error('Use one of: plan, start, visit, result <dir>');
    process.exitCode = 2;
  }
}

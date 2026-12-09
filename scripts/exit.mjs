#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * The regtest exit, after the run that got it ready (2026-10-19).
 *
 * The run pays the exit's fee from the faucet and stops before "Exit Spark"
 * (I18). The tester is asked; on their yes:
 *
 *   npm run exit:start    taps Exit Spark and checks the tracker (I19 to I21),
 *                         then sets a timer on this laptop to follow the exit
 *   npm run exit:status   the log, and when the next visit is
 *   npm run exit:wait     stays running until the exit lands or needs a look,
 *                         then says which and stops
 *   npm run exit:check    one visit now, whatever the timer says
 *   npm run exit:resume   puts the timer back, should it ever be off
 *   npm run exit:stop     takes the timer off
 *
 * The timer (a systemd user timer, so it survives a restart) looks every ten
 * minutes and does nothing until the next step is due; then it opens the
 * wallet, which is what moves the exit on, and checks the tracker against the
 * chain (tests/i-exit/exit-watch.spec.ts). The tester gets a desktop notice twice at
 * most: when the exit has landed and its money is back (I24 passed), and when
 * something is wrong. Each visit writes
 * one line to .qa-exit/log.txt. When the
 * exit has landed, the timer takes itself off.
 *
 * The tester hears the end in the chat too, passed or failed (2026-10-24):
 * Claude keeps `npm run exit:wait` running in the background from exit:start
 * on, and starts it again in any session that finds an exit still followed.
 * When it stops, Claude tells the tester.
 *
 * The DATA drive has to be open for a visit to run; until it is, the timer
 * waits.
 */

const SUITE = process.cwd();
const WATCH = '.qa-exit/watch.json';
const LOG = '.qa-exit/log.txt';
const UNIT = 'glow-exit-watch';
const UNIT_DIR = path.join(os.homedir(), '.config', 'systemd', 'user');
const I24_TITLE = 'I24 the exit lands and its money comes back to the wallet';

const [command = 'status'] = process.argv.slice(2);

switch (command) {
  case 'start':
    process.exit(await start());
  case 'check':
    process.exit(await check(false));
  case 'check-now':
    process.exit(await check(true));
  case 'resume':
    if (!(await readWatch())) {
      console.log('No exit is being followed.');
      process.exit(0);
    }
    await installTimer();
    console.log('The timer is on again.');
    process.exit(0);
  case 'stop':
    await removeTimer();
    console.log('The timer is off. The exit itself carries on only while its wallet is open in Glow.');
    process.exit(0);
  case 'status':
    process.exit(await status());
  case 'wait':
    process.exit(await wait());
  default:
    console.error('Use one of: start, check-now, status, wait, resume, stop');
    process.exit(1);
}

async function start() {
  await clearProblemShots();
  const code = await playwright('exit-start', '.qa-exit/runs/start');
  await report('.qa-exit/runs/start');
  // An exit under way is followed whatever else failed: left alone, it stalls.
  if (!(await readWatch())) {
    console.error('\nThe exit did not start cleanly, so nothing is being followed. See the report above.');
    return 1;
  }
  await installTimer();
  console.log(
    `\nThe exit is under way. A timer on this laptop follows it until it lands, ` +
      `with a desktop notice when it finishes or if something is wrong.\nLog: ${path.join(SUITE, LOG)}\n` +
      `Claude: now run \`npm run exit:wait\` in the background and tell the tester in the chat when it stops.`
  );
  if (code !== 0) console.error('Some checks of the start failed: see the report above.');
  return code === 0 ? 0 : 1;
}

async function check(force) {
  const before = await readWatch();
  if (!before || before.outcome.kind === 'finished') {
    await removeTimer();
    return 0;
  }
  if (!force && Date.now() < before.nextCheck) return 0;

  await playwright('exit-watch', '.qa-exit/runs/watch');
  const after = await readWatch();
  if (!after) return 1;

  if (after.outcome.kind === 'finished') {
    notify('normal', 'Glow QA: the regtest exit finished', `${after.outcome.message}, back in the wallet. I24 passed.`);
    await recordI24('passed');
    await clearProblemShots();
    await removeTimer();
  } else if (after.outcome.kind === 'problem' && !after.announced.includes(after.outcome.message)) {
    notify('critical', 'Glow QA: the regtest exit needs a look', `${after.outcome.message}\nLog: ${path.join(SUITE, LOG)}`);
    await recordI24('failed', after.outcome.message);
    after.announced.push(after.outcome.message);
    await writeFile(WATCH, JSON.stringify(after, null, 2));
  }
  return 0;
}

async function status() {
  const state = await readWatch();
  if (!state) {
    console.log('No exit is being followed.');
    return 0;
  }
  const log = await readFile(LOG, 'utf8').catch(() => '');
  console.log(log.trim().split('\n').slice(-15).join('\n'));
  console.log(`\nNow: ${state.outcome.kind}: ${state.outcome.message}`);
  if (state.outcome.kind !== 'finished') {
    console.log(`Next visit: ${new Date(state.nextCheck).toLocaleString()}`);
    console.log(`Timer: ${timerActive() ? 'on' : 'off (npm run exit:resume)'}`);
  }
  return 0;
}

/**
 * Waits for the exit to land or to need a look, reading what the timer's
 * visits write, then prints the outcome and the last log line. 0 when it
 * landed, 1 when something is wrong. Every visit is the timer's; this only
 * reads.
 */
async function wait() {
  for (;;) {
    const state = await readWatch();
    if (!state) {
      console.log('No exit is being followed.');
      return 0;
    }
    if (state.outcome.kind === 'finished' || state.outcome.kind === 'problem') {
      const log = await readFile(LOG, 'utf8').catch(() => '');
      console.log(log.trim().split('\n').at(-1));
      console.log(
        state.outcome.kind === 'finished'
          ? `${state.outcome.message}. I24 passed.`
          : `The exit needs a look: ${state.outcome.message}`
      );
      return state.outcome.kind === 'finished' ? 0 : 1;
    }
    await new Promise((resolve) => setTimeout(resolve, 60_000));
  }
}

/** A failed visit's screenshot is kept for the tester to look at; once the exit passes, or a new one starts, they go. */
async function clearProblemShots() {
  const files = await readdir('.qa-exit').catch(() => []);
  await Promise.all(files.filter((f) => /^problem-.*\.png$/.test(f)).map((f) => rm(path.join('.qa-exit', f), { force: true })));
}

/** I24 in the table of where each flow last ran, from its own folder. */
async function recordI24(result, reason) {
  const dir = '.qa-exit/runs/watch';
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const record = { id: 'I24', title: I24_TITLE, project: 'exit-watch', status: result, ms: 0, reason };
  await writeFile(path.join(dir, 'exit-watch.json'), JSON.stringify([record], null, 2));
  await report(dir);
}

async function readWatch() {
  return JSON.parse(await readFile(WATCH, 'utf8').catch(() => 'null'));
}

function playwright(project, runs) {
  const cli = path.join(SUITE, 'node_modules', '@playwright', 'test', 'cli.js');
  return run(process.execPath, [cli, 'test', `--project=${project}`, '--workers=1'], {
    GLOW_PROJECT: project,
    GLOW_RUNS: runs,
    // Headless: nobody is watching a timer's visit.
    GLOW_SPEED: 'full',
  });
}

function report(runs) {
  return run(process.execPath, [path.join(SUITE, 'scripts', 'report.mjs')], { GLOW_RUNS: runs });
}

function notify(urgency, title, body) {
  try {
    execFileSync('/usr/bin/notify-send', ['-a', 'Glow QA', '-u', urgency, title, body]);
  } catch {
    // No desktop to tell: the log and the state still say it.
  }
}

async function installTimer() {
  await mkdir(UNIT_DIR, { recursive: true });
  await writeFile(
    path.join(UNIT_DIR, `${UNIT}.service`),
    [
      '[Unit]',
      'Description=Glow QA: follow the regtest unilateral exit',
      `ConditionPathIsDirectory=${SUITE}`,
      '',
      '[Service]',
      'Type=oneshot',
      `WorkingDirectory=${SUITE}`,
      `Environment=DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/${os.userInfo().uid}/bus`,
      `ExecStart="${process.execPath}" scripts/exit.mjs check`,
      'TimeoutStartSec=30min',
      '',
    ].join('\n')
  );
  await writeFile(
    path.join(UNIT_DIR, `${UNIT}.timer`),
    [
      '[Unit]',
      'Description=Glow QA: look in on the regtest exit every 10 minutes',
      '',
      '[Timer]',
      'OnCalendar=*:0/10',
      'Persistent=true',
      '',
      '[Install]',
      'WantedBy=timers.target',
      '',
    ].join('\n')
  );
  execFileSync('/usr/bin/systemctl', ['--user', 'daemon-reload']);
  execFileSync('/usr/bin/systemctl', ['--user', 'enable', '--now', `${UNIT}.timer`]);
}

async function removeTimer() {
  try {
    execFileSync('/usr/bin/systemctl', ['--user', 'disable', '--now', `${UNIT}.timer`], { stdio: 'ignore' });
  } catch {
    // Not set.
  }
  await rm(path.join(UNIT_DIR, `${UNIT}.timer`), { force: true });
  await rm(path.join(UNIT_DIR, `${UNIT}.service`), { force: true });
  try {
    execFileSync('/usr/bin/systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
  } catch {
    // Nothing to reload.
  }
}

function timerActive() {
  try {
    return execFileSync('/usr/bin/systemctl', ['--user', 'is-active', `${UNIT}.timer`]).toString().trim() === 'active';
  } catch {
    return false;
  }
}

function run(cmd, args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

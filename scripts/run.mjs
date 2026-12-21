#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { printMoneyDestinations } from './money-destinations.mjs';

/**
 * Runs the suite so it can be watched.
 *
 * First the plan (scripts/plan.mjs): every flow is given one place, mainnet or
 * hosted regtest, before any test starts. Then each project runs the flows
 * planned for its place, and at the end the results are read as a grid and
 * added to the table of where each flow last ran (scripts/report.mjs).
 *
 * One browser window per project, each given its own worker. Playwright can
 * put several workers on one project, which is faster but puts two identically
 * sized windows on top of each other, so each project is launched as its own
 * run with a single worker instead.
 *
 * The two browser projects, both at phone size, run side by side: Safari opens
 * where WebKit puts it, and Chrome is placed to its right.
 */

const REGTEST_BROWSERS = ['chrome-phone', 'safari-phone'];
const MAINNET_BROWSERS = ['chrome-phone-mainnet', 'safari-phone-mainnet'];

/**
 * Each place runs the same way (2026-10-18): first the pair flows, which
 * use wallets A and B, together with the flows that need no money, which use
 * neither; then a report on all of it; then the on-chain run alone, up to two
 * hours of waiting on blocks, and the final report. The pair flows and the
 * on-chain run share A and B, so they never overlap: a balance is one number,
 * and a test could not tell whose payment moved it.
 *
 * Regtest: A pays B in `pair-chrome`, B pays A in `pair-safari`, `pair-top-up`
 * tops up either wallet that ran low, then `chain`. The exit (`exit`) has a
 * wallet of its own and runs beside `pair-safari`; it stops before "Exit
 * Spark", for the tester to say yes (scripts/exit.mjs).
 */
const REPORT = 'report';
const REGTEST_FAST = [[...REGTEST_BROWSERS, 'pair-chrome'], ['pair-safari', 'exit'], ['pair-top-up']];
const REGTEST_CHAIN = [['chain']];
const REGTEST = [...REGTEST_FAST, [REPORT], ...REGTEST_CHAIN];

/**
 * Mainnet: first the dollar conversions (E1 to E6), A in Chrome and then in
 * Safari, while wallet A is still idle: straight after a burst of payments
 * its balance is being tidied and a conversion can stall (2026-10-27). Then A
 * in Chrome paying B in Safari, alongside the flows that need no money in
 * both browsers; then A in Safari paying B in Chrome; the report; then the
 * on-chain run; and last both wallets are read for what the run cost.
 * Nothing is sent back.
 */
const CONVERT_FIRST = '(^|\\s)E[1-6]\\s';
const MAINNET_FAST = [
  ['mainnet-pair-chrome:convert'],
  ['mainnet-pair-safari:convert'],
  [...MAINNET_BROWSERS, 'mainnet-pair-chrome'],
  ['mainnet-pair-safari'],
];
const MAINNET_CHAIN = [['mainnet-chain'], ['mainnet-end']];
const MAINNET = [...MAINNET_FAST, [REPORT], ...MAINNET_CHAIN];

/**
 * The third cycle (2026-12-17): the whole regtest run, then on mainnet
 * only what regtest cannot do, with no on-chain run there (scripts/plan.mjs,
 * GLOW_THIRD). Cash App refuses some countries, Bulgaria among them; when
 * GLOW_CASHAPP_SSH_HOST is set, its flows reach Cash App through that server
 * (src/utils/finland.ts).
 */
const THIRD = [...REGTEST_FAST, ...REGTEST_CHAIN, ...MAINNET_FAST, ['mainnet-end']];
const CASHAPP_FLOWS = ['C73', 'C74', 'C75', 'C76'];

const CI_MAINNET_PLACES = process.env.GLOW_THIRD === '1' ? 'mainnet,regtest' : 'mainnet';

/** What each command runs, and which places it plans for. */
const TARGETS = {
  all: { places: 'mainnet,regtest', groups: [...REGTEST_FAST, ...MAINNET_FAST, [REPORT], ...REGTEST_CHAIN, ...MAINNET_CHAIN] },
  regtest: { places: 'regtest', groups: REGTEST },
  mainnet: { places: 'mainnet', groups: MAINNET },
  third: { places: 'mainnet,regtest', groups: THIRD, planEnv: { GLOW_THIRD: '1' }, finland: true },
  // GitHub Actions (.github/workflows/run.yml): one browser per job, each on
  // its own CI wallet set, so the two run side by side. No on-chain run.
  // With GLOW_THIRD=1 (a run on both networks) the plan follows the third
  // cycle: mainnet gets only what regtest can't do, the rest is left to the
  // regtest jobs.
  'ci-mainnet-chrome': {
    places: CI_MAINNET_PLACES,
    groups: [['mainnet-pair-chrome:convert'], ['chrome-phone-mainnet', 'mainnet-pair-chrome'], ['mainnet-end']],
  },
  'ci-mainnet-safari': {
    places: CI_MAINNET_PLACES,
    groups: [['mainnet-pair-safari:convert'], ['safari-phone-mainnet', 'mainnet-pair-safari'], ['mainnet-end']],
  },
  chrome: { places: 'regtest', groups: [['chrome-phone']] },
  safari: { places: 'regtest', groups: [['safari-phone']] },
  pair: { places: 'regtest', groups: [['pair-chrome'], ['pair-safari'], ['pair-top-up'], ['chain']] },
  exit: { places: 'regtest', groups: [['exit']] },
  // Developer mode, in Chrome. The flows that move no money go to mainnet
  // first, like any other (DEV-H27 to DEV-H33, DEV-H35 to DEV-H38; the tester,
  // 2026-11-02); the passkey ones and DEV-H34 stay on regtest. DEV-C80 pays
  // and goes where any paying flow goes: mainnet first, wallet A in both
  // browsers, else the regtest pair (2026-10-18).
  dev: {
    places: 'mainnet,regtest',
    groups: [['chrome-phone'], ['pair-chrome'], ['chrome-phone-mainnet'], ['mainnet-pair-chrome'], ['mainnet-pair-safari'], ['mainnet-end']],
  },
};

/**
 * Headless has no windows to keep apart, so everything that can overlap does:
 * regtest's and mainnet's flows never share a wallet, so the two places run
 * side by side, each pair still taking turns with itself, and both on-chain
 * runs go together at the end. The faucet, which Breez's own tests keep to two
 * callers, is only asked when the regtest pair runs short.
 */
const UNATTENDED = [
  ['mainnet-pair-chrome:convert'],
  ['mainnet-pair-safari:convert'],
  [...REGTEST_BROWSERS, 'pair-chrome', ...MAINNET_BROWSERS, 'mainnet-pair-chrome'],
  ['pair-safari', 'mainnet-pair-safari', 'exit'],
  ['pair-top-up'],
  [REPORT],
  ['chain', 'mainnet-chain'],
  ['mainnet-end'],
];

const unattended = process.env.GLOW_SPEED === 'full';
const [name = 'all', ...passthrough] = process.argv.slice(2);

if (name === 'fund' || name === 'wallets' || name === 'sweep' || name === 'receive-usd') {
  process.exit(await mainnetStep(name));
}

const chosen = TARGETS[name];
if (!chosen) {
  console.error(`Unknown target "${name}". Use one of: ${[...Object.keys(TARGETS), 'fund', 'wallets', 'sweep', 'receive-usd'].join(', ')}`);
  process.exit(1);
}

await rm('artifacts', { recursive: true, force: true });
// Traces and videos live off this volume; see outputDir in playwright.config.ts.
await rm(process.env.GLOW_RESULTS ?? path.join(os.homedir(), '.cache', 'glow-qa', 'results'), {
  recursive: true,
  force: true,
});

if (chosen.places.includes('mainnet')) printMoneyDestinations();
const planned = await run('node', ['scripts/plan.mjs', chosen.places], chosen.planEnv);
// 3: the plan stopped to ask the tester about network fees, and has said so.
if (planned === 3) process.exit(3);
if (planned !== 0) {
  console.error('The run could not be planned, so nothing was run.');
  process.exit(1);
}
const plan = JSON.parse(await readFile('artifacts/plan.json', 'utf8'));

const groups = (unattended && name === 'all' ? UNATTENDED : chosen.groups)
  .map((group) => group.filter((project) => project === REPORT || needed(project, plan)))
  .filter((group) => group.length);

let finland = chosen.finland && CASHAPP_FLOWS.some((id) => (plan.places.mainnet ?? []).includes(id));
let tunnel = null;

let failed = 0;
let stopped = null;
for (const group of groups) {
  // A failure that leaves a wallet untrustworthy stops the run where it is
  // (src/utils/stop.ts): no further projects, then the report so far.
  stopped = await stopReason();
  if (stopped) break;
  // Opened when mainnet starts, not hours earlier with the regtest run.
  if (finland && group.some((p) => p.startsWith('mainnet'))) {
    finland = false;
    tunnel = await openFinland();
  }
  // Everything but the on-chain run is done: report it now rather than after
  // the hours the on-chain run can take.
  if (group.includes(REPORT)) {
    if (groups.some((g) => g.includes('chain') || g.includes('mainnet-chain'))) {
      console.log('\nEverything but the on-chain run, so far:');
      await run('node', ['scripts/report.mjs']);
    }
    continue;
  }
  const codes = await Promise.all(group.map(project));
  failed += codes.filter((c) => c !== 0).length;
}

tunnel?.kill();

// Every project has finished, so the whole run can finally be read as a grid.
await run('node', ['scripts/report.mjs']);
stopped ??= await stopReason();
if (stopped) {
  console.error(`\nThe run was stopped: ${stopped}\nThe report above covers what ran up to that point.`);
  try {
    execFileSync('/usr/bin/notify-send', ['-a', 'Glow QA', '-u', 'critical', 'Glow QA: the run was stopped', stopped]);
  } catch {
    // No desktop to tell: the console says it.
  }
  process.exit(2);
}
process.exit(failed ? 1 : 0);

/** Why the run was stopped, or null. */
async function stopReason() {
  return JSON.parse(await readFile('artifacts/stop.json', 'utf8').catch(() => 'null'))?.reason ?? null;
}

/**
 * A project with nothing planned for it is not started. The end step runs
 * when A paid B anything.
 */
function needed(name, plan) {
  const on = (place, match) => (plan.places[place] ?? []).some((id) => match(plan.flows[id] ?? {}));
  const chain = (f) => !!f.mainnet?.chain;
  const pair = (f) => !!f.mainnet?.pair && !f.mainnet?.chain;
  const exit = (f) => !!f.regtest?.exit;
  if (name === 'mainnet-end') {
    return on('mainnet', (f) => chain(f) || (pair(f) && f.mainnet.uses > 0));
  }
  if (name === 'mainnet-chain') return on('mainnet', chain);
  if (name === 'chain') return on('regtest', chain);
  if (name === 'exit') return on('regtest', exit);
  if (name.endsWith(':convert')) return (plan.places.mainnet ?? []).some((id) => /^E[1-6]$/.test(id));
  if (name.startsWith('mainnet-pair')) return on('mainnet', pair);
  if (name.endsWith('-mainnet')) return on('mainnet', (f) => !chain(f) && !pair(f));
  if (name.startsWith('pair')) return on('regtest', (f) => !!f.regtest?.pair && !chain(f));
  return on('regtest', (f) => !f.regtest?.pair && !chain(f) && !exit(f));
}

function project(name) {
  // A mainnet payment project runs in two passes: its dollar conversions
  // first (`<project>:convert`), and everything else after, without them.
  const [real, pass] = name.split(':');
  const select = !real.startsWith('mainnet-pair') ? [] : pass === 'convert' ? ['--grep', CONVERT_FIRST] : ['--grep-invert', CONVERT_FIRST];
  // A watched run pins one worker per project so its window stays put.
  // Unattended, the config decides, and it asks for several.
  const args = ['playwright', 'test', `--project=${real}`, '--pass-with-no-tests', ...select];
  if (!unattended) args.push('--workers=1');
  return run('npx', [...args, ...passthrough], {
    // The project name reaches the config through the environment, which is
    // what keeps these concurrent processes out of each other's output
    // directories. See outputDir in playwright.config.ts.
    GLOW_PROJECT: pass ? `${real}-${pass}` : real,
    GLOW_PLAN: 'artifacts/plan.json',
    // The send cap the plan reserved with, so every send stops at the same figure.
    ...(plan.mainnet?.onchainFeeCap && !process.env.GLOW_ONCHAIN_FEE_CAP
      ? { GLOW_ONCHAIN_FEE_CAP: String(plan.mainnet.onchainFeeCap) }
      : {}),
  });
}

/**
 * `fund` puts the tester's money into wallet A: it prints A's Lightning address and
 * shows it on A's Receive screen, and waits for the tester's payment to arrive.
 * `wallets` opens the three mainnet wallets, making any that do not exist
 * yet, and says what A and B hold. `sweep` empties A and B to the tester's Lightning
 * address, or B into A, as they say after a run; B always keeps about 100 sats.
 * `sweep -- b 100` has A pay B 100 sats when B is low before a run.
 */
async function mainnetStep(step) {
  if (step === 'fund') {
    // An amount is optional: without one, any payment that arrives will do.
    const sats = passthrough[0] === undefined ? 0 : Number(passthrough[0]);
    if (!Number.isInteger(sats) || sats < 0) {
      console.error('Give the amount in whole sats, or none: npm run mainnet:fund -- 15000');
      return 1;
    }
    return run('npx', ['playwright', 'test', '--project=mainnet-fund', '--reporter=line'], {
      GLOW_PROJECT: 'mainnet-fund',
      GLOW_FUND_SATS: String(sats),
      // The tester sends from their phone to the address shown, so this one is always on screen.
      GLOW_SPEED: '',
    });
  }
  if (step === 'receive-usd') {
    // The tester pays dollars into A from another chain, from their own wallet (F27).
    const [coin = 'USDT', usd = '5'] = passthrough;
    if (!['USDT', 'USDC'].includes(coin) || !(Number(usd) > 0)) {
      console.error('Say the coin and dollars: npm run mainnet:receive-usd -- USDT 5');
      return 1;
    }
    return run('npx', ['playwright', 'test', '--project=mainnet-receive-usd', '--reporter=line'], {
      GLOW_PROJECT: 'mainnet-receive-usd',
      GLOW_RECEIVE_COIN: coin,
      GLOW_RECEIVE_USD: usd,
      GLOW_SPEED: '',
    });
  }
  if (step === 'sweep') {
    // After a full run, where the tester says: home to their Lightning address, or
    // keep, everything in A for the next run (tests/mainnet/sweep.spec.ts).
    // B keeps about 100 sats every time (2026-11-30).
    const where = passthrough[0];
    if (where !== 'home' && where !== 'keep' && where !== 'b') {
      console.error('Say where: npm run mainnet:sweep -- home (to your Lightning address), -- keep (all in A), or -- b 100 (A pays B 100 sats)');
      return 1;
    }
    // `home 1000`: B pays all to A, then A pays home all but 1 000 sats (2026-11-18).
    // `b 100`: A pays B 100 sats.
    const leave = passthrough[1] === undefined ? 0 : Number(passthrough[1]);
    if (!Number.isInteger(leave) || leave < 0 || (leave && where === 'keep') || (where === 'b' && !leave)) {
      console.error('Whole sats, after home (what A keeps) or b (what A pays B): npm run mainnet:sweep -- home 1000, or -- b 100');
      return 1;
    }
    return run('npx', ['playwright', 'test', '--project=mainnet-sweep', '--reporter=line'], {
      GLOW_PROJECT: 'mainnet-sweep',
      GLOW_SWEEP: where,
      GLOW_SWEEP_LEAVE: String(leave),
      GLOW_SPEED: 'full',
    });
  }
  return run('npx', ['playwright', 'test', '--project=mainnet-check', '--reporter=line'], {
    GLOW_PROJECT: 'mainnet-check',
    GLOW_SPEED: 'full',
  });
}

/**
 * An SSH tunnel through GLOW_CASHAPP_SSH_HOST, a server in a country Cash App
 * serves (the tester's is in Finland), for the Cash App flows alone:
 * GLOW_FINLAND_SOCKS tells them where it listens, and nothing else uses it.
 * Stopped by its own process, never by name. Not set, or when it cannot
 * open, those flows reach Cash App directly.
 */
async function openFinland() {
  const host = process.env.GLOW_CASHAPP_SSH_HOST;
  if (!host) return null;
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject).listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
  const ssh = spawn(
    'ssh',
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', '-N', '-D', `127.0.0.1:${port}`, host],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  process.on('exit', () => ssh.kill());
  for (let i = 0; i < 40 && ssh.exitCode === null; i++) {
    if (await listening(port)) {
      process.env.GLOW_FINLAND_SOCKS = `127.0.0.1:${port}`;
      console.log(`\nThe Cash App flows reach Cash App through ${host}.`);
      return ssh;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  ssh.kill();
  console.error('\nThe tunnel to GLOW_CASHAPP_SSH_HOST did not open: the Cash App flows run from here, where Cash App refuses them.');
  return null;
}

function listening(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function run(cmd, args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

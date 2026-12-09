#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The plan's local-only flows (I26 to I34), on Glow's own test network on this
 * laptop: our own operators and blockchain, for what neither mainnet nor
 * hosted regtest can reach (2026-10-28). Run only on the tester's yes.
 *
 *   npm run local            update the local copy, check the setup, run them all
 *   npm run local -- I28     only the flows named
 *   npm run local -- --keep  leave the setup running afterwards, to look into a failure
 *   npm run local:off        switch the setup off by hand
 *
 * 1. The local copy of glow-web moves to the latest merged main, so it runs
 *    what glow-app.co serves and nothing still in development; its packages
 *    are reinstalled when they changed.
 * 2. The setup must be up. When it is down, or the SDK revision its operators
 *    were built from changed, it is (re)started: `regtest:up`, then the
 *    gRPC-web proxy recreated with the host gateway Linux needs.
 * 3. The tests run in Chrome at phone size (playwright.local.config.ts in the
 *    local copy), one at a time: they share one chain.
 * 4. Results go into results/where-it-ran.md, in the Local column.
 * 5. The setup is switched off, even after a failure or Ctrl+C (the tester,
 *    2026-11-01): left running, it logged 88 GB in four days. Its containers
 *    and their logs go; the next run starts it again on a fresh chain.
 * 6. Only the latest copy of the operators' programs is kept (2026-11-13):
 *    each rebuild for a new SDK revision left the old one behind, about 10 GB
 *    by November. The latest copy is what the next run starts from.
 */

const LOCAL = process.env.GLOW_LOCAL_DIR ?? path.resolve('../glow-web');
const RUNS = 'artifacts/local-runs';
const PORT = '5181';
const RUNNER = 'http://127.0.0.1:8997';
const env = { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` };

/** The team's tests, by title, to the plan's IDs. Ours carry the ID in their title. */
const TEAM_TESTS = [
  [/^2a: /, 'I27'],
  [/^2b: /, 'I28'],
  [/^operators down after the quote/, 'I28'],
  [/^2c: /, 'I29'],
  [/^2e: /, 'I31'],
  [/^2f: /, 'I32'],
  [/^2g: /, 'I33'],
  [/^Case 1: /, 'I26'],
  [/^a refund the watchtower publishes counts as progress/, 'I34'],
];
const TITLES = {
  I26: 'I26 a leaf the watchtower moves during an exit comes back inside it (local)',
  I27: 'I27 the Recoverable Funds row (local)',
  I28: 'I28 recovering funds the operators co-sign (local)',
  I29: 'I29 a recovery that needs an exit fee (local)',
  I30: 'I30 the exit fee already at the address (local)',
  I31: 'I31 both kinds at once (local)',
  I32: 'I32 nothing, or not everything, to recover (local)',
  I33: 'I33 speeding up a stuck recovery (local)',
  I34: 'I34 a refund the watchtower publishes counts as exit progress (local)',
};

const git = (...args) => execFileSync('git', args, { cwd: LOCAL, env }).toString().trim();
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: LOCAL, stdio: 'inherit', env, ...opts });
const up = () => fetch(RUNNER, { signal: AbortSignal.timeout(3_000) }).then(() => true, () => false);
const cargoRev = () => git('show', 'HEAD:local-regtest/cluster/Cargo.toml').match(/rev = "([0-9a-f]+)"/)?.[1];

/** Removes the older copies of the operators' programs, once the setup is off. When
 * the copy in use can't be told for sure, nothing is removed. */
const dropOldCopies = () => {
  try {
    const docker = (...args) => execFileSync('docker', args, { env }).toString().trim();
    const runner = path.join(LOCAL, 'local-regtest/cluster/target/release/glow-regtest');
    const current = Object.values(JSON.parse(execFileSync(runner, ['image-tags'], { env }).toString()));
    // The operator image both are built from, as the pinned SDK revision's docker files name it.
    const rev = cargoRev()?.slice(0, 7);
    const checkouts = path.join(process.env.HOME, '.cargo/git/checkouts');
    const sdk = readdirSync(checkouts).filter((d) => d.startsWith('spark-sdk-'))
      .map((d) => path.join(checkouts, d, rev ?? '-', 'crates/spark-itest/docker')).find(existsSync);
    if (!sdk) return;
    const operator = ['spark-so-private.dockerfile', 'migrations-private.dockerfile'].flatMap((f) =>
      [...readFileSync(path.join(sdk, f), 'utf8').matchAll(/ARG VERSION=([0-9a-f]+)/g)].map((m) => `ghcr.io/breez/spark-operator:${m[1]}`));
    const tags = docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').split('\n')
      .filter((t) => /^(spark-so|spark-migrations|ghcr\.io\/breez\/spark-operator):/.test(t));
    const inUse = new Set([...current, ...operator]);
    if (![...inUse].every((t) => tags.includes(t))) return;
    const old = tags.filter((t) => !inUse.has(t));
    if (old.length) docker('image', 'rm', ...old);
    // The build steps older builds left without a name: anything unnamed made before the copy in use.
    const created = (id) => Date.parse(docker('image', 'inspect', '-f', '{{.Created}}', id));
    const built = created(current.find((t) => t.startsWith('spark-so:')));
    for (let round = 0; round < 10; round++) {
      const stale = docker('image', 'ls', '-f', 'dangling=true', '-q').split('\n').filter(Boolean)
        .filter((id) => created(id) < built);
      if (!stale.length) break;
      for (const id of stale) {
        try {
          docker('image', 'rm', id);
        } catch {
          // Still under another one: the next round takes it.
        }
      }
    }
    if (old.length) console.log(`Removed the older copies of the setup: ${old.join(', ')}.`);
  } catch {
    console.error('The older copies of the setup could not be removed; the run is not affected.');
  }
};

const switchOff = () => {
  try {
    sh('node', ['local-regtest/down.mjs']);
    console.log('Local setup switched off.');
  } catch {
    console.error('The local setup could not be switched off: run npm run local:off.');
    return;
  }
  dropOldCopies();
};
const keep = process.argv.includes('--keep');
/** Ends a run that touched the setup: switched off unless --keep. */
const finish = (code) => {
  if (keep) console.log('Local setup left running (--keep). Switch it off with: npm run local:off');
  else switchOff();
  process.exit(code);
};

if (!existsSync(LOCAL)) {
  console.error(`No local copy at ${LOCAL}.`);
  process.exit(1);
}
if (process.argv.includes('--off')) {
  switchOff();
  process.exit(0);
}
const only = process.argv.slice(2).filter((a) => /^I\d+$/.test(a));

// 1. The code glow-app.co serves.
git('fetch', '--quiet', 'origin', 'main');
const before = git('rev-parse', 'HEAD');
const main = git('rev-parse', 'origin/main');
const revBefore = cargoRev();
if (before !== main) {
  const changed = git('diff', '--name-only', before, main).split('\n');
  // Local-only edits (the setup's ports kept to this machine) ride along.
  const kept = git('status', '--porcelain', '--untracked-files=no') !== '';
  if (kept) git('stash', 'push', '--quiet');
  git('switch', '--quiet', '--detach', main);
  if (kept) git('stash', 'pop', '--quiet');
  console.log(`Local copy: ${before.slice(0, 7)} → ${main.slice(0, 7)} (latest merged main).`);
  if (changed.some((f) => f === 'package-lock.json' || f.startsWith('vendor/'))) sh('npm', ['ci', '--no-audit', '--no-fund']);
} else {
  console.log(`Local copy: on the latest merged main, ${main.slice(0, 7)}.`);
}

// 2. The setup, built from the SDK revision this code pins. From here on the run
// ends with the setup switched off; Ctrl+C stops what runs in the foreground,
// then the run winds down instead of leaving the setup up.
let interrupted = false;
process.on('SIGINT', () => {
  interrupted = true;
});
const rebuild = revBefore !== cargoRev();
try {
  if (rebuild || !(await up())) {
    console.log(rebuild ? 'The operators are pinned to a new SDK revision: restarting the setup.' : 'The setup is down: starting it.');
    if (await up()) sh('node', ['local-regtest/down.mjs']);
    sh('node', ['local-regtest/up.mjs']);
    // up.mjs leaves out the host gateway, without which the proxy reaches no operator on Linux.
    // Its log is capped like the services' (local-regtest/docker-compose.override.yml).
    execFileSync('docker', ['rm', '-f', 'spark-grpcweb'], { stdio: 'ignore' });
    sh('docker', [
      'run', '-d', '--name', 'spark-grpcweb', '--add-host', 'host.docker.internal:host-gateway',
      '--log-opt', 'max-size=25m', '--log-opt', 'max-file=4',
      '-p', '8080:8080', '-p', '8081:8081', '-p', '8082:8082', '-p', '9901:9901',
      '-v', `${path.join(LOCAL, 'local-regtest/envoy.yaml')}:/etc/envoy/envoy.yaml:ro`,
      'envoyproxy/envoy:v1.31-latest', '-c', '/etc/envoy/envoy.yaml',
    ], { stdio: 'ignore' });
  }
} catch {
  console.error(interrupted ? 'Stopped while starting the setup.' : 'Starting the local setup failed. See local-regtest/cluster.log in the local copy.');
  finish(1);
}
if (!(await up())) {
  console.error('The local setup did not come up. See local-regtest/cluster.log in the local copy.');
  finish(1);
}

// 3. The tests.
const json = path.resolve(RUNS, 'raw.json');
await mkdir(RUNS, { recursive: true });
await rm(json, { force: true });
// Playwright matches --grep against the project, file, describe and test names joined.
const wanted = [...only.map((id) => `${id} `), ...TEAM_TESTS.filter(([, id]) => only.includes(id)).map(([re]) => re.source.replace(/^\^/, ''))];
const grep = only.length ? ['--grep', wanted.join('|')] : [];
const run = spawnSync('npx', ['playwright', 'test', '-c', 'playwright.local.config.ts', '--reporter=list,json', ...grep], {
  cwd: LOCAL,
  stdio: 'inherit',
  env: { ...env, TEST_PORT: PORT, PLAYWRIGHT_JSON_OUTPUT_NAME: json },
});

// 4. One result per flow: failed if any of its tests failed.
const report = JSON.parse(await readFile(json, 'utf8').catch(() => 'null'));
if (!report) {
  console.error('No results were written.');
  finish(run.status || 1);
}
const flows = {};
const walk = (suite) => {
  for (const spec of suite.specs ?? []) {
    const id = spec.title.match(/^(I\d+) /)?.[1] ?? TEAM_TESTS.find(([re]) => re.test(spec.title))?.[1];
    if (!id) continue;
    for (const t of spec.tests) {
      const last = t.results.at(-1);
      const status = t.status === 'skipped' ? 'skipped' : t.status === 'flaky' ? 'flaky' : last?.status === 'passed' ? 'passed' : 'failed';
      const flow = (flows[id] ??= { statuses: [], reasons: [], ms: 0 });
      flow.statuses.push(status);
      flow.ms += last?.duration ?? 0;
      if (status === 'failed') flow.reasons.push(`${spec.title}: ${(last?.error?.message ?? '').split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '')}`);
    }
  }
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of report.suites ?? []) walk(suite);

const results = Object.entries(flows).map(([id, f]) => {
  const ran = f.statuses.filter((s) => s !== 'skipped');
  const status = !ran.length ? 'skipped' : ran.includes('failed') ? 'failed' : ran.includes('flaky') ? 'flaky' : 'passed';
  return { id, title: TITLES[id] ?? id, group: 'I. Unilateral exit', project: 'local', status, ms: f.ms, ...(f.reasons.length ? { reason: f.reasons.join(' · ') } : {}) };
});
await writeFile(path.join(RUNS, 'local.json'), JSON.stringify(results, null, 2));
await rm(json, { force: true });
spawnSync('node', ['scripts/report.mjs'], { stdio: 'inherit', env: { ...process.env, GLOW_RUNS: RUNS } });
// 5.
finish(run.status ?? 1);

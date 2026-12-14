import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GlowOptions } from './src/fixtures/glow';
import { PHONES, headless, type Phone } from './src/fixtures/phones';
import type { Network } from './src/pages/GlowApp';

dotenv.config({ path: '.env', quiet: true });

/**
 * Every project drives the real production build at glow-app.co, at phone size
 * in Chrome and in Safari (src/fixtures/phones.ts): on mainnet, with real
 * money, or on regtest, where the coins are worthless. Glow is used on
 * phones, so that is the size worth checking, once in each browser engine,
 * headless and on screen alike.
 *
 * Use `npm run qa` rather than `npx playwright test`: the runner gives each
 * project its own single worker, which is what keeps one window per project
 * instead of several stacked on top of each other.
 */

/**
 * Developer options are tagged @dev and left out of a normal run. They sit
 * behind ?dev=true, so no user meets them and a failure there says nothing
 * about what users experience. `npm run qa:dev` runs them on their own.
 */

/**
 * This suite tests a deployed app and nothing else.
 *
 * A machine-local address is somebody's development environment, and QA
 * running against it would create wallets, spend its coins and move its chain
 * while they work. So pointing this suite at one is refused rather than
 * discouraged: a rule that is only written down gets broken by whoever did not
 * read it. The unilateral exit is carried out on hosted regtest instead, on a
 * wallet of its own (tests/i-exit/exit-run.spec.ts).
 */
/**
 * The runner gives every project its own `playwright test` process, and those
 * processes run at the same time. Playwright keeps a worker's scratch files in
 * `<outputDir>/.playwright-artifacts-<workerIndex>` and clears that directory
 * by index, so processes sharing one outputDir delete each other's traces
 * while they are still being written. The run then fails with
 * `browserContext.close: ENOENT .playwright-artifacts-N/traces/...` on tests
 * that had otherwise passed — 34 of them in one run, reading as app bugs when
 * nothing was wrong with the app.
 *
 * Each project therefore gets its own directory, below. The scratch tree also
 * lives off this volume, which is a BitLocker mount reached through FUSE, so
 * that heavy concurrent writes are not also fighting the filesystem driver.
 *
 * The report and the run records stay beside the suite:
 * they are written once, at the end, and are what a person opens afterwards.
 */
const resultsDir =
  process.env.GLOW_RESULTS ?? path.join(os.homedir(), '.cache', 'glow-qa', 'results');

/**
 * Which project this process was launched for, set by scripts/run.mjs. The
 * html reporter writes a whole directory and clears it first, so four
 * concurrent processes pointed at one folder leave only the last to finish.
 */
const projectSlot = process.env.GLOW_PROJECT ?? 'all';

const target = process.env.GLOW_URL ?? 'https://glow-app.co';
if (/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/i.test(target)) {
  throw new Error(
    `Refusing to run against ${target}.\n\n` +
      'This suite tests deployed builds. A local address is somebody\'s development\n' +
      'environment, and a QA run would disturb the chain and the wallets they are\n' +
      'working with.'
  );
}

/**
 * Only Chromium can simulate a passkey or read the clipboard back, so those
 * checks run in Chrome and skip in Safari.
 */
const SHAPES = [PHONES.chromium, PHONES.webkit];
const use = (shape: Phone, network: Network) => ({
  ...shape.context,
  launchOptions: shape.launch,
  network,
  // Traces record typed text and every DOM snapshot, so a mainnet phrase would
  // be in them. Failure screenshots are taken masked instead (src/utils/redact.ts).
  ...(network === 'mainnet' ? { trace: 'off' as const, screenshot: 'off' as const } : {}),
});

/**
 * Where a flow can run is written on the flow itself, as a tag (see
 * src/utils/places.ts):
 *
 *   no tag      mainnet and hosted regtest (glow-app.co with ?network=regtest)
 *   @mainnet    mainnet only
 *   @regtest    hosted regtest only
 *   @pair       uses the funded pair. On mainnet that is the tester's money: wallet A
 *               pays, wallet B is paid, and each flow says what it costs.
 *   @chain      the on-chain run, real Bitcoin transactions between A and B
 *               (tests/d-onchain/onchain-run): once, in Chrome, last, on
 *               each network, after the @pair flows and a report.
 *
 *   @exit       the regtest exit, on its own wallet (tests/i-exit/exit-run)
 *
 * Mainnet comes first.
 *
 * Before a run, scripts/plan.mjs gives every flow exactly one place and writes
 * the result to the file GLOW_PLAN names. Each project then runs only the
 * flows planned for its place. Without a plan (a plain `npx playwright test`),
 * the tags alone decide.
 */
type Place = 'mainnet' | 'regtest';

interface Plan {
  places: Partial<Record<Place, string[]>>;
}

const plan: Plan | null = process.env.GLOW_PLAN
  ? (JSON.parse(readFileSync(process.env.GLOW_PLAN, 'utf8')) as Plan)
  : null;

const devScope = process.env.GLOW_SCOPE === 'dev';

/**
 * One grep per project, built from what a test must carry, what it must not,
 * and, during a planned run, the flows this place was given. Lookaheads, so
 * every condition holds at once.
 */
function select(place: Place, need: string[], avoid: string[]): RegExp {
  const parts = [
    ...need.map((tag) => `(?=.*${tag})`),
    ...avoid.map((tag) => `(?!.*${tag})`),
  ];
  if (plan) {
    const ids = plan.places[place] ?? [];
    parts.push(ids.length ? `(?=.*(?:^|\\s)(?:${ids.join('|')})\\s)` : '(?!)');
  }
  return new RegExp(`^${parts.join('')}`);
}

/** Developer mode is its own run: in it, only @dev; outside it, never @dev. */
const dev = devScope ? { need: ['@dev'], avoid: [] } : { need: [], avoid: ['@dev'] };

/**
 * Tests tagged @pair use the funded pair: wallet A, which lives in Chrome, and
 * wallet B, which lives in Safari (src/fixtures/shared-wallets.ts). They run in
 * projects of their own, one test at a time, because two tests driving the
 * same two wallets at once would each see the other's payments.
 *
 * `pair-chrome` runs them with A as the test's wallet and B as the other side,
 * `pair-safari` the other way round, so every payment is made once in each
 * direction: both browsers send, both receive, and the money ends where it
 * started. The runner runs the two one after the other, then `pair-top-up`
 * tops up either wallet that has run low, ready for the next run.
 */
const TOP_UP = /pair-top-up\.spec\.ts/;

/**
 * Steps of a mainnet run that are not checks on Glow: open the wallets and
 * read them before anything spends, put the tester's money into A, and read them
 * again at the end for the cost. Each runs only when the runner asks for it.
 */
const MAINNET_STEPS = /tests\/mainnet\//;

/** The on-chain run, its own project on each network. */
const CHAIN = /onchain-run\.spec\.ts/;

/**
 * The regtest exit, on a wallet of its own. `exit` runs in a run: the exit's
 * fee paid from the faucet, stopped before "Exit Spark", and an exit on a
 * throwaway wallet rebuilt at a higher fee (exit-rebuild). `exit-start` taps it
 * after the tester's yes, and `exit-watch` is the timer's visit until the exit
 * lands; both only through scripts/exit.mjs. Chrome alone: the wallet reaches
 * the chain through a redirect (src/utils/regtestChain.ts).
 */
const EXIT = /i-exit\/exit-(run|rebuild|start|watch)\.spec\.ts/;
const exitProject = (name: string, file: string, grep?: RegExp) => ({
  name,
  testMatch: new RegExp(`i-exit/${file}\\.spec\\.ts`),
  grep,
  workers: 1,
  fullyParallel: false,
  // A retry would pay a second exit fee, or start a second visit.
  retries: 0,
  timeout: 25 * 60_000,
  use: use(PHONES.chromium, 'regtest'),
});
const mainnetStep = (name: string, file: string) => ({
  name,
  testMatch: new RegExp(`tests/mainnet/${file}\\.spec\\.ts`),
  workers: 1,
  retries: 0,
  timeout: 20 * 60_000,
  use: use(PHONES.chromium, 'mainnet'),
});

const regtestBrowser = (shape: Phone) => ({
  name: shape.key,
  testIgnore: [TOP_UP, MAINNET_STEPS, CHAIN, EXIT],
  grep: select('regtest', dev.need, [...dev.avoid, '@pair', '@chain', '@mainnet']),
  use: use(shape, 'regtest'),
});

const pairProject = (shape: Phone) => ({
  name: shape.engine === 'chromium' ? 'pair-chrome' : 'pair-safari',
  testIgnore: [TOP_UP, MAINNET_STEPS, CHAIN, EXIT],
  grep: select('regtest', ['@pair', ...dev.need], [...dev.avoid, '@chain', '@mainnet']),
  workers: 1,
  use: use(shape, 'regtest'),
});

/**
 * On mainnet, flows that need no money run in both browsers on the stored
 * empty wallet, or on a page of their own.
 *
 * The @pair flows run in both browsers too, one test at a time, but the money
 * only ever goes one way: wallet A pays and wallet B is paid. In
 * `mainnet-pair-chrome` A is in Chrome and B in Safari, in
 * `mainnet-pair-safari` the other way round, so each browser both pays and is
 * paid. What B receives stays in B until the tester says where it goes; `mainnet-end`
 * only reads both wallets for the cost. One wallet
 * spending keeps the tester's money easy to count: the budget is what A may lose.
 */
const mainnetBrowser = (shape: Phone) => ({
  name: `${shape.key}-mainnet`,
  testIgnore: [TOP_UP, MAINNET_STEPS, CHAIN, EXIT],
  grep: select('mainnet', dev.need, [...dev.avoid, '@pair', '@chain', '@regtest']),
  use: use(shape, 'mainnet'),
});

const mainnetPair = (shape: Phone) => ({
  name: shape.engine === 'chromium' ? 'mainnet-pair-chrome' : 'mainnet-pair-safari',
  testIgnore: [TOP_UP, MAINNET_STEPS, CHAIN, EXIT],
  grep: select('mainnet', ['@pair', ...dev.need], [...dev.avoid, '@chain', '@regtest']),
  workers: 1,
  // A retry would pay a second time. A failure here is read, not retried.
  retries: 0,
  use: use(shape, 'mainnet'),
});

/**
 * The on-chain run, real Bitcoin transactions between A (Chrome) and B
 * (Safari). They share a few transactions between them and wait on blocks,
 * so they run once, one at a time, in file order: see
 * tests/d-onchain/onchain-run.spec.ts. The same run on regtest, on the regtest
 * pair, is `chain`; its flows that need a deposit still confirming carry
 * @mainnet and stay out of it.
 */
const mainnetChain = {
  name: 'mainnet-chain',
  testMatch: CHAIN,
  grep: select('mainnet', ['@chain', ...dev.need], [...dev.avoid, '@regtest']),
  workers: 1,
  retries: 0,
  use: use(PHONES.chromium, 'mainnet'),
};

const regtestChain = {
  name: 'chain',
  testMatch: CHAIN,
  grep: select('regtest', ['@chain', ...dev.need], [...dev.avoid, '@mainnet']),
  workers: 1,
  retries: 0,
  use: use(PHONES.chromium, 'regtest'),
};

export default defineConfig<GlowOptions>({
  testDir: './tests',
  outputDir: path.join(resultsDir, projectSlot),

  fullyParallel: true,
  /**
   * One worker per project when watching, so each has a single window that
   * stays where it is put.
   *
   * Headless there are no windows to keep apart, and the slow tests are slow
   * because they are waiting on a deposit to settle rather than because they
   * are busy, so waiting on several at once is worth having. But this count is
   * per process and the runner starts one process per project: four here meant
   * sixteen browsers at once, against a faucet the runner's own note keeps to
   * two callers. That showed up as browsers dying mid-test with `Channel
   * closed`. Two per project is eight in total, which the machine and the
   * faucet both carry.
   */
  workers: headless ? 2 : 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  retries: 1,
  forbidOnly: !!process.env.CI,

  reporter: [
    ['list'],
    ['html', { outputFolder: path.join('artifacts', 'report', projectSlot), open: 'never' }],
    ['./src/reporters/results.ts'],
  ],

  use: {
    baseURL: target,
    headless,
    // A cold load pulls the WASM SDK down before anything renders. Bounding
    // navigation means a stalled load is retried quickly rather than sitting
    // on the whole test budget first.
    navigationTimeout: 45_000,
    actionTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // No video: a failure keeps a screenshot and a trace, nothing more
    // (2026-10-18).
    video: 'off',
  },

  projects: [
    ...SHAPES.map(regtestBrowser),
    ...SHAPES.map(pairProject),
    regtestChain,
    exitProject('exit', 'exit-(run|rebuild)', select('regtest', ['@exit', ...dev.need], [...dev.avoid, '@mainnet'])),
    exitProject('exit-start', 'exit-start'),
    exitProject('exit-watch', 'exit-watch'),
    {
      name: 'pair-top-up',
      testMatch: TOP_UP,
      grep: devScope ? /@dev/ : undefined,
      workers: 1,
      use: use(PHONES.chromium, 'regtest'),
    },
    ...SHAPES.map(mainnetBrowser),
    ...SHAPES.map(mainnetPair),
    mainnetChain,
    mainnetStep('mainnet-check', 'check'),
    mainnetStep('mainnet-fund', 'fund'),
    mainnetStep('mainnet-receive-usd', 'receive-usd'),
    mainnetStep('mainnet-end', 'end'),
    mainnetStep('mainnet-sweep', 'sweep'),
  ],
});

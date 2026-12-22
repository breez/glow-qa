#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import dotenv from 'dotenv';

/**
 * Decides, before anything runs, where every flow runs.
 *
 * Each flow says where it can run (its tags, see src/utils/places.ts). This
 * script checks which of those places are up, gives every flow exactly one,
 * and prints the plan. Nothing tries a place, fails, and falls back: a flow
 * that cannot run anywhere this time is listed as skipped, with the reason,
 * and never opens a browser.
 *
 *   node scripts/plan.mjs mainnet,regtest
 *
 * Priority is mainnet, then hosted regtest: a flow runs in the
 * first place on its list that is up and can give it what it needs.
 *
 * On mainnet, money (2026-10-12):
 * - The budget is what the run may lose: fees, and what is paid outside A and
 *   B. Money A pays B is not lost, so it does not count against the budget.
 *   By default it is everything A holds: the tester puts in about 15 000 sats and
 *   the run goes as far as they take it (2026-10-19). GLOW_BUDGET, in
 *   sats, sets a lower one.
 * - Wallet A still has to hold what is out with B at any moment, so a flow
 *   that pays also needs it to fit in what A holds.
 * - A flow that only needs money to be there (a screen that needs a balance)
 *   runs on what A already holds, budget or not, once A holds enough: 5 000
 *   sats, or more where the flow says so (a dollar quote, at the day's price).
 * - The @pair flows run in both browsers, so they cost twice, except those
 *   marked to run once (the $2 dollar sends); the @chain flows once. Each
 *   figure is the most a flow may cost, written on the flow; a dollar cost is
 *   booked in sats at the day's bitcoin price.
 * - The @chain flows share their transactions, so they all run or none do.
 *   Above 5 sats per vbyte they wait for the tester: the plan stops and asks.
 *
 * The third cycle (GLOW_THIRD=1, `run.mjs third`; 2026-12-17) turns the
 * priority round: every flow that can run on regtest runs there, and mainnet
 * gets only what regtest cannot do (the @mainnet flows, and `MAINNET_TOO`).
 * Its on-chain flows stay on regtest, so the mainnet-only ones are skipped,
 * and so are the dollar sends to another chain (`LEFT_OFF_THIRD`).
 *
 * Before any of that, the plan checks that the suite cannot pay a stranger on
 * mainnet (see `lockHolds`), and refuses mainnet altogether when it can.
 *
 * Writes artifacts/plan.json, which the config reads through GLOW_PLAN.
 */

dotenv.config({ path: '.env', quiet: true });

const PRIORITY = ['mainnet', 'regtest'];
/** A @pair flow runs on mainnet in both browsers, so it costs twice. */
const PAIR_PASSES = 2;
/** What A must hold for the flows that need a balance but pay nothing. */
const SCREEN_FLOOR = 5_000;
/** Above this, on-chain flows wait for the tester's yes (GLOW_FEE_RATE_OK). */
const FEE_RATE_LIMIT = 5;
const PLAN_FILE = 'artifacts/plan.json';
const START_FILE = 'artifacts/mainnet-start.json';

const wanted = (process.argv[2] ?? 'mainnet,regtest').split(',').filter(Boolean);
const devScope = process.env.GLOW_SCOPE === 'dev';
const thirdCycle = process.env.GLOW_THIRD === '1';
/** Runs on both, but its mainnet half checks what regtest lacks: the riyal (H49). */
const MAINNET_TOO = new Set(['H49']);
/** Left off the third cycle to keep it cheap: the dollar sends to the tester's Ethereum address (2026-12-17). */
const LEFT_OFF_THIRD = new Set(['F30', 'F31', 'F32']);
const budgetAsked = Number(process.env.GLOW_BUDGET ?? 0) || 0;
const feeRateOk = Math.max(FEE_RATE_LIMIT, Number(process.env.GLOW_FEE_RATE_OK) || 0);

/*
 * The most one on-chain send may cost, sized from today's fee unless .env
 * fixes it (2026-10-27): Glow's Slow send cost 1 230 sats at 1 sat/vB
 * and 1 710 at 3, about 990 + 240 a sat/vB; a tenth on top for headroom, and
 * never above 2 500. The flows' reserved costs are read with it, every send
 * stops above it (src/utils/mainnet.ts), and run.mjs hands it to the run.
 */
if (!process.env.GLOW_ONCHAIN_FEE_CAP && wanted.includes('mainnet')) {
  const rate = await networkFeeRate();
  if (rate != null) process.env.GLOW_ONCHAIN_FEE_CAP = String(Math.min(2_500, Math.ceil((990 + 240 * rate) * 1.1)));
}

/*
 * GLOW_IDS (space-separated catalog IDs) keeps the plan to those flows, as a
 * grep does for a plain run (2026-12-22, for run.yml's mainnet jobs). E3 to
 * E6 come as one: converting to dollars commits the run to converting back.
 */
const ONE_STORY = [['E3', 'E4', 'E5', 'E6']];
const askedIds = new Set((process.env.GLOW_IDS ?? '').split(/\s+/).filter(Boolean));
for (const story of ONE_STORY) if (story.some((id) => askedIds.has(id))) story.forEach((id) => askedIds.add(id));
const flows = (await listFlows()).filter((flow) => !askedIds.size || askedIds.has(flow.id));
if (askedIds.size) console.log(`Only the flows asked for: ${[...askedIds].sort().join(' ')}`);
const up = await checkPlaces();
const plan = assign(flows, up);

if (plan.mainnet.askTester) {
  const rate = plan.mainnet.feeRate;
  const question =
    `Network fees are ${rate} sats/vbyte, above ${feeRateOk}. ` +
    `The on-chain flows broadcast ${plan.mainnet.chainTransactions} real transactions at that rate.`;
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`\n${question}\nContinue with them? [y/N] `);
    rl.close();
    if (/^y(es)?$/i.test(answer.trim())) {
      process.env.GLOW_FEE_RATE_OK = String(rate);
      console.log(`Going ahead up to ${rate} sats/vbyte. Run again with GLOW_FEE_RATE_OK=${rate} to skip this question.`);
      Object.assign(plan, assign(flows, up, rate));
    } else {
      Object.assign(plan, assign(flows, up, 0, 'the tester said no: network fees were above their limit'));
    }
  } else {
    console.error(
      `\n${question}\nAsk the tester before going on. Nothing was run.\n` +
        `  Yes:          GLOW_FEE_RATE_OK=${rate} (with the same command)\n` +
        '  Not on-chain: GLOW_ONCHAIN=off (the on-chain flows run on regtest instead)\n'
    );
    process.exit(3);
  }
}

await mkdir('artifacts', { recursive: true });
await writeFile(PLAN_FILE, JSON.stringify(plan, null, 2));
printPlan(plan, up);

/**
 * Every flow in the suite, one entry per ID, with where it can run and what
 * it needs in each place. Most IDs are one test that runs in both places; an
 * on-chain flow is two, a regtest version and a mainnet one, and C2 is four.
 */
async function listFlows() {
  const json = await capture('npx', ['playwright', 'test', '--list', '--reporter=json']);
  const report = JSON.parse(json);
  if (report.errors?.length) {
    throw new Error(`The suite does not load:\n${report.errors.map((e) => e.message).join('\n')}`);
  }

  const byId = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const id = spec.title.match(/^((?:DEV-)?[A-Z]{1,3}\d+[a-z]?)\b/)?.[1];
      if (!id) continue; // a step of a run (top-up, mainnet check), not a flow
      const tags = new Set(spec.tags ?? []);
      if (tags.has('dev') !== devScope) continue;
      // Started by hand after the tester's yes (npm run exit:start), never planned.
      if (tags.has('exit-start')) continue;

      const notes = spec.tests[0]?.annotations ?? [];
      const flow = byId.get(id) ?? {
        id,
        title: spec.title,
        file: spec.file,
        places: [],
        // Why it cannot run on mainnet, for a flow that cannot.
        why: null,
        // Set in .env or the flow is skipped wherever it runs.
        needs: [],
        mainnet: { pair: false, chain: false, once: false, uses: 0, spends: 0, spendsUsd: 0, holds: 0, holdsUsd: 0, needs: [] },
        regtest: { pair: false, exit: false },
        tests: new Set(),
      };
      // The same title can be two tests: an on-chain flow's regtest version
      // and its mainnet one are named alike, in different files.
      const key = `${spec.file}: ${spec.title}`;
      if (flow.tests.has(key)) {
        byId.set(id, flow);
        continue;
      }
      flow.tests.add(key);

      const places = tags.has('mainnet') ? ['mainnet'] : tags.has('regtest') ? ['regtest'] : ['mainnet', 'regtest'];
      for (const place of places) if (!flow.places.includes(place)) flow.places.push(place);
      flow.why ??= notes.find((n) => n.type === 'regtest only')?.description ?? null;
      for (const note of notes) {
        if (note.type === 'needs' && !flow.needs.includes(note.description)) flow.needs.push(note.description);
      }

      if (places.includes('mainnet')) {
        flow.mainnet.pair ||= tags.has('pair');
        flow.mainnet.chain ||= tags.has('chain');
        // A flow can be several tests; its cost is all of them.
        flow.mainnet.uses += sats(notes, 'uses');
        flow.mainnet.spends += sats(notes, 'spends');
        flow.mainnet.spendsUsd += sats(notes, 'spends usd');
        flow.mainnet.once ||= notes.some((n) => n.type === 'once');
        flow.mainnet.holds = Math.max(flow.mainnet.holds, sats(notes, 'holds'));
        flow.mainnet.holdsUsd = Math.max(flow.mainnet.holdsUsd, sats(notes, 'holds usd'));
        for (const note of notes) {
          if (note.type === 'mainnet needs' && !flow.mainnet.needs.includes(note.description)) {
            flow.mainnet.needs.push(note.description);
          }
        }
      }
      if (places.includes('regtest')) {
        flow.regtest.pair ||= tags.has('pair');
        flow.regtest.exit ||= tags.has('exit');
      }
      byId.set(id, flow);
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report.suites ?? []) walk(suite);
  // A flow whose mainnet half exists has nothing to explain about mainnet.
  for (const flow of byId.values()) if (flow.places.includes('mainnet')) flow.why = null;
  return [...byId.values()];
}

function sats(annotations, type) {
  const note = annotations.find((a) => a.type === type);
  return note ? Number(note.description) || 0 : 0;
}

/**
 * Seconds, not minutes: what each place needs, asked before any test starts.
 * Mainnet opens its wallets once, headless, to read what A and B hold.
 */
async function checkPlaces() {
  const up = {};

  if (wanted.includes('regtest')) {
    const site = await reachable('https://glow-app.co');
    const faucet = await faucetAnswers();
    up.regtest = site
      ? { ok: true, note: faucet ? null : 'the faucet is not answering: a wallet that runs low cannot be topped up' }
      : { ok: false, why: 'glow-app.co is not answering' };
  }

  if (wanted.includes('mainnet')) {
    const site = await reachable('https://glow-app.co');
    const unlocked = await lockHolds();
    if (!site) {
      up.mainnet = { ok: false, why: 'glow-app.co is not answering' };
    } else if (unlocked.length) {
      up.mainnet = { ok: false, why: 'the safety lock can be walked around (see above)' };
      console.error('\nMainnet refused: these could pay someone other than A, B or the tester.');
      for (const line of unlocked) console.error(`  ${line}`);
    } else {
      const code = await run('npx', ['playwright', 'test', '--project=mainnet-check', '--reporter=line'], {
        GLOW_SPEED: 'full',
      });
      const start = existsSync(START_FILE) ? JSON.parse(await readFile(START_FILE, 'utf8')) : null;
      if (code !== 0 || !start) {
        up.mainnet = { ok: false, why: 'the mainnet wallets could not be opened' };
      } else if (start.aUnit === 'USD') {
        // A stopped run left it there (2026-10-19): they put it right by hand.
        up.mainnet = { ok: false, why: 'wallet A is held in dollars: convert it back to bitcoin by hand first' };
      } else {
        up.mainnet = {
          ok: true,
          budget: budgetAsked || start.a,
          holds: start.a,
          bPending: start.bPending ?? 0,
          // Only worth asking when the run may broadcast anything.
          feeRate: (budgetAsked || start.a) > 0 ? await networkFeeRate() : null,
          satsPerUsd: await satsPerUsd(),
          why: (budgetAsked || start.a) > 0 ? null : 'wallet A is empty: fund it first (npm run mainnet:fund)',
          note:
            start.a === 0
              ? 'wallet A is empty: fund it first (npm run mainnet:fund)'
              : start.aPending
                ? `wallet A has ${start.aPending} deposit${start.aPending === 1 ? '' : 's'} on the way from an earlier run`
                : null,
        };
      }
    }
  }

  return up;
}

/**
 * One place per flow: the first on its list that is up, in priority order.
 *
 * `rateOk` is the fee rate the tester has agreed to for the on-chain flows this run,
 * and `refusal` the reason they stay off mainnet when they have said no.
 */
function assign(flows, up, rateOk = feeRateOk, refusal = null) {
  const places = { mainnet: [], regtest: [] };
  const skipped = [];
  // Flows that run lower down their list than they could have: where they
  // could not run this time, and why.
  const moved = [];
  const mainnet = up.mainnet ?? {};
  let budgetLeft = mainnet.budget ?? 0;
  let holdsLeft = mainnet.holds ?? 0;
  let uses = 0;
  let spends = 0;

  /** Why mainnet cannot have this flow, or null when it can. Books what it costs. */
  const mainnetRefuses = (flow) => {
    const unset = flow.mainnet.needs.filter((name) => !process.env[name]);
    if (unset.length) return `needs ${unset.join(' and ')} in .env`;
    if (!flow.mainnet.pair) return null;
    const passes = flow.mainnet.once ? 1 : PAIR_PASSES;
    if (flow.mainnet.spendsUsd && mainnet.satsPerUsd) {
      flow.mainnet.spends = Math.ceil(flow.mainnet.spendsUsd * mainnet.satsPerUsd);
    }
    const out = flow.mainnet.uses + flow.mainnet.spends;
    if (out === 0) {
      // A dollar quote needs its dollars in A, at the day's price (F20, F21).
      const held = flow.mainnet.holdsUsd && mainnet.satsPerUsd
        ? Math.ceil(flow.mainnet.holdsUsd * mainnet.satsPerUsd)
        : flow.mainnet.holds;
      const floor = Math.max(SCREEN_FLOOR, held);
      return (mainnet.holds ?? 0) >= floor
        ? null
        : `needs wallet A to hold at least ${floor} sats; it holds ${mainnet.holds ?? 0}`;
    }
    if (!mainnet.budget) return mainnet.why;
    if (flow.mainnet.spends * passes > budgetLeft) {
      return `over budget: may cost ${flow.mainnet.spends * passes} sats, ${budgetLeft} left`;
    }
    if (out * passes > holdsLeft) return `wallet A cannot cover it: needs ${out * passes} sats, ${holdsLeft} left`;
    budgetLeft -= flow.mainnet.spends * passes;
    holdsLeft -= out * passes;
    uses += flow.mainnet.uses * passes;
    spends += flow.mainnet.spends * passes;
    return null;
  };

  // The on-chain flows, decided together after everything else has booked
  // its share: they share their transactions, so it is all of them or none,
  // and they run last, after the pair flows (2026-10-18).
  const chain = flows.filter((f) => f.places.includes('mainnet') && f.mainnet.chain);
  const chainCost = chain.reduce((sum, f) => sum + f.mainnet.spends, 0);
  const chainOut = chain.reduce((sum, f) => sum + f.mainnet.uses + f.mainnet.spends, 0);
  let askTester = false;
  let chainRefusal = null;

  const decide = (flow, chainVerdict) => {
    const order = thirdCycle && !MAINNET_TOO.has(flow.id) ? [...PRIORITY].reverse() : PRIORITY;
    const candidates = order.filter((p) => flow.places.includes(p) && wanted.includes(p));
    if (!candidates.length) return; // not part of this run at all

    let chosen = null;
    const refused = [];
    const refuse = (place, why) => refused.push({ id: flow.id, place, reason: why ?? 'not available' });
    for (const place of candidates) {
      if (!up[place]?.ok) {
        refuse(place, up[place]?.why);
        continue;
      }
      const unset = flow.needs.filter((name) => !process.env[name]);
      if (unset.length) {
        refuse(place, `needs ${unset.join(' and ')} in .env`);
        continue;
      }
      if (place === 'mainnet') {
        const why = flow.mainnet.chain
          ? chainVerdict
          : thirdCycle && LEFT_OFF_THIRD.has(flow.id)
            ? 'left off the third cycle: no dollar sends'
            : mainnetRefuses(flow);
        if (why) {
          refuse(place, why);
          continue;
        }
      }
      chosen = place;
      break;
    }

    if (chosen) {
      places[chosen].push(flow.id);
      moved.push(...refused);
    } else {
      skipped.push({ id: flow.id, title: flow.title, reason: refused[0]?.reason ?? 'no place available' });
    }
  };

  for (const flow of flows) if (!chain.includes(flow)) decide(flow, null);

  if (chain.length && wanted.includes('mainnet') && mainnet.ok) {
    if (refusal) chainRefusal = refusal;
    else if (thirdCycle) chainRefusal = 'left off the third cycle: the on-chain flows run on regtest';
    else if (process.env.GLOW_ONCHAIN === 'off') chainRefusal = 'left off this run (GLOW_ONCHAIN=off)';
    else if (!mainnet.budget) chainRefusal = mainnet.why;
    else if (mainnet.bPending) chainRefusal = 'wallet B still holds a deposit from an earlier run';
    else if (chainCost > budgetLeft) chainRefusal = `over budget: the on-chain flows may cost ${chainCost} sats, ${budgetLeft} left`;
    else if (chainOut > holdsLeft) chainRefusal = `wallet A cannot cover the on-chain flows: needs ${chainOut} sats, ${holdsLeft} left`;
    else if (mainnet.feeRate == null) chainRefusal = 'mainnet fees could not be read from mempool.space';
    else if (mainnet.feeRate > rateOk) {
      chainRefusal = `network fees are ${mainnet.feeRate} sats/vbyte, above ${rateOk}`;
      askTester = true;
    }
    if (!chainRefusal) {
      budgetLeft -= chainCost;
      holdsLeft -= chainOut;
      uses += chain.reduce((sum, f) => sum + f.mainnet.uses, 0);
      spends += chainCost;
    }
  }
  for (const flow of chain) decide(flow, chainRefusal);

  return {
    at: new Date().toISOString(),
    wanted,
    places,
    skipped,
    moved,
    flows: Object.fromEntries(
      flows.map((f) => [
        f.id,
        { title: f.title, places: f.places, why: f.why, mainnet: f.mainnet, regtest: f.regtest },
      ])
    ),
    mainnet: {
      budget: mainnet.budget ?? 0,
      holds: mainnet.holds ?? 0,
      uses,
      spends,
      feeRate: mainnet.feeRate ?? null,
      // The on-chain send cap this plan reserved with (see the top of this file).
      onchainFeeCap: Number(process.env.GLOW_ONCHAIN_FEE_CAP) || 2_500,
      // A to B twice, B's refund to A, B's Send All to A.
      chainTransactions: 4,
      askTester,
    },
  };
}

function printPlan(plan, up) {
  const n = (list) => list.length;
  const kind = (id) => plan.flows[id]?.mainnet ?? {};
  const lines = [];
  if (wanted.includes('mainnet')) {
    const onMainnet = plan.places.mainnet;
    const paying = onMainnet.filter((id) => kind(id).chain || kind(id).uses + kind(id).spends > 0);
    const chain = onMainnet.filter((id) => kind(id).chain);
    const money = paying.length
      ? `; ${n(paying)} of them move money${chain.length ? `, ${n(chain)} on-chain` : ''}: ` +
        `at most ${plan.mainnet.spends} sats lost to fees (budget ${plan.mainnet.budget}), ` +
        `${plan.mainnet.uses} sats out to B and back` +
        (chain.length ? `; each on-chain send capped at ${plan.mainnet.onchainFeeCap} sats (from today's fee)` : '')
      : '';
    lines.push(`${n(onMainnet)} on mainnet${money}`);
  }
  if (wanted.includes('regtest')) lines.push(`${n(plan.places.regtest)} on hosted regtest`);

  console.log(`\nRun plan: ${lines.join(', ')}.`);
  const grouped = (list) => {
    const why = new Map();
    for (const s of list) why.set(s.reason, [...(why.get(s.reason) ?? []), s.id]);
    for (const [reason, ids] of why) console.log(`  ${ids.join(', ')}: ${reason}`);
  };
  const off = plan.moved.filter((m) => m.place === 'mainnet');
  if (off.length) {
    console.log(`${n(off)} on regtest instead of mainnet this time:`);
    grouped(off);
  }
  if (plan.skipped.length) {
    console.log(`${n(plan.skipped)} skipped:`);
    grouped(plan.skipped);
  }
  for (const [place, state] of Object.entries(up)) {
    if (state.note) console.log(`Note (${place}): ${state.note}`);
  }
  console.log();
}

/**
 * The second half of the mainnet safety lock (src/utils/safety.ts): money
 * leaves only through page-object methods that check where it goes. A test
 * that pressed the button itself would skip that check, so the suite is read
 * for any such line before mainnet is allowed. Returns where the lock can be
 * walked around, as "file:line  what to do instead".
 */
async function lockHolds() {
  const RULES = [
    [/\bconfirmButton\s*\.\s*(click|tap|press|dispatchEvent)\s*\(/, 'press Confirm only through send.confirm()'],
    [/send-confirm-button/, 'reach Confirm only through the Send page object'],
    [/\brefunds\s*\.\s*destination\s*\.\s*fill\s*\(/, 'enter a refund address only through refunds.enterDestination()'],
    [/\bdeposits\s*\.\s*claim\s*\.\s*click\s*\(/, 'approve a deposit only through deposits.approve()'],
    [/['"\/]\^?Approve\b.*\.\s*click\s*\(/, 'approve a deposit only through deposits.approve()'],
    [/\b(speedOption\([^)]*\)|earlyOption|standardWait)\s*\.\s*click\s*\(/, 'choose a speed only through deposits.chooseSpeed()'],
    // The unilateral exit is not tested on mainnet (2026-10-27), and is never started there.
    [/\bexit\s*\.\s*(build|rebuild|startExit)\s*\.\s*click\s*\(/, 'the unilateral exit is never started on mainnet'],
    // The dollar quote's Send has no test id: only send.sendDollars() may tap it.
    [/name:\s*'Send',\s*exact:\s*true\s*\}\)\s*\.\s*(click|tap|press|dispatchEvent)\s*\(/, 'send dollars only through send.sendDollars()'],
  ];
  // The page objects that hold the checks are where these belong.
  const HOME = new Set(['src/pages/SendSheet.ts', 'src/pages/Refunds.ts', 'src/pages/Deposits.ts']);
  // Start an exit, on wallets that are regtest by construction (src/utils/exitWallet.ts).
  const REGTEST_EXIT = new Set(['tests/i-exit/exit-start.spec.ts', 'tests/i-exit/exit-rebuild.spec.ts']);
  const found = [];
  for (const root of ['tests', 'src']) {
    for (const file of await sources(root)) {
      if (HOME.has(file) || REGTEST_EXIT.has(file)) continue;
      const lines = (await readFile(file, 'utf8')).split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        for (const [rule, instead] of RULES) {
          if (rule.test(line)) found.push(`${file}:${i + 1}  ${instead}`);
        }
      });
    }
  }
  return found;
}

async function sources(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await sources(full)));
    else if (/\.(ts|mjs|js)$/.test(entry.name)) files.push(full);
  }
  return files;
}

async function reachable(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8_000) });
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

/** The network fee rate for the next half hour, sats per vbyte, or null. */
/** How many sats a dollar buys today, or null when the price can't be read. */
async function satsPerUsd() {
  try {
    const res = await fetch('https://mempool.space/api/v1/prices', { signal: AbortSignal.timeout(10_000) });
    const { USD } = await res.json();
    return typeof USD === 'number' && USD > 0 ? 1e8 / USD : null;
  } catch {
    return null;
  }
}

async function networkFeeRate() {
  try {
    const res = await fetch('https://mempool.space/api/v1/fees/recommended', { signal: AbortSignal.timeout(10_000) });
    const fees = await res.json();
    return typeof fees.halfHourFee === 'number' ? fees.halfHourFee : null;
  } catch {
    return null;
  }
}

/** A query that costs nothing and needs the credentials to be right. */
async function faucetAnswers() {
  if (!process.env.FAUCET_USERNAME || !process.env.FAUCET_PASSWORD) return false;
  const credentials = Buffer.from(`${process.env.FAUCET_USERNAME}:${process.env.FAUCET_PASSWORD}`).toString('base64');
  try {
    const res = await fetch(process.env.FAUCET_URL || 'https://api.lightspark.com/graphql/spark/rc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${credentials}` },
      body: JSON.stringify({ query: '{ __typename }' }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function capture(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, GLOW_PLAN: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => (out ? resolve(out) : reject(new Error(`${cmd} ${args.join(' ')} printed nothing`))));
  });
}

function run(cmd, args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: { ...process.env, GLOW_PLAN: '', GLOW_PROJECT: 'mainnet-check', ...env },
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GitHub reader for /qa-plan-update. Prints JSON and changes nothing on GitHub.
 *
 *   node scripts/plan-update-fetch.mjs changes      what changed since .qa-plan-update.json
 *   node scripts/plan-update-fetch.mjs diff <repo> <pr|sha>   a PR's or commit's changed files with patches
 *
 * glow-web: every commit on main is live on glow-app.co (2026-10-21), a few
 * minutes after it lands. A commit counts as live 5 minutes after it reached main
 * (2026-10-26); a newer one is left for the next check.
 * spark-sdk: a change reaches users only once Glow's SDK build contains it, so the SDK
 * is read only when Glow moves to another build: every change between the build Glow
 * ran at the last check and the one it runs now. Only that build is kept between
 * checks, no list of changes waiting (2026-11-13).
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = path.join(ROOT, '.qa-plan-update.json');
const GLOW = 'breez/glow-web';
const SDK = 'breez/spark-sdk';

// How long glow-app.co takes to serve what was merged, with room to spare.
const DEPLOY_BUFFER_MS = 5 * 60_000;
const LIVE_BEFORE = new Date(Date.now() - DEPLOY_BUFFER_MS).toISOString();

// Paths in the SDK that end up in Glow's web build; everything else (other
// languages, CLI, server storage, CI, docs) never reaches a Glow user. Also the
// shared macros every part of the build uses, and the outside libraries' versions
// (Cargo.toml, Cargo.lock at the top), which change Glow without touching its code
// (2026-11-13).
const SDK_USED_BY_GLOW = [
  'crates/breez-sdk/core/', 'crates/breez-sdk/common/', 'crates/breez-sdk/wasm/',
  'crates/breez-sdk/lnurl/', 'crates/breez-sdk/lnurl-models/', 'crates/spark/',
  'crates/spark-wallet/', 'crates/flashnet/', 'crates/platform-utils/',
  'crates/utils/', 'crates/internal/', 'crates/macros/', 'packages/wasm/',
  'Cargo.toml', 'Cargo.lock',
];

function token() {
  // In GitHub Actions the run's own token; on the laptop, git's saved credential.
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, SSH_ASKPASS: '', GIT_ASKPASS: '', GIT_TERMINAL_PROMPT: '0' },
  }).toString();
  const line = out.split('\n').find((l) => l.startsWith('password='));
  if (!line) throw new Error('No GitHub credential from git credential fill');
  return line.slice('password='.length);
}

const AUTH = { Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28' };

async function gh(url, accept = 'application/vnd.github+json') {
  const res = await fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    headers: { ...AUTH, Accept: accept },
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return accept.includes('raw') ? res.text() : res.json();
}

async function ghAll(url) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = url.includes('?') ? '&' : '?';
    const batch = await gh(`${url}${sep}per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

const raw = (repo, file, ref = 'main') =>
  gh(`/repos/${repo}/contents/${file}?ref=${ref}`, 'application/vnd.github.raw');

// With `liveBefore`, stops at the first commit that reached main after it: that
// one and everything after it are read again next time.
async function newCommits(repo, from, liveBefore) {
  let commits;
  let head;
  if (from.last_commit) {
    commits = (await gh(`/repos/${repo}/compare/${from.last_commit}...main`)).commits;
    head = commits.at(-1)?.sha ?? from.last_commit;
  } else {
    commits = (await ghAll(`/repos/${repo}/commits?sha=main&since=${from.since}`)).reverse();
    head = (await gh(`/repos/${repo}/commits/main`)).sha;
  }
  if (!liveBefore) return { head, commits, deploying: 0 };
  const cut = commits.findIndex((c) => c.commit.committer.date > liveBefore);
  if (cut === -1) return { head, commits, deploying: 0 };
  const live = commits.slice(0, cut);
  return { head: live.at(-1)?.sha ?? from.last_commit ?? null, commits: live, deploying: commits.length - cut };
}

// Groups commits by the PR they came from; commits pushed without a PR stay on their own.
async function byPr(repo, commits) {
  const prs = new Map();
  const loose = [];
  for (const c of commits) {
    const pulls = (await gh(`/repos/${repo}/commits/${c.sha}/pulls`)).filter((p) => p.merged_at);
    if (!pulls.length) {
      const full = await gh(`/repos/${repo}/commits/${c.sha}`);
      loose.push({
        sha: c.sha, date: c.commit.committer.date, message: c.commit.message.slice(0, 600),
        files: full.files.map((f) => f.filename),
      });
      continue;
    }
    for (const p of pulls) if (!prs.has(p.number)) prs.set(p.number, p);
  }
  const items = [];
  for (const p of prs.values()) {
    const files = await ghAll(`/repos/${repo}/pulls/${p.number}/files`);
    items.push({
      number: p.number, title: p.title, url: p.html_url, merged_at: p.merged_at,
      merge_sha: p.merge_commit_sha, body: (p.body ?? '').slice(0, 1500),
      files: files.map((f) => f.filename),
    });
  }
  return { prs: items.sort((a, b) => a.merged_at.localeCompare(b.merged_at)), loose };
}

// Which SDK build Glow runs: an npm version (as locked, so a range like ^0.28.0 reads
// right), or a vendored build from one commit (vendor/SOURCE_COMMIT), sometimes with
// unmerged SDK PRs on top, named in the vendoring commit's message as
// "plus breez/spark-sdk#1234".
async function sdkInGlow() {
  const pkg = JSON.parse(await raw(GLOW, 'package.json'));
  const dep = pkg.dependencies?.['@breeztech/breez-sdk-spark'] ?? '';
  if (!dep.startsWith('file:')) {
    const lock = JSON.parse(await raw(GLOW, 'package-lock.json'));
    const ref = lock.packages?.['node_modules/@breeztech/breez-sdk-spark']?.version ?? dep.replace(/^[\^~]/, '');
    return { kind: 'npm', ref, extras: [] };
  }
  const ref = (await raw(GLOW, 'vendor/SOURCE_COMMIT')).trim();
  const [last] = await gh(`/repos/${GLOW}/commits?path=vendor/SOURCE_COMMIT&per_page=1`);
  const extras = [...(last?.commit.message ?? '').matchAll(/spark-sdk#(\d+)/g)].map((m) => Number(m[1]));
  return { kind: 'vendored', ref, extras, vendored_by: last?.commit.message.split('\n')[0] };
}

// Every commit in `head` and not in `base`, all pages.
async function between(base, head) {
  const out = [];
  for (let page = 1; ; page++) {
    const cmp = await gh(`/repos/${SDK}/compare/${base}...${head}?per_page=100&page=${page}`);
    out.push(...cmp.commits);
    if (!cmp.commits.length || out.length >= cmp.total_commits) return { status: cmp.status, commits: out };
  }
}

// What Glow's move from one SDK build to another brought, and what it took away (a
// move back, or to a build without some of what it had). Unmerged PRs on top count too.
async function sdkMoved(before, now) {
  if (!before) return { first_check: true, prs: [], loose: [], left: { prs: [], loose: [] } };
  const extrasIn = now.extras.filter((n) => !before.extras.includes(n));
  const extrasOut = before.extras.filter((n) => !now.extras.includes(n));
  let arrived = { prs: [], loose: [] };
  let left = { prs: [], loose: [] };
  if (before.ref !== now.ref) {
    const there = await between(before.ref, now.ref);
    arrived = await byPr(SDK, there.commits);
    if (there.status === 'behind' || there.status === 'diverged') {
      left = await byPr(SDK, (await between(now.ref, before.ref)).commits);
    }
  }
  const onTop = async (numbers) => {
    const out = [];
    for (const n of numbers) {
      const p = await gh(`/repos/${SDK}/pulls/${n}`);
      const files = await ghAll(`/repos/${SDK}/pulls/${n}/files`);
      out.push({
        number: n, title: p.title, url: p.html_url, merged_at: p.merged_at, on_top_unmerged: true,
        body: (p.body ?? '').slice(0, 1500), files: files.map((f) => f.filename),
      });
    }
    return out;
  };
  arrived.prs.push(...(await onTop(extrasIn)).filter((p) => !arrived.prs.some((a) => a.number === p.number)));
  left.prs.push(...(await onTop(extrasOut)).filter((p) => !arrived.prs.some((a) => a.number === p.number)));
  for (const item of [...arrived.prs, ...arrived.loose, ...left.prs, ...left.loose]) {
    item.used_by_glow = item.files.some((f) => SDK_USED_BY_GLOW.some((p) => f.startsWith(p)));
  }
  return { ...arrived, left };
}

async function changes() {
  const state = JSON.parse(readFileSync(STATE, 'utf8'));

  const glowNew = await newCommits(GLOW, state.glow_web, LIVE_BEFORE);
  const glow = await byPr(GLOW, glowNew.commits);

  const issues = (await ghAll(`/repos/${GLOW}/issues?state=closed&since=${state.issues_since}`))
    .filter((i) => !i.pull_request && i.closed_at >= state.issues_since)
    .map((i) => ({
      number: i.number, title: i.title, url: i.html_url, closed_at: i.closed_at,
      reason: i.state_reason, body: (i.body ?? '').slice(0, 800),
    }));

  const build = await sdkInGlow();
  const sdk = await sdkMoved(state.sdk?.glow_build, build);

  const watch = [];
  for (const w of state.watch) {
    const repo = w.repo === 'spark-sdk' ? SDK : GLOW;
    const p = await gh(`/repos/${repo}/pulls/${w.pr}`);
    let now;
    if (repo === SDK) {
      // An SDK PR is live only once Glow's build has it.
      now = sdk.prs.some((a) => a.number === w.pr) ? 'in_glow' : p.merged_at ? 'merged, not in Glow yet' : p.state;
    } else {
      // A glow-web PR merged in the last 5 minutes is not on glow-app.co yet.
      now = p.merged_at ? (p.merged_at <= LIVE_BEFORE ? 'merged' : 'deploying') : p.state;
    }
    watch.push({ ...w, state: now, merged_at: p.merged_at, title: p.title });
  }

  console.log(JSON.stringify({
    checked_at: new Date().toISOString(),
    glow_web: { head: glowNew.head, live_before: LIVE_BEFORE, deploying: glowNew.deploying, ...glow, closed_issues: issues },
    sdk: { glow_build_before: state.sdk?.glow_build ?? null, glow_build: build, ...sdk },
    watch,
  }, null, 2));
}

async function diff(repo, ref) {
  const full = repo.includes('/') ? repo : `breez/${repo}`;
  const files = /^[0-9a-f]{7,40}$/.test(ref)
    ? (await gh(`/repos/${full}/commits/${ref}`)).files
    : await ghAll(`/repos/${full}/pulls/${ref}/files`);
  for (const f of files) {
    console.log(`\n=== ${f.filename} (${f.status}, +${f.additions} -${f.deletions})`);
    console.log(f.patch ?? '(no text diff)');
  }
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'changes') await changes();
else if (cmd === 'diff' && args.length === 2) await diff(args[0], args[1]);
else {
  console.error('usage: plan-update-fetch.mjs changes | diff <repo> <pr|sha>');
  process.exit(1);
}

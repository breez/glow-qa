# Glow Web QA suite: hand-off for running on GitHub

The Playwright suite that runs every weekday morning against glow-app.co, so it
can run on every glow-web PR instead. How to wire it in, and how to split it, is
the team's call. The open questions are at the end.

Every flow is in `docs/test-plan.md`: what the user does, what must be true,
and where it runs. About 320 flows in nine groups (A to I).

## Read first: real money and fake money

Mainnet is real money; hosted regtest is fake money. Every test carries a tag
in its title that says where it may run:

- No tag: either one. The same test runs with fake money in a regtest run and
  with real money in a mainnet run. The command decides, not the test.
- `@mainnet`: real money only. A regtest run never picks it.
- `@regtest`: fake money only. A mainnet run never picks it.

In the plan, about 200 flows run on either, about 55 on real money only and
about 35 on fake money only (9 of those on the local setup). The plan's
"Runs on" column gives each flow's place, the same as its tag.

The commands:

- `npm run qa:regtest`: fake money only. This is the one for GitHub.
- `npm run qa:mainnet`: real money only.
- `npm run qa`: both, real money included. Not for GitHub.
- `npm run mainnet:fund`, `mainnet:sweep` and the other `mainnet:` commands:
  they put money into the real-money wallets and empty them. Not for GitHub.

Real money is only ever spent from wallet A, only up to the run's budget, and
only to the suite's own wallets and addresses. The safety lock in
`src/utils/safety.ts` refuses anything else.

Other tags are not about money: `@pair` (the funded wallets A and B),
`@chain` (the on-chain run, group D, last in a run), `@dev` (developer mode,
`npm run qa:dev`) and `@exit` (the unilateral exit).

## What is in here

- `tests/`: the specs, one folder per group (`a-getting-in` to `i-exit`), plus
  `tests/mainnet` (funding and emptying the real-money wallets, not checks) and
  `tests/pair`.
- `src/`: page objects, fixtures (the shared wallets), helpers. The safety lock
  that stops real money going anywhere but the suite's own wallets is
  `src/utils/safety.ts`.
- `playwright.config.ts`: the projects (Chrome and Safari at phone size, per
  network).
- `scripts/run.mjs`: a full run. It plans where each flow runs (`plan.mjs`),
  runs the projects, then prints a grid of results (`report.mjs`).
- `scripts/only.mjs`: reruns the flows named (`npm run qa:only -- C40 F19`).
- `scripts/local.mjs` and `local-setup/`: the local-only flows (I26 to I34).
- `scripts/font-check.mjs` and `docs/font-reference.json`: the font check (no
  browser).
- `scripts/exit.mjs`: the regtest unilateral exit, which takes 2 to 4 days and
  is followed by a systemd timer on a laptop. Not for PRs.
- `scripts/demo-*.mjs`: visual demos, not tests.

## What the morning run does today

1. `GLOW_SPEED=full node scripts/run.mjs regtest`: headless, hosted regtest,
   Chrome and Safari. About 70 minutes, one worker per project; the money tests
   run one at a time because they share wallets.
2. `npm run local`: the local-only flows, on glow-web's own `local-regtest`
   stack (Docker, operators built from the SDK with Rust). It needs a glow-web
   checkout next to this folder (or `GLOW_LOCAL_DIR`) with the files in
   `local-setup/` copied in: `playwright.local.config.ts` and `e2e/manual/` at
   the root, `docker-compose.override.yml` into `local-regtest/` (it caps
   Docker's logs).
3. `node scripts/font-check.mjs check`: compares the fonts in glow-web main
   with the approved list. It reads GitHub with a token from
   `git credential fill`, which Actions does not have by default.

Not part of this hand-off: the AI steps that update the plan and read the
results, the report posted to Slack, the translation checks and the
phone checks.

## Setup

```
npm ci
npx playwright install --with-deps chromium webkit
cp .env.example .env      # then fill in, or set as GitHub secrets
npm run qa:regtest
```

Node 24 is used today.

Secrets (the team's own accounts; none are included):

- `FAUCET_URL`, `FAUCET_USERNAME`, `FAUCET_PASSWORD`: the Spark regtest
  faucet. Without them no test that spends can run.
- `BREEZ_API_KEY`: a Breez SDK key, for C38.
- Real money only, not needed on regtest: `GLOW_OWN_LN_ADDRESS`,
  `GLOW_OWN_BTC_BC1Q`, `GLOW_OWN_USD_ETHEREUM`, `GLOW_OWN_USD_SOLANA`.

Useful settings:

- `GLOW_URL`: the app under test. The default is glow-app.co. A PR's Vercel
  preview goes here. localhost is refused on purpose.
- `GLOW_FINDINGS_DIR`: where a passing test's finding screenshot goes
  (default `artifacts/findings`).

Files the suite creates and keeps between runs (none are included, all are in
`.gitignore`): `.qa-wallet.json` (the regtest wallets the money tests reuse,
made and funded from the faucet when missing), `.qa-mainnet.json` (the
real-money wallets), `.qa-lnbits.json`, `.qa-exit/`, `results/`, `artifacts/`.

## For the team to decide

1. Parallel PRs: the money tests share one pair of wallets per browser.
   Two runs at once on the same wallets will clash. Options are new wallets
   for every run, funded from the faucet, or one run at a time.
2. What runs on every PR: the whole regtest run takes about 70 minutes. It
   could be split, for example a short set on every PR and the rest nightly.
3. Which app to test: the PR's Vercel preview (`GLOW_URL`) tests the PR's own
   code. A protected preview needs a bypass for the browser.
4. Whether a failed run blocks the merge.
5. Safari: it runs headless on Linux, as today.
6. The local-only flows need Docker and a Rust build of the operators,
   several GB and a long first build. The 2-to-4-day exit is not for PRs.
7. The real-money tests: they stay in, tagged `@mainnet`, so they can be told
   apart. Whether and how they ever run outside this laptop is open.
8. Keeping in step: the tests are still added to and fixed outside GitHub.
   Agree where the main copy lives and how changes move between the two.

# Glow QA runbook

How to run, fund, operate and troubleshoot the suite. For what each test checks, see the [test catalog](test-plan.md). For past decisions and known gaps, see [decisions](decisions.md).

## Contents

- [Mainnet safety](#mainnet-safety)
- [Commands](#commands)
- [Tags](#tags)
- [Places: where a flow runs](#places-where-a-flow-runs)
- [Wallets](#wallets)
- [Funding](#funding)
- [The local setup](#the-local-setup)
- [The phone](#the-phone)
- [The font check](#the-font-check)
- [When a test fails](#when-a-test-fails)
- [Running in GitHub Actions](#running-in-github-actions)
- [Runs on the tester's machine (not in CI)](#runs-on-the-testers-machine-not-in-ci)
- [Group notes](#group-notes)

## Mainnet safety

Mainnet is real money; hosted regtest is fake money. GitHub Actions runs hosted regtest, and mainnet only on its own CI wallets (`run.yml`).

### Keeping the phrase out of what a run leaves

A mainnet run types its wallets' phrases into the browser, so anything that records the page could carry them:

- **Traces are off** in every mainnet project. They record typed text and DOM snapshots.
- **Screenshots are masked.** Playwright's own failure screenshot is off on mainnet. The suite takes failure and finding screenshots itself, covering the restore field and the numbered word grid (`maskedScreenshot` in `src/utils/redact.ts`).
- **Failure text is redacted** before it reaches the results.
- **A scan runs before anything is published.** `node scripts/phrase-scan.mjs .qa-mainnet.json <report dir>` fails when any file, zips included, holds 4 or more of a phrase's words in a row. It cannot read screenshots, which is why they are masked.

### Where real money may go

The safety lock (`src/utils/safety.ts`) refuses every other destination. Every mainnet run prints which destinations are switched on (`scripts/money-destinations.mjs`).

| Destination | Who may pay it | Limit | Needs |
|---|---|---|---|
| Wallets A and B, phone wallet A | Wallet A, then the pair | The run's budget | — |
| The tester's own Lightning and Bitcoin addresses (`.env`) | Wallet A | The run's budget | — |
| The suite's LNbits demo wallet | B27 only | 30 sats a run | — |
| Cash App's `$cashapp` | C76 only | 3 sats a payment | — |
| The tester's own Ethereum address | F30, F31 | $2 a send, fee under $3 | `GLOW_CROSS_CHAIN_OK=1` |
| The tester's own Ethereum address, Send All | F32 only | The whole of wallet A | `GLOW_CROSS_CHAIN_OK=1` and `GLOW_CROSS_CHAIN_SEND_ALL_OK=1` |

### Other limits

| Rule | Detail |
|---|---|
| Standard amounts | 5 sats over Lightning, 3 000 sats to a Bitcoin address, on mainnet and regtest alike. |
| Fast deposit delivery | Never paid on mainnet, except D20, up to 500 sats a deposit. |
| Network fee ceiling | Above 5 sats/vbyte the on-chain flows wait for the tester's yes (`GLOW_FEE_RATE_OK=<rate>`). |
| On-chain fee caps | A send at the day's fee plus a tenth, never above 2 500 sats; a claim at most 500 sats. |
| Stable balance conversions | Fee capped at $0.50 each (E3, E6). |
| Unilateral exit | Never tested on mainnet. |
| Money outside the tests | Funding and sweeps happen only when the tester asks. |

### Budget

- Only wallet A is funded, about 15 000 sats. B starts near empty and is paid during the run.
- A paid flow runs in both browsers on mainnet, so it costs twice what it says. An on-chain flow runs once.
- The budget counts only what is lost: fees, and what is paid outside A and B.
- A full run loses about 6 000–7 000 sats at low network fees, almost all of it the three on-chain sends.
- The plan prints the worst case it reserves. The report says what each run cost.
- `GLOW_BUDGET=3000 npm run qa` caps the loss at 3 000 sats. What does not fit runs on regtest.

On mainnet, the paying flows run twice: wallet A in Chrome pays wallet B in Safari, then A in Safari pays B in Chrome. Only A ever pays. Nothing is sent back at the end: the tester says where the sats go after a run.

## Commands

```
npm run qa                    the whole list, mainnet first, paying from what wallet A holds
GLOW_BUDGET=3000 npm run qa   the same, losing at most 3 000 sats on mainnet; what does not fit runs on regtest
npm run qa:regtest            hosted regtest only (the one GitHub Actions runs)
npm run qa:mainnet            mainnet only
npm run qa:chrome             regtest, Chrome only, without the pair tests
npm run qa:safari             regtest, Safari only, without the pair tests
npm run qa:pair               the regtest pair tests: A pays B, B pays A, then top up
npm run qa:dev                the developer-mode flows (DEV-), on their own
npm run qa:fast               headless, no pauses, for an unattended run
npm run qa:only -- C40 F19    rerun the flows named
npm run check:catalog         check the catalog against the tests (no browser)
npm run mainnet:fund -- 15000 shows wallet A's Lightning address; the tester sends to it from their phone
npm run mainnet:wallets       what the mainnet wallets hold
npm run mainnet:receive-usd -- USDT 5   F27: show wallet A's dollar deposit address and wait for the payment
npm run mainnet:sweep -- home after a run: A and B pay everything to the tester's Lightning address, B keeps about 100 sats
npm run mainnet:sweep -- keep after a run: B pays everything but about 100 sats to A, ready for the next run
npm run mainnet:sweep -- b 100 A pays B 100 sats, when B holds under 100 before a run
npm run where                 where each flow last ran
npm run report                the Playwright report (GLOW_PROJECT=safari-phone for one)
```

The `mainnet:` commands move real money. Never run them from GitHub Actions.

Every action pauses a second so a run can be watched. `GLOW_SLOWMO=2000` slows it further. `npm run qa:fast` (`GLOW_SPEED=full`) drops the pause and runs headless.

Payments open two windows side by side, captioned Sending and Receiving. A payment is one test with four named steps. A send that leaves one wallet and never arrives in the other has failed, and two separate tests could not say so.

### Settings

- `GLOW_URL`: the app under test. The default is glow-app.co. A PR's Vercel preview goes here. localhost is refused on purpose.
- `GLOW_FINDINGS_DIR`: where a passing test's finding screenshot goes (default `artifacts/findings`).
- `GLOW_ONCHAIN_SPEED`: the delivery speed for on-chain sends and the refund. The default is the slowest, cheapest one.

## Tags

Every test carries a tag in its title that says where it may run:

- No tag: either network. The command decides, not the test.
- `@mainnet`: real money only. A regtest run never picks it.
- `@regtest`: fake money only. A mainnet run never picks it.

Other tags:

- `@pair`: uses the funded wallets A and B.
- `@chain`: the on-chain run, group D, last in a run.
- `@dev`: developer mode, `npm run qa:dev`.
- `@exit`: the unilateral exit.
- `@wontfix-N`: an accepted problem, see [decisions](decisions.md#wont-fix).

## Places: where a flow runs

Before a run, `scripts/plan.mjs` gives every flow one place and prints the plan. Flows that cannot run this time are listed as skipped, with the reason.

| Place | Used for |
|---|---|
| Mainnet | Every flow that can run there. Flows that pay run only when the run has a budget. |
| Hosted regtest | Everything else with fake money, and the paying flows when a run has no mainnet budget. It has Lightspark's real operators, so it is preferred even when slower. |
| Local setup | Only what neither can reach (I26–I34). Blocking a service in the browser counts as reachable on hosted regtest (for example I35). |
| Manual | What no run can do (F27, a real MoonPay purchase). |

`results/where-it-ran.md` keeps where each flow last ran: one row per flow, one column per place. Each cell holds the last result and its date, "not run yet", or "can't run there".

### Developer-mode flows

Flows with a `DEV-` prefix run only with `npm run qa:dev`. Those that move no money run on mainnet first (DEV-H27 to DEV-H33, DEV-H35 to DEV-H38, DEV-H51). DEV-C80 runs on mainnet first, like any paying flow. The passkey ones (DEV-A30 to DEV-A40) and DEV-H34, which changes the wallet's Lightning address, stay on regtest.

## Wallets

### Wallets that stay open

Only group A creates, restores or logs out of wallets. The other groups just need a wallet on screen. Each worker keeps three open and lends them out, already on the home screen. Between tests a borrowed wallet only returns to its home screen; it is never logged out.

| A test asks for | It gets |
|---|---|
| `glow` | A blank page of its own; the test opens the site itself. Group A only, plus group D's regtest halves, which each need a faucet deposit in a clean wallet |
| `emptyWallet` | A shared wallet that never holds money |
| `fundedWallet` | The funded wallet in this test's browser |
| `fundedPeer` | The other funded wallet, open in the other browser |

**The funded pair is two wallets: A always lives in Chrome, B always in Safari.** Every test that uses them is tagged `@pair` and runs twice, one test at a time. In `pair-chrome` A pays B; in `pair-safari` B pays A. Both browsers send and receive, and the money ends where it started. Amounts are small, mostly 1 000 sats.

The two are never evened out by paying each other. A wallet under 5 000 sats gets 100 000 sats from the faucet instead, at three points:

- before a test is handed it;
- after D19, which sends everything from A to B and back, leaving B empty;
- once at the end of a run (`pair-top-up`).

The faucet caps one deposit at 50 000 sats, so a top-up arrives as two.

After each test the shared wallet returns to the home screen. Anything still open is closed. If the screen is still not clear, the page reloads, which keeps the wallet. A failed test throws its shared wallet away, with a screenshot, a trace and Glow's own logs attached.

What a test changes is put back when it hands the wallet on. The currencies, the claim fee limit, developer mode and an exit's saved plan are read when the wallet is lent and written back when it returns. On mainnet that also keeps A and B at a claim limit of zero. Every test that changes the currencies (B21, B29, B30, C94, C96, G6, G7, G16, H2, H3, H10, H43, H45, H46) also ends by choosing dollars alone again in Settings. Tests that walk the dollar receive flow reload the page first, because Glow keeps that flow's step in memory on purpose. `src/fixtures/shared-wallets.ts` has the details.

### One wallet, four projects

The funded regtest wallet is stored per network, not per project. Every project restores the same phrase and spends the same balance. So a balance read at the start of a test can be stale by the time the app renders. Tests that compare a figure on screen against an earlier balance either read it again and take the higher, or drop the upper bound.

### Wallet files

None are in the repo; all are in `.gitignore`.

| File | Holds |
|---|---|
| `.qa-wallet.json` | The regtest wallets: pair A and B, and `exit:regtest`. Made and funded from the faucet when missing. |
| `.qa-mainnet.json` | The real-money wallets, including `mainnet:phone-a`. |
| `.qa-lnbits.json` | The two LNbits demo wallets used by B24–B27. |
| `.qa-exit/` | The exit wallet's browser storage and its log. Lose it and the exit cannot finish. |
| `results/`, `artifacts/` | Run results, reports, screenshots. |

## Funding

Regtest is a real chain with real operators, so balances and history survive. The pair's phrases are kept in `.qa-wallet.json` and reused until deliberately replaced. The faucet is only asked when the pair has been spent down. 50 000 sats requested lands as 49 901 in about 70 seconds (the difference is a claim fee), so no test asserts an exact funded amount.

On mainnet the tester funds wallet A by hand, about 15 000 sats (`npm run mainnet:fund`), and phone wallet A the same way.

## The local setup

Glow's own test network, on Docker: three operators, a Bitcoin node and a chain indexer. A test can cut the operators or the indexer off, hold a transaction out of blocks, mine on demand and have the operators' watchtower act. Hosted regtest allows none of that.

- **Same code as glow-app.co.** `npm run local` first moves the local copy of glow-web to the latest merged main. It reinstalls packages when they changed, and restarts the setup when the operators' SDK changed.
- **Chrome at phone size only**, one test at a time: the tests share one chain.
- **When it runs:** in GitHub Actions every weekday, beside the mainnet run (`local-recovery.yml`), in its Slack report. By hand: Actions > Local recovery tests, or `npm run local` on your machine, which writes the Local column of `results/where-it-ran.md`.
- **Secret:** `ITEST_REGISTRY_TOKEN`, a classic GitHub token with only `read:packages`, from an account that can see breez's private `spark-operator` image. When the job stops at "Pull the operators' image", the token has expired: make a new one and run `gh secret set ITEST_REGISTRY_TOKEN -R breez/glow-qa`.
- **Keep the image private:** this repo is public, so the job must never cache or upload the image, print the operators' log (`cluster.log`), or start from a pull request.
- **Off after every run**, even a failed or stopped one: its logs once filled 88 GB in four days. `-- --keep` leaves it up to look into a failure; `npm run local:off` switches it off. Each service keeps at most 100 MB of logs, and the explorer's mining indexing is off.
- **The tests:** glow-web's own Recover Funds tests ([e2e/README.md](https://github.com/breez/glow-web/blob/main/e2e/README.md)) and ours (`local-setup/e2e/manual/`), which follow the cases of glow-web's [Recover Funds testing guide](https://github.com/breez/glow-web/blob/main/docs/recoverable-funds-testing.md). `scripts/local.mjs` maps them to I26–I34.
- **Setup:** glow-web's [local regtest guide](https://github.com/breez/glow-web/blob/main/local-regtest/README.md) covers the stack itself: starting it, funding a wallet, its commands, and what to do when something looks wrong. On top of that, this suite needs a glow-web checkout next to this folder (or `GLOW_LOCAL_DIR`) with the files in `local-setup/` copied in: `playwright.local.config.ts` and `e2e/manual/` at the root, `docker-compose.override.yml` into `local-regtest/`. It needs Docker and a Rust build of the operators: several GB and a long first build.

## The phone

The Glow Android app from Google Play, on the tester's Redmi A5 (Android 15), driven over a USB cable: taps, typing, the screen's text and screenshots. The phone's automation is not in this repo. What the app is checked on every morning, on an emulator in GitHub Actions (`.github/workflows/android.yml`, code in `android/`), is the [Android plan](android-plan.md): it posts its own message in Slack and puts its report in the reports repo beside the web runs'. It can be started by hand from Actions → Android app, with or without the Slack message. This section is the tester's own runs on the phone, from the full phone list kept on the tester's machine.

- **The build first.** Every phone run reads the app's build number and finds the build it belongs to: the team's test build when there is one, otherwise the latest release. Results are for that build, not for glow-app.co. What the build doesn't carry yet is left out, and the report says which.
- **One app, two networks.** Regtest is developer mode → Network → Regtest. The app forgets it on close or logout, so a test that does either switches back first. The run ends on mainnet with developer mode off. The app has the hosted servers built in, so the local setup is out of reach.
- **Own steps.** No build lets the laptop look inside the app. Nothing that plays a service or blocks one in the browser runs on the phone.
- **Wallets.** Phone wallet A (`mainnet:phone-a` in `.qa-mainnet.json`; the same 12 words open it on regtest) plays wallet A. The laptop's wallet B is the other side. Every pair flow runs both ways. In group D, B sends and the phone holds, approves, rejects and refunds. On mainnet, phone wallet A is also the empty wallet while it holds nothing, so flows that need it empty run first. A flow that logs out or makes a wallet restores phone wallet A afterwards. On regtest, the laptop drives wallet B through the Breez SDK and tops phone wallet A up.
- **Substitutes.** Offline is airplane mode. A refresh is closing and reopening the app; leaving is switching apps. Where the laptop pastes, the phone types. A copy is checked by pasting into Glow's Send field.
- **With the tester at the phone.** Fingerprint, passkey and camera tests run as one batch while the tester watches and touches the sensor. Passkeys are real Google ones, named "Glow · <date and time>". Existing Glow passkeys are noted before the batch; only the new ones are deleted after. No other passkey is touched; if one is unclear, the run stops and asks.
- **The unilateral exit** runs on the phone's regtest only on the tester's yes. It holds phone wallet A for days. The laptop's exit timer opens the app, so the phone stays on the cable.
- **Never kept:** the screenshot of the 12 words (A49) is checked and deleted at once, even when the check fails.
- **Results** go into the phone's own columns in `results/where-it-ran.md`.

## The font check

Every weekday, `scripts/font-check.mjs check` compares the fonts in Glow's latest code with an approved list. It reads code, not screens, so it covers every screen and costs no AI tokens. The phone app is built from the same code, so it is covered too.

The list holds the font files Glow loads, its three fonts, and every place in the code that styles text, with font, weight and size:

- Plus Jakarta Sans: Latin letters.
- Manrope: Cyrillic and Greek.
- JetBrains Mono: amounts, addresses and invoices.

It reports, naming the place and the change:

- A font file, font or place that changed. Example: "Amounts in the payments list: JetBrains Mono became Plus Jakarta Sans".
- A new place that breaks the rule for its kind. Example: "A new button in Send uses JetBrains Mono; buttons use Plus Jakarta Sans".
- A style never seen before, once, for the tester to approve or flag.

It runs in the daily regtest run (`qa.yml`). Changes go into that run's Slack post and full report, each new one in full and the earlier ones in a line. Neither a change nor a check that could not run stops the tests or the report.

- **A change the team meant:** tap *Approve the fonts* in the Slack post, then **Run workflow** (`approve-fonts.yml`). It approves every change that the last report listed, and nothing newer. While a daily run is under way it waits for it to end.
- **A change nobody meant:** report it. It leaves the list once Glow is fixed. Approve the others after that.
- **A font file that does not load** can't be approved.

The approved list is `fonts/approved.json` in the private glow-qa-reports repo, with what waits for approval in `fonts/waiting.json` beside it. The first run on GitHub starts from `docs/font-reference.json`; nothing reads that file after that. A run with no changes updates the list by itself: new places that passed their kind's rule join it.

## When a test fails

A failed test keeps a screenshot, a replayable trace and Glow's own logs. A passing test keeps nothing. The next run deletes them.

- **Glow's logs** are the file a user sends from Settings > Download Logs, one per wallet the test used. When Glow can't open Settings, the test has none, and its result does not change.
- A log with 12 or more recovery-phrase words in a row, or one that can't be read, is never sent anywhere.
- **Findings:** a passing test that notes a finding (`noteFinding`, `src/utils/findings.ts`) saves a screenshot, and the report lists it.

### Before trusting a failure, read the app's source

Of roughly thirty failure clusters investigated, all but one were the suite being wrong about Glow. Causes were stale locators, invented test ids, flows that skipped a step, and tests relying on another test's leftovers. `breez/glow-web` is public; checking takes minutes.

Read the source that is deployed, not a local checkout. Production tracks `origin/main` closely. Fetch and read `origin/main`, or read the deployed bundle, or a test gets "fixed" against code nobody runs.

### Filing a bug

Classify the failure: a real Glow bug, or a test needing an update because the app changed. Draft real bugs as a GitHub issue, and file only after approval:

- Seen on the web, or on both web and phone: `breez/glow-web`.
- Seen on the phone only (check the web first): `breez/glow-app`.

## Running in GitHub Actions

| Workflow | Trigger | What it does |
|---|---|---|
| `check.yml` | Every pull request, and every push to `main` | Type check, `playwright test --list`, and the catalog check. No browser, no wallet. |
| `qa.yml` | Weekdays at 05:00 UTC (08:00 GMT+3), and by hand (optional `url` input) | `npm run qa:regtest`, headless, Chrome and Safari, against `GLOW_URL` (default glow-app.co). About an hour; up to 3 hours when the on-chain run waits on blocks. |

- **One run at a time** (`concurrency: qa-regtest`): the pair flows share wallets A and B.
- **Fresh wallets every run:** a runner has no `.qa-wallet.json`, so the suite makes and funds a new pair from the faucet.
- **Secrets:** `FAUCET_URL`, `FAUCET_USERNAME`, `FAUCET_PASSWORD` (the Spark regtest faucet; without them no spending test runs) and `BREEZ_API_KEY` (for C38). The mainnet-only settings (`GLOW_OWN_LN_ADDRESS`, `GLOW_OWN_BTC_BC1Q`, `GLOW_OWN_USD_ETHEREUM`, `GLOW_OWN_USD_SOLANA`) are not needed here: only `run.yml`'s mainnet jobs get them, from the `mainnet` environment (below).
- **Results:** each run builds a report (`scripts/run-report.mjs`) and pushes it to the private [breez/glow-qa-reports](https://github.com/breez/glow-qa-reports) repo. It leads with the problems in Glow, each laid out like a bug report: its severity, a short paragraph on what went wrong, what should happen and why it matters to a user, steps to reproduce, expected, actual, environment and the next step, then what was fixed since the last run and what needs nothing from the Glow team (test mistakes, services down, retries). Every check, with its ID, network and browser, sits folded at the bottom. Playwright's interactive report sits beside it in `html/`, without traces because they record the tests' own requests, faucet login included; open it with `npx playwright show-report`. `open-problems.json` in that repo carries the open problems from run to run, so each one says whether it is new. Slack gets the hook: the verdict, new problems with their paragraph, those still open in a line, what was fixed, and the link. The public run page shows the verdict and counts only. Pushing needs the `QA_REPORTS_DEPLOY_KEY` secret (a write deploy key on the reports repo); without it the run still shows its summary.
- **The AI steps** follow the tester's playbook (`playbook/`), with `playbook/ci.md` saying what differs on GitHub. At 03:00 UTC on weekdays the Daily test plan update workflow brings the tests in line with what merged on glow-web and in Glow's SDK build (state in `.qa-plan-update.json`). After a run with failures, Claude reads each one: a test that was wrong is fixed and rerun, a Glow bug goes into the Slack post. Every plan update builds on one branch, `plan/update`, so there is at most one plan update PR, holding every test change not merged yet. It merges once Suite checks pass, before the morning's runs. A run that changes no test saves its state on the branch and opens no PR. Each decision gets its own PR titled `plan: …`: merging it is a yes, closing it a no. Open questions with no test change stay in the state and the Slack post. For the checks to start by themselves it needs the `PLAN_DEPLOY_KEY` secret (a write deploy key on this repo); without it, someone presses "Approve workflows to run" on the PR and merges it. The failure reading opens a PR with its fixes. Both refuse changes to the safety lock, the amounts, the runner scripts, the configuration and the workflows. They need the `CLAUDE_CODE_OAUTH_TOKEN` secret, and are skipped without it.
- **Slack:** each run posts the short version of its report to Slack. It needs the `SLACK_BOT_TOKEN` secret (a bot with `chat:write`, invited to the channel) and the `SLACK_CHANNEL` variable (the channel ID). Without the token and the variable the step is skipped. A trace over 95 MB stays out of the report, because GitHub turns away any file over 100 MB; the report lists what filled it instead.
- **A red run** means at least one test failed, not that the setup broke. Read the failures before treating it as an outage.

### Any SDK and Glow version: `run.yml`

`run.yml` builds Glow from glow-web with the Breez SDK under test, serves it in place of glow-app.co (`GLOW_BUILD_DIR`), and runs the suite in parallel jobs. Results are counts and failing titles in the job summary, and one Slack message for the whole run in the same channels as the daily run; no screenshots or traces. A run succeeds when it ran and its report reached Slack, whatever the tests found; the same goes for the daily run.

| How it starts | Network | SDK |
|---|---|---|
| spark-sdk pull request that touches the SDK, or a push to its `main` (spark-sdk's `glow-qa.yml`) | regtest | that commit |
| A comment on a spark-sdk pull request by an organization member, in plain words: `@glow-qa run mainnet tests for this feature but refuse and stop if fees exceed 5000 sats` (`glow-qa-mention.yml`). The network and a fee cap are read as written; Claude picks the flows that fit from this catalog and the pull request's changes, and a comment says what was picked before anything runs | regtest unless it says mainnet | the pull request's |
| Actions > QA run on any SDK version > Run workflow, here | as chosen | `sdk_ref`, `main` by default; empty means what glow-web pins |
| Every weekday at 05:30 UTC (08:30 GMT+3) | mainnet, only what regtest can't test (the daily regtest QA run covers the rest), about 50 flows and some 250 sats | the version glow-web `main` pins |
| `repository_dispatch` of type `glow-qa-run` (for a Slack bot) | `client_payload.network` | `client_payload.sdk_ref` |

- **Regtest** runs in 8 jobs: the flows without money in 2 shards per browser, the pair flows in 4, each shard on a fresh pair from the faucet, started 20 seconds apart. Not on-chain, not the exit: those stay in `qa.yml`.
- **Mainnet** runs only here, in 2 jobs, Chrome on CI wallet set 1 and Safari on set 2, never a tester's wallets. The phrases are the `GLOW_QA_MAINNET_1` and `GLOW_QA_MAINNET_2` secrets of the `mainnet` environment (limit it to `main`). Make a set with `npm run ci:wallets -- 1`: it makes the wallets in Glow, names their Lightning addresses `glowqa-a1`, `glowqa-b1` and `glowqa-empty1` on breez.cash, and prints what to fund and how to store it. Fund A with about 10 000 sats: the dollar quotes F20 and F21 need $3.50 there and skip below it, and 10 000 lasts several runs. Fund B with about 100 sats: E4 has B pay A 5 sats early in the run, before B has been paid anything. The budget per run is the `budget` input (a comment's fee cap), else the `GLOW_QA_MAINNET_BUDGET` variable, else 2 000 sats. A flow that could take the fees past it is left out before anything is paid; the on-chain run stays off. Mainnet runs only on breez/spark-sdk and breez/glow-web code from `main`, a tag or the head of one of their own branches, never a fork's pull request, because that Glow holds the CI wallets' phrases. The IDs a run asks for (a comment's pick) limit mainnet as they limit regtest, with E3–E6 kept together. A newer run never cancels a mainnet run. Only one job at a time uses a wallet set, whatever the SDK version: the others wait in line, in order, and a run that has to wait says so on Slack with a link to the run it waits for.
- **The team's own addresses:** B22, C18, C47, F20, F21, F26 and F28 need an address outside the set under test. The `mainnet` environment holds them as the secrets `GLOW_OWN_LN_ADDRESS`, `GLOW_OWN_BTC_BC1Q` and `GLOW_OWN_USD_ETHEREUM`, never a tester's own. All three belong to wallet A of set 3 (`npm run ci:wallets -- 3`), which no job runs on and nobody needs to fund: its Lightning address `glowqaown@breez.cash`, and the first Bitcoin (`m/84'/0'/0'/0/0`) and Ethereum (`m/44'/60'/0'/0/0`) addresses of its phrase. C47 pays the Lightning address 5 sats a job; the other two are only typed. Its name has no hyphen because Glow's name field drops them, and B22 would then type, and take, another name. It was renamed after `ci:wallets` made it, so do not run that again for set 3: it would name it `glowqa-a3`. The phrase is in the team's password manager, not in GitHub.
- **Keeping the CI wallets funded:** each mainnet run ends its Slack report with the CI wallets that need something, and leaves out the rest. For a wallet under its mark (A under 8 000 sats, B under 50) it says how much to send to which address to bring it back to 10 000 or 100. `ci-balances.yml` (Actions > CI wallet balances) posts the same for both sets on the 1st of each month, as the reminder, and whenever it is started by hand or by a Slack bot (`repository_dispatch` of type `glow-qa-wallets`). When no wallet needs anything it posts nothing, and every balance is in the run's log. It waits for a mainnet run on the same wallets to end. It reads only and pays nothing; whoever holds the team's funds sends what it says. It also flags a wallet still holding dollars, which needs converting back by hand, and an empty wallet that is not empty.
- **Both networks** follow the third cycle (below): regtest runs everything, mainnet only what regtest can't test, about 50 flows. A comment that asks for both runs regtest in spark-sdk and asks this repo for that mainnet part (`regtest_covered`). Mainnet alone runs every flow that can run there.
- **Secrets in spark-sdk:** `FAUCET_USERNAME`, `FAUCET_PASSWORD` and `BREEZ_API_KEY` (all there already). A comment asking for mainnet also needs `GLOW_QA_DISPATCH_TOKEN`, a fine-grained token that may start workflows in this repo.
- **A tester's own runs** are unchanged: `npm run qa:*` and the `mainnet:` commands work as before, on `.qa-mainnet.json`.

Local setup for a regtest run:

```
npm ci
npx playwright install --with-deps chromium webkit
cp .env.example .env      # then fill in
npm run qa:regtest
```

Node 24 is used.

## The third cycle: regtest first, then what only mainnet can test

`npm run qa:third` is one run in two parts: every flow that can run on regtest runs there, on-chain included, then on mainnet only the flows regtest can't do. Regtest has no USD token, no dollar routes, no Cash App, no MoonPay and no Lightning addresses on breez.cash, so without the mainnet part those features go untested. `run.yml` uses the same rule when a run covers both networks (`GLOW_THIRD=1`).

- **On mainnet:** the flows tagged `@mainnet`, except the on-chain D3–D6 and the dollar sends F30–F32, plus H45's riyal half (regtest's currency list has no riyal). That is Stable Balance (E1, E3–E6, E8–E11), receiving dollars (F7–F14), dollar quotes that send nothing (F3, F20, F21, F26, F28), Lightning addresses (B18, B19, B22, B23, B31, C47), contacts (C64–C67), Cash App (C73–C77, H22, H23), MoonPay up to its page (H14–H16, H24–H26), and B27, C11, C18, C71, H45.
- **Money:** A needs about 8 000 sats ($3.50) for F20 and F21, 5 000 for the rest; B about 100. A run sets aside at most about 1 750 sats and spends about 250.
- **Cash App outside the US:** Cash App refuses some countries. `GLOW_CASHAPP_SSH_HOST` (see `.env.example`) sends the Cash App flows, and nothing else, through an SSH tunnel to a server where it works. GitHub's runners don't need it.
- **Still in the full mainnet run** (`npm run qa:mainnet`): D3–D6 and F30–F32.

## Runs on the tester's machine (not in CI)

These parts still run from the tester's own machine:

- **Mainnet runs on the tester's wallets**, and all `mainnet:` commands. (CI has its own wallets: see `run.yml` above.)
- **The phone**, over USB.
- **The regtest unilateral exit** (I19–I21, I24) by hand, followed by a systemd timer. GitHub runs it every weekend: see [the weekend exit on GitHub](#the-weekend-exit-on-github).
- **The morning report**: findings, screenshots and Glow's logs posted to the team's Slack canvas. Each log file is named by finding, browser, side (sender or receiver) and day, for example "Glow logs - <finding> - Chrome - sender - 1 Dec.zip". At most 2 logs per finding; an open finding keeps its first ones. The Slack tablet app can't show these files.
- **Finding screenshots** go to the QA Testing `Files/` folder.
- **Filing issues:** that machine has no GitHub token, so issues are drafted and filed by hand.

## Group notes

Operational details for individual flows that the sections above don't cover.

### Group B

- **Which wallet (B1–B29):** most tests only ask for an invoice or an address, so they borrow the shared empty wallet. The paid ones (B9, B10, B19, B27) borrow the funded pair, so the money stays in the pair.
- **LNbits (B24–B28):** the suite keeps two wallets on demo.lnbits.com in `.qa-lnbits.json`: an empty one, which always refuses to pay, and a funded one. For B27, wallet A tops the funded one up and the test withdraws from it. LNbits holds back 20 sats on every payout plus a 5% fee, so about 20 sats stay there and are lost when the demo is wiped each month. If a withdrawal doesn't arrive, B27's failure says whether LNbits paid it. If the server is down, these tests skip and the report says so.
- **Developer probes (no ID, group A):** two probes make a new wallet each. One checks what the operator says about fronting a deposit. The other hands over a wallet with a deposit in the mempool, to be claimed by hand. Both run on regtest only, on faucet coins.

### Group C

- **C18:** the tester's own bc1q address comes from `GLOW_OWN_BTC_BC1Q`.
- **C38, C79:** need `BREEZ_API_KEY`, because the paid wallet makes the invoice through the Breez SDK.
- **C47:** pays the tester's own Lightning address (`GLOW_OWN_LN_ADDRESS`, a Spark wallet).
- **C73–C77:** run on the stored empty wallet, except C76, which pays from wallet A.

### Groups D and E

- **The on-chain run on mainnet (D1–D20):** A sends B 3 000 and 3 001 sats. B holds both at a claim limit of zero, approves the first (D10) and rejects the second (D12). After the refusals of D14–D17, B refunds it to A (D18). D6 reads both delivery prices and taps neither. D19 sends everything from B back to A, and D20 sees it credited at Glow's default limit.
- **On regtest (D1–D20):** the same run, in the same order, on the regtest pair and faucet coins.
- **E3–E6:** run in that order on wallet A. E3 carries the cost of both conversions, so the plan never funds the first without the second.
- **E1–E6 on mainnet:** run first in each paying project, while wallet A is idle. Straight after a burst of payments, a conversion can stall.
- **E9:** runs later, once B has received a few sats. B starts each run near empty, because D19 moved its money back to A in the run before.

### Group F

- **F27:** `npm run mainnet:receive-usd -- <USDT|USDC> <dollars>` shows wallet A's deposit address, prints it whole, waits for the money and prints how the payment reads.
- **Fragile locators (F8–F13):** the coin rows are `<div onClick>` with no test id or button role, and the network rows are buttons with no test id. Tests find them by visible text, so a wording change breaks them.

### Groups G, H and I

- **Wallet A on mainnet (G1, G6, G7, G15–G18):** these read wallet A's history and spend nothing.
- **H26:** switches the shared empty wallet to USD with nothing to convert, and back.

#### The exit wallet

An exit takes the whole balance and holds the wallet for days, so it can be neither A nor B. It has a regtest wallet of its own, kept from run to run and used for nothing else (`exit:regtest` in `.qa-wallet.json`). It is refilled from the faucet when it holds under 20 000 sats. Its exit pays its own Bitcoin address, so the money comes back to it.

Glow keeps a running exit in the browser, not in the wallet. That browser's storage is therefore kept as well, in `.qa-exit/`: lose it and the exit cannot finish.

While an exit is still running, the next run's regtest exit flows skip, saying so. An exit that was never started (the tester said no) is cancelled by the next run. The fee it was paid stays at its address and counts toward the next exit.

The deployed build points Glow's regtest chain lookups at the user's own machine, which its own security rules then refuse. So on glow-app.co a regtest exit cannot read a fee rate. The exit wallet alone is opened with those rules relaxed and the lookups sent to Spark's public regtest explorer, the one the Breez SDK uses (`src/utils/regtestChain.ts`). Every other test keeps the rules as they are; H21 checks that nothing breaks them.

The SDK follows a running exit by asking the explorer whether each output on the exit's path is spent, and by what. Spark's regtest explorer has no such lookup (mainnet's have it). Without help, a regtest exit never sees its first step confirm and stops there. For the exit wallet, that one lookup is answered from lookups the explorer does have, in the same file. The explorer turns callers away when it is busy, so it is asked again, never read as "not spent": a wrong answer there makes Glow rebuild the exit on a fee coin already spent, and it stalls.

#### Following the exit

After the tester's yes, `npm run exit:start` starts the exit (I19–I21). Each step waits a timelock of 900 to 2 000 blocks. Spark's regtest mines one about every 31 seconds, and nobody but Lightspark can change that. Glow sends each step only while the wallet is open. So a systemd timer on this laptop (`scripts/exit.mjs`; it survives a restart) looks every ten minutes and does nothing until the next step is due. Then it opens the wallet, which moves the exit on, and checks the progress screen against the chain:

- processed transactions match what the chain has confirmed, and never go down (the total can change: when the operators send a step first, Glow builds the exit again, and the log says so);
- days left match the blocks still to wait (Glow counts days at mainnet's ten minutes a block);
- the status matches what is happening ("Waiting for timelock", "Waiting for confirmations", "Sending …");
- the amount on its way stays the same;
- the exit's row in the list agrees with the progress screen.

Each visit writes one line to `.qa-exit/log.txt`. The tester gets a desktop notice twice at most:

- when the exit has finished and its money is back (I24 passed);
- when something is wrong: a mismatch, a step due but not moving in two visits, the exit paused and not recovering, or the wallet not opening.

A problem saves a screenshot in `.qa-exit/`, and the timer keeps going. When the exit finishes, the timer takes itself off.

```
npm run exit:start    after the tester's yes: Exit Spark, then the timer
npm run exit:status   the log, and when the next visit is
npm run exit:wait     until the exit lands or needs a look
npm run exit:check    one visit now
npm run exit:resume   the timer back on, should it ever be off
npm run exit:stop     the timer off
```

The DATA drive has to be open for a visit to run. Until it is, the timer waits.

#### The weekend exit on GitHub

`weekend-exit.yml` runs the same exit every weekend with no laptop. A GitHub job lives 6 hours at most and the exit takes about 33 to 35, so it looks in every three hours from Friday 10:17 to Monday 04:17 UTC. The first look starts the exit (I18 to I21). Each later one opens the wallet if a step is due, stays while steps follow each other closely, and otherwise ends in seconds.

- **The wallet:** a new one each weekend, funded from the faucet and used by nothing else. An exit that stalls is left behind with its wallet, so the next weekend starts clean and no daily run notices.
- **Where it waits:** its phrase, its browser storage, the log and any problem screenshot are the `weekend-exit` branch of the private glow-qa-reports repo, one commit replaced at each save. Never this repo, its artifacts or its caches, which anyone can read. It uses the `QA_REPORTS_DEPLOY_KEY` and `FAUCET_*` secrets, nothing new.
- **If the start fails**, the next look tries again, three times at most and until Saturday noon UTC. A look that GitHub skips or that fails only makes the exit later.
- **The result** is a line in Monday's Daily regtest QA report, on Slack too: when it landed, or that it did not and what the last look saw. If reading it fails, the report goes out without the line.
- **To look now:** Actions > Weekend exit on regtest > Run workflow. The last lines of the log are on each run's page.

#### The throwaway wallet

Rebuild at a higher fee (I22, I23) needs an exit already started, and a started exit cannot be cancelled. So each run, without asking, makes a regtest wallet for it, funds it from the faucet, starts its exit at Slow, rebuilds it, and never opens it again. Its phrase is not kept. On the phone, phone wallet A is restored afterwards.

I36 and I37 do the same with a passkey wallet, and I38 with another one, made with Chrome's simulated passkey. Glow keeps no copy of a web passkey wallet's phrase, so its exit rebuilds only on a tap.

Regtest fees never move from 1 sat/vB, the rate the exit starts at. A rebuild has to pay more than the transactions it replaces, so Glow offers rates above the exit's own whatever the network says (I22).

#### What hosted regtest can't reach

- **Recover Funds (I26 to I34)** runs on the local setup. Funds outside the balance appear only once the operators' watchtower moves a leaf on-chain, which only our own operators can be made to do.
- **The exit fee seen before it confirms (I33)** is checked on the local setup too, because hosted regtest's faucet confirms in seconds.
- **Restoring the exit data with the operators unreachable (I35)** needs no local setup: on hosted regtest the browser refuses the operators.
- **An exit over a step Glow could not check (I36 to I38)** needs no local setup either: the browser refuses the chain's spend lookups from the exit's start until Glow asks for the update.
- **The "Your exit needs an update" card** can't be forced even locally; see [decisions](decisions.md#not-tested-and-why).

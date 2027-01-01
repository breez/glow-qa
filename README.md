# Glow QA suite

Automated regression tests for Glow: the web wallet at glow-app.co and the Glow Android app. Each test is something a user does and a result they would notice.

## At a glance

329 flows in nine groups, and the Android app's own track of 42. Each flow has a stable ID that starts with its group's letter, for example C40.

| Group | Covers | Flows |
|---|---|---|
| A | Getting in and staying signed in | 41 |
| B | Receiving bitcoin | 30 |
| C | Sending bitcoin | 90 |
| D | On-chain deposits and refunds | 21 |
| E | Stable balance | 11 |
| F | Cross-chain USDC/USDT | 32 |
| G | Balance and payment history | 17 |
| H | Settings, buying bitcoin, error messages | 49 |
| I | Unilateral exit | 38 |

**Platforms**

- **Web:** glow-app.co in Chrome and Safari, at phone size (375×812) and set to English. Some flows run in Chrome only, for example passkeys and the on-chain run; the catalog says which. Desktop sizes are not tested.
- **Android:** the Glow app's own track: what the app does differently from the web, a few payments and a tour of its screens, on an Android emulator in GitHub Actions every weekday. See the [Android plan](docs/android-plan.md).

## Where tests run

| Place | Money | Runs |
|---|---|---|
| Hosted regtest | Fake | In GitHub Actions every weekday, and on the tester's machine |
| Mainnet | Real | Only on the tester's machine, within a budget |
| Local setup (Docker) | Fake | In GitHub Actions every weekday, for I26–I34; also on the tester's machine |
| Android emulator | Fake | In GitHub Actions every weekday: the [Android plan](docs/android-plan.md) |
| Manual | Real | By hand: F27 (being paid dollars from another chain) and a real MoonPay purchase |

Before each run, the planner gives every flow one place and prints the plan. A flow that cannot run is listed as skipped, with the reason. Mainnet comes first wherever a flow can safely run there. Otherwise hosted regtest runs it.

**What is automated:** every flow except F27 and the purchase. Real cross-chain sends (F30–F32) are automated but run only on the tester's explicit yes for that run.

## What runs in GitHub

| Workflow | When | What |
|---|---|---|
| `check.yml` | Every pull request and push to `main` | Types, test list and the catalog check. No browser, no money. |
| `qa.yml` | Weekdays 05:00 UTC (08:00 GMT+3), or by hand | The full hosted regtest run, Chrome and Safari, about an hour. |
| `run.yml` | Each spark-sdk pull request and push to `main`, an `@glow-qa run` comment on one, by hand, and on mainnet every weekday at 05:30 UTC | Glow built with the SDK under test, run in parallel jobs. Regtest by default; mainnet only when asked, on the CI wallets. |
| `local-recovery.yml` | Beside `run.yml`'s weekday mainnet run, or by hand | I26–I34 on Glow's own test network, in the same Slack report. Fake money. |
| `ci-balances.yml` | The 1st of each month, by hand, or a Slack bot | The CI wallets that need funding or a fix, posted to Slack, and nothing when none does. Reads only. |

GitHub Actions touches real money only through `run.yml`'s mainnet jobs, on the CI wallets, within a small budget per run. Never a tester's wallets. Secrets, settings and the rest are in the [runbook](docs/runbook.md#running-in-github-actions).

## Run it

```
npm ci
npx playwright install --with-deps chromium webkit
cp .env.example .env      # then fill in the faucet and Breez API key
npm run qa:regtest
```

Other commands, including mainnet runs, are in the [runbook](docs/runbook.md#commands).

## Read the results

- A passing test keeps nothing. A failing test keeps a screenshot, a trace and Glow's own logs.
- **CI runs:** the full report, with screenshots and the network each case ran on, is in [breez/glow-qa-reports](https://github.com/breez/glow-qa-reports) (Breez members). The run page on GitHub shows counts and failing IDs.
- Locally, `npm run report` opens the Playwright report. `npm run where` shows where each flow last ran.
- **Before reporting a bug, read Glow's source.** Most past failures were the suite being wrong, not Glow. See [when a test fails](docs/runbook.md#when-a-test-fails).

## Documents

| Document | Read it to |
|---|---|
| [Test catalog](docs/test-plan.md) | Find a test by ID: what the user does, what must be true, where it runs |
| [Android plan](docs/android-plan.md) | See what the Android app is checked on every morning, and what stays by hand |
| [Runbook](docs/runbook.md) | Run, fund or fix the suite: money safety, wallets, local setup, the phone, CI |
| [Decisions](docs/decisions.md) | See open questions, accepted exceptions, what is not tested and why |

## Updating the docs

| You changed | Update |
|---|---|
| Added or removed a test | Its row in the [catalog](docs/test-plan.md), and the group's count in "The nine groups". `npm run check:catalog` fails until they match. |
| Where a test runs | Its Runs on or Phone marker in the catalog |
| A rule, limit or accepted exception | [Decisions](docs/decisions.md), with the date and who decided |
| A command, wallet, secret or setup step | The [runbook](docs/runbook.md) |

When glow-web already defines a rule (design, copy, amounts, translations, specs), link to it instead of restating it. Its [CLAUDE.md](https://github.com/breez/glow-web/blob/main/CLAUDE.md) and [docs](https://github.com/breez/glow-web/tree/main/docs) are the source; this suite checks them.

Keep catalog cells short. A cell holds a marker and, if needed, a note number. Explanations go in the group's notes.

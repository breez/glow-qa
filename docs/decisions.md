# Glow QA decisions

Why the suite is the way it is: open questions, accepted exceptions, deliberate gaps and dated decisions. For what each test checks, see the [test catalog](test-plan.md). For how to run it, see the [runbook](runbook.md).

Add a new decision to the [decision log](#decision-log) with its date, who made it, and the IDs it affects.

## Open questions for the team

1. **D9's red message.** Glow shows a red "Failed to Claim Deposits" toast for every held deposit. glow-web's own [Colors: no red](https://github.com/breez/glow-web/blob/main/CLAUDE.md#colors-no-red) rule forbids red even for errors, so this looks like a Glow bug rather than a test problem. D9 reads the toast through a listener, outside the visual check, so no test fails. File it against glow-web, or accept it like I12's?
2. **What runs on every PR.** `qa.yml` runs the whole regtest list every weekday (about an hour). A short set on every glow-web PR is still open.
3. **Which app to test.** A PR's Vercel preview (`GLOW_URL`) tests the PR's own code. A protected preview needs a bypass for the browser.
4. **Whether a failed run blocks a merge.**

Settled by `run.yml`: the real-money tests run on GitHub every weekday, on the CI wallets, with the local-only flows (I26–I34) beside them. Settled by `qa.yml`: runs do not overlap (`concurrency: qa-regtest`), each run makes and funds a fresh wallet pair, and Safari runs headless on Linux. The GitHub copy is now the main copy of the tests and docs.

## Accepted exceptions

### Red on screen

glow-web's [Colors: no red](https://github.com/breez/glow-web/blob/main/CLAUDE.md#colors-no-red) rule makes any red a bug, and the appearance check enforces it. Known exceptions:

- **I12:** the red "That file is not a Glow unilateral exit backup." message, and its place below the buttons on the phone's running exit. Accepted on 2026-11-04: an error path with low user impact.
- **D9:** the red "Failed to Claim Deposits" toast. Not yet decided, see [open question 1](#open-questions-for-the-team).

### Muted text contrast

The 3.8:1 items ("Powered by Breez SDK", the empty-history line, the recovery-phrase numbers, the BALANCE label) are deliberate de-emphasis. Confirmed 2026-09-21. glow-web lists text contrast as an open item in its [UI Conventions](https://github.com/breez/glow-web/blob/main/CLAUDE.md#ui-conventions), so the contrast check stays advisory until glow-web sets a rule.

### Won't fix

A problem the team closed as won't fix or not a bug is noted on its row ("Won't fix (#N): …"), and its test is tagged `@wontfix-N`. The test keeps running for what works. The accepted problem is not checked, and a failure caused only by it is not reported as a bug. When a merged change reopens or mentions #N, or changes the code behind it, the tag and note go and the problem is tested properly (2026-11-11).

## Not tested, and why

Things nothing in the suite touches. Limits of a particular place are in the [coverage limits](#where-coverage-stops) below.

| Not tested | Why |
|---|---|
| Completing a purchase | MoonPay's flow, not Glow's. A real MoonPay purchase (€20, Europe's minimum) is done by hand, once with USD mode on and once off. |
| Spark address screen | The page exists in the code, but nothing navigates to it. A deliberate product decision (2026-09-21). |
| Shared-RP passkey migration | Only renders when Breez configures a shared passkey domain, which production does not today. |
| The instant/standard claim choice on regtest | Only offered while a deposit is still confirming. On regtest a deposit under the fee limit claims itself at once (D6 skips). |
| The "Your exit needs an update" card | Shows only when a rebuild keeps failing across a block. Nothing forces that, even locally with the operators cut off (checked 2026-10-19 and 2026-10-20). Glow's own unit tests cover it. |
| "Nothing is worth recovering right now" when a recovery starts | The start quotes again at the rate the review accepted, so only funds lost in between could trigger it. Since SDK #1249 (2026-10-22) nothing forces it. Glow's unit tests cover it. |
| A leaf left out of a recovery that needs its own exit fee | I29's watchtower case waits for it, but in both local runs (2026-11-05) the recovery finished whole. It reports "not reached", never a pass. |
| A refunded conversion's row | Only listed when the provider takes the sats and then fails. Forcing that leaves real money with the provider for minutes. |
| A switch back to bitcoin whose conversion fails | Would have to sit inside the real dollar round trip (E3–E6). The sats-to-dollars side is E10 and E11. |
| Each language's own wording | Machine-translated drafts, corrected through feedback; see glow-web's [translations guide](https://github.com/breez/glow-web/blob/main/src/locales/README.md). The suite checks that a language is followed (A51, H42, H44), not how well it reads. |
| Cancelling the passkey prompt during a recovery | Checked by hand on a phone on 2026-10-19 ("Sign-in failed", Try Again). Automating it needs a passkey wallet on the local setup. |
| Desktop browser sizes | Only phone size (375×812) is tested. |

## Where coverage stops

One row per feature. **Covered** is what runs automatically; **Stops at** is the first thing that does not.

| Feature | Covered | Stops at | Why |
|---|---|---|---|
| Paying over Lightning | Everything between two Glow wallets: amounts, fees, errors, interruptions, money conserved. On mainnet, also paying the tester's own Lightning address (C47) | Paying a wallet outside Spark | Never on mainnet (2026-10-12), and regtest has no wallet outside Spark. |
| Bitcoin on-chain | Deposits, claims, refunds and sends (group D): four real transactions on mainnet, each at the slowest delivery with a capped fee; on regtest from the faucet | Instant and Expedited delivery on mainnet | About 3% plus 100 sats. Ruled out except D20, up to 500 sats a deposit. Prices are read, never paid. |
| Stable balance (USD) | The pill, its direction, the disclaimer and fee (E1, E2, E7); real conversions there and back (E3–E6); a failed conversion (E10, E11) | A refunded conversion; a failed switch back | The balance moves into USDB, a token that exists only on mainnet. |
| Receiving dollars cross-chain | On mainnet: the amount, both coins, every network, a real deposit address, the exact-in uplift (F7–F13) | Money actually arriving | Needs a real USDT or USDC payment. F27 is done by hand. |
| Sending dollars cross-chain | The field, presets, Send All, validation, the quote, backing out (F15–F26); the disabled message on regtest (F29); real $2 sends and Send All to the tester's own address (F30–F32, on their yes) | A failed cross-chain send in the list | `crossChainConfig` is attached on mainnet only. A failure can't be forced without money in flight. |
| Buying bitcoin | The providers page (H9); MoonPay, Cash App and Mt Pelerin offered, MoonPay's amount, floor and round trip (H14–H16, H24–H26); Cash App amounts (H22, H23); Mt Pelerin's amount and round trip (H49, H50) | Completing a purchase | MoonPay's flow, not Glow's. |
| Lightning addresses and LNURL | Resolving one (C20); on mainnet the wallet's own address (B18, B19), also where saved settings still hold breez.tips (B31), paying and saving one (C64–C67), Cash App $cashtags (C73–C77); withdraw links (B24–B27) | LNURL servers of other kinds | Withdraw links come from LNbits' public demo server. Other kinds need an outside service. |
| Unilateral exit and Recover Funds | On regtest: up to the exit fee (I1–I16), the whole exit (I17–I24), restoring with operators unreachable (I35), the update flow (I36–I38). Locally: Recover Funds (I26–I34) | Anything on mainnet; the "Your exit needs an update" card | Not tested on mainnet (2026-10-27). Recover Funds needs a leaf moved on-chain by the watchtower, which only our own operators can be made to do. |
| Payment details | Lightning and on-chain payments, all fields | The cross-chain fields | Needs a cross-chain payment to have landed. |
| Safari | The WebKit engine, which catches layout and script differences | Real iOS behaviour | WebKit is not a real iPhone. Keep testing on one by hand. |
| Passkeys | Everything, in Chrome; on the phone, with real Google passkeys | Passkeys in Safari | Only Chromium can simulate an authenticator. |
| Languages | The device language followed (A51), the Language page (H42), currency names (H44), right-to-left details (G15, G17, G18, H47, C95), the support page (H48) | Each language's wording; the exit in Arabic | The suite reads Glow in English. How languages ship and are corrected: glow-web's [translations guide](https://github.com/breez/glow-web/blob/main/src/locales/README.md). |
| Fonts | Glow's fonts in its code (the font check); Glow's fonts loaded on every screen a test opens (H45) | The font a device picks for Arabic, Hebrew, Hindi, Japanese, Korean, Thai and Chinese | Glow ships no font for those; each device uses its own. |

## Findings

- **Worth passing on, not worth an issue.** Eight empty `react-modal-sheet-root` elements accumulate in the DOM over a session. Nothing breaks.
- **Worth asking for.** The coin and network rows in F8–F13 carry no test id (the coin rows are `<div onClick>` with no button role). They are addressed by visible text, so that coverage breaks on any wording change.

## Answered

- **The unreachable Spark screen.** Not a gap: Glow deliberately hides the Spark address. Confirmed 2026-09-21.
- **What a cross-chain receive settles in.** Sats, always (2026-09-21). The asset and network only decide which deposit address to generate. So a $25 USDC request quoting ~₿30 721 is correct, and F7–F13 assert a sats destination.
- **A loose end in the code.** `CrossChainReceiveWorkflow` still formats the arrival as a dollar token when the SDK returns a `tokenIdentifier`, presumably for the stable balance. Nothing to test unless that path can be reached.
- **The passkey error copy on web.** A provider without PRF gets "Passkey Not Supported" with "Try Another Provider"; A5 requires both.

## Decision log

Newest first.

- **2027-01-01** — The Android app gets its own track in GitHub Actions, apart from the web plan (Ivan; Roei agreed on 31.12): what the app does differently, 8 payment checks and a screen tour, 34 checks on an emulator every weekday, on regtest. The rest of the app is the web's screens, which the web run covers. The catalog's Phone column and the 26 app-only rows moved to the [Android plan](android-plan.md); their IDs stay, so the catalog skips them. The 8 passkey checks stay by hand on the Redmi, with no code in this repo. The tester's full phone list stays on the tester's machine. Screenshots are kept only of a failure or a screen with a problem.
- **2026-12-28** — The real regtest exit (I19 to I21, I24) runs on GitHub every weekend, on a wallet used only for it, so it needs no laptop and cannot disturb the daily runs (Erdem). Monday's report says whether it landed.
- **2026-12-28** — The local-only flows (I26–I34) run in GitHub Actions every weekday, beside the mainnet run and in its Slack report, so the suite no longer needs the tester's machine for them (Erdem). The operators' image is private: the job pulls it with a read-only token, never caches or uploads it, and never runs for a pull request.
- **2026-12-18** — One catalog for both networks, each flow in one place (from the Dec 17 meeting). A flow runs on mainnet only when regtest turns its feature off or does it another way; the other 169 shared flows are tagged `@regtest` with the reason `catalogSplit`. A run with mainnet now picks 48 flows per browser instead of 182, and 42 paying ones instead of 105. The on-chain run stays whole on either network, because its flows share their transactions (D1–D21).
- **2026-12-21** — A run on both networks follows the third cycle: regtest runs every flow it can, and mainnet only what regtest can't test (about 50 flows), so the 29 everyday payment flows that went to mainnet first now stay on regtest, and the dollar sends F30–F32 stay out. The CI budget default goes from 300 to 2 000 sats, since a run sets aside about 1 750. Mainnet alone still runs every flow that can run there.
- **2026-12-18 (proposed, needs the team's yes)** — GitHub Actions may run mainnet, only on its own wallets (`glowqa-*` Lightning addresses on breez.cash, kept in repository secrets), never Ivan's, within the per-run budget and the safety lock. The team funds them. Until then Actions stays on regtest.

- **2026-12-10** — CI reports go to the private `breez/glow-qa-reports` repo, never to public artifacts: screenshots and traces show the run's wallets. Every case shows the network it ran on, since some issues reproduce on one network only. The public run page carries counts and failing IDs.
- **2026-12-10** — The GitHub copy is the main copy of the tests and docs. The plan is split into README, catalog, runbook and decisions, and `npm run check:catalog` keeps the catalog in step with the tests.
- **2026-11-29** — Glow's logs sit on the Slack canvas as files to tap; the Slack phone and desktop apps download them, the tablet app can't show them (trial).
- **2026-11-28** — A failed test attaches Glow's own logs (Settings > Download Logs), one per wallet; at most 2 per finding on the canvas, named by finding, browser, side and day.
- **2026-11-26** — The approved font list was taken from glow-web 007b91e, once the fonts were fixed (#581): 6 font files, 370 places in 87 components.
- **2026-11-11** — The local setup runs every weekday morning after hosted regtest. Won't-fix problems are tagged `@wontfix-N` and not reported as bugs.
- **2026-11-04** — Android Back on Send's amount step or Contacts list closes Send altogether. This is intended behaviour (C91).
- **2026-11-04** — I12's red message, and its place below the buttons on the phone's running exit, are accepted: an error path with low user impact (I12).
- **2026-11-02** — Of the auto-lock times, only Immediately and the first timer are tested; of the waits after wrong PINs, only the first, because the longer ones only take longer (A43–A45).
- **2026-11-02** — Phone: the tester funds phone wallet A by hand (15 000 sats); fingerprint, passkey and camera tests run as one batch with the tester present; a bug seen only on the phone goes to `breez/glow-app`. Developer-mode flows that move no money run on mainnet first.
- **2026-10-28** — C76 may pay Cash App's own `$cashapp` 3 sats a payment, the second exception to the safety lock (C76).
- **2026-10-28** — Real money is mainnet; for fake money hosted regtest comes first, the local setup only for what it can't reach. Dollars go to another chain only to the tester's own Ethereum address, on their yes for the run (F30–F32). A passing test's finding goes to the team with a screenshot.
- **2026-10-27** — On mainnet E1 to E6 run first in each paying project, before any payment, because a conversion can stall straight after a burst of payments (E1–E6).
- **2026-10-27** — The conversion minimum was 800 sats, read live from the provider (E9).
- **2026-10-27** — The route minimum to Ethereum was under $1: $0.50 refused, $1 quoted (F20, F28).
- **2026-10-27** — The unilateral exit is not tested on mainnet at all; every flow runs on hosted regtest, except Recover Funds on the local setup (I1 to I38).
- **2026-10-19** — If E3 or E6 fails, the whole run stops there (E3, E6).
- **2026-10-19** — Dollars work on mainnet only, so the receive steps past the amount are mainnet flows (F1–F14).
- **2026-10-19** — Each run makes a throwaway regtest wallet for Rebuild at a higher fee: funded from the faucet, its exit started at Slow, rebuilt, never opened again, its phrase not kept (I22, I23).
- **2026-10-18** — On regtest the on-chain run is the same run, in the same order, on the regtest pair and faucet coins (D1–D20).
- **2026-10-18** — Only wallet A is funded on mainnet; B starts empty and is paid during the run. D20 may pay for fast deposit delivery, up to 500 sats a deposit. Failure screenshots and traces are deleted by the next run.
- **2026-10-15** — Withdraw links come from LNbits' public demo server, demo.lnbits.com (B24–B27).
- **2026-10-15** — B27 pays the suite's LNbits demo wallet, at most 30 sats a run. Tests that change the currencies end by choosing dollars alone again.
- **2026-10-13** — Every flow belongs to one of nine groups, and its ID starts with the group's letter. A tenth group only on the tester's request.
- **2026-10-12** — Paying a wallet outside Spark is never done on mainnet; C47 pays the tester's own Spark address instead (C47).
- **2026-10-12** — Mainnet money goes only to wallets A and B and the tester's own addresses (the safety lock).
- **2026-09-21** — Production tracks `origin/main` closely (the live bundle carried #443 and #446 two days after merge), so failures are checked against `origin/main`, not a local clone.

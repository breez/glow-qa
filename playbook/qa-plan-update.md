---
name: qa-plan-update
description: Check what changed in glow-web and the Breez Spark SDK since the last check, and propose new, changed or removed Glow Web QA tests for the tester to approve before the test plan and tests are edited. Also checks a release's notes, posted by anyone on the team, against the plan and the code. Triggers on "/qa-plan-update", "update the qa plan", "check qa plan against the repos", "do we need new tests", "release notes", "what did we test for this release".
---

# QA Plan Update

Reads what was merged since the last check, compares it with the Glow Web QA plan, and proposes what to add, change or remove. Nothing in the plan or the tests changes until the tester approves each item.

## Scope

- **glow-web** (`breez/glow-web`): every commit on main is live on glow-app.co within a few minutes (2026-10-21; confirmed with the team 2026-10-26). A merge counts as live **5 minutes** after it reached main; the fetcher leaves anything newer for the next run (`glow_web.deploying` counts them, a watched PR in that window shows `deploying`).
- **Breez Spark SDK** (`breez/spark-sdk`): a change reaches users only once Glow's SDK build contains it, so the SDK is read only when Glow moves to another build: every change between the build Glow ran at the last check and the one it runs now. Nothing is kept waiting in between (2026-11-13). Glow runs either an npm version or a vendored build pinned to one SDK commit (`vendor/SOURCE_COMMIT`); the fetch script works out which.
- **Out of scope:** the native app (glow-app), open PRs (developers test those), other SDK languages and platforms.
- **Neither mainnet nor hosted regtest can reach it** (2026-10-28): some merged behaviour only shows when something outside our control happens, such as operators going down, a watchtower putting a leaf on-chain, a provider failing, or a chain state nobody can force on the shared networks. That is not "nothing needed". It is flagged **Needs a local test** (Step 3), with the local environment that could reach it. Any environment that can be set up counts, not only the ones already set up (for example glow-web's own local regtest stack, a local SSP or Lightning node, a mocked provider). Nothing is set up or run without the tester's yes.
- **Fake money: hosted regtest first** (2026-10-28). Hosted regtest has Lightspark's real operators, so it beats the local setup even when it is slower. Blocking a service in the browser there counts as forcing it (I35 cuts the operators off that way). Propose **local only** only when hosted regtest can't force or run the case. The local setup is glow-web's own local regtest with the files in `local-setup/` (see SETUP.md), run with `npm run local`; local-only flows carry the `local only` marker and are mapped in `scripts/local.mjs`.

## Paths

```
QA folder:   the glow-web-qa folder (every command runs from it)
Plan:        docs/test-plan.md
Tests:       tests/<group>/
State:       .qa-plan-update.json   (last glow-web commit read, Glow's SDK build, undecided, watch)
Fetcher:     scripts/plan-update-fetch.mjs
Rules:       RULES.md (in this playbook)
```

## Hard rules

- **Never run tests**, `scripts/plan.mjs`, `scripts/run.mjs` or any mainnet script, except the run of Step 5b after the tester says yes to it. Anything else that could create a wallet or move money needs the tester's separate go-ahead. `npx playwright test --list` lists and runs nothing, so it is always allowed.
- **Never edit the plan or the tests before the tester approves the item.**
- **NEVER write any mnemonic anywhere.**
- GitHub is used only through the fetcher (it takes the token from `git credential fill` and never prints it). Read Glow's code on GitHub main, never from a local clone. The fetcher only reads.
- Plain business language for the tester; they are not a developer. One short line per point.
- The tester's QA rules apply to every proposal (they're in the plan and RULES.md): exactly nine groups, never a tenth without asking; one expected result per test; the suite mirrors production (added feature → test, removed feature → delete its tests); steps follow the screen; money rules and the safety lock; the "Runs on" markers; DEV- flows last in their group; the plan holds current state only, so no "added on" notes, old IDs or history.

## Step 1: Read

1. `docs/test-plan.md` in full, and RULES.md.
2. `.qa-plan-update.json`.

## Step 2: Fetch

```bash
node scripts/plan-update-fetch.mjs changes > "<scratchpad>/qa-plan-update.json"
```

Output:
- `glow_web.prs` and `glow_web.loose` (commits pushed without a PR) since the last check, plus `glow_web.closed_issues`.
- `sdk.glow_build_before` and `sdk.glow_build`: the SDK build Glow ran at the last check, and the one it runs now. The same: no SDK changes to judge.
- `sdk.prs` and `sdk.loose`: every SDK change that reached Glow with the move, each with `used_by_glow` (touches code Glow ships); `on_top_unmerged` marks an unmerged PR Glow ships on top of a vendored build.
- `sdk.left`: changes Glow no longer has (it moved back, or to a build without them), the same way.
- `watch`: PRs the tester is waiting on, with their current state (an SDK PR is `in_glow` once Glow's build has it).

To read the code of one change (save it to the scratchpad if it's large):

```bash
node scripts/plan-update-fetch.mjs diff glow-web <pr-number|commit-sha>
node scripts/plan-update-fetch.mjs diff spark-sdk <pr-number|commit-sha>
```

## Step 3: Judge each item

For every item, read its code change, then the plan rows and test files it touches, and decide one of: **Add**, **Change**, **Remove**, **Fix**, or **Nothing needed**.

**Scan the whole suite for every change, not just the tests it is obviously about.** A PR or a closed issue can break tests that never mention it: a test that reads Glow's saved data can start skipping silently, and a renamed button can break a page object that ten tests share.
1. List what the change touches that a test could depend on:
   - wording on screen (titles, labels, buttons, messages, toasts);
   - test ids and accessible names;
   - what Glow saves in the browser (storage keys, and the shape and field names inside them);
   - URLs and query parameters (`?dev=true`, `?pay=`, `?network=`);
   - chain and service lookups, and the timings and amounts it works with.
2. Search `tests/`, `src/` (page objects, fixtures, utils, the put-back keys) and `scripts/` for each of them, old value and new.
3. Read every hit and decide what it does now against the merged code: still right, breaks, skips silently, or checks something no longer true.
4. Each affected test is a **Fix**, even when its plan row stays the same: the test code changes, the plan does not. A plan row that is now wrong is a **Change**.

Do this for Nothing-needed items too: "no new test" does not mean "no test is affected".

- **glow-web PR or commit**: live. Ask what a user would notice. New screen, button, message, limit or flow → Add. Changed wording, order, amounts or behaviour that a test checks → Change. Removed feature → Remove its tests. Internal refactors, CI, docs, dependency bumps with no visible change → Nothing needed.
- **Closed glow-web issue**: check whether the plan or a test mentions it (`#N`, or a test that pins today's broken behaviour, such as a "FAILS today" row). Fixed → the test's expected result changes. Closed as "not planned" → say so, and propose what the plan should say instead.
- **Won't fix** (2026-11-11): an issue the team closed with "won't fix" or "not a bug" (whatever GitHub's close reason says) → propose a "Won't fix (#N): <the accepted problem>" note on its test's row and the tag `@wontfix-N` on the test; the test keeps checking what works. Never propose a test for an accepted problem. When a merged change reopens or mentions #N, or changes the code behind the problem, propose a **Change**: remove the tag and the note, and test the problem properly.
- **SDK change, `used_by_glow` false**: Nothing needed (not in Glow). Group these in one line.
- **SDK change, `used_by_glow` true**: live in Glow now, even though Glow's own code did not change. Judge it like a glow-web change, scanning the whole suite as above (amounts, fees, timings, what is listed, what is saved).
- **SDK change in `sdk.left`**: Glow lost it. Judge it like a removal: tests that check what it brought now fail or check something no longer true.
- **Watch item, now merged** (an SDK one: now `in_glow`): propose exactly what its `when_live` says, checked against the code that actually merged.
- **Undecided items** from the state: show them again as they were.

- **Needs a local test**: the change (or part of it) can't be reached on mainnet or on hosted regtest, not even by blocking a service in the browser. Say in one line what must be checked, which local environment could reach it and how much setting it up takes, and whether an earlier local result (for example the Recover Funds cases) still covers it or the merged code has moved on since. The tester decides whether to set it up and run it.

- **What the change says it does**: read the PR's description, its linked issue and any release notes, not only the code. Check every claim against the code (each screen it names, each wording, each amount). A claim the code does not bear out is a finding to report, with a screenshot when it shows on screen, and the test should check the claim (2026-10-28: "shows $alice on the confirm step" did not hold).
- **Local tests**: when a change touches the exit or recovery code (glow-web or the SDK Glow ships), list the local-only flows it affects (I26 to I34, `scripts/local.mjs`) even if their plan rows stay, so Step 5b reruns them.

Investigate before asking. Ask the tester only what they alone can decide.

## Step 4: Present

Plain chat, short, in this order. Leave out any section that has nothing in it:

```
Checked glow-web since <date/commit>. Glow runs SDK <version or commit> (moved from <old>, or: unchanged).

Proposals
1. Add C74 — <user does> → <must be true> · runs on <marker>. Why: <one line> (<PR link>)
2. Change H19 — <what changes in the expected result>. Why: <one line> (<link>)
3. Remove F12 — <why the feature is gone> (<link>)
4. Fix I13–I18 — <what breaks or skips, in plain words>; plan unchanged (<link>)

Needs a local test (mainnet and hosted regtest can't reach it)
- <what to check> (<link>) — <which local environment, how much setup>; last checked locally: <date or never>

Nothing needed: #<n> <2–4 words>, #<n> <2–4 words>, …

Approve which? Ask about any.
```

New IDs take the next number in the group. DEV- flows stay last in their group, so they shift up by one. A test that would spend mainnet money says the most it can cost.

If nothing was found, say so in one line and go to Step 6.

## Step 5: Apply the approved items

Only what the tester approved:

1. **Plan:**
   - Edit the group tables in `docs/test-plan.md`, keeping numbering without gaps and DEV- flows last.
   - Update the group counts in "The nine groups".
   - Update the coverage table, "Not tested, and why" and "Findings" where the change touches them.
   - Write it as current state only.
2. **Tests:**
   - Add or change the specs in `tests/<group>/`, following the tests next to them: page objects, the safety lock, amounts from `src/utils/places.ts`, tags, the put-back keys.
   - Delete the specs for removed flows, along with anything only they used.
3. **README:** update it if it names the changed flows or the counts.
4. **Check:** run `npx playwright test --list`. It runs nothing, but it confirms the IDs and counts match the plan.
5. **Notes:** update any notes of your own that give test counts or IDs, where they are now wrong.
6. **Report in two or three lines:** what changed, then list the tests that were added, changed or fixed, by ID. Ask: "Run these on regtest?" Never start a run without that yes.

## Step 5b: Run the changed tests (only on the tester's yes)

- Run only the tests listed in Step 5, with `npm run qa:only -- <IDs>`. It records the results (their own folder, then `results/where-it-ran.md`) and picks the place by the tester's rule (2026-10-28): a test that makes an actual payment runs on regtest when it can; a test that moves no money (UI checks) runs on mainnet when it can. `--dry` says where each would go. The plan's markers are not changed by this.
- Mainnet tests that pay say what they can cost first. Dollar sends to another chain (F30 to F32) need the tester's yes for that run (`GLOW_CROSS_CHAIN_OK=1`, and `GLOW_CROSS_CHAIN_SEND_ALL_OK=1` for Send All); `GLOW_CROSS_CHAIN_QUOTE_ONLY=1` shows the quotes without sending.
- Never `npm run exit:start`: tests that need a started exit (I19–I21, I24) are named as not run, and why.
- **Local-only flows** (`local only` marker, I26 to I34): when a change touches the exit or recovery code, in glow-web (`src/features/unilateral-exit/`) or in the SDK Glow ships (recover funds, watchtower, unilateral exit), rerun the affected ones with `npm run local -- <IDs>` on the tester's yes, even when no plan row changed: a fix elsewhere can make a local check stale (SDK #1249 did, 2026-10-28).
- Read every failure before reporting it: a mistake in the test (fix it and rerun that test) or a Glow bug (report it, with a screenshot, and offer `/qa-issue`).
- Report one line per test or group: passed, or failed and why. Delete the run's output folders once everything passes.

## Release check (when someone on the team posts release notes)

Anyone on the team may post a release's list of changes (2026-10-28). Then, besides the usual steps:

1. Map every item of the list to its plan IDs; an item with none is a gap to propose (Step 4).
2. For each, give its last result per place from `results/where-it-ran.md`, with the date: tested, failed, not run yet, or by hand (the plan's "By hand" list).
3. Check each claim of the notes against the code (as in Step 3). A claim the code does not bear out is a finding, with a screenshot.
4. Offer to rerun what has no recent pass with `npm run qa:only -- <IDs>` (Step 5b's places), and list what is left for the tester by hand.
5. Report in two short groups: tested, and left by hand.

## Step 6: Save the state

Edit `.qa-plan-update.json` only after the tester's answers are applied. If the session stops before that, the next run reads the same changes again.

- `glow_web.last_commit` ← `glow_web.head`; `sdk.glow_build` ← `sdk.glow_build` of the fetch; `issues_since` ← `checked_at`. Nothing else about the SDK is kept.
- `undecided`: items the tester neither approved nor declined, with their proposal text. A **Needs a local test** item they put off stays here until it is run or they drop it.
- `watch`: drop the items that merged and were handled. Add one when the tester says to wait for a PR, as `{ "repo", "pr", "when_live" }`.
- Declined items are dropped. They are not proposed again.

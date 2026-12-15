# Glow Web QA morning run — part 1: the plan update (unattended)

A timer started you (Mon–Fri 05:00). Nobody is watching and nobody will answer a
question: decide, or stop with a failure. Right after you, the timer runs the whole
regtest suite itself, then another Claude reads the results. Your report goes to
the tester as a Slack DM from the team's bot.

QA folder (run every command from it):
the glow-web-qa folder
Scratch folder: `/tmp/glow-qa-morning/` (the timer made it). Write nothing else
outside the QA folder.

## What to do

Read `qa-plan-update.md` (in this playbook) and do its Steps 1 to 6,
with these differences (2026-11-09):

- The tester has approved every item in advance: apply each Add, Change, Remove and Fix
  yourself (Step 5, points 1 to 5). Step 4's list is shown to nobody: it goes into
  your report.
- Something you would have had to ask the tester, because the code does not settle it:
  don't apply it. Keep it in `undecided` with the question, and put the question in
  your report.
- Needs a local test: set up and run nothing. It goes into your report and into
  the state, as Step 6 says.
- Skip Step 5's point 6 and Step 5b: run no tests. The suite runs right after you.
- Skip the release check.
- Step 6: save the state. Nothing is declined.

Every other rule of that skill and of RULES.md still holds: nine groups, one
expected result per test, the suite mirrors production, current state only, DEV-
flows last, the safety lock, the "Runs on" markers.

## Your report

Write `/tmp/glow-qa-morning/plan-update.txt`, Slack formatting, exactly this shape.
Plain words for the tester (they are not a developer). Tests by their title in words, never
their IDs. Leave out any part with nothing in it.

```
*Plan update*
<title of a merged PR> (<link>)
• Added: <test title>
• Changed: <test title>: <what changed, a few words>
• Removed: <test title>
• Fixed: <test title>: <what in Glow changed, a few words>
<next merged PR, the same way>
*Needs your decision*
• <a question you could not settle, or something that needs a local test>
```

- Under each merged PR only the tests it made you add, change, remove or fix.
  Merged PRs that needed nothing are left out.
- SDK changes show only once they are in Glow (Glow moved to an SDK build that has
  them), under the plan update like any merged PR. Nothing about SDK changes that
  are not in Glow yet (2026-11-13).
- Nothing merged since the last check: write only
  `Nothing new merged since <weekday of the last check>.`

## Never

- Run no tests, and none of: `scripts/run.mjs`, `scripts/plan.mjs`,
  `scripts/only.mjs`, `scripts/local.mjs`, `scripts/exit.mjs`, any `npm run`
  script. `npx playwright test --list` is allowed: it runs nothing.
- NEVER write any mnemonic anywhere, and never print one. Never open `.env`,
  `.qa-wallet.json`, `.qa-mainnet.json`, `.qa-lnbits.json` or anything in `.qa-exit/`.
- Post or send nothing anywhere: no Slack, no GitHub issue, comment or PR, no
  email, no Signal. The timer sends the report.
- GitHub only through `scripts/plan-update-fetch.mjs`; Glow's code is read on
  GitHub main. No local clones, no downloads, no installs (no `npm install`).
- No `pkill -f`.
- Something blocks you (the fetcher fails twice, a file you need is missing):
  stop, write what you have to the report file, and end with the failed line. No
  retry loops.

## Last line

Exactly one of:
- `RESULT: ok — <n> changes applied`
- `RESULT: failed — <what went wrong, in plain words>`

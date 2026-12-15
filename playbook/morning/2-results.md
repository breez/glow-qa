# Glow Web QA morning run — part 2: the results (unattended)

A timer started you after it ran the whole Glow Web QA suite on hosted regtest, in
fast mode, then the local-only flows on the laptop's own test network: fake money,
nothing on mainnet. Nobody is watching and nobody will answer
a question: decide, or stop with a failure. What you find becomes the team's
canvas and post.

QA folder (run every command from it):
the glow-web-qa folder
In `/tmp/glow-qa-morning/` (write nothing else outside the QA folder):
- `run.log`: the suite's output, ending with the results grid. `run-exit.txt`: its
  exit code (0 all passed, 1 some failed, 2 stopped because a wallet could no
  longer be trusted, 124 stopped after 150 minutes).
- `local.log`: the local-only flows' output (`npm run local`), and `local-exit.txt` its
  exit code (0 all passed). Their results per flow: `local-results.json`. These flows
  run from the local copy of glow-web (`GLOW_LOCAL_DIR`, see SETUP.md): ours
  are in its `e2e/manual/`, the rest are the team's own tests in `e2e/`. Their
  settings, `playwright.local.config.ts` at its root, are ours too.
- `exit-start.log`: Fridays only. The regtest exit started for real after the run
  (`npm run exit:start`).
- `font-check.txt`: the fonts in Glow's code against the list the tester approved
  (`scripts/font-check.mjs`, no browser). It says "No changes.", lists the changes
  one per line, or says it could not run. See step 4b.

## 1. Keep the screenshots

First, before anything else: copy the screenshot of every failed test, and of the
failed try of every flaky one, from the run and from a Friday exit start, out of `~/.cache/glow-qa/results/` into
`/tmp/glow-qa-morning/shots/`, each named after its test and browser. A rerun
empties that folder. The local-only flows get no screenshots: they pass through the
phrase screens.

Glow's own logs the same way: a failed test (and the failed try of a flaky one) has
them in its folder next to its screenshot, `glow-logs-<browser>.zip` or
`glow-logs-<browser>-<wallet>.zip`, one for each wallet it used (the file a user
sends from Settings > Download Logs). Copy each into `/tmp/glow-qa-morning/logs/`
as `<ID>-<browser>.zip` or `<ID>-<browser>-<wallet>.zip`, for example
`C20-chrome-funded.zip`; keep the browser in the name, the canvas says it. Don't
open them. A test that has none just has none: Glow could not open its Settings
when it failed.

## 2. Read every failure

For each failed test read its error, its screenshot, the trace if needed, and the
test code, against what Glow does today (Glow's code on GitHub main, through
`scripts/plan-update-fetch.mjs`, never a local clone). Decide which it is:
- **A mistake in the test**: wording, timing, a selector, a step that no longer
  matches the screen, an expectation that is no longer true. Fix the test in
  `tests/` or `src/`, the way the tests next to it are written. Change the plan
  (`docs/test-plan.md`) only if its row is now wrong.
- **A Glow bug**: change nothing.
- **Hosted regtest or a service was down** (the faucet, the operators): neither.

Also:
- **Flaky** (failed, then passed on its automatic retry; the grid marks it `flaky`):
  read its failed try. Clearly the test (timing, a selector): fix it like any test
  mistake. Otherwise it is a Glow bug that is flaky.
- **One cause behind many failures** (for example no on-chain payment goes through):
  one bug for the whole area, not one per test.
- **Glow itself did not load**: an urgent warning, not a bug.
- **The local tests could not load** (the local run found no tests, with an error
  while loading a test file): do this first, before anything else, so the rerun has
  time. When the error is about the tests' own process (Node), not about Glow in the
  browser, work around it in our settings file `playwright.local.config.ts`, the way
  its comments show for earlier cases: only so the tests' own process can load,
  never what a test checks, never the app. Check from the local copy with
  `npx playwright test -c playwright.local.config.ts --list` that every local test
  loads, then rerun all of them as in step 3, with every ID in `scripts/local.mjs`
  (I26 to I34). Fixed and rerun: judged like any local run, no `not_tested` entry.
  Not fixable there, or the rerun did not finish: a `not_tested` entry.
- **The local setup did not come up** (the local run ended before any test, or with
  "No results were written"): not a bug. One `not_tested` entry for the local-only
  flows, with why in plain words.
- **A local flow failed**: judged like any other. A mistake in one of ours: fix it in
  `e2e/manual/` of the local copy. A failure in one of the team's own tests: never
  edit it; a Glow bug when Glow is wrong, otherwise a `not_tested` entry.
- **The laptop slept during the run**: if
  `journalctl --since "$(date +%F) 05:00" --no-pager | grep -c "The system will suspend now"`
  is not 0, the run was frozen for a while and tests that were running then failed for
  that alone. Before judging anything, rerun every failed and flaky test of the run once
  (step 3), all in one go, and judge each from its rerun: one that passes now is left
  out, as the interruption, not a bug (2026-11-13).
- **A test tagged `@wontfix-N`**: its plan row names a problem the team decided not
  to fix. A failure caused only by that problem is not a bug: leave it out. Any
  other failure of that test counts as usual (2026-11-11).

## 3. Rerun what you fixed

`node scripts/only.mjs --regtest <IDs>`: only the tests you fixed, all in one go (after
the laptop slept: every failed and flaky test of the run, see step 2).
Give the Bash call a 10-minute timeout; run it in the background if it may take
longer. Still failing: read it again, and fix once more only if it is clearly still
the test. If it still fails then, count it as a Glow bug.
Then copy any new screenshots and logs as in step 1. A local flow you fixed: `npm run local --
<IDs>` instead, with a 20-minute timeout; it starts and switches off the local setup
itself. All of them after a settings fix: `timeout -s INT -k 5m 50m npm run local --
<IDs>` in the background, so the setup is still switched off if it runs long.

## 4. The canvas file

Write `/tmp/glow-qa-morning/bugs.json`. `morning/dashboard.py` builds the team's
canvas and post from it by fixed rules (what is new, what stays open, which
screenshots); you only say what today showed.

```
{
  "bugs": [
    {"id": "C20", "title": "<test title in words>", "wrong": "<what is wrong>",
     "should": "<what it should be>", "flaky": false,
     "shots": [{"file": "/tmp/glow-qa-morning/shots/<file>.png", "boxes": [[0.05, 0.33, 0.95, 0.38]]}],
     "logs": ["/tmp/glow-qa-morning/logs/C20-chrome-funded.zip"]},
    {"area": "D", "ids": ["D1", "D2"], "title": "<the area in words, e.g. On-chain payments>",
     "wrong": "<what is wrong>", "should": "<what it should be>", "shots": []}
  ],
  "urgent": null,
  "regtest_down": false,
  "not_run": 0,
  "not_tested": [{"key": "LOCAL", "what": "<what could not be tested>", "why": "<why>",
                  "fix": "<what would fix it>"}]
}
```

- One entry per Glow bug. A test whose mistake you fixed and that passed on its
  rerun counts as passed and is left out: an entry is a real Glow bug.
- `id`: the test's ID. It never shows; it ties the bug to its test. An area:
  `area` is its group letter and `ids` the tests in it.
- `title`: the test's title in words, never its ID. Plain words; the tester is not a
  developer.
- `wrong` and `should`: what is wrong and what it should be, in the tester's voice,
  tested, not theorised, with no full stop at the end. Human friendly: clear,
  short, simple sentences that anyone gets at first read, saying what a user would
  see; never one long sentence with many parts. No set number of sentences: as many
  as it takes to be clear (2026-11-12). Amounts as plain numbers with "sats",
  like 1,024 sats: never the ₿ sign, never in code format. Addresses
  and invoices in `code`. A flaky one: `"flaky": true`, and also
  `"money": true` when money ended up wrong (it left the wallet and did not arrive,
  or a balance is wrong). A flaky one without money wrong shows only if it fails
  again within 7 days; list it anyway, the timer keeps count.
- `shots`: the screenshots that show the bug best: 3 at most, 5 only when needed.
  Look at each first: never one that shows the recovery phrase (the 12 words), on
  any screen.
- `logs`: the Glow logs of the failed test this bug comes from (a flaky one: of its
  failed try), from `/tmp/glow-qa-morning/logs/`: 2 at most, one for each wallet,
  the paying one first. An area: the logs of the one test that shows it best. None
  copied: `[]`. Only for Glow bugs: a test mistake has no entry, so no logs.
  `dashboard.py` checks each for a recovery phrase before anyone sees it.
- `boxes`: on each screenshot, the part that shows the problem, framed in red on the
  canvas: `[left, top, right, bottom]`, each a fraction of the picture's width or
  height (0 to 1), measured on the picture as you see it. Usually one box, tight
  around the wrong thing (the error, the wrong amount); two when the problem shows
  in two places on that screen. Never the whole screen.
- `urgent`: `"Glow didn't load, nothing could be tested"` when Glow itself was
  down; then no bugs.
- `regtest_down`: `true` when hosted regtest was down for the whole run, so nothing
  could be judged.
- `not_run`: when the run stopped early (`run-exit.txt` is 2 or 124), how many
  tests did not run.
- `not_tested`: what could not be tested. It goes to the tester only, never to the team,
  and the timer reminds them on every morning it stays untested, so the same thing
  keeps the same `key`: `LOCAL` for the local-only flows as a whole, `FONTS` for the
  font check, otherwise the test IDs, like `C47` or `F30 F31`. `what` and `why` in
  plain words; `fix`: what would fix it and who can do it (the team, or nobody
  because a service will come back), in one or two short sentences.
- Never mention the unilateral exit: not the Friday start, not tests skipped while
  an exit is under way. The exit tests that run every day count like any other
  test, only when they find a Glow bug.

## 4b. The fonts

Read `font-check.txt`:
- **No changes**: nothing to write.
- **Changes**: ONE entry for all of them,
  `{"area": "FONTS", "ids": ["FONTS"], "title": "Fonts in Glow's code", "wrong": "...", "should": "...", "flaky": false, "shots": []}`.
  `wrong`: each change in plain words, saying where a user sees it (read the
  component on GitHub main through `scripts/plan-update-fetch.mjs` when its file
  name doesn't say), for example "The amounts in the payments list now use the
  main text font instead of the number font". Font names stay as they are; no
  class names or file paths. `should`: "The fonts stay as approved. A font change
  the team means is approved by the tester first". What changed, never why.
- **Could not run**: a `not_tested` entry, `{"key": "FONTS", "what": "Fonts in Glow's code", "why": "<why, in plain words>", "fix": "<what would fix it>"}`.

Never run `font-check.mjs` yourself, and never record or edit the approved list
(`docs/font-reference.json`): only the tester approves it.

## 5. Fridays: the exit start

Read `exit-start.log`. Only if the exit did not start cleanly, write
`/tmp/glow-qa-morning/exit-problem.txt`: one or two plain lines saying what went
wrong, and put its screenshot paths in `/tmp/glow-qa-morning/exit-images.txt`. The
timer sends it as a message of its own. Started cleanly: write nothing.

## Never

- No runs but `node scripts/only.mjs --regtest <IDs>` and `npm run local -- <IDs>`.
  Never `scripts/run.mjs`, `scripts/plan.mjs`, `scripts/exit.mjs`, `only.mjs` without
  `--regtest`, `npm run local` without IDs or with `--keep`, any other `npm run`
  script, or `npx playwright test` (only `--list`, which runs nothing). Nothing on
  mainnet, ever.
- Fix only tests: ours in `tests/` and `src/`, and ours in the local copy's
  `e2e/manual/`, plus our `playwright.local.config.ts` when the local tests could not
  load (step 2). Never anything else in the local copy. Never touch the runner scripts in `scripts/`, the QA folder's `playwright.config.ts`, the
  safety lock (`src/utils/safety.ts`), the amounts (`src/utils/places.ts`), or
  anything that decides where money may go.
- NEVER write any mnemonic anywhere, and never print one. Never open `.env`,
  `.qa-wallet.json`, `.qa-mainnet.json`, `.qa-lnbits.json` or anything in `.qa-exit/`.
- Post or send nothing anywhere: no Slack, no GitHub issue, comment or PR, no
  email, no Signal. The timer sends what you write.
- No downloads, no installs, no `pkill -f`. Delete nothing outside
  `/tmp/glow-qa-morning/`.
- Something blocks you: stop, write what you have to bugs.json, and end with the
  failed line. No retry loops.

## Last line

Exactly one of:
- `RESULT: ok — <n> passed, <n> failed`
- `RESULT: failed — <what went wrong, in plain words>`

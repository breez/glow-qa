# How the QA tests keep up with Glow

Each weekday morning an AI brings the tests in line with what was merged, the
suite runs, then a second AI reads every failure. A test that was wrong gets
fixed and rerun. A real Glow bug is only reported.

These are the files that do it today, on the tester's laptop. Paths are relative
to the glow-web-qa folder from the tests zip. Adapting them to GitHub Actions is
up to you.

## The morning, in order

1. **Plan update**: `claude -p` with `morning/1-plan-update.md`. It runs the
   steps of `qa-plan-update.md` unattended:
   - `scripts/plan-update-fetch.mjs changes` lists what was merged in glow-web
     since the last check, plus any SDK changes once Glow moves to a new SDK
     build.
   - For each change it reads the code and the tests it could touch, then
     decides: add, change, remove or fix a test, or nothing needed.
   - It applies every decision itself and writes the plan update report.
   - What the code can't settle stays as an open question for the tester.
   - What neither mainnet nor hosted regtest can reach is flagged as needing a
     local test.
2. **The suite**: `GLOW_SPEED=full node scripts/run.mjs regtest`, then the
   local-only flows (`npm run local`), then the font check
   (`node scripts/font-check.mjs check`).
3. **Results**: `claude -p` with `morning/2-results.md`. For every failure it
   reads the error, screenshot, trace and test code against Glow's code on main,
   then decides:
   - a mistake in the test: it fixes the test and reruns only those tests
     (`node scripts/only.mjs --regtest <IDs>`);
   - a Glow bug: it changes nothing and writes the bug up for the team;
   - hosted regtest or a service was down: neither.

   It also handles:
   - flaky tests;
   - one cause behind many failures;
   - tests tagged as won't fix;
   - a laptop that slept during the run.
4. **Report**: the bugs go to the team's Slack canvas and post. That part isn't
   included here.

## The files

- `qa-plan-update.md`: the main playbook: how each change is judged and how the
  plan and tests are edited. Run by hand, it asks the tester before applying
  anything. The morning run uses it unattended.
- `morning/1-plan-update.md`: the unattended version: applies everything, keeps
  open questions, runs no tests.
- `morning/2-results.md`: reading failures, fixing tests, rerunning, writing the
  bugs file.
- `RULES.md`: the rules every change follows.
- `scripts/plan-update-fetch.mjs`: reads glow-web and spark-sdk on GitHub (token
  from `git credential fill`; it only reads). `changes` gives the merges since
  the last check; `diff glow-web <PR or commit>` and `diff spark-sdk <PR>` give
  one change's code. Put it in the QA folder's `scripts/`.
- `qa-plan-update.example.json`: the state file, saved as `.qa-plan-update.json`
  in the QA folder. It is set to today's check: glow-web 43d1ccf, Glow on SDK
  0.29.0. Start from it, and the next check reads only what merges after that.

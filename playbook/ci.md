# On GitHub Actions

The morning files describe the tester's laptop. On GitHub the same steps run
with these differences; everything else in them and in RULES.md holds.

- **Folders.** The QA folder is the checkout. The scratch folder is
  `$RUNNER_TEMP/morning/`, not `/tmp/glow-qa-morning/`.
- **GitHub.** `scripts/plan-update-fetch.mjs` reads with the run's own token
  (`GH_TOKEN`). Nothing else reaches GitHub.
- **Your changes go straight into the suite.** The checkout already holds what
  earlier runs changed and saved, merged or not. The workflow commits what you
  applied, refuses any change to the safety lock, the amounts, the runner
  scripts, the configuration or the workflows, and puts it in the one plan
  update PR, which merges once Suite checks pass. When no test changed, there
  is no PR: only the state is saved.
- **The plan update PR.** When you changed a test, also write two files in
  `$RUNNER_TEMP/morning/`. `open-pr.md` there holds the description of the PR
  that is still open, or is empty. The new description covers everything in the
  PR: keep what it lists, and add yours.
  - `title.txt`: one line of a few words naming what the whole PR changes, as a
    pull request title ("Buy offers Mt Pelerin").
  - `pr.md`: its description, in GitHub Markdown, in this shape. Only changes
    that were made: no questions, nothing that needs a decision, no merged PR
    that changed no test. Your report keeps its own Slack format.

    ```
    ## Test changes

    - **<title of a merged PR>** ([glow-web#644](<link>))
      - **Added:** <test title>
      - **Changed:** <test title>: <what changed, a few words>
      - **Removed:** <test title>
      - **Fixed:** <test title>: <what in Glow changed, a few words>
    ```
- **A change that rests on a choice the tester may want otherwise** (where a
  test runs, what it accepts) stays out of the checkout, so it holds up
  nothing else. Write it under `$RUNNER_TEMP/morning/decisions/<short-name>/`:
  `title.txt` (a few words naming the case), `question.md` (what you chose and
  the question, in plain words, as GitHub Markdown with a heading for each and
  real list lines) and `files/`, holding each file the change
  touches, whole, at its path in the repo, as it would be with everything else
  you applied. Each becomes a pull request of its own for a person to merge.
  It still goes under *Needs your decision* in your report and into
  `undecided`. A question with nothing to change (a local test to set up) has
  no folder: it goes only into your report and `undecided`.
- **Decisions already asked.** `$RUNNER_TEMP/morning/decisions.tsv` lists each
  one's short name, state and title. `open`: leave it in `undecided` and write
  no folder for it, under any name. `merged` was a yes and `closed` a no: drop it
  from `undecided`, and never propose a `closed` one again.
- **Only hosted regtest.** No local-only flows, no font check, no Friday exit
  start, no laptop that slept: skip those parts and leave `LOCAL` and `FONTS`
  out of `not_tested`. The workflow checks the fonts itself, after you, and its
  report says what changed.
- **Part 2, screenshots and logs.** Skip step 1. The run's report, with its
  screenshots and traces, is in `report/` (`report/README.md` lists every
  failure). In `bugs.json` give `shots` and `logs` as empty lists: the full
  report already carries them.
- **Part 2, the fixes.** Also write `$RUNNER_TEMP/morning/fixes.md`: one line per
  test you fixed, its title in words, what was wrong with the test, and whether
  its rerun passed. It becomes the pull request's body.
- **Part 2, four more fields per bug** in `bugs.json`, because the report
  leads with them. Plain words, from where a user stands:
  - `severity`: `high` when money is lost, wrong or out of reach, or a user
    cannot get in; `medium` when a feature does not work and there is no easy
    way around it; `low` for wording, layout or a workaround that is easy to
    find.
  - `description`: the paragraph a teammate reads first, in two to four plain
    sentences: what a user would see go wrong, what should happen instead,
    and why it matters to them. Natural prose, no labels: "After topping up
    the fee and tapping Continue Exit, the exit screen never comes back. It
    should carry on at the higher fee. Until it does, someone raising their
    exit fee cannot finish moving their funds out." Keep `wrong` and `should`
    as well; the description does not replace them.
  - `steps`: steps to reproduce, as a list of short strings a person can
    follow by hand, read from the test's code: where to start ("A wallet
    holding funds, on the test network"), then each tap or entry in order, as
    the screen names it. No selectors, IDs or code.
  - `action`: one short line on the next step and for whom, such as "Glow
    team: look into the exit rebuild after a top-up".

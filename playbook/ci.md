# On GitHub Actions

The morning files describe the tester's laptop. On GitHub the same steps run
with these differences; everything else in them and in RULES.md holds.

- **Folders.** The QA folder is the checkout. The scratch folder is
  `$RUNNER_TEMP/morning/`, not `/tmp/glow-qa-morning/`.
- **GitHub.** `scripts/plan-update-fetch.mjs` reads with the run's own token
  (`GH_TOKEN`). Nothing else reaches GitHub.
- **Your changes go to a pull request**, not straight into the suite. The
  workflow commits them, refuses any change to the safety lock, the amounts,
  the runner scripts, the configuration or the workflows, and a person merges
  the PR. So apply your changes as the morning files say; the PR is the review.
- **Only hosted regtest.** No local-only flows, no font check, no Friday exit
  start, no laptop that slept: skip those parts and leave `LOCAL` and `FONTS`
  out of `not_tested`.
- **Part 2, screenshots and logs.** Skip step 1. The run's report, with its
  screenshots and traces, is in `report/` (`report/README.md` lists every
  failure). In `bugs.json` give `shots` and `logs` as empty lists: the full
  report already carries them.
- **Part 2, the fixes.** Also write `$RUNNER_TEMP/morning/fixes.md`: one line per
  test you fixed, its title in words, what was wrong with the test, and whether
  its rerun passed. It becomes the pull request's body.

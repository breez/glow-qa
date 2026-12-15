# The rules the AI follows when it changes the tests

The plan (`docs/test-plan.md`) states most of these too. They hold for every
plan update and every test fix.

## The plan and the tests

- Exactly nine groups, A to I (`src/utils/groups.ts`). A new feature goes into
  one of them. A tenth group, or a section that works like one, is never added
  without asking the tester.
- Group A holds every test that has to open, create or restore a wallet, or log
  out. Every other test borrows an already-open wallet and only goes back to the
  home screen between tests.
- One expected result per test.
- The suite mirrors production: a feature added means a test added, and a
  feature removed means its tests deleted.
- Steps follow the screen: a test does what a person would do, in the order the
  screen offers it.
- Current state only. No history in the plan, the code comments or anywhere else:
  no "added on" or "changed by" notes, no old IDs, no old-to-new tables.
  Renumbering is fine.
- DEV- flows (developer mode) go last in their group.
- New IDs take the next number in the group.
- Every test carries a "Runs on" marker, the same as its tag. See the plan.

## What changes a test

- Only merged code changes a test. An open issue or an open PR never does; once
  it merges, the plan update adapts the tests to the new code.
- An SDK change counts only once Glow runs an SDK build that has it.
- A problem the team closed as won't fix gets a "Won't fix (#N): <problem>" note
  on its plan row and `@wontfix-N` in the test title. The test keeps running for
  what works, and the accepted problem is never reported as a bug. When a merged
  change touches that problem again, the plan update proposes testing it
  properly.

## Where a test runs

- Real money on mainnet. Fake money on hosted regtest, which has Lightspark's
  real operators, even when it is slower. The local setup only when hosted
  regtest can't reach the case, even by blocking a service in the browser.
- Reruns: a test that pays runs on regtest; a test that moves no money runs on
  mainnet, when it can.

## Money

- The safety lock (`src/utils/safety.ts`): real money only goes to wallets A and
  B and the tester's own addresses. The amounts come from `src/utils/places.ts`.
- The AI never touches the safety lock, the amounts, the runner scripts or
  anything that decides where money may go.
- No money moves outside a test (funding, emptying, top-ups) unless a person asks
  for it each time.

## Findings

- A finding goes to the team with a screenshot.
- Amounts in plain numbers with "sats" (1,024 sats), never the ₿ sign.
- Short, plain sentences anyone gets at first read, saying what a user would see.
- Addresses and invoices in code format, so Slack doesn't turn them into links.

## Never

- Never write a recovery phrase anywhere. Test-wallet words showing up in a trace
  are expected, but they are never copied into a report, file or message.
- Nothing is saved for a passing test. A failed test keeps one screenshot, its
  trace and Glow's logs until the next run.

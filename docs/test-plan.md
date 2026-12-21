# Glow Web: QA tests

Written from the user's point of view. Each test is something a person does
and a result they would notice.

**App:** glow-app.co (production); on the phone, the Glow Android app (The phone, below)
**Places:** mainnet first, for every flow that can run there; hosted regtest for the rest, and for the paying flows when a run has no mainnet budget; the local setup only for what neither can reach; the phone app on mainnet and hosted regtest.
**Amounts, mainnet and regtest alike:** 5 sats over Lightning, 3 000 sats to a Bitcoin address. **Mainnet money (2026-10-12):** only to wallets A, B or the tester's own addresses (the safety lock), with one exception: B27 pays the suite's LNbits demo wallet, at most 30 sats a run (2026-10-15), and C76 pays Cash App's own `$cashapp` 3 sats (2026-10-28); dollars go to another chain only to the tester's own Ethereum address, only on their yes for the run (F30 to F32); no fast deposit delivery, except D20, which may pay for it, up to 500 sats a deposit (2026-10-18); the unilateral exit not tested on mainnet at all (2026-10-27); above 5 sats/vbyte the on-chain flows wait for the tester's yes.
**Browsers:** Chrome and Safari, both at phone size (375x812, iPhone 13 mini), both set to English: Glow follows the device's language, and A51 sets its own · desktop is not tested
**Phone:** the Glow Android app from Google Play on the tester's Redmi A5 (Android 15), over the USB cable
**Mode:** visible windows when watched, headless when unattended (`GLOW_SPEED=full`)

Every flow runs in two browsers, Chrome and Safari, both at phone size. On
mainnet the paying flows run once with wallet A in Chrome paying wallet B in
Safari, then once with A in Safari paying B in Chrome; only A ever pays. Nothing
is sent back at the end: the tester says where the sats go after a run.

**Where each flow runs is decided before the run** (`scripts/plan.mjs`): every
flow gets one place, the plan is printed, and flows that cannot run this time
are listed as skipped with the reason. **Where each flow last ran** is kept in
`results/where-it-ran.md`: one row per flow, one column per place, each cell
the last result there and its date, or "not run yet", or "can't run there".

---

## Where each flow can run

Every test carries a **Runs on** marker.

| Marker | Meaning |
|---|---|
| `mainnet + regtest` | Mainnet whenever the run includes it, otherwise hosted regtest. Needs no money. |
| `mainnet + regtest, paid` | Needs wallet A holding money, and pays B what it says, if anything. On mainnet a flow that pays runs only when the run has a budget; one that only needs the balance there runs on what A holds (at least 5 000 sats). Otherwise on regtest. |
| `mainnet + regtest (on mainnet: on-chain, paid)` | One of the on-chain flows that share four Bitcoin transactions between A and B (`tests/d-onchain/onchain-run.spec.ts`): all of them or none, once, in Chrome, last in the run, after a report on everything else. On mainnet with a budget, up to about two hours; on regtest the same run on the regtest pair, on faucet coins. |
| `mainnet + local` | Mainnet whenever the run includes it, otherwise the local setup. None today. |
| **`mainnet only`** | Mainnet only, on the stored empty wallet: needs mainnet, moves no money. |
| **`mainnet only, paid`** | Mainnet only, from wallet A, only when the run has a budget. Says what it can cost at most. |
| `regtest only` | Hosted regtest only, with the reason: about regtest itself, developer mode, or not tested on mainnet. |
| `local only` | Neither mainnet nor hosted regtest can reach it; only the local setup (below) can. |
| *manual* | Not automated anywhere. Yours, by hand. |

**Real money and fake money (2026-10-28).** Real money is mainnet,
including the cases mainnet can be made to show. For fake money, hosted regtest
always comes first: it has Lightspark's real operators, so it is preferred even
when it is slower. The local setup is used only for a case that can't be forced
or run on hosted regtest. Blocking a service in the browser counts as forcing it
there (I35 cuts the operators off that way).

### The local setup

Glow's own test network on this laptop, in "QA testing Local Environment": three
operators of our own, a Bitcoin node and a chain indexer, so a test can cut the
operators or the indexer off, hold a transaction out of blocks, mine on demand
and have the operators' watchtower act. Hosted regtest allows none of that.

- **The same code as glow-app.co.** `npm run local` first moves the local copy
  of glow-web to the latest merged main, reinstalls its packages when they
  changed, and restarts the setup when the SDK its operators are built from
  changed. Nothing still in development is tested.
- **Chrome at phone size only**, one test at a time: they share one chain.
- **Every weekday morning**, in the morning run after hosted regtest: fake money, like it (2026-11-11); otherwise on the tester's yes. Results go into the Local column of
  `results/where-it-ran.md`.
- **Off after every run**, even a failed or stopped one: its logs once filled
  88 GB in four days. The next run starts it on a fresh chain. `-- --keep`
  leaves it up to look into a failure; `npm run local:off` switches it off.
  Each of its services keeps at most 100 MB of logs, and the explorer's mining
  indexing is off (`local-regtest/docker-compose.override.yml` in the local copy).
- **The tests:** the team's own Recover Funds tests (`e2e/tests/` in the local
  copy) and ours (`e2e/manual/`: the cases of the team's testing guide, and the
  checks that first prove a service is off), mapped to I26 to I34 in
  `scripts/local.mjs`.

A paid flow on mainnet runs in both browsers, so it costs twice what it says;
an on-chain one once. The budget counts only what is lost (fees, and what is
paid outside A and B). Only A is funded, about 15 000 sats; B starts empty and
is paid during the run (2026-10-18). A full run loses about 6 000–7 000
sats at today's low network fees, almost all of it the three on-chain sends;
the plan prints the worst case it reserves, and the report says what each run
cost.

### The phone

The Glow Android app on the tester's Redmi A5 (Android 15), driven over the USB
cable: taps and typing, the screen's text, and screenshots. The **Phone**
column uses the same markers as **Runs on**. A dash under Phone, with its
reason, is a flow the phone doesn't run; a dash under Runs on is the phone
app's own.

- **The build first.** Every phone run starts by reading the app's build
  number on the phone and finding the build it belongs to: the team's test
  build when there is one, otherwise the latest release, and the glow-web it
  carries. Its results are for that build, not for glow-app.co. What the
  build doesn't carry yet, a row or part of one, is left out on the phone,
  and the report says which.
- **One app, two networks.** Only the Glow that is installed. Regtest is
  developer mode → Network → Regtest in the same app. The app forgets it when
  it closes or logs out, so a test that does either switches back before it
  checks anything, and the run ends on mainnet with developer mode off. Hosted regtest
  only: the app has the hosted servers built in, so the local setup is out of
  its reach.
- **Not the laptop's tests.** No build lets the laptop look inside the app, so
  the phone has steps of its own, and nothing that plays a service or blocks
  one in the browser runs there.
- **Wallets.** Phone wallet A (`mainnet:phone-a` in `.qa-mainnet.json`; the
  same 12 words open it on regtest) plays wallet A, and the laptop's wallet B
  is the other side. Every pair flow runs both ways: the phone pays B, then B
  pays the phone, so the phone is checked receiving too. In group D, B sends
  and the phone holds, approves, rejects and refunds. On mainnet phone wallet
  A is also the empty wallet while it holds nothing, so the flows that need it
  empty run before anything pays it. A flow that logs out or makes a wallet
  brings phone wallet A back from its words after. On regtest it is topped up
  from the faucet by the same rules as the regtest pair; on mainnet the tester funds
  it by hand, 15 000 sats, as they do wallet A (2026-11-02). On regtest
  the laptop drives wallet B through the Breez SDK and tops phone wallet A up
  (`phone/regtest.mjs`); the phone's own steps are in `phone/`.
- **What the phone does instead.** Offline is airplane mode, switched over the
  cable. A refresh is closing and reopening the app; leaving is switching to
  another app. Where the laptop pastes, the phone types, and a copy is checked
  by pasting it into Glow's Send field: the laptop can't read or fill the
  phone's clipboard.
- **With the tester at the phone** (2026-11-02). The fingerprint tests, the
  passkey tests and the camera scan run back to back, as one batch, while they
  watch; at each prompt they are asked to touch the sensor. Passkeys are real
  Google ones. Glow names each "Glow · <the date and time it was made>": the
  Glow passkeys already there are noted before the batch, and after it only
  the new ones made during it are deleted. No other passkey is ever touched;
  if one is unclear, the run stops and asks.
- **The unilateral exit** runs on the phone's regtest only on the tester's yes, as on
  the laptop. It holds phone wallet A on regtest for days, and the phone stays
  on the cable for the timer.
- **Never kept:** the screenshot of the 12 words (A49), checked and deleted at
  once, even when the check fails.
- **Results** go into the phone's own columns in `results/where-it-ran.md`.

### Where real money may go

The safety lock (src/utils/safety.ts) lets mainnet money go only to these,
and every mainnet run prints which are switched on:

- Wallets A and B, phone wallet A, and the tester's own Lightning and Bitcoin
  addresses (`.env`).
- The suite's LNbits demo wallet, B27 only, at most 30 sats a run.
- Cash App's own `$cashapp`, C76 only, 3 sats a payment.
- The tester's own Ethereum address, F30 to F32 only, and only when they say yes for
  that run (`GLOW_CROSS_CHAIN_OK=1`): at most $2 a send; Send All (F32) needs
  its own yes (`GLOW_CROSS_CHAIN_SEND_ALL_OK=1`).

Money moved into or out of the wallets outside the tests (funding, sweeps) is
only ever done when the tester asks for it.

### By hand

What no run can do, for the tester, in their own browser or wallet (payment sites
refuse a test browser):

- A real MoonPay purchase, €20 (MoonPay's minimum in Europe), once with USD
  mode on and once off.
- Being paid dollars from another chain (F27), with `npm run mainnet:receive-usd`.

### Where coverage stops, and why

One row per feature. **Covered here** is what runs automatically; **stops at**
is the first thing that does not, and why. A gap is a named row rather than a
silence.

| Feature | Covered here | Stops at | Why |
|---|---|---|---|
| Paying over Lightning | Everything between two Glow wallets: amounts, fees, errors, interruptions, money conserved. On mainnet, also paying a Lightning address beyond the pair (C47) | Paying a wallet outside Spark: never on mainnet (2026-10-12), and regtest has no wallet outside Spark to pay | C47 pays the tester's own address (`GLOW_OWN_LN_ADDRESS`, on Spark), 5 sats, mainnet only. |
| Bitcoin on-chain | Deposits, claims, refunds and on-chain sends (group D): on mainnet four real transactions between A and B, each at the slowest, cheapest delivery, its fee read first and capped (a send at the day's fee plus a tenth, never above 2 500; 500 a claim); on regtest from the faucet | Instant and Expedited delivery on mainnet | The tester ruled fast delivery out on mainnet, about 3% plus 100 sats, except D20's deposits at Glow's default limit, up to 500 sats each. Otherwise its prices are read, never paid. |
| Holding a balance in USD | The pill, the direction it names, the disclaimer and the fee it states (E1, E2, E7); converting there and back, for real (E3–E6, mainnet, paid); a conversion that fails, said in the switch and under the balance (E10, E11, mainnet, the provider blocked in the browser) | A refunded conversion; a failed switch back to bitcoin | The balance moves into USDB, a token that exists only on mainnet. |
| Receiving dollars cross-chain | On mainnet: the amount, both coins, every network, a real deposit address, the exact-in uplift (F7 to F13) | Money actually arriving | Needs a counterparty to send real USDT or USDC. |
| Sending dollars cross-chain | The field, the presets, Send All, address validation, the quote, and backing out (F15 to F26); Glow's words where it is switched off (F29, regtest); real sends of $2 in USDC and USDT, and Send All, to the tester's own Ethereum address, followed until they arrive (F30 to F32, mainnet, only on their yes for the run) | A failed cross-chain send in the list | `crossChainConfig` is attached on mainnet only; the SDK rejects it elsewhere. A failure can't be forced without money in flight. |
| Buying bitcoin | The providers page in Settings (H9); Buy offering MoonPay and Cash App, MoonPay's dollar amount, its $20 floor and where the purchase arrives, reaching MoonPay and coming back (H14, H15, H16, H24 to H26, mainnet); Cash App refusing a bad amount and giving a link for a good one (H22, H23, mainnet) | Completing a purchase | MoonPay's flow, not Glow's. |
| Lightning addresses and LNURL | Resolving one, on any network (C20). On mainnet: the wallet's own address, on breez.cash (B18), also on a device whose saved settings still hold breez.tips (B31), being paid at it and at its old breez.tips name, each payment naming the address it came in on (B19), paying one and saving it as a contact (C64–C67); a Cash App $cashtag in Send, as a contact and paid (C73–C77). Withdraw links: the range, a link no sat fits, a service that refuses or never pays (B24–B26), and a real withdrawal on mainnet (B27) | LNURL servers of other kinds | Withdraw links come from LNbits' public demo server; what it cannot be made to do is played in the browser. Other kinds need an outside service. |
| Unilateral exit and Recover Funds | On regtest: everything up to the exit fee (I1 to I16); the whole exit, on a wallet of its own, through to the money coming back (I17 to I24); no Recoverable Funds row on a normal wallet (I25); restoring the exit data with the operators unreachable (I35); an exit Glow could not check on-chain, on a passkey wallet, updated with a tap (I36, I37) or carrying on by itself once the chain answers again (I38). On the local setup: Recover Funds (I26 to I34) | Anything on mainnet; the "Your exit needs an update" card | Not tested on mainnet at all (2026-10-27). Recover Funds needs a leaf the operators' watchtower moved on-chain, which only our own operators can be made to do. On regtest the exit's chain lookups are redirected to Spark's regtest explorer (the deployed build points them at the user's own machine), and the one lookup that explorer lacks is answered from the others. |
| Payment details | Lightning and on-chain payments, all their fields | The cross-chain fields | Needs a cross-chain payment to have landed. |
| Safari | The WebKit engine, which catches layout and script differences | iOS behaviour itself | Not the same thing as a real iPhone. Keep testing yours by hand. |
| Passkeys | Everything, in Chrome; on the phone, with real Google passkeys and the tester at the phone | Passkeys in Safari | Only Chromium can simulate an authenticator; WebKit has no equivalent, so those tests skip there. |
| Languages | The device's language followed: German, Arabic right to left, Traditional and Simplified Chinese by the device's region, English for a language Glow lacks (A51); the Language page in Settings (H42); currency names in the language picked (H48); amounts left to right in Arabic (G15); the dollar sign after the amount in German (G17) and before it in Arabic (G18); the side menu on the right in Arabic (H51); ₿ kept in front of its amount in a message in Arabic (C95); the support page in the language in use (H52); translation feedback, offered, sent to a played service, sent as an explanation alone, and refused (H43 to H46) | What each language says; feedback really reaching the team; the exit's screens in Arabic | The suite reads Glow in English, and the exit runs on a wallet of its own, in English. Glow's translations are machine drafts the team corrects through that feedback, which posts to the team's Slack. |
| Fonts | Glow's fonts in its code, every place that styles text (the morning font check); Glow's own fonts loaded on every screen a test opens, and its font for the riyal and dirham signs (H49) | The font a device picks for Arabic, Hebrew, Hindi, Japanese, Korean, Thai and both Chinese | Glow ships no font for those; each device uses its own. The check covers what Glow asks for, not what a device draws. |

### The short version

Everything listed runs automatically somewhere, on mainnet wherever it can.
The flows that need no money run there on every full run; the paying ones when
a run is given a budget, and on regtest when it is not. Sending and receiving
USDT/USDC across chains stays manual, in every place. The phone runs the same
list in the Glow Android app, as far as its Phone column says.

---

## How every screen is judged

Beyond "does it do the right thing", each screen is checked for four kinds of
visual wrongness, in both browsers.

**Fits and works**
- Nothing cut off at the right edge, page never scrolls sideways
- Buttons on screen and not covered by something else
- Text not clipped, truncated mid-word, or overlapping
- Tappable things at least 44x44 on the phone
- Nothing under the notch, address bar, or off the bottom

**Right colours**
- **No red anywhere**. Glow deliberately uses amber for warnings and
  errors, so any red on screen is a bug by definition. One exception: I12's
  message (Roy, 2026-11-04: a negative flow, not important).

**Right type**
- Text renders in Plus Jakarta Sans and JetBrains Mono, never a fallback
- Text meets a 4.5:1 contrast ratio (reported, not enforced: it is a property
  of the design system rather than of one screen)

**Lined up**
- Buttons in a row share a top edge and a height

No reference screenshots. A design change should not turn the suite red.

### Fonts in Glow's code

Every morning a script compares the fonts in Glow's latest code with a
reference list the tester approved. No screens and no AI: it reads the code, so it
costs no tokens and covers every screen, including the ones no test opens.
The phone app is built from the same code, so its fonts are covered too.

What the list holds:
- The font files Glow loads, and the three fonts: Plus Jakarta Sans (Latin
  letters), Manrope (Cyrillic and Greek) and JetBrains Mono (amounts,
  addresses and invoices).
- Every place in the code that styles text, with its font, weight and size,
  and the rule for each kind of text (amounts, titles, buttons, addresses).

What it reports, naming the place and what changed:
- A font file, a font or a place that changed. Example: "Amounts in the
  payments list: JetBrains Mono became Plus Jakarta Sans".
- A new place that breaks the rule for its kind. Example: "A new button in
  Send uses JetBrains Mono; buttons use Plus Jakarta Sans". A new place that
  follows its rule passes.
- A style never seen before, once, for the tester to approve or flag.

It runs in the morning run after the local flows (`scripts/font-check.mjs check`),
and its finding goes on the canvas like any other, as one line. The list in use
(`docs/font-reference.json`) was taken from glow-web 007b91e on 2026-11-26,
once the fonts were fixed (#581): 6 font files, 370 places in 87 components.
When the team changes a font on purpose, the tester approves it and the list is taken
again (`node scripts/font-check.mjs record`). A morning with no changes brings
the list up to date by itself: new places that passed their kind's style join
it, so a later change to one of them is caught too.

---

## The nine groups

Every flow belongs to one of nine groups, and its ID starts with the group's
letter (2026-10-13). A new feature goes into one of these; a tenth group
is added only when the tester asks for one.

| | Group | Flows |
|---|---|---|
| A | Getting in and staying signed in | 51 |
| B | Receiving bitcoin | 31 |
| C | Sending bitcoin | 96 |
| D | On-chain deposits and refunds | 21 |
| E | Stable balance | 11 |
| F | Cross-chain USDC/USDT | 32 |
| G | Balance and payment history | 18 |
| H | Settings, buying bitcoin, error messages | 53 |
| I | Unilateral exit | 38 |

A flow can be one test or several cases of the same check (C2 is four bad
destinations). Developer-mode flows carry `DEV-` and run only with
`npm run qa:dev`. Those that move no money run on mainnet first, like any
other (DEV-H27 to DEV-H33, DEV-H35 to DEV-H38 and DEV-H53; 2026-11-02); DEV-C80
runs on mainnet first like any paying flow. The passkey ones (DEV-A30 to DEV-A40) and DEV-H34, which
changes the wallet's Lightning address, stay on regtest.

---

## A. Getting in and staying signed in

The one group whose tests open, create or restore a wallet of their own, or log
out. Every other group borrows a wallet that is already open and only goes back
to its home screen between tests (see Wallets that stay open). A new test that
has to open a wallet belongs here.

There are two first runs, and both are real: a passkey device never sees a
recovery phrase, and a device without one gets the twelve words.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| A1 | Opens Glow for the first time | Sees the Glow name, a way to start, a way to restore | mainnet + regtest | mainnet + regtest |
| A2 | Get Started on a device **with** passkeys | Goes straight to a working wallet, no phrase shown *(Chrome only)* | mainnet + regtest | **mainnet only** (with the tester: a real passkey. A new phone wallet always starts on mainnet. Google offers the passkey already on the phone; a new one only once that sheet is closed: Create Passkey) |
| A3 | Get Started on a device **without** passkeys, confirms the 12 words | Gets 12 words, told to write them down, continues only after confirming; the new wallet reads zero and says there are no payments yet | mainnet + regtest | **mainnet only** (a new phone wallet always starts on mainnet; the 12 words reached by cancelling the passkey prompt: Continue with Recovery Phrase) |
| A4 | Taps Copy on the phrase screen | All 12 words on the clipboard *(Chrome only)* | mainnet + regtest | mainnet + regtest (checked by pasting into Send) |
| A5 | A passkey that cannot be used (no PRF) | "Passkey Not Supported", offered another provider and the recovery phrase *(Chrome only)* | mainnet + regtest | — (needs a simulated passkey) |
| A6 | Creates a wallet with a recovery phrase, on the web | Warned that the web is less safe, and told plainly what is at stake | mainnet + regtest | — (the warning is web only) |
| A7 | Refreshes on the recovery-phrase screen | No wallet is created | mainnet + regtest | mainnet + regtest (closes and reopens the app) |
| A8 | Restores with their phrase | The same wallet comes back, not a new empty one | regtest only (a new mainnet wallet leaves a Lightning address on breez.cash; A2 and A3 make the mainnet ones) | mainnet + regtest (phone wallet A, from its stored words) |
| A9 | Restores a wallet | The same warning | mainnet + regtest | — (the warning is web only) |
| A10 | Enters too few words | Told it must be 12 or 24 words | mainnet + regtest | mainnet + regtest |
| A11 | Enters 12 words that aren't real phrase words | Told the phrase is invalid | mainnet + regtest | mainnet + regtest |
| A12 | Enters 12 real words in the wrong order | Told the phrase is invalid. A typo must not silently open an empty wallet. | mainnet + regtest | mainnet + regtest |
| A13 | Changes their mind, goes back | Back at the start, nothing created | mainnet + regtest | mainnet + regtest |
| A14 | Opens restore with nothing typed | Restore stays unavailable until something is entered | mainnet + regtest | mainnet + regtest |
| A15 | Restores with a 24-word phrase | Accepted, not just 12 | mainnet + regtest | mainnet + regtest |
| A16 | Restores with 11 words, 13 words, and nothing but spaces | 11 and 13: told it must be 12 or 24 words; spaces: Restore stays off. Three tests | mainnet + regtest | mainnet + regtest |
| A17 | Pastes a phrase with its numbering still attached | "Invalid recovery phrase…"; no wallet opens | mainnet + regtest | mainnet + regtest |
| A18 | Pastes one with stray spacing and capitals | The same wallet comes back | mainnet + regtest | mainnet + regtest |
| A19 | Refreshes | Still signed in | mainnet + regtest | mainnet + regtest (closes and reopens the app) |
| A20 | Leaves and returns | Still signed in | mainnet + regtest | mainnet + regtest (switches to another app and back) |
| A21 | Signs in with a passkey | The same wallet *(Chrome only)* | regtest only (a new mainnet wallet leaves a Lightning address on breez.cash; A2 and A3 make the mainnet ones) | regtest only (with the tester: a real passkey) |
| A22 | Opens a second tab | Same balance, same history | mainnet + regtest, paid | — (no tabs in the app) |
| A23 | Logs out in one tab with another open | The other signs out too | mainnet + regtest | — (no tabs in the app) |
| A24 | Looks up their phrase in Settings | The same 12 words the wallet was made with | regtest only (a new mainnet wallet leaves a Lightning address on breez.cash; A2 and A3 make the mainnet ones) | mainnet + regtest (phone wallet A, checked against its stored words, never shown) |
| A25 | Taps Logout | Warned it erases the wallet from this device | mainnet + regtest | mainnet + regtest |
| A26 | Cancels | Still signed in | mainnet + regtest | mainnet + regtest |
| A27 | Confirms | Gone, and a reload does not bring it back | mainnet + regtest | mainnet + regtest (reopening does not bring it back; phone wallet A restored after) |
| A28 | Cancels the passkey prompt | "Sign-in cancelled. Please try again.", with Retry, Continue with Recovery Phrase and Go Back; no wallet *(Chrome only)* | mainnet + regtest | mainnet + regtest (the phone's words: "Sign-in cancelled. Pick your passkey to continue, or create a new one.", with Continue with Recovery Phrase, Try Again and Create Passkey) |
| A29 | Restores with a valid 18-word phrase | Told it must be 12 or 24 words; nothing opens | mainnet + regtest | mainnet + regtest |
| DEV-A30 | Opens passkey management | Sees the passkey, its provider, when it was last used | regtest only (developer mode) | regtest only (with the tester: a test passkey wallet; the phone shows the passkey and when it signed in, no provider) |
| DEV-A31 | Hides a passkey | Stays hidden after a reload | regtest only (developer mode) | — (the phone's passkey page has one card and no Hide) |
| DEV-A32 | Adds a second label | Both are listed | regtest only (developer mode) | regtest only (with the tester: a test passkey wallet) |
| DEV-A33 | Switches to it | A different wallet, with its own balance | regtest only (developer mode) | regtest only (with the tester: a test passkey wallet) |
| DEV-A34 | Switches back | The first wallet, intact | regtest only (developer mode) | regtest only (with the tester: a test passkey wallet) |
| DEV-A35 | Adds a label that exists | Refused, never silently overwritten | regtest only (developer mode) | regtest only (with the tester: a test passkey wallet) |
| DEV-A36 | Opens Local State | All four actions are offered | regtest only (developer mode) | regtest only |
| DEV-A37 | Starts any of the four | Asked first, with a way out *(4 tests)* | regtest only (developer mode) | regtest only |
| DEV-A38 | Cancels any of the four | Nothing happens at all *(4 tests)* | regtest only (developer mode) | regtest only |
| DEV-A39 | Confirms Forget history | Told it happened | regtest only (developer mode) | regtest only |
| DEV-A40 | Confirms Wipe tracked passkeys | "Tracked passkeys wiped" | regtest only (developer mode) | regtest only (with the tester: it needs a passkey sign-in first) |
| A41 | Creates a PIN and repeats it wrong | Told the two don't match; no PIN is set | — | mainnet + regtest |
| A42 | Creates a PIN and repeats it right | The lock is on: Lock Screen offers the auto-lock time and fingerprint unlock | — | mainnet + regtest |
| A43 | With auto-lock at Immediately, leaves Glow and comes back | Asked for the PIN; a wrong one is refused, the right one opens the wallet | — | mainnet + regtest |
| A44 | With auto-lock at 30 seconds, comes back after 10 seconds, then after 40 | After 10: straight in. After 40: asked for the PIN | — | mainnet + regtest |
| A45 | Enters wrong PINs until Glow makes them wait | The first wait, 30 seconds, and told so; nothing is accepted until it ends; then the right PIN opens the wallet | — | mainnet + regtest |
| A46 | Turns fingerprint unlock on, closes and reopens Glow, touches the sensor | The fingerprint prompt, then the wallet | — | mainnet + regtest (with the tester) |
| A47 | Cancels the fingerprint prompt | Asked for the PIN instead; it opens the wallet | — | mainnet + regtest (with the tester) |
| A48 | With auto-lock at 30 seconds, removes the PIN, leaves Glow untouched for 40 seconds, then closes and reopens it | Glow never asks for a PIN: not after the 40 seconds, not on reopening; Lock Screen offers Create PIN again | — | mainnet + regtest |
| A49 | Opens the 12 words in Settings, takes a screenshot, then opens recent apps | The screenshot is black, and Glow's preview there is hidden. The screenshot is deleted at once, never kept | — | mainnet + regtest |
| A50 | Updates Glow: a new build over the one installed, or an older build put on first (the app uninstalled, the wallet brought back, a PIN set) and then updated | The same wallet and the same PIN | — | **mainnet only** (on each new build; the way back asked each time: the stored words, or a test passkey wallet with the tester) |
| A51 | Opens Glow for the first time on a device set to German; separately, to Arabic; separately, to Chinese of Taiwan; separately, to Chinese of China; separately, to a language Glow doesn't ship (Icelandic) | German: the first screen in German ("Loslegen", "Aus Sicherung wiederherstellen"). Arabic: in Arabic, the page laid out right to left. Chinese of Taiwan: in Traditional Chinese. Chinese of China: in Simplified Chinese. Icelandic: in English. Five tests | mainnet + regtest | — (needs the phone's own language changed) |

A27 and A8 go together: the logout warning is only honest if the data really
is erased (A27), and only safe if the phrase really does bring it back (A8).

Passkeys are Chrome only on the laptop: a passkey device can only be
simulated there. On the phone they are real (The phone).

A41 to A50 are the phone app's own: the PIN, fingerprint unlock, the 12
words kept off screenshots, and an update.

A51 opens Glow in a browser set to another language: Glow reads its words in
the device's language and falls back to English for one it doesn't ship. A
Chinese device names its region, and Glow picks the Chinese it reads:
Traditional for Taiwan, Hong Kong and Macau, Simplified for the rest. Every
other test's browser is set to English. Of the auto-lock times only
Immediately and the first timer are tested, and of the waits after wrong PINs
only the first (2026-11-02): the longer ones only take longer.

Two developer probes with no ID make a new wallet each, so they live here
too: what the operator says about fronting a deposit, and handing over a
wallet with a deposit in the mempool to be claimed by hand. Both are regtest
only, on faucet coins.

**Developer mode** (`DEV-`, run with `npm run qa:dev`): DEV-A30 to DEV-A35 are
the passkey hub and labels. Labels are separate wallets behind one passkey,
which makes switching the dangerous part: landing on the wrong one would show
someone a balance that is not theirs, or none of their own. DEV-A36 to DEV-A40
are Passkey Local State: four one-way destructive actions, each of which must
warn, and each Cancel must really cancel. A confirmation that acts anyway is
worse than none, because it is trusted.

---

## B. Receiving bitcoin

Invoices, addresses and a Lightning address, and being paid. Most of these only
ask for an invoice or an address, so they borrow the shared empty wallet; the
ones that are paid borrow the funded pair, so the money stays in the pair.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| B1 | Taps Receive | Offered Lightning and Bitcoin | mainnet + regtest | mainnet + regtest |
| B2 | Asks for an invoice for a set amount | Invoice for exactly that amount, on the right network | mainnet + regtest | mainnet + regtest |
| B3 | Uses a preset amount | The field fills with it | mainnet + regtest | mainnet + regtest |
| B4 | Tries to make an invoice with no amount | Cannot, until an amount is entered | mainnet + regtest | mainnet + regtest |
| B5 | Asks for a Bitcoin address | On the right network | mainnet + regtest | mainnet + regtest |
| B6 | Copies an address | The whole value is copied (Safari blocks reading the clipboard, so there it checks what Glow handed to it) | mainnet + regtest | mainnet + regtest (checked by pasting into Send) |
| B7 | Asks for two invoices | Two different invoices, never the same twice | mainnet + regtest | mainnet + regtest |
| B8 | Switches Lightning / Bitcoin | Both stay reachable | mainnet + regtest | mainnet + regtest |
| B9 | Is paid while the app is open | Balance rises, payment appears, no refresh | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| B10 | Is paid | The wallet is usable again afterwards | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| B11 | Taps the Lightning / Bitcoin switch | The other one shows: the switch never says the opposite of what is on screen | mainnet + regtest | mainnet + regtest |
| B12 | Sees the receive presets | Three round amounts, the nearest to $10, $50 and $200 at the dollar rate; the balance plays no part | mainnet + regtest | mainnet + regtest |
| B13 | Taps Generate Invoice rapidly | One invoice, not several | mainnet + regtest | mainnet + regtest |
| B14 | Generates an invoice while offline | "Failed to generate invoice…", and no invoice. Won't fix (#554): the raw error text after it | mainnet + regtest | mainnet + regtest |
| B15 | Asks for an invoice for zero, for letters, and for more than can be counted | Zero: Generate stays off. Letters: not taken, Generate off. The huge one: "Invalid amount", Generate off. Three tests | mainnet + regtest | mainnet + regtest |
| B16 | Types `10.5` into the sats amount | The point is ignored, by design (glow-web #518): the field shows 105 and the invoice asks for exactly that | mainnet + regtest | mainnet + regtest |
| B17 | Puts a 600-character description on an invoice | The invoice is made, nothing said against it | mainnet + regtest | mainnet + regtest |
| B18 | Looks at Receive on mainnet | Their Lightning address, on breez.cash, copied whole | **mainnet only** | **mainnet only** (checked by pasting into Send) |
| B19 | Is paid at their Lightning address; separately, at the same name on breez.tips, where addresses were before | The full amount arrives, both times, and the payment's details name the address it was paid at. Two tests | **mainnet only, paid** (5 sats each) | **mainnet only, paid** (B pays the phone's address) |
| B20 | Creates an invoice | The tabs give way to the header arrow, so a stray tap can't throw the invoice away; the arrow goes back (#497) | mainnet + regtest | mainnet + regtest |
| B21 | Shows the wallet in Vietnamese dong, switches the amount to ₫ and types 1 | No invoice: 1 dong is under 1 sat (dollars can't do it: one cent is about 9 sats). Ends back on dollars | mainnet + regtest | mainnet + regtest |
| B22 | Picks a Lightning address name already taken (the tester's own) | "This username is not available"; the address doesn't change (#422) | **mainnet only** | **mainnet only** |
| B23 | Types capitals, dots, spaces or symbols into the name | Only a–z and 0–9 are kept; an empty name can't be saved; never saved | **mainnet only** | **mainnet only** |
| B24 | Opens a withdraw link and types below, then above, its range | Told the limit; Receive stays off | mainnet + regtest (LNbits demo link, empty wallet) | mainnet + regtest |
| B25 | Opens a withdraw link no whole sat fits | Told the link has no amount this wallet can receive | mainnet + regtest (played service) | — (needs a played service) |
| B26 | The withdraw service never pays, then refuses | "did not arrive in time" (played service), then "Withdraw failed…" (LNbits, empty wallet); the balance doesn't move | mainnet + regtest | mainnet + regtest (LNbits refusing only; the played half needs the laptop) |
| B27 | Withdraws from a link | The amount arrives in full: 4 sats in Chrome, then all LNbits can pay out in Safari | **mainnet only, paid** (wallet A tops the suite's LNbits wallet back up to 30 sats, at most 30 a run) | **mainnet only, paid** |
| B28 | Opens a withdraw link (`lnurlw:`) from another app | The withdraw screen with the link's range; nothing withdrawn | — | mainnet + regtest (LNbits demo link, empty wallet, as B24) |
| B29 | With dollars and euros chosen, taps the unit beside the invoice amount until it is back on ₿, then makes an invoice for 5 euros | The unit steps ₿, $, €, ₿; the euro invoice is at the euro's rate, not the dollar's | mainnet + regtest | mainnet + regtest |
| B30 | Shows the wallet in yen alone, switches the invoice amount to ¥ and makes an invoice for 2 000 | The invoice shows the amount asked as "¥2 000": the thousands set apart by a space, as in sats, no comma. Ends back on dollars | mainnet + regtest | mainnet + regtest |
| B31 | Opens Glow on a device whose saved settings still hold breez.tips as the address's domain (developer Settings saved it there before addresses moved to breez.cash), then looks at Receive | Their Lightning address on breez.cash, with nothing to do on their side | **mainnet only** | — (needs Glow's saved settings written by hand) |

**Withdraw links (B24–B27)** come from LNbits' public demo server, demo.lnbits.com
(2026-10-15), from two wallets the suite opens there once and keeps in
`.qa-lnbits.json`. The empty one is never paid into, so its links can be
looked up and always refuse to pay. The other is the only place outside A, B
and the tester's own that money goes: wallet A pays it, at most 30 sats a run, and
withdraws from it. LNbits holds back 20 sats on every payout plus a 5% service
fee, so about 20 sats stay there between runs and are lost when the demo is
wiped each month. If the server is down those tests skip and the report says
so; it also says what the LNbits wallet holds at the end of a run.

**B2 and B5 are the highest risk here.** An address for the wrong network is
money sent somewhere it can never be recovered from, and it looks perfectly
normal on screen.

---

## C. Sending bitcoin

Paying out: entering a destination, choosing an amount, the fee, confirming,
and contacts. The validation half runs on the empty wallet, which is the
point: the app has to stop a payment it cannot fund before anything
irreversible.

Send All is the riskiest action in the wallet: it empties it, and the amount
has to leave exactly enough for the fee. The quick amounts are not fixed
buttons; they scale to what the wallet can spend.

Interruptions (C59 to C63): a double tap, a dropped connection, a refresh,
walking away. Money must not be created or destroyed by any of it.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| C1 | Taps Send | Can paste, scan, or pick a contact | mainnet + regtest | mainnet + regtest |
| C2 | Pastes nonsense (plain text, bad invoice, bad address, 5 000 characters) | Each is told "Invalid payment destination" within 30 seconds, and the flow does not advance | mainnet + regtest | mainnet + regtest |
| C3 | Leaves the destination blank | Cannot continue | mainnet + regtest | mainnet + regtest |
| C4 | Corrects a rejected destination | Can fix it in place without reopening Send | mainnet + regtest | mainnet + regtest |
| C5 | Opens the scanner with no camera | Told so, offered to pick an image | mainnet + regtest | — (the phone has a camera: C88, C89) |
| C6 | Picks the wallet's own receive QR image from the gallery in the scanner | Send opens on that address, asking how much | mainnet + regtest | mainnet + regtest |
| C7 | Picks an image with no QR code | "No QR code found in image" | mainnet + regtest | mainnet + regtest |
| C8 | Pastes an invoice with stray whitespace | Still understood | mainnet + regtest, paid | mainnet + regtest, paid |
| C9 | Pastes a `lightning:` link | Shown who and how much, no error | mainnet + regtest, paid | mainnet + regtest, paid |
| C10 | Types its own invoice with one character changed, or cut short | "Invalid payment destination". Two tests | mainnet + regtest | mainnet + regtest |
| C11 | Types an expired invoice; separately, a `bitcoin:` link carrying its own address and that invoice | "This invoice has expired. Ask the recipient for a new one." on the first screen, with no amount or confirm step, and the link's address is not paid instead. Two tests | **mainnet only** (the Lightning standard's example invoice, from 2017; payable to nobody) | **mainnet only** |
| C12 | Types its own invoice in capitals, or in capitals with LIGHTNING: in front | Understood: shown who and how much. Two tests | mainnet + regtest | mainnet + regtest |
| C13 | Types its own Bitcoin address with one character changed, or in mixed case | "Invalid payment destination". Two tests | mainnet + regtest | mainnet + regtest |
| C14 | Types its own Bitcoin address in all capitals | Asked how much | mainnet + regtest | mainnet + regtest |
| C15 | Types a Silent Payment address (sp1…) | "Invalid payment destination", not taken for a Spark address (#510) | mainnet + regtest | mainnet + regtest |
| C16 | Types a `bitcoin:` link to its own address with letters, a minus, zero, or over 21 million for its amount | Letters, minus: "Invalid payment destination". Zero: asked how much. Over 21 million: Send unavailable. Four tests | mainnet + regtest | mainnet + regtest |
| C17 | Pastes a `bitcoin:` link carrying an amount | Goes straight on to the delivery speeds, with no Continue in between; never sent | mainnet + regtest, paid (spends nothing) | mainnet + regtest, paid |
| C18 | Types the tester's own bc1q address | Asked how much; never sent | **mainnet only** (`GLOW_OWN_BTC_BC1Q`) | **mainnet only** |
| C19 | Uses a lightning address that cannot be reached | Says so | mainnet + regtest, paid | mainnet + regtest, paid |
| C20 | Uses a real Lightning address | Its amount screen opens | mainnet + regtest, paid (on mainnet, wallet B's own address; on regtest a public one, looked up only) | mainnet + regtest, paid |
| C21 | Pastes the same address as a raw LNURL | Its amount screen opens | mainnet + regtest, paid (as C20) | mainnet + regtest, paid |
| C22 | Types a Lightning address with no name, no domain, two @, no dot in the domain, or a space | "Invalid payment destination". Five tests | mainnet + regtest | mainnet + regtest |
| C23 | Types a made-up name @breez.cash, the same @breez.tips, and a name at a site with no Lightning service (breez.technology) | "Invalid payment destination". Three tests | mainnet + regtest | mainnet + regtest |
| C24 | Types an LNURL with a bad checksum, cut short, or pointing to an unencrypted http:// address | "Invalid payment destination". Three tests | mainnet + regtest | mainnet + regtest |
| C25 | Types a correctly built LNURL pointing to breez.technology, which is no Lightning service | "Invalid payment destination" | mainnet + regtest | mainnet + regtest |
| C26 | Uses the C20 address in capitals; separately, with lightning: in front | Capitals: its amount screen opens. lightning: in front: "Invalid payment destination". Two tests | mainnet + regtest, paid (as C20) | mainnet + regtest, paid |
| C27 | The Lightning address service answers with an error, or with something that is not an answer | "Failed to prepare LNURL Pay…", no Send (played service). Two tests | mainnet + regtest, paid (spends nothing) | — (needs a played service) |
| C28 | The service allows 100–200 sats; they type 50, then 500 | "Amount must be at least ₿100" / "at most ₿200" (played service). Two tests | mainnet + regtest, paid (spends nothing) | — (needs a played service) |
| C29 | The service hands back an invoice for one sat more than asked | Refused before Send: "Invoice amount is different than the user chosen amount" (played service; the invoice is B's, never paid) | mainnet + regtest, paid (spends nothing) | — (needs a played service) |
| C30 | Types 15 characters where the service allows a 10-character comment | The field stops at 10, "10/10" (played service) | mainnet + regtest | — (needs a played service) |
| C31 | Enters a Stacker News login code with its key taken out | "This login code is not valid. Refresh the site for a new one." (#504); nothing is signed | mainnet + regtest (a fresh code from stacker.news; skipped if it is down) | mainnet + regtest |
| C32 | The site refuses the login; separately, Cancel on a fresh code | The site's reason is shown and Log In stays offered; Cancel sends the site nothing (played service). Two tests | mainnet + regtest | — (needs a played service) |
| C33 | The site accepts the login | "… confirmed it's you." (played service) | mainnet + regtest | — (needs a played service) |
| C34 | Opens a glow-app.co link carrying B's invoice (`?pay=`) | Send opens straight on its confirm step, who and how much, with no Continue in between; Send is ready and not tapped | mainnet + regtest, paid (spends nothing) | — (a glow-app.co link opens the browser, not the app: C86) |
| C35 | Opens a link carrying nonsense | "Invalid payment destination"; the link is wiped, so a reload doesn't bring it back | mainnet + regtest | — (as C34: C87) |
| C36 | Tries to send with an empty wallet | Told there aren't enough funds, Send unavailable | mainnet + regtest, paid | **mainnet only** (while phone wallet A is empty) |
| C37 | Pastes a Bitcoin address | Asked for an amount, shown the fee and the wait | mainnet + regtest, paid | mainnet + regtest, paid |
| C38 | Pastes an invoice with no amount (made fresh by the paid wallet through the Breez SDK), types 5 sats, sends | Asked how much (empty amount, the invoice shown), and the 5 sats arrive in the paid wallet | mainnet + regtest, paid (5 sats to B; needs `BREEZ_API_KEY`) | mainnet + regtest, paid |
| C39 | Confirms a payment | It leaves one wallet and lands in the other | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| C40 | Pays an invoice twice | The second time Send is offered as usual; tapping it ends in "Payment Failed" with "This invoice has already been paid.", and neither balance moves | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| C41 | Picks a delivery speed when paying a Bitcoin address (Lightning has no speeds) | The cost changes with the choice | mainnet + regtest, paid | mainnet + regtest, paid |
| C42 | Reads the fee breakdown | Amount + fee = total | mainnet + regtest, paid | mainnet + regtest, paid |
| C43 | A payment cannot be made | Refused, money not deducted | mainnet + regtest, paid | mainnet + regtest, paid |
| C44 | Pays its own invoice (Prefer Spark off, as every normal user) | "Payment Sent!"; the amount comes straight back, only the fee is gone | mainnet + regtest, paid (on mainnet at most 5 sats in fee) | mainnet + regtest, paid |
| C45 | Scans a QR carrying both an invoice and an address | Paid over Lightning, not on-chain (#419) | mainnet + regtest, paid | mainnet + regtest, paid |
| C46 | Steps back inside a sheet | The back action is the header arrow, not a half-width button beside the main one (#420) | mainnet + regtest, paid | mainnet + regtest, paid |
| C47 | Pays a Lightning address beyond the pair | The payment arrives, for a fee of at most 5 sats | **mainnet only, paid** (5 sats out, to the tester's own address) | **mainnet only, paid** |
| C48 | Goes all the way to the Send button, then closes the sheet | Nothing leaves A, nothing reaches B | mainnet + regtest, paid (on mainnet A and B, spends nothing) | mainnet + regtest, paid |
| C49 | Types zero, a negative, letters, a decimal as the amount | Zero: Continue off. Minus dropped: 1000. Letters not taken: Continue off. Point dropped: 125. Four tests | mainnet + regtest, paid | mainnet + regtest, paid |
| C50 | Sees the quick amounts | At most three, ascending, all within 98% of the balance | mainnet + regtest, paid | mainnet + regtest, paid |
| C51 | Taps one | The field fills with exactly that | mainnet + regtest, paid | mainnet + regtest, paid |
| C52 | Has more money | Is offered larger amounts than a poorer wallet | mainnet + regtest, paid | mainnet + regtest, paid |
| C53 | Pays a Lightning address that takes only 1 500 to 2 500 sats | The quick amounts stay inside its limits (played service: looked up, never paid) | mainnet + regtest, paid (spends nothing) | — (needs a played service) |
| C54 | Has no balance | Send All is not offered at all | mainnet + regtest, paid | **mainnet only** (while phone wallet A is empty) |
| C55 | Taps Send All | An amount the wallet can actually pay, leaving room for the fee | mainnet + regtest, paid | mainnet + regtest, paid |
| C56 | Types more than they have | "Amount exceeds available balance", Continue off | mainnet + regtest, paid | mainnet + regtest, paid |
| C57 | Types the whole balance by hand, not Send All, to a Bitcoin address | "Insufficient funds" once the fee is added; Send off | mainnet + regtest, paid (spends nothing) | mainnet + regtest, paid |
| C58 | Types 100 sats to a Bitcoin address | Refused on the amount step, below the minimum, before any fee | mainnet + regtest, paid (spends nothing) | mainnet + regtest, paid |
| C59 | Double-taps Send | Paid exactly once | mainnet + regtest, paid (5 sats to B, budgeted as two) | mainnet + regtest, paid |
| C60 | Drops the connection mid-payment | The balance stays honest | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| C61 | Refreshes mid-payment | The money is not lost | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid (closes and reopens the app mid-payment) |
| C62 | Walks away from Send | Nothing is sent | mainnet + regtest, paid | mainnet + regtest, paid |
| C63 | Closes the send sheet mid-flow and reopens it | Starts clean | mainnet + regtest, paid | mainnet + regtest, paid |
| C64 | Pays someone new at their Lightning address | Offered to remember them, by address | **mainnet only, paid** (5 sats) | **mainnet only, paid** |
| C65 | Saves the contact | It appears in Contacts | **mainnet only, paid** | **mainnet only, paid** |
| C66 | Sends to a saved contact | The contact is in place, by name and address, Continue ready | **mainnet only, paid** | **mainnet only, paid** |
| C67 | Opens the offer, then cancels | Nothing saved | **mainnet only, paid** | **mainnet only, paid** |
| C68 | Adds a contact by hand, renames it, deletes it | Each change is there after leaving the list and coming back (played address) | mainnet + regtest | mainnet + regtest (at hello@getalby.com, a real public address, saved and never paid: the phone can't play one) |
| C69 | Adds a contact by hand (Send → Contacts → Add) with no name, no address, a Bitcoin address, or a broken Lightning address | "Name is required" / "Address is required" / "Invalid Lightning address format" (both); nothing saved. Four tests, one per case | mainnet + regtest | mainnet + regtest |
| C70 | Adds a contact by hand with a well-formed made-up address (`glowqanobody…@breez.cash`, new each run) | Looked up on Save: "Lightning address not found"; nothing saved | mainnet + regtest | mainnet + regtest |
| C71 | Pastes a regtest or testnet address into Send | "That is a regtest address. Enter a mainnet Bitcoin address." (a testnet address is named "signet": testnet and signet share the tb1 prefix); the amount step is not reached. Two tests | **mainnet only** | **mainnet only** |
| C72 | Pastes a mainnet address into Send | "That is a mainnet address. Enter a regtest Bitcoin address."; the amount step is not reached | regtest only (about regtest itself) | regtest only |
| C73 | Types a Cash App $cashtag (`$cashapp`, Cash App's own) into Send | The amount screen of its Lightning address, named "Pay to $cashapp"; nothing paid | **mainnet only** | **mainnet only** |
| C74 | Adds a contact by hand with a $cashtag (`$cashapp`) as its address | Listed by the cashtag, `$cashapp`, not the address it resolves to; deleted after | **mainnet only** | **mainnet only** |
| C75 | Adds a contact by hand with a $cashtag nobody has (`$glowqanobody…`, new each run) | "Cashtag not found"; nothing saved | **mainnet only** | **mainnet only** |
| C76 | Pays `$cashapp` 3 sats | The confirm step's "To" names `$cashapp`, not cashapp@cash.app; paid; the list and the details say "Pay to $cashapp", the details also give cashapp@cash.app | **mainnet only, paid** (wallet A; 3 sats to Cash App plus the fee, at most 8 sats: the second exception to the safety lock) | **mainnet only, paid** |
| C77 | Opens Send | The field lists what it takes: "lnbc... / bc1... / spark1... / user@domain.com / $cashtag / contact / USDC or USDT address" | **mainnet only** | **mainnet only** |
| C78 | Pastes a login code from a very long domain | The whole domain shows on screen, not cut off, never smaller than the line under it; nothing signed (played site) | mainnet + regtest | — (needs a played site) |
| C79 | Has an invoice from the paid wallet that lives 90 seconds, and lets it expire while typing the amount; separately, with an amount, on the confirm step before Send | "This invoice has expired. Ask the recipient for a new one.": back on the first screen; on Send, "Payment Failed" with it. Neither balance moves. Two tests | mainnet + regtest, paid (spends nothing; the paid wallet makes the invoice through the Breez SDK, needs `BREEZ_API_KEY`; should the check fail, 5 sats go to it) | mainnet + regtest, paid (on the confirm step Glow goes back to the first screen by itself with the expired message, before Send can be tapped) |
| DEV-C80 | Turns Prefer Spark on, then pays its own invoice | Refused: "Self payment not allowed"; the balance doesn't move; Prefer Spark turned back off | mainnet + regtest, paid (`npm run qa:dev`; on mainnet wallet A, spends nothing: refused before money moves) | mainnet + regtest, paid |
| C81 | Opens a `lightning:` link from another app, Glow closed | Glow opens on Send with B's invoice: who and how much; nothing paid | — | **mainnet only** (a closed Glow starts on mainnet) |
| C82 | The same with Glow open | The same, on the network Glow is on | — | mainnet + regtest (Send's confirm step for the invoice; Send not tapped) |
| C83 | Opens a `bitcoin:` link to B's address carrying an amount | Send on that address and amount; never sent | — | mainnet + regtest (the delivery speeds for that address and amount; never sent) |
| C84 | Opens an `lnurlp:` link | The amount screen of that Lightning address; nothing paid | — | mainnet + regtest (as C20) |
| C85 | Opens a `keyauth:` link with a fresh Stacker News login code | The login screen, naming the site; nothing signed | — | mainnet + regtest (skipped if stacker.news is down) |
| C86 | Opens a `glow:` link carrying B's invoice | Send on it, as C82 | — | mainnet + regtest (Send's confirm step for the invoice; Send not tapped) |
| C87 | Opens a `glow:` link carrying nonsense | "Invalid payment destination" | — | mainnet + regtest |
| C88 | Opens the scanner for the first time | Android asks to allow the camera; allowed, the camera view opens | — | mainnet + regtest |
| C89 | Refuses the camera | "Camera not available" and "Camera access denied or not available"; picking an image is still offered | — | mainnet + regtest |
| C90 | Scans B's receive QR, shown on the laptop, with the camera | Send opens on it, asking how much | — | mainnet + regtest (with the tester, who holds the phone to the screen) |
| C91 | Presses Back on Send's amount step; separately, on Send's Contacts list | Each closes Send altogether, back on the wallet; Glow stays open. Not a bug (Roy, 2026-11-04: leave it) | — | mainnet + regtest |
| C92 | Types a `bitcoin:` link with its own address only in the part named for the network (`bitcoin:?bc=…`, on regtest `?bcrt=…`); separately, its address with that part left empty (`bitcoin:<address>?bc`) | The first: asked how much. The second: "Invalid payment destination". Two tests | mainnet + regtest | mainnet + regtest |
| C93 | On Send's confirm step for B's invoice, pulls the sheet up by its body, not its handle | The sheet follows the finger and stays up, Send in reach; it doesn't drop back (#573). Send not tapped | — | mainnet + regtest |
| C94 | Reaches the confirm step for B's invoice for 100 sats, the balance in dollars; separately, in euros alone; separately, with no currency chosen | Dollars: under the total in sats, the same total in dollars, "~$…", at the current rate. Euros: the same in euros, "~€…". No currency: no money line, the total in sats alone. Send not tapped. Three tests | mainnet + regtest, paid (spends nothing) | mainnet + regtest, paid |
| C95 | Sets Glow to Arabic in Settings, then types 50 sats for a Lightning address that takes only 100–200 | The refusal, in Arabic, keeps ₿ in front of its amount: on screen ₿, then 100, not 100₿ (played service). Ends back on English | mainnet + regtest, paid (spends nothing) | — (needs a played service, and where each character sits on screen) |
| C96 | With dollars and euros chosen and the balance shown in euros, reaches Send's amount step for its own Bitcoin address and taps the unit beside the amount until it is back on ₿ | The unit steps ₿, €, $, ₿, from the currency the balance shows, and the field asks for the amount in EUR, then USD, then sats; nothing sent. Ends back on dollars | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid |

Contacts (C64 to C67) are mainnet only. Glow offers to save a contact only
after paying a Lightning address that is not one already, once Send is closed,
so A pays B's address. Contacts follow the wallet from run to run, so each test
forgets B first and last.

C95 sets Glow to Arabic in Settings and ends by picking English again, on
screen.

$cashtags (C73 to C77) are mainnet only: Glow turns them on there alone, as
Cash App is mainnet only. They use Cash App's own `$cashapp`, so no
stranger's account is typed. Only C76 pays, from wallet A: 3 sats to
`$cashapp`, on Erdem's suggestion; the rest run on the empty wallet.

C47 pays the tester's own address, a Spark wallet. Paying a wallet outside Spark is
never done on mainnet (2026-10-12).

Links from other apps and the camera (C81 to C90) are the phone app's own,
and so is C93: pulling a sheet up by its body is an Android touch, which a
mouse on the laptop can't make. A
link that opens a closed Glow starts it on mainnet, so on regtest a link is
opened only while Glow is already there; nothing is paid from a link. C91, G14
and H39 are Android's Back button: on Send it closes the whole sheet, elsewhere
it closes what is open one step at a time, and only with nothing open does it
put Glow in the background.

---

## D. On-chain deposits and refunds

Bitcoin arriving and leaving on-chain: deposits, what the claim sheet says,
claiming, refusing, refunding, and on-chain sends.

On mainnet D1 to D20 share real transactions, the on-chain run: A sends B
3 000 and 3 001 sats; B holds both at a claim limit of zero, approves the
first (D10), rejects the second (D12) and, after the refusals of D14 to D17,
refunds it to A (D18). D6 reads both delivery prices and taps neither. D19 is
B sending everything back to A, and D20 is A's money coming back, credited by
itself at Glow's default limit. Every send and the refund go at the slowest,
cheapest delivery unless the tester picks another for the run (`GLOW_ONCHAIN_SPEED`).

On regtest it is the same run, in the same order, on the regtest pair and
faucet coins (2026-10-18); the flows that need a deposit still confirming
stay on mainnet, because a regtest deposit shows up already confirmed.

A deposit takes one of two paths, and they are mutually exclusive:

- **The fee is under the user's limit.** Glow claims it quietly: the balance
  rises and the payment appears, and nothing is asked.
- **The fee is over the limit.** Glow tries, the user's own setting refuses it,
  and the deposit is held for approval. That is when the approval panel
  appears.

So the green message and the approval panel can never be seen together for the
same deposit. The panel exists *because* the automatic claim was stopped.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| D1 | Sends bitcoin to a Bitcoin address, opens the payment | Its details show the address it went to; while in flight the send carries the pending dot, gone once the network has confirmed it. Two tests: the dot going is checked after D7, three blocks on | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D2 | Is sent bitcoin on-chain | The deposit appears before the network confirms it (#438): on mainnet mempool.space still has it unconfirmed; on regtest it shows within 70 seconds, before a block | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D3 | Looks at the deposit while it confirms | It shows "Confirming" (#433), under the "Pending Confirmation" heading | **mainnet only**, in the on-chain run (regtest deposits show up already confirmed) | **mainnet only**, in the on-chain run |
| D4 | Opens the confirming deposit, with Lightspark's price answer held back 4 seconds | "Checking delivery options" with the Claim button below; when the two speeds land, Claim hasn't moved. No early delivery offered fails it (the screen shrinks) | **mainnet only**, in the on-chain run (regtest deposits show up already confirmed) | — (needs Lightspark's answer held back in the browser) |
| D5 | Reads the two speeds | "Standard delivery" names its wait, the early one "Arrives in seconds" or "Unlocks in …", each with its fee (#408, #444). Skipped when no early delivery is offered | **mainnet only**, in the on-chain run (regtest deposits show up already confirmed) | **mainnet only**, in the on-chain run |
| D6 | Compares the two speeds, tapping neither | Early delivery costs more than Standard. Skipped when none is offered | **mainnet only**, in the on-chain run (regtest deposits show up already confirmed) | **mainnet only**, in the on-chain run |
| D7 | Has the claim fee limit at 0 and receives a deposit | It is held: "Tap to claim", the balance unchanged, under the "Pending Approval" heading | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D8 | Opens the held deposit | Its amount, its transaction ID and "Tap to claim" | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D9 | Opens the approval screen | The amount, the network fee and "You receive", Approve ready; Glow shows its red "Failed to Claim Deposits", "1 deposit could not be claimed" | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D10 | Taps Approve | Claimed: the balance rises by the amount minus the fee | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D11 | Opens the claimed deposit | Its transaction ID, and no invoice | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D12 | Taps Reject on a held deposit | Nothing claimed, the balance unchanged, "Get Refund" offered | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D13 | Opens "Get Refund" | The rejected deposit is listed | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D14 | Refunds to an invalid address | "That is not an on-chain Bitcoin address"; nothing sent | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D15 | Refunds to its own Lightning invoice, then to a Lightning address | "That is not an on-chain Bitcoin address" both times; nothing sent. Two tests | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D16 | Refunds to a Bitcoin address with one character changed | "That is not an on-chain Bitcoin address"; nothing sent | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D17 | Refunds to an address from another network | "That is a regtest address. Enter a mainnet Bitcoin address." (on regtest, the mainnet one); nothing sent | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D18 | Refunds to a valid address | "Refund Sent!" with a transaction ID | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid) |
| D19 | Sends everything to a Bitcoin address, Chrome to Safari and back (on mainnet, B to A only) | The wallet is emptied and the other receives it, minus fees, never more | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run) | mainnet + regtest (on mainnet: on-chain, paid; the phone to B and back, on mainnet B to the phone only) |
| D20 | Leaves the claim limit at Glow's default (500 sats) and receives a deposit | It claims itself, early or Standard, whichever Lightspark offers within the limit; nothing reports a failure, and no toast announces it. Skipped when the network's fees make every held deposit unclaimable: a claim over 500 sats, or less than dust left after it | mainnet + regtest (on mainnet: on-chain, paid, in the on-chain run: the refund and Send All coming back to A, up to 500 sats a deposit) | mainnet + regtest (on mainnet: on-chain, paid) |
| D21 | Has never rejected a deposit | No "Get Refund" anywhere | mainnet + regtest | mainnet + regtest (only while phone wallet A has never rejected a deposit there) |

D9 is the positive outcome of the approval panel and D12 its negative. The
fee limit decides which way a deposit goes: held (D9, the red message) or
claimed by itself (D20, no message).


---

## E. Stable balance

The pill beside the balance converts the wallet between bitcoin and a
USD-pegged token. Real money moves and a fee is charged, so the user has to be
told first.

**If E3 or E6 fails, the whole run stops there** (2026-10-19). Wallet A
may be half-converted or left in dollars, and every test after it reads A's
balance in sats. Nothing else starts, the report covers what ran up to that
point, and a desktop notice says why. The tester puts A right by hand; until then the
plan refuses mainnet ("wallet A is held in dollars"). A conversion skipped
because its fee was over the cap converted nothing, so the run goes on.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| E1 | Taps the pill the first time, taps Enable, cancels, taps it again | First the "Stable Balance" explanation with Enable and Cancel; then "Convert to USD" with "Conversion fee: ₿ …", in sats, above Confirm; the second tap goes straight to the fee; nothing moves | **mainnet only, paid** (regtest has no USD token: after Enable it says "Couldn't estimate fee") | **mainnet only, paid** |
| E2 | Backs out | The balance is untouched | mainnet + regtest, paid | mainnet + regtest, paid |
| E3 | Converts to USD | The wallet holds dollars, and a new conversion is listed, done (its pending moment is noted when seen: on mainnet it can finish within a second) | **mainnet only, paid** (fee capped at 400 sats) | **mainnet only, paid** |
| E4 | In USD, is paid 5 sats by B (the amount switched to ₿ first) | The 5 sats stay bitcoin: "₿ … change" under the balance, at least 5, and the dollar amount unchanged | **mainnet only, paid** (5 sats from B to A, within the pair) | **mainnet only, paid** |
| E5 | Opens the conversion's own line (found by name, not as the newest) and taps "Conversion Details" | "Initial Amount" in ₿ and "Converted Amount" in $ | **mainnet only, paid** | **mainnet only, paid** |
| E6 | Converts back | The wallet holds bitcoin again: the sats come back, not only the switch | **mainnet only, paid** (fee capped at $0.50) | **mainnet only, paid** |
| E7 | Looks at the pill | It names which way it would convert | mainnet + regtest, paid | mainnet + regtest, paid |
| E8 | Taps the pill on the empty wallet | "Balance too low to convert: it will remain as change"; Cancel leaves it in bitcoin | **mainnet only** (regtest has no USD token) | **mainnet only** (while phone wallet A is empty) |
| E9 | Taps the pill on a wallet holding fewer sats than the conversion minimum (about $0.82, some 1 870 sats on 2026-12-16) | "Balance too low to convert: it will remain as change", no fee quoted; Cancel leaves it in bitcoin, the balance unchanged | **mainnet only** (wallet B while it holds 1–500 sats; skipped otherwise) | **mainnet only** (phone wallet A while it holds 1–500 sats; skipped otherwise) |
| E10 | Switches to USD while the conversion provider can't be reached | "Switched to USD, but your balance hasn't converted yet. Glow will retry automatically." with OK; then back to bitcoin, nothing converted | **mainnet only, paid** (wallet A holding at least the minimum, skipped when Glow says the balance is too low; spends nothing: the provider is blocked in the browser, so the conversion fails at its price, before anything is sent) | — (needs the provider blocked in the browser) |
| E11 | The same, then taps "Not converted" under the balance | "Balance to Convert": the amount, the next attempt, and "This amount hasn't converted to USD yet. Glow will retry automatically."; then back to bitcoin | **mainnet only, paid** (as E10) | — (as E10) |

E3 to E6 run in that order on wallet A. E3 carries the cost of both
conversions, so the plan never funds the first without the second. On
mainnet E1 to E6 run first in each paying project, before any payment, while
wallet A is idle: straight after a burst of payments a conversion can stall
(2026-10-27). E9 runs later, once B has received a few sats; B starts each run
near empty because D19 sends its on-chain money back to A at the end of the
run before.

---

## F. Cross-chain USDC/USDT

Dollars arriving from, and leaving to, another chain.

**Receiving (F1 to F14).** The USD tab on Receive. Someone pays in USDT or USDC
from a chain they already hold it on; Glow gives them a deposit address on that
chain and a provider bridges it in. Dollars work on mainnet only: Glow switches
them off elsewhere, so the steps past the amount are mainnet flows (the tester,
2026-10-19). Nothing here moves money: asking for a deposit address
reserves one with the provider, and the wallet stays empty.

**Sending (F15 to F26).** The USD side of Send, up to the quote. On mainnet the
addresses typed are the tester's own, and nothing is ever sent to them.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| F1 | Opens the USD tab, types 25, clears it | The amount field shows; Continue is off, on at 25, off again when cleared | mainnet + regtest | mainnet + regtest |
| F2 | Taps the dollar presets | They fill the amount | mainnet + regtest | mainnet + regtest |
| F3 | Continues to the coin step, goes back, then to bitcoin | Bitcoin still works: its address shows | **mainnet only** | **mainnet only** |
| F4 | Types 0, then (separately) letters | 0: Continue stays off. Letters: not taken, the field stays empty, Continue off. Two tests | mainnet + regtest | mainnet + regtest |
| F5 | Types a minus | Dropped as it is typed (#472) | mainnet + regtest | mainnet + regtest |
| F6 | Types `5,50` | Taken as 5.50 (#472) | mainnet + regtest | mainnet + regtest |
| F7 | Types 1.237, then 10.55 | Cents stop at two: 1.23 (the third decimal is never taken), 10.55 | **mainnet only** | **mainnet only** |
| F8 | Opens the coin step | USDC and USDT are both offered, and neither is chosen for the user | **mainnet only** | **mainnet only** |
| F9 | Opens the network step for each coin | Each lists its networks and names which coin they are for; Ethereum is among them | **mainnet only** | **mainnet only** |
| F10 | Picks USDC on Ethereum | A deposit address appears, with the coin, the chain and what will arrive | **mainnet only** | **mainnet only** |
| F11 | Reads the deposit figure against the amount typed | It is at least the amount asked for, and near it — the flow is exact-in, so the network's costs sit on top | **mainnet only** | **mainnet only** |
| F12 | Asks to receive USDC | Only networks the wallet can land are listed (#449, #452). Weak today: it asserts only that no row says it is unsupported | **mainnet only** | **mainnet only** |
| F13 | Reaches the deposit address | It has a back arrow, and back returns to the networks (#448) | **mainnet only** | **mainnet only** |
| F14 | Asks to receive $0.10, then (separately) $1,000,000, on USDC/Ethereum | "Amount too small for this route." / "Amount too large for this route."; no deposit address. Two tests | **mainnet only** | **mainnet only** |
| F15 | Reads the destination field | It says it takes dollar addresses | mainnet + regtest, paid | mainnet + regtest, paid |
| F16 | Pastes an Ethereum address | It reaches the dollar amount screen | mainnet + regtest, paid (on mainnet, the tester's own address: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F17 | Pastes a Solana address | It reaches the dollar amount screen | mainnet + regtest, paid (on mainnet, the tester's own address: `GLOW_OWN_USD_SOLANA`) | mainnet + regtest, paid |
| F18 | Taps each dollar preset offered (they follow the balance) | It fills the amount | mainnet + regtest, paid (on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F19 | Looks for Send All | Offered for dollars too | mainnet + regtest, paid (on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F20 | Sends $5 to an Ethereum address ($3 if A holds too little; the route minimum was under $1 on 2026-10-27) and continues | The quote: what arrives, the chain, the provider, the address and the fee, Send ready; never tapped | **mainnet only, paid** (spends nothing; wallet A holding at least $3.50, about 8 000 sats at the day's price; the tester's own address: `GLOW_OWN_USD_ETHEREUM`) | **mainnet only, paid** |
| F21 | Closes that quoted send | No money moved | **mainnet only, paid** (spends nothing; wallet A holding at least $3.50, about 8 000 sats at the day's price; the tester's own address: `GLOW_OWN_USD_ETHEREUM`) | **mainnet only, paid** |
| F22 | Enters zero dollars, then letters | Neither can go on | mainnet + regtest, paid (on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F23 | Types a minus sign | Dropped, rather than sending backwards | mainnet + regtest, paid (on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F24 | Types $1,000,000 to send | "Amount exceeds available balance", Continue off | mainnet + regtest, paid (spends nothing; on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F25 | Backs out of a dollar send | Nothing is started | mainnet + regtest, paid (on mainnet, the tester's own dollar addresses: `GLOW_OWN_USD_ETHEREUM`) | mainnet + regtest, paid |
| F26 | Sends dollars and the quote fails | Try Again spans the width, Change Amount sits under it (#447). Nothing is sent | **mainnet only, paid** (spends nothing; to the tester's own Ethereum address, `GLOW_OWN_USD_ETHEREUM`) | **mainnet only, paid** |
| F27 | Is paid dollars from another chain, then opens the payment | It lands as sats (or dollars in USD mode); the payment reads "USD Transfer" with the sent amount and coin, the network and a transaction ID | *manual*: the tester sends from their own wallet; `npm run mainnet:receive-usd -- USDT 5` shows wallet A's deposit address, waits for it to land and prints the payment | — (manual, on the laptop) |
| F28 | Sends $0.10 to an Ethereum address | "This amount is too small for the available routes. Try sending a larger amount."; no quote. The route minimum moves with the fee on Ethereum ($0.50 refused, $1 quoted on 2026-10-27) | **mainnet only, paid** (spends nothing; to the tester's own Ethereum address, `GLOW_OWN_USD_ETHEREUM`) | **mainnet only, paid** |
| F29 | Asks for dollars, then (separately) sends dollars, where cross-chain is switched off | "USD payments are disabled", in Glow's words, not the SDK's; no route or quote. Two tests | regtest only (about cross-chain being off, as it is everywhere but mainnet) | regtest only |
| F30 | Sends $2 in USDC to their own Ethereum address | Glow says it went; within 30 minutes the address holds at least the quote's "Receiving" more (read from a public Ethereum node); once there, its details still give the Conversion ID, which support traces it by | **mainnet only, paid**, only on the tester's yes for the run (`GLOW_CROSS_CHAIN_OK=1`); once, in Chrome; to their own Ethereum address, at most $2 plus a fee under $0.50, set aside at the day's bitcoin price; a higher fee skips it | **mainnet only, paid**, only on the tester's yes for the run |
| F31 | The same in USDT | As F30 | as F30 | as F30 |
| F32 | Sends everything as USDT with Send All to their own Ethereum address (one coin is enough: Send All works the same for both) | Glow says it went; the wallet holds nothing; it arrives as in F30 | **mainnet only, paid**, only on the tester's own yes for Send All (`GLOW_CROSS_CHAIN_SEND_ALL_OK=1` as well); empties wallet A | **mainnet only, paid**, only on the tester's own yes for Send All |

F27 stays manual: it needs a real USDT or USDC payment to have landed.

### What these found

The networks USDC can arrive on, as listed by the app: Arbitrum, Arc,
Avalanche, Base, BNB Smart Chain, Ethereum, Hypercore, Hyperevm, Monad,
Optimism, Polygon, Solana and Tempo.

A $25 request asks the sender for **$25.16** and says the wallet will receive
**~₿30 721** — so this route settles in bitcoin, not in a dollar token, and the
uplift covers the network's own costs. The route is carried by **Flashnet**.

### Still by hand, and why

Anything past the address needs someone to actually send (F27): the tester, from
their own wallet, with `npm run mainnet:receive-usd -- <USDT|USDC> <dollars>`,
which shows the address on wallet A's screen, prints it whole, waits for the
money and prints how the payment reads. The address is new on every request,
so an old one is never reused. What lands can differ from the figure shown:
the sender sets the amount in their own wallet, and Glow credits what arrives
(a technical limit, not a bug); bitcoin deposits are exact.

The coin rows carry no test id and no button role — they are `<div onClick>`
addressed by their visible text; the network rows are buttons named by their
network, with no test id. So these tests break if the wording changes. Worth a
test id if the flow is going to be covered long term.

---

## G. Balance and payment history

What the wallet shows: the balance, in the currencies chosen, and the payments,
each of which says what it was afterwards.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| G1 | Reloads wallet A, which has history | The syncing label gives way to the balance label, and the payment list fills in | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid (closes and reopens the app) |
| G2 | A wallet with history | Newest first, each showing its amount | mainnet + regtest, paid | mainnet + regtest, paid |
| G3 | Opens a payment | Sees what happened | mainnet + regtest, paid | mainnet + regtest, paid |
| G4 | Scrolls a long list | The balance stays reachable | mainnet + regtest, paid | mainnet + regtest, paid |
| G5 | A large balance | Grouped and readable, no commas | mainnet + regtest, paid | mainnet + regtest, paid |
| G6 | Taps the amount under the balance | Cycles through the chosen currencies and back round | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid |
| G7 | Reorders them | The first chosen is the one shown first | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid |
| G8 | Pulls down on the payments list | It refreshes | mainnet + regtest | mainnet + regtest |
| G9 | Pulls down while the network is cut off | The spinner still lets go | mainnet + regtest | mainnet + regtest |
| G10 | Opens a Lightning payment they sent, whose description has emojis ("Lunch with Ana 🍝☕") | The description exactly, emojis included; amount, fee, date, invoice, preimage | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| G11 | Opens a Lightning payment received, whose description has emojis ("Refund from Ana 💸✅") | The description they were given, exactly, emojis included | mainnet + regtest, paid (5 sats to B) | mainnet + regtest, paid |
| G12 | Opens any payment | Amount, date and a title, always — and no network row on a payment that is not cross-chain | mainnet + regtest, paid | mainnet + regtest, paid |
| G13 | Has many payments | Every row says how much | mainnet + regtest, paid | mainnet + regtest, paid |
| G14 | Presses Back on a payment's details | The details close; the list is where it was | — | mainnet + regtest |
| G15 | Sets Glow to Arabic in Settings, then looks at the payments list | The page lays out right to left, and each amount still reads left to right: the sign, ₿, then the digits. Ends back on English | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | — (needs where each character sits on screen) |
| G16 | Shows the wallet in yen alone | The amount under the balance is whole yen: the sign and the digits, no point and no decimals. Ends back on dollars | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid |
| G17 | Sets Glow to German in Settings, opens Glow again, looks at the amount under the balance | The dollar sign comes after the amount, with a space, as German writes it: "0.90 $" (the digits keep their point). Ends back on English | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | mainnet + regtest, paid |
| G18 | Sets Glow to Arabic in Settings, opens Glow again, looks at the amount under the balance | The dollar sign comes first, on the left of the amount, as Arabic readers expect: "$0.90" (the digits keep their point). Ends back on English | mainnet + regtest, paid (on mainnet wallet A, spends nothing) | — (needs where each character sits on screen) |

G15, G17 and G18 set Glow to another language in Settings (Arabic, German) and
end by picking English again, on screen.

The **pill** beside the balance and the **amount** under it are different
controls. The amount cycles the display (G6, G7); the pill converts the wallet,
which is group E.

The confirm screen deliberately does not carry the description: payment details
is where it lives, and where someone goes to remember what a payment was for.
Only two rows are on every payment: **Amount** and **Date & Time**, plus the
sheet's title. Fee is behind `!dest && feeDisplay`, so a cross-chain payment
has none. Network and the external Transaction ID render only inside the
cross-chain branches.

---

## H. Settings, buying bitcoin, error messages

Settings, Buy, and what the app says when something goes wrong. Every settings
test borrows the shared empty wallet; what it changes is put back when it hands
the wallet on.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| H1 | Opens Settings | Backup, Display (Fiat Currencies marked with the sign of the currency in use, $; Buy Bitcoin with ₿; Language among its rows, naming the one in use), Automatic Claims, Diagnostics, Account | mainnet + regtest | mainnet + regtest |
| H2 | Reorders currencies | The new order sticks | mainnet + regtest | mainnet + regtest |
| H3 | Deselects every currency | The balance still works | mainnet + regtest | mainnet + regtest |
| H4 | Changes the claim fee limit | Kept after saving | mainnet + regtest | mainnet + regtest |
| H5 | Switches fee limit type | Each offers its own input | mainnet + regtest | mainnet + regtest |
| H6 | Downloads logs | Gets a file | mainnet + regtest | mainnet + regtest (Android's share menu, with the log file) |
| H7 | Looks for the version | Finds it | mainnet + regtest | mainnet + regtest |
| H8 | Opens the deletion guide | It opens | mainnet + regtest | mainnet + regtest |
| H9 | Opens Settings → Buy Bitcoin | MoonPay and Cash App are listed, both switched on; Cash App is marked "Mainnet only" off mainnet | mainnet + regtest | mainnet + regtest |
| H10 | Chooses several currencies | All of them stay chosen | mainnet + regtest | mainnet + regtest |
| H11 | Is a normal user | Never sees the developer rows, and the version does not say "dev"; Unilateral Exit is offered all the same | mainnet + regtest | mainnet + regtest |
| H12 | Cancels the share sheet when exporting logs | That is the end of it: no second sheet, no download (#455) | mainnet + regtest | mainnet + regtest |
| H13 | Puts a negative and letters into the fee limit | Neither is kept: Save stays dead while the value is not a limit | mainnet + regtest | mainnet + regtest |
| H14 | Taps Buy | A choice of MoonPay and Cash App | **mainnet only** | **mainnet only** |
| H15 | Picks MoonPay, taps $50, Continue | Lands on moonpay.com, and nowhere else | **mainnet only** | **mainnet only** |
| H16 | Backs out | Nothing started | **mainnet only** | **mainnet only** |
| H17 | Loses connection | Told they are offline, balance does not change on its own | mainnet + regtest | mainnet + regtest |
| H18 | Reconnects | The warning clears without a refresh | mainnet + regtest | mainnet + regtest |
| H19 | Opens Glow with the browser's storage blocked | Glow's crash screen shows "Could not open Glow", not hidden under the loading screen, and its Error row opens to the error with a Copy button | mainnet + regtest | — (no browser storage to block in the app) |
| H20 | Copies something | A toast appears and goes away on its own | mainnet + regtest | mainnet + regtest |
| H21 | Opens Receive, Send and Settings | The browser blocks nothing under Glow's security rules | mainnet + regtest | — (needs the browser's console) |
| H22 | Puts zero, then letters, into the Cash App amount | Continue stays off; the field says it counts in sats | **mainnet only** | **mainnet only** |
| H23 | Enters a Cash App amount and taps Continue | A Cash App link and QR appear, its invoice a Flashnet order's (a swap), not the wallet's own; the balance does not move | **mainnet only** | — (opens the Cash App app, not available in the tester's region) |
| H24 | Picks MoonPay | Asked for an amount in dollars ("Enter amount in USD"), with $50, $100 and $200, and "Arrives as bitcoin within minutes. MoonPay shows its fees at checkout." | **mainnet only** | **mainnet only** |
| H25 | Enters $10 for MoonPay and taps Continue | "Amount must be at least $20"; MoonPay does not open | **mainnet only** | **mainnet only** |
| H26 | In USD mode, picks MoonPay | "Arrives in your USD balance within minutes. MoonPay shows its fees at checkout." | **mainnet only** (the empty wallet switched to USD with nothing to convert, and back) | **mainnet only** |
| DEV-H27 | Taps the version twice | A countdown says how many taps remain. Won't fix (#556): half of it under the Save Changes bar | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H28 | Taps it five times | Developer mode is on, the rows appear | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H29 | Reloads afterwards | Still on: a deliberate choice is remembered | mainnet + regtest (developer mode) | mainnet + regtest (closes and reopens the app) |
| DEV-H30 | Taps five more times | Off again, the rows go. Won't fix (#555): after a network switch it comes back on when Settings reopens | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H31 | Taps slowly, with a pause | The count resets, nothing is switched on by accident | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H32 | Visits with `?dev=true`, then without | Works on the visit, deliberately forgotten after: a shared link must not leave these on for good | mainnet + regtest (developer mode) | — (no address bar in the app) |
| DEV-H33 | Changes the sync interval | Kept after saving | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H34 | Sets a custom LNURL domain | Kept after saving, then cleared so the wallet's Lightning address works again | regtest only (developer mode) | regtest only |
| DEV-H35 | Exports the database | Gets a file | mainnet + regtest (developer mode) | mainnet + regtest (Android's share menu, with the file) |
| DEV-H36 | Looks at the network switch | It agrees with the network in use. Being told the wrong one is how someone sends real money by mistake. | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H37 | Flips Prefer Spark | It holds what it is set to | mainnet + regtest (developer mode) | mainnet + regtest |
| DEV-H38 | Opens the fee-limit types | "Network + leeway" is offered here and never to a normal user | mainnet + regtest (developer mode) | mainnet + regtest |
| H39 | Presses Back on the home screen with nothing open, then reopens Glow | Glow goes to the background, not closed: it comes back on the wallet without loading again | — | mainnet + regtest |
| H40 | Selects a label on Send's amount step, then the address beside it (a double click; on the phone a long press) | The label can't be selected; the address can, whole | mainnet + regtest | mainnet + regtest |
| H41 | Taps the scan button and closes the scanner | Its corners go back as they were, not left lit | — | mainnet + regtest |
| H42 | Opens Settings → Language (under Display), picks Deutsch, goes back; then English | A page of Glow's languages, English chosen, none marked "(unreviewed)"; Deutsch turns Glow German at once (the page reads "Sprache", Settings "Einstellungen"), English turns it back | mainnet + regtest | mainnet + regtest |
| H43 | Holds the Settings title for two seconds, in English; separately, in German, and taps the chip that comes up | English: nothing comes up. German: "Translation Feedback" (in German) opens on the text held: shown as the current translation, and below it already in the suggested translation field, its Send off until that wording is changed; closed, nothing is sent. Two tests | mainnet + regtest (every feedback caught in the browser) | mainnet + regtest (a long press; closed before Send) |
| H44 | In German, types a better wording for the Settings title and taps Send | The feedback goes out once, with the language, the text held, its key and the wording typed; the sheet closes | mainnet + regtest (the feedback service played in the browser: nothing reaches the team) | — (needs a played service) |
| H45 | The same, with the feedback service unreachable | The sheet stays open, the wording kept, Send ready to try again | mainnet + regtest (the feedback service refused in the browser) | — (needs the service refused in the browser) |
| H46 | In German, leaves the wording as it is, types why it should change under "Explanation" (in German) and taps Send | The feedback goes out once, with the wording unchanged and the explanation; the sheet closes | mainnet + regtest (the feedback service played in the browser: nothing reaches the team) | — (needs a played service) |
| H47 | Chooses euros alone, then opens Settings | The Fiat Currencies row is marked €, not $. Ends back on dollars | mainnet + regtest | mainnet + regtest |
| H48 | Sets Glow to German in Settings, then opens the currencies page ("Fiat-Währungen") | The currencies are named in German: the dollar is "US-Dollar", not "US Dollar". Ends back on English | mainnet + regtest | mainnet + regtest |
| H49 | Chooses Saudi riyals alone, then opens Settings; separately, UAE dirhams alone | The Fiat Currencies row is marked with the currency's official sign, drawn in Glow's own font for it, not with the currency code. Ends back on dollars. Two tests | mainnet + regtest (Saudi riyals on mainnet only: regtest's currency list has none) | mainnet + regtest (the sign on screen; Saudi riyals on mainnet only) |
| H50 | On the currencies page, drags the first chosen currency by its handle onto the last (in Chrome a touch, in Safari the mouse) | It lands last, and stays there after leaving the page and coming back. Ends back on dollars | mainnet + regtest | mainnet + regtest (a finger on the handle) |
| H51 | Sets Glow to Arabic in Settings, then opens the side menu | The menu sits on the right of the screen, not the left. Ends back on English | mainnet + regtest | mainnet + regtest |
| H52 | Taps Support at the foot of the side menu, in English; separately, with Glow set to German in Settings | English: Glow's support page, "Glow Support". German: the support page in German, "Glow-Support", its steps naming Settings as Glow does on screen, "Einstellungen". Ends back on English. Two tests | mainnet + regtest | mainnet + regtest |
| DEV-H53 | Flips Prefer Spark and saves, leaving Sync interval and Custom domain untouched | Reopened, Sync interval and Custom domain are still empty, Glow's defaults shown in them only as hints (on mainnet the domain hint is breez.cash): only what was changed is kept | mainnet + regtest (developer mode) | mainnet + regtest |

H41 is the phone's own: a tap on a touch screen used to leave the scanner's
corners lit, which a mouse on the laptop can't show.

**Language and translation feedback** (H42 to H46, H48, H51, H52). Language, a row
under Display in Settings, opens a page of Glow's languages for everyone;
developer mode widens it to languages not yet ready. In any language but
English, holding Glow's text for two seconds offers a "Translation Feedback"
chip, whose sheet shows that text as the current translation, starts the
suggested translation with it, to edit, has an Explanation field for why it
should change, and sends either or both to the team's Slack. No test lets one
reach the team: each feedback is caught in the browser, and answered there
(H44, H46) or refused (H43, H45). The currencies page follows the language
too: each currency is named in it (H48). In Arabic, read right to left, the
side menu opens on the right (H51). Support, at the foot of the side menu,
opens the support page in the language in use; in English it is the page the
app stores link to (H52). Each ends by picking English again, on screen.

The purchase itself is MoonPay's flow, not Glow's. Sending a user to the wrong
place is Glow's to get wrong, so that is where the test stops. CashApp is
correctly filtered out on anything but mainnet.

**Developer mode** (`DEV-`, run with `npm run qa:dev`): DEV-H27 to DEV-H32 turn
it on and off, DEV-H33 to DEV-H38 and DEV-H53 are the developer settings. Behind
`?dev=true` or five taps on the version row, so a failure there says nothing
about what users experience. That the rows stay hidden from a normal user is
H11, in the normal run.

---

## I. Unilateral exit

Leaving Spark without its operators, for the day Spark stops running.

The exit is in Settings for every user, developer mode or not, and these open
it as a user would. Someone opening this screen is
already having a bad day, so what it says before anything starts matters more
than usual.

**Not on mainnet**: the exit is not tested there at all (2026-10-27).
Every flow in this group runs on hosted regtest, except Recover Funds (I26 to
I34), which runs on the local setup.

**Recover Funds** (#515): funds outside the balance, a leaf the operators'
watchtower moved on-chain, shown as a "Recoverable Funds" row and sent to a
Bitcoin address, co-signed by the operators or with an exit fee. Only our own
operators can be made to move a leaf, so these are local only.

**On regtest** it is carried out, on a wallet of its own (below). The run pays
the exit fee from the faucet and stops before "Exit Spark" (I18). The tester is
asked; on their yes, `npm run exit:start` starts it (I19 to I21) and a timer on
this laptop follows it until the money is back (I24).

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| I1 | Opens it from Settings | Settings marks it as a last resort; the exit then gives the warning and the three things they need: fees from another wallet, a destination, days of waiting | regtest only (not tested on mainnet) | regtest only |
| I2 | Continues | Asked where the money should go, with paste and scan | regtest only (not tested on mainnet) | regtest only |
| I3 | Continues with nothing entered | Still asking. An exit with nowhere to send the money is the worst outcome on this screen. | regtest only (not tested on mainnet) | regtest only |
| I4 | Enters nonsense | "That is not an on-chain Bitcoin address"; the fee step is not reached | regtest only (not tested on mainnet) | regtest only |
| I5 | Enters a testnet address | "That is a signet address. Enter a regtest Bitcoin address." (testnet and signet share the tb1 prefix, so "testnet" is right too); the fee step is not reached | regtest only (not tested on mainnet) | regtest only |
| I6 | Enters a mainnet address | "That is a mainnet address. Enter a regtest Bitcoin address."; the fee step is not reached | regtest only (about regtest itself) | regtest only |
| I7 | Enters a real address on the empty wallet, chooses Slow, taps Get Quote | "Nothing here to exit", and nothing suggests an exit is under way | regtest only (not tested on mainnet) | — (needs an empty wallet; phone wallet A holds faucet coins on regtest) |
| I8 | Walks away mid-exit | An ordinary wallet, not a half-exited one | regtest only (not tested on mainnet) | regtest only |
| I9 | Opens Advanced on the exit's first screen, taps Save exit data | A backup file downloads, `<time>_glow_unilateral_exit_backup.zip`, holding the exit's data (`exit-state.json`) | regtest only (not tested on mainnet; the regtest pair, A in Chrome, B in Safari; nothing paid) | regtest only |
| I10 | Restores that same file | "Nothing new in that backup: Glow already holds it." | as I9 | as I9 |
| I11 | Restores it on another wallet, the empty one | "That backup belongs to a different recovery phrase." | as I9 | — (needs a second wallet on the phone) |
| I12 | Restores a file that is not a backup | "That file is not a Glow unilateral exit backup." Its red, and on the phone's running exit its place below the buttons (seen only after scrolling), are accepted (Roy, 2026-11-04: a negative flow, not important) | regtest only (not tested on mainnet; the empty wallet) | regtest only |
| I13 | Has money, enters the destination | Three fee rates, Slow, Medium and Fast, each in sat/vB | regtest only (not tested on mainnet; the exit wallet, its own address) | regtest only (phone wallet A) |
| I14 | Chooses Slow, taps Get Quote | "You'll receive", the balance, the sweep fee, the exit fee and the destination; a warning when part of the balance stays behind | as I13 | regtest only (phone wallet A) |
| I15 | Continues from the quote | "Send from another wallet" with the exit fee, the fee address and "Waiting for your payment". Then Cancel exit | as I13 | regtest only (phone wallet A) |
| I16 | Taps Copy beside the exit fee address | The clipboard holds the whole fee address. Then Cancel exit | as I13 | regtest only (phone wallet A; checked by pasting into Send) |
| I17 | Pays half the exit fee, from the faucet | "₿… received" under the fee, and the rest still asked for: at least what is left, less than the whole fee. Then Cancel exit; what was paid counts toward I18 | regtest only (the exit carried out) | regtest only (phone wallet A; the fee from the faucet) |
| I18 | Pays the exit fee, from the faucet | Once it confirms: "Exit fee received" and "Exit Spark", which is not tapped | regtest only (the exit carried out) | regtest only (phone wallet A; the fee from the faucet) |
| I19 | Taps Exit Spark, after the tester's yes | The progress screen: the amount on its way, days left, processed transactions, the status, and "You can close this. Open Glow regularly until the exit finishes." | regtest only, `npm run exit:start` | regtest only, on the tester's yes (holds phone wallet A on regtest for days) |
| I20 | Closes the sheet and comes back | The exit carries on: "Transactions in progress" in the list, the same exit on the progress screen (#434) | regtest only, `npm run exit:start` | regtest only, on the tester's yes (holds phone wallet A on regtest for days) |
| I21 | Opens Advanced on the running exit, taps Save exit data | A backup file downloads, holding the copy the exit was built from | regtest only, `npm run exit:start` | regtest only, on the tester's yes (holds phone wallet A on regtest for days) |
| I22 | On a running exit, taps Rebuild at a higher fee | Slow is offered above the rate the exit runs at | regtest only, a throwaway wallet (below) | regtest only, on the tester's yes (a throwaway wallet, then phone wallet A restored) |
| I23 | Takes Slow, Get Quote, Continue; when "The exit needs more", tops up from the faucet (again if the amount asked goes up) and taps nothing | Once the top-up confirms, the exit carries on by itself: the progress screen again, with no tap on Continue Exit, running at a higher rate than it started at | as I22 | regtest only, on the tester's yes (a throwaway wallet, then phone wallet A restored) |
| I24 | Waits it out | The exit listed as finished, its details adding up to what it received: Balance Exited, Exit Fee Paid, Network Fees and any Unspent Exit Fee, down to Received; the date, the recipient, the exit fee address and every transaction that paid it; those transactions confirmed on-chain; the money back in the wallet as a deposit | regtest only, the timer, two to four days | regtest only, on the tester's yes (the laptop timer opens the app; the phone stays on the cable) |
| I25 | Opens a wallet with nothing outside its balance (the empty wallet), developer mode off | No Recoverable Funds row and no Recovery group: the list says "No payments yet" | regtest only (not tested on mainnet) | — (needs a wallet with no payments) |
| I26 | Has a leaf the watchtower moves on-chain while their exit runs | It comes back inside the exit, co-signed, never as Recoverable Funds; with the operators down, nothing is dropped and the row keeps its amount until they return. Two tests | local only | — (local only: the app can't reach the local setup) |
| I27 | Has funds outside the balance | A "Recoverable Funds" row with the amount and "Tap to recover" under "Recovery", hidden beside a pending recovery; beside a running exit, under "Unilateral Exit", only the new funds and no "Tap to recover". Two tests | local only | — (local only: the app can't reach the local setup) |
| I28 | Recovers funds the operators co-sign | "Funds sent", landed after one block, the details adding up, also for a leaf put on-chain by its own transaction (SDK #1249). Operators down before the quote: "Nothing can be recovered right now", offered again once they are back; after it: "Could not recover the funds", Recover Funds tries again. The sheet closed during the build keeps the recovery. Six tests | local only | — (local only: the app can't reach the local setup) |
| I29 | Recovers funds that need an exit fee | It waits for the fee, then runs to the end. Reloaded, half paid ("Send ₿… more"), cancelled (the coins stay at the fee address); the indexer down at the start: "Nothing can be recovered right now", nothing sent; the watchtower winning midway: rebuilt with no card. Four tests | local only | — (local only: the app can't reach the local setup) |
| I30 | Has the exit fee already at the fee address | The same rate again opens on "Exit fee received", nothing to send; Recover Funds starts it | local only | — (local only: the app can't reach the local setup) |
| I31 | Recovers both kinds at once | The co-signed part goes out first, the rest waits for the exit fee; operators refusing to co-sign: Glow goes on with the exit-fee part; the sheet closed after the co-signed part: both rows listed. Two tests | local only | — (local only: the app can't reach the local setup) |
| I32 | Asks to recover when nothing, or not everything, can be | Funds the fee would eat are not offered; already recovered elsewhere: "Nothing left to recover"; at a high rate: "Some funds stay behind"; the indexer down at the quote: the usual review. Four tests | local only | — (local only: the app can't reach the local setup) |
| I33 | Speeds up a recovery held out of blocks | Rebuilt at a higher fee. Operators refusing: "Could not continue the recovery"; a rate that eats a leaf: "Nothing to rebuild right now"; the original confirming first closes the sheet. With an exit-fee part: "The recovery needs more" with its breakdown, "Network fees went up", and a top-up seen before it confirms ("Exit fee sent", "Waiting for a confirmation"), then it continues. Three tests | local only | — (local only: the app can't reach the local setup) |
| I34 | Has a refund the watchtower publishes while their exit runs | It counts as progress on the exit | local only | — (local only: the app can't reach the local setup) |
| I35 | Opens their wallet in a new browser while the operators can't be reached, restores the exit data | "Restored N leaves. You can start the exit." | regtest only (not tested on mainnet; the regtest pair, A in Chrome, B in Safari; the browser refuses the three operators; nothing paid) | — (needs the operators blocked in the browser) |
| I36 | On a passkey wallet, starts an exit while the chain can't say whether its outputs are spent | Its row reads "Update needed" / "Tap to update"; tapped, "Glow couldn't check part of your exit on-chain. Please update your unilateral exit to continue." and "Update & Continue Exit" | regtest only, a throwaway passkey wallet (Chrome; the browser refuses the chain's spend lookups from the exit's start until Glow asks for the update: once the chain answers, Glow settles such a step without one) | — (needs the chain's lookups refused in the browser) |
| I37 | Taps Update & Continue Exit, the passkey approving | The exit runs on, nothing left unchecked: its row reads "Transactions in progress" again | as I36, the chain's lookups let through just before the tap | — (needs the chain's lookups refused in the browser) |
| I38 | On a passkey wallet whose exit waits for the update, taps nothing while the chain answers again | The exit runs on by itself, nothing left unchecked: its row reads "Transactions in progress" again | regtest only, a second throwaway passkey wallet (Chrome; the chain's lookups refused as in I36 until "Update needed" shows, then let through) | — (needs the chain's lookups refused in the browser) |

### The exit wallet

An exit takes the whole balance and holds the wallet for days, so it can be
neither A nor B. It has a regtest wallet of its own, kept from run to run and
used for nothing else (`exit:regtest` in `.qa-wallet.json`), refilled from the
faucet when it holds under 20 000 sats. Its exit pays its own Bitcoin address,
so the money comes back to it. Glow keeps a running exit in the browser, not in
the wallet, so that browser's storage is kept as well, in `.qa-exit/`: lose it
and the exit cannot finish.

While an exit is still running, the next run's regtest exit flows skip, saying
so. An exit that was never started (the tester said no) is cancelled by the next run;
the fee it was paid stays at its address and counts toward the next exit.

The deployed build points Glow's regtest chain lookups at the user's own
machine, which its own security rules then refuse, so on glow-app.co a regtest
exit cannot read a fee rate. The exit wallet alone is opened with those rules
relaxed and the lookups sent to Spark's public regtest explorer, the one the
Breez SDK uses (`src/utils/regtestChain.ts`). Every other test keeps the rules
as they are; H21 checks that nothing breaks them.

The SDK follows a running exit by asking the explorer whether each output on
the exit's path is spent, and by what. Spark's regtest explorer has no such
lookup (mainnet's have it), so without help a regtest exit never sees its
first step confirm and stops there. For the exit wallet that one lookup is
answered from lookups the explorer does have, in the same file.

### Following the exit

Each step waits a timelock of 900 to 2 000 blocks; Spark's regtest mines one
about every 31 seconds, and nobody but Lightspark can change that. Glow sends
each step only while the wallet is open. So a systemd timer on this laptop
(`scripts/exit.mjs`, it survives a restart) looks every ten minutes and does
nothing until the next step is due; then it opens the wallet, which moves the
exit on, and checks the progress screen against the chain:

- processed transactions match what the chain has confirmed, and never go down;
  the total stays the same;
- days left match the blocks still to wait (Glow counts days at mainnet's ten
  minutes a block);
- the status matches what is happening ("Waiting for timelock", "Waiting for
  confirmations", "Sending …");
- the amount on its way stays the same;
- the exit's row in the list agrees with the progress screen.

Each visit writes one line to `.qa-exit/log.txt`. The tester gets a desktop notice
twice at most: when the exit has finished and its money is back (I24 passed),
and when something is wrong: a mismatch, a step due but not moving in two
visits, the exit paused and not recovering, or the wallet not opening. A
problem saves a screenshot in `.qa-exit/` and the timer keeps going. When the
exit finishes, the timer takes itself off.

```
npm run exit:start    after the tester's yes: Exit Spark, then the timer
npm run exit:status   the log, and when the next visit is
npm run exit:wait     until the exit lands or needs a look; Claude keeps it
                      running and tells the tester in the chat when it stops
npm run exit:check    one visit now
npm run exit:resume   the timer back on, should it ever be off
npm run exit:stop     the timer off
```

The DATA drive has to be open for a visit to run; until it is, the timer
waits.

### The throwaway wallet

Rebuild at a higher fee (I22, I23) needs an exit already started, and a
started exit cannot be cancelled. So each run makes a regtest wallet for it,
funds it from the faucet, starts its exit at Slow, rebuilds it, and never
opens it again (2026-10-19). Its phrase is not kept. I36 and I37 do the
same with a passkey wallet, and I38 with another one, made with Chrome's simulated passkey: Glow keeps no
copy of a web passkey wallet's phrase, so its exit rebuilds only on a tap.

Regtest fees never move from 1 sat/vB, the rate the exit starts at. A
rebuild has to pay more than the transactions it replaces, so Glow offers
rates above the exit's own whatever the network says (I22).

### What hosted regtest can't reach

Funds outside the balance appear only once the operators' watchtower moves a
leaf on-chain, which only our own operators can be made to do, so Recover
Funds runs on the local setup (I26 to I34). The exit fee seen before it
confirms is checked there too (I33): hosted regtest's faucet confirms in
seconds. Restoring the exit data with the operators unreachable needs no local
setup: on hosted regtest the browser refuses the operators (I35). Nor does an
exit over a step Glow could not check: the browser refuses the chain's spend
lookups from the exit's start until Glow asks for the update (I36 to I38). The "Your
exit needs an update" card can't be forced even locally, so it is under "Not
tested, and why".

### Where else an address is taken

| Surface | State |
|---|---|
| Send | Refuses, naming the network (#451). C71, C72. |
| Unilateral Exit | Refuses, naming the network (#451). I5, I6. |
| Get Refund | Same check. D17. |
| QR scanner | `WalletPage.tsx:244` | Parses, then hands the raw text to Send, so it inherits Send's behaviour. On the laptop no camera can be driven; the phone's own camera is C88 to C90. |
| Contacts | `ContactsSubView.tsx:78` | **Not affected.** `isValidLightningAddress` gates the form before the parse, so a bitcoin address of any network is refused on format. |

---

## Running it

```
npm run qa                    the whole list, mainnet first, paying from what wallet A holds
GLOW_BUDGET=3000 npm run qa   the same, losing at most 3 000 sats on mainnet; what does not fit runs on regtest
npm run qa:regtest            hosted regtest only
npm run qa:mainnet            mainnet only
npm run qa:chrome             regtest, Chrome only, without the pair tests
npm run qa:safari             regtest, Safari only, without the pair tests
npm run qa:pair               the regtest pair tests: A pays B, B pays A, then top up
npm run qa:dev                the developer-mode section, on its own
npm run qa:fast               headless, no pauses, for an unattended run
npm run mainnet:fund -- 15000 shows wallet A's Lightning address; the tester sends to it from their phone
npm run mainnet:wallets       what the mainnet wallets hold
npm run mainnet:sweep -- home after a run: A and B pay everything to the tester's Lightning address, B keeps about 100 sats
npm run mainnet:sweep -- keep after a run: B pays everything but about 100 sats to A, ready for the next run
npm run mainnet:sweep -- b 100 A pays B 100 sats, when B holds under 100 before a run
npm run where                 where each flow last ran
npm run report                the Playwright report (GLOW_PROJECT=safari-phone for one)
```

Every action pauses a second so a run can be watched. `GLOW_SLOWMO=2000` to
slow it further, `npm run qa:fast` to drop the pause and go headless.

Payments open **two windows side by side**, captioned Sending and Receiving. A
payment is one test with four named steps, because a send that leaves one
wallet and never arrives in the other has failed, and two separate tests could
not say so.

## Wallets that stay open

Only group A is about getting a wallet: creating, restoring, logging out. The
rest just need one on screen, so each worker keeps three open and lends them
out, already on the home screen. Between tests a borrowed wallet only goes back
to its home screen, the balance; it is never logged out of.

| A test asks for | It gets |
|---|---|
| `glow` | A blank page of its own; the test opens the site itself. Group A only, plus group D's regtest halves, which each need a faucet deposit in a clean wallet |
| `emptyWallet` | A shared wallet that never holds money |
| `fundedWallet` | The funded wallet in this test's browser |
| `fundedPeer` | The other funded wallet, open in the other browser |

**The funded pair is two wallets: A always lives in Chrome, B always in
Safari.** Every test that uses them is tagged `@pair` and runs twice, one test
at a time: in `pair-chrome` A pays B, in `pair-safari` B pays A. So both
browsers send and both receive, no throwaway receiver is opened, and the money
ends where it started. Amounts are small, mostly 1 000 sats.

The two are never evened out by paying each other. A wallet that has run low
(under 5 000 sats) gets 100 000 sats from the faucet instead, at three points:

- before a test is handed it;
- after D19, which sends everything from A to B and back, leaving B empty;
- once at the end of a run (`pair-top-up`).

The faucet caps one deposit at 50 000 sats, so a top-up arrives as two. A brand
new wallet is the other side only when a test needs one that remembers nothing.

After each test the shared wallet goes back to the home screen. Anything still
open is closed, and if the screen is still not clear, the page reloads, which
keeps the wallet. A failed test throws its shared wallet away, with a screenshot,
a trace and Glow's own logs attached, so the next test starts clean.

What a test changes is put back when it hands the wallet on. The currencies,
the claim fee limit, developer mode and an exit's saved plan are read when the
wallet is lent and written back when it returns, then the page reloads; on
mainnet that is also what keeps A and B at a claim limit of zero. Every test
that changes the currencies (B21, B29, B30, C94, C96, G6, G7, G16, H2, H3, H10, H47,
H49, H50) also ends by choosing dollars alone again in Settings, on screen
(2026-10-15). Tests that
walk the dollar receive flow reload the page first, because Glow keeps that
flow's step in memory on purpose, and the exit wallet's own visits load it
with `?dev=true`. `src/fixtures/shared-wallets.ts` has the details.

## Funding

Regtest is a real chain with real operators, so balances and history survive.
The funded pair's two phrases are kept in `.qa-wallet.json` (gitignored), A for
Chrome and B for Safari, and reused across runs until deliberately replaced;
the faucet is only asked when the pair together has been spent down. 50 000
sats requested lands 49 901 in about 70 seconds, the difference being a claim
fee, so no test asserts an exact funded amount.

## When a test fails

A screenshot and a replayable trace are kept, nothing for a test that passes, and the next run deletes them (2026-10-18). So are Glow's own logs, the file a user sends from Settings > Download Logs: after the screenshot, the test opens Settings and downloads them, one file for each wallet it used, within 30 seconds; when Glow can't open Settings (frozen, no wallet on screen) the test has none, and its result never changes for it (2026-11-28). In the morning run each finding on the team's canvas gets the logs of its failed test under its picture, at most 2, and an open finding keeps its first ones. Each file, and its title on Slack, names its finding, browser, side (sender or receiver, when there are two) and day, e.g. "Glow logs - <finding> - Chrome - sender - 1 Dec.zip" (2026-11-28). They sit in the canvas as files to tap, which the Slack phone and desktop apps download and the tablet app can't show (trial, 2026-11-29). A log with 12 or more recovery phrase words in a row, or one that can't be read, is never sent. One exception: a passing test that notes a finding for the team (`noteFinding`, src/utils/findings.ts) saves a screenshot of it in the QA Testing `Files/` folder, and the report lists it: findings go to the team with a screenshot (2026-10-28). The failure is read and
classified: a real Glow bug, or a test needing an update because the app
changed. Real bugs become a GitHub issue for `breez/glow-web`, for approval
before filing. A bug found on the phone is checked on the web first: on both,
the issue goes to `breez/glow-web`; on the phone only, to `breez/glow-app`
(2026-11-02).

**Blocked:** no GitHub token for this account on this machine, so issues are
drafted for approval and filed by hand.

**Before trusting a failure, read the app's source.** Of roughly thirty failure
clusters investigated, all but one turned out to be this suite being wrong
about Glow — stale locators, invented test ids, flows that skipped a step, and
tests that relied on another test's leftovers. `breez/glow-web` is public;
checking takes minutes and has been right every time.

**Read the source that is deployed, not a local checkout.** What this suite
tests is `glow-app.co`, and production tracks `origin/main` closely — checked
2026-09-21, the live bundle already carries #443 and #446, both merged two days
earlier. Any local clone of `breez/glow-web` is a convenience copy and goes
stale; fetch and read `origin/main`, or read the deployed bundle directly, or
a test gets "fixed" against code nobody is running.

## Not tested, and why

Limitations of the environment are in the coverage table above. These are the
things nothing in the suite touches at all.

| Not tested | Why |
|---|---|
| Completing a purchase | MoonPay's flow, not Glow's |
| Spark address screen | The page exists in the code but nothing navigates to it. Confirmed 2026-09-21: not exposing it is a deliberate product decision, not an oversight. Nothing to test. |
| Shared-RP passkey migration | Only renders when Breez configures a shared passkey domain, which production does not today |
| The instant/standard claim choice | Only offered while a deposit is still confirming with an early route to sell. On regtest a deposit under the fee limit claims itself immediately, so the window never opens (D6 skips) |
| The "Your exit needs an update" card | Shows only when a rebuild keeps failing across a block. Nothing forces that, even on the local setup with the operators cut off: the SDK then works from saved data and the rebuild goes through (checked 2026-10-19 and 2026-10-20). Glow's own unit tests cover it. |
| "Nothing is worth recovering right now" when a recovery starts | The start quotes again at the rate the review accepted, so only funds lost between the two could bring it on. The funds the watchtower used to leave stuck did that until SDK #1249 (2026-10-22); they are now recovered, so nothing forces it, not even locally. Glow's own unit tests cover it. |
| A leaf left out of a recovery that needs its own exit fee (asked for once the rest has landed, then added to the recovery) | I29's watchtower case waits for it after the rebuild, but in both local runs (2026-11-05) the recovery finished whole, so it never came up. It reports "not reached", never a pass. |
| A refunded conversion's row ("Refunded", and no "Converted Amount" in its details) | Only listed when the provider takes the sats and then fails. Forcing that leaves real money with the provider for minutes. |
| A switch back to bitcoin whose conversion fails | Would have to sit inside the real dollar round trip (E3 to E6). The sats-to-dollars side is E10 and E11. |
| Each language's own wording | Machine-translated drafts, corrected through Glow's translation feedback. The suite checks that a language is followed or picked (A51, H42, H48), not how well it reads. |
| Cancelling the passkey prompt during a recovery | Checked by hand on a phone on 2026-10-19 ("Sign-in failed", Try Again). Not automated: it needs a passkey wallet on the local setup. |

## Findings

**Won't fix, the team's call.** A problem the team closed as won't fix or not a
bug is noted on its test's row ("Won't fix (#N): …") and its test is tagged
`@wontfix-N`. The test keeps running for what works; the accepted problem is
not checked, and a failure caused only by it is not reported as a bug. When a
merged change reopens or mentions #N, or changes the code behind the problem,
the tag and the note go and the problem is tested properly (2026-11-11).

**Worth passing on, not worth an issue.** Eight empty `react-modal-sheet-root`
elements accumulate in the DOM over a session. Nothing breaks.

**Worth asking for.** The coin and network rows in F8 to F13 carry no test id
(the coin rows no button role either: they are `<div onClick>`), so they are
addressed by their visible text, and that coverage breaks on any wording change.

### One wallet, four projects

The funded regtest wallet is stored per network, not per project, so every
project restores the same phrase and spends the same balance, and a balance
read at the start of a test can be stale by the time the app renders. Tests
that compare a figure on screen against a balance read earlier either read it
again and take the higher of the two, or drop the upper bound and let the
app's own acceptance of the amount stand as the evidence.

## Answered

**The unreachable Spark screen.** Not a gap — Glow deliberately does not expose
the Spark address to the user. Confirmed 2026-09-21.

**Muted text contrast.** The 3.8:1 items ("Powered by Breez SDK", the
empty-history line, the recovery-phrase numbers, the BALANCE label) are
deliberate de-emphasis. Confirmed 2026-09-21. The contrast check stays
advisory, not a failure.

**What a cross-chain receive settles in.** Answered 2026-09-21: **sats, always.**
The asset and network the user picks only decide which deposit address to
generate; the conversion happens behind the scenes and the receiver sees an
amount in sats. So the $25 USDC → ~₿30 721 quote is correct behaviour, and
F7 to F13 should assert a sats destination rather than treat it as open.

One loose end in the code, not a question for QA: `CrossChainReceiveWorkflow`
still carries a branch that formats the arrival as a dollar token when the SDK
returns a `tokenIdentifier`. Presumably the stable-balance case. Nothing to
test unless that path can be reached.

**The passkey error copy on web.** A provider without PRF on web gets
"Passkey Not Supported" with "Try Another Provider"; A5 requires both.

# Glow QA test catalog

Every flow the suite checks, written from the user's point of view: what they do, and what must be true. For an overview, see the [README](../README.md). To run or fix the suite, see the [runbook](runbook.md). For why something is or isn't tested, see [decisions](decisions.md).

## How to read a row

| Column | Meaning |
|---|---|
| ID | Stable ID, starting with the group's letter. `DEV-` marks developer-mode flows (`npm run qa:dev`). |
| User does | The action, as a user would do it. |
| Must be true | What passing looks like. A row can hold several cases of one check ("Two tests"). |
| Runs on | Where the web flow runs. |
| Phone | Where the Android app flow runs. |

**Runs on and Phone markers**

| Marker | Meaning |
|---|---|
| `mainnet + regtest` | Mainnet when the run includes it, otherwise hosted regtest. In the third cycle (a run on both networks), regtest. Kept for flows that regtest turns off or does another way |
| `mainnet` | Mainnet only |
| `regtest` | Hosted regtest only. Every flow that mainnet adds nothing to runs here, so a run with mainnet stays small |
| `local` | The local setup only: Glow's own test network, on Docker, in GitHub Actions or on the tester's machine |
| `manual` | Done by hand, not automated |
| `—` | Not run there. Under Runs on, the flow is phone-only, and its automation is not in this repo. |

| Flag | Meaning |
|---|---|
| `paid` | Needs wallet A holding money. On mainnet it runs only when the run has a budget; otherwise it runs on regtest. |
| `on-chain run` | Part of the shared on-chain run in group D: all or none, once, in Chrome, last in the run |
| `needs yes` | Runs only after the tester's explicit yes for that run |
| `with tester` | The tester must be at the phone (fingerprint, real passkeys, camera) |
| `Chrome only` | Not run in Safari |

**One place per flow (2026-12-18).** A flow runs on mainnet only when regtest turns its feature off or does it another way: Lightning address and LNURL lookups, network-specific invoices and addresses, real fees, payments and their interruptions, dollars, Cash App and the security rules. Everything else runs on regtest. The on-chain run stays whole on either network, because its flows share their transactions. In the third cycle, a run on both networks, the `mainnet + regtest` flows stay on regtest too, so mainnet gets only what regtest can't test, about 50 flows (2026-12-21; see the [runbook](runbook.md#the-third-cycle-regtest-first-then-what-only-mainnet-can-test)). See [decisions](decisions.md).

A number in brackets, such as `regtest [3]`, points to the group's notes under its table. Flows run in Chrome and Safari unless marked `Chrome only`.

---

## How every screen is judged

Beyond "does it do the right thing", each screen is checked for visual mistakes, in both browsers. The rules come from glow-web's own design guidelines ([UI Conventions](https://github.com/breez/glow-web/blob/main/CLAUDE.md#ui-conventions)); this suite checks them on what actually renders. There are no reference screenshots, so a design change does not fail the suite.

**Fits and works**

- Nothing cut off at the right edge; the page never scrolls sideways.
- Buttons are on screen and not covered by something else.
- Text is not clipped, cut mid-word or overlapping.
- Tappable things are at least 44×44 on the phone (glow-web's 44px rule).
- Nothing sits under the notch, the address bar, or off the bottom.

**Right colours**

- **No red anywhere** (glow-web's [Colors: no red](https://github.com/breez/glow-web/blob/main/CLAUDE.md#colors-no-red)), so any red is a bug. Known exceptions: I12's message (accepted), and D9's toast, which sits outside the visual check (see [decisions](decisions.md#red-on-screen)).

**Right type**

- Text renders in Plus Jakarta Sans and JetBrains Mono, never a fallback font. A daily [font check](runbook.md#the-font-check) covers the code behind every screen.
- Text meets a 4.5:1 contrast ratio. This is reported, not enforced: glow-web lists text contrast as an open item.

**Lined up**

- Buttons in a row share a top edge and a height.

**Amounts** follow glow-web's [amount rules](https://github.com/breez/glow-web/blob/main/CLAUDE.md#bitcoin-symbol--in-amount-displays): ₿ in front, digits grouped with spaces, no commas (G5, G16).

---

## The nine groups

Every flow belongs to one of nine groups. A new feature goes into one of these. A tenth group is added only when the tester asks for one.

| | Group | Flows |
|---|---|---|
| A | Getting in and staying signed in | 51 |
| B | Receiving bitcoin | 31 |
| C | Sending bitcoin | 102 |
| D | On-chain deposits and refunds | 21 |
| E | Stable balance | 11 |
| F | Cross-chain USDC/USDT | 32 |
| G | Balance and payment history | 18 |
| H | Settings, buying bitcoin, error messages | 55 |
| I | Unilateral exit | 38 |

---

## A. Getting in and staying signed in

This group covers opening Glow, creating or restoring a wallet, staying signed in and logging out. It is the only group whose tests open, create or restore a wallet of their own, or log out. The key risk is logout: it must really erase the wallet, and the phrase must really bring it back.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| A1 | Opens Glow for the first time | Sees the Glow name, a way to start, a way to restore | regtest | mainnet + regtest |
| A2 | Get Started on a device **with** passkeys | Goes straight to a working wallet, no phrase shown | regtest, Chrome only | mainnet, with tester [2] [3] [4] |
| A3 | Get Started on a device **without** passkeys, confirms the 12 words | Gets 12 words, told to write them down, continues only after confirming; the new wallet reads zero and says there are no payments yet | mainnet + regtest | mainnet [3] [5] |
| A4 | Taps Copy on the phrase screen | All 12 words on the clipboard | regtest, Chrome only | mainnet + regtest [6] |
| A5 | A passkey that cannot be used (no PRF) | "Passkey Not Supported", offered another provider and the recovery phrase | regtest, Chrome only | — [7] |
| A6 | Creates a wallet with a recovery phrase, on the web | Warned that the web is less safe, and told plainly what is at stake | regtest | — [8] |
| A7 | Refreshes on the recovery-phrase screen | No wallet is created | regtest | mainnet + regtest [9] |
| A8 | Restores with their phrase | The same wallet comes back, not a new empty one | regtest [1] | mainnet + regtest [10] |
| A9 | Restores a wallet | The same warning | regtest | — [8] |
| A10 | Enters too few words | Told it must be 12 or 24 words | regtest | mainnet + regtest |
| A11 | Enters 12 words that aren't real phrase words | Told the phrase is invalid | regtest | mainnet + regtest |
| A12 | Enters 12 real words in the wrong order | Told the phrase is invalid. A typo must not silently open an empty wallet. | regtest | mainnet + regtest |
| A13 | Changes their mind, goes back | Back at the start, nothing created | regtest | mainnet + regtest |
| A14 | Opens restore with nothing typed | Restore stays unavailable until something is entered | regtest | mainnet + regtest |
| A15 | Restores with a 24-word phrase | Accepted, not just 12 | regtest | mainnet + regtest |
| A16 | Restores with 11 words, 13 words, and nothing but spaces | 11 and 13: told it must be 12 or 24 words; spaces: Restore stays off. Three tests | regtest | mainnet + regtest |
| A17 | Pastes a phrase with its numbering still attached | "Invalid recovery phrase…"; no wallet opens | regtest | mainnet + regtest |
| A18 | Pastes one with stray spacing and capitals | The same wallet comes back | regtest | mainnet + regtest |
| A19 | Refreshes | Still signed in | regtest | mainnet + regtest [9] |
| A20 | Leaves and returns | Still signed in | regtest | mainnet + regtest [11] |
| A21 | Signs in with a passkey | The same wallet | regtest, Chrome only [1] | regtest, with tester [2] |
| A22 | Opens a second tab | Same balance, same history | regtest, paid | — [12] |
| A23 | Logs out in one tab with another open | The other signs out too | regtest | — [12] |
| A24 | Looks up their phrase in Settings | The same 12 words the wallet was made with | regtest [1] | mainnet + regtest [13] |
| A25 | Taps Logout | Warned it erases the wallet from this device | regtest | mainnet + regtest |
| A26 | Cancels | Still signed in | regtest | mainnet + regtest |
| A27 | Confirms | Gone, and a reload does not bring it back | regtest | mainnet + regtest [14] |
| A28 | Cancels the passkey prompt | "Sign-in cancelled. Please try again.", with Retry, Continue with Recovery Phrase and Go Back; no wallet | regtest, Chrome only | mainnet + regtest [15] |
| A29 | Restores with a valid 18-word phrase | Told it must be 12 or 24 words; nothing opens | regtest | mainnet + regtest |
| DEV-A30 | Opens passkey management | Sees the passkey, its provider, when it was last used | regtest [16] | regtest, with tester [17] [18] |
| DEV-A31 | Hides a passkey | Stays hidden after a reload | regtest [16] | — [19] |
| DEV-A32 | Adds a second label | Both are listed | regtest [16] | regtest, with tester [17] |
| DEV-A33 | Switches to it | A different wallet, with its own balance | regtest [16] | regtest, with tester [17] |
| DEV-A34 | Switches back | The first wallet, intact | regtest [16] | regtest, with tester [17] |
| DEV-A35 | Adds a label that exists | Refused, never silently overwritten | regtest [16] | regtest, with tester [17] |
| DEV-A36 | Opens Local State | All four actions are offered | regtest [16] | regtest |
| DEV-A37 | Starts any of the four | Asked first, with a way out *(4 tests)* | regtest [16] | regtest |
| DEV-A38 | Cancels any of the four | Nothing happens at all *(4 tests)* | regtest [16] | regtest |
| DEV-A39 | Confirms Forget history | Told it happened | regtest [16] | regtest |
| DEV-A40 | Confirms Wipe tracked passkeys | "Tracked passkeys wiped" | regtest [16] | regtest, with tester [20] |
| A41 | Creates a PIN and repeats it wrong | Told the two don't match; no PIN is set | — | mainnet + regtest |
| A42 | Creates a PIN and repeats it right | The lock is on: Lock Screen offers the auto-lock time and fingerprint unlock | — | mainnet + regtest |
| A43 | With auto-lock at Immediately, leaves Glow and comes back | Asked for the PIN; a wrong one is refused, the right one opens the wallet | — | mainnet + regtest |
| A44 | With auto-lock at 30 seconds, comes back after 10 seconds, then after 40 | After 10: straight in. After 40: asked for the PIN | — | mainnet + regtest |
| A45 | Enters wrong PINs until Glow makes them wait | The first wait, 30 seconds, and told so; nothing is accepted until it ends; then the right PIN opens the wallet | — | mainnet + regtest |
| A46 | Turns fingerprint unlock on, closes and reopens Glow, touches the sensor | The fingerprint prompt, then the wallet | — | mainnet + regtest, with tester |
| A47 | Cancels the fingerprint prompt | Asked for the PIN instead; it opens the wallet | — | mainnet + regtest, with tester |
| A48 | With auto-lock at 30 seconds, removes the PIN, leaves Glow untouched for 40 seconds, then closes and reopens it | Glow never asks for a PIN: not after the 40 seconds, not on reopening; Lock Screen offers Create PIN again | — | mainnet + regtest |
| A49 | Opens the 12 words in Settings, takes a screenshot, then opens recent apps | The screenshot is black, and Glow's preview there is hidden. The screenshot is deleted at once, never kept | — | mainnet + regtest |
| A50 | Updates Glow: a new build over the one installed, or an older build put on first (the app uninstalled, the wallet brought back, a PIN set) and then updated | The same wallet and the same PIN | — | mainnet [21] |
| A51 | Opens Glow for the first time on a device set to German; separately, to Arabic; separately, to Chinese of Taiwan; separately, to Chinese of China; separately, to a language Glow doesn't ship (Icelandic) | German: the first screen in German ("Loslegen", "Aus Sicherung wiederherstellen"). Arabic: in Arabic, the page laid out right to left. Chinese of Taiwan: in Traditional Chinese. Chinese of China: in Simplified Chinese. Icelandic: in English. Five tests | regtest | — [22] |

**Notes**

1. A new mainnet wallet leaves a Lightning address on breez.cash, so this row runs on regtest only. A2 and A3 make the mainnet ones.
2. The tester uses a real passkey.
3. A new phone wallet always starts on mainnet.
4. Google first offers the passkey already on the phone. A new one is offered only once that sheet is closed, with Create Passkey.
5. The phone reaches the 12 words by cancelling the passkey prompt and choosing Continue with Recovery Phrase.
6. The copy is checked by pasting it into Send.
7. This row needs a simulated passkey, which the phone cannot provide.
8. The warning is web only.
9. On the phone, a refresh is closing and reopening the app.
10. The phone restores phone wallet A from its stored words.
11. On the phone, leaving is switching to another app and back.
12. The app has no tabs.
13. The phone checks phone wallet A against its stored words, which are never shown.
14. On the phone, reopening the app must not bring the wallet back. Phone wallet A is restored afterwards.
15. The phone's words differ: "Sign-in cancelled. Pick your passkey to continue, or create a new one.", with Continue with Recovery Phrase, Try Again and Create Passkey.
16. This is a developer-mode flow, so it runs on regtest only.
17. The tester uses a test passkey wallet.
18. The phone shows the passkey and when it signed in, but no provider.
19. The phone's passkey page has one card and no Hide.
20. The tester is needed because the flow needs a passkey sign-in first.
21. This runs on each new build. The way back is chosen each time: the stored words, or a test passkey wallet with the tester.
22. This row needs the phone's own language changed.

Rows with — under Runs on are phone-only; their automation runs from the tester's machine and is not in this repo.

There are two first runs, and both are real. A passkey device never sees a recovery phrase, and a device without passkeys gets the 12 words.

A27 and A8 go together. The logout warning is only honest if the data really is erased (A27). It is only safe if the phrase really does bring the wallet back (A8).

Passkeys are Chrome only on the laptop, because only Chrome can simulate a passkey device. On the phone they are real Google passkeys.

A41 to A50 are the phone app's own: the PIN, fingerprint unlock, the 12 words kept off screenshots, and an update.

A51 opens Glow in a browser set to another language. Glow reads its words in the device's language and falls back to English for a language it doesn't ship. A Chinese device names its region: Glow picks Traditional for Taiwan, Hong Kong and Macau, and Simplified for the rest. Every other test's browser is set to English.

Of the auto-lock times, only Immediately and the first timer are tested. Of the waits after wrong PINs, only the first is tested; the longer ones only take longer.

**Developer mode** (`DEV-`, run with `npm run qa:dev`). DEV-A30 to DEV-A35 cover the passkey hub and labels. Labels are separate wallets behind one passkey, so switching is the dangerous part: the wrong one shows someone a balance that is not theirs. DEV-A36 to DEV-A40 cover Passkey Local State: four one-way destructive actions, each of which must warn, and each Cancel must really cancel. A confirmation that acts anyway is worse than none, because people trust it.

Two developer probes without an ID also live in this group, because each makes a new wallet. They are regtest only; see the [runbook](runbook.md#group-notes).

---

## B. Receiving bitcoin

This group covers invoices, Bitcoin addresses, the Lightning address, withdraw links and being paid. B2 and B5 are the highest risk here. An address for the wrong network sends money where it can never be recovered, yet it looks perfectly normal on screen.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| B1 | Taps Receive | Offered Lightning and Bitcoin | regtest | mainnet + regtest |
| B2 | Asks for an invoice for a set amount | Invoice for exactly that amount, on the right network | mainnet + regtest | mainnet + regtest |
| B3 | Uses a preset amount | The field fills with it | regtest | mainnet + regtest |
| B4 | Tries to make an invoice with no amount | Cannot, until an amount is entered | regtest | mainnet + regtest |
| B5 | Asks for a Bitcoin address | On the right network | mainnet + regtest | mainnet + regtest |
| B6 | Copies an address | The whole value is copied (Safari blocks reading the clipboard, so there it checks what Glow handed to it) | regtest | mainnet + regtest [1] |
| B7 | Asks for two invoices | Two different invoices, never the same twice | regtest | mainnet + regtest |
| B8 | Switches Lightning / Bitcoin | Both stay reachable | regtest | mainnet + regtest |
| B9 | Is paid while the app is open | Balance rises, payment appears, no refresh | mainnet + regtest, paid | mainnet + regtest, paid |
| B10 | Is paid | The wallet is usable again afterwards | regtest, paid | mainnet + regtest, paid |
| B11 | Taps the Lightning / Bitcoin switch | The other one shows: the switch never says the opposite of what is on screen | regtest | mainnet + regtest |
| B12 | Sees the receive presets | Three round amounts, the nearest to $10, $50 and $200 at the dollar rate; the balance plays no part | regtest | mainnet + regtest |
| B13 | Taps Generate Invoice rapidly | One invoice, not several | regtest | mainnet + regtest |
| B14 | Generates an invoice while offline | "Failed to generate invoice…", and no invoice. Won't fix (#554): the raw error text after it | regtest | mainnet + regtest |
| B15 | Asks for an invoice for zero, for letters, and for more than can be counted | Zero: Generate stays off. Letters: not taken, Generate off. The huge one: "Invalid amount", Generate off. Three tests | regtest | mainnet + regtest |
| B16 | Types `10.5` into the sats amount | The point is ignored, by design (glow-web #518): the field shows 105 and the invoice asks for exactly that | regtest | mainnet + regtest |
| B17 | Puts a 600-character description on an invoice | The invoice is made, nothing said against it | regtest | mainnet + regtest |
| B18 | Looks at Receive on mainnet | Their Lightning address, on breez.cash, copied whole | mainnet | mainnet [1] |
| B19 | Is paid at their Lightning address; separately, at the same name on breez.tips, where addresses were before | The full amount arrives, both times, and the payment's details name the address it was paid at. Two tests | mainnet, paid | mainnet, paid [2] |
| B20 | Creates an invoice | The tabs give way to the header arrow, so a stray tap can't throw the invoice away; the arrow goes back (#497) | regtest | mainnet + regtest |
| B21 | Shows the wallet in Vietnamese dong, switches the amount to ₫ and types 1 | No invoice: 1 dong is under 1 sat (dollars can't do it: one cent is about 9 sats). Ends back on dollars | regtest | mainnet + regtest |
| B22 | Picks a Lightning address name already taken (the tester's own) | "This username is not available"; the address doesn't change (#422) | mainnet | mainnet |
| B23 | Types capitals, dots, spaces or symbols into the name | Only a–z and 0–9 are kept; an empty name can't be saved; never saved | mainnet | mainnet |
| B24 | Opens a withdraw link and types below, then above, its range | Told the limit; Receive stays off | regtest [3] | mainnet + regtest |
| B25 | Opens a withdraw link no whole sat fits | Told the link has no amount this wallet can receive | regtest [4] | — [5] |
| B26 | The withdraw service never pays, then refuses | "did not arrive in time" (played service), then "Withdraw failed…" (LNbits, empty wallet); the balance doesn't move | regtest | mainnet + regtest [6] |
| B27 | Withdraws from a link | The amount arrives in full: 4 sats in Chrome, then all LNbits can pay out in Safari | mainnet, paid [7] | mainnet, paid |
| B28 | Opens a withdraw link (`lnurlw:`) from another app | The withdraw screen with the link's range; nothing withdrawn | — | mainnet + regtest [3] |
| B29 | With dollars and euros chosen, taps the unit beside the invoice amount until it is back on ₿, then makes an invoice for 5 euros | The unit steps ₿, $, €, ₿; the euro invoice is at the euro's rate, not the dollar's | regtest | mainnet + regtest |
| B30 | Shows the wallet in yen alone, switches the invoice amount to ¥ and makes an invoice for 2 000 | The invoice shows the amount asked as "¥2 000": the thousands set apart by a space, as in sats, no comma. Ends back on dollars | regtest | mainnet + regtest |
| B31 | Opens Glow on a device whose saved settings still hold breez.tips as the address's domain (developer Settings saved it there before addresses moved to breez.cash), then looks at Receive | Their Lightning address on breez.cash, with nothing to do on their side | **mainnet only** | — (needs Glow's saved settings written by hand) |

**Notes**

1. The copy is checked by pasting it into Send.
2. Wallet B pays the phone's Lightning address.
3. This uses an LNbits demo link from the empty LNbits wallet.
4. The withdraw service is played in the browser.
5. This row needs a played service, which only the laptop can provide.
6. The phone runs only the LNbits refusal. The played half needs the laptop.
7. Wallet A tops the suite's LNbits wallet back up to 30 sats, at most 30 sats a run.

Rows with — under Runs on are phone-only; their automation runs from the tester's machine and is not in this repo.

**Withdraw links (B24–B27)** come from LNbits' public demo server, demo.lnbits.com. The suite uses two LNbits wallets there. The empty one is never paid into, so its links can be looked up and always refuse to pay. The other one is the only place outside wallets A and B and the tester's own addresses that money goes. If the server is down, those tests skip and the report says so. The report also says what the LNbits wallet holds at the end of a run.

---

## C. Sending bitcoin

This group covers paying out: entering a destination, choosing an amount, the fee, confirming, and contacts. The validation half runs on the empty wallet, because the app has to stop a payment it cannot fund before anything irreversible. Send All is the riskiest action in the wallet: it empties it, and the amount has to leave exactly enough for the fee.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| C1 | Taps Send | Can paste, scan, or pick a contact | regtest | mainnet + regtest |
| C2 | Pastes nonsense (plain text, bad invoice, bad address, 5 000 characters) | Each is told "Invalid payment destination" within 30 seconds, and the flow does not advance | regtest | mainnet + regtest |
| C3 | Leaves the destination blank | Cannot continue | regtest | mainnet + regtest |
| C4 | Corrects a rejected destination | Can fix it in place without reopening Send | regtest | mainnet + regtest |
| C5 | Opens the scanner with no camera | Told so, offered to pick an image | regtest | — [1] |
| C6 | Picks the wallet's own receive QR image from the gallery in the scanner | Send opens on that address, asking how much | regtest | mainnet + regtest |
| C7 | Picks an image with no QR code | "No QR code found in image" | regtest | mainnet + regtest |
| C8 | Pastes an invoice with stray whitespace | Still understood | regtest, paid | mainnet + regtest, paid |
| C9 | Pastes a `lightning:` link | Shown who and how much, no error | regtest, paid | mainnet + regtest, paid |
| C10 | Types its own invoice with one character changed, or cut short | "Invalid payment destination". Two tests | regtest | mainnet + regtest |
| C11 | Types an expired invoice; separately, a `bitcoin:` link carrying its own address and that invoice | "This invoice has expired. Ask the recipient for a new one." on the first screen, with no amount or confirm step, and the link's address is not paid instead. Two tests | mainnet [2] | mainnet |
| C12 | Types its own invoice in capitals, or in capitals with LIGHTNING: in front | Understood: shown who and how much. Two tests | regtest | mainnet + regtest |
| C13 | Types its own Bitcoin address with one character changed, or in mixed case | "Invalid payment destination". Two tests | regtest | mainnet + regtest |
| C14 | Types its own Bitcoin address in all capitals | Asked how much | regtest | mainnet + regtest |
| C15 | Types a Silent Payment address (sp1…) | "Invalid payment destination", not taken for a Spark address (#510) | regtest | mainnet + regtest |
| C16 | Types a `bitcoin:` link to its own address with letters, a minus, zero, or over 21 million for its amount | Letters, minus: "Invalid payment destination". Zero: asked how much. Over 21 million: Send unavailable. Four tests | regtest | mainnet + regtest |
| C17 | Pastes a `bitcoin:` link carrying an amount | Goes straight on to the delivery speeds, with no Continue in between; never sent | regtest, paid [3] | mainnet + regtest, paid |
| C18 | Types the tester's own bc1q address | Asked how much; never sent | mainnet | mainnet |
| C19 | Uses a lightning address that cannot be reached | Says so | regtest, paid | mainnet + regtest, paid |
| C20 | Uses a real Lightning address | Its amount screen opens | mainnet + regtest, paid [4] | mainnet + regtest, paid |
| C21 | Pastes the same address as a raw LNURL | Its amount screen opens | mainnet + regtest, paid [4] | mainnet + regtest, paid |
| C22 | Types a Lightning address with no name, no domain, two @, no dot in the domain, or a space | "Invalid payment destination". Five tests | regtest | mainnet + regtest |
| C23 | Types a made-up name @breez.cash, the same @breez.tips, and a name at a site with no Lightning service (breez.technology) | "Invalid payment destination". Three tests | mainnet + regtest | mainnet + regtest |
| C24 | Types an LNURL with a bad checksum, cut short, or pointing to an unencrypted http:// address | "Invalid payment destination". Three tests | regtest | mainnet + regtest |
| C25 | Types a correctly built LNURL pointing to breez.technology, which is no Lightning service | "Invalid payment destination" | regtest | mainnet + regtest |
| C26 | Uses the C20 address in capitals; separately, with lightning: in front | Capitals: its amount screen opens. lightning: in front: "Invalid payment destination". Two tests | mainnet + regtest, paid [4] | mainnet + regtest, paid |
| C27 | The Lightning address service answers with an error, or with something that is not an answer | "Failed to prepare LNURL Pay…", no Send (played service). Two tests | regtest, paid [3] | — [5] |
| C28 | The service allows 100–200 sats; they type 50, then 500 | "Amount must be at least ₿100" / "at most ₿200" (played service). Two tests | regtest, paid [3] | — [5] |
| C29 | The service hands back an invoice for one sat more than asked | Refused before Send: "Invoice amount is different than the user chosen amount" (played service; the invoice is B's, never paid) | regtest, paid [3] | — [5] |
| C30 | Types 15 characters where the service allows a 10-character comment | The field stops at 10, "10/10" (played service) | regtest | — [5] |
| C31 | Enters a Stacker News login code with its key taken out | "This login code is not valid. Refresh the site for a new one." (#504); nothing is signed | regtest [6] | mainnet + regtest |
| C32 | The site refuses the login; separately, Cancel on a fresh code | The site's reason is shown and Log In stays offered; Cancel sends the site nothing (played service). Two tests | regtest | — [5] |
| C33 | The site accepts the login | "… confirmed it's you." (played service) | regtest | — [5] |
| C34 | Opens a glow-app.co link carrying B's invoice (`?pay=`) | Send opens straight on its confirm step, who and how much, with no Continue in between; Send is ready and not tapped | regtest, paid [3] | — [7] |
| C35 | Opens a link carrying nonsense | "Invalid payment destination"; the link is wiped, so a reload doesn't bring it back | regtest | — [7] |
| C36 | Tries to send with an empty wallet | Told there aren't enough funds, Send unavailable | regtest, paid | mainnet [8] |
| C37 | Pastes a Bitcoin address | Asked for an amount, shown the fee and the wait | mainnet + regtest, paid | mainnet + regtest, paid |
| C38 | Pastes an invoice with no amount (made fresh by the paid wallet through the Breez SDK), types 5 sats, sends | Asked how much (empty amount, the invoice shown), and the 5 sats arrive in the paid wallet | regtest, paid | mainnet + regtest, paid |
| C39 | Confirms a payment | It leaves one wallet and lands in the other | mainnet + regtest, paid | mainnet + regtest, paid |
| C40 | Pays an invoice twice | The second time Send is offered as usual; tapping it ends in "Payment Failed" with "This invoice has already been paid.", and neither balance moves | mainnet + regtest, paid | mainnet + regtest, paid |
| C41 | Picks a delivery speed when paying a Bitcoin address (Lightning has no speeds) | The cost changes with the choice | mainnet + regtest, paid | mainnet + regtest, paid |
| C42 | Reads the fee breakdown | Amount + fee = total | mainnet + regtest, paid | mainnet + regtest, paid |
| C43 | A payment cannot be made | Refused, money not deducted | regtest, paid | mainnet + regtest, paid |
| C44 | Pays its own invoice (Prefer Spark off, as every normal user) | "Payment Sent!"; the amount comes straight back, only the fee is gone | mainnet + regtest, paid [9] | mainnet + regtest, paid |
| C45 | Scans a QR carrying both an invoice and an address | Paid over Lightning, not on-chain (#419) | regtest, paid | mainnet + regtest, paid |
| C46 | Steps back inside a sheet | The back action is the header arrow, not a half-width button beside the main one (#420) | regtest, paid | mainnet + regtest, paid |
| C47 | Pays a Lightning address beyond the pair | The payment arrives, for a fee of at most 5 sats | mainnet, paid [10] | mainnet, paid |
| C48 | Goes all the way to the Send button, then closes the sheet | Nothing leaves A, nothing reaches B | regtest, paid [11] | mainnet + regtest, paid |
| C49 | Types zero, a negative, letters, a decimal as the amount | Zero: Continue off. Minus dropped: 1000. Letters not taken: Continue off. Point dropped: 125. Four tests | regtest, paid | mainnet + regtest, paid |
| C50 | Sees the quick amounts | At most three, ascending, all within 98% of the balance | regtest, paid | mainnet + regtest, paid |
| C51 | Taps one | The field fills with exactly that | regtest, paid | mainnet + regtest, paid |
| C52 | Has more money | Is offered larger amounts than a poorer wallet | regtest, paid | mainnet + regtest, paid |
| C53 | Pays a Lightning address that takes only 1 500 to 2 500 sats | The quick amounts stay inside its limits (played service: looked up, never paid) | regtest, paid [3] | — [5] |
| C54 | Has no balance | Send All is not offered at all | regtest, paid | mainnet [8] |
| C55 | Taps Send All | An amount the wallet can actually pay, leaving room for the fee | regtest, paid | mainnet + regtest, paid |
| C56 | Types more than they have | "Amount exceeds available balance", Continue off | regtest, paid | mainnet + regtest, paid |
| C57 | Types the whole balance by hand, not Send All, to a Bitcoin address | "Insufficient funds" once the fee is added; Send off | mainnet + regtest, paid [3] | mainnet + regtest, paid |
| C58 | Types 100 sats to a Bitcoin address | Refused on the amount step, below the minimum, before any fee | mainnet + regtest, paid [3] | mainnet + regtest, paid |
| C59 | Double-taps Send | Paid exactly once | mainnet + regtest, paid [12] | mainnet + regtest, paid |
| C60 | Drops the connection mid-payment | The balance stays honest | mainnet + regtest, paid | mainnet + regtest, paid |
| C61 | Refreshes mid-payment | The money is not lost | mainnet + regtest, paid | mainnet + regtest, paid [13] |
| C62 | Walks away from Send | Nothing is sent | regtest, paid | mainnet + regtest, paid |
| C63 | Closes the send sheet mid-flow and reopens it | Starts clean | regtest, paid | mainnet + regtest, paid |
| C64 | Pays someone new at their Lightning address | Offered to remember them, by address | mainnet, paid | mainnet, paid |
| C65 | Saves the contact | It appears in Contacts | mainnet, paid | mainnet, paid |
| C66 | Sends to a saved contact | The contact is in place, by name and address, Continue ready | mainnet, paid | mainnet, paid |
| C67 | Opens the offer, then cancels | Nothing saved | mainnet, paid | mainnet, paid |
| C68 | Adds a contact by hand, renames it, deletes it | Each change is there after leaving the list and coming back (played address) | regtest | mainnet + regtest [14] |
| C69 | Adds a contact by hand (Send → Contacts → Add) with no name, no address, a Bitcoin address, or a broken Lightning address | "Name is required" / "Address is required" / "Invalid Lightning address format" (both); nothing saved. Four tests, one per case | regtest | mainnet + regtest |
| C70 | Adds a contact by hand with a well-formed made-up address (`glowqanobody…@breez.cash`, new each run) | Looked up on Save: "Lightning address not found"; nothing saved | mainnet + regtest | mainnet + regtest |
| C71 | Pastes a regtest or testnet address into Send | "That is a regtest address. Enter a mainnet Bitcoin address." (a testnet address is named "signet": testnet and signet share the tb1 prefix); the amount step is not reached. Two tests | mainnet | mainnet |
| C72 | Pastes a mainnet address into Send | "That is a mainnet address. Enter a regtest Bitcoin address."; the amount step is not reached | regtest [15] | regtest |
| C73 | Types a Cash App $cashtag (`$cashapp`, Cash App's own) into Send | The amount screen of its Lightning address, named "Pay to $cashapp"; nothing paid | mainnet | mainnet |
| C74 | Adds a contact by hand with a $cashtag (`$cashapp`) as its address | Listed by the cashtag, `$cashapp`, not the address it resolves to; deleted after | mainnet | mainnet |
| C75 | Adds a contact by hand with a $cashtag nobody has (`$glowqanobody…`, new each run) | "Cashtag not found"; nothing saved | mainnet | mainnet |
| C76 | Pays `$cashapp` 3 sats | The confirm step's "To" names `$cashapp`, not cashapp@cash.app; paid; the list and the details say "Pay to $cashapp", the details also give cashapp@cash.app | mainnet, paid [16] | mainnet, paid |
| C77 | Opens Send | The field lists what it takes: "lnbc... / bc1... / spark1... / user@domain.com / $cashtag / contact / USDC or USDT address" | mainnet | mainnet |
| C78 | Pastes a login code from a very long domain | The whole domain shows on screen, not cut off, never smaller than the line under it; nothing signed (played site) | regtest | — [5] |
| C79 | Has an invoice from the paid wallet that lives 90 seconds, and lets it expire while typing the amount; separately, with an amount, on the confirm step before Send | "This invoice has expired. Ask the recipient for a new one.": back on the first screen; on Send, "Payment Failed" with it. Neither balance moves. Two tests | regtest, paid [17] | mainnet + regtest, paid [18] |
| DEV-C80 | Turns Prefer Spark on, then pays its own invoice | Refused: "Self payment not allowed"; the balance doesn't move; Prefer Spark turned back off | regtest, paid [19] | mainnet + regtest, paid |
| C81 | Opens a `lightning:` link from another app, Glow closed | Glow opens on Send with B's invoice: who and how much; nothing paid | — | mainnet [20] |
| C82 | The same with Glow open | The same, on the network Glow is on | — | mainnet + regtest [21] |
| C83 | Opens a `bitcoin:` link to B's address carrying an amount | Send on that address and amount; never sent | — | mainnet + regtest [22] |
| C84 | Opens an `lnurlp:` link | The amount screen of that Lightning address; nothing paid | — | mainnet + regtest [4] |
| C85 | Opens a `keyauth:` link with a fresh Stacker News login code | The login screen, naming the site; nothing signed | — | mainnet + regtest [6] |
| C86 | Opens a `glow:` link carrying B's invoice | Send on it, as C82 | — | mainnet + regtest [21] |
| C87 | Opens a `glow:` link carrying nonsense | "Invalid payment destination" | — | mainnet + regtest |
| C88 | Opens the scanner for the first time | Android asks to allow the camera; allowed, the camera view opens | — | mainnet + regtest |
| C89 | Refuses the camera | "Camera not available" and "Camera access denied or not available"; picking an image is still offered | — | mainnet + regtest |
| C90 | Scans B's receive QR, shown on the laptop, with the camera | Send opens on it, asking how much | — | mainnet + regtest, with tester [23] |
| C91 | Presses Back on Send's amount step; separately, on Send's Contacts list | Each closes Send altogether, back on the wallet; Glow stays open. Not a bug | — | mainnet + regtest |
| C92 | Types a `bitcoin:` link with its own address only in the part named for the network (`bitcoin:?bc=…`, on regtest `?bcrt=…`); separately, its address with that part left empty (`bitcoin:<address>?bc`) | The first: asked how much. The second: "Invalid payment destination". Two tests | mainnet + regtest | mainnet + regtest |
| C93 | On Send's confirm step for B's invoice, pulls the sheet up by its body, not its handle | The sheet follows the finger and stays up, Send in reach; it doesn't drop back (#573). Send not tapped | — | mainnet + regtest |
| C94 | Reaches the confirm step for B's invoice for 100 sats, the balance in dollars; separately, in euros alone; separately, with no currency chosen | Dollars: under the total in sats, the same total in dollars, "~$…", at the current rate. Euros: the same in euros, "~€…". No currency: no money line, the total in sats alone. Send not tapped. Three tests | regtest, paid [3] | mainnet + regtest, paid |
| C95 | Sets Glow to Arabic in Settings, then types 50 sats for a Lightning address that takes only 100–200 | The refusal, in Arabic, keeps ₿ in front of its amount: on screen ₿, then 100, not 100₿ (played service). Ends back on English | regtest, paid [3] | — [24] |
| C96 | With dollars and euros chosen and the balance shown in euros, reaches Send's amount step for its own Bitcoin address and taps the unit beside the amount until it is back on ₿ | The unit steps ₿, €, $, ₿, from the currency the balance shows, and the field asks for the amount in EUR, then USD, then sats; nothing sent. Ends back on dollars | regtest, paid | mainnet + regtest, paid |
| C97 | Pastes a LNURL whose service names an address on another domain as its own | The amount screen does not say "Pay to" that address, and shows no such address; nothing paid (played service) | regtest, paid [3] | — [5] |
| C98 | Taps Send on an invoice and is cut off from Spark just before the payment goes out | "Payment Processing", and told not to send it again; never "Payment Failed" | regtest, paid [3] | — [25] |
| C99 | The same, then closes that screen | The send is in the payment history under Unconfirmed, with its amount | regtest, paid [3] | — [25] |
| C100 | Pays a Lightning address whose service answers with a thank-you message, then opens the payment | The message is in the details (played service) | regtest, paid | — [5] |
| C101 | Is cut off as in C98 | While still cut off, the balance is what it was before the send | regtest, paid [3] | — [25] |
| C102 | Pays a Lightning address and is cut off right after the payment goes out, then reopens Glow | The payment is in the history as sent, no longer Unconfirmed, with the service's thank-you message in its details (played service) | regtest, paid | — [25] |

Rows with — under Runs on are phone-only; their automation runs from the tester's machine and is not in this repo.

**Notes**

1. The phone has a camera, so it runs C88 and C89 instead.
2. The test uses the Lightning standard's example invoice from 2017, which is payable to nobody.
3. The flow is marked paid but spends nothing.
4. On mainnet the address is wallet B's own. On regtest it is a public address, looked up only and never paid.
5. The phone can't run this flow because it needs a played service (for C78, a played site).
6. The test uses a fresh login code from stacker.news. It is skipped if stacker.news is down.
7. A glow-app.co link opens the browser, not the app. The phone runs C86 instead of C34, and C87 instead of C35.
8. The phone runs this flow on mainnet only while phone wallet A is empty.
9. On mainnet the fee is at most 5 sats.
10. The 5 sats go to the tester's own Lightning address.
11. On mainnet the flow uses wallets A and B and spends nothing.
12. The budget counts this flow as two payments of 5 sats to B.
13. On the phone, the refresh is closing and reopening the app mid-payment.
14. The phone uses hello@getalby.com, a real public address that is saved and never paid, because the phone can't play an address.
15. The flow is about regtest itself.
16. Wallet A pays Cash App 3 sats plus the fee, at most 8 sats in all. This is the second exception to the safety lock.
17. The paid wallet makes the invoice through the Breez SDK, and the flow spends nothing. If the check fails, 5 sats go to the paid wallet.
18. On the phone, Glow goes back to the first screen by itself on the confirm step, with the expired message, before Send can be tapped.
19. On mainnet the flow uses wallet A and spends nothing, because the payment is refused before money moves.
20. A closed Glow starts on mainnet.
21. The phone checks Send's confirm step for the invoice; Send is not tapped.
22. The phone checks the delivery speeds for that address and amount; nothing is sent.
23. The tester holds the phone to the laptop screen.
24. The phone can't run this flow: it needs a played service, and where each character sits on screen.
25. The phone can't run this flow: the requests to Spark are cut off inside the browser.

**Quick amounts.** The quick amounts are not fixed buttons. They scale to what the wallet can spend.

**Interruptions (C59 to C63).** These cover a double tap, a dropped connection, a refresh and walking away. Money must not be created or destroyed by any of them.

**No answer (C98 to C102).** The browser cuts Glow off from Spark, so Glow can't tell whether a send went out. It has to say so, because calling it failed leads to paying twice.

**Contacts (C64 to C67)** run on mainnet only. Glow offers to save a contact only after paying a Lightning address that is not one already, once Send is closed, so A pays B's address. Contacts follow the wallet from run to run, so each test forgets B first and last.

**Arabic (C95).** C95 sets Glow to Arabic in Settings and ends by picking English again, on screen.

**$cashtags (C73 to C77)** run on mainnet only, because Glow turns them on there alone: Cash App is mainnet only. They use Cash App's own `$cashapp`, so no stranger's account is typed. Only C76 pays: 3 sats to `$cashapp`.

**Paying beyond the pair (C47).** C47 pays the tester's own address, a Spark wallet. Paying a wallet outside Spark is never done on mainnet.

**Links, the camera and touch (C81 to C90, C93).** Links from other apps and the camera are the phone app's own. So is C93, because pulling a sheet up by its body is an Android touch that a laptop mouse can't make. A link that opens a closed Glow starts it on mainnet, so on regtest a link is opened only while Glow is already there. Nothing is paid from a link.

**Android's Back button (C91, G14, H39).** On Send, Back closes the whole sheet. Elsewhere it closes what is open one step at a time. Only with nothing open does it put Glow in the background.

---

## D. On-chain deposits and refunds

This group covers bitcoin arriving and leaving on-chain: deposits, what the claim sheet says, claiming, refusing, refunding, and on-chain sends. The key risk is a deposit taking the wrong path. A deposit takes one of two paths, and they are mutually exclusive:

- **The fee is under the user's limit.** Glow claims it quietly: the balance rises and the payment appears, and nothing is asked.
- **The fee is over the limit.** Glow tries, the user's own setting refuses it, and the deposit is held for approval. That is when the approval panel appears.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| D1 | Sends bitcoin to a Bitcoin address, opens the payment | Its details show the address it went to; while in flight the send carries the pending dot, gone once the network has confirmed it. Two tests: the dot going is checked after D7, three blocks on | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D2 | Is sent bitcoin on-chain | The deposit appears before the network confirms it (#438): on mainnet mempool.space still has it unconfirmed; on regtest it shows within 70 seconds, before a block | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D3 | Looks at the deposit while it confirms | It shows "Confirming" (#433), under the "Pending Confirmation" heading | mainnet, on-chain run [1] | mainnet, on-chain run [1] |
| D4 | Opens the confirming deposit, with Lightspark's price answer held back 4 seconds | "Checking delivery options" with the Claim button below; when the two speeds land, Claim hasn't moved. No early delivery offered fails it (the screen shrinks) | mainnet, on-chain run [1] | — [3] |
| D5 | Reads the two speeds | "Standard delivery" names its wait, the early one "Arrives in seconds" or "Unlocks in …", each with its fee (#408, #444). Skipped when no early delivery is offered | mainnet, on-chain run [1] | mainnet, on-chain run [1] |
| D6 | Compares the two speeds, tapping neither | Early delivery costs more than Standard. Skipped when none is offered | mainnet, on-chain run [1] | mainnet, on-chain run [1] |
| D7 | Has the claim fee limit at 0 and receives a deposit | It is held: "Tap to claim", the balance unchanged, under the "Pending Approval" heading | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D8 | Opens the held deposit | Its amount, its transaction ID and "Tap to claim" | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D9 | Opens the approval screen | The amount, the network fee and "You receive", Approve ready; Glow shows its red "Failed to Claim Deposits", "1 deposit could not be claimed" | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D10 | Taps Approve | Claimed: the balance rises by the amount minus the fee | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D11 | Opens the claimed deposit | Its transaction ID, and no invoice | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D12 | Taps Reject on a held deposit | Nothing claimed, the balance unchanged, "Get Refund" offered | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D13 | Opens "Get Refund" | The rejected deposit is listed | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D14 | Refunds to an invalid address | "That is not an on-chain Bitcoin address"; nothing sent | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D15 | Refunds to its own Lightning invoice, then to a Lightning address | "That is not an on-chain Bitcoin address" both times; nothing sent. Two tests | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D16 | Refunds to a Bitcoin address with one character changed | "That is not an on-chain Bitcoin address"; nothing sent | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D17 | Refunds to an address from another network | "That is a regtest address. Enter a mainnet Bitcoin address." (on regtest, the mainnet one); nothing sent | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D18 | Refunds to a valid address | "Refund Sent!" with a transaction ID | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] |
| D19 | Sends everything to a Bitcoin address, Chrome to Safari and back (on mainnet, B to A only) | The wallet is emptied and the other receives it, minus fees, never more | mainnet + regtest, on-chain run | mainnet + regtest, paid [2] [4] |
| D20 | Leaves the claim limit at Glow's default (500 sats) and receives a deposit | It claims itself, early or Standard, whichever Lightspark offers within the limit; nothing reports a failure, and no toast announces it. Skipped when the network's fees make every held deposit unclaimable: a claim over 500 sats, or less than dust left after it | mainnet + regtest, on-chain run [5] | mainnet + regtest, paid [2] |
| D21 | Has never rejected a deposit | No "Get Refund" anywhere | mainnet + regtest | mainnet + regtest [6] |

**Notes**

1. Regtest deposits show up already confirmed. Flows that need a deposit still confirming therefore stay on mainnet.
2. On mainnet, this is an on-chain flow and costs money.
3. Needs Lightspark's answer held back in the browser, which the phone cannot do.
4. On the phone, D19 sends from the phone to B and back. On mainnet it runs from B to the phone only.
5. On mainnet, D20 covers the refund and the Send All coming back to A. It may pay for early delivery, up to 500 sats a deposit.
6. On the phone, D21 runs only while phone wallet A has never rejected a deposit there.

The green message and the approval panel can never be seen together for the same deposit. The panel exists *because* the automatic claim was stopped.

D9 is the positive outcome of the approval panel and D12 its negative. The fee limit decides which way a deposit goes: held (D9, the red message) or claimed by itself (D20, no message).

---

## E. Stable balance

The pill beside the balance converts the wallet between bitcoin and a USD-pegged token. Real money moves and a fee is charged, so the user has to be told first. The behaviour is specified in glow-web's [stable balance spec](https://github.com/breez/glow-web/blob/main/docs/stable-balance-spec.md).

**If E3 or E6 fails, the whole run stops there.** Wallet A may be half-converted or left in dollars, and every later test reads A's balance in sats.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| E1 | Taps the pill the first time, taps Enable, cancels, taps it again | First the "Stable Balance" explanation with Enable and Cancel; then "Convert to USD" with "Conversion fee: ₿ …", in sats, above Confirm; the second tap goes straight to the fee; nothing moves | mainnet, paid [1] [2] | mainnet, paid |
| E2 | Backs out | The balance is untouched | mainnet + regtest, paid | mainnet + regtest, paid |
| E3 | Converts to USD | The wallet holds dollars, and a new conversion is listed, done (its pending moment is noted when seen: on mainnet it can finish within a second) | mainnet, paid [3] | mainnet, paid |
| E4 | In USD, is paid 5 sats by B (the amount switched to ₿ first) | The 5 sats stay bitcoin: "₿ … change" under the balance, at least 5, and the dollar amount unchanged | mainnet, paid [4] | mainnet, paid |
| E5 | Opens the conversion's own line (found by name, not as the newest) and taps "Conversion Details" | "Initial Amount" in ₿ and "Converted Amount" in $ | mainnet, paid | mainnet, paid |
| E6 | Converts back | The wallet holds bitcoin again: the sats come back, not only the switch | mainnet, paid [3] | mainnet, paid |
| E7 | Looks at the pill | It names which way it would convert | mainnet + regtest, paid | mainnet + regtest, paid |
| E8 | Taps the pill on the empty wallet | "Balance too low to convert: it will remain as change"; Cancel leaves it in bitcoin | mainnet [1] | mainnet [5] |
| E9 | Taps the pill on a wallet holding fewer sats than the conversion minimum (about $0.82, some 1 870 sats on 2026-12-16) | "Balance too low to convert: it will remain as change", no fee quoted; Cancel leaves it in bitcoin, the balance unchanged | mainnet [6] | mainnet [6] |
| E10 | Switches to USD while the conversion provider can't be reached | "Switched to USD, but your balance hasn't converted yet. Glow will retry automatically." with OK; then back to bitcoin, nothing converted | mainnet, paid [7] [8] | — [9] |
| E11 | The same, then taps "Not converted" under the balance | "Balance to Convert": the amount, the next attempt, and "This amount hasn't converted to USD yet. Glow will retry automatically."; then back to bitcoin | mainnet, paid [7] [8] | — [9] |

**Notes**

1. Regtest has no USD token, so this flow runs on mainnet only.
2. On regtest, after Enable, E1 would say "Couldn't estimate fee".
3. The conversion fee is capped: E3 at 400 sats, E6 at $0.50.
4. B pays A 5 sats, within the pair.
5. On the phone, E8 runs while phone wallet A is empty.
6. Runs on a wallet holding 1–500 sats: wallet B on the laptop, phone wallet A on the phone. Skipped otherwise.
7. Needs wallet A holding at least the conversion minimum. Skipped when Glow says the balance is too low.
8. Spends nothing: the provider is blocked in the browser, so the conversion fails at its price, before anything is sent.
9. Needs the provider blocked in the browser, which the phone cannot do.

When E3 or E6 fails, nothing else starts. The report covers what ran up to that point, and a desktop notice says why. The tester puts A right by hand; until then the plan refuses mainnet ("wallet A is held in dollars"). A conversion skipped because its fee was over the cap converted nothing, so the run goes on.

---

## F. Cross-chain USDC/USDT

This group covers dollars arriving from another chain (F1 to F14) and leaving to one (F15 to F32). Dollars work on mainnet only: Glow switches them off elsewhere, so the steps past the amount run on mainnet. Only F30 to F32 move real money, to the tester's own Ethereum address, and only on their yes for the run.

**Receiving (F1 to F14)** uses the USD tab on Receive. Someone pays in USDT or USDC from a chain they already hold it on; Glow gives them a deposit address on that chain, and a provider bridges it in. Nothing here moves money: asking for a deposit address reserves one with the provider, and the wallet stays empty.

**Sending (F15 to F26)** covers the USD side of Send, up to the quote. On mainnet the addresses typed are the tester's own, and nothing is ever sent to them.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| F1 | Opens the USD tab, types 25, clears it | The amount field shows; Continue is off, on at 25, off again when cleared | regtest | mainnet + regtest |
| F2 | Taps the dollar presets | They fill the amount | regtest | mainnet + regtest |
| F3 | Continues to the coin step, goes back, then to bitcoin | Bitcoin still works: its address shows | mainnet | mainnet |
| F4 | Types 0, then (separately) letters | 0: Continue stays off. Letters: not taken, the field stays empty, Continue off. Two tests | regtest | mainnet + regtest |
| F5 | Types a minus | Dropped as it is typed (#472) | regtest | mainnet + regtest |
| F6 | Types `5,50` | Taken as 5.50 (#472) | regtest | mainnet + regtest |
| F7 | Types 1.237, then 10.55 | Cents stop at two: 1.23 (the third decimal is never taken), 10.55 | mainnet | mainnet |
| F8 | Opens the coin step | USDC and USDT are both offered, and neither is chosen for the user | mainnet | mainnet |
| F9 | Opens the network step for each coin | Each lists its networks and names which coin they are for; Ethereum is among them | mainnet | mainnet |
| F10 | Picks USDC on Ethereum | A deposit address appears, with the coin, the chain and what will arrive | mainnet | mainnet |
| F11 | Reads the deposit figure against the amount typed | It is at least the amount asked for, and near it — the flow is exact-in, so the network's costs sit on top | mainnet | mainnet |
| F12 | Asks to receive USDC | Only networks the wallet can land are listed (#449, #452). Weak today: it asserts only that no row says it is unsupported | mainnet | mainnet |
| F13 | Reaches the deposit address | It has a back arrow, and back returns to the networks (#448) | mainnet | mainnet |
| F14 | Asks to receive $0.10, then (separately) $1,000,000, on USDC/Ethereum | "Amount too small for this route." / "Amount too large for this route."; no deposit address. Two tests | mainnet | mainnet |
| F15 | Reads the destination field | It says it takes dollar addresses | regtest, paid | mainnet + regtest, paid |
| F16 | Pastes an Ethereum address | It reaches the dollar amount screen | regtest, paid [1] | mainnet + regtest, paid |
| F17 | Pastes a Solana address | It reaches the dollar amount screen | regtest, paid [2] | mainnet + regtest, paid |
| F18 | Taps each dollar preset offered (they follow the balance) | It fills the amount | regtest, paid [1] | mainnet + regtest, paid |
| F19 | Looks for Send All | Offered for dollars too | regtest, paid [1] | mainnet + regtest, paid |
| F20 | Sends $5 to an Ethereum address ($3 if A holds too little; the route minimum was under $1) and continues | The quote: what arrives, the chain, the provider, the address and the fee, Send ready; never tapped | mainnet, paid [3] [9] [1] | mainnet, paid |
| F21 | Closes that quoted send | No money moved | mainnet, paid [3] [9] [1] | mainnet, paid |
| F22 | Enters zero dollars, then letters | Neither can go on | regtest, paid [1] | mainnet + regtest, paid |
| F23 | Types a minus sign | Dropped, rather than sending backwards | regtest, paid [1] | mainnet + regtest, paid |
| F24 | Types $1,000,000 to send | "Amount exceeds available balance", Continue off | regtest, paid [3] [1] | mainnet + regtest, paid |
| F25 | Backs out of a dollar send | Nothing is started | regtest, paid [1] | mainnet + regtest, paid |
| F26 | Sends dollars and the quote fails | Try Again spans the width, Change Amount sits under it (#447). Nothing is sent | mainnet, paid [3] [1] | mainnet, paid |
| F27 | Is paid dollars from another chain, then opens the payment | It lands as sats (or dollars in USD mode); the payment reads "USD Transfer" with the sent amount and coin, the network and a transaction ID | manual [4] | — [5] |
| F28 | Sends $0.10 to an Ethereum address | "This amount is too small for the available routes. Try sending a larger amount."; no quote. The route minimum moves with the fee on Ethereum ($0.50 refused, $1 quoted) | mainnet, paid [3] [1] | mainnet, paid |
| F29 | Asks for dollars, then (separately) sends dollars, where cross-chain is switched off | "USD payments are disabled", in Glow's words, not the SDK's; no route or quote. Two tests | regtest [6] | regtest [6] |
| F30 | Sends $2 in USDC to their own Ethereum address | Glow says it went; within 30 minutes the address holds at least the quote's "Receiving" more (read from a public Ethereum node); once there, its details still give the Conversion ID, which support traces it by | mainnet, paid, needs yes, Chrome only [7] | mainnet, paid, needs yes |
| F31 | The same in USDT | As F30 | mainnet, paid, needs yes, Chrome only [7] | mainnet, paid, needs yes |
| F32 | Sends everything as USDT with Send All to their own Ethereum address (one coin is enough: Send All works the same for both) | Glow says it went; the wallet holds nothing; it arrives as in F30 | mainnet, paid, needs yes [8] | mainnet, paid, needs yes [8] |

**Notes**

1. On mainnet, the address used is the tester's own Ethereum address, `GLOW_OWN_USD_ETHEREUM`.
2. On mainnet, the address used is the tester's own Solana address, `GLOW_OWN_USD_SOLANA`.
3. Spends nothing.
4. The tester sends from their own wallet. See "Still by hand, and why" below.
5. Manual, on the laptop.
6. This flow is about cross-chain being switched off, as it is everywhere but mainnet.
7. Runs once, only on the tester's yes for the run (`GLOW_CROSS_CHAIN_OK=1`). It sends to their own Ethereum address, at most $2 plus a fee under $0.50, set aside at the day's bitcoin price; a higher fee skips it.
8. Also needs the tester's own yes for Send All (`GLOW_CROSS_CHAIN_SEND_ALL_OK=1`). It empties wallet A.
9. Needs wallet A holding at least $3.50, about 8 000 sats at the day's price. Skipped below it.

F27 stays manual: it needs a real USDT or USDC payment to have landed.

### What these found

The chains and providers offered are discovered live and change over time; glow-web's [cross-chain testing guide](https://github.com/breez/glow-web/blob/main/docs/cross-chain-testing.md) lists them. A receive always settles in sats: a $25 request asks the sender for a little more (about $25.16) to cover the network's costs (see [decisions](decisions.md#answered)).

### Still by hand, and why

Anything past the address needs someone to actually send (F27). The tester sends from their own wallet. The address is new on every request, so an old one is never reused. What lands can differ from the figure shown: the sender sets the amount in their own wallet, and Glow credits what arrives (a technical limit, not a bug); bitcoin deposits are exact.

---

## G. Balance and payment history

This group covers what the wallet shows: the balance, in the chosen currencies, and the payments. Each payment must say afterwards what it was. The key risk is a balance or payment that reads wrong.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| G1 | Reloads wallet A, which has history | The syncing label gives way to the balance label, and the payment list fills in | regtest, paid [1] | mainnet + regtest, paid [2] |
| G2 | A wallet with history | Newest first, each showing its amount | regtest, paid | mainnet + regtest, paid |
| G3 | Opens a payment | Sees what happened | regtest, paid | mainnet + regtest, paid |
| G4 | Scrolls a long list | The balance stays reachable | regtest, paid | mainnet + regtest, paid |
| G5 | A large balance | Grouped and readable, no commas | regtest, paid | mainnet + regtest, paid |
| G6 | Taps the amount under the balance | Cycles through the chosen currencies and back round | regtest, paid [1] | mainnet + regtest, paid |
| G7 | Reorders them | The first chosen is the one shown first | regtest, paid [1] | mainnet + regtest, paid |
| G8 | Pulls down on the payments list | It refreshes | regtest | mainnet + regtest |
| G9 | Pulls down while the network is cut off | The spinner still lets go | regtest | mainnet + regtest |
| G10 | Opens a Lightning payment they sent, whose description has emojis ("Lunch with Ana 🍝☕") | The description exactly, emojis included; amount, fee, date, invoice, preimage | regtest, paid [3] | mainnet + regtest, paid |
| G11 | Opens a Lightning payment received, whose description has emojis ("Refund from Ana 💸✅") | The description they were given, exactly, emojis included | regtest, paid [3] | mainnet + regtest, paid |
| G12 | Opens any payment | Amount, date and a title, always — and no network row on a payment that is not cross-chain | regtest, paid | mainnet + regtest, paid |
| G13 | Has many payments | Every row says how much | regtest, paid | mainnet + regtest, paid |
| G14 | Presses Back on a payment's details | The details close; the list is where it was | — | mainnet + regtest |
| G15 | Sets Glow to Arabic in Settings, then looks at the payments list | The page lays out right to left, and each amount still reads left to right: the sign, ₿, then the digits. Ends back on English | regtest, paid [1] | — [4] |
| G16 | Shows the wallet in yen alone | The amount under the balance is whole yen: the sign and the digits, thousands grouped with a space (glow-web #624), no point and no decimals. Ends back on dollars | regtest, paid [1] | mainnet + regtest, paid |
| G17 | Sets Glow to German in Settings, opens Glow again, looks at the amount under the balance | The dollar sign comes after the amount, with a space, as German writes it: "0.90 $" (the digits keep their point). Ends back on English | regtest, paid [1] | mainnet + regtest, paid |
| G18 | Sets Glow to Arabic in Settings, opens Glow again, looks at the amount under the balance | The dollar sign comes first, on the left of the amount, as Arabic readers expect: "$0.90" (the digits keep their point). Ends back on English | regtest, paid [1] | — [4] |

**Notes**

1. On mainnet this runs on wallet A and spends nothing.
2. On the phone, the reload is closing and reopening the app.
3. Pays 5 sats to B.
4. The phone does not run this: the check needs where each character sits on screen.

Rows with — under Runs on are phone-only; their automation runs from the tester's machine and is not in this repo.

G15, G17 and G18 set Glow to another language in Settings (Arabic, German). Each ends by picking English again, on screen.

The **pill** beside the balance and the **amount** under it are different controls. The amount cycles the display (G6, G7). The pill converts the wallet, which is group E.

The confirm screen does not carry the description on purpose: payment details is where it lives. Only **Amount** and **Date & Time** are on every payment, plus the sheet's title. Fee shows only behind `!dest && feeDisplay`, so a cross-chain payment has none. Network and the external Transaction ID show only on cross-chain payments.

---

## H. Settings, buying bitcoin, error messages

This group covers Settings, Buy, and what the app says when something goes wrong. The key risks are a setting that does not stick and a user sent to the wrong place to buy. What a test changes is put back afterwards.

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| H1 | Opens Settings | Backup, Display (Fiat Currencies marked with the sign of the currency in use, $; Buy Bitcoin with ₿; Language among its rows, naming the one in use), Automatic Claims, Diagnostics, Account | regtest | mainnet + regtest |
| H2 | Reorders currencies | The new order sticks | regtest | mainnet + regtest |
| H3 | Deselects every currency | The balance still works | regtest | mainnet + regtest |
| H4 | Changes the claim fee limit | Kept after saving | regtest | mainnet + regtest |
| H5 | Switches fee limit type | Each offers its own input | regtest | mainnet + regtest |
| H6 | Downloads logs | Gets a file | regtest | mainnet + regtest [1] |
| H7 | Looks for the version | Finds it | regtest | mainnet + regtest |
| H8 | Opens the deletion guide | It opens | regtest | mainnet + regtest |
| H9 | Opens Settings → Buy Bitcoin | MoonPay, Cash App and Mt Pelerin are listed, all switched on; Cash App and Mt Pelerin are marked "Mainnet only" off mainnet | mainnet + regtest | mainnet + regtest |
| H10 | Chooses several currencies | All of them stay chosen | regtest | mainnet + regtest |
| H11 | Is a normal user | Never sees the developer rows, and the version does not say "dev"; Unilateral Exit is offered all the same | regtest | mainnet + regtest |
| H12 | Cancels the share sheet when exporting logs | That is the end of it: no second sheet, no download (#455) | regtest | mainnet + regtest |
| H13 | Puts a negative and letters into the fee limit | Neither is kept: Save stays dead while the value is not a limit | regtest | mainnet + regtest |
| H14 | Taps Buy | A choice of MoonPay, Cash App and Mt Pelerin | mainnet | mainnet |
| H15 | Picks MoonPay, taps $50, Continue | Lands on moonpay.com, and nowhere else | mainnet | mainnet |
| H16 | Backs out | Nothing started | mainnet | mainnet |
| H17 | Loses connection | Told they are offline, balance does not change on its own | regtest | mainnet + regtest |
| H18 | Reconnects | The warning clears without a refresh | regtest | mainnet + regtest |
| H19 | Opens Glow with the browser's storage blocked | Glow's crash screen shows "Could not open Glow", not hidden under the loading screen, and its Error row opens to the error with a Copy button | regtest | — [2] |
| H20 | Copies something | A toast appears and goes away on its own | regtest | mainnet + regtest |
| H21 | Opens Receive, Send and Settings | The browser blocks nothing under Glow's security rules | mainnet + regtest | — [3] |
| H22 | Puts zero, then letters, into the Cash App amount | Continue stays off; the field says it counts in sats | mainnet | mainnet |
| H23 | Enters a Cash App amount and taps Continue | A Cash App link and QR appear, its invoice a Flashnet order's (a swap), not the wallet's own; the balance does not move | mainnet | — [4] |
| H24 | Picks MoonPay | Asked for an amount in dollars ("Enter amount in USD"), with $50, $100 and $200, and "Arrives as bitcoin within minutes. MoonPay shows its fees at checkout." | mainnet | mainnet |
| H25 | Enters $10 for MoonPay and taps Continue | "Amount must be at least $20"; MoonPay does not open | mainnet | mainnet |
| H26 | In USD mode, picks MoonPay | "Arrives in your USD balance within minutes. MoonPay shows its fees at checkout." | mainnet [5] | mainnet |
| DEV-H27 | Taps the version twice | A countdown says how many taps remain. Won't fix (#556): half of it under the Save Changes bar | regtest [6] | mainnet + regtest |
| DEV-H28 | Taps it five times | Developer mode is on, the rows appear | regtest [6] | mainnet + regtest |
| DEV-H29 | Reloads afterwards | Still on: a deliberate choice is remembered | regtest [6] | mainnet + regtest [7] |
| DEV-H30 | Taps five more times | Off again, the rows go. Won't fix (#555): after a network switch it comes back on when Settings reopens | regtest [6] | mainnet + regtest |
| DEV-H31 | Taps slowly, with a pause | The count resets, nothing is switched on by accident | regtest [6] | mainnet + regtest |
| DEV-H32 | Visits with `?dev=true`, then without | Works on the visit, deliberately forgotten after: a shared link must not leave these on for good | regtest [6] | — [8] |
| DEV-H33 | Changes the sync interval | Kept after saving | regtest [6] | mainnet + regtest |
| DEV-H34 | Sets a custom LNURL domain | Kept after saving, then cleared so the wallet's Lightning address works again | regtest [6] | regtest |
| DEV-H35 | Exports the database | Gets a file | regtest [6] | mainnet + regtest [1] |
| DEV-H36 | Looks at the network switch | It agrees with the network in use. Being told the wrong one is how someone sends real money by mistake. | mainnet + regtest [6] | mainnet + regtest |
| DEV-H37 | Flips Prefer Spark | It holds what it is set to | regtest [6] | mainnet + regtest |
| DEV-H38 | Opens the fee-limit types | "Network + leeway" is offered here and never to a normal user | regtest [6] | mainnet + regtest |
| H39 | Presses Back on the home screen with nothing open, then reopens Glow | Glow goes to the background, not closed: it comes back on the wallet without loading again | — | mainnet + regtest |
| H40 | Selects a label on Send's amount step, then the address beside it (a double click; on the phone a long press) | The label can't be selected; the address can, whole | regtest | mainnet + regtest |
| H41 | Taps the scan button and closes the scanner | Its corners go back as they were, not left lit | — | mainnet + regtest |
| H42 | Opens Settings → Language (under Display), picks Deutsch, goes back; then English | A page of Glow's languages, English chosen, none marked "(unreviewed)"; Deutsch turns Glow German at once (the page reads "Sprache", Settings "Einstellungen"), English turns it back | regtest | mainnet + regtest |
| H43 | Holds the Settings title for two seconds, in English; separately, in German, and taps the chip that comes up | English: nothing comes up. German: "Translation Feedback" (in German) opens on the text held: shown as the current translation, and below it already in the suggested translation field, its Send off until that wording is changed; closed, nothing is sent. Two tests | regtest [9] | mainnet + regtest [10] |
| H44 | In German, types a better wording for the Settings title and taps Send | The feedback goes out once, with the language, the text held, its key and the wording typed; the sheet closes | regtest [11] | — [12] |
| H45 | The same, with the feedback service unreachable | The sheet stays open, the wording kept, Send ready to try again | regtest [13] | — [14] |
| H46 | In German, leaves the wording as it is, types why it should change under "Explanation" (in German) and taps Send | The feedback goes out once, with the wording unchanged and the explanation; the sheet closes | regtest [11] | — [12] |
| H47 | Chooses euros alone, then opens Settings | The Fiat Currencies row is marked €, not $. Ends back on dollars | regtest | mainnet + regtest |
| H48 | Sets Glow to German in Settings, then opens the currencies page ("Fiat-Währungen") | The currencies are named in German: the dollar is "US-Dollar", not "US Dollar". Ends back on English | regtest | mainnet + regtest |
| H49 | Chooses Saudi riyals alone, then opens Settings; separately, UAE dirhams alone | The Fiat Currencies row is marked with the currency's official sign, drawn in Glow's own font for it, not with the currency code. Ends back on dollars. Two tests | mainnet + regtest [15] | mainnet + regtest [15][16] |
| H50 | On the currencies page, drags the first chosen currency by its handle onto the last (in Chrome a touch, in Safari the mouse) | It lands last, and stays there after leaving the page and coming back. Ends back on dollars | regtest | mainnet + regtest [17] |
| H51 | Sets Glow to Arabic in Settings, then opens the side menu | The menu sits on the right of the screen, not the left. Ends back on English | regtest | mainnet + regtest |
| H52 | Taps Support at the foot of the side menu, in English; separately, with Glow set to German in Settings | English: Glow's support page, "Glow Support". German: the support page in German, "Glow-Support", its steps naming Settings as Glow does on screen, "Einstellungen". Ends back on English. Two tests | regtest | mainnet + regtest |
| H53 | Picks Mt Pelerin | Asked for an amount in dollars ("Enter amount in USD"), with $50, $100 and $200, and "Arrives as bitcoin. Mt Pelerin shows its fees at checkout." | mainnet | mainnet |
| H54 | Picks Mt Pelerin, taps $50, Continue | Lands on mtpelerin.com, and nowhere else | mainnet | mainnet |
| DEV-H55 | Flips Prefer Spark and saves, leaving Sync interval and Custom domain untouched | Reopened, Sync interval and Custom domain are still empty, Glow's defaults shown in them only as hints (on mainnet the domain hint is breez.cash): only what was changed is kept | regtest (developer mode) | mainnet + regtest |

**Notes**

1. On the phone, the file comes through Android's share menu: the log file for H6, the database file for DEV-H35.
2. The phone does not run this: the app has no browser storage to block.
3. The phone does not run this: the check needs the browser's console.
4. The phone does not run this: it opens the Cash App app, which is not available in the tester's region.
5. Runs on the empty wallet, switched to USD with nothing to convert, and back.
6. Developer mode: runs only with `npm run qa:dev`.
7. On the phone, the reload is closing and reopening the app.
8. The phone does not run this: the app has no address bar.
9. Every feedback is caught in the browser.
10. On the phone, the hold is a long press, and the sheet is closed before Send.
11. The feedback service is played in the browser, so nothing reaches the team.
12. The phone does not run this: it needs a played service.
13. The feedback service is refused in the browser.
14. The phone does not run this: it needs the service refused in the browser.
15. Saudi riyals run on mainnet only, because regtest's currency list has none.
16. On the phone, the sign is checked on screen.
17. On the phone, a finger drags the handle.

Rows with — under Runs on are phone-only; their automation runs from the tester's machine and is not in this repo.

H41 is the phone's own: a tap on a touch screen used to leave the scanner's corners lit. A mouse on the laptop can't show that.

**Language and translation feedback** (H42 to H46, H48, H51, H52). Language, a row under Display, opens a page of Glow's languages for everyone; developer mode adds languages not yet ready. In any language but English, holding Glow's text for two seconds offers a "Translation Feedback" chip. Its sheet shows the text as the current translation, starts the suggested translation with it, has an Explanation field, and sends either or both to the team.

No test lets feedback reach the team: each one is caught in the browser, then answered (H44, H46) or refused (H43, H45). The currencies page names each currency in the language in use (H48). In Arabic the side menu opens on the right (H51). Support opens the support page in the language in use; in English it is the page the app stores link to (H52).

**Buying.** The purchase itself is MoonPay's or Mt Pelerin's flow, not Glow's (H15, H54). Sending a user to the wrong place is Glow's to get wrong, so the test stops there. Cash App and Mt Pelerin are correctly filtered out on anything but mainnet.

**Developer mode** (`DEV-`): DEV-H27 to DEV-H32 turn it on and off; DEV-H33 to DEV-H38 and DEV-H55 are the developer settings. It sits behind `?dev=true` or five taps on the version row, so a failure there says nothing about what users see. H11, in the normal run, checks that the rows stay hidden from a normal user.

---

## I. Unilateral exit

This group covers leaving Spark without its operators, for the day Spark stops running. Someone opening this screen is already having a bad day, so what it says before anything starts matters more than usual. Not tested on mainnet at all: all of I runs on hosted regtest except Recover Funds I26–I34 on the local setup, and the exit itself (I19–I21, I24) runs only after the tester's yes. The rebuild tests (I22, I23) run every time, on a throwaway wallet.

The exit is in Settings for every user, developer mode or not, and these tests open it as a user would. The behaviour is specified in glow-web's [unilateral exit spec](https://github.com/breez/glow-web/blob/main/docs/unilateral-exit-spec.md).

**Recover Funds** (#515) covers funds outside the balance: a leaf the operators' watchtower moved on-chain. It shows as a "Recoverable Funds" row and is sent to a Bitcoin address, co-signed by the operators or with an exit fee. Only our own operators can be made to move a leaf, so these tests are local only. They follow the cases in glow-web's [Recover Funds testing guide](https://github.com/breez/glow-web/blob/main/docs/recoverable-funds-testing.md): Case 1 is I26, Cases 2a to 2g are I27 to I33.

**On regtest** the exit is carried out on a wallet of its own (see the runbook). The run pays the exit fee from the faucet and stops before "Exit Spark" (I18). On the tester's yes, the exit starts (I19 to I21) and a timer follows it until the money is back (I24).

| ID | User does | Must be true | Runs on | Phone |
|---|---|---|---|---|
| I1 | Opens it from Settings | Settings marks it as a last resort; the exit then gives the warning and the three things they need: fees from another wallet, a destination, days of waiting | regtest [1] | regtest |
| I2 | Continues | Asked where the money should go, with paste and scan | regtest [1] | regtest |
| I3 | Continues with nothing entered | Still asking. An exit with nowhere to send the money is the worst outcome on this screen. | regtest [1] | regtest |
| I4 | Enters nonsense | "That is not an on-chain Bitcoin address"; the fee step is not reached | regtest [1] | regtest |
| I5 | Enters a testnet address | "That is a signet address. Enter a regtest Bitcoin address." (testnet and signet share the tb1 prefix, so "testnet" is right too); the fee step is not reached | regtest [1] | regtest |
| I6 | Enters a mainnet address | "That is a mainnet address. Enter a regtest Bitcoin address."; the fee step is not reached | regtest [2] | regtest |
| I7 | Enters a real address on the empty wallet, chooses Slow, taps Get Quote | "Nothing here to exit", and nothing suggests an exit is under way | regtest [1] | — [3] |
| I8 | Walks away mid-exit | An ordinary wallet, not a half-exited one | regtest [1] | regtest |
| I9 | Opens Advanced on the exit's first screen, taps Save exit data | A backup file downloads, `<time>_glow_unilateral_exit_backup.zip`, holding the exit's data (`exit-state.json`) | regtest [1][4] | regtest |
| I10 | Restores that same file | "Nothing new in that backup: Glow already holds it." | regtest [1][4] | regtest |
| I11 | Restores it on another wallet, the empty one | "That backup belongs to a different recovery phrase." | regtest [1][4] | — [5] |
| I12 | Restores a file that is not a backup | "That file is not a Glow unilateral exit backup." Its red, and on the phone's running exit its place below the buttons (seen only after scrolling), are an accepted exception, see decisions | regtest [1][6] | regtest |
| I13 | Has money, enters the destination | Three fee rates, Slow, Medium and Fast, each in sat/vB | regtest [1][7] | regtest [8] |
| I14 | Chooses Slow, taps Get Quote | "You'll receive", the balance, the sweep fee, the exit fee and the destination; a warning when part of the balance stays behind | regtest [1][7] | regtest [8] |
| I15 | Continues from the quote | "Send from another wallet" with the exit fee, the fee address and "Waiting for your payment". Then Cancel exit | regtest [1][7] | regtest [8] |
| I16 | Taps Copy beside the exit fee address | The clipboard holds the whole fee address. Then Cancel exit | regtest [1][7] | regtest [8][9] |
| I17 | Pays half the exit fee, from the faucet | "₿… received" under the fee, and the rest still asked for: at least what is left, less than the whole fee. Then Cancel exit; what was paid counts toward I18 | regtest [10] | regtest [8][11] |
| I18 | Pays the exit fee, from the faucet | Once it confirms: "Exit fee received" and "Exit Spark", which is not tapped | regtest [10] | regtest [8][11] |
| I19 | Taps Exit Spark, after the tester's yes | The progress screen: the amount on its way, days left, processed transactions, the status, and "You can close this. Open Glow regularly until the exit finishes." | regtest, needs yes [12] | regtest, needs yes [13] |
| I20 | Closes the sheet and comes back | The exit carries on: "Transactions in progress" in the list, the same exit on the progress screen (#434) | regtest, needs yes [12] | regtest, needs yes [13] |
| I21 | Opens Advanced on the running exit, taps Save exit data | A backup file downloads, holding the copy the exit was built from | regtest, needs yes [12] | regtest, needs yes [13] |
| I22 | On a running exit, taps Rebuild at a higher fee | Slow is offered above the rate the exit runs at | regtest [14] | regtest, needs yes [15] |
| I23 | Takes Slow, Get Quote, Continue; when "The exit needs more", tops up from the faucet (again if the amount asked goes up) and taps nothing | Once the top-up confirms, the exit carries on by itself: the progress screen again, with no tap on Continue Exit, running at a higher rate than it started at | regtest [14] | regtest, needs yes [15] |
| I24 | Waits it out | The exit listed as finished, its details adding up to what it received: Balance Exited, Exit Fee Paid, Network Fees and any Unspent Exit Fee, down to Received; the date, the recipient, the exit fee address and every transaction that paid it; those transactions confirmed on-chain; the money back in the wallet as a deposit | regtest, needs yes [16] | regtest, needs yes [17] |
| I25 | Opens a wallet with nothing outside its balance (the empty wallet), developer mode off | No Recoverable Funds row and no Recovery group: the list says "No payments yet" | regtest [1] | — [18] |
| I26 | Has a leaf the watchtower moves on-chain while their exit runs | It comes back inside the exit, co-signed, never as Recoverable Funds; with the operators down, nothing is dropped and the row keeps its amount until they return. Two tests | local | — [19] |
| I27 | Has funds outside the balance | A "Recoverable Funds" row with the amount and "Tap to recover" under "Recovery", hidden beside a pending recovery; beside a running exit, under "Unilateral Exit", only the new funds and no "Tap to recover". Two tests | local | — [19] |
| I28 | Recovers funds the operators co-sign | "Funds sent", landed after one block, the details adding up, also for a leaf put on-chain by its own transaction (SDK #1249). Operators down before the quote: "Nothing can be recovered right now", offered again once they are back; after it: "Could not recover the funds", Recover Funds tries again. The sheet closed during the build keeps the recovery. Six tests | local | — [19] |
| I29 | Recovers funds that need an exit fee | It waits for the fee, then runs to the end. Reloaded, half paid ("Send ₿… more"), cancelled (the coins stay at the fee address); the indexer down at the start: "Nothing can be recovered right now", nothing sent; the watchtower winning midway: rebuilt with no card. Four tests | local | — [19] |
| I30 | Has the exit fee already at the fee address | The same rate again opens on "Exit fee received", nothing to send; Recover Funds starts it | local | — [19] |
| I31 | Recovers both kinds at once | The co-signed part goes out first, the rest waits for the exit fee; operators refusing to co-sign: Glow goes on with the exit-fee part; the sheet closed after the co-signed part: both rows listed. Two tests | local | — [19] |
| I32 | Asks to recover when nothing, or not everything, can be | Funds the fee would eat are not offered; already recovered elsewhere: "Nothing left to recover"; at a high rate: "Some funds stay behind"; the indexer down at the quote: the usual review. Four tests | local | — [19] |
| I33 | Speeds up a recovery held out of blocks | Rebuilt at a higher fee. Operators refusing: "Could not continue the recovery"; a rate that eats a leaf: "Nothing to rebuild right now"; the original confirming first closes the sheet. With an exit-fee part: "The recovery needs more" with its breakdown, "Network fees went up", and a top-up seen before it confirms ("Exit fee sent", "Waiting for a confirmation"), then it continues by itself. Three tests | local | — [19] |
| I34 | Has a refund the watchtower publishes while their exit runs | It counts as progress on the exit | local | — [19] |
| I35 | Opens their wallet in a new browser while the operators can't be reached, restores the exit data | "Restored N leaves. You can start the exit." | regtest [1][4][20] | — [21] |
| I36 | On a passkey wallet, starts an exit while the chain can't say whether its outputs are spent | Its row reads "Update needed" / "Tap to update"; tapped, "Glow couldn't check part of your exit on-chain. Please update your unilateral exit to continue." and "Update & Continue Exit" | regtest, Chrome only [22][23] | — [24] |
| I37 | Taps Update & Continue Exit, the passkey approving | The exit runs on, nothing left unchecked: its row reads "Transactions in progress" again | regtest, Chrome only [22][23][25] | — [24] |
| I38 | On a passkey wallet whose exit waits for the update, taps nothing while the chain answers again | The exit runs on by itself, nothing left unchecked: its row reads "Transactions in progress" again | regtest, Chrome only [26][27] | — [24] |

**Notes**

1. Regtest only, because the exit is not tested on mainnet.
2. Regtest only, because the test is about regtest itself.
3. The phone does not run this: it needs an empty wallet, and phone wallet A holds faucet coins on regtest.
4. Runs on the regtest pair, A in Chrome and B in Safari. Nothing is paid.
5. The phone does not run this: it needs a second wallet on the phone.
6. Runs on the empty wallet.
7. Runs on the exit wallet, with the exit wallet's own address as the destination.
8. On the phone, this runs on phone wallet A.
9. On the phone, the copy is checked by pasting it into Send.
10. Regtest only, because regtest is where the exit is carried out.
11. The exit fee is paid from the faucet.
12. GitHub starts it every Friday on a wallet of its own, with no yes needed (see the runbook). On a laptop: `npm run exit:start`.
13. This holds phone wallet A on regtest for days.
14. Runs on a throwaway wallet (see the runbook).
15. On the phone, this runs on a throwaway wallet, and phone wallet A is restored afterwards.
16. GitHub follows the weekend's exit, and Monday's report says how it ended. On a laptop the timer follows it. It takes two to four days.
17. The laptop timer opens the app, so the phone stays on the cable.
18. The phone does not run this: it needs a wallet with no payments.
19. Local only: the app can't reach the local setup.
20. The browser refuses the three operators.
21. The phone does not run this: it needs the operators blocked in the browser.
22. Runs on a throwaway passkey wallet.
23. The browser refuses the chain's spend lookups from the exit's start until Glow asks for the update. Once the chain answers, Glow settles such a step without an update.
24. The phone does not run this: it needs the chain's lookups refused in the browser.
25. The chain's lookups are let through just before the tap.
26. Runs on a second throwaway passkey wallet.
27. The chain's lookups are refused as in I36 until "Update needed" shows, then let through.

### Where else an address is taken

| Surface | Code | State |
|---|---|---|
| Send | — | Refuses, naming the network (#451). C71, C72. |
| Unilateral Exit | — | Refuses, naming the network (#451). I5, I6. |
| Get Refund | — | Same check. D17. |
| QR scanner | `WalletPage.tsx:244` | Parses, then hands the raw text to Send, so it inherits Send's behaviour. On the laptop no camera can be driven; the phone's own camera is C88 to C90. |
| Contacts | `ContactsSubView.tsx:78` | **Not affected.** `isValidLightningAddress` gates the form before the parse, so a bitcoin address of any network is refused on format. |

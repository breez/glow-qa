# Glow Android app test plan

The Android app's own track: what the app does differently from the web, a few checks that money works inside the app, and a tour of its screens. Everything else the app shares with the web, screen for screen, so the [web plan](test-plan.md) covers it. A check has the same ID here as in the web plan.

## Every morning

- **When:** weekdays at 07:15 Bulgarian time (05:15 UTC), on its own GitHub machine, next to the web run. Free: the repository is public.
- **The app:** the newest Android build of glow-app: the same file that goes to Google Play, which the app's CI keeps for 30 days with every release build. It is installed on an Android emulator, so a new build is tested the morning after it is made.
- **Network:** regtest, fake money, with two wallets of its own funded from the regtest faucet. Wallet A is the app. Wallet B is a Breez SDK wallet run by the same machine. One check, C81, needs a mainnet invoice; nothing is paid.
- **Report:** its own Vadim 2.0 message in #qa-testing.
- **Pictures:** kept only for a check that failed or a screen with a problem. A day where everything passes keeps only its results.
- **What:** 33 checks and the screen tour. 25 of the 26 checks only the app has (A43 is by hand, below), and 8 core ones: restore, leave and come back, log out, make an invoice, get a Bitcoin address, be paid, pay, open a payment.
- **How:** the emulator is a debug build of Android, so the test machine reads and taps Glow's screens like a web page, with the web suite's own page objects and screen rules; Android's own parts (Back, Home, recent apps, the camera and fingerprint prompts, links from other apps) go through adb. The checks are in `android/tests`, run by `.github/workflows/android.yml`.
- **Mainnet, safely:** a closed Glow starts on mainnet, and a wallet opened there is given a Lightning address on breez.cash. The emulator cannot reach breez.cash, and the run stops before opening any wallet if it can.

## The screen tour

At the end of each run, the app's main screens are opened once each: the wallet, Receive (Lightning and Bitcoin), Send with an invoice on it, a payment's details, Settings and each page under it, the Lock Screen and the scanner. On each, nothing may be cut short, run off the screen or overlap, as in the web plan's [How every screen is judged](test-plan.md#how-every-screen-is-judged). A screenshot is kept only of a screen with a problem.

## By hand

The 8 passkey checks (A2, A21, DEV-A30, DEV-A32 to DEV-A35, DEV-A40) need a real Google passkey, which means a Google account signed in on the phone, and a test machine can't have one. The tester runs them on the Redmi when something about passkeys changes. GitHub has no test code for them, so nothing runs or skips them there.

A43 (auto-lock at Immediately) locks only when Android tells Glow it has gone to the background, and on the emulator Android never does: not on Home, not with the screen off. On the Redmi it does, and Glow locks. The tester runs it on the Redmi when something about the lock changes. No test code for it either.

## Everything else

The rest of what the app shows is the web's screens inside the app, so the web run checks it. The tester's full phone list stays on the tester's laptop, not in this repository.

---

## The nine groups

| | Group | Checks | Every morning |
|---|---|---|---|
| A | Getting in and staying signed in | 21 | 12 |
| B | Receiving bitcoin | 4 | 4 |
| C | Sending bitcoin | 13 | 13 |
| D | On-chain deposits and refunds | 0 | 0 |
| E | Stable balance | 0 | 0 |
| F | Cross-chain USDC/USDT | 0 | 0 |
| G | Balance and payment history | 2 | 2 |
| H | Settings, buying bitcoin, error messages | 2 | 2 |
| I | Unilateral exit | 0 | 0 |

## How to read a row

| Column | Meaning |
|---|---|
| ID | The same ID as in the web plan. `DEV-` marks developer-mode flows. |
| User does | The action, as a user would do it. |
| Must be true | What passing looks like. |
| Network | `regtest` or `mainnet`. Flags: `paid` (needs money in wallet A), `with tester` (the tester must be at the phone). |
| How | `every morning`: automatic, in GitHub. `by hand`: on the Redmi, by the tester. |

A number in brackets, such as `regtest [3]`, points to the group's notes under its table.

---

## A. Getting in and staying signed in

| ID | User does | Must be true | Network | How |
|---|---|---|---|---|
| A2 | Get Started on a device **with** passkeys | Goes straight to a working wallet, no phrase shown | mainnet, with tester [1] [2] | by hand |
| A8 | Restores with their phrase | The same wallet comes back, not a new empty one | regtest [3] | every morning |
| A20 | Leaves and returns | Still signed in | regtest [4] | every morning |
| A21 | Signs in with a passkey | The same wallet | regtest, with tester [2] | by hand |
| A27 | Logs out: taps Logout and confirms | Gone, and reopening the app does not bring it back | regtest [5] | every morning |
| A41 | Creates a PIN and repeats it wrong | Told the two don't match; no PIN is set | regtest | every morning |
| A42 | Creates a PIN and repeats it right | The lock is on: Lock Screen offers the auto-lock time and fingerprint unlock | regtest | every morning |
| A43 | With auto-lock at Immediately, leaves Glow and comes back | Asked for the PIN; a wrong one is refused, the right one opens the wallet | mainnet, with tester | by hand |
| A44 | With auto-lock at 30 seconds, comes back after 10 seconds, then after 40 | After 10: straight in. After 40: asked for the PIN | regtest | every morning |
| A45 | Enters wrong PINs until Glow makes them wait | The first wait, 30 seconds, and told so; nothing is accepted until it ends; then the right PIN opens the wallet | regtest | every morning |
| A46 | Turns fingerprint unlock on, closes and reopens Glow, touches the sensor | The fingerprint prompt, then the wallet | regtest [6] | every morning |
| A47 | Cancels the fingerprint prompt | Asked for the PIN instead; it opens the wallet | regtest [6] | every morning |
| A48 | With auto-lock at 30 seconds, removes the PIN, leaves Glow untouched for 40 seconds, then closes and reopens it | Glow never asks for a PIN: not after the 40 seconds, not on reopening; Lock Screen offers Create PIN again | regtest | every morning |
| A49 | Opens the 12 words in Settings, takes a screenshot, then opens recent apps | Android refuses the screenshot or it comes out black, and Glow's preview there is hidden. The screenshot is deleted at once, never kept | regtest | every morning |
| A50 | Updates Glow: the new build over the one before it, with the wallet restored and a PIN set | The same wallet and the same PIN | regtest [7] | every morning |
| DEV-A30 | Opens passkey management | Sees the passkey and when it signed in | regtest, with tester [2] [8] | by hand |
| DEV-A32 | Adds a second label | Both are listed | regtest, with tester [2] | by hand |
| DEV-A33 | Switches to it | A different wallet, with its own balance | regtest, with tester [2] | by hand |
| DEV-A34 | Switches back | The first wallet, intact | regtest, with tester [2] | by hand |
| DEV-A35 | Adds a label that exists | Refused, never silently overwritten | regtest, with tester [2] | by hand |
| DEV-A40 | Confirms Wipe tracked passkeys | "Tracked passkeys wiped" | regtest, with tester [2] | by hand |

**Notes**

1. A new phone wallet always starts on mainnet. Google first offers the passkey already on the phone; a new one is offered only once that sheet is closed, with Create Passkey.
2. A real Google passkey on the Redmi. For the labels, a test passkey wallet.
3. The run restores its own wallet A from its words.
4. Leaving is switching to another app and back.
5. Wallet A is restored afterwards.
6. The emulator plays the finger on the sensor.
7. The build before it is the newest earlier release that glow-app's CI still keeps. With none from the last 30 days, A50 is skipped and the report says so.
8. The phone shows no provider.

A41 to A50 are the app's own: the PIN, fingerprint unlock, the 12 words kept off screenshots, and an update. Of the auto-lock times, only Immediately and the first timer are tested. Of the waits after wrong PINs, only the first is tested; the longer ones only take longer.

---

## B. Receiving bitcoin

| ID | User does | Must be true | Network | How |
|---|---|---|---|---|
| B2 | Asks for an invoice for a set amount | Invoice for exactly that amount, on the right network | regtest | every morning |
| B5 | Asks for a Bitcoin address | On the right network | regtest | every morning |
| B9 | Is paid while the app is open | Balance rises, payment appears, no refresh | regtest, paid | every morning |
| B28 | Opens a withdraw link (`lnurlw:`) from another app | The withdraw screen with the link's range; nothing withdrawn | regtest [1] | every morning |

**Notes**

1. An LNbits demo link from the suite's empty LNbits wallet.

---

## C. Sending bitcoin

| ID | User does | Must be true | Network | How |
|---|---|---|---|---|
| C39 | Confirms a payment to B's invoice | It leaves one wallet and lands in the other | regtest, paid | every morning |
| C81 | Opens a `lightning:` link from another app, Glow closed | Glow opens on Send with the invoice: who and how much; nothing paid | mainnet [1] | every morning |
| C82 | The same with Glow open | The same, on the network Glow is on | regtest [2] | every morning |
| C83 | Opens a `bitcoin:` link to B's address carrying an amount | Send on that address and amount; never sent | regtest [3] | every morning |
| C84 | Opens an `lnurlp:` link | The amount screen of that Lightning address; nothing paid | regtest [4] | every morning |
| C85 | Opens a `keyauth:` link with a fresh Stacker News login code | The login screen, naming the site; nothing signed | regtest [5] | every morning |
| C86 | Opens a `glow:` link carrying B's invoice | Send on it, as C82 | regtest [2] | every morning |
| C87 | Opens a `glow:` link carrying nonsense | "Invalid payment destination" | regtest | every morning |
| C88 | Opens the scanner for the first time | Android asks to allow the camera; allowed, the camera view opens | regtest | every morning |
| C89 | Refuses the camera | "Camera not available", and a line saying camera access was denied; picking an image is still offered | regtest | every morning |
| C90 | Scans B's receive QR with the camera | Send opens on it, asking how much | regtest [6] | every morning |
| C91 | Presses Back on Send's amount step; separately, on Send's Contacts list | Each closes Send altogether, back on the wallet; Glow stays open. Not a bug | regtest | every morning |
| C93 | On Send's confirm step for B's invoice, pulls the sheet up by its body, not its handle | The sheet follows the finger and stays up, Send in reach; it doesn't drop back (#573). Send not tapped | regtest | every morning |

**Notes**

1. A closed Glow starts on mainnet, so this uses a mainnet invoice. Nothing is paid.
2. Send's confirm step for the invoice is checked; Send is not tapped.
3. The delivery speeds for that address and amount are checked; nothing is sent.
4. A public Lightning address, looked up only and never paid.
5. A fresh login code from stacker.news. Skipped if stacker.news is down.
6. B's receive QR is handed to the scanner in place of the camera's picture: the emulator's camera can't be aimed at it.

Links from other apps and the camera are the app's own. So is C93: pulling a sheet up by its body is an Android touch a laptop mouse can't make. On Send, Android's Back button closes the whole sheet (C91). Elsewhere it closes what is open one step at a time (G14), and only with nothing open does it put Glow in the background (H39).

---

## G. Balance and payment history

| ID | User does | Must be true | Network | How |
|---|---|---|---|---|
| G3 | Opens a payment | Sees what happened | regtest, paid | every morning |
| G14 | Presses Back on a payment's details | The details close; the list is where it was | regtest | every morning |

---

## H. Settings, buying bitcoin, error messages

| ID | User does | Must be true | Network | How |
|---|---|---|---|---|
| H39 | Presses Back on the home screen with nothing open, then reopens Glow | Glow goes to the background, not closed: it comes back on the wallet without loading again | regtest | every morning |
| H41 | Taps the scan button and closes the scanner | Its corners go back as they were, not left lit | regtest | every morning |

H41 is the app's own: a tap on a touch screen used to leave the scanner's corners lit. A mouse on the laptop can't show that.

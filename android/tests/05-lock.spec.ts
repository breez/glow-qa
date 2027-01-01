import { enterPin, expect, lockLayer, lockScreen, notes, test } from '../fixtures';
import { brightness, decodePng } from '../png';
import {
  backToGlow,
  closeAndReopen,
  enrollFingerprint,
  fingerprintPrompt,
  leaveAndReturn,
  lockAfter,
  openLockScreen,
  removePin,
  screenOffAndBack,
  setPin,
  sleep,
  switchFor,
  touchFinger,
  visibilitySeen,
  watchVisibility,
} from '../steps';

/**
 * The app's own lock: a PIN, auto-lock, the waits after wrong PINs,
 * fingerprint unlock, and the recovery phrase kept off screenshots. In order:
 * each builds on the one before, and each puts in place what it needs when
 * the one before failed.
 */

test.beforeAll(async ({ phoneWorker }) => {
  // The fingerprint is Android's, not Glow's: enrolled before Lock Screen offers it. Playwright
  // starts afresh after each failed check, and runs this again: one try a run is enough.
  if (notes.read().fingerprint !== undefined) return;
  notes.write('fingerprint', 'tried');
  await enrollFingerprint(phoneWorker).then(
    () => notes.write('fingerprint', 'enrolled'),
    (err: Error) => notes.write('fingerprint', err.message)
  );
});

/** The checks that need the finger stop here, with the reason, when it could not be enrolled. */
function needsFingerprint(): void {
  const state = notes.read().fingerprint;
  if (state !== 'enrolled') throw new Error(`No fingerprint on the emulator to test with: ${String(state ?? 'not tried')}`);
}

test('A41 Creates a PIN and repeats it wrong', async ({ glow }) => {
  await removePin(glow);
  await glow.page.getByRole('button', { name: 'Create PIN' }).click();
  await enterPin(glow, '314159');
  await glow.page.getByText('Confirm your PIN').waitFor();
  await enterPin(glow, '271828');
  await expect(glow.page.getByText('PINs do not match. Try again.'), 'told the two don\'t match').toBeVisible();
  await glow.dismissAnySheet();
  await openLockScreen(glow, { pin: null });
  await expect(glow.page.getByRole('button', { name: 'Create PIN' }), 'no PIN is set: Lock Screen still offers Create PIN').toBeVisible();
});

test('A42 Creates a PIN and repeats it right', async ({ glow }) => {
  await setPin(glow);
  await expect(glow.page.getByRole('combobox', { name: 'Lock automatically' }), 'the auto-lock time is offered').toBeVisible();
  await expect(glow.page.getByText(/^Enable (fingerprint|biometric)/i), 'fingerprint unlock is offered').toBeVisible();
});

test('A43 With auto-lock at Immediately, leaves Glow and comes back', async ({ phone, glow }) => {
  await setPin(glow);
  await lockAfter(glow, 0);
  await watchVisibility(glow.page);
  // Left by turning the screen off: pressing Home never told Glow's page it had gone (the Redmi
  // locks either way).
  glow = await screenOffAndBack(phone, 3);
  if (!(await lockScreen(glow).waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
    const seen = await visibilitySeen(glow.page);
    // What Glow had saved for its lock: the PIN on, and the time (0 is Immediately).
    const saved = await glow.page
      .evaluate(() => `PIN on: ${localStorage.getItem('glow.appLock.pinEnabledMirror')}, lock after: ${localStorage.getItem('glow.appLock.autoLockSecondsMirror')} s`)
      .catch(() => 'not readable');
    // The details (what Glow had saved, what its page was told) go to the full report only.
    test.info().annotations.push({ type: 'details', description: `${saved}; visibility changes seen: ${seen === null ? 'page loaded again' : seen.join(', ') || 'none'}` });
    throw new Error(
      seen?.includes('hidden')
        ? 'with the lock set to Immediately, Glow did not ask for the PIN after the screen was off and on'
        : 'with the lock set to Immediately, Glow did not ask for the PIN after the screen was off and on: Android never told Glow it had left'
    );
  }
  await enterPin(glow, '000000');
  await expect(glow.page.getByText('Incorrect PIN'), 'a wrong PIN is refused').toBeVisible();
  await sleep(800);
  await enterPin(glow);
  await expect(glow.wallet.balance, 'the right PIN opens the wallet').toBeVisible({ timeout: 30_000 });
});

test('A44 With auto-lock at 30 seconds, comes back after 10 seconds, then after 40', async ({ phone, glow }) => {
  await setPin(glow);
  await lockAfter(glow, 30);
  await glow.dismissAnySheet();
  glow = await leaveAndReturn(phone, 10);
  await expect(glow.wallet.balance, 'after 10 seconds: straight in').toBeVisible({ timeout: 15_000 });
  await expect(lockScreen(glow)).toBeHidden();
  glow = await leaveAndReturn(phone, 40);
  await expect(lockScreen(glow), 'after 40 seconds: asked for the PIN').toBeVisible({ timeout: 15_000 });
  await enterPin(glow);
});

test('A45 Enters wrong PINs until Glow makes them wait', async ({ phone, glow }) => {
  await setPin(glow);
  // Locked by closing Glow and opening it again: with a PIN set, it opens on its lock.
  glow = await closeAndReopen(phone);
  await expect(lockScreen(glow)).toBeVisible({ timeout: 60_000 });
  for (let i = 1; i <= 5; i++) {
    await enterPin(glow, '000000');
    await expect(glow.page.getByText('Incorrect PIN')).toBeVisible();
    await sleep(800);
  }
  await enterPin(glow, '000000');
  const wait = glow.page.getByText(/^Too many attempts\. Try again in (\d+) seconds?\.$/);
  await expect(wait, 'the sixth wrong PIN: the first wait, 30 seconds, and told so').toHaveText(/in (30|29) seconds/);
  await sleep(800);
  await enterPin(glow);
  await expect(wait, 'during the wait, even the right PIN is not accepted').toBeVisible();
  // The wallet is on the page all along, under the lock: the lock staying up is what counts.
  await expect(lockLayer(glow), 'still locked').toBeVisible();
  await sleep(31_000);
  await enterPin(glow);
  await expect(lockLayer(glow), 'after the wait, the right PIN opens the wallet').toBeHidden({ timeout: 30_000 });
  await expect(glow.wallet.balance).toBeVisible();
});

test('A46 Turns fingerprint unlock on, closes and reopens Glow, touches the sensor', async ({ phone, glow }) => {
  needsFingerprint();
  await setPin(glow);
  const toggle = switchFor(glow.page, /^Enable (fingerprint|biometric)/i);
  if ((await toggle.getAttribute('aria-checked')) !== 'true') {
    await toggle.click();
    // Android asks for the finger to switch it on.
    if (await fingerprintPrompt(phone)) await touchFinger(phone);
    glow = await backToGlow(phone);
    await expect(toggle, 'fingerprint unlock is on').toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
  }
  glow = await closeAndReopen(phone);
  expect(await fingerprintPrompt(phone, 30_000), 'the fingerprint prompt').not.toBeNull();
  await touchFinger(phone);
  glow = await backToGlow(phone);
  await expect(glow.wallet.balance, 'then the wallet').toBeVisible({ timeout: 30_000 });
});

test('A47 Cancels the fingerprint prompt', async ({ phone, glow }) => {
  needsFingerprint();
  await setPin(glow);
  glow = await closeAndReopen(phone);
  const prompt = await fingerprintPrompt(phone, 30_000);
  test.skip(!prompt, 'Glow showed no fingerprint prompt (fingerprint unlock is off: see A46)');
  await phone.tapNative(/^(Cancel|Use PIN|Use your PIN)$/i);
  glow = await backToGlow(phone);
  await expect(lockScreen(glow), 'asked for the PIN instead').toBeVisible({ timeout: 15_000 });
  await enterPin(glow);
  await expect(glow.wallet.balance, 'the PIN opens the wallet').toBeVisible({ timeout: 30_000 });
});

test('A48 With auto-lock at 30 seconds, removes the PIN, leaves Glow untouched for 40 seconds, then closes and reopens it', async ({ phone, glow }) => {
  await setPin(glow);
  await lockAfter(glow, 30);
  await removePin(glow);
  await glow.dismissAnySheet();
  await sleep(40_000);
  await expect(lockScreen(glow), 'no PIN asked after the 40 seconds').toBeHidden();
  glow = await closeAndReopen(phone);
  await expect(glow.wallet.balance, 'none on reopening either').toBeVisible({ timeout: 90_000 });
  await expect(lockScreen(glow)).toBeHidden();
  expect(await fingerprintPrompt(phone, 2_000), 'nor a fingerprint prompt').toBeNull();
  await openLockScreen(glow, { pin: null });
  await expect(glow.page.getByRole('button', { name: 'Create PIN' }), 'Lock Screen offers Create PIN again').toBeVisible();
});

test('A49 Opens the 12 words in Settings, takes a screenshot, then opens recent apps', { tag: '@words' }, async ({ phone, glow }) => {
  await glow.openSettings();
  await glow.settings.recoveryPhrase.click();
  await glow.backup.heading.waitFor();
  // With a PIN set, the words are behind Glow's gate (the finger when fingerprint unlock is on, else the
  // PIN), and behind a tap to reveal them: whichever comes, in turn.
  for (let i = 0; i < 6 && !(await glow.backup.wordPositions.first().isVisible().catch(() => false)); i++) {
    if (await glow.backup.reveal.isVisible().catch(() => false)) {
      await glow.backup.reveal.click();
    } else if (await lockScreen(glow).isVisible().catch(() => false)) {
      await enterPin(glow);
    } else if (await fingerprintPrompt(phone, 3_000)) {
      await touchFinger(phone);
      glow = await backToGlow(phone);
    }
    await sleep(1_500);
  }
  await expect(glow.backup.wordPositions.first(), 'the 12 words are on screen').toBeVisible({ timeout: 20_000 });

  // Read in memory and dropped at once: never saved, never attached to the report. Android
  // may refuse the screenshot outright while the words are up, which keeps them off it too.
  const raw = await phone.screenshot().catch(() => Buffer.alloc(0));
  if (raw.length < 100) {
    test.info().annotations.push({ type: 'result', description: 'Android took no screenshot while the words were up' });
  } else {
    expect(brightness(decodePng(raw)).mean, 'the screenshot is black').toBeLessThan(8);
  }

  await phone.key('APP_SWITCH');
  await sleep(2_500);
  const shot = await phone.screenshot().catch(() => Buffer.alloc(0));
  await phone.key('BACK');
  await backToGlow(phone);
  // Refused outright with Glow's card on screen: the card is kept off screenshots as well.
  if (shot.length < 100) {
    test.info().annotations.push({ type: 'result', description: 'Android took no screenshot while the words, then Glow\'s card in recent apps, were up' });
    return;
  }
  const recents = decodePng(shot);
  const card = brightness(recents, { x: recents.width * 0.2, y: recents.height * 0.25, width: recents.width * 0.6, height: recents.height * 0.45 });
  expect(card.spread, 'Glow\'s preview in recent apps is hidden (one flat colour)').toBeLessThan(6);
});

import { env, expect, enterPin, lockScreen, restoreA, test, toRegtest, walletsReady } from '../fixtures';
import { removePin, setPin, sleep } from '../steps';

/**
 * First, because it puts the build before the newest on the phone: the
 * wallet and a PIN go on there, then the newest build is installed over it,
 * as Google Play updates an app. The other checks then run on the newest.
 */
test('A50 Updates Glow: the new build over the one before it, with the wallet restored and a PIN set', { tag: '@words' }, async ({ phone }) => {
  test.skip(!env.apkBefore, 'glow-app kept no earlier build from the last 30 days that runs without Google Play');
  await phone.uninstall();
  await phone.install(env.apkBefore);
  const before = await phone.version();
  await phone.launch();
  let glow = await phone.glow();
  await walletsReady();
  await restoreA(phone, glow);
  glow = await toRegtest(phone);
  const sats = await glow.wallet.balanceSats();
  await setPin(glow);

  await phone.install(env.apk);
  const after = await phone.version();
  expect(after, `the newest build (${after}) is not the one before it (${before})`).not.toBe(before);
  await phone.launch();
  await sleep(2_000);
  glow = await phone.glow();
  await expect(lockScreen(glow), 'after the update, Glow asks for the PIN set before it').toBeVisible({ timeout: 90_000 });
  await enterPin(glow);
  await expect(glow.wallet.balance, 'the PIN from before the update opens the wallet').toBeVisible({ timeout: 90_000 });
  glow = await toRegtest(phone);
  await expect.poll(() => glow.wallet.balanceSats(), { message: 'the same wallet, with the same balance', timeout: 60_000 }).toBe(sats);
  test.info().annotations.push({ type: 'result', description: `${before} to ${after}: the same wallet and the same PIN` });
  await removePin(glow);
});

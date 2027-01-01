import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PKG } from '../device';
import { env, expect, test, toRegtest } from '../fixtures';
import { backToGlow, feedScanner, onScreen, screen, sleep } from '../steps';
import { difference } from '../png';

/**
 * The scanner: Android's camera question, B's receive QR read (made by the
 * workflow, handed to the scanner in place of the camera's picture), and the
 * scan button's lit corners.
 */

/**
 * Android asks about the camera again. Taking the permission back closes
 * Glow, which then opens on mainnet: it is brought back onto regtest.
 */
const askAgain = async (phone: import('../device').Phone) => {
  await phone.shell(`pm revoke ${PKG} android.permission.CAMERA`);
  await phone.shell(`pm clear-permission-flags ${PKG} android.permission.CAMERA user-set user-fixed`);
  await backToGlow(phone);
  return toRegtest(phone);
};

test('C88 Opens the scanner for the first time', async ({ phone, glow }) => {
  glow = await askAgain(phone);
  await glow.wallet.scanButton.click();
  const ask = await phone.waitForNative(/Allow .*Glow.* to take pictures|Allow .*camera/i, 15_000);
  expect(ask, 'Android asks to allow the camera').not.toBeNull();
  await phone.tapNative(/^While using the app$/i);
  glow = await backToGlow(phone);
  await expect(glow.page.getByText('Point camera at QR code'), 'the camera view opens').toBeVisible({ timeout: 20_000 });
  await phone.key('BACK');
});

test('C90 Scans B\'s receive QR with the camera', async ({ glow }) => {
  const address = readFileSync(path.join(env.state, 'b-address.txt'), 'utf8').trim();
  const qr = readFileSync(path.join(env.state, 'b-qr.png'));
  const onSend = glow.send.amountInput.or(glow.send.amountStepDestination).first();
  // A second try when the first scan reads nothing: the scanner closed and opened again.
  for (let attempt = 1; attempt <= 2; attempt++) {
    await feedScanner(glow.page, qr);
    await glow.wallet.scanButton.click();
    await expect(glow.page.getByText('Point camera at QR code')).toBeVisible({ timeout: 20_000 });
    if (await onSend.waitFor({ timeout: attempt === 1 ? 25_000 : 45_000 }).then(() => true, () => false)) break;
    if (attempt === 1) {
      await glow.page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await sleep(1_000);
    }
  }
  await expect(onSend, 'Send opens on B\'s address, asking how much').toBeVisible();
  await expect(glow.page.getByText(address.slice(0, 10), { exact: false }).first()).toBeVisible();
});

test('H41 Taps the scan button and closes the scanner', async ({ phone, glow }) => {
  const button = await onScreen(phone, glow.wallet.scanButton);
  const box = { x: button.x - 12, y: button.y - 12, width: button.width + 24, height: button.height + 24 };
  const before = await screen(phone);
  // A finger's tap, not a click: the corners stayed lit after a touch, which a mouse never showed.
  await phone.tap(button.x + button.width / 2, button.y + button.height / 2);
  await expect(glow.page.getByText('Point camera at QR code')).toBeVisible({ timeout: 20_000 });
  await phone.key('BACK');
  await expect(glow.page.getByText('Point camera at QR code')).toBeHidden({ timeout: 10_000 });
  await sleep(2_000);
  const after = await screen(phone);
  expect(difference(before, after, box), 'the scan button\'s corners are back as they were, not left lit').toBeLessThan(6);
});

test('C89 Refuses the camera', async ({ phone, glow }) => {
  glow = await askAgain(phone);
  // Each camera request Glow's page makes, and how it ends: allowed, refused, or never answered.
  await glow.page.evaluate(() => {
    const w = window as unknown as { __qaCamera: string[] };
    const media = navigator.mediaDevices;
    const real = media.getUserMedia.bind(media);
    w.__qaCamera = [];
    media.getUserMedia = (constraints) => {
      const i = w.__qaCamera.push('never answered') - 1;
      return real(constraints).then(
        (stream) => ((w.__qaCamera[i] = 'allowed'), stream),
        (err: Error) => {
          w.__qaCamera[i] = `refused (${err?.name ?? 'error'})`;
          throw err;
        }
      );
    };
  });
  try {
    await glow.wallet.scanButton.click();
    // Android asks twice (Glow asks again right after the first refusal): "Don't allow" each time,
    // as a person would.
    await phone.tapNative(/^(Don.t allow|Deny)$/i);
    for (let i = 0; i < 2; i++) {
      const again = await phone.waitForNative(/^(Don.t allow|Deny)$/i, 4_000);
      if (!again) break;
      await phone.tap(again.x, again.y);
    }
    // Refused as Android sees it, so what follows is Glow's answer to a refusal.
    await expect
      .poll(async () => /android\.permission\.CAMERA: granted=true/.test(await phone.shell(`dumpsys package ${PKG}`)), { message: 'the camera is refused', timeout: 10_000 })
      .toBe(false);
    glow = await backToGlow(phone);
    const unavailable = glow.page.getByText('Camera not available');
    if (!(await unavailable.waitFor({ timeout: 20_000 }).then(() => true, () => false))) {
      const stuck = await glow.page.getByText('Initializing camera...').isVisible();
      // For the full report: whether Android asked again, whether the message ever comes, what the requests did.
      const askedAgain = Boolean(await phone.waitForNative(/Allow .*Glow|^Don.t allow$/i, 2_000));
      const later = await unavailable.waitFor({ timeout: 40_000 }).then(() => 'came after a minute', () => 'still missing after a minute');
      const requests = await glow.page.evaluate(() => (window as unknown as { __qaCamera?: string[] }).__qaCamera ?? []).catch(() => []);
      test.info().annotations.push({
        type: 'details',
        description: `camera requests: ${requests.join(', ') || 'none'}; Android asked again: ${askedAgain ? 'yes' : 'no'}; the message ${later}`,
      });
      throw new Error(
        stuck
          ? 'after the camera is refused, the scanner stays on "Initializing camera..." and never says the camera is not available'
          : 'after the camera is refused, Glow does not say "Camera not available"'
      );
    }
    // Android's WebView reports a refusal as such, so either of Glow's two wordings for it.
    await expect(glow.page.getByText(/^Camera access denied( or not available|\. Please allow camera access and try again\.)$/)).toBeVisible();
    await expect(glow.page.getByRole('button', { name: 'Pick image from gallery' }), 'picking an image is still offered').toBeVisible();
  } finally {
    // The scanner is left as it is, for the picture if this failed; the next check closes it.
    await phone.shell(`pm grant ${PKG} android.permission.CAMERA`);
  }
});

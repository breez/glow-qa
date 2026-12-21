import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { readClipboard } from '../../src/utils/clipboard';
import { fundAddress } from '../../src/utils/faucet';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';
import { refuseOutspends } from '../../src/utils/regtestChain';
import {
  openThrowawayPasskeyWallet,
  openThrowawayWallet,
  storedExit,
  type ExitPlan,
  type ExitWallet,
} from '../../src/utils/exitWallet';

/**
 * Rebuild at a higher fee, under Advanced on a running exit: what someone does
 * when fees rise and their exit stops confirming. It needs an exit already
 * started, which cannot be undone, so it runs on a regtest wallet made for it
 * and never opened again (2026-10-19), not on the exit wallet the timer
 * follows. The faucet pays both fees.
 *
 * Regtest fees never move from 1 sat/vB, the rate the exit starts at. A
 * rebuild has to pay more than the transactions it replaces, so Glow offers
 * rates above the exit's own whatever the network says.
 *
 * Then an exit rebuilt over a step Glow could not check on-chain, on a
 * passkey wallet (glow-web #527). Glow builds such an exit again by itself,
 * but a web passkey wallet keeps no copy of its phrase, so there the rebuild
 * waits for a tap that can ask for the passkey. The SDK settles such a step
 * on its own once the chain answers again (spark-sdk #1283), so the chain
 * stays unreadable until Glow has asked for the update. Then, on a second
 * passkey wallet, that same exit with the chain answering again and no tap.
 *
 * The project `exit`, in Chrome, one test at a time, in this order.
 */

const BASE_URL = 'https://glow-app.co';
/** The faucet sends no less. Paying over what Glow asks is harmless: it counts toward the exit. */
const FAUCET_MINIMUM = 1_000;

/** Steps of the exit itself Glow could not check on-chain. A co-signed recovery's are another matter. */
const unverifiedSteps = (plan: ExitPlan | null) =>
  plan?.exit.transactions.filter((tx) => tx.kind !== 'cooperative' && tx.status.type === 'unverified').length ?? 0;

/** Started the way I13 to I19 start one, at Slow, its fee paid from the faucet, up to Exit Spark. */
async function payForAnExit(glow: GlowApp): Promise<void> {
  const destination = await glow.receiveAddress();
  await glow.openUnilateralExit();
  await glow.exit.start.click();
  await glow.exit.destinationInput.fill(destination);
  await glow.exit.destinationContinue.click();
  await glow.exit.speed('Slow').click({ timeout: 60_000 });
  await glow.exit.getQuote.click();
  await glow.exit.quoteContinue.click({ timeout: 90_000 });
  await expect(glow.exit.sendFromAnotherWallet).toBeVisible({ timeout: 60_000 });
  const pending = (await storedExit(glow.page)).pending;
  if (!pending) throw new Error('Glow asked for the exit fee but saved no exit waiting for it');
  await fundAddress(pending.fundingAddress, await glow.exit.askedSats());
  await expect(glow.exit.startExit).toBeEnabled({ timeout: 15 * 60_000 });
}

/**
 * Exit Spark, its fee already paid, with the chain unreadable. Exit Spark
 * quotes again and builds from what that quote reads of the chain. With every
 * "is this output spent?" lookup refused, as a chain service that is down
 * refuses it, Glow cannot tell where the exit's first steps stand. Returns
 * what lets the lookups through again; it does nothing once they are.
 */
async function startUncheckedExit(wallet: ExitWallet): Promise<() => Promise<void>> {
  const glow = wallet.glow;
  const unroute = await refuseOutspends(wallet.context);
  let lift = async () => {
    lift = async () => {};
    await unroute();
  };
  try {
    await glow.exit.startExit.click();
    // Exit Spark quotes again, and with the chain unreadable Glow cannot tell
    // which steps of the exit's path are already on-chain. When the path
    // shares steps another regtest exit already sent, the first quote left
    // them out, and now Glow counts them and asks for more: 2,295 sats paid,
    // then 8,904 asked (2026-12-07). Paid as a user would, as I23 pays its
    // top-up, then Exit Spark again.
    await expect(glow.exit.tracker.or(glow.exit.sendFromAnotherWallet).first()).toBeVisible({ timeout: 5 * 60_000 });
    if (await glow.exit.sendFromAnotherWallet.isVisible()) {
      const pending = (await storedExit(glow.page)).pending;
      if (!pending) throw new Error('Glow asked for more for the exit but saved no exit waiting for it');
      const asked = await glow.exit.askedSats();
      console.log(`  asked for ₿${asked} once Exit Spark could not read the chain; paid it`);
      await fundAddress(pending.fundingAddress, Math.max(asked, FAUCET_MINIMUM));
      await expect(glow.exit.startExit).toBeEnabled({ timeout: 15 * 60_000 });
      await glow.exit.startExit.click();
    }
    await expect(glow.exit.tracker).toBeVisible({ timeout: 5 * 60_000 });
    await expect
      .poll(async () => unverifiedSteps((await storedExit(glow.page)).plan), {
        timeout: 2 * 60_000,
        message: 'the exit is built with a step Glow could not check',
      })
      .toBeGreaterThan(0);
  } catch (error) {
    await lift();
    throw error;
  }
  return () => lift();
}

test.describe('I. Unilateral exit, rebuilt at a higher fee', regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit'), () => {
  test.describe.configure({ mode: 'serial' });
  test.slow();

  let wallet: ExitWallet;
  let glow: GlowApp;
  /** The rate the exit was started at. */
  let startedAt = 0;

  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(30 * 60_000);
    wallet = await openThrowawayWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
    glow = wallet.glow;

    await payForAnExit(glow);
    await glow.exit.startExit.click();
    await expect(glow.exit.tracker).toBeVisible({ timeout: 5 * 60_000 });

    const plan = (await storedExit(glow.page)).plan;
    if (!plan) throw new Error('The exit is on screen but Glow saved no plan for it');
    startedAt = plan.feeRateSatPerVbyte;
  });

  test.afterAll(async () => {
    await wallet?.close();
  });

  test('I22 a rebuild offers fees above the rate the exit runs at', async () => {
    await glow.exit.advanced.click();
    await glow.exit.bumpFee.click();
    await expect(glow.exit.speed('Slow')).toBeVisible({ timeout: 60_000 });

    expect(await glow.exit.rate('Slow'), `the exit runs at ${startedAt} sat/vB`).toBeGreaterThan(startedAt);
  });

  test('I23 once topped up, the exit carries on at the higher fee', async () => {
    test.setTimeout(30 * 60_000);
    await glow.exit.speed('Slow').click();
    await glow.exit.getQuote.click();
    await glow.exit.quoteContinue.click({ timeout: 90_000 });

    // The fee already paid went into the exit's first transactions, so a
    // higher rate needs more at the fee address before anything is rebuilt.
    await expect(glow.exit.needsMore).toBeVisible({ timeout: 2 * 60_000 });
    await glow.exit.topUp.click();

    // Paid as a user would: what the screen asks, then again if it asks for
    // more. Whenever coins reach the fee address Glow builds again by itself,
    // behind the top-up screen (glow-web #642): a build still short updates
    // the amount in place, and one that is paid for carries the exit on, with
    // no tap on Continue Exit. The exit's own first transactions confirming in
    // the meantime can raise the amount: one run was asked ₿9 795, paid it,
    // and was then asked ₿4 153 more. Continue Exit is never tapped here.
    const paid: number[] = [];
    const deadline = Date.now() + 20 * 60_000;
    while (!(await glow.exit.tracker.isVisible().catch(() => false))) {
      if (await glow.exit.buildError.isVisible().catch(() => false)) {
        throw new Error(`Glow could not carry the exit on: ${(await glow.exit.buildError.innerText()).trim()}`);
      }
      if (Date.now() > deadline) {
        const waits = await glow.exit.build.isEnabled().catch(() => false);
        throw new Error(
          waits
            ? `Continue Exit came on, but the exit did not carry on by itself; paid ${paid.join(' + ')} sats`
            : `The exit never carried on; paid ${paid.join(' + ')} sats`
        );
      }
      const asked = await glow.exit.askedSats('Send to Continue Exit').catch(() => 0);
      if (asked > 0 && asked !== paid.at(-1)) {
        expect(paid.length, `asked a fourth time, after ${paid.join(' + ')} sats`).toBeLessThan(3);
        // The screen shortens the fee address; Copy gives it whole.
        await glow.exit.copyFeeAddress.click();
        await fundAddress(await readClipboard(glow.page), Math.max(asked, FAUCET_MINIMUM));
        paid.push(asked);
        console.log(`  paid the ₿${asked} asked to continue`);
      }
      await glow.page.waitForTimeout(10_000);
    }
    expect(paid.length, 'something was paid to continue').toBeGreaterThan(0);
    const plan = (await storedExit(glow.page)).plan;
    expect(plan?.status.type, 'the exit is running').toBe('running');
    expect(plan?.feeRateSatPerVbyte, 'the rate it now runs at').toBeGreaterThan(startedAt);
  });
});

test.describe(
  'I. Unilateral exit, on a passkey wallet, over a step Glow could not check',
  regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit'),
  () => {
    test.describe.configure({ mode: 'serial' });
    test.skip(({ browserName }) => browserName !== 'chromium', PASSKEY_CHROME_ONLY);
    test.slow();

    let wallet: ExitWallet;
    let glow: GlowApp;
    /** Lets the chain's spend lookups through again. Does nothing once they are. */
    let lift: () => Promise<void> = async () => {};

    test.beforeAll(async ({ browser }, testInfo) => {
      test.setTimeout(30 * 60_000);
      wallet = await openThrowawayPasskeyWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
      glow = wallet.glow;
      await payForAnExit(glow);

      // Kept refused until Glow asks for the update (I36): a check that can
      // read the chain settles those steps without one. Lifted just before
      // the tap (I37), so the update can read the chain.
      lift = await startUncheckedExit(wallet);
    });

    test.afterAll(async () => {
      await lift().catch(() => {});
      await wallet?.close();
    });

    test('I36 an exit Glow could not check on-chain asks to be updated', async () => {
      test.setTimeout(15 * 60_000);
      await glow.closeSheet();

      // Its row says so, once a pass that still cannot read the chain has
      // found the rebuild needs the passkey.
      await expect(glow.exit.activeRow).toContainText('Update needed', { timeout: 10 * 60_000 });
      await expect(glow.exit.activeRow).toContainText('Tap to update');

      await glow.exit.activeRow.click();
      await expect(glow.exit.couldNotCheck).toBeVisible({ timeout: 60_000 });
      await expect(glow.exit.rebuild).toHaveText('Update & Continue Exit');
      const plan = (await storedExit(glow.page)).plan;
      expect(plan?.status, 'waiting for a tap, over a step it could not check').toMatchObject({
        type: 'needsUpdate',
        why: 'signIn',
        cause: 'unverified',
      });
    });

    test('I37 Update & Continue Exit carries the exit on', async () => {
      test.setTimeout(10 * 60_000);
      // The chain answers again, and at once the tap: the simulated passkey
      // device approves the prompt it opens.
      await lift();
      await glow.exit.rebuild.click();

      const deadline = Date.now() + 5 * 60_000;
      let plan = (await storedExit(glow.page)).plan;
      while (!(plan?.status.type === 'running' && unverifiedSteps(plan) === 0)) {
        if (await glow.exit.updateError.isVisible().catch(() => false)) {
          throw new Error(`The update failed: ${(await glow.exit.updateError.innerText()).trim()}`);
        }
        if (Date.now() > deadline) {
          throw new Error(`Five minutes after the tap the exit is ${plan?.status.type}, ${unverifiedSteps(plan)} steps unchecked`);
        }
        await glow.page.waitForTimeout(5_000);
        plan = (await storedExit(glow.page)).plan;
      }
      await expect(glow.exit.couldNotCheck).toBeHidden();

      await glow.closeSheet();
      await expect(glow.exit.activeRow).toContainText('Transactions in progress', { timeout: 60_000 });
    });
  }
);

test.describe(
  'I. Unilateral exit, on a passkey wallet, over a step the chain answers for later',
  regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit'),
  () => {
    test.describe.configure({ mode: 'serial' });
    test.skip(({ browserName }) => browserName !== 'chromium', PASSKEY_CHROME_ONLY);
    test.slow();

    let wallet: ExitWallet;
    let glow: GlowApp;
    let lift: () => Promise<void> = async () => {};

    test.beforeAll(async ({ browser }, testInfo) => {
      test.setTimeout(30 * 60_000);
      wallet = await openThrowawayPasskeyWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
      glow = wallet.glow;
      await payForAnExit(glow);
      lift = await startUncheckedExit(wallet);

      // Where I36 leaves it: the exit waiting for a tap.
      await glow.closeSheet();
      await expect(glow.exit.activeRow).toContainText('Update needed', { timeout: 10 * 60_000 });
    });

    test.afterAll(async () => {
      await lift().catch(() => {});
      await wallet?.close();
    });

    test('I38 once the chain answers again, the exit carries on with no tap', async () => {
      test.setTimeout(15 * 60_000);
      // The chain service is back; nobody taps. Glow's next look at the exit
      // reads the chain and settles the step it could not check.
      await lift();

      const deadline = Date.now() + 10 * 60_000;
      let plan = (await storedExit(glow.page)).plan;
      while (!(plan?.status.type === 'running' && unverifiedSteps(plan) === 0)) {
        if (Date.now() > deadline) {
          throw new Error(
            `Ten minutes after the chain answered again, with no tap, the exit is ${plan?.status.type}, ` +
              `${unverifiedSteps(plan)} steps unchecked`
          );
        }
        await glow.page.waitForTimeout(5_000);
        plan = (await storedExit(glow.page)).plan;
      }
      await expect(glow.exit.activeRow).toContainText('Transactions in progress', { timeout: 60_000 });
    });
  }
);

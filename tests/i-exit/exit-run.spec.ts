import { test, expect } from '../../src/fixtures/glow';
import { GlowApp } from '../../src/pages/GlowApp';
import { PHONES } from '../../src/fixtures/phones';
import { readClipboard, recordClipboardWrites } from '../../src/utils/clipboard';
import { EMPTY_KEY, storedPhrase } from '../../src/utils/funding';
import { fundAddress } from '../../src/utils/faucet';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { openChainContext } from '../../src/utils/regtestChain';
import { keepExitFunded, logLine, openExitWallet, storedExit, type ExitWallet } from '../../src/utils/exitWallet';

/**
 * The exit on regtest, on its own wallet, as far as the moment it would start
 * (2026-10-19). Regtest coins are worthless, so here the exit fee is
 * paid, from the faucet. Then the run stops: "Exit Spark" is tapped only once
 * The tester has said yes, by `npm run exit:start` (tests/i-exit/exit-start.spec.ts),
 * which also sets a timer on this laptop to follow the exit until it lands.
 *
 * The project `exit`, in Chrome, one test at a time, in this order. Its wallet
 * is opened with Glow's chain lookups made reachable (src/utils/regtestChain.ts);
 * without that the deployed build cannot read a fee rate on regtest.
 *
 * Like all of group I, regtest only: the exit is not tested on mainnet (the tester,
 * 2026-10-27). I13 to I17 each start the exit from the beginning, and I15 to
 * I17 cancel it.
 */

const BASE_URL = 'https://glow-app.co';
/** Regtest coins, so an address of the BIP 173 examples: typed, never paid. */
const SOME_REGTEST_ADDRESS = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';

test.describe('I. Unilateral exit, carried out on regtest', regtestOnly(NOT_ON_MAINNET.exit, '@exit'), () => {
  test.slow();

  let wallet: ExitWallet;
  let glow: GlowApp;
  /** The exit pays the wallet's own Bitcoin address, so the money comes back to it. */
  let destination: string;
  /** Set when the wallet's last exit is still running: it cannot hold two. */
  let busy: string | null = null;

  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(10 * 60_000);
    wallet = await openExitWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
    glow = wallet.glow;

    const stored = await storedExit(glow.page);
    if (stored.plan && stored.plan.status.type !== 'done') {
      busy = 'the exit wallet is still carrying out its last exit (npm run exit:status)';
      return;
    }
    // An exit left waiting from an earlier run, never started. Cancelling it
    // loses nothing: what was paid toward its fee counts toward the next.
    if (stored.pending) {
      await glow.openUnilateralExit();
      await glow.exit.advanced.click();
      await glow.exit.cancel.click();
      await expect(glow.exit.start).toBeVisible({ timeout: 30_000 });
      await glow.closeSheet();
    }
    await keepExitFunded(glow);
    destination = await glow.receiveAddress();
    await wallet.save();
  });

  test.beforeEach(async () => {
    test.skip(busy !== null, busy ?? '');
    await glow.reopen({ dev: true });
  });

  test.afterAll(async () => {
    await wallet?.save().catch(() => {});
    await wallet?.close();
  });

  async function toFeeStep(): Promise<void> {
    await glow.openUnilateralExit();
    await glow.exit.start.click();
    await glow.exit.destinationInput.fill(destination);
    await glow.exit.destinationContinue.click();
  }

  async function toQuote(): Promise<void> {
    await toFeeStep();
    await glow.exit.speed('Slow').click({ timeout: 60_000 });
    await glow.exit.getQuote.click();
  }

  /** On to the exit fee: what Glow asks for, or null when it already has it. */
  async function toExitFee(): Promise<number | null> {
    await toQuote();
    await glow.exit.quoteContinue.click({ timeout: 90_000 });
    await expect(glow.exit.sendFromAnotherWallet.or(glow.exit.feeReceived).first()).toBeVisible({ timeout: 60_000 });
    // Glow asks for the fee before its first look at the fee address, and
    // looks again every 5 seconds: a fee an earlier run left there turns the
    // request into "Exit fee received" a moment later (2026-11-10). So the
    // request is believed only once it has outlasted a few of those looks.
    if (await glow.exit.sendFromAnotherWallet.isVisible()) {
      await glow.exit.feeReceived.waitFor({ timeout: 15_000 }).catch(() => {});
    }
    return (await glow.exit.sendFromAnotherWallet.isVisible()) ? glow.exit.askedSats() : null;
  }

  async function cancelExit(): Promise<void> {
    await glow.exit.advanced.click();
    await glow.exit.cancel.click();
    await expect(glow.exit.start).toBeVisible({ timeout: 30_000 });
  }

  test('I7 an empty wallet is told there is nothing to exit', async ({ browser }, testInfo) => {
    // The shared empty wallet, on a page of its own that can reach the chain.
    const context = await openChainContext(browser, {
      ...PHONES.chromium.context,
      baseURL: String(testInfo.project.use.baseURL ?? BASE_URL),
    });
    try {
      await recordClipboardWrites(context);
      const empty = new GlowApp(await context.newPage(), 'regtest');
      const phrase = await storedPhrase(EMPTY_KEY, 'regtest');
      test.skip(!phrase, 'The empty regtest wallet is made by the first run that needs it.');
      await empty.open({ dev: true });
      await empty.restoreWallet(phrase!);
      await empty.wallet.balance.waitFor({ timeout: 90_000 });

      await empty.openUnilateralExit();
      await empty.exit.start.click();
      await empty.exit.destinationInput.fill(SOME_REGTEST_ADDRESS);
      await empty.exit.destinationContinue.click();
      await empty.exit.speed('Slow').click({ timeout: 60_000 });
      await empty.exit.getQuote.click();

      await expect(empty.exit.nothingToExit).toBeVisible({ timeout: 60_000 });
      await expect(empty.exit.quoteContinue).toHaveCount(0);
      await expect(empty.exit.tracker).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test('I13 the exit offers three fee rates', async () => {
    await toFeeStep();

    for (const speed of ['Slow', 'Medium', 'Fast'] as const) {
      await expect(glow.exit.speed(speed)).toBeVisible({ timeout: 60_000 });
    }
    await expect(glow.page.getByText(/\d+(\.\d+)? sat\/vB/)).toHaveCount(3);
  });

  test('I14 the quote says what arrives and what it costs', async () => {
    await toQuote();

    await expect(glow.page.getByText("You'll receive")).toBeVisible({ timeout: 90_000 });
    for (const row of ['Balance', 'Sweep fee', 'Exit fee']) {
      await expect(glow.page.getByText(row, { exact: true })).toBeVisible();
    }
    await expect(glow.exit.quoteDestination).toContainText(destination.slice(0, 8));
    // Its title is one line and the amount another, below it.
    if (await glow.page.getByText('Some of your balance stays behind').isVisible()) {
      await expect(glow.page.getByText(/sits in pieces too small/)).toContainText('₿');
    }
    await glow.closeSheet();
  });

  test('I15 the exit asks for its fee from another wallet', async () => {
    const asked = await toExitFee();
    if (asked === null) {
      await cancelExit();
      test.skip(true, 'The fee of an earlier exit is still at the fee address, so nothing is asked for.');
    }

    expect(asked).toBeGreaterThan(0);
    await expect(glow.exit.fundingAddress).toBeVisible();
    await expect(glow.exit.waitingForPayment).toBeVisible();
    await cancelExit();
  });

  /** The exit waiting for its fee, as Glow stored it. */
  async function pendingExit() {
    const pending = (await storedExit(glow.page)).pending;
    if (!pending) throw new Error('Glow asked for the exit fee but saved no exit waiting for it');
    return pending;
  }

  test('I16 Copy puts the exit fee address on the clipboard', async () => {
    const asked = await toExitFee();
    if (asked === null) {
      await cancelExit();
      test.skip(true, 'The fee of an earlier exit is still at the fee address, so nothing is asked for.');
    }
    // The screen shortens it; Glow's stored exit has it whole.
    const { fundingAddress } = await pendingExit();

    await glow.exit.copyFeeAddress.click();
    expect(await readClipboard(glow.page)).toBe(fundingAddress);
    await cancelExit();
  });

  test('I17 part of the fee shows as received, and the rest is still asked for', regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit'), async () => {
    const asked = await toExitFee();
    if (asked === null) {
      await cancelExit();
      test.skip(true, 'The fee of an earlier exit is still at the fee address, so nothing is asked for.');
    }
    const part = Math.floor(asked! / 2);
    await fundAddress((await pendingExit()).fundingAddress, part);

    await expect(glow.exit.feeStatus).toContainText('received', { timeout: 5 * 60_000 });
    expect(Number((await glow.exit.feeStatus.innerText()).replace(/\D/g, ''))).toBe(part);
    // Never less than the rest: each extra coin adds an input to pay for.
    const rest = await glow.exit.askedSats();
    expect(rest).toBeGreaterThanOrEqual(asked! - part);
    expect(rest).toBeLessThan(asked!);

    // What was paid stays at the fee address and counts toward I18's exit.
    await cancelExit();
  });

  test('I18 once its fee arrives, the exit is ready to start', regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit'), async () => {
    test.setTimeout(20 * 60_000);
    const asked = await toExitFee();
    if (asked !== null) {
      // Exactly what Glow asks for, from the faucet, as another wallet would pay it.
      await fundAddress((await pendingExit()).fundingAddress, asked);
    }

    // "Exit Spark" appears only once the fee has a confirmation. Never tapped here.
    await expect(glow.exit.startExit).toBeEnabled({ timeout: 15 * 60_000 });
    await expect(glow.exit.feeReceived).toBeVisible();
    await wallet.save();

    await logLine('exit fee received; the exit waits for the tester before "Exit Spark" (npm run exit:start)');
    console.log('\nThe regtest exit is ready to start. Ask the tester; on their yes: npm run exit:start\n');
  });
});

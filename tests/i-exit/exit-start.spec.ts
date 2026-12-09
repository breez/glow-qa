import { test, expect } from '../../src/fixtures/glow';
import type { TrackerReading } from '../../src/pages/UnilateralExit';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { exitBackup, logLine, openExitWallet, storedExit, writeWatch, type ExitWallet } from '../../src/utils/exitWallet';

/**
 * Starting the regtest exit, after the tester's yes: `npm run exit:start`, never part
 * of a run. I18 left the exit with its fee received and "Exit Spark" waiting;
 * this taps it, checks the tracker, and hands the exit to the timer that
 * follows it until the money lands (scripts/exit.mjs).
 */

const BASE_URL = 'https://glow-app.co';

test.describe('I. Unilateral exit, started on regtest', regtestOnly(NOT_ON_MAINNET.exitCarriedOut, '@exit-start'), () => {
  test.describe.configure({ mode: 'serial' });
  test.slow();

  let wallet: ExitWallet;
  let started: TrackerReading;
  let archivedBefore = 0;

  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(5 * 60_000);
    wallet = await openExitWallet(browser, String(testInfo.project.use.baseURL ?? BASE_URL));
  });

  test.afterAll(async () => {
    await wallet?.save().catch(() => {});
    await wallet?.close();
  });

  test('I19 Exit Spark starts the exit and shows its progress', async () => {
    const { glow } = wallet;
    archivedBefore = (await storedExit(glow.page)).archive.length;

    await glow.openUnilateralExit();
    await expect(glow.exit.startExit, 'no exit is waiting to start: run the regtest exit first (I18)').toBeEnabled();
    await glow.exit.startExit.click();

    await expect(glow.exit.tracker).toBeVisible({ timeout: 5 * 60_000 });
    await expect(glow.exit.status).not.toHaveText('Checking the blockchain...', { timeout: 60_000 });
    started = await glow.exit.trackerReading();
    await wallet.save();

    expect(started.amountSat, 'the amount on its way').toBeGreaterThan(0);
    expect(started.total, 'the transactions the exit is made of').toBeGreaterThan(0);
    expect(started.processed, 'transactions processed so far').toBeLessThanOrEqual(started.total!);
    expect(started.daysLeft ?? '').not.toBe('');
    expect(started.status).not.toBe('');
    await expect(glow.exit.closeHint).toBeVisible();
  });

  test('I20 closing the sheet does not stop the exit', async () => {
    const { glow } = wallet;
    await glow.closeSheet();
    await expect(glow.exit.inProgressRow).toBeVisible({ timeout: 30_000 });

    // A reload is what closing Glow and coming back amounts to.
    await glow.reopen({ dev: true });
    await expect(glow.exit.inProgressRow).toBeVisible({ timeout: 60_000 });
    await glow.openUnilateralExit();
    await expect(glow.exit.tracker).toBeVisible({ timeout: 60_000 });
    const now = await glow.exit.trackerReading();
    expect(now.total, 'the same exit, not a new one').toBe(started.total);
    expect(now.amountSat).toBe(started.amountSat);
    await wallet.save();

    // From here the timer follows it (scripts/exit.mjs).
    const plan = (await storedExit(glow.page)).plan;
    if (!plan) throw new Error('The exit is on screen but Glow saved no plan for it');
    const at = new Date().toISOString();
    await writeWatch({
      startedAt: at,
      destination: plan.destination,
      amountSat: started.amountSat!,
      total: started.total!,
      archivedBefore,
      lastConfirmed: now.processed ?? 0,
      lastTip: null,
      lastNextBlocks: null,
      nextCheck: Date.now() + 5 * 60_000,
      stuck: 0,
      paused: 0,
      openFailures: 0,
      landingChecks: 0,
      outcome: { kind: 'progress', message: `exit started: ${now.processed}/${now.total} processed`, at },
      announced: [],
    });
    await logLine(`exit started: ₿${started.amountSat} on its way, ${now.processed}/${now.total} processed, days left ${now.daysLeft}`);
  });

  test("I21 a running exit's data can be saved", async () => {
    // A running exit saves the copy it was built from: the operators stop
    // reporting the leaves it is moving, so a fresh export would miss them.
    const { glow } = wallet;
    await glow.openUnilateralExit();
    await expect(glow.exit.tracker).toBeVisible({ timeout: 60_000 });
    await glow.exit.advanced.click();
    const file = await glow.exit.saveBackupFile();
    try {
      const backup = await exitBackup(file);
      expect(backup.isZip, 'the file is not a zip').toBe(true);
      expect(backup.holdsExitState, 'the zip holds no exit-state.json').toBe(true);
      await expect(glow.exit.backupError).toHaveCount(0);
    } finally {
      await file.delete();
    }
    await glow.closeSheet();
  });
});

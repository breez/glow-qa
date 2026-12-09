import { test, expect, openSecondWallet } from '../../src/fixtures/glow';
import type { Engine } from '../../src/fixtures/phones';
import type { GlowApp } from '../../src/pages/GlowApp';
import { pairKey, storedPhrase } from '../../src/utils/funding';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { exitBackup } from '../../src/utils/exitWallet';

/**
 * Unilateral exit: leaving Spark without its operators.
 *
 * The last resort, for the day Spark stops operating. Someone opening this
 * screen is already having a bad day, so what it says before it starts matters
 * more than usual: fees have to come from another wallet, a destination is
 * needed, and the wait is measured in days of on-chain timelocks.
 *
 * In Settings for every user, developer mode or not, so these open it the
 * way a user would, in the normal run.
 *
 * Not tested on mainnet at all (2026-10-27): every flow in group I runs
 * on regtest. The exit itself, carried out on its own wallet, is in
 * tests/i-exit/exit-run.spec.ts.
 */

test.describe('I. Unilateral exit', regtestOnly(NOT_ON_MAINNET.exit), () => {
  test.slow();

  test.beforeEach(async ({ emptyWallet: glow }) => {
    // The shared empty wallet, loaded again as a user has it.
    await glow.reopen();
  });

  test('I1 the cost is stated before anything starts @smoke', async ({ emptyWallet: glow, view }) => {
    // A last-resort action has to say it is one before it is reachable.
    await glow.openSettings();
    await expect(glow.settings.unilateralExit).toBeVisible();
    await expect(glow.page.getByText('Use this only if Spark stops operating')).toBeVisible();

    await glow.settings.unilateralExit.click();
    await expect(glow.exit.heading).toBeVisible({ timeout: 30_000 });
    await expect(glow.exit.warning).toBeVisible();
    await expect(glow.exit.requirements).toBeVisible();

    // The three things someone has to have before they begin. Finding any of
    // them out halfway through is how a person gets stuck mid-exit.
    await expect(glow.page.getByText(/exit fees using another on-chain wallet/i)).toBeVisible();
    await expect(glow.page.getByText(/destination address/i)).toBeVisible();
    await expect(glow.page.getByText(/days of waiting/i)).toBeVisible();

    await view.check('unilateral exit, what you need');
  });

  test('I12 a file that is not an exit backup is refused', async ({ emptyWallet: glow }) => {
    // Named and typed like a backup, so the picker would offer it; only the inside is wrong.
    await glow.openUnilateralExit();
    await glow.exit.advanced.click();
    await glow.exit.restoreBackupFile({
      name: 'glow_unilateral_exit_backup.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('not an exit backup'),
    });

    await expect(glow.exit.backupError).toHaveText('That file is not a Glow unilateral exit backup.', { timeout: 30_000 });
    await expect(glow.exit.backupResult).toHaveCount(0);
  });

  test.describe('once it is open', () => {
    test.beforeEach(async ({ emptyWallet: glow }) => {
      await glow.openUnilateralExit();
      await glow.exit.start.click();
      await expect(glow.exit.destinationContinue).toBeVisible({ timeout: 30_000 });
    });

    test('I2 it asks where the money should go', async ({ emptyWallet: glow, view }) => {
      await expect(glow.exit.paste).toBeVisible();
      await expect(glow.exit.scan).toBeVisible();

      await view.check('unilateral exit, destination');
    });

    test('I3 it will not go on without a destination', async ({ emptyWallet: glow }) => {
      // Continue is disabled outright while the field is empty.
      await expect(glow.exit.destinationContinue).toBeDisabled();

      // Typing and clearing must not unlock it either.
      await glow.exit.destinationInput.fill('x');
      await expect(glow.exit.destinationContinue).toBeEnabled();
      await glow.exit.destinationInput.fill('   ');
      await expect(glow.exit.destinationContinue).toBeDisabled();

      // Still asking. An exit that proceeds with nowhere to send the money is
      // the worst possible outcome on this screen.
      await expect(glow.exit.build).toHaveCount(0);
    });

    test('I4 nonsense as a destination is refused', async ({ emptyWallet: glow }) => {
      await glow.exit.destinationInput.fill('not-an-address-at-all');
      await glow.exit.destinationContinue.click();

      await expect(glow.page.getByText('That is not an on-chain Bitcoin address')).toBeVisible({ timeout: 20_000 });
      await expect(
        glow.exit.getQuote.or(glow.page.getByText('Reading current fee rates...')),
        'reaching the fee step means nonsense was accepted',
      ).toHaveCount(0);
    });

    /*
     * The wrong network. An address from another network decodes to a script
     * that is valid here, so an exit that took it would pay coins nobody can
     * spend. #451: Send, the exit and refunds share one check, which names the
     * network. Send's mainnet side is C71.
     */
    test('I5 a testnet address is refused on regtest', async ({ emptyWallet: glow }) => {
      await glow.exit.destinationInput.fill('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx');
      await glow.exit.destinationContinue.click();

      // Testnet and signet share the tb1 prefix, so the address names either;
      // on a regtest wallet Glow calls it signet.
      await expect(
        glow.page.getByText(/^That is a (testnet|signet) address\. Enter a regtest Bitcoin address\.$/),
      ).toBeVisible({ timeout: 20_000 });
      // The fee step shows a spinner, not a button, while fee rates load
      // (#474), so either means the address was accepted.
      await expect(
        glow.exit.getQuote.or(glow.page.getByText('Reading current fee rates...')),
        'reaching the fee step means the wrong-network address was accepted',
      ).toHaveCount(0);
    });

    test('I6 a mainnet address is refused on regtest', async ({ emptyWallet: glow }) => {
      await glow.exit.destinationInput.fill('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
      await glow.exit.destinationContinue.click();

      await expect(
        glow.page.getByText('That is a mainnet address. Enter a regtest Bitcoin address.'),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        glow.exit.getQuote.or(glow.page.getByText('Reading current fee rates...')),
        'reaching the fee step means the wrong-network address was accepted',
      ).toHaveCount(0);
    });

    test('I8 backing out of the exit changes nothing', async ({ emptyWallet: glow }) => {
      await glow.page.goto(glow.url(), { waitUntil: 'domcontentloaded' });
      await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

      // Walking away mid-exit leaves an ordinary wallet, not a half-exited one.
      expect(await glow.wallet.balanceSats()).toBe(0);
      await expect(glow.wallet.sendButton).toBeEnabled();
      await expect(glow.exit.inProgressRow).toHaveCount(0);
    });
  });
});

/**
 * Recoverable Funds: money that left the balance on its own, offered for
 * recovery at the top of the payment list, to every user, developer mode or
 * not. A normal wallet has none, and must not be offered any.
 */
test.describe('I. Unilateral exit, as a normal wallet shows it', regtestOnly(NOT_ON_MAINNET.exit), () => {
  test('I25 a wallet with nothing outside its balance shows no Recoverable Funds row', async ({ emptyWallet: glow }) => {
    await expect.poll(() => glow.wallet.syncingOpacity(), { timeout: 90_000, message: 'the wallet syncs' }).toBe(0);

    // Glow shows "No payments yet" only when the list has no exit or recovery row either.
    await expect(glow.wallet.emptyStateHeading).toBeVisible();
    await expect(glow.wallet.recoverableFunds).toHaveCount(0);
    await expect(glow.page.getByRole('heading', { name: 'Recovery', exact: true })).toHaveCount(0);
  });
});

/**
 * Save exit data and Restore exit data, under Advanced on the exit's first
 * screen. The file is what an exit needs once the operators stop answering, so
 * it has to come out whole and go back only into its own wallet. Nothing is
 * paid. Each test saves its own file and deletes it: it shows how the
 * wallet's balance is split.
 */
test.describe('I. Unilateral exit: saving and restoring its data', regtestOnly(NOT_ON_MAINNET.exit, '@pair'), () => {
  test.slow();

  async function saveFrom(glow: GlowApp) {
    await glow.reopen();
    await glow.openUnilateralExit();
    await glow.exit.advanced.click();
    return glow.exit.saveBackupFile();
  }

  test('I9 Save exit data downloads a backup file', async ({ fundedWallet: glow }) => {
    const file = await saveFrom(glow);
    try {
      const backup = await exitBackup(file);
      expect(backup.name).toMatch(/^\d+_glow_unilateral_exit_backup\.zip$/);
      expect(backup.isZip, 'the file is not a zip').toBe(true);
      expect(backup.holdsExitState, 'the zip holds no exit-state.json').toBe(true);
      await expect(glow.exit.backupError).toHaveCount(0);
    } finally {
      await file.delete();
    }
  });

  test("I10 restoring a wallet's own backup adds nothing", async ({ fundedWallet: glow }) => {
    const file = await saveFrom(glow);
    try {
      await glow.exit.restoreBackupFile(await file.path());
      await expect(glow.exit.backupResult).toHaveText('Nothing new in that backup: Glow already holds it.', {
        timeout: 60_000,
      });
    } finally {
      await file.delete();
    }
  });

  test("I11 another wallet's backup is refused", async ({ fundedWallet: glow, emptyWallet: other }) => {
    const file = await saveFrom(glow);
    try {
      await glow.closeSheet();
      await other.reopen();
      await other.openUnilateralExit();
      await other.exit.advanced.click();
      await other.exit.restoreBackupFile(await file.path());
      await expect(other.exit.backupResult).toHaveText('That backup belongs to a different recovery phrase.', { timeout: 60_000 });
    } finally {
      await file.delete();
    }
  });

  /**
   * The day the file is for: Spark's operators no longer answer, and the
   * wallet is opened in a browser that holds nothing of it. On hosted regtest
   * the browser refuses every request to the three operators (the same ones
   * on every network, spark-wallet's config.rs), so this needs no local setup:
   * the wallet can't learn its leaves from them, and only the file can give
   * them back. Nothing is paid.
   */
  test('I35 with the operators unreachable, a new browser restores the exit data', async ({ fundedWallet: glow, browser }) => {
    const engine = glow.page.context().browser()!.browserType().name() as Engine;
    const phrase = await storedPhrase(pairKey(engine, glow.network), glow.network);
    expect(phrase, 'the wallet the fixture opened is stored').toBeTruthy();
    const file = await saveFrom(glow);
    const { glow: fresh, close } = await openSecondWallet(browser, glow.network);
    try {
      for (const host of ['0.spark.lightspark.com', 'spark-operator.breez.technology', '2.spark.flashnet.xyz']) {
        await fresh.page.context().route(`https://${host}/**`, (route) => route.abort('connectionrefused'));
      }
      await fresh.open();
      await fresh.restoreWallet(phrase!);
      await expect(fresh.wallet.balance, 'Glow opens the wallet with the operators unreachable').toBeVisible({ timeout: 90_000 });
      await fresh.openUnilateralExit();
      await fresh.exit.advanced.click();
      await fresh.exit.restoreBackupFile(await file.path());
      await expect(fresh.exit.backupResult).toHaveText(/^Restored \d+ (leaf|leaves)\. You can start the exit\.$/, { timeout: 60_000 });
    } finally {
      await close();
      await file.delete();
    }
  });
});

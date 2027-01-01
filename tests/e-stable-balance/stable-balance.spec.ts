import type { TestInfo } from '@playwright/test';
import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { LIGHTNING_FEE_CAP, LIGHTNING_SATS } from '../../src/utils/places';
import { topSheet } from '../../src/pages/sheet';
import { rowsSeen, watchRows } from '../../src/utils/rows';
import { stopRun } from '../../src/utils/stop';

/**
 * Group E: the stable balance, holding the wallet in USD.
 *
 * The pill beside the balance is not a display switch. It converts the wallet
 * between bitcoin and a USD-pegged token, which moves real money and charges a
 * fee, so the user has to be told before it happens and told what it costs.
 *
 * The interesting state is the mixed one: a conversion that leaves a little
 * bitcoin behind, so the wallet holds both at once and has to show both.
 */

test.describe('E. Stable balance', () => {
  test.slow();

  // Mainnet only: regtest has no USD token, so after Enable it says "Could not
  // estimate fee" (seen on regtest, 2026-10-18).
  test('E1 the pill explains Stable Balance the first time, then shows the fee before Confirm', { tag: ['@pair', '@mainnet'] }, async ({ fundedWallet: glow, view }) => {
    /*
     * Glow explains Stable Balance until Enable has been tapped once in a
     * browser, and remembers that in the browser. Forgotten here, so this is
     * the first time, then both screens in the order a user meets them; the
     * memory is put back after the test. Nothing is confirmed, so nothing
     * moves.
     */
    const before = await glow.wallet.balanceSats();
    await glow.stable.forgetExplanation();
    await glow.reopen();

    await glow.stable.toggle.click();
    await expect(glow.stable.explanation, 'the first tap explains Stable Balance').toBeVisible({ timeout: 30_000 });
    await expect(glow.stable.enable).toBeVisible();
    await expect(glow.stable.cancelButton).toBeVisible();
    await view.check('stable balance, explanation');

    await glow.stable.enable.click();
    await expect(glow.stable.feeLine, 'Enable leads to the fee').toBeVisible({ timeout: 90_000 });
    // The switch to USD spends sats, so its fee is shown in sats (glow-web #635).
    await expect(glow.stable.feeLine, 'the fee to switch to USD is in sats').toContainText('₿');
    await expect(glow.stable.confirm).toBeVisible();
    const fee = (await glow.stable.feeLine.boundingBox())!;
    const confirm = (await glow.stable.confirm.boundingBox())!;
    expect(fee.y, 'the fee is shown above Confirm').toBeLessThan(confirm.y);
    await view.check('stable balance, before converting');
    await glow.stable.cancelButton.click();
    expect(await glow.wallet.balanceSats(), 'nothing confirmed, nothing moved').toBe(before);

    await glow.stable.toggle.click();
    await expect(glow.stable.feeLine, 'later taps go straight to the fee').toBeVisible({ timeout: 90_000 });
    await expect(glow.stable.explanation).toHaveCount(0);
    await glow.stable.cancelButton.click();
    expect(await glow.wallet.balanceSats()).toBe(before);
  });

  test('E2 backing out of a conversion leaves the balance alone', { tag: '@pair' }, async ({ fundedWallet: glow }) => {
    const before = await glow.wallet.balanceSats();
    const unit = await glow.stable.currentUnit();

    await glow.stable.toggle.click();
    await expect(glow.stable.confirmButton.or(glow.stable.feeConfirm).first()).toBeVisible({
      timeout: 30_000,
    });
    // A dialog, not a sheet: Cancel is the way out, and closeSheet() waits for
    // a sheet Close button that this screen never had.
    await glow.stable.cancelButton.click();

    await expect(glow.wallet.balance).toBeVisible();
    expect(await glow.wallet.balanceSats()).toBe(before);
    expect(await glow.stable.currentUnit()).toBe(unit);
  });

  test('E7 the pill says which way it would convert @smoke', { tag: '@pair' }, async ({ fundedWallet: glow, view }) => {
    await expect(glow.stable.toggle).toBeVisible();

    // It names the unit it would move to, not the one currently held.
    await expect(glow.stable.toggle).toHaveAccessibleName(/Switch balance to (USD|SATS|USDB)/i);

    await view.check('wallet home, balance pill');
  });
});

/**
 * Converting for real. Mainnet only: the balance moves into USDB, a token
 * that exists nowhere else. These run on wallet A, in order, as one story:
 * convert to dollars, look at the wallet and at the conversion, convert back.
 * Two conversions in each browser, so four fees a run; each is read off the
 * screen first and cancelled rather than paid if it is more than the plan
 * allowed.
 *
 * E3 carries the cost of both: converting to dollars commits the run to
 * converting back, so the plan must never fund the first without the second.
 * The others skip, rather than fail, when E3 did not leave the wallet in
 * dollars.
 *
 * If either conversion fails, the whole run stops there (2026-10-19):
 * wallet A may be half-converted or left in dollars, and every test after it
 * reads A's balance in sats. Nothing else runs, the report covers what did,
 * and the tester is told; they put A right by hand. A conversion skipped because its
 * fee was over the cap converted nothing, so the run goes on.
 */
const FEE_CAP = { usd: 0.5, sats: 400 };

/**
 * Glow's own logs, saved with a failed conversion: they hold the SDK's reason
 * for not converting, which nothing on screen says (2026-10-27).
 */
async function saveGlowLogs(glow: GlowApp, testInfo: TestInfo): Promise<void> {
  await glow.openSettings();
  const download = glow.page.waitForEvent('download', { timeout: 60_000 });
  await glow.settings.downloadLogs.click();
  const file = await download;
  const path = testInfo.outputPath(file.suggestedFilename() || 'glow-logs.txt');
  await file.saveAs(path);
  await testInfo.attach('glow logs', { path });
}

test.describe('E. Stable balance: converting for real', { tag: ['@mainnet', '@pair'] }, () => {
  // In order, one at a time (each mainnet pair project has one worker), but
  // not serial: if E4 or E5 fails, E6 must still get its chance to convert
  // back.
  test.slow();

  test.afterEach(async ({ fundedWallet: glow }, testInfo) => {
    const id = testInfo.title.split(' ')[0];
    if (id !== 'E3' && id !== 'E6') return;
    if (testInfo.status === testInfo.expectedStatus || testInfo.status === 'skipped') return;
    await saveGlowLogs(glow, testInfo).catch(() => {});
    await stopRun(`${id} failed: wallet A may be half-converted or left in dollars. Put it right by hand before anything else runs.`);
  });

  const cost = (spends: number) => ({
    annotation: [
      { type: 'uses', description: '0' },
      { type: 'spends', description: String(spends) },
    ],
  });

  /**
   * Whether wallet A holds dollars, with this browser put in USD mode if so.
   *
   * Glow keeps the mode per browser, and a failed test restarts the browser:
   * the new one shows the dollars A still holds in bitcoin mode, so the pill
   * alone says there is nothing to convert back (2026-12-22: E4 failed in
   * Safari, E5 and E6 skipped, and A was left holding $4.50, which failed every
   * payment after). Glow asks "USD Balance Detected" about dollars a browser
   * has not answered for, once the load has synced: a new browser has it up
   * already. If not, the answer is forgotten and Glow reopened. Enable there
   * only turns the mode on: no money moves.
   */
  async function holdsDollars(glow: GlowApp): Promise<boolean> {
    if ((await glow.stable.currentUnit()) === 'USD') return true;
    await glow.wallet.balanceSats();
    const askedNow = await glow.stable.restorePrompt.waitFor({ timeout: 15_000 }).then(() => true, () => false);
    if (!askedNow) {
      // Not asked because this browser answered already, for dollars still held
      // (Glow lowers the answer to what is held, so 0 means none).
      const answered = Number(await glow.page.evaluate(() => localStorage.getItem('stable_balance_restore_acknowledged')));
      if (!(answered > 0)) return false;
      await glow.stable.forgetRestoreAnswer();
      await glow.reopen();
      await glow.wallet.balanceSats();
      const asked = await glow.stable.restorePrompt.waitFor({ timeout: 90_000 }).then(() => true, () => false);
      if (!asked) return false;
    }
    await glow.stable.enable.click();
    await expect
      .poll(() => glow.stable.currentUnit(), { timeout: 60_000, message: 'USD mode on for the dollars held' })
      .toBe('USD');
    return true;
  }

  test('E3 converting to USD changes what the wallet holds', cost(2 * FEE_CAP.sats), async ({ fundedWallet: glow, view }) => {
    // The SDK converts in the background and retries a failed attempt after
    // 30 s, then 60 s, then longer, so a conversion is given ten minutes.
    test.setTimeout(20 * 60_000);
    expect(await holdsDollars(glow), 'wallet A should start in bitcoin, holding no dollars').toBe(false);
    // The conversion is listed while it runs, pending, for seconds at most.
    await watchRows(glow);
    // Earlier runs' conversions are in the list too: only a new one counts.
    // A refunded one carries the same name, with "Refunded" (#541): not a conversion.
    const conversions = glow.wallet.transactions.filter({ hasText: /Conversion (to|from) / }).filter({ hasNotText: /Refunded/ });
    const listedBefore = await conversions.count();

    const { fee, paid } = await glow.stable.convert(FEE_CAP);
    test.skip(!paid, `The conversion fee (${fee}) is more than this run allows.`);

    await expect
      .poll(() => glow.stable.currentUnit(), { timeout: 240_000, message: 'unit after converting' })
      .toBe('USD');
    // The pill flips as soon as the mode is set; the conversion is listed a moment later.
    await expect
      .poll(() => conversions.count(), { timeout: 10 * 60_000, message: 'the conversion is listed' })
      .toBeGreaterThan(listedBefore);
    const conversion = conversions.first();
    await expect(conversion.locator('.bg-spark-warning.animate-pulse'), 'once done it is no longer pending').toHaveCount(0, { timeout: 240_000 });
    // And it landed: the wallet holds dollars. A swap the provider never
    // completes is refunded minutes later instead (Safari, 2026-10-27).
    await expect
      .poll(() => glow.wallet.balance.innerText().then((t) => Number(t.replace(/[^\d.]/g, '')) || 0), {
        timeout: 120_000,
        message: 'the wallet holds dollars',
      })
      .toBeGreaterThan(0);
    // On mainnet the conversion can be listed already done, within a second
    // (2026-10-27), so its pending moment is noted when seen, not required.
    const seenPending = (await rowsSeen(glow)).some((row) => /Conversion (to|from) /.test(row.text) && row.pending);
    test.info().annotations.push({ type: 'conversion seen pending', description: String(seenPending) });
    await view.check('wallet home, holding USD');
  });

  test('E4 a few sats received while in USD stay as change', cost(LIGHTNING_FEE_CAP), async ({ fundedWallet: glow, fundedPeer: payee, view }) => {
    test.skip(!(await holdsDollars(glow)), 'E3 did not convert, so there is no USD to look at.');
    /*
     * Glow converts bitcoin that arrives in USD only above a minimum, so a few
     * sats stay bitcoin, shown under the dollars as "₿ … change". Paid in by B
     * here, so the change is there every run rather than whatever a conversion
     * happens to leave (2026-10-18): the one payment of a run from B to
     * A, inside the pair.
     */
    const dollars = (await glow.wallet.balance.innerText()).trim();
    // E3's conversion can leave change of its own (₿4 on 2026-12-22, read as
    // if it were B's payment before that had landed): only a rise counts.
    const change = glow.page.getByText('change', { exact: true }).locator('xpath=..');
    const changeSats = async () =>
      (await change.isVisible()) ? Number((await change.innerText()).replace(/[^\d]/g, '')) || 0 : 0;
    const changeBefore = await changeSats();

    // In USD, Receive starts in dollars: switched to sats, so it asks for 5
    // sats and not $5.
    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await expect(glow.receive.amountUnit).not.toHaveText('₿');
    await glow.receive.amountUnit.click();
    await expect(glow.receive.amountUnit).toHaveText('₿');
    await glow.receive.amountInput.pressSequentially(String(LIGHTNING_SATS), { delay: 150 });
    await glow.receive.generateInvoice.click();
    await glow.receive.invoiceText.waitFor({ timeout: 60_000 });
    const invoice = await glow.receive.copyValue();
    await glow.closeSheet();

    await payee.openSend();
    await payee.send.enterDestination(invoice);
    await expect(payee.send.confirmButton).toBeEnabled({ timeout: 60_000 });
    await payee.send.confirm();
    await expect(payee.send.success).toBeVisible({ timeout: 120_000 });
    await payee.closeSheet();

    await expect
      .poll(changeSats, { timeout: 120_000, message: 'the 5 sats B paid show as change' })
      .toBeGreaterThanOrEqual(changeBefore + LIGHTNING_SATS);
    expect((await glow.wallet.balance.innerText()).trim(), 'too few to convert, so the dollars stay as they were').toBe(dollars);
    await view.check('wallet home, USD with change');
  });

  test('E5 a converted payment says what it was converted from', cost(0), async ({ fundedWallet: glow }) => {
    test.skip(!(await holdsDollars(glow)), 'E3 did not convert, so there is no conversion to open.');
    // The conversion's own line, found by its name rather than taken as the
    // newest: payments that came in after it, like E4's 5 sats, sit above it.
    // E3's conversion, into dollars: not an earlier run's conversion back to bitcoin.
    // Nor one that was refunded, which converted nothing (#541).
    await glow.wallet.transactions
      .filter({ hasText: /Conversion (to|from) / })
      .filter({ hasNotText: /to Bitcoin/ })
      .filter({ hasNotText: /Refunded/ })
      .first()
      .click();
    await glow.paymentDetails.conversionDetails.click();

    // What went in, in bitcoin, and what came out, in dollars.
    const sheet = topSheet(glow.page);
    await expect(sheet).toContainText(/Initial Amount\s*₿\s*\d/);
    await expect(sheet).toContainText(/Converted Amount\s*\$\s*\d/);
  });

  test('E6 converting back returns to bitcoin', cost(0), async ({ fundedWallet: glow }) => {
    test.setTimeout(15 * 60_000);
    test.skip(!(await holdsDollars(glow)), 'E3 did not convert, so there is nothing to convert back.');

    // The dollars show a moment after the wallet loads (0.00 until then).
    const dollarsShown = () => glow.wallet.balance.innerText().then((t) => Number(t.replace(/[^\d.]/g, '')) || 0);
    await expect.poll(dollarsShown, { timeout: 90_000, message: 'the dollars held show' }).toBeGreaterThan(0).catch(() => {});
    const dollars = await dollarsShown();
    // The sats already held, shown as "₿ … change" under the dollars.
    const change = Number(((await glow.wallet.fiatAmount.innerText().catch(() => '')).match(/[\d\s]+(?=\s*change)/)?.[0] ?? '0').replace(/\s/g, ''));
    // With nothing held in dollars Glow only switches the mode back, moving no money.
    const { fee, paid } = await glow.stable.convert(FEE_CAP, { allowNothingToConvert: true });
    // Left in dollars, wallet A would turn every later payment into a
    // conversion. Say so loudly rather than skip quietly.
    expect(paid, `Converting back was not confirmed: the fee (${fee}) is over the cap. Wallet A is still in USD.`).toBe(true);

    await expect
      .poll(() => glow.stable.currentUnit(), { timeout: 240_000, message: 'unit after converting back' })
      .toBe('SATS');
    // The pill flips at once; the dollars come back as sats in the background,
    // and a page closed before then leaves them in dollars (2026-10-27).
    if (dollars > 0) {
      await expect
        .poll(() => glow.wallet.balanceSats(), { timeout: 10 * 60_000, message: 'the dollars come back as sats' })
        .toBeGreaterThan(change + 100);
    }
  });
});

/**
 * The pill on the empty wallet: nothing to convert. Mainnet only: regtest has
 * no USD token, so there Glow cannot even say the balance is too low.
 */
const TOO_LOW = 'Balance too low to convert: it will remain as change';

test.describe('E. Stable balance: an empty wallet', { tag: '@mainnet' }, () => {
  test('E8 an empty wallet is told its balance is too low to convert', async ({ emptyWallet: glow }) => {
    await glow.stable.acceptExplanation();
    await glow.reopen();

    await glow.stable.toggle.click();
    await expect(glow.page.getByText(TOO_LOW)).toBeVisible({ timeout: 60_000 });
    await glow.stable.cancelButton.click();

    expect(await glow.stable.currentUnit(), 'backing out changes nothing').toBe('SATS');
    expect(await glow.wallet.balanceSats()).toBe(0);
  });
});

/**
 * Under the conversion minimum. Glow asks the SDK for the conversion service's
 * minimum (Flashnet's Orchestra, glow-web #635): about $0.82, some 1 870 sats
 * on 2026-12-16. Below it Glow says the balance is too low and quotes no fee.
 * The minimum moves with the price, so it is not read here: 500 sats is well
 * under it. On wallet B, which starts a run with about 100 sats; skipped
 * otherwise. Nothing is converted.
 */
const UNDER_MINIMUM = 500;

test.describe('E. Stable balance: under the conversion minimum', { tag: ['@mainnet', '@pair'] }, () => {
  test('E9 a balance under the conversion minimum is told it is too low', async ({ fundedPeer: glow }) => {
    const held = await glow.wallet.balanceSats();
    test.skip(held === 0 || held > UNDER_MINIMUM, `Wallet B holds ${held} sats; this needs 1 to ${UNDER_MINIMUM} (E8 covers an empty wallet).`);

    await glow.stable.acceptExplanation();
    await glow.reopen();
    await glow.stable.toggle.click();
    await expect(glow.page.getByText(TOO_LOW)).toBeVisible({ timeout: 60_000 });
    await expect(glow.stable.feeLine, 'no fee is quoted for what cannot be converted').toHaveCount(0);
    await glow.stable.cancelButton.click();

    expect(await glow.stable.currentUnit(), 'backing out leaves it in bitcoin').toBe('SATS');
    expect(await glow.wallet.balanceSats()).toBe(held);
  });
});

/**
 * A conversion that fails (#541). The SDK converts after the mode switches,
 * so Glow only learns of a failure from the SDK's event, and says so: in the
 * switch's own dialog (E10), and under the balance until the retry (E11).
 *
 * Forced on mainnet by blocking the conversion provider (Flashnet's
 * Orchestra, orchestration.flashnet.xyz) in this browser, where the SDK runs. The SDK
 * asks the provider for a quote before it sends anything, so it fails there
 * and no money moves. The fee is quoted first, while the provider still
 * answers. The switch back to bitcoin needs no provider (nothing was
 * converted), so it is made before the provider is let through again: the
 * SDK's retry never runs. On wallet A, in bitcoin, holding at least the
 * minimum: when Glow says the balance is too low instead of quoting a fee,
 * the test is skipped (E9).
 */
test.describe('E. Stable balance: a conversion that fails', { tag: ['@mainnet', '@pair'] }, () => {
  test.slow();

  const PROVIDER = 'https://orchestration.flashnet.xyz/**';
  const cost = { annotation: [{ type: 'uses', description: '0' }, { type: 'spends', description: '0' }] };

  /** Wallet A, in bitcoin, switched to USD with the provider blocked between the fee and Confirm. */
  async function switchWithProviderBlocked(glow: GlowApp): Promise<void> {
    expect(await glow.stable.currentUnit(), 'wallet A should start in bitcoin').toBe('SATS');
    const held = await glow.wallet.balanceSats();

    await glow.stable.acceptExplanation();
    await glow.reopen();
    await glow.stable.toggle.click();
    await glow.stable.feeLine.or(glow.stable.tooLow).first().waitFor({ timeout: 90_000 });
    if (await glow.stable.tooLow.isVisible()) {
      await glow.stable.cancelButton.click();
      test.skip(true, `Wallet A holds ${held} sats, under the conversion minimum: there is nothing to convert.`);
    }
    await expect(glow.stable.feeLine, 'the fee is quoted while the provider answers').toBeVisible();

    await glow.page.route(PROVIDER, (route) => route.abort('connectionrefused'));
    const reaches = await glow.page.evaluate(() =>
      fetch('https://orchestration.flashnet.xyz/v1/orchestration/limits?sourceChain=spark', { cache: 'no-store' }).then(() => true, () => false)
    );
    expect(reaches, 'the provider is blocked before Confirm').toBe(false);
    await glow.stable.confirm.click();
  }

  /** Back to bitcoin with the provider still blocked, then the provider let through. Nothing was converted. */
  async function backToBitcoin(glow: GlowApp): Promise<void> {
    try {
      const ok = glow.page.getByRole('button', { name: 'OK', exact: true });
      if (await ok.isVisible()) await ok.click();
      await glow.dismissAnySheet().catch(() => {});
      if ((await glow.stable.currentUnit()) === 'USD') {
        await glow.stable.toggle.click();
        await expect(glow.stable.tooLow, 'no dollars to convert back').toBeVisible({ timeout: 60_000 });
        await glow.stable.confirm.click();
        await expect.poll(() => glow.stable.currentUnit(), { timeout: 60_000 }).toBe('SATS');
      }
    } finally {
      await glow.page.unroute(PROVIDER);
    }
  }

  test.afterEach(async ({ fundedWallet: glow }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus || testInfo.status === 'skipped') return;
    await saveGlowLogs(glow, testInfo).catch(() => {});
    if ((await glow.stable.currentUnit().catch(() => 'USD')) !== 'SATS') {
      await stopRun(`${testInfo.title.split(' ')[0]} failed with wallet A left in USD mode. Put it right by hand before anything else runs.`);
    }
  });

  test('E10 a switch to USD whose conversion fails says the balance has not converted yet', cost, async ({ fundedWallet: glow, view }) => {
    try {
      await switchWithProviderBlocked(glow);
      // Glow waits up to 90 s for the conversion before saying so (glow-web #635).
      await expect(
        glow.page.getByText("Switched to USD, but your balance hasn't converted yet. Glow will retry automatically.")
      ).toBeVisible({ timeout: 120_000 });
      await expect(glow.page.getByRole('button', { name: 'OK', exact: true })).toBeVisible();
      await view.check('stable balance, not converted');
    } finally {
      await backToBitcoin(glow);
    }
  });

  test('E11 the balance it could not convert is shown under the balance until the retry', cost, async ({ fundedWallet: glow, view }) => {
    try {
      await switchWithProviderBlocked(glow);
      const ok = glow.page.getByRole('button', { name: 'OK', exact: true });
      await ok.click({ timeout: 120_000 });

      const notConverted = glow.page.getByRole('button', { name: /Not converted/ });
      await expect(notConverted).toBeVisible({ timeout: 60_000 });
      await notConverted.click();

      const sheet = topSheet(glow.page);
      await expect(sheet.getByText('Balance to Convert', { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(sheet).toContainText(/Amount\s*₿\s*[\d\s ]+/);
      await expect(sheet.getByText('Next Attempt', { exact: true })).toBeVisible();
      await expect(sheet.getByText("This amount hasn't converted to USD yet. Glow will retry automatically.")).toBeVisible();
      await view.check('balance to convert');
    } finally {
      await backToBitcoin(glow);
    }
  });
});

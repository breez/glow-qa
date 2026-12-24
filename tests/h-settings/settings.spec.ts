import type { GlowApp } from '../../src/pages/GlowApp';
import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group H: changing settings.
 *
 * Every test borrows the shared empty wallet. What one changes (currencies,
 * the claim fee limit) is put back when it hands the wallet on, so the next
 * test finds the settings as they were: src/fixtures/shared-wallets.ts. A
 * test that changes the currencies also ends by choosing dollars alone again
 * on screen (2026-10-15).
 */

test.describe('H. Settings, buying bitcoin, error messages: settings', () => {
  /**
   * Choose a second and third currency.
   *
   * A fresh wallet starts with USD alone, so anything about ordering or
   * cycling has to put more than one there first. H2 and G7 assumed an
   * earlier test had done it, which holds only when the whole file runs in
   * order on one wallet — it does not, and both failed on having one currency.
   */
  async function chooseSeveralCurrencies(glow: GlowApp): Promise<string[]> {
    await glow.fiat.waitForList();
    for (const code of ['EUR', 'GBP']) {
      const row = glow.fiat.currency(code);
      await expect(row).toBeVisible();
      if (!(await glow.fiat.isSelected(code))) await row.click();
    }
    return glow.fiat.selectedOrder();
  }

  test('H1 Settings shows the sections a normal user gets @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openSettings();

    for (const section of ['Backup', 'Display', 'Automatic Claims', 'Diagnostics', 'Account']) {
      await expect(glow.settings.section(section)).toBeVisible();
    }
    await expect(glow.settings.recoveryPhrase).toBeVisible();
    await expect(glow.settings.fiatCurrencies).toBeVisible();
    // The Display rows carry plain signs, not icons: the currencies row the
    // sign of the currency in use (dollars alone, on this wallet), Buy
    // Bitcoin the bitcoin sign. H47 has the currencies row in euros.
    await expect(glow.settings.fiatCurrencies).toContainText('$');
    await expect(glow.settings.buyBitcoin).toContainText('₿');
    // Language sits under Display, beside the currencies, naming the one in use.
    await expect(glow.settings.languageRow).toBeVisible();
    await expect(glow.settings.languageRow).toContainText('English');
    await expect(glow.settings.downloadLogs).toBeVisible();

    await view.check('settings');
  });

  test('H2 the currency order sticks', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await expect(glow.fiat.heading).toBeVisible();

    // Ordering is the whole point of choosing several: the first is the one
    // shown on the balance.
    const before = await chooseSeveralCurrencies(glow);
    expect(before.length).toBeGreaterThan(1);

    // Move the second one up rather than the first: the top row's "Move up" is
    // disabled, being already top.
    const second = before[1]!;
    await expect(glow.fiat.moveUp(second)).toBeEnabled();
    await glow.fiat.moveUp(second).click();

    await glow.fiat.close();
    await glow.settings.fiatCurrencies.click();

    expect(await glow.fiat.selectedOrder()).not.toEqual(before);

    await glow.fiat.close();
    await glow.settings.close();
    await glow.backToUsd();
  });

  test('H3 deselecting every currency does not break the balance', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await expect(glow.fiat.heading).toBeVisible();

    await glow.fiat.deselectAll();
    await glow.fiat.close();
    await glow.settings.close();

    // Whatever the app decides to show, it must still show a balance.
    await expect(glow.wallet.balance).toBeVisible();
    expect(await glow.wallet.balanceSats()).toBe(0);

    await glow.backToUsd();
  });

  test('H4 a changed fee limit is kept', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    const limit = glow.settings.maxFeeValue;
    await expect(limit).toBeVisible();
    const next = String(Number((await limit.inputValue()) || '500') + 100);
    await limit.fill(next);
    await glow.settings.saveChanges.click();

    await glow.settings.close();
    await glow.openSettings();
    await expect(glow.settings.maxFeeValue).toHaveValue(next);
  });

  test('H5 each fee limit type offers its own input', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await expect(glow.settings.maxFeeType).toBeVisible();

    // Read the options rather than assume their wording: the labels are the
    // app's to change, the rule that each offers an input is not.
    const options = await glow.settings.maxFeeTypes();
    expect(options.length).toBeGreaterThan(1);

    for (const option of options) {
      await glow.settings.maxFeeType.selectOption({ label: option });
      await expect(glow.settings.maxFeeValue.or(glow.settings.maxFeeRate).first()).toBeVisible();
    }
  });

  test('H6 logs download as a file', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    const download = glow.page.waitForEvent('download', { timeout: 60_000 });
    await glow.settings.downloadLogs.click();
    const file = await download;

    expect(file.suggestedFilename()).toBeTruthy();
  });

  test('H7 the version is on screen', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await expect(glow.settings.version).toBeVisible();
    await expect(glow.settings.version).toHaveText(/^Glow v\d+\.\d+/);
  });

  test('H8 the account deletion guide opens', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await expect(glow.settings.deleteAccountGuide).toBeVisible();

    const opened = glow.page.context().waitForEvent('page', { timeout: 30_000 }).catch(() => null);
    await glow.settings.deleteAccountGuide.click();
    const guide = await opened;

    if (guide) {
      await expect(guide).toHaveURL(/.+/);
      await guide.close();
    } else {
      // Opened in place rather than a new tab: it still has to say something.
      await expect(glow.page.getByText(/delet/i).first()).toBeVisible();
    }
  });

  test('H9 Settings lists the buy providers to switch on or off', async ({ emptyWallet: glow }) => {
    await glow.openSettings();
    await glow.settings.buyBitcoin.click();
    await expect(glow.buy.heading).toBeVisible();

    // All three providers, all switched on, on every network.
    await expect(glow.buy.listed('MoonPay')).toBeVisible();
    await expect(glow.buy.listed('Cash App')).toBeVisible();
    await expect(glow.buy.listed('Mt Pelerin')).toBeVisible();
    await expect(glow.buy.providerSwitches).toHaveCount(3);
    for (const box of await glow.buy.providerSwitches.all()) {
      await expect(box).toHaveAttribute('aria-checked', 'true');
    }

    // Cash App and Mt Pelerin work on mainnet alone, and the page says so everywhere else.
    await expect(glow.buy.mainnetOnly).toHaveCount(glow.network === 'mainnet' ? 0 : 2);
  });

  test('H10 several currencies can be chosen at once', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await expect(glow.fiat.heading).toBeVisible();
    await glow.fiat.waitForList();

    // A tap can miss (Safari, 2026-10-27, 2026-11-10 and 2026-11-16, when both
    // landed while the page was still sliding in), as chooseOnly knows: each
    // is tapped until it shows ticked.
    for (const code of ['EUR', 'GBP']) {
      const row = glow.fiat.currency(code);
      await expect(row).toBeVisible();
      await expect(async () => {
        if (!(await glow.fiat.isSelected(code))) await row.click();
        expect(await glow.fiat.isSelected(code)).toBe(true);
      }).toPass({ timeout: 15_000 });
    }

    const chosen = await glow.fiat.selectedOrder();
    expect(chosen.length).toBeGreaterThan(1);

    await glow.fiat.close();
    await glow.settings.fiatCurrencies.click();
    // The whole set has to survive, not just the last one tapped.
    expect(await glow.fiat.selectedOrder()).toEqual(chosen);

    await view.check('settings, several currencies chosen');

    await glow.fiat.close();
    await glow.settings.close();
    await glow.backToUsd();
  });

  test('H11 a normal user never sees the developer rows @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openSettings();

    // Behind the five-tap dev unlock: Database, Network, Sync Settings, LNURL
    // and Passkey.
    await expect(glow.settings.exportDatabase).toBeHidden();
    await expect(glow.settings.regtestButton).toBeHidden();
    await expect(glow.settings.syncInterval).toBeHidden();
    await expect(glow.settings.lnurlDomain).toBeHidden();
    await expect(glow.settings.section('Passkey')).toBeHidden();
    await expect(glow.settings.version).not.toHaveText(/\(dev\)/);

    // Unilateral Exit is not a developer row: every user is offered it
    // (glow-web 5c24ee9).
    await expect(glow.settings.unilateralExit).toBeVisible();
  });

  test('H47 the currencies row in Settings carries the sign of the currency in use', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // Euros alone: the balance is in euros, and so is the row's sign
    // (glow-web #587; H1 has it in dollars).
    await glow.showOnlyCurrency('EUR');

    await glow.openSettings();
    await expect(glow.settings.fiatCurrencies).toContainText('€');
    await expect(glow.settings.fiatCurrencies).not.toContainText('$');
    await glow.settings.close();

    await glow.backToUsd();
  });

  /*
   * The Saudi riyal and the UAE dirham have official signs (Unicode's U+20C1
   * and U+20C3) that hardly any font carries yet, so Glow ships a font of its
   * own holding just those two, "Glow Currency Signs" (glow-web #597, #598).
   * The browser fetches it only once one of the signs is drawn, so the font
   * loaded is the proof the sign on screen is Glow's drawing of it.
   */
  for (const [code, sign, name] of [
    ['SAR', '⃁', 'Saudi riyal'],
    ['AED', '⃃', 'UAE dirham'],
  ] as const) {
    test(`H49 ${name}s alone: the currencies row in Settings carries the official sign, in Glow's own font`, async ({ emptyWallet: glow, view }) => {
      // Fake money's currency list has no Saudi riyal (2026-12-03), so there is
      // none to choose on regtest; the dirham has the same new kind of sign.
      test.skip(code === 'SAR' && glow.network === 'regtest', "Hosted regtest's currency list has no Saudi riyal: the riyal sign is checked on mainnet.");
      await glow.showOnlyCurrency(code);

      await glow.openSettings();
      await expect(glow.settings.fiatCurrencies).toContainText(sign);
      await expect(glow.settings.fiatCurrencies, 'the sign, not the currency code').not.toContainText(code);
      await expect
        .poll(
          () =>
            glow.page.evaluate(() => {
              let loaded = false;
              document.fonts.forEach((f) => {
                if (f.family.replace(/["']/g, '') === 'Glow Currency Signs' && f.status === 'loaded') loaded = true;
              });
              return loaded;
            }),
          { timeout: 15_000, message: "the sign should be drawn in Glow's own currency-sign font" },
        )
        .toBe(true);
      await view.check(`settings, ${name}`);
      await glow.settings.close();

      await glow.backToUsd();
    });
  }

  test('H50 a currency dragged by its handle stays where it was dropped', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    /*
     * The Fiat Currencies page reorders the chosen currencies with the arrows
     * (H2) or by dragging a row's handle, on a touch screen too (glow-web
     * #595). The first is dragged down onto the last, so it ends last.
     */
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await expect(glow.fiat.heading).toBeVisible();

    const before = await chooseSeveralCurrencies(glow);
    expect(before.length).toBeGreaterThan(2);
    const first = before[0]!;
    const last = before[before.length - 1]!;
    const expected = [...before.slice(1), first];

    const how = await glow.fiat.drag(first, last);
    test.info().annotations.push({ type: 'note', description: `dragged with ${how === 'touch' ? "Chrome's touch input" : 'the mouse'}` });
    await expect
      .poll(() => glow.fiat.selectedOrder(), { timeout: 10_000, message: 'the dragged currency should land last' })
      .toEqual(expected);

    // It sticks: the page left and opened again shows the same order.
    await glow.fiat.close();
    await glow.settings.fiatCurrencies.click();
    expect(await glow.fiat.selectedOrder()).toEqual(expected);
    await glow.fiat.close();
    await glow.settings.close();

    await glow.backToUsd();
  });

  test('H12 closing the share sheet on a backup is the end of it', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    test.slow();
    /*
     * #455. Cancelling the share sheet on an exit backup or a log export used
     * to bring up a second one behind it, or start a download nobody asked
     * for. Headless Chrome has no share sheet, so `navigator.share` is
     * replaced with one that rejects the way a cancel does, and the test
     * watches for a second attempt.
     */

    await glow.page.evaluate(() => {
      const w = window as unknown as { __shareCalls: number };
      w.__shareCalls = 0;
      // Without canShare the app goes straight to a download and never
      // shares at all, so it has to believe files can be shared.
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: () => {
          w.__shareCalls += 1;
          // A plain error, no AbortError name: the cancel #455 taught the app
          // to recognise. An AbortError was handled before it.
          return Promise.reject(new Error('Share canceled'));
        },
      });
    });

    await glow.openSettings();
    const downloaded = glow.page.waitForEvent('download', { timeout: 5_000 }).then(() => true).catch(() => false);
    await glow.settings.downloadLogs.click();
    await glow.page.waitForTimeout(3_000);
    expect(await downloaded, 'a cancelled share must not turn into a download').toBe(false);

    const calls = await glow.page.evaluate(
      () => (window as unknown as { __shareCalls?: number }).__shareCalls ?? 0,
    );
    console.log(`  share attempts after one cancel: ${calls}`);
    expect(calls, 'one share sheet, and no second one after the cancel').toBe(1);

    // The stand-in share sheet lives in the page: load it again so the next
    // borrower gets the real one.
    await glow.reopen();
  });

  test.describe('a settings value', () => {
    test.beforeEach(async ({ emptyWallet: glow }) => {
      await glow.openSettings();
    });

    for (const [label, value] of [
      ['a negative fee limit', '-100'],
      ['letters', 'abc'],
    ] as const) {
      test(`H13 ${label} is not kept`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        /*
         * The limit is an `<input type="number">`, so `fill()` with anything
         * non-numeric throws before the app is involved — that was the suite
         * failing, not Glow. Typed key by key, the field simply refuses the
         * characters and stays empty, and "Save Changes" is disabled while it
         * is (`disabled={!enteredFee}`), so there is nothing to save.
         */
        await glow.settings.maxFeeValue.click();
        await glow.settings.maxFeeValue.press('Control+a');
        await glow.page.keyboard.type(value);

        const typed = await glow.settings.maxFeeValue.inputValue();

        /*
         * What the field shows while being typed is not the test. A minus can
         * be entered and `min={0}` does not stop it — but "Save Changes" is
         * disabled unless the value parses to a limit, and a negative never
         * does. So nonsense is refused at the button, and there is nothing to
         * save or to come back to.
         */
        if (typed === '' || !(Number(typed) >= 0)) {
          await expect(glow.settings.saveChanges).toBeDisabled();
          return;
        }

        await glow.settings.saveChanges.click();
        await glow.settings.close();
        await glow.openSettings();

        // Whatever it does, it must not come back holding nonsense: the claim
        // limit decides whether a deposit is taken automatically.
        const kept = await glow.settings.maxFeeValue.inputValue();
        expect(Number(kept) >= 0 || kept === '').toBe(true);
      });
    }
  });
});

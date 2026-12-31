import { test, expect, sideBySide, labelPair } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { topSheet } from '../../src/pages/sheet';
import { costs, LIGHTNING_FEE_CAP, LIGHTNING_SATS, lightningCost, mainnetNeeds, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { satsPerUsd } from '../../src/utils/rate';
import { invoiceFromAddress, playWithdrawLink } from '../../src/utils/lnurl';
import {
  LNBITS_CAP_SATS,
  LNBITS_DOWN,
  LNBITS_FIRST_WITHDRAWAL,
  LNBITS_HOST,
  lnbitsUp,
  lnbitsWallet,
  noteDown,
  noteFunded,
  recordSent,
  sentThisRun,
  type LnbitsWallet,
} from '../../src/utils/lnbits';
import { allowLnbitsInvoice, BREEZ_LN_DOMAINS, invoiceSats } from '../../src/utils/safety';
import { OWN_LN_MISSING, ownLightningAddress, syncedBalance } from '../../src/utils/mainnet';

/**
 * Group B: receiving bitcoin.
 *
 * The address and invoice tests carry the highest risk in the suite. An
 * address belonging to the wrong chain looks completely ordinary on screen and
 * sends money somewhere it can never be recovered from.
 */

/*
 * Most of these only ask for invoices and addresses, so they borrow the shared
 * empty wallet. B5, B9 and B10 are paid, which would leave money in it, so
 * the receiving wallet is the funded peer and the funded wallet pays it: the
 * money stays in the pair.
 */
test.describe('B. Receiving bitcoin', () => {
  test('B1 Receive offers both ways bitcoin can arrive @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openReceive();

    await expect(glow.receive.heading).toBeVisible();
    await expect(glow.receive.btcTab).toBeVisible();
    // Lightning and on-chain are one tab now, switched between rather than
    // chosen separately.
    await expect(glow.receive.lightningTab).toBeVisible();
    await expect(glow.receive.bitcoinTab).toBeVisible();
    await expect(glow.receive.methodSwitch).toBeVisible();

    await view.check('receive, lightning');
  });

  test('B2 an invoice is for the amount asked for, on the right chain @smoke', async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    const invoice = await glow.receive.createInvoice(5_000);

    await expect(glow.receive.invoiceText).toBeVisible();
    // lnbcrt is a regtest invoice, lnbc a mainnet one. Getting this wrong
    // would mean the app built an invoice for a different chain entirely.
    expect(invoice.startsWith(glow.network === 'regtest' ? 'lnbcrt' : 'lnbc')).toBe(true);
    expect(invoice.length).toBeGreaterThan(100);
  });

  test('B3 the preset amounts fill the field', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await expect(glow.receive.invoiceHeading).toBeVisible();

    // The presets follow the dollar rate (B12), so they are read, not assumed.
    await expect.poll(() => glow.receive.presetValues(), { timeout: 30_000 }).toHaveLength(3);
    for (const preset of await glow.receive.presetValues()) {
      await glow.receive.amountPreset(preset).click();
      await expect(glow.receive.amountInput).toHaveValue(String(preset));
    }

    await view.check('receive, create invoice');
  });

  test('B4 an invoice needs an amount before it can be made', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    await glow.receive.showAmountPanel.click();

    await expect(glow.receive.generateInvoice).toBeDisabled();
    await glow.receive.amountInput.fill('5000');
    await expect(glow.receive.generateInvoice).toBeEnabled();
    await glow.receive.amountInput.fill('');
    await expect(glow.receive.generateInvoice).toBeDisabled();
  });

  test('B5 the on-chain address is on the right chain @smoke', async ({ emptyWallet: glow, view }) => {
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible();

    const address = await glow.receive.copyValue();
    // bcrt1 is regtest, bc1 mainnet. Money sent to the wrong one is gone.
    expect(address.startsWith(glow.network === 'regtest' ? 'bcrt1' : 'bc1')).toBe(true);
    expect(address.length).toBeGreaterThan(40);

    await view.check('receive, bitcoin address');
  });

  test('B6 what is copied matches what is shown', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible();

    const shown = await glow.receive.displayedValue.innerText();
    const copied = await glow.receive.copyValue();

    // The screen shortens the middle, so both ends have to line up.
    const [head, tail] = shown.split('...');
    expect(copied.startsWith((head ?? '').trim())).toBe(true);
    expect(copied.endsWith((tail ?? '').trim())).toBe(true);
  });

  test('B7 two invoices are never the same invoice', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    const first = await glow.receive.createInvoice(1_000);
    await glow.closeSheet();
    await glow.openReceive();
    const second = await glow.receive.createInvoice(1_000);

    expect(first).not.toBe(second);
  });

  test('B8 both kinds of destination stay reachable', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible();

    await glow.receive.lightningTab.click();
    await expect(glow.receive.showAmountPanel).toBeVisible();
    await expect(glow.receive.bitcoinAddress).toBeHidden();

    await glow.receive.bitcoinTab.click();
    await expect(glow.receive.bitcoinAddress).toBeVisible();
  });

  test('B9 a payment arriving shows up without a refresh', { tag: '@pair', annotation: lightningCost() }, async ({
    fundedPeer: glow,
    fundedWallet: payer,
  }) => {
    test.slow();
    const amount = LIGHTNING_SATS;
    await sideBySide(payer, glow);
    const before = await glow.wallet.balanceSats();
    let invoice = '';

    await test.step('this wallet asks to be paid', async () => {
      await glow.openReceive();
      invoice = await glow.receive.createInvoice(amount);
      await glow.closeSheet();
    });

    await test.step('someone else pays it', async () => {
      await labelPair(payer, glow);
      await payer.openSend();
      await payer.send.enterDestination(invoice);
      await expect(payer.send.confirmButton).toBeEnabled();
      await payer.send.confirm();
    });

    await test.step('it appears here on its own', async () => {
      // Nothing is reloaded on purpose: the wallet is expected to notice.
      await expect
        .poll(() => glow.wallet.balanceSats(), { timeout: 180_000, message: 'balance after being paid' })
        .toBe(before + amount);
      await expect(glow.wallet.transactions.first()).toBeVisible();
    });
  });

  test('B10 being paid is celebrated, and the celebration goes away', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[lightningCost()].flat()] }, async ({
    fundedPeer: glow,
    fundedWallet: payer,
  }) => {
    test.slow();
    const before = await glow.wallet.balanceSats();
    await glow.openReceive();
    const invoice = await glow.receive.createInvoice(LIGHTNING_SATS);
    await glow.closeSheet();

    await payer.openSend();
    await payer.send.enterDestination(invoice);
    await payer.send.confirm();

    await expect
      .poll(() => glow.wallet.balanceSats(), { timeout: 180_000 })
      .toBeGreaterThan(before);
    // However it is celebrated, the wallet has to be usable again after.
    await expect(glow.wallet.sendButton).toBeVisible({ timeout: 60_000 });
    await expect(glow.wallet.receiveButton).toBeEnabled();
  });

  test('B11 the switch says which way bitcoin would arrive', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    await glow.openReceive();

    // The switch names the other option, like the balance pill: reading it the
    // wrong way round would have someone hand out an on-chain address
    // believing it was a Lightning invoice.
    const before = await glow.receive.receiveMethod();
    await glow.receive.methodSwitch.click();
    await expect.poll(() => glow.receive.receiveMethod()).not.toBe(before);
  });

  test('B12 the receive presets are the round amounts nearest $10, $50 and $200', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({
    emptyWallet: glow,
  }) => {
    test.slow();
    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await expect(glow.receive.invoiceHeading).toBeVisible();

    // Receive has no balance to scale against, so the balance plays no part:
    // each preset is the round amount (1, 2 or 5 times a power of ten, never
    // under 1 000 sats) nearest one of $10, $50 and $200 at the dollar rate.
    // They appear once the dollar rate has loaded.
    await expect.poll(() => glow.receive.presetValues(), { timeout: 30_000 }).toHaveLength(3);
    const presets = await glow.receive.presetValues();
    expect([...presets].sort((a, b) => a - b)).toEqual(presets);
    for (const preset of presets) {
      expect(preset % 1000).toBe(0);
      expect([1, 2, 5]).toContain(preset / 10 ** Math.floor(Math.log10(preset)));
    }

    // The nearest round amount sits within a factor of about 1.6 of its
    // target; the slack above that covers Glow's rate and the exchange's
    // differing a little. Before Glow has a rate it counts 1 000 sats a dollar.
    const rate = await satsPerUsd();
    if (rate === null) {
      test.info().annotations.push({ type: 'note', description: 'No exchange answered: the presets were not checked against $10, $50 and $200.' });
      return;
    }
    const near = (sats: number, target: number) => Math.abs(Math.log(sats / target)) <= Math.log(1.65);
    const fits = (perUsd: number) => [10, 50, 200].every((usd, i) => near(presets[i] ?? 0, usd * perUsd));
    expect(fits(rate) || fits(1000), `presets ${presets.join(', ')} at ${Math.round(rate)} sats a dollar`).toBe(true);
  });

  test('B13 rapid taps on Generate Invoice make one invoice, not several', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    test.slow();
    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await glow.receive.amountInput.fill('1000');

    await glow.receive.generateInvoice.click();
    await glow.receive.generateInvoice.click({ force: true, timeout: 3_000 }).catch(() => {});
    await glow.receive.generateInvoice.click({ force: true, timeout: 3_000 }).catch(() => {});

    await expect(glow.receive.invoiceText).toBeVisible({ timeout: 60_000 });
    // One invoice on screen. Several would leave the user unsure which they
    // gave out, and only one of them will ever be paid.
    await expect(glow.receive.invoiceText).toHaveCount(1);
  });

  test('B14 generating an invoice while offline says so', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    test.slow();
    await glow.page.context().setOffline(true);
    try {
      await glow.openReceive();
      await glow.receive.showAmountPanel.click();
      await glow.receive.amountInput.fill('1000');
      await glow.receive.generateInvoice.click();
      await glow.page.waitForTimeout(20_000);

      // Said under the amount, and no invoice sitting there looking usable.
      await expect(glow.receive.invoiceError).toHaveText('Could not reach the network. Please check your connection and try again.', { timeout: 60_000 });
      await expect(glow.receive.invoiceText).toHaveCount(0);
    } finally {
      await glow.page.context().setOffline(false);
    }
  });

  test.describe('an amount to receive, refused or cleaned up', () => {
    test.beforeEach(async ({ emptyWallet: glow }) => {
      await glow.openReceive();
      await glow.receive.showAmountPanel.click();
      await expect(glow.receive.invoiceHeading).toBeVisible();
      // The panel slides up over Receive. In Safari, keys typed while it was
      // still moving went nowhere and left the field empty, so it is let
      // come to rest, then the field is tapped, as a user does, before typing.
      await expect(topSheet(glow.page).getByTestId('invoice-amount-input')).toBeVisible();
      await expect
        .poll(async () => {
          const before = await glow.receive.amountInput.boundingBox();
          await glow.page.waitForTimeout(150);
          const after = await glow.receive.amountInput.boundingBox();
          return before !== null && after !== null && before.y === after.y;
        }, { timeout: 10_000, message: 'the amount panel comes to rest' })
        .toBe(true);
      await glow.receive.amountInput.click();
      await expect(glow.receive.amountInput).toBeFocused();
    });

    /*
     * A minus is not here: the field drops it as it is typed, leaving a good
     * amount. Nor a decimal: B16 has it, the point ignored by design
     * (glow-web #518).
     */
    /*
     * Each refused one way: zero leaves Generate off; letters are not taken
     * at all, so the field stays empty and Generate off; an amount beyond
     * what can be counted is called "Invalid amount", Generate off.
     */
    for (const [label, amount, kept, said] of [
      ['zero', '0', '0', null],
      ['letters', 'abcdef', '', null],
      ['an amount beyond what can be counted', '99999999999999999999', '99999999999999999999', 'Invalid amount'],
    ] as [string, string, string, string | null][]) {
      test(`B15 an invoice for ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        await glow.receive.amountInput.pressSequentially(amount, { delay: 50 });

        await expect(glow.receive.amountInput).toHaveValue(kept);
        await expect(glow.receive.generateInvoice).toBeDisabled();
        if (said) await expect(glow.receive.invoiceError).toHaveText(said);
        else await expect(glow.receive.invoiceError).toHaveCount(0);
      });
    }

    test('B16 a point typed into sats is ignored, and the invoice matches the field', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      // Typed key by key, as a user does on a computer keyboard; a phone's
      // number pad has no point. Not pasted.
      await glow.receive.amountInput.pressSequentially('10.5', { delay: 150 });
      await glow.page.waitForTimeout(500);

      // Sats are whole, and Glow ignores the point rather than refusing it:
      // a design choice, not a bug (glow-web #518). So the
      // field holds the digits typed, and the invoice asks for exactly what
      // the field shows: 1050n is 105 sats.
      await expect(glow.receive.amountInput, 'the point is ignored').toHaveValue('105');
      await glow.receive.generateInvoice.click();
      await glow.receive.invoiceText.waitFor({ timeout: 60_000 });
      const invoice = (await glow.receive.copyValue()).toLowerCase();
      expect(invoice, 'the invoice asks for what the field showed').toMatch(/^ln(bc|bcrt)1050n1/);
    });

    test('B17 a very long description does not break the invoice', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      await glow.receive.amountInput.fill('1000');
      await glow.receive.descriptionInput.fill('a'.repeat(600));
      await glow.page.waitForTimeout(500);

      // 600 characters fit in an invoice, so it is made, and with nothing
      // said against it.
      await glow.receive.generateInvoice.click();
      await expect(glow.receive.invoiceText).toBeVisible({ timeout: 60_000 });
      await expect(glow.receive.invoiceError).toHaveCount(0);
    });
  });

  test('B20 a created invoice replaces the tabs with the back arrow', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // #497: the tabs are for choosing what to receive. Once an invoice is
    // made a stray tap on one would throw it away, so they give way to the
    // header arrow, which is the only way back.
    await glow.openReceive();
    await expect(glow.receive.btcTab).toBeVisible();
    await expect(glow.receive.usdTab).toBeVisible();
    await expect(glow.receive.headerBack).toHaveCount(0);

    await glow.receive.createInvoice(1_000);
    await expect(glow.receive.btcTab).toBeHidden();
    await expect(glow.receive.usdTab).toBeHidden();
    await expect(glow.receive.headerBack).toBeVisible();

    await glow.receive.headerBack.click();
    await expect(glow.receive.invoiceText).toBeHidden();
    await expect(glow.receive.btcTab).toBeVisible();
  });

  test('B21 an amount in a currency worth under 1 sat is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    /*
     * Dollars can't reach this: one cent is about 9 sats. A Vietnamese dong is
     * a small fraction of a sat (about 0.04 at $110 000 a bitcoin, and under
     * half a sat until bitcoin falls below about $8 000), so 1 dong rounds to
     * an invoice for 0 sats. The tester chose the dong for this (2026-10-15).
     */
    await glow.showOnlyCurrency('VND');

    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await expect(glow.receive.invoiceHeading).toBeVisible();

    // The unit beside the amount is tapped from ₿ to ₫, as a user does.
    await expect(glow.receive.amountUnit).toHaveText('₿', { timeout: 30_000 });
    await glow.receive.amountUnit.click();
    await expect(glow.receive.amountUnit).toHaveText('₫');

    await glow.receive.amountInput.pressSequentially('1', { delay: 150 });
    await expect(glow.receive.amountInput).toHaveValue('1');
    await expect(glow.receive.generateInvoice, 'no invoice for less than 1 sat').toBeDisabled();
    await expect(glow.receive.invoiceText).toHaveCount(0);
    await view.check('create invoice, 1 dong');

    await glow.backToUsd();
  });

  test('B29 the invoice amount steps through every chosen currency', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    /*
     * The unit beside the amount goes ₿, the balance's currency, each other
     * one chosen, then ₿ again (#546). Dollars first, so the balance shows
     * dollars and the euro is reached only through the new step.
     */
    await glow.showOnlyCurrency('USD');
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await glow.fiat.waitForList();
    // A tap can miss (Safari, 2026-10-27 and 2026-11-10), as chooseOnly knows:
    // the euro is tapped until it shows ticked.
    await expect(async () => {
      if (!(await glow.fiat.isSelected('EUR'))) await glow.fiat.currency('EUR').click();
      expect(await glow.fiat.isSelected('EUR')).toBe(true);
    }).toPass({ timeout: 15_000 });
    expect(await glow.fiat.selectedOrder()).toEqual(['USD', 'EUR']);
    await glow.fiat.close();
    await glow.settings.close();

    /** Opens the amount and taps the unit once per step, checking what each shows. */
    const openAmount = async (steps: string[]) => {
      await glow.openReceive();
      await glow.receive.showAmountPanel.click();
      await expect(glow.receive.invoiceHeading).toBeVisible();
      await expect(glow.receive.amountUnit).toHaveText('₿', { timeout: 30_000 });
      for (const unit of steps) {
        await glow.receive.amountUnit.click();
        await expect(glow.receive.amountUnit).toHaveText(unit);
      }
    };
    /** What an invoice for 5 of the unit on screen asks for, in sats. */
    const invoiceForFive = async () => {
      await glow.receive.amountInput.pressSequentially('5', { delay: 150 });
      await glow.receive.generateInvoice.click();
      await glow.receive.invoiceText.waitFor({ timeout: 60_000 });
      const sats = invoiceSats(await glow.receive.copyValue());
      expect(sats, 'the invoice names an amount').toBeGreaterThan(0);
      await glow.goHome();
      return sats!;
    };

    await openAmount(['$', '€', '₿']);
    await view.check('create invoice, back on bitcoin');
    await glow.goHome();

    await openAmount(['$']);
    const dollars = await invoiceForFive();
    await openAmount(['$', '€']);
    const euros = await invoiceForFive();

    // Read at the dollar's rate, 5 euros would ask for what 5 dollars do.
    // The two have stayed several percent apart since 2022.
    expect(Math.abs(euros / dollars - 1), `5 € asked ${euros} sats, 5 $ asked ${dollars}`).toBeGreaterThan(0.02);

    await glow.backToUsd();
  });

  test('B30 an invoice asked in yen sets its thousands apart with a space', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    /*
     * Glow groups an amount in money by thousands with a space, as it does
     * sats: ¥2 000, not ¥2000 or ¥2,000 (glow-web #624). The yen reaches a
     * thousand on an everyday invoice (2 000 yen is about $13); dollars would
     * need one for over a thousand dollars. An invoice asked in a currency
     * shows that amount above its sats.
     */
    await glow.showOnlyCurrency('JPY');

    await glow.openReceive();
    await glow.receive.showAmountPanel.click();
    await expect(glow.receive.invoiceHeading).toBeVisible();
    await expect(glow.receive.amountUnit).toHaveText('₿', { timeout: 30_000 });
    await glow.receive.amountUnit.click();
    await expect(glow.receive.amountUnit).toHaveText('¥');

    await glow.receive.amountInput.pressSequentially('2000', { delay: 150 });
    await glow.receive.generateInvoice.click();
    await glow.receive.invoiceText.waitFor({ timeout: 60_000 });

    await expect(
      topSheet(glow.page).getByText(/^~?\s?¥\s?2\s000$/).first(),
      'the amount asked, ¥2 000: the thousands set apart by a space, no comma',
    ).toBeVisible({ timeout: 30_000 });
    await view.check('invoice, 2 000 yen');

    await glow.goHome();
    await glow.backToUsd();
  });
});

/**
 * Withdraw links: a voucher's or a faucet's QR code, opened from Send, that
 * pulls money in. B24 and B26 open real links from the suite's empty LNbits
 * wallet (src/utils/lnbits.ts), which can be looked up and always refuses to
 * pay. What LNbits cannot be made to do is played inside the browser.
 */
test.describe('B. Receiving bitcoin: from a withdraw link', () => {
  test('B24 a withdraw link refuses an amount outside its range', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    if (!(await lnbitsUp())) {
      await noteDown('B24');
      test.skip(true, LNBITS_DOWN);
    }
    const { lnurl: link } = await (await lnbitsWallet('empty')).withdrawLink({ title: 'Glow QA B24', minSats: 10, maxSats: 20 });

    await glow.openSend();
    await glow.send.enterDestination(link);
    await expect(glow.send.withdrawRange(10, 20)).toBeVisible({ timeout: 60_000 });
    await expect(glow.send.withdrawSource(LNBITS_HOST)).toBeVisible();
    await view.check('withdraw link');

    for (const [sats, message] of [
      [5, 'Amount must be at least ₿10'],
      [25, 'Amount must be at most ₿20'],
    ] as const) {
      await glow.send.typeWithdrawAmount(sats);
      await expect(glow.send.withdrawMessage(message)).toBeVisible();
      await expect(glow.send.withdrawReceive).toBeDisabled();
    }

    // Back inside the range Receive returns, so the amount was what kept it
    // off. Not tapped: the link's wallet is empty.
    await glow.send.typeWithdrawAmount(15);
    await expect(glow.send.withdrawReceive).toBeEnabled();
  });

  test('B25 a withdraw link no whole sat fits says so', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // 1.5 to 1.9 sats: no whole sat between. No real service offers that, so
    // it is played.
    const played = await playWithdrawLink(glow.page, { minMsat: 1_500, maxMsat: 1_900 });
    try {
      await glow.openSend();
      await glow.send.enterDestination(played.link);
      await expect(glow.send.withdrawNoAmount).toBeVisible({ timeout: 60_000 });
      await expect(glow.send.withdrawReceive).toBeDisabled();
    } finally {
      await played.undo();
    }
  });

  test('B26 a withdraw service that never pays, or refuses, is reported', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    test.setTimeout(300_000);
    const before = await glow.wallet.balanceSats();

    await test.step('never pays: the service takes the invoice and goes quiet (played)', async () => {
      const played = await playWithdrawLink(glow.page, { minMsat: 1_000, maxMsat: 5_000 });
      try {
        await glow.openSend();
        await glow.send.enterDestination(played.link);
        await glow.send.withdrawReceive.click();
        await expect(glow.send.withdrawWaiting).toBeVisible();
        // Glow waits 60 seconds for the money, then says so.
        await expect(glow.send.withdrawMessage('The payment did not arrive in time')).toBeVisible({ timeout: 120_000 });
        await glow.closeSheet();
      } finally {
        await played.undo();
      }
    });

    // Trial only: a refusal that does not depend on LNbits being up.
    await test.step('refuses (played)', async () => {
      const played = await playWithdrawLink(glow.page, { minMsat: 1_000, maxMsat: 5_000 });
      await glow.page.route('https://withdraw.example.com/glow-qa/callback**', (route) =>
        route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { status: 'ERROR', reason: 'Glow QA played refusal' } }));
      await glow.openSend();
      await glow.send.enterDestination(played.link);
      await glow.send.withdrawReceive.click();
      await expect(glow.send.withdrawMessage('Could not withdraw from withdraw.example.com: Glow QA played refusal. Try again later or ask for a new link.')).toBeVisible({ timeout: 90_000 });
      await expect(glow.send.withdrawMessage(/^(Could not withdraw from |The withdrawal didn't complete)/)).toBeVisible();
      await glow.closeSheet();
      await played.undo();
    });
    console.log(`SAYS B26: LNbits up: ${await lnbitsUp()}`);

    await test.step('refuses: LNbits has nothing to pay with', async () => {
      if (!(await lnbitsUp())) {
        await noteDown('B26');
        test.info().annotations.push({ type: 'not run', description: `The refusal half. ${LNBITS_DOWN}` });
        return;
      }
      const { lnurl: link } = await (await lnbitsWallet('empty')).withdrawLink({ title: 'Glow QA B26', minSats: 1, maxSats: 5 });
      await glow.openSend();
      await glow.send.enterDestination(link);
      await glow.send.withdrawReceive.click();
      await expect(glow.send.withdrawMessage(`Could not withdraw from ${LNBITS_HOST}: `)).toBeVisible({ timeout: 90_000 });
      console.log(`SAYS B26: ${await glow.send.withdrawMessage(/^Could not withdraw/).innerText()}`);
      await glow.closeSheet();
    });

    expect(await glow.wallet.balanceSats(), 'the balance did not move').toBe(before);
  });
});

/**
 * On mainnet every wallet has a Lightning address, made for it the first time
 * its home screen loads: on breez.cash since #550, with the same name still
 * answering on breez.tips, where addresses were before. Regtest has no
 * address service, so all of these live here.
 */
test.describe('B. Receiving bitcoin: at a Lightning address', { tag: '@mainnet' }, () => {
  test('B18 Receive shows the Lightning address, and copies it whole', async ({ emptyWallet: glow, view }) => {
    await glow.openReceive();
    await expect(glow.receive.lightningAddress).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.locator('.qr-container').first()).toBeVisible();

    // Shown shortened to fit; what is copied is what someone will pay.
    const address = await glow.receive.copyLightningAddress();
    expect(address).toMatch(/^[a-z0-9._-]+@breez\.cash$/i);

    await view.check('receive, lightning address');
  });

  for (const [label, oldDomain] of [
    ['the Lightning address', false],
    ['the same name on breez.tips', true],
  ] as const) {
    test(`B19 a payment to ${label} arrives in full`, {
      tag: '@pair',
      annotation: lightningCost(),
    }, async ({ fundedWallet: payer, fundedPeer: glow }) => {
      await sideBySide(payer, glow);
      await labelPair(payer, glow);

      await glow.openReceive();
      const shown = await glow.receive.copyLightningAddress();
      await glow.closeSheet();
      // Addresses handed out before #550 were on breez.tips, and still answer there.
      const address = oldDomain ? `${shown.split('@')[0]}@breez.tips` : shown;
      const before = await glow.wallet.balanceSats();

      await payer.openSend();
      await payer.send.payLightningAddress(address, LIGHTNING_SATS);
      await payer.closeSheet();

      // The sender pays any fee; the address's owner gets what was sent.
      await expect
        .poll(() => glow.wallet.balanceSats(), { timeout: 180_000, message: 'balance at the address' })
        .toBe(before + LIGHTNING_SATS);
      await expect(glow.wallet.transactions.first()).toBeVisible();

      // Its details name the address it came in on (SDK #1285).
      await glow.openLatestPayment();
      await expect(glow.paymentDetails.valueFor('Address')).toHaveText(address);
    });
  }

  /*
   * B22 and B23 never change the empty wallet's address: B22 only ever tries
   * a name already taken, so Glow refuses it before taking anything, and B23
   * never presses Save.
   */
  test('B22 a Lightning address name already taken is refused', {
    annotation: mainnetNeeds('GLOW_OWN_LN_ADDRESS'),
  }, async ({ emptyWallet: glow }) => {
    // The tester's own name: certainly taken, and certainly theirs. breez.cash and
    // breez.tips serve the same users, so a name on either is taken on both.
    const own = ownLightningAddress();
    test.skip(!own, OWN_LN_MISSING);
    const [taken, domain] = own!.toLowerCase().split('@');
    test.skip(
      !(BREEZ_LN_DOMAINS as readonly string[]).includes(domain!),
      `${own} is not on ${BREEZ_LN_DOMAINS.join(' or ')}, so its name says nothing about names there.`
    );
    // Glow's name field keeps only letters and digits (B23). A name with a
    // hyphen would be typed as another name, likely free, and Save would take it.
    test.skip(/[^a-z0-9]/.test(taken!), `${taken} cannot be typed into Glow as it is: use a name of letters and digits.`);
    // Asked of breez.cash first, as any wallet paying it would: if the name
    // were somehow free, Save would take it, so the test stops here instead.
    const lookup = await fetch(`https://breez.cash/.well-known/lnurlp/${taken}`, { signal: AbortSignal.timeout(30_000) });
    test.skip(!lookup.ok, `breez.cash did not confirm ${taken} is taken, so nothing was typed.`);

    await glow.openReceive();
    const before = await glow.receive.copyLightningAddress();
    await glow.receive.editAddress.click();
    await glow.receive.usernameInput.clear();
    await glow.receive.usernameInput.pressSequentially(taken!, { delay: 100 });
    await glow.receive.saveAddress.click();
    // The wallet already has an address, so Glow asks before giving it up.
    await glow.receive.confirmAddressChange.click();
    await expect(glow.receive.usernameTaken).toBeVisible({ timeout: 30_000 });

    await glow.closeSheet();
    expect(await glow.receive.copyLightningAddress(), 'the address did not change').toBe(before);
  });

  test('B23 a Lightning address name keeps only letters and digits', async ({ emptyWallet: glow }) => {
    await glow.openReceive();
    const before = await glow.receive.copyLightningAddress();
    await glow.receive.editAddress.click();

    await glow.receive.usernameInput.clear();
    await glow.receive.usernameInput.pressSequentially('Glow.QA Test_1!', { delay: 100 });
    await expect(glow.receive.usernameInput).toHaveValue('glowqatest1');

    // Nothing left, nothing to save.
    await glow.receive.usernameInput.clear();
    await expect(glow.receive.saveAddress).toBeDisabled();

    await glow.closeSheet();
    expect(await glow.receive.copyLightningAddress(), 'the address did not change').toBe(before);
  });

  /*
   * Some devices hold breez.tips in Glow's saved settings as their address's
   * domain: developer Settings saved it there before addresses moved to
   * breez.cash. Glow passes that domain over (#629), so such a device shows
   * breez.cash on its next opening, with nothing for the user to do. The test
   * writes what such a device holds, then opens Glow again; the put-back keys
   * take it away after.
   */
  test('B31 an old saved breez.tips domain gives way to breez.cash', async ({ emptyWallet: glow }) => {
    await glow.page.evaluate(() => {
      const key = 'user_settings_v1';
      let saved: Record<string, unknown> = {};
      try {
        saved = JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
      } catch {
        saved = {};
      }
      // Glow reads its settings only with a claim limit in them; the empty
      // wallet never holds a deposit, so a limit of nothing changes nothing.
      if (!saved.depositMaxFee) saved.depositMaxFee = { type: 'fixed', amount: 0 };
      localStorage.setItem(key, JSON.stringify({ ...saved, lnurlDomain: 'breez.tips' }));
    });
    await glow.reopen();

    await glow.openReceive();
    await expect(glow.receive.lightningAddress).toBeVisible({ timeout: 60_000 });
    expect(await glow.receive.copyLightningAddress()).toMatch(/^[a-z0-9._-]+@breez\.cash$/i);
  });
});

/**
 * B27 is the one flow that pays outside A, B and the tester's own (the tester,
 * 2026-10-15): wallet A pays the suite's LNbits wallet, at most 30 sats a run,
 * and withdraws from it, 4 sats in Chrome, then all LNbits can pay out in
 * Safari. LNbits holds back about 20 sats on every payout, so about that much
 * stays in it between runs, and a run tops it back up to 30.
 *
 * What it can cost a run, at worst: 30 sats in and two Lightning fees of at
 * most 5, with nothing withdrawn. Each pass is put at half, since the planner
 * counts a paired flow twice.
 */
test.describe('B. Receiving bitcoin: from a withdraw link, paid', { tag: '@mainnet' }, () => {
  test('B27 a withdraw link pays into the wallet', {
    tag: '@pair',
    annotation: costs(LNBITS_FIRST_WITHDRAWAL, (LNBITS_CAP_SATS + 2 * LIGHTNING_FEE_CAP) / 2),
  }, async ({ fundedWallet: a, browserName }) => {
    test.setTimeout(600_000);
    if (!(await lnbitsUp())) {
      await noteDown('B27');
      test.skip(true, LNBITS_DOWN);
    }
    const lnbits = await lnbitsWallet('funded');
    const first = browserName === 'chromium';

    // What LNbits holds back depends on the payout, so it is shown invoices to
    // A's own Lightning address to price them. None is paid.
    await a.openReceive();
    const own = await a.receive.copyLightningAddress();
    await a.closeSheet();
    const invoiceFor = (sats: number) => invoiceFromAddress(own, sats);

    // Back up to 30 sats at the start of a run (Chrome), or later whenever
    // nothing can be withdrawn.
    let can = await lnbits.withdrawableSats(invoiceFor);
    if (first || can < 1) {
      await topUp(a, lnbits);
      can = await lnbits.withdrawableSats(invoiceFor);
    }
    const amount = first ? LNBITS_FIRST_WITHDRAWAL : can;
    test.skip(amount < 1 || can < amount, `LNbits can pay out ${can} sats, short of the ${amount} B27 withdraws. Nothing was withdrawn.`);

    const { id: linkId, lnurl: link } = await lnbits.withdrawLink({ title: 'Glow QA B27', minSats: 1, maxSats: can });
    const before = await syncedBalance(a);
    await a.openSend();
    await a.send.enterDestination(link);
    await expect(a.send.withdrawSource(LNBITS_HOST)).toBeVisible({ timeout: 60_000 });
    if (can > 1) {
      await expect(a.send.withdrawRange(1, can)).toBeVisible();
      // Glow offers the most first. Chrome types 4 instead; Safari keeps it.
      await expect(a.send.withdrawAmountInput).toHaveValue(String(can));
      if (amount !== can) await a.send.typeWithdrawAmount(amount);
      await expect(a.send.withdrawAmountInput).toHaveValue(String(amount));
    }
    await a.send.withdrawReceive.click();

    const failed = a.send.withdrawMessage(/^(Could not withdraw from |The withdrawal didn't complete)/);
    const late = a.send.withdrawMessage(/did not arrive in time/);
    let toldLate = false;
    try {
      await expect
        .poll(
          async () => {
            if (await failed.isVisible()) return `Glow says: ${await failed.innerText()}`;
            // Glow gives up after a minute, but the payment can still come, so
            // the balance is read to the end.
            toldLate ||= await late.isVisible();
            return (await a.wallet.balanceSats()) - before;
          },
          { timeout: 180_000, message: 'the withdrawal arrives in full' }
        )
        .toBe(amount);
    } catch (error) {
      // Whether LNbits paid says which side to look at.
      const said = await lnbits.withdrawalStatus(linkId);
      const gaveUp = toldLate ? ', and Glow stopped waiting for it' : '';
      throw new Error(`The withdrawal did not arrive in full: ${said}${gaveUp}.\n${(error as Error).message}`);
    }
    expect(toldLate, 'Glow does not say the withdrawal is late: it arrived, but after Glow gave up on it').toBe(false);
    await a.goHome();
    const left = await noteFunded(lnbits);
    console.log(`  A withdrew ${amount} sats from LNbits, which holds ${left} sats now`);
  });
});

/**
 * Bring the LNbits wallet back up to 30 sats, paid by A: never more than 30
 * in a run, counted before Confirm, and the fee read first.
 */
async function topUp(a: GlowApp, lnbits: LnbitsWallet): Promise<void> {
  const held = await lnbits.balanceMsat();
  const sats = Math.min(Math.floor((LNBITS_CAP_SATS * 1000 - held) / 1000), LNBITS_CAP_SATS - (await sentThisRun()));
  if (sats < 1) return;
  const invoice = await lnbits.invoice(sats, 'Glow QA B27');
  allowLnbitsInvoice(invoice, sats, LNBITS_CAP_SATS);

  await a.openSend();
  await a.send.enterDestination(invoice);
  await expect(a.send.confirmButton).toBeEnabled({ timeout: 60_000 });
  const fee = await a.send.feeSats();
  if (fee === null || fee > LIGHTNING_FEE_CAP) {
    await a.closeSheet();
    test.skip(
      true,
      fee === null
        ? 'The fee could not be read off the confirm screen, so LNbits was not paid.'
        : `Paying LNbits ${sats} sats would cost ${fee} sats in fees, over the ${LIGHTNING_FEE_CAP} cap. Nothing was sent: ask the tester.`
    );
  }
  await recordSent(sats);
  await a.send.confirm();
  await a.send.success.or(a.send.failure).first().waitFor({ timeout: 180_000 });
  if (await a.send.failure.isVisible()) {
    throw new Error(`Paying LNbits ${sats} sats failed: ${(await a.send.failure.innerText()).trim()}`);
  }
  await a.goHome();
  await expect
    .poll(() => lnbits.balanceMsat(), { timeout: 120_000, message: 'LNbits receives the top-up' })
    .toBeGreaterThanOrEqual(held + sats * 1000);
}

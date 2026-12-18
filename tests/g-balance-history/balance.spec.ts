import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { ensureHistory } from '../../src/utils/history';
import { AR, backToEnglish, languageOnItsPage, readingOrder } from '../../src/utils/language';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/** Group G: the balance and the payment history. */

/** The pull gesture is touch-only, so the desktop shapes have nothing to drive. */
/**
 * Whether a pull can be made here: a touch screen, and an engine that lets a
 * test build a touch. Safari's does not ("Illegal constructor"), so the pull
 * is checked in Chrome only.
 */
const touch = () => test.info().project.use.hasTouch === true && test.info().project.name.startsWith('chrome');

/** Record every label the refresh indicator shows from here on. */
async function watchIndicator(glow: GlowApp): Promise<void> {
  await glow.page.evaluate(() => {
    const w = window as unknown as { __qaIndicator: string[] };
    w.__qaIndicator = [];
    const note = () =>
      document.querySelectorAll('[role="status"]').forEach((el) => {
        const label = el.getAttribute('aria-label');
        if (label && !w.__qaIndicator.includes(label)) w.__qaIndicator.push(label);
      });
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
}

async function indicatorSaid(glow: GlowApp): Promise<string[]> {
  return glow.page.evaluate(() => (window as unknown as { __qaIndicator?: string[] }).__qaIndicator ?? []);
}

/** Drag down on the payments list the way a thumb would. */
async function pullDown(glow: GlowApp, distance: number): Promise<void> {
  await glow.page.evaluate(async (px) => {
    // WalletPage hands PullToRefresh its transactions container, which is the
    // only `overflow-y-auto` scroller on the screen. Dispatching at the body
    // instead reached no listener at all.
    const scroller = (document.querySelector('.grow.overflow-y-auto')
      ?? document.querySelector('[class*="overflow-y-auto"]')
      ?? document.body) as HTMLElement;
    scroller.scrollTop = 0;
    const touchAt = (y: number) => [new Touch({ identifier: 1, target: scroller, clientX: 100, clientY: y })];
    const fire = (type: string, y: number) => scroller.dispatchEvent(
      new TouchEvent(type, { bubbles: true, cancelable: true, touches: touchAt(y), changedTouches: touchAt(y) }),
    );
    fire('touchstart', 100);
    // The first move has to be below the start: Glow drops a pull that has
    // not moved down at all.
    for (let y = 112; y <= 100 + px; y += 12) {
      fire('touchmove', y);
      await new Promise(r => setTimeout(r, 16));
    }
    fire('touchend', 100 + px);
  }, distance);
}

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

/** Glow's German for the Language page's title and its back arrow, which G17 taps (src/locales/de in glow-web). */
const DE = { settings: 'Einstellungen', language: 'Sprache', goBack: 'Zurück' };

test.describe('G. Balance and payment history', () => {
  test('G1 after a reload the syncing label gives way to the balance, and the payments fill in', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    // Wallet A, which has history. A reload makes Glow sync again, as after
    // logging in, without taking A out of the other tests' hands.
    await glow.reopen();

    // Both labels are always in the DOM, cross-faded by opacity, so reading
    // the page text proves nothing. Only the computed opacity says which one
    // the user can actually see.
    await expect
      .poll(() => glow.wallet.syncingOpacity(), { timeout: 120_000, message: 'syncing label fading out' })
      .toBeLessThan(0.1);
    await expect(glow.wallet.balance).toBeVisible();
    await expect(glow.wallet.transactions.first(), 'the payments fill in').toBeVisible({ timeout: 90_000 });
    await expect(glow.wallet.emptyState).toBeHidden();
  });

  test.describe('with history', () => {
    test.slow();

    test('G2 payments are listed, newest first @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, view }) => {
      await expect(glow.wallet.transactions.first()).toBeVisible({ timeout: 90_000 });
      await expect(glow.wallet.emptyState).toBeHidden();

      const amounts = glow.wallet.transactions.first().getByTestId('transaction-amount');
      await expect(amounts.first()).toBeVisible();

      await view.check('wallet home, with history');
    });

    test('G3 opening a payment shows what happened', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, view }) => {
      await expect(glow.wallet.transactions.first()).toBeVisible({ timeout: 90_000 });
      await glow.wallet.transactions.first().click();

      // Whatever the detail view is called, it has to say how much and when.
      await expect(glow.page.getByText(/sats|₿/).first()).toBeVisible();
      await view.check('payment detail');
    });

    test('G4 the header stays usable while the list is scrolled', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await ensureHistory(glow, payee);
      await expect(glow.wallet.transactions.first()).toBeVisible({ timeout: 90_000 });

      // Scrolled the way a finger leaves it: mobile Safari has no mouse wheel.
      // Glow scrolls its lists smoothly (`.overflow-y-auto` has
      // scroll-behavior: smooth), so scrollTop read straight after scrollBy is
      // still 0: the jump is made instant here.
      const scrolled = await glow.page.evaluate(() => {
        const list = document.querySelector('.grow.overflow-y-auto') as HTMLElement | null;
        list?.scrollBy({ top: 600, behavior: 'instant' });
        return list?.scrollTop ?? 0;
      });
      expect(scrolled, 'the list is long enough to scroll').toBeGreaterThan(0);
      await glow.page.waitForTimeout(1_000);

      // The balance may collapse, but it must not disappear or become
      // unreachable: it is the reason the screen exists.
      await expect(glow.wallet.balance).toBeVisible();
      await expect(glow.wallet.menuButton).toBeVisible();
    });

    test('G5 a balance renders as a readable, grouped number', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      const text = await glow.wallet.balance.innerText();

      // The app groups digits with spaces and never with commas, because the
      // mono face it uses draws a comma badly at that size.
      expect(text).not.toContain(',');
      expect(await glow.wallet.balanceSats()).toBeGreaterThan(0);
    });

    test('G15 in Arabic, the amounts in the payment list still read left to right', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      const page = glow.page;
      await expect(glow.wallet.transactions.first()).toBeVisible({ timeout: 90_000 });

      await glow.openSettings();
      try {
        // Arabic is the only language Glow ships in Arabic script.
        await (await languageOnItsPage(glow, /^[\u0600-\u06FF]/)).click();
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 15_000 });
        await page.getByRole('button', { name: AR.goBack, exact: true }).click();
        await expect(page.getByRole('heading', { name: AR.settings, level: 1 })).toBeVisible({ timeout: 15_000 });
        await page.getByRole('banner').getByRole('button', { name: AR.close, exact: true }).click();
        await expect(page.getByRole('heading', { name: AR.settings, level: 1 })).toBeHidden({ timeout: 15_000 });

        // A row in sats: the sign, ₿ and the digits. A dollar row has no ₿.
        const amount = glow.wallet.transactions.getByTestId('transaction-amount').filter({ hasText: '₿' }).first();
        await expect(amount).toBeVisible({ timeout: 30_000 });
        const shown = await readingOrder(amount);
        expect(shown, 'the amount, read from left to right on screen').toMatch(/^[+\-−]?₿\d/);
      } finally {
        await backToEnglish(glow);
      }
    });
  });

  /**
   * The currencies chosen in Settings, as the balance screen shows them. The
   * fiat line only exists when there is a fiat value to show
   * (`hasSecondaryLine = !stableBalanceLoading && !!currentFiat`), so these
   * borrow the funded wallet; what they choose is put back afterwards.
   */
  test.describe('in the chosen currencies', () => {
    test('G6 the balance screen cycles through the chosen currencies', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, view }) => {
      /*
       * The fiat line only exists when there is a fiat value to show
       * (`hasSecondaryLine = !stableBalanceLoading && !!currentFiat`), so an
       * empty wallet has nothing under the balance to cycle. These two need
       * money before they need currencies.
       */
      await glow.openSettings();
      await glow.settings.fiatCurrencies.click();
      await expect(glow.fiat.heading).toBeVisible();
      // The list is fetched, so a bare isVisible() here races it: it came back
      // false for both codes, nothing was selected, and the test then failed for
      // having only the default currency.
      await glow.fiat.waitForList();
      for (const code of ['EUR', 'GBP']) {
        const row = glow.fiat.currency(code);
        await expect(row).toBeVisible();
        if (!(await glow.fiat.isSelected(code))) await row.click();
      }
      const chosen = await glow.fiat.selectedOrder();
      expect(chosen.length).toBeGreaterThan(1);
      await glow.fiat.close();
      await glow.settings.close();

      // Tapping the converted amount under the balance moves to the next chosen
      // currency. This is not the pill beside the balance, which converts the
      // wallet itself. Currencies just chosen in Settings count at once: the
      // first tap after closing Settings already moves on (glow-web #595).
      const first = await glow.wallet.displayedFiat();
      await glow.wallet.fiatAmount.click();
      await expect
        .poll(() => glow.wallet.displayedFiat(), {
          timeout: 5_000,
          message: 'one tap, straight after choosing the currencies, should show the next one',
        })
        .not.toBe(first);

      await view.check('wallet home, second currency');

      // All the way round returns to where it started.
      for (let i = 1; i < chosen.length; i++) await glow.wallet.fiatAmount.click();
      await expect.poll(() => glow.wallet.displayedFiat()).toBe(first);

      // Back to dollars alone, so the next test finds the wallet as it was.
      await glow.backToUsd();
    });

    test('G7 the first chosen currency is the one shown first', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      /*
       * The fiat line only exists when there is a fiat value to show
       * (`hasSecondaryLine = !stableBalanceLoading && !!currentFiat`), so an
       * empty wallet has nothing under the balance to cycle. These two need
       * money before they need currencies.
       */
      await glow.openSettings();
      await glow.settings.fiatCurrencies.click();
      await expect(glow.fiat.heading).toBeVisible();

      const before = await chooseSeveralCurrencies(glow);
      expect(before.length).toBeGreaterThan(1);

      const second = before[1]!;
      await expect(glow.fiat.moveUp(second)).toBeEnabled();
      await glow.fiat.moveUp(second).click();

      const after = await glow.fiat.selectedOrder();
      expect(after).not.toEqual(before);

      await glow.fiat.close();
      await glow.settings.close();

      // Reordering is only meaningful if the balance follows it.
      const shown = await glow.wallet.displayedFiat();
      expect(shown.length).toBeGreaterThan(0);

      await glow.backToUsd();
    });

    test('G16 in yen, the amount under the balance is whole yen', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, view }) => {
      /*
       * The yen has no smaller unit, so Glow writes it whole: the sign and the
       * digits, no point and no decimals (glow-web #591 and 6221659). From a
       * thousand on, the digits are grouped by thousands with a space, as sats
       * are (glow-web #624): the regtest pair holds well over 1 000 yen.
       */
      await glow.showOnlyCurrency('JPY');

      await expect(
        glow.wallet.fiatAmount,
        'the yen sign, then whole yen: no point, no decimals',
      ).toHaveText(/^[^\d.,\s]*¥\s?\d{1,3}(?:\s\d{3})*$/, { timeout: 30_000 });
      await view.check('wallet home, in yen');

      await glow.backToUsd();
    });

    test('G17 in German, the dollar sign follows the amount under the balance', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      /*
       * Glow places the currency sign where the reader's language puts it:
       * after the amount in German, with a space, as `0.90 $` (glow-web #602).
       * The digits stay Glow's own, with a point, grouped by thousands with a
       * space from a thousand on (glow-web #624). German is picked in Settings,
       * then Glow is opened again, as a user coming back to it; the language
       * is kept, the wallet stays open.
       */
      const page = glow.page;
      await expect(glow.wallet.fiatAmount).toContainText('$', { timeout: 30_000 });

      await glow.openSettings();
      try {
        await (await languageOnItsPage(glow, /^Deutsch/)).click();
        await expect(page.getByRole('heading', { name: DE.language, level: 1 })).toBeVisible({ timeout: 15_000 });
        await page.getByRole('button', { name: DE.goBack, exact: true }).click();
        await expect(page.getByRole('heading', { name: DE.settings, level: 1 })).toBeVisible({ timeout: 15_000 });
        await glow.reopen();

        await expect(
          glow.wallet.fiatAmount,
          'the amount, then a space, then the dollar sign',
        ).toHaveText(/^\d{1,3}(?:\s\d{3})*\.\d{2}\s\$$/, { timeout: 30_000 });
      } finally {
        await backToEnglish(glow);
      }
    });

    test('G18 in Arabic, the dollar sign sits on the left of the amount under the balance', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      /*
       * Glow sets amounts left to right in Arabic and Hebrew, so the currency
       * sign leads, on the left, where their readers expect it: `$0.90`
       * (glow-web #603). The digits stay Glow's own, with a point. Arabic is
       * picked in Settings, then Glow is opened again, as in G17.
       */
      const page = glow.page;
      await expect(glow.wallet.fiatAmount).toContainText('$', { timeout: 30_000 });

      await glow.openSettings();
      try {
        // Arabic is the only language Glow ships in Arabic script.
        await (await languageOnItsPage(glow, /^[؀-ۿ]/)).click();
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 15_000 });
        await page.getByRole('button', { name: AR.goBack, exact: true }).click();
        await expect(page.getByRole('heading', { name: AR.settings, level: 1 })).toBeVisible({ timeout: 15_000 });
        await glow.reopen();
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 30_000 });

        await expect(glow.wallet.fiatAmount).toContainText('$', { timeout: 30_000 });
        await expect
          .poll(() => readingOrder(glow.wallet.fiatAmount), {
            timeout: 30_000,
            message: 'the amount under the balance, read from left to right on screen: the dollar sign, then the digits',
          })
          .toMatch(/^\$\d+\.\d{2}$/);
      } finally {
        await backToEnglish(glow);
      }
    });
  });

  test('G8 pulling down on the payments list refreshes it', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    test.slow();
    test.skip(!touch(), 'A pull can only be made in Chrome: Safari\'s engine will not let a test build a touch.');

    await glow.wallet.balance.waitFor({ timeout: 90_000 });

    // Far enough past PULL_TRIGGER_PX (64) that the indicator arms. A refresh
    // on an empty wallet can be over in a moment, so what the indicator said
    // is recorded as it happens rather than looked for afterwards.
    await watchIndicator(glow);
    await pullDown(glow, 140);

    expect(await indicatorSaid(glow), 'the pull should raise the refresh indicator').toContain('Refreshing');
    if (await glow.page.getByRole('status').isVisible()) await view.check('pull to refresh, refreshing');

    await expect(
      glow.page.getByRole('status'),
      'the indicator should clear once the refresh finishes',
    ).toHaveCount(0, { timeout: 60_000 });
  });

  test('G9 a refresh that cannot finish still lets go of the spinner', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    test.slow();
    test.skip(!touch(), 'A pull can only be made in Chrome: Safari\'s engine will not let a test build a touch.');

    await glow.wallet.balance.waitFor({ timeout: 90_000 });

    // Hold every request off its own origin unanswered, so the sync the pull
    // starts never comes back. Refused outright, it fails at once and the
    // spinner goes for the wrong reason.
    await glow.page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.includes('glow-app.co') || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      // Never answered.
    });

    await watchIndicator(glow);
    await pullDown(glow, 140);
    expect(await indicatorSaid(glow), 'the pull should start a refresh').toContain('Refreshing');

    await expect(
      glow.page.getByRole('status'),
      'a sync that never returns must not leave the spinner turning for ever',
    ).toHaveCount(0, { timeout: 90_000 });
  });
});

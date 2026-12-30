import type { Locator, Page } from '@playwright/test';
import type { GlowApp } from '../../src/pages/GlowApp';
import { test, expect } from '../../src/fixtures/glow';
import { stoppedMoving } from '../../src/pages/sheet';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group H: Glow's language.
 *
 * Settings → Display → Language opens a page of Glow's languages, for
 * everyone.
 *
 * Every test borrows the shared empty wallet and ends by picking English
 * again, on screen. One that fails before that throws the wallet away, so the
 * next test opens it fresh, in the browser's own English.
 */

/** Glow's German for the Settings title, the Language page's title and its back arrow (src/locales/de in glow-web). */
const SETTINGS_DE = 'Einstellungen';
const LANGUAGE_DE = 'Sprache';
const BACK_DE = 'Zurück';
/** Glow's German for the Fiat Currencies row in Settings ("Fiat-Währungen"). */
const FIAT_DE = /Währungen/;
/** The dollar's name in German, as the browser names currencies (glow-web #587). */
const USD_DE = 'US-Dollar';

/** Glow's German support page: its title (src/locales/de in glow-web, supportPage). */
const SUPPORT_DE = 'Glow-Support';

/** Glow's Arabic for what H47 taps (src/locales/ar in glow-web). */
const AR = { settings: 'الإعدادات', goBack: 'رجوع', close: 'إغلاق' };

const settingsTitle = (glow: GlowApp, name: string): Locator =>
  glow.page.getByRole('heading', { name, level: 1 });

/**
 * A language on the Language page, once the page has slid all the way in. It
 * waits off the screen for a moment before it moves: Deutsch tapped there, as
 * soon as the page was asked for, was a tap on nothing, and Glow stayed in
 * English (Safari, 2026-12-04). Nobody taps that fast.
 */
async function languageArrived(glow: GlowApp, name: RegExp): Promise<Locator> {
  const choice = glow.settings.languageChoice(name);
  await expect(choice).toBeInViewport({ ratio: 1, timeout: 15_000 });
  await stoppedMoving(choice);
  return choice;
}

/**
 * From Settings: Language, Deutsch, and back to Settings. Glow turns German at
 * once, the Language page first.
 */
async function pickGerman(glow: GlowApp): Promise<void> {
  await glow.settings.languageRow.click();
  await (await languageArrived(glow, /^Deutsch/)).click();
  await expect(glow.settings.languageChosen).toHaveText(/^Deutsch/);
  await expect(settingsTitle(glow, LANGUAGE_DE)).toBeVisible({ timeout: 15_000 });
  await glow.page.getByRole('button', { name: BACK_DE, exact: true }).click();
  await expect(settingsTitle(glow, SETTINGS_DE)).toBeVisible({ timeout: 15_000 });
  // Settings is already there under the Language page as that slides away; a
  // screen checked before it has gone finds it half off the side (H42, Safari,
  // 2026-12-04).
  await expect(glow.settings.languageChoices.first()).toBeHidden({ timeout: 15_000 });
}

/** Back to English, whatever happened, and on Settings again. */
async function pickEnglish(glow: GlowApp): Promise<void> {
  const page = glow.page;
  if (!(await glow.settings.languageChoices.first().isVisible().catch(() => false))) {
    await glow.settings.languageRow.click().catch(() => {});
  }
  await languageArrived(glow, /^English/).then((english) => english.click()).catch(() => {});
  await page.getByRole('button', { name: 'Go back', exact: true }).click({ timeout: 15_000 }).catch(() => {});
}

/**
 * Tap Support at the foot of the side menu, which is open, and the page it
 * opened. Glow opens it as an outside link, in a tab of its own; should it
 * open in Glow's own tab instead, that tab is the page.
 */
async function openSupport(glow: GlowApp): Promise<Page> {
  // "Support" in German too (src/locales/de in glow-web).
  const support = glow.page.getByRole('button', { name: 'Support', exact: true });
  // The side menu slides in. Support tapped before it had arrived was tapped
  // off to the side: the menu came in and stayed open, and nothing opened
  // (H48, Safari, 2026-12-09). Nobody taps that fast.
  await expect(support).toBeInViewport({ ratio: 1, timeout: 15_000 });
  await stoppedMoving(support);
  const opened = glow.page.context().waitForEvent('page', { timeout: 30_000 }).catch(() => null);
  await support.click();
  const page = (await opened) ?? glow.page;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

/** Done with the support page: its own tab closed, or Glow opened again in Glow's tab. */
async function leaveSupport(glow: GlowApp, support: Page): Promise<void> {
  if (support !== glow.page) {
    await support.close();
  } else {
    await glow.reopen();
  }
}

/** From the side menu, or the wallet's screen behind it, on to Settings, named as Glow names it in the language in use. */
async function settingsFromMenu(glow: GlowApp, name: string): Promise<void> {
  const menuSettings = glow.page.getByRole('navigation').getByRole('button', { name, exact: true });
  // Back on Glow's tab, once the menu has finished whatever it does after the tap: stays open, or slides shut.
  await glow.page.bringToFront();
  await glow.page.waitForTimeout(1_000);
  if (!(await menuSettings.isVisible().catch(() => false))) {
    await glow.wallet.menuButton.click();
  }
  await stoppedMoving(menuSettings);
  await menuSettings.click();
  await expect(settingsTitle(glow, name)).toBeVisible({ timeout: 15_000 });
}

test.describe('H. Settings, buying bitcoin, error messages: language', () => {
  test('H42 the Language page offers Glow\'s languages, and the one picked is read at once', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openSettings();
    await glow.settings.languageRow.click();
    await expect(glow.settings.languageChoices.first()).toBeVisible({ timeout: 15_000 });
    await expect(glow.settings.languageChosen).toHaveText(/^English/);

    const offered = await glow.settings.languageChoices.allInnerTexts();
    expect(offered.some((name) => /^English/.test(name)), 'English is offered').toBe(true);
    expect(offered.some((name) => /^Deutsch/.test(name)), 'German is offered').toBe(true);
    // Languages not yet ready are for developer mode only.
    expect(offered.filter((name) => name.includes('(unreviewed)')), 'a normal user is offered only the languages Glow ships').toEqual([]);
    await glow.page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });

    try {
      await pickGerman(glow);
      await view.check('settings, in German');
    } finally {
      await pickEnglish(glow);
    }
    await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });
    await glow.settings.close();
  });

  test('H44 the currencies are named in the language picked', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    await glow.openSettings();
    try {
      await pickGerman(glow);
      await glow.page.getByRole('button', { name: FIAT_DE }).click();
      await glow.fiat.waitForList();

      // Glow names each currency in the language in use, so in German the
      // dollar is "US-Dollar", not the English "US Dollar".
      await expect(glow.fiat.row('USD')).toContainText(USD_DE, { timeout: 15_000 });
      await expect(glow.fiat.row('USD')).not.toContainText('US Dollar');
      // The page slides in from the side: checked before it stops, it spans
      // 4 to 379 px in a 375 px screen (Safari, 2026-12-30).
      await stoppedMoving(glow.fiat.row('USD'));
      await glow.page.waitForTimeout(500);
      await view.check('fiat currencies, in German');

      await glow.page.getByRole('button', { name: BACK_DE, exact: true }).click();
      await expect(settingsTitle(glow, SETTINGS_DE)).toBeVisible({ timeout: 15_000 });
    } finally {
      await pickEnglish(glow);
    }
    await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });
    await glow.settings.close();
  });

  test('H47 in Arabic, the side menu opens on the right', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    /*
     * Arabic reads right to left, so the side menu comes in from the right
     * and sits against the right edge (glow-web #603). Glow centres its
     * column, so the menu is on the right when it leaves less room on its
     * right than on its left; in English it is the other way round.
     */
    const page = glow.page;
    await glow.openSettings();
    try {
      await glow.settings.languageRow.click();
      // Arabic is the only language Glow ships in Arabic script.
      await glow.settings.languageChoice(/^[؀-ۿ]/).click();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 15_000 });
      await page.getByRole('button', { name: AR.goBack, exact: true }).click();
      await expect(settingsTitle(glow, AR.settings)).toBeVisible({ timeout: 15_000 });
      await page.getByRole('banner').getByRole('button', { name: AR.close, exact: true }).click();
      await expect(settingsTitle(glow, AR.settings)).toBeHidden({ timeout: 15_000 });

      await glow.wallet.menuButton.click();
      const menuSettings = page.getByRole('navigation').getByRole('button', { name: AR.settings, exact: true });
      await expect(menuSettings).toBeVisible({ timeout: 15_000 });
      // The panel inside the menu's frame is what slides in; read it once it has stopped.
      const panel = glow.menu.frame.locator(':scope > div').first();
      await stoppedMoving(panel);
      const box = await panel.boundingBox();
      const screenWidth = page.viewportSize()?.width ?? 0;
      expect(box, 'the side menu is on screen').not.toBeNull();
      const roomOnLeft = box!.x;
      const roomOnRight = screenWidth - (box!.x + box!.width);
      expect(roomOnRight, `the side menu sits on the right: ${Math.round(roomOnLeft)} px free on its left, ${Math.round(roomOnRight)} px on its right`).toBeLessThan(roomOnLeft);

      // On to Settings from the menu, for the way back to English.
      await menuSettings.click();
      await expect(settingsTitle(glow, AR.settings)).toBeVisible({ timeout: 15_000 });
    } finally {
      await pickEnglish(glow);
    }
    await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });
    await glow.settings.close();
  });

  test('H48 in English, Support in the side menu opens Glow\'s support page', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    /*
     * The page in English is support.html, the address the app stores point
     * at; every other language has its own (glow-web #618).
     */
    await glow.openMenu();
    const support = await openSupport(glow);
    try {
      await expect(support).toHaveURL(/\/support(\.html)?$/, { timeout: 30_000 });
      await expect(support.getByRole('heading', { level: 1 })).toHaveText('Glow Support', { timeout: 30_000 });
    } finally {
      await leaveSupport(glow, support);
    }
    await settingsFromMenu(glow, 'Settings');
    await glow.settings.close();
  });

  test('H48 in German, Support in the side menu opens the support page in German', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    /*
     * The support page opens in the language Glow is in (glow-web #618), its
     * steps naming Settings as Glow does on screen: "Einstellungen". German
     * is picked in Settings, then Glow is opened again, as G17 does.
     */
    await glow.openSettings();
    try {
      await pickGerman(glow);
      await glow.reopen();
      await glow.wallet.menuButton.click();
      const support = await openSupport(glow);
      try {
        await expect(support).toHaveURL(/\/support\.de(\.html)?$/, { timeout: 30_000 });
        await expect(support.locator('html')).toHaveAttribute('lang', 'de');
        await expect(support.getByRole('heading', { level: 1 })).toHaveText(SUPPORT_DE, { timeout: 30_000 });
        await expect(support.getByText(new RegExp(SETTINGS_DE)).first()).toBeVisible();
      } finally {
        await leaveSupport(glow, support);
      }
      await settingsFromMenu(glow, SETTINGS_DE);
    } finally {
      await pickEnglish(glow);
    }
    await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });
    await glow.settings.close();
  });
});

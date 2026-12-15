import { expect, type Locator } from '@playwright/test';
import type { GlowApp } from '../pages/GlowApp';
import { stoppedMoving } from '../pages/sheet';

/**
 * Tests that read Glow in another language: where its characters sit on
 * screen, and the way back to English.
 */

/** Glow's Arabic for what the tests in Arabic tap (src/locales/ar in glow-web). */
export const AR = { settings: 'الإعدادات', goBack: 'رجوع', close: 'إغلاق', continue: 'متابعة' };

/**
 * The characters of an amount in the order they sit on screen, left to
 * right, spaces left out: what a reader sees, whatever the page's direction.
 */
export async function readingOrder(amount: Locator): Promise<string> {
  return amount.evaluate((el) => {
    const seen: { ch: string; x: number }[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      for (let i = 0; i < text.length; i++) {
        if (!text[i]!.trim()) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        if (box.width > 0) seen.push({ ch: text[i]!, x: box.left + box.width / 2 });
      }
    }
    return seen.sort((a, b) => a.x - b.x).map((c) => c.ch).join('');
  });
}

/**
 * From Settings, the Language page, and on it the language named, in view and
 * standing still: ready to tap.
 *
 * The Language row sits below the fold, so the tap first scrolls to it. In
 * Safari that scroll glides, and a tap made mid-glide opened nothing: Glow
 * stayed on Settings, in English, until the test gave up (G15, Safari,
 * 2026-12-10), as I11 found for the exit entry. The language is then waited
 * for as H44 does: the page slides in, and a tap on it before it arrives is a
 * tap on nothing. Nobody taps that fast.
 */
export async function languageOnItsPage(glow: GlowApp, name: RegExp): Promise<Locator> {
  await glow.settings.languageRow.scrollIntoViewIfNeeded();
  await stoppedMoving(glow.settings.languageRow);
  await glow.settings.languageRow.click();
  const choice = glow.settings.languageChoice(name);
  await expect(choice).toBeInViewport({ ratio: 1, timeout: 15_000 });
  await stoppedMoving(choice);
  return choice;
}

/**
 * Glow set to Arabic in Settings, then Settings closed: the wallet's screen,
 * right to left. Starts on the wallet's screen.
 */
export async function pickArabic(glow: GlowApp): Promise<void> {
  const page = glow.page;
  await glow.openSettings();
  // Arabic is the only language Glow ships in Arabic script.
  await (await languageOnItsPage(glow, /^[؀-ۿ]/)).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 15_000 });
  await page.getByRole('button', { name: AR.goBack, exact: true }).click();
  await expect(page.getByRole('heading', { name: AR.settings, level: 1 })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('banner').getByRole('button', { name: AR.close, exact: true }).click();
  await expect(page.getByRole('heading', { name: AR.settings, level: 1 })).toBeHidden({ timeout: 15_000 });
}

/**
 * The way back for a test that set Glow to another language: from wherever
 * it stopped, Settings → Language → English, on screen, and Settings closed.
 * Every step is allowed to find itself already done.
 *
 * Each tap waits for what it taps to stand still, as GlowApp.openSettings
 * does. Settings tapped while the side menu slid in, then Sprache tapped
 * while the menu's layer was still there, and the Language page never
 * opened: Glow stayed in German (G17, Safari, 2026-12-07). Nobody taps that
 * fast.
 */
export async function backToEnglish(glow: GlowApp): Promise<void> {
  const page = glow.page;
  const inSettings = () =>
    page.getByRole('heading', { name: /^(Settings|الإعدادات|Einstellungen)$/, level: 1 }).isVisible().catch(() => false);
  if (!(await glow.settings.languageChoices.first().isVisible().catch(() => false))) {
    if (!(await inSettings())) {
      await glow.wallet.menuButton.click().catch(() => {});
      const menuSettings = page.getByRole('navigation').getByRole('button', { name: /^(Settings|الإعدادات|Einstellungen)$/ });
      await stoppedMoving(menuSettings).catch(() => {});
      await menuSettings.click().catch(() => {});
      await glow.settings.languageRow.waitFor({ timeout: 15_000 }).catch(() => {});
      await glow.menu.closed().catch(() => {});
    }
    await stoppedMoving(glow.settings.languageRow).catch(() => {});
    await glow.settings.languageRow.click().catch(() => {});
  }
  const english = glow.settings.languageChoice(/^English/);
  await expect(english).toBeInViewport({ ratio: 1, timeout: 15_000 }).catch(() => {});
  await stoppedMoving(english).catch(() => {});
  await english.click().catch(() => {});
  await page.getByRole('button', { name: 'Go back', exact: true }).click({ timeout: 15_000 }).catch(() => {});
  await expect(glow.settings.heading).toBeVisible({ timeout: 15_000 });
  await glow.settings.close();
}

/**
 * In a sentence of Arabic that carries "₿<digits>", the ₿ and its digits in
 * the order they sit on screen, left to right; null while no such sentence
 * is on screen. Read from the one text that holds both, so an amount shown
 * on its own (a quick amount, a field) is never taken for it.
 */
export async function amountInArabicText(within: Locator, digits: string): Promise<string | null> {
  return within.evaluate((root, wanted) => {
    const amount = new RegExp(`₿\\s?${wanted}(?!\\d)`);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      if (!/[؀-ۿ]/.test(text) || !amount.test(text)) continue;
      const seen: { ch: string; x: number }[] = [];
      for (let i = 0; i < text.length; i++) {
        if (!/[₿\d]/.test(text[i]!)) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        if (box.width > 0) seen.push({ ch: text[i]!, x: box.left + box.width / 2 });
      }
      if (seen.length) return seen.sort((a, b) => a.x - b.x).map((c) => c.ch).join('');
    }
    return null;
  }, digits);
}

import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group A: the first screen, in the device's own language.
 *
 * Glow reads its words in the language the device asks for, and falls back to
 * English for one it doesn't ship (glow-web #505). Every other test browser is
 * set to English (src/fixtures/phones.ts); each describe here sets its own, so
 * the browser opens Glow the way a phone in that language would. Nothing is
 * created: the first screen is all these look at.
 *
 * The German and Arabic words are Glow's own, from its German and Arabic files
 * (src/locales/de, src/locales/ar in glow-web).
 */

test.describe('A. Getting in and staying signed in: a device in German', () => {
  test.use({ locale: 'de-DE' });

  test('A51 a device in German opens Glow in German', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    await glow.open();

    await expect(glow.landing.createWallet).toHaveText('Loslegen');
    await expect(glow.landing.restoreWallet).toHaveText('Aus Sicherung wiederherstellen');

    await view.check('landing, in German');
  });
});

test.describe('A. Getting in and staying signed in: a device in Arabic', () => {
  test.use({ locale: 'ar-SA' });

  test('A51 a device in Arabic opens Glow in Arabic, right to left', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();

    await expect(glow.landing.createWallet).toHaveText('البدء');
    // Arabic reads right to left, so the whole page has to turn round with it.
    await expect(glow.page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

/*
 * A Chinese device asks for its region, zh-TW or zh-CN, never the script
 * Glow names its two Chinese by. Glow picks the script the region reads:
 * Taiwan, Hong Kong and Macau Traditional, the rest Simplified (glow-web
 * #620). The page's language says which one it took; either way, not English.
 */
for (const [region, locale, script, name] of [
  ['Taiwan', 'zh-TW', 'zh-Hant', 'Traditional'],
  ['China', 'zh-CN', 'zh-Hans', 'Simplified'],
] as const) {
  test.describe(`A. Getting in and staying signed in: a device in Chinese (${region})`, () => {
    test.use({ locale });

    test(`A51 a device in Chinese (${region}) opens Glow in ${name} Chinese`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
      await glow.open();

      await expect(glow.page.locator('html')).toHaveAttribute('lang', script);
      await expect(glow.landing.createWallet).not.toHaveText('Get Started');
    });
  });
}

test.describe('A. Getting in and staying signed in: a device in a language Glow lacks', () => {
  // Icelandic: not among the languages Glow ships.
  test.use({ locale: 'is-IS' });

  test('A51 a device in a language Glow lacks opens Glow in English', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();

    await expect(glow.landing.createWallet).toHaveText('Get Started');
    await expect(glow.landing.restoreWallet).toHaveText('Restore from Backup');
  });
});

import { devices, type BrowserContextOptions, type LaunchOptions } from '@playwright/test';

/**
 * The two phones the suite runs on, described once. playwright.config.ts
 * builds its projects from these, and the funded pair opens its other half
 * with them (src/fixtures/shared-wallets.ts), so a wallet looks the same
 * whichever test opened it.
 */

export type Engine = 'chromium' | 'webkit';

export const PHONE = { width: 375, height: 812 };

/**
 * The language every test browser is set to. Glow follows the device's
 * language, so a browser left to the machine's own setting could read Glow in
 * another one, and every check of its words would fail. The tests about
 * languages set their own (tests/a-getting-in/languages.spec.ts).
 */
export const ENGLISH = 'en-US';

/**
 * Slow enough to follow by eye. Every action waits this long before it fires.
 * An unattended run sets GLOW_SPEED=full and drops the pause entirely.
 */
export const slowMo =
  process.env.GLOW_SPEED === 'full' ? 0 : Number(process.env.GLOW_SLOWMO ?? 1_000);

/**
 * Windows are for watching. An unattended run has nobody watching, so it goes
 * headless: no window management, no compositing, and nothing stealing focus
 * while the machine is being used for something else.
 *
 * Headless changes nothing the tests check. Chromium still lays the page out
 * and computes styles exactly the same, so the appearance rules, the clipboard
 * reads and the simulated passkey all behave as they do on screen.
 */
export const headless = process.env.GLOW_SPEED === 'full';

/**
 * Windows are tiled rather than stacked. WebKit takes no window position, so
 * Safari opens where it likes and Chrome is placed well to its right; the
 * browser's own chrome adds roughly 16px of frame and 100px above the viewport.
 */
const CHROME_X = 1470;

export interface Phone {
  /** The project name it runs under. */
  key: string;
  engine: Engine;
  context: BrowserContextOptions;
  launch: LaunchOptions;
}

export const PHONES: Record<Engine, Phone> = {
  chromium: {
    key: 'chrome-phone',
    engine: 'chromium',
    context: {
      ...devices['Desktop Chrome'],
      viewport: PHONE,
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: ENGLISH,
      // Chromium alone can read the clipboard back, which is the only way to
      // check that a copied address matches the one on screen.
      permissions: ['clipboard-read', 'clipboard-write'],
    },
    launch: {
      slowMo,
      args: [
        `--window-position=${CHROME_X},0`,
        `--window-size=${PHONE.width + 16},${PHONE.height + 100}`,
      ],
    },
  },
  webkit: {
    key: 'safari-phone',
    engine: 'webkit',
    context: { ...devices['iPhone 13 Mini'], locale: ENGLISH },
    launch: { slowMo },
  },
};

export const otherEngine = (engine: Engine): Engine => (engine === 'chromium' ? 'webkit' : 'chromium');

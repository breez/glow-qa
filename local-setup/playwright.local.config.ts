import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The Glow Web QA plan's local-only flows (I26 to I34), run from the QA folder
 * by `npm run local`. Untracked. The team's own Recover Funds tests, the
 * guide's cases (e2e/manual/manual-cases.spec.ts) and the probes that need a
 * service proven off, on this laptop in Chrome at phone size. The whole exit
 * to the sweep is left to hosted regtest, which has Lightspark's operators
 * (I17 to I24), so the team's test of it is not run here. probe-worth and
 * probe-cancel are left out too: they reached "Nothing is worth recovering" by
 * funds the watchtower left stuck, which SDK #1249 now recovers, so nothing
 * forces that screen any more. Set TEST_PORT=5181.
 */
// Since #538 and #541 (2026-10-28) the helpers the tests import from src/
// reach useContacts.ts, which reads window.location when it loads. In Node there
// is no window, so every test file fails to load. The app runs in the browser
// and is untouched by this: the tests' own process just gets an address bar.
(globalThis as { window?: unknown }).window ??= { location: { search: '?network=regtest' } };

export default defineConfig({
  ...base,
  testDir: './e2e',
  testMatch: [
    'tests/recoverable-funds.spec.ts',
    'tests/unilateral-exit.spec.ts',
    'manual/manual-cases.spec.ts',
    'manual/probe-case1.spec.ts',
    'manual/probe-operators-down-quote.spec.ts',
    'manual/probe-stuck.spec.ts',
    'manual/probe-2c.spec.ts',
    'manual/probe-2f.spec.ts',
  ],
  grepInvert: /exits the balance on-chain, driving itself to the sweep/,
  timeout: 30 * 60_000,
  reporter: [['list']],
  use: { ...base.use, actionTimeout: 30_000, trace: 'off', video: 'off', screenshot: 'only-on-failure' },
  projects: [{ name: 'local', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 } } }],
});

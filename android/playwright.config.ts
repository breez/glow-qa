import { defineConfig } from '@playwright/test';

/**
 * The Android app's checks (docs/android-plan.md), on one emulator, one at a
 * time and in file order: they share the phone, and each starts from where
 * android/fixtures.ts ready() puts it. Run by .github/workflows/android.yml.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // The lock checks wait out timers (40 s, the 30 s wait after wrong PINs), and a
  // check that restores the wallet waits for the wallets' setup first.
  timeout: 15 * 60_000,
  // The whole run ends in time to publish its report, whatever hangs.
  globalTimeout: 85 * 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['./reporter.ts']],
  use: { actionTimeout: 30_000 },
  outputDir: '../artifacts/android',
});

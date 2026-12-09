import type { TestInfo } from '@playwright/test';
import type { GlowApp } from '../pages/GlowApp';

/**
 * Glow's own logs from a failed test (2026-11-28): the file a user sends
 * us from Settings > Download Logs, attached to the test, so the morning run
 * can put it under its bug on the team's canvas. Glow's logs only, never the
 * browser's console.
 *
 * Called after Playwright took the failure's screenshot, so the screenshot
 * still shows the screen as the test left it; this then opens Settings over
 * whatever is there. No reload first: Glow writes the session it is in to
 * storage only every so often, and a reload would lose the last seconds, the
 * ones that matter.
 *
 * Nothing here may change the test's result. Glow frozen, no wallet on
 * screen, a menu that will not open, no file within LIMIT: then the test
 * simply has no logs.
 *
 * The file is a zip of text, the way Glow makes it.
 */
const LIMIT = 30_000;

/** `who`: which wallet, for a borrowed one (`funded`, `peer`, `empty`). */
export async function attachGlowLogs(glow: GlowApp, testInfo: TestInfo, who?: string): Promise<void> {
  if (glow.page.isClosed()) return;
  const engine = glow.page.context().browser()?.browserType().name();
  const browser = engine === 'webkit' ? 'safari' : engine === 'chromium' ? 'chrome' : 'browser';
  const path = testInfo.outputPath(`${['glow-logs', browser, who].filter(Boolean).join('-')}.zip`);

  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LIMIT);
  });
  try {
    const saved = await Promise.race([downloadLogs(glow, path), late]);
    if (saved) {
      await testInfo.attach(who ? `${who} wallet glow logs` : 'glow logs', { path, contentType: 'application/zip' });
    }
  } catch {
    // No logs then: the test's own failure is what counts.
  } finally {
    clearTimeout(timer);
  }
}

async function downloadLogs(glow: GlowApp, path: string): Promise<boolean> {
  await glow.dismissAnySheet();
  // The start screen, a lock screen or a blank page has no menu, so no logs.
  if (!(await glow.wallet.menuButton.isVisible())) return false;
  await glow.openSettings();
  // At phone size, in both browsers, Glow offers no share sheet here and
  // downloads the file (H6).
  const download = glow.page.waitForEvent('download', { timeout: LIMIT });
  download.catch(() => {}); // a click that fails leaves it waiting: no stray error later
  await glow.settings.downloadLogs.click();
  await (await download).saveAs(path);
  return true;
}

import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';
import { indexerTip, waitFor } from '../utils/esplora';

/**
 * The chain indexer off, and proven off before anything is tapped: stopping
 * it returns while it still answers for a moment, so a tap made at once can
 * still read the chain. Checked from this machine and from the app's page.
 */
export async function indexerOff(page: Page): Promise<string> {
  execFileSync('node', ['local-regtest/outage.mjs', 'indexer', 'down'], { stdio: 'ignore' });
  await page.waitForTimeout(5_000);
  let host = 'refuses';
  try {
    execFileSync('curl', ['-s', '-m', '3', '-o', '/dev/null', 'http://localhost:3002/blocks/tip/height']);
    host = 'STILL ANSWERS';
  } catch {}
  const fromPage = await page.evaluate(() =>
    fetch('http://localhost:3002/blocks/tip/height', { cache: 'no-store' })
      .then(r => `answers ${r.status}`)
      .catch(() => 'refuses'),
  );
  expect(host, 'the indexer is off before the tap').toBe('refuses');
  expect(fromPage, "the app's page cannot reach the indexer before the tap").toBe('refuses');
  return `indexer off: from this machine it ${host}, from the app's page it ${fromPage}`;
}

export async function indexerOn(): Promise<void> {
  execFileSync('node', ['local-regtest/outage.mjs', 'indexer', 'up'], { stdio: 'ignore' });
  await waitFor(() => indexerTip().catch(() => -1), tip => tip > 0, { timeoutMs: 120_000, everyMs: 2_000, what: 'the indexer to answer' });
}

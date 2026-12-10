import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test } from '@playwright/test';
import { maskedScreenshot } from './redact';

/**
 * Something a passing test saw that the team should hear about (Roy and
 * Erdem, 2026-10-28: a finding goes with a screenshot). Noted on the test, so
 * the run's report lists it, with a screenshot of the page as it was, saved
 * in GLOW_FINDINGS_DIR (artifacts/findings by default). A test that passes saves nothing else.
 */
const FILES = process.env.GLOW_FINDINGS_DIR ?? 'artifacts/findings';

export async function noteFinding(page: Page, what: string): Promise<void> {
  const info = test.info();
  const id = info.title.split(' ')[0];
  const slug = what.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  const file = path.join(FILES, `${id}-${slug}-${info.project.name}.png`);
  mkdirSync(FILES, { recursive: true });
  await maskedScreenshot(page, { path: file }).catch(() => {});
  info.annotations.push({ type: 'finding', description: `${what} (screenshot: ${file})` });
  console.log(`FINDING ${id}: ${what}\n  screenshot: ${file}`);
}

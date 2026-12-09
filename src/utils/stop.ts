import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

/**
 * Stopping the whole run (2026-10-19).
 *
 * Some failures leave a wallet in a state nothing after them can be trusted
 * on: wallet A half-converted, or left in dollars, when E3 or E6 fails. Then
 * the run stops where it is. Every test not yet started skips, saying why
 * (the `runStop` fixture, src/fixtures/glow.ts); scripts/run.mjs starts no
 * further projects, reports what ran up to that point, and tells the tester with a
 * desktop notice. They put the wallet right by hand and decide what next.
 *
 * The file lives in artifacts/, which every run clears when it starts.
 */
export const STOP_FILE = 'artifacts/stop.json';

export async function stopRun(reason: string): Promise<void> {
  await mkdir('artifacts', { recursive: true });
  await writeFile(STOP_FILE, JSON.stringify({ reason, at: new Date().toISOString() }, null, 2));
}

/** Why the run stopped, or null while it goes on. */
export function runStopped(): string | null {
  try {
    return (JSON.parse(readFileSync(STOP_FILE, 'utf8')) as { reason: string }).reason;
  } catch {
    return null;
  }
}

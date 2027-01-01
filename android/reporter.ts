import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { EMULATOR_GONE } from './device';

/**
 * Writes the run's results.json for android/report.mjs: one entry per check
 * and one per screen of the tour, with a picture only where something was
 * wrong. A check's title starts with its ID; a tour screen's with "Tour:".
 */
interface Entry {
  id?: string;
  title: string;
  status: 'passed' | 'failed' | 'skipped';
  detail: string;
  picture?: string;
}

/**
 * The news of a failure in one plain line: the check's own words when it gave
 * some, else what Playwright says in its first plain sentence, with its
 * locator and call-log lines left out.
 */
const firstLine = (s: string): string => {
  const lines = s
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim().replace(/^Error: /, ''))
    .filter(Boolean);
  if (lines.some((l) => /Target page, context or browser has been closed/.test(l))) return 'Glow closed, or its screen went away, in the middle of the check';
  const plain = lines.find((l) => !/^(expect\(|Locator:|Expected|Received|Call log:|- |Timeout:|at |>?\s*\d+ \|)/.test(l));
  if (plain) return plain.replace(/^locator\.\w+: /, '').slice(0, 200);
  return /Timeout/i.test(s) ? 'what the check waited for never showed' : 'the check failed (the full report has the details)';
};

export default class AndroidReporter implements Reporter {
  private readonly dir = process.env.GLOW_ANDROID_REPORT ?? 'android-report';
  private readonly started = new Date().toISOString();
  private readonly checks: Entry[] = [];
  private readonly tour: { screen: string; problems: string[]; picture?: string }[] = [];
  /** The last check that ran before the emulator went away. */
  private lastRan = '';
  private emulatorGone = false;

  onTestEnd(test: TestCase, result: TestResult): void {
    mkdirSync(this.dir, { recursive: true });
    const isTour = test.title.startsWith('Tour: ');
    const status: Entry['status'] =
      result.status === 'passed' ? 'passed' : result.status === 'skipped' ? 'skipped' : 'failed';
    const slug = test.title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    let picture: string | undefined;
    const shot = result.attachments.find((a) => a.name === 'screen');
    if (status === 'failed' && shot) {
      picture = `${slug}.png`;
      if (shot.body) writeFileSync(path.join(this.dir, picture), shot.body);
      else if (shot.path) copyFileSync(shot.path, path.join(this.dir, picture));
      else picture = undefined;
    }
    const skipReason = [...result.annotations, ...test.annotations].find((a) => a.type === 'skip')?.description ?? '';
    const error = result.error?.message ?? '';
    // With the emulator gone, nothing after it ran: the report says the run stopped, not that each check failed.
    if (error.includes(EMULATOR_GONE)) this.emulatorGone = true;
    if (this.emulatorGone) {
      if (!isTour) this.checks.push({ id: test.title.split(' ')[0], title: test.title.split(' ').slice(1).join(' '), status: 'skipped', detail: 'not run: the emulator had stopped' });
      return;
    }
    this.lastRan = test.title.split(' ')[0] ?? '';

    if (isTour) {
      const problems = result.annotations.filter((a) => a.type === 'problem').map((a) => a.description ?? '');
      if (status === 'failed' && !problems.length) problems.push(`the tour could not open it: ${firstLine(error)}`);
      this.tour.push({ screen: test.title.slice('Tour: '.length), problems: status === 'skipped' ? [`not opened: ${skipReason}`] : problems, picture });
      return;
    }
    const [id = '', ...rest] = test.title.split(' ');
    const passedNote = result.annotations.find((a) => a.type === 'result')?.description ?? '';
    this.checks.push({
      id,
      title: rest.join(' '),
      status,
      // A check skipped with no reason of its own did not run: the one before it broke off its group.
      detail: status === 'failed' ? firstLine(error) : status === 'skipped' ? skipReason || 'not run: the check before it stopped its group' : passedNote,
      picture,
    });
  }

  onEnd(result: FullResult): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(
      path.join(this.dir, 'results.json'),
      JSON.stringify(
        {
          started: this.started,
          finished: new Date().toISOString(),
          app: process.env.GLOW_APP_VERSION ? { version: process.env.GLOW_APP_VERSION } : undefined,
          stopped: this.emulatorGone
            ? `the emulator stopped after ${this.lastRan || 'the start'}`
            : result.status === 'timedout'
              ? 'the run ran out of time'
              : result.status === 'interrupted'
                ? 'the run was stopped'
                : undefined,
          checks: this.checks,
          tour: this.tour,
        },
        null,
        2
      )
    );
  }
}

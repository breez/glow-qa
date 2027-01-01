import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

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

const firstLine = (s: string) =>
  s
    // Playwright's colours and its "Expected/Received" block: the first plain sentence is the news.
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !/^(Error: )?expect\(/.test(l))
    ?.replace(/^Error: /, '') ?? '';

export default class AndroidReporter implements Reporter {
  private readonly dir = process.env.GLOW_ANDROID_REPORT ?? 'android-report';
  private readonly started = new Date().toISOString();
  private readonly checks: Entry[] = [];
  private readonly tour: { screen: string; problems: string[]; picture?: string }[] = [];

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
      detail: status === 'failed' ? firstLine(error) : status === 'skipped' ? skipReason : passedNote,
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
          stopped: result.status === 'timedout' ? 'the run ran out of time' : result.status === 'interrupted' ? 'the run was stopped' : undefined,
          checks: this.checks,
          tour: this.tour,
        },
        null,
        2
      )
    );
  }
}

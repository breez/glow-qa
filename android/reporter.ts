import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { EMULATOR_GONE } from './device';

/**
 * The run's progress, check by check, as a check on the pull request or commit
 * ("Android checks, as they run"), so a long run can be read while it goes.
 * GitHub gives out a job's log only once the job has ended.
 */
class Progress {
  private id: number | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly lines: string[] = [];
  /** What was on Glow's page when each check failed, under the list. */
  private readonly screens: string[] = [];
  private readonly api = process.env.GITHUB_REPOSITORY ? `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/check-runs` : '';
  private readonly token = process.env.GH_TOKEN ?? '';
  private readonly sha = process.env.PROGRESS_SHA ?? '';
  /** Neighbouring pairs of the wallets' words: a line carrying one is never posted. */
  private readonly pairs: string[] = [];

  constructor() {
    try {
      const wallets = JSON.parse(readFileSync(process.env.GLOW_WALLETS ?? '', 'utf8')) as Record<string, { phrase?: string }>;
      for (const { phrase = '' } of Object.values(wallets)) {
        const w = phrase.trim().toLowerCase().split(/\s+/);
        for (let i = 0; i + 1 < w.length; i++) this.pairs.push(`${w[i]} ${w[i + 1]}`);
      }
    } catch {
      // No wallets file: nothing to hide.
    }
  }

  private get on(): boolean {
    return Boolean(this.api && this.token && this.sha);
  }

  private call(method: string, url: string, body: object): Promise<unknown> {
    return fetch(url, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json' },
      body: JSON.stringify(body),
    })
      .then((r) => r.json())
      .catch(() => null);
  }

  start(total: number): void {
    if (!this.on) return;
    this.chain = this.call('POST', this.api, {
      name: process.env.PROGRESS_NAME ?? 'Android checks, as they run',
      head_sha: this.sha,
      status: 'in_progress',
      output: { title: `0 of ${total} done`, summary: 'Starting.' },
    }).then((r) => {
      this.id = (r as { id?: number } | null)?.id ?? null;
    });
  }

  private carriesWords(text: string): boolean {
    const plain = text.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ');
    return this.pairs.some((p) => plain.includes(p));
  }

  private get text(): string {
    return this.screens.join('\n\n').slice(0, 60_000);
  }

  add(line: string, done: number, total: number, failed: number, screen?: { title: string; snapshot: string }): void {
    this.lines.push(this.carriesWords(line) ? line.split(':')[0] + ': (details in the report)' : line);
    if (screen && !this.carriesWords(screen.snapshot)) {
      this.screens.push(`### ${screen.title}\n\n\`\`\`\n${screen.snapshot.split('\n').slice(0, 80).join('\n').slice(0, 4_000)}\n\`\`\``);
    }
    if (!this.on) return;
    const output = { title: `${done} of ${total} done, ${failed} failed`, summary: this.lines.join('\n'), text: this.text };
    this.chain = this.chain.then(() => (this.id ? this.call('PATCH', `${this.api}/${this.id}`, { output }) : null));
  }

  end(title: string): Promise<unknown> {
    if (!this.on) return Promise.resolve();
    this.chain = this.chain.then(() =>
      this.id
        ? this.call('PATCH', `${this.api}/${this.id}`, {
            status: 'completed',
            conclusion: 'neutral',
            output: { title, summary: this.lines.join('\n') || 'Nothing ran.', text: this.text },
          })
        : null
    );
    return this.chain;
  }
}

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
  /** More for the full report than Slack needs. */
  more?: string;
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
  // A tap that never landed: what lay over the button.
  const covering = lines.find((l) => /intercepts pointer events/.test(l));
  if (covering) return `something lay over what was to be tapped: ${covering.replace(/^- /, '').slice(0, 160)}`;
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
  private readonly progress = new Progress();
  private total = 0;
  private done = 0;
  private failed = 0;

  onBegin(_config: unknown, suite: { allTests(): TestCase[] }): void {
    this.total = suite.allTests().length;
    this.progress.start(this.total);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.done++;
    if (result.status !== 'passed' && result.status !== 'skipped') this.failed++;
    const mark = result.status === 'passed' ? '✅' : result.status === 'skipped' ? '⚪' : '❌';
    const why = result.status === 'passed' ? '' : `: ${result.error ? firstLine(result.error.message ?? '') : ([...result.annotations, ...test.annotations].find((a) => a.type === 'skip')?.description ?? '')}`;
    // Where it stopped, and the page as it stood then (never for a check that may show a wallet's words).
    const at = result.error?.location ? ` (${path.basename(result.error.location.file)}:${result.error.location.line})` : '';
    // The failure fixture leaves it out where a wallet's words could be on screen.
    const snapshot = result.attachments.find((a) => a.name === 'screen-text')?.body?.toString('utf8') ?? '';
    const more = result.annotations.find((a) => a.type === 'details')?.description;
    this.progress.add(
      `${mark} ${test.title.slice(0, 90)} (${Math.round(result.duration / 1000)} s)${why}${at}${more ? ` [${more}]` : ''}`,
      this.done,
      this.total,
      this.failed,
      snapshot ? { title: test.title.split(' ')[0] ?? '', snapshot } : undefined
    );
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
      more: result.annotations.find((a) => a.type === 'details')?.description,
      picture,
    });
  }

  async onEnd(result: FullResult): Promise<void> {
    await this.progress.end(`Done: ${this.done} of ${this.total}, ${this.failed} failed${this.emulatorGone ? ', the emulator stopped' : ''}`);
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

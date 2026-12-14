import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { groupOf } from '../utils/groups';
import { redactPhrase } from '../utils/redact';

const DIR = process.env.GLOW_RUNS ?? 'artifacts/runs';

export interface RecordedTest {
  id: string;
  title: string;
  /** The group the flow belongs to, from its ID's letter: "C. Sending bitcoin". */
  group: string;
  project: string;
  status: 'passed' | 'failed' | 'flaky' | 'skipped';
  ms: number;
  reason?: string;
  /** What the test noted for the team, each with its screenshot (src/utils/findings.ts). */
  findings?: string[];
  /** `@regtest`, `@mainnet` and the rest: where the test may run, beside where it did. */
  tags: string[];
  /** A failure's screenshot and trace, for the run report (scripts/report.mjs). */
  screenshot?: string;
  trace?: string;
}

/**
 * Writes one file per project so a run made of several Playwright processes
 * can be read as a whole. Each process only knows the project it ran, and they
 * all finish at different times, so the aggregation happens afterwards in
 * scripts/report.mjs rather than here.
 */
export default class Results implements Reporter {
  private readonly tests: RecordedTest[] = [];
  private project = 'unknown';

  onTestEnd(test: TestCase, result: TestResult): void {
    const project = test.parent.project()?.name ?? 'unknown';
    this.project = project;

    const status: RecordedTest['status'] =
      test.outcome() === 'flaky'
        ? 'flaky'
        : result.status === 'passed'
          ? 'passed'
          : result.status === 'skipped'
            ? 'skipped'
            : 'failed';

    // "C55 Send All fills in an amount..." -> id C55, so results line up across
    // projects even when a title is reworded.
    const id = test.title.match(/^((?:DEV-)?[A-Z]{1,3}\d+[a-z]?)\b/)?.[1] ?? test.title;

    this.tests.push({
      id,
      title: test.title,
      group: groupOf(id),
      project,
      status,
      ms: result.duration,
      reason: redact(firstLine(result.error?.message) ?? skipReason(result)),
      ...(findingsOf(test).length ? { findings: findingsOf(test) } : {}),
      tags: test.tags,
      screenshot: attachment(result, 'screenshot'),
      trace: attachment(result, 'trace'),
    });
  }

  async onEnd(): Promise<void> {
    if (!this.tests.length) return;
    await mkdir(DIR, { recursive: true });
    await writeFile(
      // Named by the run's GLOW_PROJECT: a project run in two passes (its
      // dollar conversions first, scripts/run.mjs) keeps both files.
      path.join(DIR, `${process.env.GLOW_PROJECT || this.project}.json`),
      JSON.stringify(this.tests, null, 2)
    );
  }
}

function findingsOf(test: TestCase): string[] {
  return test.annotations.filter((a) => a.type === 'finding' && a.description).map((a) => a.description!);
}

function redact(text?: string): string | undefined {
  return text && redactPhrase(text);
}

function attachment(result: TestResult, name: string): string | undefined {
  return result.attachments.find((a) => a.name === name && a.path)?.path;
}

function firstLine(message?: string): string | undefined {
  if (!message) return undefined;
  const stripped = message.replace(/\[[0-9;]*m/g, '');
  return stripped.split('\n').find((line) => line.trim().length > 0)?.trim().slice(0, 160);
}

function skipReason(result: TestResult): string | undefined {
  const annotation = result.steps.find((s) => s.title.startsWith('skip'));
  return annotation?.title;
}

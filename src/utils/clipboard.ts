import type { BrowserContext, Page } from '@playwright/test';

/**
 * Reading the clipboard back is how the suite sees a value the app only ever
 * renders truncated: an invoice, an on-chain address, a recovery phrase.
 *
 * Chromium can be granted clipboard-read, so there the test reads the real
 * system clipboard and the check is honestly end to end. WebKit has no such
 * permission. `navigator.clipboard.readText()` rejects with NotAllowedError
 * outside a user gesture, and `clipboard-write` is not a permission it
 * recognises at all, so asking for it fails the whole context before a single
 * test runs.
 *
 * So on WebKit the suite records what the page *hands* to the clipboard
 * instead. The recorder wraps the two APIs a page can copy with, installed
 * before any app code runs. That is a weaker claim than the Chromium one — it
 * proves the app copied the right string, not that the string reached the
 * system clipboard — and it is used only where the real clipboard is closed to
 * us. Both paths are exercised on every run, because Chrome and Safari both
 * run the same tests.
 */

const STASH = '__qaClipboard';

/**
 * Wraps the copy APIs so the last copied string is readable from the page.
 * Written as a single function with no outside references: it is serialised
 * and re-evaluated in the browser, where nothing from this module exists.
 */
function recorder(): void {
  const stash = (text: string) => {
    (window as unknown as Record<string, unknown>).__qaClipboard = String(text);
  };

  const clipboard = navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    const write = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (text: string) => {
      stash(text);
      // The real write is still attempted, so the app sees what it normally
      // would. A rejection here is the browser's refusal, not the app's bug,
      // and must not turn into an unhandled rejection in the page.
      return write(text).catch(() => undefined) as Promise<void>;
    };
  }

  const doc = document as unknown as {
    execCommand?: (command: string, ...rest: unknown[]) => boolean;
  };
  const exec = doc.execCommand;
  if (typeof exec === 'function') {
    doc.execCommand = function (command: string, ...rest: unknown[]) {
      if (String(command).toLowerCase() === 'copy') {
        const selected = window.getSelection()?.toString();
        if (selected) stash(selected);
      }
      return exec.call(document, command, ...rest);
    };
  }
}

/** Install on a context before it opens a page, so it beats the app's code. */
export async function recordClipboardWrites(context: BrowserContext): Promise<void> {
  await context.addInitScript(recorder);
}

/**
 * The real clipboard where the browser allows it, the recorded write where it
 * does not. Throws rather than returning an empty string: a copy button that
 * copied nothing is a finding, and it should not read as one that copied "".
 */
export async function readClipboard(page: Page): Promise<string> {
  const direct = await page
    .evaluate(() => navigator.clipboard.readText())
    .catch(() => null);
  if (direct !== null) return direct.trim();

  const recorded = await page.evaluate(
    (key) => (window as unknown as Record<string, string | undefined>)[key] ?? null,
    STASH
  );

  if (recorded === null) {
    throw new Error(
      'Nothing could be read from the clipboard. This browser refuses ' +
        'navigator.clipboard.readText(), and the page copied through neither ' +
        'clipboard.writeText() nor execCommand("copy"), so there is nothing ' +
        'recorded either. If the app has changed how it copies, teach the ' +
        'recorder in src/utils/clipboard.ts about the new way.'
    );
  }

  return recorded.trim();
}

/**
 * Clipboard permissions exist in Chromium and nowhere else. Passing them to
 * WebKit throws `Unknown permission: clipboard-write` and takes the context
 * down with it, so every manually built context asks this first.
 */
export function clipboardPermissions(browserName: string): string[] {
  return browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [];
}

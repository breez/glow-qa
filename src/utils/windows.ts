import type { Page } from '@playwright/test';

/**
 * Puts a window where it can be watched.
 *
 * A browser's own window position is a launch argument, so every context in
 * one browser opens in the same place and the second lands on top of the
 * first. This moves a window afterwards instead, through the same devtools
 * channel the browser uses itself.
 *
 * Chromium only. WebKit exposes nothing equivalent, so on Safari the two
 * windows of a paired test overlap and the run is watched one side at a time.
 */

const SCREEN = { width: 1920, height: 1080 };
const FRAME = { width: 16, height: 100 };

export interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export async function moveWindow(page: Page, bounds: Bounds): Promise<void> {
  try {
    const cdp = await page.context().newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { ...bounds, windowState: 'normal' } });
  } catch {
    // WebKit, or a browser that will not be moved. Not worth failing a test
    // over: the window is still there, just not where it was asked to go.
  }
}

/**
 * Side by side where the two viewports fit across the screen, and diagonally
 * offset where they do not, so both stay substantially visible either way.
 * Two 1440 wide windows cannot sit beside each other on a 1920 screen.
 */
export function pairBounds(viewport: { width: number; height: number }): [Bounds, Bounds] {
  const width = viewport.width + FRAME.width;
  const height = Math.min(viewport.height + FRAME.height, SCREEN.height);
  const gap = 24;

  if (width * 2 + gap <= SCREEN.width) {
    const left = Math.max(0, Math.round((SCREEN.width - (width * 2 + gap)) / 2));
    return [
      { left, top: 0, width, height },
      { left: left + width + gap, top: 0, width, height },
    ];
  }

  const offset = Math.min(SCREEN.width - width, 360);
  return [
    { left: 0, top: 0, width, height },
    { left: offset, top: Math.max(0, SCREEN.height - height), width, height },
  ];
}

/** A caption on the page itself, so a watcher can tell the windows apart. */
export async function labelWindow(page: Page, label: string): Promise<void> {
  await page
    .evaluate((text) => {
      const id = 'qa-window-label';
      document.getElementById(id)?.remove();
      const tag = document.createElement('div');
      tag.id = id;
      tag.textContent = text;
      tag.style.cssText = [
        'position:fixed',
        'top:0',
        'left:0',
        'right:0',
        'z-index:2147483647',
        'pointer-events:none',
        'background:#d4a574',
        'color:#0a0a0f',
        'font:600 12px/20px ui-sans-serif,system-ui,sans-serif',
        'letter-spacing:.08em',
        'text-transform:uppercase',
        'text-align:center',
      ].join(';');
      document.documentElement.appendChild(tag);
    }, label)
    .catch(() => {});
}

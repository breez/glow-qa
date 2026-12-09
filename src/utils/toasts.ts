import type { GlowApp } from '../pages/GlowApp';

/**
 * What the app says while it claims a deposit, recorded as it is said.
 *
 * Toasts carry no test id and dismiss themselves, so they are recorded as they
 * appear.
 *
 * Polling the rendered text, not a MutationObserver on added nodes: React
 * inserts the toast container empty and fills it afterwards, so watching
 * additions caught a blank node and reported that nothing was ever said.
 *
 * Installed for every later load of the page, and on the page already open,
 * so a wallet that is on screen before the deposit lands is covered too.
 */
export async function recordToasts(glow: GlowApp): Promise<void> {
  const install = () => {
    const w = window as unknown as { __toasts?: string[]; __toastTimer?: number };
    if (w.__toastTimer) return;
    w.__toasts = [];
    const seen = new Set<string>();
    const PHRASES = /(Claimed Successfully|Claim Submitted|Claim Failed|Failed to Claim|could not be claimed|deposits were claimed|Funds will arrive)/i;
    w.__toastTimer = window.setInterval(() => {
      const text = document.body?.innerText ?? '';
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.length > 200 || !PHRASES.test(trimmed)) continue;
        if (seen.has(trimmed)) continue;
        seen.add(trimmed);
        w.__toasts!.push(trimmed);
      }
    }, 250);
  };
  await glow.page.addInitScript(install);
  await glow.page.evaluate(install).catch(() => {});
}

export const toastsSeen = (glow: GlowApp): Promise<string[]> =>
  glow.page.evaluate(() => (window as unknown as { __toasts?: string[] }).__toasts ?? []);

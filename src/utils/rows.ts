import type { GlowApp } from '../pages/GlowApp';

/**
 * Every state the payment list passes through, noted as it happens.
 *
 * Some states last only seconds: a payment still pending (the pulsing dot
 * beside its title), a confirmed deposit being claimed (the "Processing"
 * chip). A test waiting on something else would look too late, so the page
 * notes each row's text, and whether it was pending, every quarter second;
 * the test then asks whether the state was ever seen.
 *
 * Installed for every later load of the page and on the page already open.
 * A reload starts the notes afresh.
 */
export async function watchRows(glow: GlowApp): Promise<void> {
  const install = () => {
    const w = window as unknown as { __rows?: Set<string>; __rowsTimer?: number };
    if (w.__rowsTimer) return;
    w.__rows = new Set();
    w.__rowsTimer = window.setInterval(() => {
      document.querySelectorAll('[data-testid="transaction-item"]').forEach((row) => {
        const text = (row as HTMLElement).innerText.replace(/\s+/g, ' ').trim();
        // Glow's pending mark: the small pulsing dot beside the title.
        const pending = row.querySelector('.bg-spark-warning.animate-pulse') !== null;
        w.__rows!.add(JSON.stringify({ text, pending }));
      });
    }, 250);
  };
  await glow.page.addInitScript(install);
  await glow.page.evaluate(install).catch(() => {});
}

export interface SeenRow {
  text: string;
  pending: boolean;
}

/** The rows seen since `watchRows`, each state once. */
export async function rowsSeen(glow: GlowApp): Promise<SeenRow[]> {
  const raw = await glow.page.evaluate(() => [...((window as unknown as { __rows?: Set<string> }).__rows ?? [])]);
  return raw.map((r) => JSON.parse(r) as SeenRow);
}

import { request, type Page, type Route } from '@playwright/test';

/**
 * Cash App refuses some countries, Bulgaria among them ("Cash App is not
 * available in your region"), so from there every $cashtag fails before Glow
 * can show anything. In the third cycle, when GLOW_CASHAPP_SSH_HOST is set,
 * `run.mjs third` opens an SSH tunnel through that server (the tester's is in
 * Finland) and names it in GLOW_FINLAND_SOCKS. Then the page's requests to
 * Cash App, and only those, are made through the tunnel, and Cash App's answer
 * is handed to the page unchanged. Without it, nothing changes.
 *
 * The wallets' browsers are shared between tests, so a proxy on the browser
 * itself would send every test through the tunnel, not just these.
 */
const CASH_APP = /^https:\/\/([a-z0-9-]+\.)*cash\.app\//;
const DROPPED = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

/** Sends `page`'s Cash App requests through the tunnel when it is up. Returns the undo. */
export async function cashAppViaFinland(page: Page): Promise<() => Promise<void>> {
  const socks = process.env.GLOW_FINLAND_SOCKS;
  if (!socks) return async () => {};
  const finland = await request.newContext({ proxy: { server: `socks5://${socks}` } });
  const handler = async (route: Route) => {
    const asked = route.request();
    try {
      const answer = await finland.fetch(asked.url(), {
        method: asked.method(),
        headers: asked.headers(),
        data: asked.postDataBuffer() ?? undefined,
        timeout: 30_000,
      });
      const headers = Object.fromEntries(Object.entries(answer.headers()).filter(([name]) => !DROPPED.has(name)));
      await route.fulfill({ status: answer.status(), headers, body: await answer.body() });
    } catch {
      await route.abort('failed').catch(() => {});
    }
  };
  await page.route(CASH_APP, handler);
  return async () => {
    await page.unroute(CASH_APP, handler).catch(() => {});
    await finland.dispose();
  };
}

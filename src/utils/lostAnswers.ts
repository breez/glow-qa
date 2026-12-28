import type { Page } from '@playwright/test';

/** Spark's three operators, the same on every network (spark-wallet's config.rs). */
export const SPARK_OPERATORS = ['0.spark.lightspark.com', 'spark-operator.breez.technology', '2.spark.flashnet.xyz'];

/**
 * Cut the page off from Spark's operators, as when they are down: every request
 * to them is refused inside the browser. Returns the undo.
 */
export async function blockOperators(page: Page): Promise<() => Promise<void>> {
  const patterns = SPARK_OPERATORS.map((host) => `https://${host}/**`);
  for (const pattern of patterns) await page.route(pattern, (route) => route.abort('connectionrefused'));
  return async () => {
    for (const pattern of patterns) await page.unroute(pattern);
  };
}

/**
 * Lose the answer to a Lightning send for real: the request that asks the
 * service to pay reaches it, its answer is dropped, and from then on neither
 * the service nor the operators can be reached, so Glow can't look the send up.
 * Returns whether the request went out, and the undo.
 */
export async function loseSendAnswer(page: Page): Promise<{ taken: () => boolean; undo: () => Promise<void> }> {
  let taken = false;
  const service = 'https://api.lightspark.com/**';
  const operators = SPARK_OPERATORS.map((host) => `https://${host}/**`);
  await page.route(service, async (route) => {
    if (taken) return route.abort('connectionrefused');
    if (!route.request().postData()?.includes('"RequestLightningSend"')) return route.continue();
    taken = true;
    await route.fetch().catch(() => {});
    return route.abort('connectionrefused');
  });
  for (const pattern of operators) await page.route(pattern, (route) => (taken ? route.abort('connectionrefused') : route.continue()));
  return {
    taken: () => taken,
    undo: async () => {
      for (const pattern of [service, ...operators]) await page.unroute(pattern);
    },
  };
}

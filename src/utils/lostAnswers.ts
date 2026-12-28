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

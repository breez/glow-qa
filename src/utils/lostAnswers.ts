import type { Page } from '@playwright/test';

/** Spark's three operators, the same on every network (spark-wallet's config.rs). */
export const SPARK_OPERATORS = ['0.spark.lightspark.com', 'spark-operator.breez.technology', '2.spark.flashnet.xyz'];

/**
 * Cut the page off from Spark in the middle of the next Lightning send, inside
 * the browser. Everything works until the send's own request, however the
 * wallet's coins are split; from then on nothing reaches Spark, so Glow can't
 * look the send up. The request is refused before it leaves: nothing is paid.
 *
 * Returns whether the cut came, and the undo.
 */
export async function cutOffDuringSend(page: Page): Promise<{ happened: () => boolean; undo: () => Promise<void> }> {
  let cut = false;
  const patterns = [...SPARK_OPERATORS, 'api.lightspark.com'].map((host) => `https://${host}/**`);
  for (const pattern of patterns) {
    await page.route(pattern, (route) => {
      if (route.request().url().includes('/initiate_preimage_swap')) cut = true;
      return cut ? route.abort('connectionrefused') : route.continue();
    });
  }
  return {
    happened: () => cut,
    undo: async () => {
      for (const pattern of patterns) await page.unroute(pattern);
    },
  };
}

import type { Page } from '@playwright/test';

/** Spark's three operators, the same on every network (spark-wallet's config.rs). */
export const SPARK_OPERATORS = ['0.spark.lightspark.com', 'spark-operator.breez.technology', '2.spark.flashnet.xyz'];

/**
 * Cut the page off from Spark in the middle of the next Lightning send, inside
 * the browser. Everything works until the send's own request, however the
 * wallet's coins are split; from then on nothing reaches Spark, so Glow can't
 * look the send up. The request is refused before it leaves: nothing is paid.
 * With `delivered`, the payment does go out and only its answer is dropped.
 *
 * Returns whether the cut came, and the undo.
 */
export async function cutOffDuringSend(page: Page, { delivered = false } = {}): Promise<{ happened: () => boolean; undo: () => Promise<void> }> {
  let cut = false;
  const patterns = [...SPARK_OPERATORS, 'api.lightspark.com'].map((host) => `https://${host}/**`);
  for (const pattern of patterns) {
    await page.route(pattern, async (route) => {
      const request = route.request();
      // The operators set the money aside, then the service is asked to pay.
      const sends = delivered ? !!request.postData()?.includes('"RequestLightningSend"') : request.url().includes('/initiate_preimage_swap');
      if (sends && !cut) {
        cut = true;
        if (delivered) await route.fetch();
      }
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

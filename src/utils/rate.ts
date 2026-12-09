/**
 * Sats per US dollar from a public exchange, for checking figures Glow works
 * out from the dollar rate (the receive presets, B12). Null when no exchange
 * answers: the test then checks only what it can without a rate, and says so.
 */
export async function satsPerUsd(): Promise<number | null> {
  const sources: Array<[string, (body: unknown) => unknown]> = [
    ['https://api.kraken.com/0/public/Ticker?pair=XBTUSD', (body) => dig(body, 'result', 'XXBTZUSD', 'c', 0)],
    ['https://api.coinbase.com/v2/prices/BTC-USD/spot', (body) => dig(body, 'data', 'amount')],
  ];
  for (const [url, read] of sources) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) continue;
      const usdPerBtc = Number(read(await response.json()));
      if (usdPerBtc > 0) return 100_000_000 / usdPerBtc;
    } catch {
      // Unreachable or malformed: try the next exchange.
    }
  }
  return null;
}

function dig(value: unknown, ...keys: Array<string | number>): unknown {
  return keys.reduce<unknown>(
    (at, key) => (at && typeof at === 'object' ? (at as Record<string | number, unknown>)[key] : undefined),
    value,
  );
}

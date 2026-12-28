import type { Browser, BrowserContext, BrowserContextOptions, Route } from '@playwright/test';

/**
 * Glow's own chain lookups on regtest: fee rates, the exit fee address, the
 * height of the chain, and sending the exit's transactions.
 *
 * The deployed build points them at a chain service on the user's own machine
 * (http://localhost:3002 and :8999), which its own security rules then refuse
 * to reach, so on glow-app.co a regtest exit cannot get past choosing a fee.
 * The exit flows open their wallet with those rules relaxed and send the
 * lookups to Spark's public regtest explorer instead, the one the Breez SDK
 * itself uses on regtest. Nothing else about the app changes.
 *
 * The SDK follows a running exit by asking, of each output on the exit's path,
 * whether it is spent and by what (`/tx/:txid/outspend/:vout`). Spark's regtest
 * explorer has no such lookup, so a regtest exit never sees its first step
 * confirm and stops there; mainnet's explorers have it. Those exit wallets
 * have that one lookup answered here, from lookups the explorer does have.
 *
 * Only the exit's own wallets are opened this way. Every other test keeps
 * Glow's security rules as they are: H21 checks that no screen breaks them.
 */
export const REGTEST_EXPLORER = 'https://regtest-mempool.us-west-2.sparkinfra.net/api';
// Public: the Breez SDK's own default for regtest (breez/spark-sdk, sdk_builder.rs).
const AUTH = 'Basic ' + Buffer.from('spark-sdk:mCMk1JqlBNtetUNy').toString('base64');
const LOCAL_CHAIN = ['http://localhost:3002/**', 'http://localhost:8999/api/**'];
const OUTSPEND = /\/tx\/([0-9a-f]{64})\/outspend\/(\d+)$/;

/** Spark's regtest mines a block about every 31 seconds. */
const BLOCK_SECONDS = 31;

export async function openChainContext(
  browser: Browser,
  options: BrowserContextOptions = {}
): Promise<BrowserContext> {
  const context = await browser.newContext({ ...options, bypassCSP: true });
  for (const local of LOCAL_CHAIN) {
    await context.route(local, async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/api/, '') + url.search;
      // Glow's own outspend lookups come this way too, and the explorer lacks them.
      const [, txid, vout] = url.pathname.match(OUTSPEND) ?? [];
      const answer = txid ? await outspend(txid, Number(vout)).catch(() => BUSY) : null;
      if (answer === BUSY) return refuse(route);
      if (answer) return route.fulfill({ json: answer, headers: { 'access-control-allow-origin': '*' } });
      const response = await route
        .fetch({ url: REGTEST_EXPLORER + path, headers: { ...route.request().headers(), authorization: AUTH } })
        .catch(() => null);
      if (!response) return route.abort();
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    });
  }
  await context.route(`${REGTEST_EXPLORER}/tx/*/outspend/*`, async (route) => {
    const [, txid, vout] = new URL(route.request().url()).pathname.match(OUTSPEND) ?? [];
    const answer = txid ? await outspend(txid, Number(vout)).catch(() => BUSY) : null;
    if (answer === BUSY) return refuse(route);
    if (!answer) return route.continue();
    await route.fulfill({
      json: answer,
      headers: { 'access-control-allow-origin': route.request().headers()['origin'] ?? '*' },
    });
  });
  return context;
}

/** The explorer could not say whether an output is spent. */
const BUSY = Symbol('busy');

/**
 * As a chain service that is down answers. A 502: the SDK neither retries it
 * nor reads it as "unspent", which a 404 would be.
 */
const refuse = (route: Route) =>
  route.fulfill({
    status: 502,
    body: 'refused by the test',
    headers: { 'access-control-allow-origin': route.request().headers()['origin'] ?? '*' },
  });

/**
 * Every lookup of whether an output is spent refused, whichever chain service
 * asks (the SDK's and Glow's own). Registered last, so it wins over the answers above. Returns what
 * lifts it.
 */
export async function refuseOutspends(context: BrowserContext): Promise<() => Promise<void>> {
  const outspend = (url: URL) => OUTSPEND.test(url.pathname);
  await context.route(outspend, refuse);
  return () => context.unroute(outspend, refuse);
}

type ExplorerTx = {
  txid: string;
  status: { confirmed: boolean };
  vin: { txid: string; vout: number }[];
  vout: { scriptpubkey_address?: string }[];
};

/** Requests of our own to the explorer at any one time: it turns callers away (429) past some number. */
const AT_ONCE = 6;
let asking = 0;
const line: (() => void)[] = [];

/**
 * The explorer's answer, null only when it says "not found". When it is busy or
 * out of reach it is asked again, up to five times, and then this throws:
 * reading that as "not found" once told Glow that a spent fee coin was unspent,
 * and it rebuilt an exit that could never carry on (2026-12-28).
 */
async function ask(path: string): Promise<Response | null> {
  if (asking >= AT_ONCE) await new Promise<void>((resolve) => line.push(resolve));
  else asking += 1;
  try {
    let why = '';
    for (const wait of [1_000, 3_000, 6_000, 12_000, 0]) {
      const response = await fetch(REGTEST_EXPLORER + path, {
        headers: { authorization: AUTH },
        signal: AbortSignal.timeout(20_000),
      }).catch((error: Error) => error);
      if (response instanceof Response) {
        if (response.ok) return response;
        if (response.status === 404) return null;
        why = `answered ${response.status}`;
      } else {
        why = `did not answer (${response.message})`;
      }
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    throw new Error(`Spark's regtest explorer ${why} for ${path}`);
  } finally {
    const next = line.shift();
    if (next) next();
    else asking -= 1;
  }
}

async function lookup<T>(path: string): Promise<T | null> {
  const response = await ask(path);
  return response ? ((await response.json()) as T) : null;
}

/**
 * An output's spend as Esplora gives it: unspent, or the transaction and input
 * that spend it and that transaction's status. Null when it cannot be worked
 * out, which leaves the SDK's own lookup to go ahead and fail as before. A
 * spend in a block is remembered, so a long exit asks for each only once.
 */
const spends = new Map<string, object>();
async function outspend(txid: string, vout: number): Promise<object | null> {
  const known = spends.get(`${txid}:${vout}`);
  if (known) return known;
  const tx = await lookup<ExplorerTx>(`/tx/${txid}`);
  // Esplora calls an output of a transaction it does not know unspent.
  if (!tx) return { spent: false };
  const address = tx.vout[vout]?.scriptpubkey_address;
  const spent = await lookup<{ spent: boolean }[]>(`/tx/${txid}/outspends`);
  if (!spent?.[vout]) return null;
  if (!spent[vout]!.spent) return { spent: false };
  if (!address) return null;

  // The spender is among the address's transactions, newest first: those
  // waiting for a block, then confirmed ones, 25 at a time.
  let page = await lookup<ExplorerTx[]>(`/address/${address}/txs`);
  for (let pages = 0; page?.length && pages < 20; pages++) {
    for (const spender of page) {
      const vin = spender.vin.findIndex((input) => input.txid === txid && input.vout === vout);
      if (vin < 0) continue;
      const answer = { spent: true, txid: spender.txid, vin, status: spender.status };
      if (spender.status.confirmed) spends.set(`${txid}:${vout}`, answer);
      return answer;
    }
    const last = page.filter((t) => t.status.confirmed).at(-1);
    if (!last) return null;
    page = await lookup<ExplorerTx[]>(`/address/${address}/txs/chain/${last.txid}`);
  }
  return null;
}

/** Reads the regtest chain directly, to check what Glow says about it. */
async function explorer(path: string): Promise<Response> {
  const response = await ask(path);
  if (!response) throw new Error(`Spark's regtest explorer answered 404 for ${path}`);
  return response;
}

export async function tipHeight(): Promise<number> {
  return Number(await (await explorer('/blocks/tip/height')).text());
}

/** False for a transaction the chain has not seen or not yet confirmed. Throws when the explorer cannot say. */
export async function isConfirmed(txid: string): Promise<boolean> {
  return (await lookup<{ confirmed?: boolean }>(`/tx/${txid}/status`))?.confirmed === true;
}

/** What a confirmed transaction paid to an address, or null if it is not confirmed. */
export async function paidTo(txid: string, address: string): Promise<number | null> {
  try {
    const tx = (await (await explorer(`/tx/${txid}`)).json()) as {
      status: { confirmed: boolean };
      vout: { scriptpubkey_address?: string; value: number }[];
    };
    if (!tx.status.confirmed) return null;
    return tx.vout.filter((out) => out.scriptpubkey_address === address).reduce((sum, out) => sum + out.value, 0);
  } catch {
    return null;
  }
}

/** Seconds between recent blocks, on average. */
export async function blockSeconds(): Promise<number> {
  try {
    const blocks = (await (await explorer('/blocks')).json()) as { timestamp: number }[];
    if (blocks.length < 2) return BLOCK_SECONDS;
    const span = blocks[0]!.timestamp - blocks[blocks.length - 1]!.timestamp;
    return Math.max(1, span / (blocks.length - 1));
  } catch {
    return BLOCK_SECONDS;
  }
}

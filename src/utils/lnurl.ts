import type { Page } from '@playwright/test';

/**
 * The raw LNURL a Lightning address stands for (LUD-16, LUD-01): its
 * well-known pay URL, bech32-encoded under "lnurl". On mainnet C21 types
 * wallet B's, so the string is one of ours rather than a stranger's.
 */
export function lnurlFor(lightningAddress: string): string {
  const [user, domain] = lightningAddress.trim().toLowerCase().split('@');
  if (!user || !domain) throw new Error(`Not a Lightning address: ${lightningAddress}`);
  return lnurlOf(`https://${domain}/.well-known/lnurlp/${user}`);
}

/** Any URL as an LNURL, the way services print it under a QR code. */
export function lnurlOf(url: string): string {
  return bech32('lnurl', [...new TextEncoder().encode(url)]).toUpperCase();
}

/**
 * An invoice for `sats` from a Lightning address, asked of its service the
 * way a payer's wallet does. Nothing pays it: B27 only shows it to LNbits to
 * learn what LNbits would hold back for such a payout.
 */
export async function invoiceFromAddress(address: string, sats: number): Promise<string> {
  const [user, domain] = address.trim().toLowerCase().split('@');
  if (!user || !domain) throw new Error(`Not a Lightning address: ${address}`);
  const lookup = await fetch(`https://${domain}/.well-known/lnurlp/${user}`, { signal: AbortSignal.timeout(30_000) });
  const { callback } = (await lookup.json()) as { callback: string };
  const url = new URL(callback);
  url.searchParams.set('amount', String(sats * 1000));
  const answer = (await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).json()) as { pr?: string; reason?: string };
  if (!answer.pr) throw new Error(`${address} gave no invoice for ${sats} sats: ${answer.reason ?? 'no reason given'}`);
  return answer.pr;
}

/**
 * A withdraw link that exists only inside the browser, for what a real service
 * cannot be made to do: offer a range no whole sat fits (B25), or accept the
 * invoice and then never pay it (B26). example.com is reserved, so nothing
 * outside the browser ever answers.
 */
const PLAYED_WITHDRAW = 'https://withdraw.example.com/glow-qa';

/**
 * Answer a withdraw link's lookup inside the browser, offering `minMsat` to
 * `maxMsat`. Its callback takes the wallet's invoice and says OK, then never
 * pays it. Returns the link and the undo: a borrowed wallet's page outlives
 * the test.
 */
export async function playWithdrawLink(
  page: Page,
  { minMsat, maxMsat }: { minMsat: number; maxMsat: number },
): Promise<{ link: string; undo: () => Promise<void> }> {
  const pattern = `${new URL(PLAYED_WITHDRAW).origin}/**`;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': '*',
  };

  await page.route(pattern, (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    if (path === new URL(PLAYED_WITHDRAW).pathname) {
      return route.fulfill({
        headers: cors,
        json: {
          tag: 'withdrawRequest',
          callback: `${PLAYED_WITHDRAW}/callback`,
          k1: 'glow-qa-played',
          minWithdrawable: minMsat,
          maxWithdrawable: maxMsat,
          defaultDescription: 'Glow QA played service',
        },
      });
    }
    // The callback: the invoice is taken, and never paid.
    return route.fulfill({ headers: cors, json: { status: 'OK' } });
  });
  return { link: lnurlOf(PLAYED_WITHDRAW), undo: () => page.unroute(pattern) };
}

/**
 * A Lightning address that exists only inside the browser. example.com is
 * reserved, so if the played service ever failed to answer, the lookup would
 * reach nobody's wallet.
 */
export const PLAYED_LIGHTNING_ADDRESS = 'played@lnurl.example.com';

/** How a played Lightning address answers once an amount is chosen. */
export type PlayedPayment =
  /** Turns it down: the address is looked up and never paid (the default). */
  | 'refuse'
  /** Answers with an error of its own, as a service that is down does. */
  | { error: string }
  /** Answers with something that is not an answer at all. */
  | 'broken'
  /** Hands back this invoice, whatever amount was asked for, with a message for once it is paid. */
  | { invoice: string; successMessage?: string };

/**
 * Answer a Lightning address's lookup inside the browser, as a service taking
 * `minSats` to `maxSats` would (the tester approved a played service, 2026-10-14).
 * By default the callback that would issue an invoice is refused, so it can
 * be looked up and never paid; `payment` makes it answer otherwise. Returns
 * the undo: a borrowed wallet's page outlives the test.
 */
export async function playLightningAddress(
  page: Page,
  address: string,
  {
    minSats,
    maxSats,
    commentAllowed = 0,
    payment = 'refuse',
    identifier = address,
  }: {
    minSats: number;
    maxSats: number;
    commentAllowed?: number;
    payment?: PlayedPayment;
    /** The address the service's metadata names as its own (the default: the one played). */
    identifier?: string;
  },
): Promise<() => Promise<void>> {
  const [user, domain] = address.split('@');
  if (!user || !domain) throw new Error(`Not a Lightning address: ${address}`);
  const pattern = `https://${domain}/**`;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': '*',
  };
  const callback = `/lnurlp/${user}/callback`;

  await page.route(pattern, (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    if (path === callback && payment !== 'refuse') {
      if (payment === 'broken') return route.fulfill({ headers: cors, contentType: 'text/html', body: '<html>Not a Lightning service</html>' });
      if ('error' in payment) return route.fulfill({ headers: cors, json: { status: 'ERROR', reason: payment.error } });
      const { invoice: pr, successMessage: message } = payment;
      return route.fulfill({ headers: cors, json: { pr, routes: [], ...(message && { successAction: { tag: 'aes', description: 'Here is your voucher code', ciphertext: Buffer.alloc(32, 7).toString('base64'), iv: Buffer.alloc(16, 9).toString('base64') } }) } });
    }
    if (path !== `/.well-known/lnurlp/${user}`) {
      return route.fulfill({ status: 404, headers: cors, json: { status: 'ERROR', reason: 'Played service: never paid.' } });
    }
    return route.fulfill({
      headers: cors,
      json: {
        tag: 'payRequest',
        callback: `https://${domain}${callback}`,
        minSendable: minSats * 1000,
        maxSendable: maxSats * 1000,
        metadata: JSON.stringify([
          ['text/plain', 'Glow QA played service'],
          ['text/identifier', identifier],
        ]),
        commentAllowed,
      },
    });
  });
  return () => page.unroute(pattern);
}

/**
 * A site that signs people in with their Lightning wallet, played inside the
 * browser (example.com is reserved, so nothing outside ever answers). Its
 * login code is a fresh one each time; `answer` is what the site says once
 * the wallet signs. Returns the code, the undo, and how many times the
 * wallet called the site back.
 */
export async function playLoginSite(
  page: Page,
  answer: 'OK' | { error: string },
  { domain = 'login.example.com' }: { domain?: string } = {},
): Promise<{ code: string; domain: string; calls: () => number; undo: () => Promise<void> }> {
  const k1 = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const pattern = `https://${domain}/**`;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': '*',
  };
  let calls = 0;

  await page.route(pattern, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls += 1;
    return route.fulfill({
      headers: cors,
      json: answer === 'OK' ? { status: 'OK' } : { status: 'ERROR', reason: answer.error },
    });
  });
  return {
    code: lnurlOf(`https://${domain}/glow-qa?tag=login&k1=${k1}&action=login`),
    domain,
    calls: () => calls,
    undo: () => page.unroute(pattern),
  };
}

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i]!;
  }
  return chk;
}

function expandPrefix(prefix: string): number[] {
  const codes = [...prefix].map((c) => c.charCodeAt(0));
  return [...codes.map((c) => c >>> 5), 0, ...codes.map((c) => c & 31)];
}

/** Regroup 8-bit bytes as 5-bit words, padding the last. */
function toWords(bytes: number[]): number[] {
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >>> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  return words;
}

/** Plain bech32 without the 90-character limit, which LNURL ignores. */
function bech32(prefix: string, bytes: number[]): string {
  const words = toWords(bytes);
  const mod = polymod([...expandPrefix(prefix), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >>> (5 * (5 - i))) & 31);
  return `${prefix}1${[...words, ...checksum].map((w) => CHARSET[w]).join('')}`;
}

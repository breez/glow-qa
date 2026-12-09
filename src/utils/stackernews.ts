import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { lnurlOf } from './lnurl';

/**
 * Stacker News (stacker.news), a site that signs people in with their
 * Lightning wallet: it shows a login code (LNURL-auth) and the wallet signs
 * it. One public request hands out a fresh code, with no account or browser,
 * so C31 starts from a real site's code (2026-10-18).
 *
 * Nothing is ever signed: C31 takes the code's key out first, and Glow refuses
 * the broken code on reading it, without contacting the site.
 */

const API = 'https://stacker.news/api/graphql';
const NOTES = 'artifacts/stackernews.json';

/** A fresh login code, `lnurl1…`; null when Stacker News does not answer. */
export async function freshLoginCode(): Promise<string | null> {
  try {
    const response = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'mutation { createAuth { k1 encodedUrl } }' }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await response.json()) as { data?: { createAuth?: { encodedUrl?: string } } };
    return body.data?.createAuth?.encodedUrl ?? null;
  } catch {
    return null;
  }
}

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

/** The address inside an LNURL. The checksum is not checked: the code is the site's own. */
export function lnurlUrl(lnurl: string): string {
  const lower = lnurl.toLowerCase();
  const words = [...lower.slice(lower.lastIndexOf('1') + 1, -6)].map((c) => CHARSET.indexOf(c));
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const word of words) {
    acc = (acc << 5) | word;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** The same login code with its key (`k1`) taken out, as an LNURL again. */
export function withoutKey(lnurl: string): string {
  const url = new URL(lnurlUrl(lnurl));
  url.searchParams.delete('k1');
  return lnurlOf(url.toString());
}

/** Record, for the report, that a test found Stacker News down. */
export async function noteStackerNewsDown(testId: string): Promise<void> {
  const notes = (await readFile(NOTES, 'utf8').then(JSON.parse).catch(() => ({}))) as { down?: string[] };
  await mkdir('artifacts', { recursive: true });
  await writeFile(NOTES, JSON.stringify({ down: [...new Set([...(notes.down ?? []), testId])] }, null, 2));
}

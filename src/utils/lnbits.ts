import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

/**
 * LNbits' public demo server: the withdraw links B24, B26 and B27 open (the tester,
 * 2026-10-15). It runs on real Bitcoin, anyone may open a wallet there, and it
 * is wiped once a month ("Nuked monthly. Do not keep funds here").
 *
 * Two wallets, each opened once and kept in `.qa-lnbits.json`:
 *
 * - **empty** is never paid into. Its links are looked up (B24) and refused
 *   (B26): with nothing in it, LNbits answers "Insufficient balance".
 * - **funded** is the one place outside A, B and the tester's own that wallet A may
 *   pay, for B27 alone, and never more than `LNBITS_CAP_SATS` in a run. A
 *   withdraws it back: 4 sats in Chrome, then all it can pay out in Safari.
 *   The wallet is kept between runs, so a run that breaks after paying in
 *   leaves the sats for the next one.
 *
 * The demo holds back 20 sats on every payout for routing fees, plus a 5%
 * service fee (2026-10-15), so about 20 sats always stay in the funded wallet.
 * The tester accepted losing them at the monthly wipe.
 *
 * If the server cannot be reached the tests that need it skip, and the run's
 * report says so (`artifacts/lnbits.json`).
 */
export const LNBITS_URL = 'https://demo.lnbits.com';
export const LNBITS_HOST = new URL(LNBITS_URL).host;

/** The most wallet A may pay into LNbits in one run (2026-10-15). */
export const LNBITS_CAP_SATS = 30;

/** B27's first withdrawal, in Chrome (2026-10-15). */
export const LNBITS_FIRST_WITHDRAWAL = 4;

export const LNBITS_DOWN = `The LNbits demo server (${LNBITS_HOST}) could not be reached; the run's report lists this.`;

const FILE = '.qa-lnbits.json';
/** What A paid into LNbits this run. `artifacts` is cleared when a run starts. */
const SENT = 'artifacts/lnbits-sent.json';
/** What the report says about LNbits. */
const NOTES = 'artifacts/lnbits.json';

type Kind = 'funded' | 'empty';

interface Stored {
  username: string;
  password: string;
  walletId: string;
  adminkey: string;
  inkey: string;
  createdAt: string;
}

interface Notes {
  /** Tests that could not reach the server. */
  down?: string[];
  /** Wallets that had been wiped and were opened afresh. */
  wiped?: Kind[];
  /** What the funded wallet held when last read, in sats. */
  fundedSats?: number;
}

async function api<T>(
  path: string,
  { method = 'GET', key, token, body }: { method?: string; key?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: T }> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key) headers['x-api-key'] = key;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(LNBITS_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, json: json as T };
}

async function ok<T>(path: string, options: Parameters<typeof api>[1], what: string): Promise<T> {
  const { status, json } = await api<T>(path, options);
  if (status < 200 || status > 299) throw new Error(`LNbits: ${what} failed (${status}): ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

/** Whether the demo server answers at all. */
export async function lnbitsUp(): Promise<boolean> {
  try {
    return (await api('/api/v1/health')).status === 200;
  } catch {
    return false;
  }
}

async function readAll(): Promise<Partial<Record<Kind, Stored>>> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** One of the suite's two LNbits wallets: the stored one, or a new one if the demo was wiped. */
export async function lnbitsWallet(kind: Kind): Promise<LnbitsWallet> {
  const stored = (await readAll())[kind];
  if (stored) {
    const { status } = await api('/api/v1/wallet', { key: stored.inkey });
    if (status === 200) return new LnbitsWallet(stored);
    await note((n) => ({ ...n, wiped: [...new Set([...(n.wiped ?? []), kind])] }));
  }

  const username = `glowqa${kind}${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('base64url');
  const { access_token: token } = await ok<{ access_token: string }>(
    '/api/v1/auth/register',
    { method: 'POST', body: { username, password, password_repeat: password } },
    'opening an account'
  );
  const [wallet] = await ok<{ id: string; adminkey: string; inkey: string }[]>('/api/v1/wallets', { token }, 'reading the wallet');
  if (!wallet) throw new Error('LNbits: a new account came with no wallet');
  await ok('/api/v1/extension/withdraw/enable', { method: 'PUT', token }, 'switching on withdraw links');

  const fresh: Stored = {
    username,
    password,
    walletId: wallet.id,
    adminkey: wallet.adminkey,
    inkey: wallet.inkey,
    createdAt: new Date().toISOString(),
  };
  const all = await readAll();
  all[kind] = fresh;
  await writeFile(FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  return new LnbitsWallet(fresh);
}

export class LnbitsWallet {
  constructor(private readonly stored: Stored) {}

  /** What the wallet holds, in millisats. */
  async balanceMsat(): Promise<number> {
    const { balance } = await ok<{ balance: number }>('/api/v1/wallet', { key: this.stored.inkey }, 'reading the balance');
    return balance;
  }

  /** An invoice that pays into this wallet. */
  async invoice(sats: number, memo: string): Promise<string> {
    const { bolt11 } = await ok<{ bolt11: string }>(
      '/api/v1/payments',
      { method: 'POST', key: this.stored.inkey, body: { out: false, amount: sats, memo } },
      'making an invoice'
    );
    return bolt11;
  }

  /** A single-use withdraw link for `minSats` to `maxSats`, as the LNURL a user would scan. */
  async withdrawLink({ title, minSats, maxSats }: { title: string; minSats: number; maxSats: number }): Promise<{ id: string; lnurl: string }> {
    const { id, lnurl } = await ok<{ id: string; lnurl: string }>(
      '/withdraw/api/v1/links',
      {
        method: 'POST',
        key: this.stored.adminkey,
        body: { title, min_withdrawable: minSats, max_withdrawable: maxSats, uses: 1, wait_time: 1, is_unique: false },
      },
      'making a withdraw link'
    );
    return { id, lnurl };
  }

  /**
   * What LNbits says became of a withdraw link's payment, for a failure's
   * message. LNbits tells the payer's wallet OK while the payment can still be
   * on its way, so only this says whether it went through.
   */
  async withdrawalStatus(linkId: string): Promise<string> {
    try {
      const key = this.stored.inkey;
      const payments = await ok<{ payment_hash: string; amount: number; extra?: { withdrawal_link_id?: string } }[]>(
        '/api/v1/payments?limit=20',
        { key },
        'listing the payments'
      );
      // The list holds what is paid or on its way, never what failed.
      const out = payments.find((p) => p.amount < 0 && p.extra?.withdrawal_link_id === linkId);
      if (!out) return 'LNbits says its payment failed or was never made';
      // Reading one payment has LNbits check it again.
      const { paid, status } = await ok<{ paid: boolean; status?: string }>(
        `/api/v1/payments/${out.payment_hash}`,
        { key },
        'reading the payment'
      );
      if (paid) return 'LNbits says it paid';
      return status === 'failed' ? 'LNbits says its payment failed' : 'LNbits says its payment is still on its way';
    } catch {
      return 'LNbits could not be asked whether it paid';
    }
  }

  /** What LNbits holds back to pay `invoice`, fees and service fee together, in millisats. */
  async reserveMsat(invoice: string): Promise<number> {
    const { fee_reserve } = await ok<{ fee_reserve: number }>(
      `/api/v1/payments/fee-reserve?invoice=${encodeURIComponent(invoice)}`,
      { key: this.stored.inkey },
      'reading the fee reserve'
    );
    return fee_reserve;
  }

  /**
   * The most this wallet can pay out now: the largest amount that, with what
   * LNbits holds back for it, fits in the balance. `invoiceFor` makes an
   * invoice of a given size for LNbits to price; it is never paid.
   */
  async withdrawableSats(invoiceFor: (sats: number) => Promise<string>): Promise<number> {
    const balance = await this.balanceMsat();
    let sats = Math.floor(balance / 1000);
    while (sats >= 1) {
      const reserve = await this.reserveMsat(await invoiceFor(sats));
      if (sats * 1000 + reserve <= balance) return sats;
      // A smaller payout never needs more held back, so this is a safe next guess.
      sats = Math.min(sats - 1, Math.floor((balance - reserve) / 1000));
    }
    return 0;
  }
}

/** What A has paid into LNbits in this run, in sats. */
export async function sentThisRun(): Promise<number> {
  try {
    return JSON.parse(await readFile(SENT, 'utf8')).sats ?? 0;
  } catch {
    return 0;
  }
}

/** Count a payment into LNbits against this run's cap. Called before Confirm. */
export async function recordSent(sats: number): Promise<void> {
  await mkdir('artifacts', { recursive: true });
  await writeFile(SENT, JSON.stringify({ sats: (await sentThisRun()) + sats }));
}

async function readNotes(): Promise<Notes> {
  try {
    return JSON.parse(await readFile(NOTES, 'utf8'));
  } catch {
    return {};
  }
}

async function note(change: (notes: Notes) => Notes): Promise<void> {
  await mkdir('artifacts', { recursive: true });
  await writeFile(NOTES, JSON.stringify(change(await readNotes()), null, 2));
}

/** Record, for the report, that a test found the server down. */
export async function noteDown(testId: string): Promise<void> {
  await note((n) => ({ ...n, down: [...new Set([...(n.down ?? []), testId])] }));
}

/** Record, for the report, what the funded wallet holds now. */
export async function noteFunded(wallet: LnbitsWallet): Promise<number> {
  const sats = Math.floor((await wallet.balanceMsat()) / 1000);
  await note((n) => ({ ...n, fundedSats: sats }));
  return sats;
}

/** B27's wallet if it is still there. Never opens one. */
export async function fundedWalletIfAny(): Promise<LnbitsWallet | null> {
  const stored = (await readAll()).funded;
  if (!stored || !(await lnbitsUp())) return null;
  return (await api('/api/v1/wallet', { key: stored.inkey })).status === 200 ? new LnbitsWallet(stored) : null;
}

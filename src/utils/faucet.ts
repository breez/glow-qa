import { redactPhrase } from './redact';

/**
 * The Spark regtest faucet mints coins into any regtest address on demand.
 * Production-on-regtest hands you a real wallet with an empty balance; this is
 * the only way to put something in it, so every test that spends depends on
 * these credentials being present.
 */

const DEFAULT_FAUCET_URL = 'https://api.lightspark.com/graphql/spark/rc';

const MUTATION = `mutation RequestRegtestFunds($address: String!, $amount_sats: Long!) {
  request_regtest_funds(input: { address: $address, amount_sats: $amount_sats }) {
    transaction_hash
  }
}`;

/** A single deposit is capped; larger balances need repeat funding. */
export const MAX_FUNDING_SATS = 50_000;

export function isFaucetConfigured(): boolean {
  return Boolean(process.env.FAUCET_USERNAME && process.env.FAUCET_PASSWORD);
}

export const FAUCET_MISSING =
  'Needs FAUCET_USERNAME and FAUCET_PASSWORD (see .env.example): the wallet cannot be funded without them.';

export async function fundAddress(address: string, amountSats: number): Promise<string> {
  if (!isFaucetConfigured()) throw new Error(FAUCET_MISSING);
  if (amountSats > MAX_FUNDING_SATS) {
    throw new Error(`Faucet caps a single deposit at ${MAX_FUNDING_SATS} sats, asked for ${amountSats}`);
  }

  const credentials = Buffer.from(
    `${process.env.FAUCET_USERNAME}:${process.env.FAUCET_PASSWORD}`
  ).toString('base64');

  const response = await fetch(process.env.FAUCET_URL || DEFAULT_FAUCET_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${credentials}`,
    },
    body: JSON.stringify({ query: MUTATION, variables: { address, amount_sats: amountSats } }),
  });

  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Faucet returned ${response.status}: ${redactPhrase(body).slice(0, 300)}`);
  }

  const result = JSON.parse(body) as {
    data?: { request_regtest_funds?: { transaction_hash?: string } };
    errors?: { message: string }[];
  };
  if (result.errors?.length) throw new Error(`Faucet refused: ${result.errors[0]?.message}`);

  const hash = result.data?.request_regtest_funds?.transaction_hash;
  if (!hash) throw new Error('Faucet accepted the request but returned no transaction hash');
  return hash;
}

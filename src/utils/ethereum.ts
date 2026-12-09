/**
 * What an Ethereum address holds in USDC or USDT, read from a public node
 * (GLOW_ETH_RPC, else publicnode's). Read only: F30 to F32 check that the
 * dollars they sent to the tester's own address arrived there.
 */
const RPC = process.env.GLOW_ETH_RPC || 'https://ethereum-rpc.publicnode.com';

export const ETHEREUM_TOKENS = {
  USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
} as const;

/** Both have 6 decimals: $1 is 1 000 000. */
export const TOKEN_UNITS_PER_DOLLAR = 1_000_000n;

export async function tokenBalance(token: keyof typeof ETHEREUM_TOKENS, address: string): Promise<bigint> {
  const holder = address.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const response = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      // balanceOf(address)
      params: [{ to: ETHEREUM_TOKENS[token], data: `0x70a08231${holder}` }, 'latest'],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json()) as { result?: string; error?: { message: string } };
  if (!body.result) throw new Error(`Ethereum node: ${body.error?.message ?? response.status}`);
  return BigInt(body.result);
}

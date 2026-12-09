/**
 * Addresses for refusals: typed, never sent to.
 */

/** One character `fromEnd` from the end swapped for another the format allows. */
export function typo(text: string, fromEnd: number): string {
  const i = text.length - fromEnd;
  return `${text.slice(0, i)}${text[i] === 'q' ? 'p' : 'q'}${text.slice(i + 1)}`;
}

/**
 * A valid Bitcoin address of the network the wallet is not on: the bech32
 * standard's own example (BIP 173), on mainnet, and the same key on regtest.
 */
export const OTHER_NETWORK_ADDRESS = {
  mainnet: 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080',
  regtest: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
} as const;

/** What Glow says when it is given that address. */
export const OTHER_NETWORK_MESSAGE = {
  mainnet: 'That is a regtest address. Enter a mainnet Bitcoin address.',
  regtest: 'That is a mainnet address. Enter a regtest Bitcoin address.',
} as const;

/**
 * The nine groups every flow belongs to (2026-10-13). A flow's ID starts
 * with its group's letter: A1, C27, DEV-H27. New flows go into one of these;
 * a tenth group is added only when the tester has asked for it.
 *
 * Group A is the only one whose tests open, create or restore a wallet of
 * their own, or log out. Every other test borrows a wallet already open and
 * returns to its home screen (src/fixtures/shared-wallets.ts).
 */
export const GROUPS = {
  A: 'Getting in and staying signed in',
  B: 'Receiving bitcoin',
  C: 'Sending bitcoin',
  D: 'On-chain deposits and refunds',
  E: 'Stable balance',
  F: 'Cross-chain USDC/USDT',
  G: 'Balance and payment history',
  H: 'Settings, buying bitcoin, error messages',
  I: 'Unilateral exit',
} as const;

/** "C27" or "DEV-H27" to "C. Sending bitcoin"; anything else to itself. */
export function groupOf(id: string): string {
  const letter = id.replace(/^DEV-/, '').match(/^[A-Z]+/)?.[0] as keyof typeof GROUPS | undefined;
  return letter && letter in GROUPS ? `${letter}. ${GROUPS[letter]}` : id;
}

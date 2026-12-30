import { expect } from '@playwright/test';
import type { GlowApp } from '../pages/GlowApp';

/**
 * Money is not created or destroyed.
 *
 * A Lightning payment is atomic: the preimage is revealed and the payment
 * settles, or it is not and nothing happens. There is no third outcome, so a
 * test that accepts "either it went through or it did not" is not checking the
 * thing that matters. What matters is that the two sides agree.
 *
 * After any interruption exactly one of these holds:
 *   the receiver gained the amount, and the sender lost the amount plus a fee
 *   the receiver gained nothing, and the sender lost nothing
 *
 * Anything else is a real defect: a sender short with nothing received is money
 * destroyed, and a receiver paid from a sender still holding the balance is
 * money invented.
 */

export interface Ledger {
  sender: number;
  receiver: number;
}

export async function reading(sender: GlowApp, receiver: GlowApp): Promise<Ledger> {
  return {
    sender: await sender.wallet.balanceSats(),
    receiver: await receiver.wallet.balanceSats(),
  };
}

/** Wait until both balances stop moving, so a payment in flight is not read mid-air. */
export async function settle(
  sender: GlowApp,
  receiver: GlowApp,
  quietMs = 15_000,
  timeoutMs = 180_000
): Promise<Ledger> {
  const deadline = Date.now() + timeoutMs;
  let last = await reading(sender, receiver);
  let stableSince = Date.now();

  while (Date.now() < deadline) {
    await sender.page.waitForTimeout(3_000);
    const now = await reading(sender, receiver);
    if (now.sender === last.sender && now.receiver === last.receiver) {
      if (Date.now() - stableSince >= quietMs) return now;
    } else {
      last = now;
      stableSince = Date.now();
    }
  }
  return last;
}

/** The same rules as below, as a yes or no: the two sides agree. */
function agrees(before: Ledger, after: Ledger, amount: number, maxFee: number): boolean {
  const received = after.receiver - before.receiver;
  const spent = before.sender - after.sender;
  if (received === 0) return spent === 0;
  return received === amount && spent >= received && spent <= received + maxFee;
}

/**
 * Assert the two sides agree, whichever way the payment went.
 *
 * `maxFee` bounds what the sender may lose beyond the amount; a fee larger
 * than the payment itself would be its own defect. `context` is added to the
 * failure message.
 */
export function expectNothingLost(
  before: Ledger,
  after: Ledger,
  amount: number,
  maxFee = amount,
  context = ''
): void {
  const received = after.receiver - before.receiver;
  const spent = before.sender - after.sender;

  if (received === 0) {
    expect(spent, `the payment did not arrive, so nothing may have left the sender${context}`).toBe(0);
    return;
  }

  expect(received, `the receiver was paid an amount nobody sent${context}`).toBe(amount);
  expect(spent, `the sender paid less than arrived, so money was invented${context}`).toBeGreaterThanOrEqual(
    received
  );
  expect(spent, `the sender lost more than the payment plus a plausible fee${context}`).toBeLessThanOrEqual(
    received + maxFee
  );
}

/** The newest payments as the wallet lists them, one line each, for a failure message. */
async function recentPayments(glow: GlowApp, rows = 5): Promise<string> {
  const texts = await glow.wallet.transactions.allInnerTexts().catch(() => [] as string[]);
  return texts.slice(0, rows).map((t) => `  ${t.trim().replace(/\s*\n\s*/g, ' · ')}`).join('\n') || '  (none listed)';
}

/**
 * The same check for a payment that was interrupted, made once its outcome is
 * final. Cut off mid-way, a payment can take minutes to go through or come
 * back: on hosted regtest up to three (2026-11-10), and a 15 s quiet spell
 * once fell after the sender was charged and before anything else moved (C60,
 * 2026-11-10). So the balances must be quiet for a minute, within five; a
 * mismatch is read once more two minutes later (or `recheckAfterMs`) before it
 * counts, and the failure lists both wallets' payments.
 */
export async function expectNothingLostOnceFinal(
  sender: GlowApp,
  receiver: GlowApp,
  before: Ledger,
  amount: number,
  maxFee = amount,
  recheckAfterMs = 120_000
): Promise<void> {
  let after = await settle(sender, receiver, 60_000, 5 * 60_000);
  if (!agrees(before, after, amount, maxFee)) {
    await sender.page.waitForTimeout(recheckAfterMs);
    after = await settle(sender, receiver);
  }
  const lists = agrees(before, after, amount, maxFee)
    ? ''
    : `\nSender's payments, newest first:\n${await recentPayments(sender)}\nReceiver's payments, newest first:\n${await recentPayments(receiver)}`;
  expectNothingLost(before, after, amount, maxFee, lists);
}

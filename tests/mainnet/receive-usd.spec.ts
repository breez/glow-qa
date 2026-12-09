import { test, expect } from '../../src/fixtures/glow';
import { readClipboard } from '../../src/utils/clipboard';

/**
 * Not a check on its own: how the tester pays dollars into wallet A from another
 * chain (`npm run mainnet:receive-usd -- USDT 5`), for F27. A's Receive asks
 * for the dollars, the coin and Ethereum, and shows the deposit address on
 * screen; it is printed whole too, for their own wallet (MetaMask). Then it
 * waits until the money has landed in A and prints how the payment reads.
 *
 * A new address every time (Flashnet gives one per request): never reuse an
 * old one. What lands can differ from the figure shown: the sender sets the
 * amount in their own wallet, and Glow credits what arrives (a technical
 * limit, not a bug; 2026-10-28). Bitcoin deposits are exact.
 */
test('dollars from another chain land in wallet A', async ({ fundedWallet: a }) => {
  test.setTimeout(65 * 60_000);
  const coin = process.env.GLOW_RECEIVE_COIN ?? 'USDT';
  const usd = process.env.GLOW_RECEIVE_USD ?? '5';
  const sheet = () => a.page.locator('[data-sheet-state="open"]').last();

  const before = await a.wallet.balanceSats();
  await a.reopen();
  await a.openReceive();
  await a.receive.usdTab.click();
  await a.receive.usdAmountInput.fill(usd);
  await a.page.getByTestId('cross-chain-receive-continue').click();
  await expect(a.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
  await a.page.getByText(coin, { exact: true }).first().click();
  await sheet().getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(a.page.getByText(`Select Network for ${coin}`)).toBeVisible({ timeout: 60_000 });
  await a.page.getByText('Ethereum', { exact: true }).first().click();
  await sheet().getByRole('button', { name: 'Continue', exact: true }).click();

  const address = a.page.getByTestId('cross-chain-deposit-address');
  await expect(address).toBeVisible({ timeout: 120_000 });
  // The screen shortens the address: its Copy gives it whole.
  await sheet().getByRole('button', { name: /copy/i }).first().click();
  const full = await readClipboard(a.page);
  const asked = (await a.page.getByTestId('cross-chain-deposit-amount').innerText()).trim();
  console.log(`\nSend ${coin} on Ethereum to wallet A's deposit address (about ${asked}):\n\n    ${full}\n`);
  console.log(`Waiting up to an hour for it to land (wallet A holds ${before} sats)...`);

  await expect.poll(() => a.wallet.shownSats(), { timeout: 60 * 60_000, intervals: [15_000] }).toBeGreaterThan(before);
  const after = await a.wallet.balanceSats();
  console.log(`Landed: wallet A ${before} -> ${after} sats (+${after - before}).`);
  await a.closeSheet().catch(() => {});
  await a.openLatestPayment();
  console.log(`The payment reads: ${(await sheet().innerText()).replace(/\s+/g, ' ')}`);
});

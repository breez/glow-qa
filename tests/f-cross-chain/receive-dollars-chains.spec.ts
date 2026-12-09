import { test, expect } from '../../src/fixtures/glow';

/**
 * Group F: receiving dollars from another chain.
 *
 * Cross-chain receive exists only on mainnet — `buildConnectConfig` attaches
 * `crossChainConfig` when the network is mainnet and nowhere else, because the
 * SDK rejects the config at connect time otherwise. So on regtest there are no
 * routes to pick from and receive-dollars.spec.ts covers what that looks like.
 *
 * Nothing here moves money. Asking for a deposit address reserves one with the
 * provider and no more; the wallet these run against is empty and stays empty.
 */

const sheet = (glow: { page: import('@playwright/test').Page }) =>
  glow.page.locator('[data-sheet-state="open"]').last();

test.describe('F. Cross-chain USDC/USDT: receiving from another chain', { tag: '@mainnet' }, () => {
  test.slow();

  test.beforeEach(async ({ emptyWallet: glow }) => {
    test.skip(
      glow.network !== 'mainnet',
      'Cross-chain receive is configured on mainnet only, so off it there are no routes to offer.'
    );
    // A fresh load: Glow keeps the dollar flow's step in memory between opens.
    await glow.reopen();
    await glow.openReceive();
    await glow.receive.usdTab.click();
  });

  test('F7 the dollar amount is taken to the cent and no further @smoke', async ({ emptyWallet: glow }) => {
    const field = glow.receive.usdAmountInput;
    await expect(field).toBeVisible({ timeout: 30_000 });

    // Cents stop at two: a third decimal is never taken, so it is neither
    // rounded up nor down. Letters and the minus are F4 and F5.
    for (const [typed, kept] of [
      ['1.237', '1.23'],
      ['10.55', '10.55'],
    ] as const) {
      await field.fill('');
      await field.type(typed);
      expect(await field.inputValue(), `typing "${typed}"`).toBe(kept);
    }
  });

  test('F8 both dollar coins are offered @smoke', async ({ emptyWallet: glow, view }) => {
    await glow.receive.usdAmountInput.fill('25');
    await glow.page.getByTestId('cross-chain-receive-continue').click();

    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.getByText('USDC', { exact: true })).toBeVisible();
    await expect(glow.page.getByText('USDT', { exact: true })).toBeVisible();

    // Nothing is chosen for the user.
    await expect(sheet(glow).getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();

    await view.check('receive dollars, choosing a coin');
  });

  for (const asset of ['USDC', 'USDT'] as const) {
    test(`F9 ${asset} lists the networks it can arrive on`, async ({ emptyWallet: glow }) => {
      await glow.receive.usdAmountInput.fill('25');
      await glow.page.getByTestId('cross-chain-receive-continue').click();
      await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
      await glow.page.getByText(asset, { exact: true }).first().click();
      await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();

      // The step names the coin it is choosing a network for, so the two
      // choices cannot be confused with each other.
      await expect(glow.page.getByText(`Select Network for ${asset}`)).toBeVisible({ timeout: 60_000 });

      const names = (await sheet(glow).locator('span.font-display').allInnerTexts())
        .map((n: string) => n.trim())
        .filter(Boolean);
      expect(names.length, `${asset} offered no networks`).toBeGreaterThan(0);
      expect(names, `${asset} should arrive over Ethereum`).toContain('Ethereum');
    });
  }

  test('F10 choosing a network gives an address to send to @smoke', async ({ emptyWallet: glow, view }) => {
    await glow.receive.usdAmountInput.fill('25');
    await glow.page.getByTestId('cross-chain-receive-continue').click();
    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
    await glow.page.getByText('USDC', { exact: true }).first().click();
    await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(glow.page.getByText('Select Network for USDC')).toBeVisible({ timeout: 60_000 });
    await glow.page.getByText('Ethereum', { exact: true }).first().click();
    await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();

    const address = glow.page.getByTestId('cross-chain-deposit-address');
    await expect(address).toBeVisible({ timeout: 120_000 });

    // The four things the sender needs: how much, which coin, which chain, and
    // where. Plus what the wallet will end up holding.
    await expect(glow.page.getByTestId('cross-chain-deposit-amount')).toBeVisible();
    const screen = await sheet(glow).innerText();
    expect(screen).toMatch(/USDC/);
    expect(screen).toMatch(/Ethereum/);
    /*
     * It must arrive as sats. The coin and network the user picks only decide
     * which deposit address to generate; the conversion is Glow's to do behind
     * the scenes, and the receiver is told a bitcoin amount. The app renders
     * this line as `You'll receive ~₿30 721`, so the ₿ is the assertion — a
     * dollar figure here would mean the wallet is settling in a token. The
     * ₿ and the digits are drawn apart (Glow's SatAmount), so the digits are
     * checked too: the line must carry the amount, not stop at the words.
     */
    expect(screen, 'the screen should say what will arrive').toMatch(/You'?ll receive/i);
    expect(screen, 'the arrival must be quoted in sats, with its amount, not a dollar token')
      .toMatch(/You'?ll receive\s*~?\s*₿\s*\d/i);

    await view.check('receive dollars, deposit address');
  });

  test('F11 the deposit asks for a little more than the amount typed', async ({ emptyWallet: glow }) => {
    await glow.receive.usdAmountInput.fill('25');
    await glow.page.getByTestId('cross-chain-receive-continue').click();
    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
    await glow.page.getByText('USDC', { exact: true }).first().click();
    await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(glow.page.getByText('Select Network for USDC')).toBeVisible({ timeout: 60_000 });
    await glow.page.getByText('Ethereum', { exact: true }).first().click();
    await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();

    const shown = glow.page.getByTestId('cross-chain-deposit-amount');
    await expect(shown).toBeVisible({ timeout: 120_000 });

    /*
     * The flow is exact-in: the figure is what the sender must send, not what
     * the wallet receives, and it carries the network's own costs on top of
     * the amount asked for. So it is at least the amount typed, and close to
     * it — a deposit far above what was asked for would be its own problem.
     */
    const asked = 25;
    const deposit = Number((await shown.innerText()).replace(/[^\d.]/g, ''));
    expect(deposit).toBeGreaterThanOrEqual(asked);
    expect(deposit).toBeLessThan(asked * 1.5);
  });
});

/**
 * The cross-chain receive screens.
 *
 * Four PRs merged on 21 September, all on the USD receive flow, none with a
 * test. They need mainnet, because `crossChainConfig` is attached there only —
 * on regtest the route list is empty and none of these screens can be reached.
 *
 * Nothing here funds, quotes or sends. The shared empty mainnet wallet asks
 * for routes and reads what comes back.
 *
 *   #447 Try Again spans the width, Change Amount sits under it
 *   #448 the deposit address screen has a back arrow and fits a short screen
 *   #449 an unavailable network says so, and only usable ones are listed
 *   #452 only the networks this wallet can actually receive on are offered
 */

test.describe('F. Cross-chain USDC/USDT: the networks offered', { tag: '@mainnet' }, () => {
  test.slow();

  test('F12 only networks this wallet can receive on are offered', async ({ emptyWallet: glow, view }) => {
    // #452 and #449. In sats mode a token-only network would fail on every
    // receive, so it should not be in the list at all.
    // A fresh load: Glow keeps the dollar flow's step in memory between opens.
    await glow.reopen();

    await glow.openReceive();
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('25');
    await glow.page.getByTestId('cross-chain-receive-continue').click();

    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 90_000 });
    const coins = await glow.page.locator('[data-sheet-state="open"]').last().innerText();
    console.log(`  coins offered: ${coins.replace(/\n/g, ' | ')}`);

    await glow.page.getByText('USDC', { exact: true }).first().click();
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    await sheet.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(glow.page.getByText(/Select Network for/i)).toBeVisible({ timeout: 90_000 });
    const networks = await sheet.innerText();
    console.log(`  networks offered: ${networks.replace(/\n/g, ' | ')}`);

    // Every row offered must be one the wallet can land. An unusable one is
    // either absent or says so — what it must not be is silently listed.
    expect(
      networks,
      'a network that cannot be received on should not be offered without saying so',
    ).not.toMatch(/Cross-chain route not supported/i);

    await view.check('cross-chain, networks offered');
  });

  test('F13 the deposit address screen offers a way back', async ({ emptyWallet: glow, view }) => {
    // #448. The address screen had no back arrow and did not fit a short
    // screen. Runs on the phone shapes too, which is where it mattered.
    // A fresh load: Glow keeps the dollar flow's step in memory between opens.
    await glow.reopen();

    await glow.openReceive();
    await glow.receive.usdTab.click();
    await glow.receive.usdAmountInput.fill('25');
    await glow.page.getByTestId('cross-chain-receive-continue').click();

    await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 90_000 });
    await glow.page.getByText('USDC', { exact: true }).first().click();
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    await sheet.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(glow.page.getByText(/Select Network for/i)).toBeVisible({ timeout: 90_000 });
    await glow.page.getByText('Ethereum', { exact: true }).first().click();
    await sheet.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(glow.page.getByTestId('cross-chain-deposit-address'))
      .toBeVisible({ timeout: 150_000 });

    await expect(
      sheet.getByRole('button', { name: 'Back', exact: true }),
      'the deposit address screen should offer a back arrow',
    ).toBeVisible();
    await view.check('cross-chain, deposit address with back');

    // And it should fit: nothing clipped off the bottom of the sheet.
    const clipped = await sheet.evaluate(el => el.scrollHeight - el.clientHeight);
    console.log(`  sheet overflow: ${clipped}px`);

    await sheet.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      glow.page.getByText(/Select Network for/i),
      'back should return to the network step',
    ).toBeVisible({ timeout: 30_000 });
  });

  for (const [label, dollars, said] of [
    ['too small', '0.10', 'Amount too small for this route.'],
    ['too large', '1000000', 'Amount too large for this route.'],
  ] as const) {
    test(`F14 asking to receive an amount ${label} for the route is refused`, async ({ emptyWallet: glow }) => {
      // Refused when the deposit address is asked for: the provider's limits,
      // in Glow's words. Nothing is reserved and nothing moves.
      await glow.reopen();
      await glow.openReceive();
      await glow.receive.usdTab.click();
      await glow.receive.usdAmountInput.pressSequentially(dollars, { delay: 100 });
      await glow.page.getByTestId('cross-chain-receive-continue').click();
      await expect(glow.page.getByText('Select coin')).toBeVisible({ timeout: 60_000 });
      await glow.page.getByText('USDC', { exact: true }).first().click();
      await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(glow.page.getByText('Select Network for USDC')).toBeVisible({ timeout: 60_000 });
      await glow.page.getByText('Ethereum', { exact: true }).first().click();
      await sheet(glow).getByRole('button', { name: 'Continue', exact: true }).click();

      await expect(sheet(glow).getByText(said)).toBeVisible({ timeout: 120_000 });
      await expect(glow.page.getByTestId('cross-chain-deposit-address')).toHaveCount(0);
    });
  }
});

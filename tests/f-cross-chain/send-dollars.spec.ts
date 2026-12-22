import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { costs, costsUsd, holdsUsd, mainnetNeeds, NOT_ON_MAINNET, ONCE, regtestOnly } from '../../src/utils/places';
import { OWN_USD_ADDRESS, ownUsdAddress } from '../../src/utils/mainnet';
import { tokenBalance } from '../../src/utils/ethereum';

/**
 * Group F: sending dollars, cross-chain.
 *
 * USDT and USDC live on Ethereum, Tron and Solana, so sending them means finding a
 * route across chains first. Regtest has none, which makes the refusal the
 * thing worth testing: the bug this feature shipped to fix was a send that
 * "hung on Fetching routes" and never settled. An answer arriving at all is
 * the regression test.
 *
 * USDB is a different thing again: a Spark-native token, reached through the
 * balance pill rather than here, and it does not resolve on regtest at all.
 */

// Well-formed addresses for EVM and Solana. The Solana one is the example in
// glow-web's cross-chain test notes. Tron is left out on purpose (the tester,
// 2026-10-14: its fees are too high for them to keep a Tron address).
const ETHEREUM = '0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0';
const SOLANA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const EXAMPLE = { Ethereum: ETHEREUM, Solana: SOLANA } as const;

/**
 * The dollar address a test types. On regtest the public examples above: no
 * dollar route exists there, so nothing could reach them. On mainnet a route
 * does, so it is the tester's own address on that chain instead (the tester,
 * 2026-10-12), and still never sent to: nothing here confirms a dollar send,
 * and the safety lock would refuse it.
 */
function dollarAddress(glow: GlowApp, chain: keyof typeof EXAMPLE): string {
  if (glow.network !== 'mainnet') return EXAMPLE[chain];
  const own = ownUsdAddress(chain);
  test.skip(!own, `Needs ${OWN_USD_ADDRESS[chain]} in .env: the tester's own ${chain} address, typed in, never sent to.`);
  return own!;
}

/** Runs on mainnet only once the tester's address on that chain is in .env. */
const needsOwn = (chain: keyof typeof EXAMPLE) => mainnetNeeds(OWN_USD_ADDRESS[chain]);

test.describe('F. Cross-chain USDC/USDT: sending dollars', () => {
  test.slow();

  test.beforeEach(async ({ fundedWallet: glow }) => {
    await glow.openSend();
  });

  test('F15 the field says it takes dollar addresses @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    // The app advertises what it accepts. If the placeholder promises USDC and
    // USDT, the field has to take them.
    await expect(glow.send.destinationInput).toHaveAttribute(
      'placeholder',
      /USDC or USDT address/i
    );
  });

  // One ID per chain: each waits on its own address in .env, and an ID is
  // planned as a whole, so sharing one would keep both off mainnet until the
  // last address arrived.
  for (const [id, chain, address] of [
    ['F16', 'Ethereum', ETHEREUM],
    ['F17', 'Solana', SOLANA],
  ] as const) {
    test(`${id} ${chain === 'Ethereum' ? 'an' : 'a'} ${chain} address reaches the dollar amount screen @smoke`, { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn(chain)].flat()] }, async ({ fundedWallet: glow, view }) => {
      await glow.send.enterDestination(glow.network === 'mainnet' ? dollarAddress(glow, chain) : address);

      await expect(glow.send.usdHeading).toBeVisible({ timeout: 45_000 });
      await expect(glow.send.amountInput).toBeVisible();

      await view.check(`send usd, ${chain.toLowerCase()} address`);
    });
  }

  test('F18 the dollar presets fill the amount', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });

    // The dollar presets follow the balance like the sat ones (#396), so they
    // are read off the screen rather than assumed.
    const presets = await glow.send.usdQuickAmountValues();
    expect(presets.length).toBeGreaterThan(0);
    for (const dollars of presets) {
      await glow.send.usdPreset(dollars).click();
      await expect(glow.send.amountInput).toHaveValue(String(dollars));
    }
  });

  test('F19 Send All is offered for dollars too', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });

    await expect(glow.send.sendAll).toBeVisible();
  });

  /**
   * On to the quote for a small dollar send to the tester's own Ethereum address:
   * $5, or $2 when A holds too little for $5 (2026-10-19). The coin and
   * network steps appear only when there is a choice to make. Never sent:
   * their dollar addresses are typed, never paid.
   */
  /** What A must hold to reach the quote: the $3 send and a fee of up to $0.50 (2026-12-17). */
  const QUOTE_HOLDS = holdsUsd(3.5, 8_000);

  async function toDollarQuote(glow: GlowApp): Promise<void> {
    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    await glow.send.amountInput.pressSequentially('5', { delay: 50 });
    // The warning can flash while the amount is still being checked (mainnet,
    // 2026-10-27): only one that stays means $5 is more than the wallet holds.
    const exceeds = glow.send.message('Amount exceeds available balance');
    const tooMuch =
      (await exceeds.isVisible()) &&
      !(await exceeds.waitFor({ state: 'hidden', timeout: 3_000 }).then(() => true).catch(() => false));
    if (tooMuch) {
      await glow.send.amountInput.clear();
      // $3, not less: the route minimum moves with the fee on Ethereum ($0.50
      // refused, $1 quoted, on 2026-10-27), so $3 keeps clear of it.
      await glow.send.amountInput.pressSequentially('3', { delay: 50 });
    }
    await glow.send.usdContinue.click();
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    for (const pick of ['USDC', 'Ethereum']) {
      const row = sheet.getByText(pick, { exact: true }).first();
      const offered = await row.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
      if (!offered) continue;
      await row.click();
      await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    await expect(glow.page.getByText("You're sending")).toBeVisible({ timeout: 90_000 });
  }

  test('F20 a dollar send shows its quote before anything is sent', { tag: ['@mainnet', '@pair'], annotation: [needsOwn('Ethereum'), ...QUOTE_HOLDS] }, async ({ fundedWallet: glow, view }) => {
    await toDollarQuote(glow);

    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    for (const row of ['Receiving', 'Chain', 'Provider', 'Address', 'Fee']) {
      await expect(sheet.getByText(row, { exact: true })).toBeVisible();
    }
    // The dollar quote's own Send, with no test id (CrossChainWorkflow). Checked, never tapped.
    await expect(sheet.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
    await view.check('send usd, quote');
    await glow.closeSheet();
  });

  test('F21 closing a quoted dollar send moves no money', { tag: ['@mainnet', '@pair'], annotation: [needsOwn('Ethereum'), ...QUOTE_HOLDS] }, async ({ fundedWallet: glow }) => {
    const before = await glow.wallet.balanceSats();
    await toDollarQuote(glow);

    await glow.closeSheet();
    await expect(glow.wallet.balance).toBeVisible();
    await glow.page.waitForTimeout(10_000);
    expect(await glow.wallet.balanceSats()).toBe(before);
  });

  for (const [label, amount, kept] of [
    ['zero dollars', '0', '0'],
    ['letters', 'abc', ''],
  ] as const) {
    test(`F22 sending ${label} cannot go on`, { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
      await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
      await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
      await glow.send.amountInput.fill(amount);
      await glow.page.waitForTimeout(1_000);

      // Present and refusing, not absent. An element that is not there reads
      // as disabled to a careless check and hides whatever it was meant to
      // catch.
      // The field strips what cannot belong in an amount as it is typed, so a
      // minus sign is dropped and letters never arrive.
      await expect(glow.send.amountInput).toHaveValue(kept);
      await expect(glow.send.usdContinue).toBeVisible();
      await expect(glow.send.usdContinue).toBeDisabled();
    });
  }

  test('F23 a minus sign is dropped rather than sending backwards', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });

    await glow.send.amountInput.fill('-5');

    // The sign is stripped as it is typed, leaving a real amount the user can
    // see. That is the right answer: there is no such thing as sending a
    // negative amount, and silently keeping the minus would be worse.
    await expect(glow.send.amountInput).toHaveValue('5');
    await expect(glow.send.usdContinue).toBeEnabled();
  });

  test('F24 more dollars than the wallet holds are refused', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });

    await glow.send.amountInput.pressSequentially('1000000', { delay: 50 });

    await expect(glow.send.message('Amount exceeds available balance')).toBeVisible();
    await expect(glow.send.usdContinue).toBeDisabled();
  });

  test('F25 backing out of a dollar send starts nothing', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[needsOwn('Ethereum')].flat()] }, async ({ fundedWallet: glow }) => {
    const before = await glow.wallet.balanceSats();

    await glow.send.enterDestination(dollarAddress(glow, 'Ethereum'));
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    await glow.send.amountInput.fill('5');
    await glow.closeSheet();

    await expect(glow.wallet.balance).toBeVisible();
    expect(await glow.wallet.balanceSats()).toBe(before);
    await glow.openSend();
    await expect(glow.send.destinationInput).toHaveValue('');
  });
});

test.describe('F. Cross-chain USDC/USDT: a failed dollar quote', { tag: ['@mainnet', '@pair'] }, () => {
  test('F26 a failed quote stacks its actions rather than squeezing them', {
    annotation: [...costs(0, 0), mainnetNeeds('GLOW_OWN_USD_ETHEREUM')],
  }, async ({ fundedWallet: glow, view }) => {
    const own = ownUsdAddress('Ethereum');
    test.skip(!own, 'Needs GLOW_OWN_USD_ETHEREUM in .env: the tester\'s own Ethereum address, typed in, never sent to.');
    await glow.openSend();
    await glow.send.enterDestination(own!);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    await glow.send.amountInput.fill('0.01');
    await glow.send.usdContinue.click();

    // The coin and network steps appear only when there is a choice to make.
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    for (const pick of ['USDC', 'Ethereum']) {
      const row = sheet.getByText(pick, { exact: true }).first();
      const offered = await row.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
      if (!offered) continue;
      await row.click();
      await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
    }

    const retry = glow.page.getByRole('button', { name: /Try Again/i });
    const change = glow.page.getByRole('button', { name: /Change Amount/i });
    const failed = await retry.waitFor({ timeout: 90_000 }).then(() => true).catch(() => false);
    test.skip(!failed, 'The provider quoted the amount, so there is no failed quote to look at.');

    await expect(change, 'a failed quote should offer both actions').toBeVisible();
    await view.check('send usd, failed quote actions');

    const [retryBox, changeBox] = await Promise.all([retry.boundingBox(), change.boundingBox()]);
    expect(retryBox && changeBox, 'both actions should be on screen').toBeTruthy();

    // Stacked, not side by side: the second sits below the first.
    expect(
      changeBox!.y,
      'Change Amount should sit under Try Again, not beside it',
    ).toBeGreaterThan(retryBox!.y + retryBox!.height - 2);
  });
});

test.describe('F. Cross-chain USDC/USDT: under the route minimum', { tag: ['@mainnet', '@pair'] }, () => {
  test('F28 a dollar send under the route minimum is refused as too small', {
    annotation: [...costs(0, 0), mainnetNeeds('GLOW_OWN_USD_ETHEREUM')],
  }, async ({ fundedWallet: glow }) => {
    /*
     * The routes have a minimum of their own, apart from the one for
     * converting the balance (E9). It moves with the fee on Ethereum: on
     * 2026-10-27 $0.50 was refused and $1 quoted. $0.10 stays well under it.
     * Typed to the tester's own address, never sent.
     */
    const own = ownUsdAddress('Ethereum');
    test.skip(!own, 'Needs GLOW_OWN_USD_ETHEREUM in .env: the tester\'s own Ethereum address, typed in, never sent to.');
    await glow.openSend();
    await glow.send.enterDestination(own!);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    await glow.send.amountInput.pressSequentially('0.10', { delay: 50 });
    await glow.send.usdContinue.click();

    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    for (const pick of ['USDC', 'Ethereum']) {
      const row = sheet.getByText(pick, { exact: true }).first();
      const offered = await row.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
      if (!offered) continue;
      await row.click();
      await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
    }

    await expect(
      sheet.getByText('This amount is too small for the available routes. Try sending a larger amount.'),
    ).toBeVisible({ timeout: 120_000 });
    await expect(glow.page.getByText("You're sending"), 'no quote for an amount under the minimum').toHaveCount(0);
    await glow.closeSheet();
  });
});

/** The send side of F29: a dollar address, an amount, and Glow's own words for cross-chain being off (#517). */
test.describe('F. Cross-chain USDC/USDT: switched off, sending', () => {
  test('F29 sending dollars where they are switched off says so', regtestOnly(NOT_ON_MAINNET.crossChainOff, '@pair'), async ({ fundedWallet: glow }) => {
    await glow.openSend();
    await glow.send.enterDestination(ETHEREUM);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    await glow.send.amountInput.pressSequentially('5', { delay: 50 });
    await glow.send.stepContinue.click();
    await expect(glow.page.getByText('USD payments are disabled', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.getByText("You're sending"), 'no quote is offered').toHaveCount(0);
  });
});

/**
 * Sending dollars for real (F30 to F32): from wallet A to the tester's own Ethereum
 * address, on mainnet, only on their yes for the run (GLOW_CROSS_CHAIN_OK=1;
 * Send All needs GLOW_CROSS_CHAIN_SEND_ALL_OK=1 as well). The lock checks the
 * address, the yes and the $2 cap before the tap (src/utils/safety.ts). Once a
 * run, in Chrome: real dollars leave the wallet. The quote's fee is read
 * before anything is sent, and a fee above $3 is not paid. Then the money is
 * followed to the other chain: the tester's address must hold it within 30 minutes,
 * read from a public Ethereum node (src/utils/ethereum.ts).
 */
const SEND_USD = 2;
const FEE_CAP_USD = 3;
/** The most a $2 send's fee may be; above it the send is skipped, not made. The plan books $2 plus this. */
const SEND_FEE_CAP_USD = 0.5;
/** Stop at the quote and say what it would cost: nothing is sent (for the tester to decide). */
const QUOTE_ONLY = process.env.GLOW_CROSS_CHAIN_QUOTE_ONLY === '1';

test.describe('F. Cross-chain USDC/USDT: sending dollars for real', { tag: ['@mainnet', '@pair'] }, () => {
  test.slow();

  test.beforeEach(async ({ fundedWallet: glow, browserName }) => {
    test.skip(glow.network !== 'mainnet', 'Real dollars: mainnet only.');
    test.skip(
      process.env.GLOW_CROSS_CHAIN_OK !== '1' && !QUOTE_ONLY,
      "Needs the tester's yes for this run (GLOW_CROSS_CHAIN_OK=1), or GLOW_CROSS_CHAIN_QUOTE_ONLY=1 to look at the quotes."
    );
    test.skip(browserName !== 'chromium', 'Once a run, in Chrome: real dollars leave the wallet.');
    test.skip(!ownUsdAddress('Ethereum'), `Needs ${OWN_USD_ADDRESS.Ethereum} in .env.`);
  });

  /** From the amount (or Send All) to the quote, picking the coin and Ethereum; returns what the quote says. */
  async function quote(glow: GlowApp, coin: 'USDC' | 'USDT', amount: number | 'all') {
    await glow.openSend();
    await glow.send.enterDestination(ownUsdAddress('Ethereum')!);
    await expect(glow.send.amountInput).toBeVisible({ timeout: 45_000 });
    if (amount === 'all') await glow.send.sendAll.click();
    else await glow.send.amountInput.pressSequentially(String(amount), { delay: 50 });
    await glow.send.usdContinue.click();
    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    for (const pick of [coin, 'Ethereum']) {
      const row = sheet.getByText(pick, { exact: true }).first();
      const offered = await row.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
      if (!offered) continue;
      await row.click();
      await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    await expect(glow.page.getByText("You're sending")).toBeVisible({ timeout: 90_000 });
    const row = async (label: string) =>
      (await sheet.getByText(label, { exact: true }).locator('xpath=..').innerText()).replace(label, '').trim();
    const said = { receiving: await row('Receiving'), chain: await row('Chain'), fee: await row('Fee') };
    test.info().annotations.push({ type: 'quote', description: JSON.stringify(said) });
    console.log(`${coin} quote: ${JSON.stringify(said)}`);
    expect(said.receiving, 'the coin asked for').toContain(coin);
    expect(said.chain).toMatch(/Ethereum/i);
    const dollars = (text: string) => Number(text.replace(/[^\d.]/g, ''));
    return { receiving: dollars(said.receiving), fee: dollars(said.fee) };
  }

  /** Sends what is quoted, then waits for the tester's address to hold it. */
  async function sendAndFollow(glow: GlowApp, coin: 'USDC' | 'USDT', amount: number | 'all', receiving: number) {
    const own = ownUsdAddress('Ethereum')!;
    const before = await tokenBalance(coin, own);
    await glow.send.sendDollars(amount);
    await glow.send.success.or(glow.send.failure).first().waitFor({ timeout: 180_000 });
    await expect(glow.send.failure, 'Glow says the dollars did not go').toHaveCount(0);

    // Arrived: at least the quote's "Receiving", less a cent for rounding.
    const expected = before + BigInt(Math.floor((receiving - 0.01) * 1e6));
    await expect
      .poll(() => tokenBalance(coin, own), { timeout: 30 * 60_000, intervals: [30_000], message: `${coin} reaches the tester's Ethereum address` })
      .toBeGreaterThanOrEqual(expected);

    // Delivered, and still traceable: the recipient's exchange can still
    // reject it, and support finds the order by its Conversion ID (#549).
    await glow.openLatestPayment();
    await expect(glow.paymentDetails.conversionId).toBeVisible({ timeout: 60_000 });
    await glow.paymentDetails.close();
  }

  for (const [id, coin] of [['F30', 'USDC'], ['F31', 'USDT']] as const) {
    test(`${id} $${SEND_USD} in ${coin} to an Ethereum address arrives there`, { annotation: [...costsUsd(SEND_USD + SEND_FEE_CAP_USD, 7_500), ONCE] }, async ({ fundedWallet: glow }) => {
      test.setTimeout(40 * 60_000);
      const { receiving, fee } = await quote(glow, coin, SEND_USD);
      test.skip(QUOTE_ONLY, `Quote only: $${SEND_USD} in ${coin} would cost a $${fee} fee; nothing was sent.`);
      test.skip(fee > SEND_FEE_CAP_USD, `The fee is $${fee}, above the $${SEND_FEE_CAP_USD} this run allows: not sent.`);
      await sendAndFollow(glow, coin, SEND_USD, receiving);
    });
  }

  // One coin is enough: Glow's Send All is the same for every coin (the fee
  // comes out of the amount, CrossChainWorkflow), so USDT stands for both.
  test('F32 Send All in USDT to an Ethereum address empties the wallet and arrives there', { annotation: costs(0, 0) }, async ({ fundedWallet: glow }) => {
    test.setTimeout(40 * 60_000);
    test.skip(process.env.GLOW_CROSS_CHAIN_SEND_ALL_OK !== '1', "Send All empties wallet A: needs its own yes (GLOW_CROSS_CHAIN_SEND_ALL_OK=1).");
    const { receiving, fee } = await quote(glow, 'USDT', 'all');
    test.skip(QUOTE_ONLY, `Quote only: Send All in USDT would cost a $${fee} fee; nothing was sent.`);
    test.skip(fee > FEE_CAP_USD, `The fee is $${fee}, above the $${FEE_CAP_USD} this run allows: not sent.`);
    await sendAndFollow(glow, 'USDT', 'all', receiving);
    await glow.closeSheet();
    expect(await glow.wallet.balanceSats(), 'Send All leaves nothing behind').toBe(0);
  });
});

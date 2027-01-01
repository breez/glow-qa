import { topSheet } from '../../src/pages/sheet';
import { expect, test, walletB } from '../fixtures';
import { inSheet, onScreen, sleep } from '../steps';

/**
 * Links from other apps, with Glow open on regtest, and Android's Back button
 * and touch on Send. Nothing is paid or withdrawn: each check closes Send on
 * its confirm or amount step.
 */

const grouped = (n: number) => n.toLocaleString('en-US').replace(/,/g, ' ');

test('B28 Opens a withdraw link (lnurlw:) from another app', async ({ phone, glow }) => {
  let link: string;
  try {
    link = await walletB.lnbitsLink(10, 20);
  } catch (err) {
    test.skip(true, `the LNbits demo server could not make a link (${String((err as Error).message)})`);
    return;
  }
  await phone.openLink(link);
  await expect(glow.send.withdrawRange(10, 20), 'the withdraw screen with the link\'s range').toBeVisible({ timeout: 60_000 });
  await expect(glow.send.withdrawSource('demo.lnbits.com')).toBeVisible();
  expect(await phone.inFront()).toBe(true);
});

test('C82 Opens a lightning: link from another app, Glow open', async ({ phone, glow }) => {
  const invoice = await walletB.invoice(5, 'Glow QA Android C82');
  await phone.openLink(`lightning:${invoice}`);
  await expect(glow.send.confirmButton, 'Send on the invoice\'s confirm step').toBeVisible({ timeout: 60_000 });
  await expect(inSheet(glow, '5'), 'how much: 5 sats').toBeVisible();
  expect(new URL(glow.page.url()).searchParams.get('network'), 'still on regtest').toBe('regtest');
});

test('C83 Opens a bitcoin: link to B\'s address carrying an amount', async ({ phone, glow }) => {
  const address = await walletB.address();
  await phone.openLink(`bitcoin:${address}?amount=0.00003`);
  // The link's amount is taken as it is: no amount step, straight to how fast to deliver.
  await expect(glow.send.feeOptions.first(), 'Send on that address, asking how fast to deliver').toBeVisible({ timeout: 60_000 });
  await expect(glow.send.amountInput, 'no amount asked: the link carries it').toBeHidden();
  // The amount shows one step on, on the confirm step, which is left unconfirmed.
  await glow.send.chooseFee('Slow');
  await expect(glow.send.confirmButton, 'the confirm step').toBeVisible({ timeout: 60_000 });
  await expect(inSheet(glow, /3\s?000/), 'the link\'s amount, 3 000 sats').toBeVisible();
});

test('C84 Opens an lnurlp: link', async ({ phone, glow }) => {
  // The public address is looked up first from the test machine: when its service is down, there is nothing to open.
  const up = await fetch('https://getalby.com/.well-known/lnurlp/hello', { signal: AbortSignal.timeout(20_000) })
    .then((r) => r.status)
    .catch((err: Error) => err.message);
  test.skip(up !== 200, `getalby.com, where the public Lightning address lives, did not answer (${up})`);
  await phone.openLink('lnurlp://getalby.com/.well-known/lnurlp/hello');
  const refused = glow.page.getByText('Invalid payment destination').first();
  await expect(glow.send.lnurlAmountInput.or(refused).first()).toBeVisible({ timeout: 60_000 });
  if (await refused.isVisible()) {
    // Told apart: the link refused, or the address out of reach from the emulator. Typed in by hand, it is the same address.
    await glow.send.destinationInput.fill('');
    await glow.send.enterDestination('hello@getalby.com');
    const typed = await glow.send.lnurlAmountInput.isVisible({ timeout: 45_000 }).catch(() => false);
    throw new Error(
      typed
        ? 'Glow calls the lnurlp: link an invalid destination, though the same address typed into Send opens its amount screen'
        : 'Glow calls the lnurlp: link an invalid destination, and the same address typed into Send does not open either: getalby.com may be out of reach from the emulator'
    );
  }
});

test('C85 Opens a keyauth: link with a fresh Stacker News login code', async ({ phone, glow }) => {
  let link: string;
  try {
    link = await walletB.keyauthLink();
  } catch {
    test.skip(true, 'stacker.news gave no login code');
    return;
  }
  await phone.openLink(link);
  await expect(inSheet(glow, /stacker\.news/), 'the login screen, naming the site').toBeVisible({ timeout: 60_000 });
  await expect(topSheet(glow.page).getByRole('button', { name: /^Authenticate$/ })).toBeVisible();
  await topSheet(glow.page).getByRole('button', { name: 'Cancel' }).click();
});

test('C86 Opens a glow: link carrying B\'s invoice', async ({ phone, glow }) => {
  const invoice = await walletB.invoice(5, 'Glow QA Android C86');
  await phone.openLink(`glow:${invoice}`);
  await expect(glow.send.confirmButton, 'Send on the invoice\'s confirm step').toBeVisible({ timeout: 60_000 });
  await expect(inSheet(glow, '5')).toBeVisible();
});

test('C87 Opens a glow: link carrying nonsense', async ({ phone, glow }) => {
  await phone.openLink('glow:definitely-not-a-destination');
  await expect(glow.page.getByText('Invalid payment destination').first()).toBeVisible({ timeout: 30_000 });
});

test('C91 Presses Back on Send\'s amount step; separately, on Send\'s Contacts list', async ({ phone, glow }) => {
  await glow.openSend();
  await glow.send.enterDestination(await walletB.address());
  await expect(glow.send.amountInput, 'the amount step').toBeVisible({ timeout: 60_000 });
  await phone.key('BACK');
  await expect(glow.send.amountInput, 'Back on the amount step closes Send').toBeHidden({ timeout: 10_000 });
  await expect(glow.send.destinationInput, 'all of Send, not one step back').toBeHidden();
  expect(await phone.inFront(), 'Glow stays open').toBe(true);

  await glow.openSend();
  await glow.send.contactsButton.click();
  await expect(glow.page.getByRole('heading', { name: 'Contacts', level: 2 }), 'the Contacts list').toBeVisible();
  await phone.key('BACK');
  await expect(glow.send.destinationInput, 'Back on the Contacts list closes Send').toBeHidden({ timeout: 10_000 });
  await expect(glow.wallet.balance).toBeVisible();
  expect(await phone.inFront(), 'Glow stays open').toBe(true);
});

test('C93 On Send\'s confirm step for B\'s invoice, pulls the sheet up by its body, not its handle', async ({ phone, glow }) => {
  await glow.openSend();
  await glow.send.enterDestination(await walletB.invoice(5, 'Glow QA Android C93'));
  await expect(glow.send.confirmButton).toBeVisible({ timeout: 60_000 });
  const sheet = topSheet(glow.page);
  const before = await onScreen(phone, sheet);
  const amount = await onScreen(phone, glow.send.amountRow);
  // A finger on the sheet's body (the amount line), pulled up a third of the screen.
  const { height } = await phone.size();
  await phone.swipe(amount.x + amount.width / 2, amount.y + amount.height / 2, amount.x + amount.width / 2, amount.y - height / 3, 600);
  await sleep(1_500);
  const after = await onScreen(phone, sheet);
  expect(after.y, 'the sheet does not drop back below where it was').toBeLessThanOrEqual(before.y + 4);
  await expect(glow.send.confirmButton, 'Send is still in reach').toBeInViewport();
  await expect(sheet).toHaveAttribute('data-sheet-state', 'open');
});

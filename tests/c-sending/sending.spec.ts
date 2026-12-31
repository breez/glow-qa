import { test, expect, sideBySide, labelPair } from '../../src/fixtures/glow';
import { costs, LIGHTNING_FEE_CAP, LIGHTNING_SATS, lightningCost, NOT_ON_MAINNET, ONCHAIN_SATS, regtestOnly } from '../../src/utils/places';
import { ownBc1qAddress, ownLightningAddress, OWN_BC1Q_MISSING, OWN_LN_MISSING, storedMainnetPhrase } from '../../src/utils/mainnet';
import { lnurlFor, lnurlOf, playLightningAddress, playLoginSite, PLAYED_LIGHTNING_ADDRESS, type PlayedPayment } from '../../src/utils/lnurl';
import { reading, settle } from '../../src/utils/conservation';
import { amountlessInvoice, BREEZ_KEY_MISSING, walletInvoice } from '../../src/utils/walletInvoice';
import { pairKey, storedPhrase } from '../../src/utils/funding';
import { rememberOwn } from '../../src/utils/safety';
import { freshLoginCode, noteStackerNewsDown, withoutKey } from '../../src/utils/stackernews';
import type { GlowApp } from '../../src/pages/GlowApp';
import { topSheet } from '../../src/pages/sheet';
import { typo } from '../../src/utils/addresses';
import { satsPerUsd } from '../../src/utils/rate';
import { AR, amountInArabicText, backToEnglish, pickArabic } from '../../src/utils/language';

/**
 * Group C: sending bitcoin.
 *
 * The validation half runs on an empty wallet, which is the point: the app has
 * to stop a payment it cannot fund before it reaches anything irreversible.
 */

/**
 * The Lightning standard's own example invoice (BOLT 11): 250 000 sats for a
 * cup of coffee, made in 2017 to expire within a minute, payable to nobody.
 */
const EXPIRED_INVOICE =
  'lnbc2500u1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpu9qrsgquk0rl77nj30yxdy8j9vdx85fkpmdla2087ne0xh8nhedh8w27kyke0lp53ut353s06fv3qfegext0eh0ymjpf39tuven09sam30g4vgpfna3rh';

/** What Glow says of an invoice past its expiry, wherever in Send it is caught (#544). */
const INVOICE_EXPIRED = 'This invoice has expired. Ask the recipient for a new one.';
/** What Glow says when a payment can't be prepared and it has no better reason to give. */
const PREPARE_FAILED = 'Could not prepare the payment. Please try again.';

/** The service C27 plays, as Glow names it. */
const PLAYED_DOMAIN = PLAYED_LIGHTNING_ADDRESS.split('@')[1]!;

/** How long C79's invoice lives: long enough to reach the step, short enough to wait out. */
const EXPIRING_SECS = 90;

/** A Silent Payment address from its standard's own examples (BIP 352). */
const SILENT_PAYMENT_ADDRESS =
  'sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgq7c2zfthc6x3a5yecwc52nxa0kfd20xuz08zyrjpfw4l2j257yq6qgnkdh5';

/** Wallet B's Lightning address, on mainnet the only one these may type. */
async function lightningAddressOf(wallet: GlowApp): Promise<string> {
  await wallet.openReceive();
  const address = await wallet.receive.copyLightningAddress();
  await wallet.closeSheet();
  return address;
}

test.describe('C. Sending bitcoin', () => {
  test.describe('before any money is involved', () => {
    test.beforeEach(async ({ emptyWallet }) => {
      await emptyWallet.openSend();
    });

    test('C1 every way of entering a destination is offered @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
      await expect(glow.send.heading).toBeVisible();
      await expect(glow.send.destinationInput).toBeVisible();
      await expect(glow.send.pasteButton).toBeVisible();
      await expect(glow.send.scanButton).toBeVisible();
      await expect(glow.send.contactsButton).toBeVisible();
      await expect(glow.send.continueButton).toBeDisabled();

      await view.check('send, empty');
    });

    for (const [label, destination] of [
      ['plain text', 'definitely-not-a-destination'],
      ['a malformed invoice', 'lnbc1invalidchecksum'],
      ['a malformed address', 'bc1qinvalid'],
      // The same refusal, and Glow must not freeze on an input this long.
      ['5 000 characters of nonsense', 'x'.repeat(5_000)],
    ] as [string, string][]) {
      test(`C2 ${label} is rejected on Continue`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        await glow.send.enterDestination(destination);

        await expect(glow.send.errorBanner).toBeVisible({ timeout: 30_000 });
        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination');
        // Rejected means it stayed put: the amount step must not be reached.
        await expect(glow.send.confirmButton).toHaveCount(0);
      });
    }

    test('C3 Continue waits for a destination', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      await glow.send.destinationInput.fill('anything');
      await expect(glow.send.continueButton).toBeEnabled();
      await glow.send.destinationInput.fill('');
      await expect(glow.send.continueButton).toBeDisabled();
    });

    test('C4 a rejected destination can be corrected in place', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      await glow.send.enterDestination('definitely-not-a-destination');
      await expect(glow.send.errorBanner).toBeVisible();

      await glow.send.destinationInput.fill('');
      await expect(glow.send.continueButton).toBeDisabled();
    });

    test('C5 the scanner says so when there is no camera', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
      await glow.closeSheet();
      await glow.wallet.scanButton.click();

      await expect(glow.page.getByText('Camera not available')).toBeVisible();
      await expect(glow.page.getByRole('button', { name: 'Pick image from gallery' })).toBeVisible();

      await view.check('scan, no camera');
    });

    test('C15 a Silent Payment address is refused, not taken for a Spark one', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      // Spark addresses once began sp1 too; a Silent Payment address does
      // now, and Glow pays neither kind to it (#510).
      await glow.send.enterDestination(SILENT_PAYMENT_ADDRESS);

      await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
      await expect(glow.send.amountInput).toHaveCount(0);
    });

    for (const [label, address] of [
      ['with no name', '@breez.cash'],
      ['with no domain', 'glowqa@'],
      ['with two @', 'glow@qa@breez.cash'],
      ['with no dot in the domain', 'glowqa@breezcash'],
      ['with a space in it', 'glow qa@breez.cash'],
    ] as [string, string][]) {
      test(`C22 a Lightning address ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        await glow.send.enterDestination(address);

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
        await expect(glow.send.lnurlAmountInput).toHaveCount(0);
      });
    }

    for (const [label, address] of [
      // A fresh made-up name each run, so it can never belong to someone. On
      // breez.cash, the domain Glow gives out (#550), and on breez.tips, its alias.
      ['a made-up name at breez.cash', () => `glowqanobody${Math.random().toString(36).slice(2, 10)}@breez.cash`],
      ['a made-up name at breez.tips', () => `glowqanobody${Math.random().toString(36).slice(2, 10)}@breez.tips`],
      ['a name at a site with no Lightning service', () => 'glowqa@breez.technology'],
    ] as [string, () => string][]) {
      test(`C23 ${label} is refused`, async ({ emptyWallet: glow }) => {
        await glow.send.enterDestination(address());

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 45_000 });
        await expect(glow.send.lnurlAmountInput).toHaveCount(0);
      });
    }

    for (const [label, lnurl] of [
      ['with a bad checksum', typo(lnurlOf('https://lnurl.example.com/.well-known/lnurlp/played').toLowerCase(), 3).toUpperCase()],
      ['cut short', lnurlOf('https://lnurl.example.com/.well-known/lnurlp/played').slice(0, -10)],
      ['pointing to an unencrypted http:// address', lnurlOf('http://lnurl.example.com/.well-known/lnurlp/played')],
    ] as [string, string][]) {
      test(`C24 an LNURL ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        await glow.send.enterDestination(lnurl);

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
        await expect(glow.send.lnurlAmountInput).toHaveCount(0);
      });
    }

    test('C25 an LNURL pointing to a website with no Lightning service is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      // Built correctly, so Glow asks the site, and gets a web page back.
      await glow.send.enterDestination(lnurlOf('https://breez.technology/'));

      await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 45_000 });
      await expect(glow.send.lnurlAmountInput).toHaveCount(0);
    });

    test('C31 a broken login code is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      /*
       * Sites like Stacker News sign people in with their Lightning wallet: a
       * login code, read in Send. A fresh one comes from Stacker News with its
       * key taken out, so it is broken (2026-10-18). Glow refuses it on
       * reading, before contacting the site, so nothing is signed (#504).
       */
      const code = await freshLoginCode();
      if (!code) {
        await noteStackerNewsDown('C31');
        test.skip(true, 'Stacker News is down: no login code to break.');
      }
      await glow.send.enterDestination(withoutKey(code!));

      await expect(glow.send.errorBanner).toBeVisible({ timeout: 30_000 });
      await expect(glow.send.errorBanner).toHaveText('This login code is not valid. Refresh the site for a new one.');
      await expect(glow.send.confirmButton).toHaveCount(0);
    });

    /*
     * A site that signs people in, played inside the browser
     * (src/utils/lnurl.ts): its login code is real and fresh, and the site
     * answers as told. Signing moves no money.
     */
    test('C32 a site that refuses the login says why, and Log In stays offered', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const site = await playLoginSite(glow.page, { error: 'Glow QA played refusal' });
      try {
        await glow.send.enterDestination(site.code);
        await expect(glow.send.message('wants you to log in')).toBeVisible({ timeout: 30_000 });
        const logIn = topSheet(glow.page).getByRole('button', { name: 'Log In', exact: true });
        await logIn.click();

        await expect(
          glow.send.message(`Could not log in to ${site.domain}: Glow QA played refusal. Refresh the site for a new code and try again.`),
        ).toBeVisible({ timeout: 30_000 });
        await expect(logIn, 'a retry stays offered').toBeEnabled();
        expect(site.calls(), 'the site was asked once').toBe(1);
      } finally {
        await site.undo();
      }
    });

    test('C32 cancelling a login sends the site nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const site = await playLoginSite(glow.page, 'OK');
      try {
        await glow.send.enterDestination(site.code);
        await expect(glow.send.message('wants you to log in')).toBeVisible({ timeout: 30_000 });
        await topSheet(glow.page).getByRole('button', { name: 'Cancel', exact: true }).click();

        await expect(glow.send.message('wants you to log in')).toBeHidden();
        await glow.page.waitForTimeout(3_000);
        expect(site.calls(), 'nothing may reach the site').toBe(0);
      } finally {
        await site.undo();
      }
    });

    test('C33 a site that accepts the login says so', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const site = await playLoginSite(glow.page, 'OK');
      try {
        await glow.send.enterDestination(site.code);
        await expect(glow.send.message('wants you to log in')).toBeVisible({ timeout: 30_000 });
        await topSheet(glow.page).getByRole('button', { name: 'Log In', exact: true }).click();

        await expect(glow.send.message(`${site.domain} confirmed it's you.`)).toBeVisible({ timeout: 30_000 });
        expect(site.calls(), 'the site was asked once').toBe(1);
      } finally {
        await site.undo();
      }
    });

    test('C78 a login code from a very long domain shows the whole domain, on screen', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      /*
       * Glow shrinks the domain to fit one line, never below the size of the
       * line under it (14 px), then wraps it at the dots (#504). Played site,
       * nothing signed: the test stops at the question.
       */
      const domain = 'glow-qa-a-very-long-subdomain-for-a-login-check.accounts.login-service.example.com';
      const site = await playLoginSite(glow.page, 'OK', { domain });
      try {
        await glow.send.enterDestination(site.code);
        await expect(glow.send.message('wants you to log in')).toBeVisible({ timeout: 30_000 });

        const name = topSheet(glow.page).getByText(domain, { exact: true });
        await expect(name).toBeVisible();
        const fit = await name.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const sheet = (el.closest('[role="dialog"]') ?? document.body).getBoundingClientRect();
          return {
            px: parseFloat(getComputedStyle(el).fontSize),
            inside: box.left >= sheet.left - 0.5 && box.right <= sheet.right + 0.5,
            overflows: el.scrollWidth > el.clientWidth + 1,
          };
        });
        expect(fit.inside, 'the domain stays on screen').toBe(true);
        expect(fit.overflows, 'the domain is not cut off').toBe(false);
        expect(fit.px, 'never smaller than the line under it').toBeGreaterThanOrEqual(14);
        expect(site.calls(), 'nothing is signed until Log In').toBe(0);
      } finally {
        await site.undo();
      }
    });

    test('C36 an empty wallet cannot send @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ emptyWallet: glow, fundedPeer: payee, view }) => {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(1_000);
      await payee.closeSheet();

      await glow.send.enterDestination(invoice);

      await expect(glow.send.destinationSummary).toBeVisible();
      await expect(glow.send.insufficientFunds).toBeVisible();
      await expect(glow.send.confirmButton).toBeDisabled();

      await view.check('send, insufficient funds');
    });
  });

  test('C6 a QR code picked from the gallery is read', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow, view }) => {
    test.slow();
    // The app's own receive QR, captured as an image and kept in memory: a
    // real code, no fixture to keep in step with the address format.
    await glow.openReceive();
    await glow.receive.bitcoinTab.click();
    await glow.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
    const address = await glow.receive.copyValue();
    const picture = await glow.page.locator('.qr-container').first().screenshot();
    await glow.closeSheet();

    await glow.page.getByTestId('scan-button').click();
    const picker = glow.page.locator('input[type="file"][accept="image/*"]');
    await expect(picker, 'the scanner should offer a way to pick an image').toHaveCount(1);
    await picker.setInputFiles({ name: 'receive-qr.png', mimeType: 'image/png', buffer: picture });

    // Read, it opens Send on the address, and an address with no amount on
    // it goes straight to asking how much.
    await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 30_000 });
    await expect(glow.send.amountStepDestination).toContainText(address, { ignoreCase: true });

    await view.check('qr from the gallery, read');
  });

  test('C7 an image with no QR code says so', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    // A picture of the balance, kept in memory: an image with no code in it.
    const picture = await glow.wallet.balance.screenshot();

    await glow.page.getByTestId('scan-button').click();
    const picker = glow.page.locator('input[type="file"][accept="image/*"]');
    await expect(picker, 'the scanner should offer a way to pick an image').toHaveCount(1);
    await picker.setInputFiles({ name: 'no-qr.png', mimeType: 'image/png', buffer: picture });

    await expect(glow.page.getByText('No QR code found in image')).toBeVisible({ timeout: 15_000 });
    await expect(glow.send.destinationInput).toHaveCount(0);
    await glow.page.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  /*
   * Invoices and addresses of the wallet's own, typed with something wrong or
   * unusual about them: the wallet's own, so no stranger's is ever typed, and
   * an empty wallet, because Glow answers before any money would matter.
   */
  test.describe("the wallet's own invoice or address, typed", () => {
    /** A fresh invoice of the wallet's own, with the sheet closed after. */
    async function ownInvoice(glow: GlowApp): Promise<string> {
      await glow.openReceive();
      const invoice = await glow.receive.createInvoice(1_000);
      await glow.closeSheet();
      return invoice;
    }

    for (const [label, spoil] of [
      ['with one character changed', (invoice: string) => typo(invoice, 20)],
      ['cut short', (invoice: string) => invoice.slice(0, -20)],
    ] as [string, (invoice: string) => string][]) {
      test(`C10 an invoice ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        const invoice = spoil(await ownInvoice(glow));

        await glow.openSend();
        await glow.send.enterDestination(invoice);

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
        await expect(glow.send.confirmButton).toHaveCount(0);
      });
    }

    // #544: an expired invoice is stopped on the first screen, with no amount
    // or confirm step for it; inside a bitcoin: link too, rather than paying
    // the link's address instead.
    test('C11 an expired invoice is refused on the first screen, saying it expired', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
      await glow.openSend();
      await glow.send.enterDestination(EXPIRED_INVOICE);

      await expect(glow.send.errorBanner).toHaveText(INVOICE_EXPIRED, { timeout: 60_000 });
      await expect(glow.send.amountInput).toBeHidden();
      await expect(glow.send.confirmButton).toBeHidden();
    });

    test('C11 a bitcoin: link carrying an expired invoice is refused, not paid on-chain', { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
      const link = `bitcoin:${await glow.receiveAddress()}?lightning=${EXPIRED_INVOICE}`;

      await glow.openSend();
      await glow.send.enterDestination(link);

      await expect(glow.send.errorBanner).toHaveText(INVOICE_EXPIRED, { timeout: 60_000 });
      await expect(glow.send.amountInput).toBeHidden();
      await expect(glow.send.confirmButton).toBeHidden();
    });

    for (const [label, dress] of [
      ['in capitals', (invoice: string) => invoice.toUpperCase()],
      ['in capitals with LIGHTNING: in front', (invoice: string) => `LIGHTNING:${invoice.toUpperCase()}`],
    ] as [string, (invoice: string) => string][]) {
      test(`C12 an invoice ${label} is understood`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        // QR codes often carry an invoice in capitals: it packs smaller.
        const invoice = dress(await ownInvoice(glow));

        await glow.openSend();
        await glow.send.enterDestination(invoice);

        // Understood: the screen that names who is paid and how much.
        await expect(glow.send.destinationSummary).toBeVisible({ timeout: 60_000 });
        await expect(glow.send.errorBanner).toHaveCount(0);
        await glow.closeSheet();
      });
    }

    for (const [label, spoil] of [
      ['with one character changed', (address: string) => typo(address, 5)],
      ['in mixed case', (address: string) => `${address.slice(0, 20).toUpperCase()}${address.slice(20)}`],
    ] as [string, (address: string) => string][]) {
      test(`C13 a Bitcoin address ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        const address = spoil(await glow.receiveAddress());

        await glow.openSend();
        await glow.send.enterDestination(address);

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
        await expect(glow.send.amountInput).toHaveCount(0);
      });
    }

    test('C14 a Bitcoin address in all capitals is understood', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const address = (await glow.receiveAddress()).toUpperCase();

      await glow.openSend();
      await glow.send.enterDestination(address);

      await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
      await glow.closeSheet();
    });

    for (const [label, amount] of [
      ['letters', 'abc'],
      ['a minus', '-0.0001'],
    ] as [string, string][]) {
      test(`C16 a bitcoin: link with ${label} for its amount is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
        const link = `bitcoin:${await glow.receiveAddress()}?amount=${amount}`;

        await glow.openSend();
        await glow.send.enterDestination(link);

        await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
        await expect(glow.send.amountInput).toHaveCount(0);
      });
    }

    test('C16 a bitcoin: link with zero for its amount asks how much', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const link = `bitcoin:${await glow.receiveAddress()}?amount=0`;

      await glow.openSend();
      await glow.send.enterDestination(link);

      // Zero is no amount at all, so Glow asks for one, starting empty.
      await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });
      await expect(glow.send.amountInput).toHaveValue('');
      await glow.closeSheet();
    });

    /*
     * BIP-321 (SDK #1255): the address may sit in a part named after its
     * network's prefix, bc on mainnet and bcrt on regtest, with nothing
     * before the ?. Left without a value, that part is refused.
     */
    const networkPart = (address: string) => address.slice(0, address.lastIndexOf('1')).toLowerCase();

    test('C92 a bitcoin: link with the address only in its network part asks how much', async ({ emptyWallet: glow }) => {
      const address = await glow.receiveAddress();
      const link = `bitcoin:?${networkPart(address)}=${address}`;

      await glow.openSend();
      await glow.send.enterDestination(link);

      await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });
      await expect(glow.send.amountInput).toHaveValue('');
      await glow.closeSheet();
    });

    test('C92 a bitcoin: link with its network part left empty is refused', async ({ emptyWallet: glow }) => {
      const address = await glow.receiveAddress();
      const link = `bitcoin:${address}?${networkPart(address)}`;

      await glow.openSend();
      await glow.send.enterDestination(link);

      await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 30_000 });
      await expect(glow.send.amountInput).toHaveCount(0);
    });

    test('C16 a bitcoin: link asking for more than 21 million bitcoin cannot be sent', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const link = `bitcoin:${await glow.receiveAddress()}?amount=21000001`;

      await glow.openSend();
      await glow.send.enterDestination(link);

      // The SDK Glow ships gives no reason; spark-sdk main says the funds are short.
      await expect(glow.send.message(PREPARE_FAILED).or(glow.send.insufficientFunds)).toBeVisible({ timeout: 60_000 });
      await expect(glow.send.confirmButton).toBeDisabled();
      await glow.closeSheet();
    });

    test("C18 a bc1q address reaches the amount step", {
      tag: '@mainnet',
      annotation: { type: 'needs', description: 'GLOW_OWN_BTC_BC1Q' },
    }, async ({ emptyWallet: glow }) => {
      // Glow's own addresses are another kind, so this is the tester's own, typed
      // and never sent to (2026-10-14).
      const address = ownBc1qAddress();
      test.skip(!address, OWN_BC1Q_MISSING);

      await glow.openSend();
      await glow.send.enterDestination(address!);

      await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
      await glow.closeSheet();
    });
  });

  test.describe('a destination typed or pasted', () => {
    test.beforeEach(async ({ fundedWallet: glow }) => {
      await glow.openSend();
    });

    test('C8 an invoice with stray whitespace is still understood', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(1_000);

      // Copying out of a chat window brings spaces and newlines with it.
      await glow.send.enterDestination(`  ${invoice}\n `);

      await expect(glow.send.destinationSummary).toBeVisible({ timeout: 30_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
    });

    test('C9 a lightning: link is understood', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(1_000);

      // What a website hands you when you click "pay with lightning".
      await glow.send.enterDestination(`lightning:${invoice}`);

      await expect(glow.send.destinationSummary).toBeVisible({ timeout: 30_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
    });

    test('C17 a pasted bitcoin: link carrying an amount goes straight to the delivery speeds', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      const sats = ONCHAIN_SATS;
      const link = `bitcoin:${await payee.receiveAddress()}?amount=${(sats / 1e8).toFixed(8)}`;

      // Pasted, as from a shop's checkout. A link that names its own amount
      // has nothing left to ask, so Glow goes on by itself to the delivery
      // speeds, with no Continue in between. Never sent.
      await glow.send.pasteDestination(link);
      await expect(glow.send.feeOptions).toHaveCount(3, { timeout: 60_000 });
      await expect(glow.send.continueButton, 'no Continue in between').toHaveCount(0);
      await expect(glow.send.errorBanner).toHaveCount(0);
      await glow.closeSheet();
    });

    test('C19 a lightning address that cannot be reached says so', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      // Well formed, but the domain does not exist. The app resolves lightning
      // addresses by fetching them, so this is a failed fetch rather than a
      // malformed input, and the message should not blame the user's typing.
      await glow.send.enterDestination('nobody@this-domain-does-not-exist-qa.invalid');

      await expect(glow.send.errorBanner).toBeVisible({ timeout: 30_000 });
    });

    /*
     * A real Lightning address is looked up, on any network, and only looked
     * up: nothing is paid. On mainnet it is wallet B's own (the tester,
     * 2026-10-12); regtest wallets have none, so there it is a public one.
     */
    const realAddress = async (glow: GlowApp, peer: GlowApp): Promise<string> =>
      glow.network === 'mainnet' ? lightningAddressOf(peer) : 'hello@getalby.com';

    test('C20 a real Lightning address opens its amount screen @smoke', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer }) => {
      const address = await realAddress(glow, fundedPeer);
      await glow.openSend();
      await glow.send.enterDestination(address);

      await expect(glow.send.lnurlAmountInput, 'the address should open its amount screen').toBeVisible({ timeout: 45_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
    });

    test('C21 a raw LNURL is understood', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer }) => {
      // The bech32 form a merchant's printed QR carries: the same real
      // address as C20, encoded.
      const lnurl = lnurlFor(await realAddress(glow, fundedPeer));
      await glow.openSend();
      await glow.send.enterDestination(lnurl);

      await expect(glow.send.lnurlAmountInput, 'the LNURL should open its amount screen').toBeVisible({ timeout: 45_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
    });

    test('C26 a Lightning address in capitals is understood', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer }) => {
      const address = (await realAddress(glow, fundedPeer)).toUpperCase();
      await glow.openSend();
      await glow.send.enterDestination(address);

      await expect(glow.send.lnurlAmountInput, 'the address should open its amount screen').toBeVisible({ timeout: 45_000 });
      await expect(glow.send.errorBanner).toHaveCount(0);
    });

    test('C26 a Lightning address with lightning: in front is refused', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer }) => {
      // lightning: belongs in front of an invoice, not an address.
      const address = `lightning:${await realAddress(glow, fundedPeer)}`;
      await glow.openSend();
      await glow.send.enterDestination(address);

      await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 45_000 });
      await expect(glow.send.lnurlAmountInput).toHaveCount(0);
    });

    test('C44 paying your own invoice goes through and costs only the fee', { tag: '@pair', annotation: costs(0, LIGHTNING_FEE_CAP) }, async ({ fundedWallet: glow }) => {
      /*
       * Glow has no check of its own. With Prefer Spark off, as every normal
       * user has it, the SDK hands the payment to the provider, which pays it:
       * on regtest (2026-10-18) "Payment Sent!", the amount out and straight
       * back in, the fee the only cost. With Prefer Spark on it is refused
       * instead: DEV-C80.
       */
      const amount = LIGHTNING_SATS;
      await glow.closeSheet();
      await glow.openReceive();
      const own = await glow.receive.createInvoice(amount);
      await glow.closeSheet();
      const before = await glow.wallet.balanceSats();

      await glow.openSend();
      await glow.send.enterDestination(own);
      await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
      const fee = await glow.send.feeSats();
      expect(fee, 'the fee is shown before paying').not.toBeNull();

      await glow.send.confirm();
      await expect(glow.send.success).toBeVisible({ timeout: 90_000 });
      await glow.closeSheet();

      await expect
        .poll(() => glow.wallet.balanceSats(), { timeout: 120_000, message: 'the amount comes back; only the fee is gone' })
        .toBe(before - fee!);
    });
  });

  /*
   * A Lightning address service, played inside the browser
   * (src/utils/lnurl.ts): looked up, and never paid. What a real one cannot
   * be made to do on demand, it does here.
   */
  test.describe('a Lightning address service, played', () => {
    /** Send open on the played address, at its amount screen. */
    async function openPlayed(glow: GlowApp): Promise<void> {
      await glow.openSend();
      await glow.send.enterDestination(PLAYED_LIGHTNING_ADDRESS);
      await expect(glow.send.lnurlAmountInput).toBeVisible({ timeout: 45_000 });
    }

    for (const [label, payment, said] of [
      ['an error of its own', { error: 'Glow QA played outage' }, `Could not get an invoice from ${PLAYED_DOMAIN}: Glow QA played outage. Try again later or ask the recipient.`],
      ['something that is not an answer', 'broken', `Could not read the reply from ${PLAYED_DOMAIN}. Ask the recipient for an invoice instead.`],
    ] as [string, PlayedPayment, string][]) {
      test(`C27 a service answering with ${label} is reported`, regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
        const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000_000, payment });
        try {
          await openPlayed(glow);
          await glow.send.lnurlAmountInput.pressSequentially(String(LIGHTNING_SATS), { delay: 50 });
          await glow.send.stepContinue.click();

          await expect(glow.send.message(said)).toBeVisible({ timeout: 30_000 });
          await expect(glow.send.confirmButton).toHaveCount(0);
          await glow.closeSheet();
        } finally {
          await stop();
        }
      });
    }

    for (const [label, typed, said] of [
      ['under', 50, 'Amount must be at least ₿100'],
      ['over', 500, 'Amount must be at most ₿200'],
    ] as [string, number, string][]) {
      test(`C28 an amount ${label} the service's limits is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
        const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 100, maxSats: 200 });
        try {
          await openPlayed(glow);
          await glow.send.lnurlAmountInput.pressSequentially(String(typed), { delay: 50 });
          await glow.send.stepContinue.click();

          await expect(glow.send.message(said)).toBeVisible({ timeout: 15_000 });
          await expect(glow.send.confirmButton).toHaveCount(0);
          await glow.closeSheet();
        } finally {
          await stop();
        }
      });
    }

    test('C95 in Arabic, the amount in a refusal keeps ₿ in front of its digits', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      /*
       * After Arabic letters the digits of "₿100" would run right to left
       * with the sentence and leave the sign behind them, "100₿"; Glow holds
       * ₿ and its digits together, left to right (glow-web #620). The refusal
       * is C28's, under the service's 100-sat floor, in Arabic picked in
       * Settings. Its words are Arabic, so the amount field is found by the
       * floor it carries and Continue by Glow's Arabic for it.
       */
      const page = glow.page;
      const stop = await playLightningAddress(page, PLAYED_LIGHTNING_ADDRESS, { minSats: 100, maxSats: 200 });
      try {
        await pickArabic(glow);
        await glow.openSend();
        await glow.send.enterDestination(PLAYED_LIGHTNING_ADDRESS);
        const amount = topSheet(page).locator('input[min="100"]');
        await expect(amount).toBeVisible({ timeout: 45_000 });
        await amount.pressSequentially('50', { delay: 50 });
        await topSheet(page).getByRole('button', { name: AR.continue, exact: true }).last().click();

        // The refusal is one sentence: Arabic words and ₿100 in the same text.
        // The quick amounts beside the field carry the floor too, without words.
        await expect
          .poll(() => amountInArabicText(topSheet(page), '100'), {
            timeout: 15_000,
            message: 'the amount in the refusal, read from left to right on screen: ₿, then the digits',
          })
          .toBe('₿100');
        await expect(glow.send.confirmButton).toHaveCount(0);

        await topSheet(page).getByRole('button', { name: AR.close, exact: true }).first().click({ timeout: 10_000 }).catch(() => {});
      } finally {
        await stop();
        // A sheet still open covers the menu the way back starts from; opening Glow again clears it.
        if (await topSheet(page).isVisible().catch(() => false)) await glow.reopen().catch(() => {});
        await backToEnglish(glow);
      }
    });

    test('C97 a LNURL whose service names an address on another domain is not shown as that address', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      /*
       * Any service can publish any address in its metadata. A bare LNURL
       * carries no address of its own, so Glow reads one from that metadata,
       * and only when it is on the service's own domain (glow-web 67978b9). The
       * played service names someone else's address: the amount screen is not
       * "Pay to" that address, and nothing is paid.
       */
      const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, {
        minSats: 1,
        maxSats: 1_000_000,
        identifier: 'someone@walletofsatoshi.com',
      });
      try {
        await glow.openSend();
        await glow.send.enterDestination(lnurlFor(PLAYED_LIGHTNING_ADDRESS));
        await expect(glow.send.lnurlAmountInput).toBeVisible({ timeout: 45_000 });

        await expect(topSheet(glow.page).getByText(/Pay to/), 'a foreign address is not shown as who is paid').toHaveCount(0);
        await expect(topSheet(glow.page).getByText('someone@walletofsatoshi.com')).toHaveCount(0);
        await glow.closeSheet();
      } finally {
        await stop();
      }
    });

    test('C29 a service invoice for another amount is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      // The service hands back wallet B's invoice for one sat more than was
      // asked: the one way a service could take more than agreed. Never paid.
      const asked = LIGHTNING_SATS;
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(asked + 1);
      await payee.closeSheet();

      const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000_000, payment: { invoice } });
      try {
        await openPlayed(glow);
        await glow.send.lnurlAmountInput.pressSequentially(String(asked), { delay: 50 });
        await glow.send.stepContinue.click();

        await expect(glow.send.message(PREPARE_FAILED)).toBeVisible({ timeout: 30_000 });
        await expect(glow.send.confirmButton).toHaveCount(0);
        await glow.closeSheet();
      } finally {
        await stop();
      }
    });

    test('C30 a comment stops at the length the service allows', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000, commentAllowed: 10 });
      try {
        await openPlayed(glow);
        await glow.send.comment.pressSequentially('x'.repeat(15), { delay: 30 });

        await expect(glow.send.comment).toHaveValue('x'.repeat(10));
        await expect(glow.send.message('10/10')).toBeVisible();
        await glow.closeSheet();
      } finally {
        await stop();
      }
    });
  });

  /*
   * A payment link: glow-app.co/?pay=… opens Send on what it carries, the way
   * an installed Glow is handed a bitcoin: link. Glow reads it once, then
   * wipes it from the address bar.
   */
  test.describe('a payment link', () => {
    test('C34 a payment link opens Send on its confirm step', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
      await payee.closeSheet();
      const before = await glow.wallet.balanceSats();

      await glow.reopen({ pay: invoice });

      // An invoice that names its amount has nothing left to ask: Send opens
      // straight on the confirm step, who and how much, with no Continue in
      // between. Send is ready, and it is not tapped.
      await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
      await expect(glow.send.destinationSummary).toBeVisible();
      await expect(glow.send.continueButton, 'no Continue in between').toHaveCount(0);
      await expect(glow.send.errorBanner).toHaveCount(0);
      await glow.closeSheet();
      expect(await glow.wallet.balanceSats(), 'nothing was sent, so nothing may leave').toBe(before);
    });

    test('C35 a payment link with nonsense is refused, and a reload does not bring it back', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      await glow.reopen({ pay: 'definitely-not-a-destination' });

      await expect(glow.send.errorBanner).toHaveText('Invalid payment destination', { timeout: 60_000 });
      await expect(glow.page, 'the link is wiped from the address bar').not.toHaveURL(/[?&]pay=/);

      await glow.page.reload({ waitUntil: 'domcontentloaded' });
      await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
      await glow.page.waitForTimeout(5_000);
      await expect(glow.send.heading, 'Send may not open again').toBeHidden();
    });
  });

  test.describe('with money in the wallet', () => {
    test.slow();

    test('C37 an on-chain address asks for an amount and shows the fee', { tag: '@pair' }, async ({
      fundedWallet: glow,
      fundedPeer: payee,
    }) => {
      const address = await payee.receiveAddress();

      await glow.openSend();
      await glow.send.enterDestination(address);

      await expect(glow.send.amountInput).toBeVisible();
      await glow.send.enterAmount(ONCHAIN_SATS);

      // An on-chain send prices the fee before it confirms: the fee step
      // comes between the amount and the confirmation, and Continue there
      // stays disabled until a rate is picked.
      await expect(glow.send.deliverySpeed).toBeVisible();
      await expect(glow.send.feeOptions).toHaveCount(3);
      await glow.send.chooseFee('Medium');

      await expect(glow.send.confirmButton).toBeVisible();
    });

    /*
     * Glow makes no invoice without an amount (B4), and the LNbits demo
     * refuses to, so the paid wallet makes one through the Breez SDK, opened
     * with its own stored phrase (src/utils/walletInvoice.ts), fresh each run
     * (2026-10-19). It is paid, 5 sats, like any payment between A and B:
     * the 5 arriving is also the proof the invoice was the paid wallet's.
     */
    test('C38 an invoice with no amount asks how much, and the payment arrives', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[[...lightningCost(), { type: 'needs', description: 'BREEZ_API_KEY' }],
   ].flat()] }, async ({ fundedWallet: glow, fundedPeer: payee }, testInfo) => {
      test.skip(!process.env.BREEZ_API_KEY, BREEZ_KEY_MISSING);
      // The paid wallet: B on mainnet; on regtest whichever of the pair is in the other browser.
      const phrase = glow.network === 'mainnet'
        ? await storedMainnetPhrase('mainnet:b')
        : await storedPhrase(pairKey(testInfo.project.name === 'pair-chrome' ? 'webkit' : 'chromium', 'regtest'), 'regtest');
      if (!phrase) throw new Error('The paid wallet has no stored phrase to open it with');
      const invoice = await amountlessInvoice(phrase, glow.network, `Glow QA C38 ${new Date().toISOString().slice(0, 16)}`);
      // Made by B itself, so the safety lock may let A pay it.
      if (glow.network === 'mainnet') rememberOwn(invoice, 'mainnet:b');
      const received = await payee.wallet.balanceSats();

      await glow.openSend();
      await glow.send.enterDestination(invoice);

      // Asked how much: the amount step, for the invoice, starting empty.
      await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });
      await expect(glow.send.amountStepDestination).toHaveText(invoice, { ignoreCase: true });
      await expect(glow.send.amountInput).toHaveValue('');

      await glow.send.amountInput.pressSequentially(String(LIGHTNING_SATS), { delay: 150 });
      await glow.send.stepContinue.click();
      await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
      await glow.send.confirm();

      await expect
        .poll(() => payee.wallet.balanceSats(), { timeout: 180_000, message: 'the 5 sats arrive in the paid wallet' })
        .toBe(received + LIGHTNING_SATS);
    });

    test('C39 a payment leaves one wallet and lands in the other @smoke', { tag: '@pair', annotation: lightningCost() }, async ({
      fundedWallet: glow,
      fundedPeer: payee,
    }) => {
      const amount = LIGHTNING_SATS;
      // Both windows on screen at once: a payment is one event with two sides,
      // and a send that leaves but never arrives has failed. Split across two
      // tests, neither could say that.
      await sideBySide(glow, payee);
      await labelPair(glow, payee);
      let invoice = '';
      const received = await payee.wallet.balanceSats();

      await test.step('the receiver asks to be paid', async () => {
        await payee.openReceive();
        invoice = await payee.receive.createInvoice(amount);
        await payee.closeSheet();
      });

      const before = await glow.wallet.balanceSats();

      await test.step('the sender pays it', async () => {
        await glow.openSend();
        await glow.send.enterDestination(invoice);
        await expect(glow.send.confirmButton).toBeEnabled();
        await glow.send.confirm();
      });

      await test.step('the money arrives', async () => {
        await expect
          .poll(() => payee.wallet.balanceSats(), { timeout: 180_000, message: 'receiver balance' })
          .toBe(received + amount);
        await expect(payee.wallet.transactions.first()).toBeVisible();
      });

      await test.step('the money left', async () => {
        await expect
          .poll(() => glow.wallet.balanceSats(), { timeout: 180_000, message: 'sender balance' })
          .toBeLessThan(before);
        await expect(glow.wallet.transactions.first()).toBeVisible();
      });
    });

    test('C40 the same invoice cannot be paid twice', { tag: '@pair', annotation: lightningCost() }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
      const amount = LIGHTNING_SATS;
      const received = await payee.wallet.balanceSats();
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(amount);
      await payee.closeSheet();

      await glow.openSend();
      await glow.send.enterDestination(invoice);
      await glow.send.confirm();
      await expect
        .poll(() => payee.wallet.balanceSats(), { timeout: 180_000 })
        .toBe(received + amount);

      const after = await glow.wallet.balanceSats();
      await glow.openSend();
      await glow.send.enterDestination(invoice);

      // Glow offers Send as for any invoice; the payment itself is refused,
      // in words a user can read, and no money moves.
      await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
      await glow.send.confirm();
      await expect(glow.send.failure).toBeVisible({ timeout: 120_000 });
      await expect(glow.send.failure).toContainText('Payment Failed');
      await expect(glow.send.failure).toContainText('This invoice has already been paid.');
      await glow.send.failure.getByRole('button', { name: 'Close', exact: true }).click();

      await glow.page.waitForTimeout(10_000);
      expect(await glow.wallet.balanceSats(), 'refused, so nothing may leave').toBe(after);
      expect(await payee.wallet.balanceSats(), 'and nothing more may arrive').toBe(received + amount);
    });

    test('C41 delivery speed changes what a Bitcoin address payment costs', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
      const address = await payee.receiveAddress();

      await glow.openSend();
      await glow.send.enterDestination(address);
      await glow.send.enterAmount(ONCHAIN_SATS);
      await expect(glow.send.deliverySpeed).toBeVisible();

      // Three rates, each carrying its own price in its label: Slow, Medium
      // and Fast. Reading the container's text says nothing — it holds all
      // three at once and does not change with the selection — so the prices
      // are read from the cards, and the selection from aria-pressed.
      await expect(glow.send.feeOptions).toHaveCount(3);
      const labels = await glow.send.feeOptions.allInnerTexts();
      const prices = labels.map(l => Number(l.replace(/[^\d]/g, '')));
      expect(prices.every(p => p > 0)).toBe(true);
      expect(new Set(prices).size).toBe(prices.length);

      // Paying more has to buy speed, or the choice is decoration.
      expect(Math.min(...prices)).toBeLessThan(Math.max(...prices));

      await glow.send.feeOptions.first().click();
      await expect(glow.send.feeOptions.first()).toHaveAttribute('aria-pressed', 'true');
      await glow.send.feeOptions.last().click();
      await expect(glow.send.feeOptions.last()).toHaveAttribute('aria-pressed', 'true');
      await expect(glow.send.feeOptions.first()).toHaveAttribute('aria-pressed', 'false');
    });

    test('C42 the fee breakdown adds up', { tag: '@pair' }, async ({ fundedWallet: glow, fundedPeer: payee, view }) => {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
      await payee.closeSheet();

      await glow.openSend();
      await glow.send.enterDestination(invoice);
      await expect(glow.send.confirmButton).toBeEnabled();

      // The breakdown has to add up in front of the user: what is being
      // sent, what it costs, and what leaves the wallet.
      await expect(glow.send.amountRow).toBeVisible();
      await expect(glow.send.feeRow).toBeVisible();
      await expect(glow.send.totalRow).toBeVisible();
      expect(await glow.send.breakdownAddsUp()).toBe(true);

      await view.check('send, fee breakdown');
    });

    test('C43 a payment that cannot be made is refused, not swallowed', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
      const before = await glow.wallet.balanceSats();

      await glow.openSend();
      // An invoice from a network this wallet cannot reach.
      await glow.send.enterDestination(
        'lnbc1pjfake0pp5qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqsp5qqqqqq'
      );

      await expect(glow.send.errorBanner).toBeVisible();
      expect(await glow.wallet.balanceSats()).toBe(before);
    });

    test('C48 backing out at the last step sends nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
      fundedWallet: glow,
      fundedPeer: payee,
    }) => {
      const before = await reading(glow, payee);

      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(LIGHTNING_SATS);
      await payee.closeSheet();

      // All the way to the last step, where Send is ready to tap, and out from
      // there with the sheet's close button: not backing out of each step on
      // the way (2026-10-18).
      await glow.openSend();
      await glow.send.enterDestination(invoice);
      await expect(glow.send.confirmButton).toBeEnabled();
      await glow.closeSheet();
      await expect(glow.send.confirmButton).toBeHidden();
      await expect(glow.wallet.balance).toBeVisible();

      const after = await settle(glow, payee);
      expect(after.sender, 'nothing was sent, so nothing may leave').toBe(before.sender);
      expect(after.receiver, 'nothing was sent, so nothing may arrive').toBe(before.receiver);
    });

    /*
     * #544 with SDK #1279: an invoice that expires after Send took it is
     * caught again, at the amount step's Continue and at Send. Glow makes
     * invoices that live far longer, so the paid wallet makes one through the
     * Breez SDK that lives 90 seconds (src/utils/walletInvoice.ts), and the
     * test waits it out on the step. Should the check fail, the 5 sats go to
     * the paid wallet, inside the pair.
     */
    for (const [label, amountSats] of [
      ['while the amount is typed', undefined],
      ['on the confirm step, before Send', LIGHTNING_SATS],
    ] as [string, number | undefined][]) {
      test(`C79 an invoice that expires ${label} is refused, and nothing is paid`, {
        tag: ['@regtest', '@pair'],
        annotation: [
          regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation,
          ...(amountSats ? lightningCost() : []),
          { type: 'needs', description: 'BREEZ_API_KEY' },
        ],
      }, async ({ fundedWallet: glow, fundedPeer: payee }, testInfo) => {
        test.skip(!process.env.BREEZ_API_KEY, BREEZ_KEY_MISSING);
        test.slow();
        // The paid wallet: B on mainnet; on regtest whichever of the pair is in the other browser.
        const phrase = glow.network === 'mainnet'
          ? await storedMainnetPhrase('mainnet:b')
          : await storedPhrase(pairKey(testInfo.project.name === 'pair-chrome' ? 'webkit' : 'chromium', 'regtest'), 'regtest');
        if (!phrase) throw new Error('The paid wallet has no stored phrase to open it with');
        const before = await reading(glow, payee);
        const invoice = await walletInvoice(phrase, glow.network, {
          description: `Glow QA C79 ${new Date().toISOString().slice(0, 16)}`,
          amountSats,
          expirySecs: EXPIRING_SECS,
        });
        // Made before this moment, so it is surely expired by the time it says.
        const expired = Date.now() + (EXPIRING_SECS + 5) * 1000;
        if (glow.network === 'mainnet') rememberOwn(invoice, 'mainnet:b');

        await glow.openSend();
        await glow.send.enterDestination(invoice);

        if (amountSats) {
          await expect(glow.send.confirmButton, 'the confirm step should be reached before it expires').toBeEnabled({ timeout: 60_000 });
          await glow.page.waitForTimeout(Math.max(0, expired - Date.now()));
          await glow.send.confirm();
          await expect(glow.send.failure).toBeVisible({ timeout: 120_000 });
          await expect(glow.send.failure).toContainText(INVOICE_EXPIRED);
          await glow.send.failure.getByRole('button', { name: 'Close', exact: true }).click();
        } else {
          await expect(glow.send.amountInput, 'the amount step should be reached before it expires').toBeVisible({ timeout: 60_000 });
          await glow.send.amountInput.pressSequentially(String(LIGHTNING_SATS), { delay: 150 });
          await glow.page.waitForTimeout(Math.max(0, expired - Date.now()));
          await glow.send.stepContinue.click();
          await expect(glow.send.errorBanner).toHaveText(INVOICE_EXPIRED, { timeout: 60_000 });
          await glow.closeSheet();
        }

        const after = await settle(glow, payee);
        expect(after.sender, 'refused, so nothing may leave').toBe(before.sender);
        expect(after.receiver, 'refused, so nothing may arrive').toBe(before.receiver);
      });
    }
  });

  test('C45 a QR carrying an invoice is paid over Lightning', { tag: ['@regtest', '@pair'], annotation: [regtestOnly(NOT_ON_MAINNET.catalogSplit).annotation, ...[lightningCost()].flat()] }, async ({ fundedWallet: glow, fundedPeer: payee }) => {
    test.slow();
    const amount = LIGHTNING_SATS;
    /*
     * `bitcoin:<address>?lightning=<invoice>` must be paid over Lightning,
     * not on-chain, which is slower and costs chain fees (#419). The tell is
     * the arrival: Lightning settles inside the test, an on-chain send would
     * still be unconfirmed.
     */
    await sideBySide(glow, payee);
    await labelPair(glow, payee);
    const received = await payee.wallet.balanceSats();

    const address = await payee.receiveAddress();
    await payee.openReceive();
    const invoice = await payee.receive.createInvoice(amount, 'Unified QR');
    await payee.closeSheet();

    const unified = `bitcoin:${address}?lightning=${invoice}`;
    await glow.openSend();
    await glow.send.enterDestination(unified);
    await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
    await glow.send.confirm();

    // Lightning settles in seconds. An on-chain payment would sit unconfirmed
    // until a block, well past this.
    await expect
      .poll(() => payee.wallet.balanceSats(), {
        timeout: 120_000,
        intervals: [1_000, 2_000, 5_000],
        message: 'a unified QR should settle over Lightning, not wait on a block',
      })
      .toBe(received + amount);
  });

  test('C46 a sheet step goes back through the header arrow', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
    fundedWallet: glow,
    fundedPeer: payee,
    view,
  }) => {
    test.slow();
    /*
     * The back action is the arrow in the sheet header, so the main button
     * spans the full width (#420). Both halves are asserted: the arrow works,
     * and no Back button sits beside Continue.
     */
    await sideBySide(glow, payee);
    const address = await payee.receiveAddress();

    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });

    const sheet = glow.page.locator('[data-sheet-state="open"]').last();
    await expect(
      sheet.getByRole('button', { name: 'Back', exact: true }),
      'the step should offer the header arrow',
    ).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: /^Back$/ }),
      'exactly one Back, in the header, not a second beside the call to action',
    ).toHaveCount(1);
    await view.check('send amount step, back in the header');

    await sheet.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      glow.send.destinationInput,
      'the arrow should return to the destination step',
    ).toBeVisible({ timeout: 30_000 });
  });

  /**
   * The confirm step gives the total in sats and, under it, the same total in
   * the currency the balance shows, "~$0.09", at the current rate (glow-web
   * #592). B's invoice is for 100 sats: a few cents at any rate seen, so the
   * line always has something to show (a total under half a cent has none).
   * It is never paid: Send is left untapped.
   */
  test.describe('the total in money on the confirm step', () => {
    const CONFIRM_SATS = 100;

    /** Wallet A on the confirm step for B's invoice, Send ready and not tapped. */
    async function onConfirmStep(glow: GlowApp, payee: GlowApp): Promise<void> {
      await payee.openReceive();
      const invoice = await payee.receive.createInvoice(CONFIRM_SATS);
      await payee.closeSheet();
      await glow.openSend();
      await glow.send.enterDestination(invoice);
      await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
      await expect(glow.send.totalRow).toBeVisible();
    }

    test('C94 in dollars, the total also reads in dollars, at the current rate', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({
      fundedWallet: glow,
      fundedPeer: payee,
      view,
    }) => {
      await onConfirmStep(glow, payee);

      await expect(glow.send.fiatEquivalent).toHaveText(/^~\s?\$\d+\.\d{2}$/, { timeout: 30_000 });
      const dollars = Number(((await glow.send.fiatEquivalent.textContent()) ?? '').replace(/[^\d.]/g, ''));
      const total = await glow.send.totalSats();
      expect(total, 'the total in sats').not.toBeNull();
      const perUsd = await satsPerUsd();
      if (perUsd === null) {
        test.info().annotations.push({ type: 'note', description: 'No exchange answered: the dollars were not checked against the rate.' });
      } else {
        const expected = total! / perUsd;
        expect(
          Math.abs(dollars - expected),
          `${total} sats shown as $${dollars}; about $${expected.toFixed(4)} at the exchanges' rate`,
        ).toBeLessThanOrEqual(Math.max(0.01, expected * 0.05));
      }
      await view.check('send confirm, the total in dollars');
      await glow.closeSheet();
    });

    test('C94 in euros, the total also reads in euros', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await glow.showOnlyCurrency('EUR');
      await onConfirmStep(glow, payee);

      await expect(glow.send.fiatEquivalent).toHaveText(/^~\s?€\d+\.\d{2}$/, { timeout: 30_000 });
      await glow.closeSheet();
      await glow.backToUsd();
    });

    test('C94 with no currency chosen, the total reads in sats alone', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, fundedPeer: payee }) => {
      await glow.openSettings();
      await glow.settings.fiatCurrencies.click();
      await glow.fiat.heading.waitFor();
      await glow.fiat.deselectAll();
      await glow.fiat.close();
      await glow.settings.close();
      await onConfirmStep(glow, payee);

      // The step has settled (Send ready, the breakdown shown); the rates get a
      // moment, as a line would come with them, and it must still be absent.
      await glow.page.waitForTimeout(5_000);
      await expect(glow.send.fiatEquivalent, 'no money line without a currency').toHaveCount(0);
      await glow.closeSheet();
      await glow.backToUsd();
    });
  });

  test('C96 the send amount steps through every chosen currency, from the one the balance shows', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow, view }) => {
    /*
     * A Bitcoin or Lightning send starts in sats; the unit beside the amount
     * then goes to the currency the balance shows, each other one chosen, and
     * back to ₿, as Receive does (B29, glow-web #625). Dollars and euros are
     * chosen, dollars first, and the amount under the balance is tapped to
     * euros, so the steps are ₿, €, $, ₿, not the order chosen. The field
     * asks for the amount in the currency on the unit. Nothing is sent: the
     * destination is the wallet's own Bitcoin address, as C14.
     */
    await glow.showOnlyCurrency('USD');
    await glow.openSettings();
    await glow.settings.fiatCurrencies.click();
    await glow.fiat.waitForList();
    // A tap can miss (Safari), as chooseOnly knows: the euro is tapped until it shows ticked.
    await expect(async () => {
      if (!(await glow.fiat.isSelected('EUR'))) await glow.fiat.currency('EUR').click();
      expect(await glow.fiat.isSelected('EUR')).toBe(true);
    }).toPass({ timeout: 15_000 });
    expect(await glow.fiat.selectedOrder()).toEqual(['USD', 'EUR']);
    await glow.fiat.close();
    await glow.settings.close();

    // The balance in euros: one tap on the amount under it (G6).
    await expect.poll(() => glow.wallet.displayedFiat(), { timeout: 30_000 }).toBe('$');
    await glow.wallet.fiatAmount.click();
    await expect
      .poll(() => glow.wallet.displayedFiat(), { timeout: 5_000, message: 'the balance should show euros' })
      .toBe('€');

    const address = await glow.receiveAddress();
    await glow.openSend();
    await glow.send.enterDestination(address);
    await expect(glow.send.amountInput, 'the amount step should be reached').toBeVisible({ timeout: 60_000 });

    await expect(glow.send.amountUnit).toHaveText('₿', { timeout: 30_000 });
    await expect(glow.send.amountInput).toHaveAttribute('placeholder', 'Enter amount in sats');
    for (const [from, unit, asked] of [['₿', '€', 'EUR'], ['€', '$', 'USD'], ['$', '₿', 'sats']] as const) {
      await glow.send.amountUnit.click();
      await expect(glow.send.amountUnit, `the unit after ${from}`).toHaveText(unit);
      await expect(glow.send.amountInput).toHaveAttribute('placeholder', `Enter amount in ${asked}`);
    }
    await view.check('send amount, back on bitcoin');

    await glow.closeSheet();
    await glow.backToUsd();
  });
});

/**
 * Paying a Lightning address beyond the pair: the tester's own
 * (GLOW_OWN_LN_ADDRESS in .env), so the 5 sats are theirs rather than lost. It is
 * a Spark wallet like A and B, but not one of ours, reached the way a user
 * reaches anyone: by typing their address. Its address resolves only on
 * mainnet, so this is mainnet's.
 *
 * Paying a wallet outside Spark altogether is not done on mainnet (the tester,
 * 2026-10-12). It is a local flow, against the local environment's own SSP
 * and Lightning node, once glow-web #507 is merged.
 *
 * Glow's success screen is the proof of arrival: a Lightning payment only
 * succeeds once the receiver has released its proof of payment.
 */
test.describe('C. Sending bitcoin: beyond the pair', { tag: ['@mainnet', '@pair'] }, () => {
  test('C47 a payment to a Lightning address beyond the pair arrives', {
    // The 5 sats go to the tester's own wallet, not back to A, so they count as spent.
    annotation: [...costs(0, LIGHTNING_SATS + LIGHTNING_FEE_CAP), { type: 'needs', description: 'GLOW_OWN_LN_ADDRESS' }],
  }, async ({ fundedWallet: glow }) => {
    const address = ownLightningAddress();
    test.skip(!address, OWN_LN_MISSING);
    const before = await glow.wallet.balanceSats();

    await glow.openSend();
    await glow.send.payLightningAddress(address!, LIGHTNING_SATS);
    await glow.closeSheet();

    await expect
      .poll(() => glow.wallet.balanceSats(), { timeout: 120_000, message: 'balance after paying out' })
      .toBeLessThanOrEqual(before - LIGHTNING_SATS);
    const fee = before - LIGHTNING_SATS - (await glow.wallet.balanceSats());
    expect(fee, 'the fee for 5 sats should be a few sats, not a fortune').toBeLessThanOrEqual(LIGHTNING_FEE_CAP);
    await expect(glow.wallet.transactions.first()).toBeVisible();
  });
});

/**
 * Developer options that change how a payment is made. Behind ?dev=true, so
 * run only with `npm run qa:dev`: on mainnet, wallet A in both browsers, where
 * it costs nothing because the payment is refused before any money moves;
 * on the regtest pair when mainnet cannot have it.
 */
test.describe('C. Sending bitcoin: developer options @dev', () => {
  test('DEV-C80 with Prefer Spark on, paying your own invoice is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit, '@pair'), async ({ fundedWallet: glow }) => {
    /*
     * Prefer Spark puts the wallet's own Spark address in the invoices it
     * makes and pays over Spark when it can, and the SDK refuses a Spark
     * payment to yourself. On regtest (2026-10-18) the last screen offers
     * Send with no fee, and Send ends in "Payment Failed". C44 is the same with
     * the switch off.
     */
    await glow.reopen({ dev: true });
    await glow.setPreferSpark(true);

    // Made after the switch: only then does it carry the wallet's own address.
    await glow.openReceive();
    const own = await glow.receive.createInvoice(LIGHTNING_SATS);
    await glow.closeSheet();
    const before = await glow.wallet.balanceSats();

    await glow.openSend();
    await glow.send.enterDestination(own);
    await expect(glow.send.confirmButton).toBeEnabled({ timeout: 60_000 });
    await glow.send.confirm();

    await expect(glow.send.failure).toBeVisible({ timeout: 90_000 });
    await expect(glow.send.failure).toContainText('The payment did not go through. Your funds were not sent.');
    await glow.send.failure.getByRole('button', { name: 'Close', exact: true }).click();

    await glow.page.waitForTimeout(5_000);
    expect(await glow.wallet.balanceSats(), 'refused, so nothing may leave').toBe(before);

    // Back off on screen, as a normal user has it.
    await glow.setPreferSpark(false);
  });
});

import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { addPasskeyDevice, PASSKEY_CHROME_ONLY } from '../../src/utils/passkey';

/**
 * Group A: getting in and staying signed in.
 *
 * The one group whose tests open, create or restore a wallet of their own, or
 * log out (2026-10-13). Every other group borrows a wallet that is
 * already open and only goes back to its home screen between tests.
 *
 * This file is the first time in: making a wallet, with a passkey or with the
 * twelve words, and restoring one. Both first runs are real: a passkey device
 * never sees a recovery phrase, and a device without one gets the twelve words.
 */

test.describe('A. Getting in and staying signed in: the first time', () => {
  test('A1 the first screen offers a way in and a way back @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    await glow.open();

    await expect(glow.landing.heading).toBeVisible();
    await expect(glow.landing.tagline).toHaveText('Powered by Breez SDK');
    await expect(glow.landing.createWallet).toHaveText('Get Started');
    await expect(glow.landing.restoreWallet).toHaveText('Restore from Backup');

    await view.check('landing');
  });

  test('A2 a passkey device goes straight to a working wallet @smoke', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({
    glow,
    view,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', PASSKEY_CHROME_ONLY);
    await addPasskeyDevice(glow.page);
    await glow.open();

    await glow.landing.createWallet.click();

    // No phrase, no confirmation step: the wallet is simply there.
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    await expect(glow.generate.confirmSaved).toHaveCount(0);
    expect(await glow.wallet.balanceSats()).toBe(0);

    await view.check('wallet home, new via passkey');
  });

  test('A3 a device without passkeys gets the twelve words, then an empty wallet @smoke', async ({ glow, view }) => {
    await glow.open();
    await glow.landing.createWallet.click();

    await expect(glow.generate.heading).toBeVisible();
    await expect(glow.generate.instruction).toBeVisible();
    await expect(glow.generate.warningHeading).toBeVisible();
    await expect(glow.generate.wordPositions).toHaveCount(12);
    await expect(glow.generate.confirmSaved).toBeVisible();
    await view.check('recovery phrase');

    // Confirmed: the new wallet reads zero and says plainly there is nothing yet.
    await glow.generate.confirmSaved.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    expect(await glow.wallet.balanceSats()).toBe(0);
    await expect(glow.wallet.emptyState).toBeVisible();
    await expect(glow.wallet.emptyStateHeading).toBeVisible();
    await expect(glow.wallet.transactions).toHaveCount(0);
    await view.check('wallet home, empty');
  });

  test('A4 copying the phrase gives all twelve words', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.landing.createWallet.click();
    await expect(glow.generate.heading).toBeVisible();

    const phrase = await glow.generate.copiedPhrase();

    // Shape only. The words are never logged, named in a test title, or
    // written anywhere a person would read them.
    expect(phrase.split(/\s+/)).toHaveLength(12);
    expect(phrase).toMatch(/^[a-z]+(?: [a-z]+){11}$/);
  });

  test('A5 a passkey that cannot be used offers the recovery phrase instead', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({
    glow,
    view,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', PASSKEY_CHROME_ONLY);
    // A device that can authenticate but cannot derive a key: Glow needs PRF,
    // and an older authenticator does not have it.
    await addPasskeyDevice(glow.page, { prf: false });
    await glow.open();

    await glow.landing.createWallet.click();

    // Told so by name, offered another provider, and offered the phrase.
    await expect(glow.page.getByText('Passkey Not Supported')).toBeVisible({ timeout: 60_000 });
    await expect(glow.page.getByRole('button', { name: 'Try Another Provider' })).toBeVisible();
    const fallback = glow.page.getByRole('button', { name: 'Continue with Recovery Phrase' });
    await expect(fallback).toBeVisible();

    await view.check('passkey failed');

    await fallback.click();
    await expect(glow.generate.wordPositions).toHaveCount(12);
  });

  test('A6 a new recovery-phrase wallet warns that the web is less safe', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    test.slow();
    await glow.open();
    await glow.landing.createWallet.click();

    const notice = glow.page.getByText('Security Notice');
    await expect(notice, 'creating a phrase wallet on the web should carry the warning')
      .toBeVisible({ timeout: 30_000 });
    await expect(glow.page.getByText(/less secure/i)).toBeVisible();
    await expect(
      glow.page.getByText(/chance your money will be lost/i),
      'the warning should say plainly what is at stake',
    ).toBeVisible();

    await view.check('security notice, creating a wallet');
  });

  test('A7 a refresh on the recovery phrase screen creates nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    test.slow();
    await glow.open();
    await glow.landing.createWallet.click();
    await expect(glow.generate.heading).toBeVisible();

    await glow.page.reload({ waitUntil: 'domcontentloaded' });

    // The phrase was never confirmed, so no wallet should exist. Landing in a
    // wallet whose phrase the user never wrote down is how funds are lost.
    await expect(glow.landing.createWallet).toBeVisible({ timeout: 90_000 });
    await expect(glow.wallet.balance).toHaveCount(0);
  });

  test('A8 restoring returns the same wallet, not a new one @smoke', regtestOnly(NOT_ON_MAINNET.newWallet), async ({ glow }) => {
    await glow.open();
    await glow.landing.createWallet.click();
    const phrase = await glow.generate.copiedPhrase();
    await glow.generate.confirmSaved.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    const before = await glow.walletIdentity();

    await glow.logOut();
    await glow.restoreWallet(phrase);
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    expect(await glow.walletIdentity()).toBe(before);
  });

  test('A9 restoring a wallet carries the same warning', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    test.slow();
    await glow.open();
    await glow.landing.restoreWallet.click();

    await expect(glow.page.getByText('Security Notice')).toBeVisible({ timeout: 30_000 });
    await expect(glow.page.getByText(/less secure/i)).toBeVisible();
    await view.check('security notice, restoring a wallet');
  });

  test('A10 too few words is rejected on length', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow, view }) => {
    await glow.open();
    await glow.landing.restoreWallet.click();
    await glow.restore.phraseInput.fill('abandon abandon abandon');
    await glow.restore.confirm.click();

    await expect(
      glow.page.getByText('Please enter a valid 12 or 24-word recovery phrase')
    ).toBeVisible();
    await expect(glow.restore.heading).toBeVisible();

    await view.check('restore, wrong length');
  });

  test('A11 twelve words that are not phrase words are rejected', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.landing.restoreWallet.click();
    await glow.restore.phraseInput.fill('zzzz yyyy xxxx wwww vvvv uuuu tttt ssss rrrr qqqq pppp oooo');
    await glow.restore.confirm.click();

    await expect(
      glow.page.getByText('Invalid recovery phrase. Please check your words and try again.')
    ).toBeVisible();
  });

  test('A12 real words in the wrong order are rejected, not silently accepted', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.landing.restoreWallet.click();
    // Twelve real words whose checksum does not add up. If this opened an
    // empty wallet instead of erroring, a mistyped phrase would look exactly
    // like money disappearing.
    await glow.restore.phraseInput.fill('abandon '.repeat(12).trim());
    await glow.restore.confirm.click();

    await expect(
      glow.page.getByText('Invalid recovery phrase. Please check your words and try again.')
    ).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });

  test('A13 backing out of either route creates nothing', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();

    await glow.landing.restoreWallet.click();
    await expect(glow.restore.phraseInput).toBeVisible();
    await glow.restore.goBack.click();
    await expect(glow.landing.createWallet).toBeVisible();

    await glow.landing.createWallet.click();
    await expect(glow.generate.heading).toBeVisible();
    await glow.generate.goBack.click();
    await expect(glow.landing.createWallet).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });

  test('A14 the restore button waits for something to restore', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.open();
    await glow.landing.restoreWallet.click();

    await expect(glow.restore.confirm).toBeDisabled();
    await glow.restore.phraseInput.fill('abandon');
    await expect(glow.restore.confirm).toBeEnabled();
    await glow.restore.phraseInput.fill('');
    await expect(glow.restore.confirm).toBeDisabled();
  });
});

/**
 * A phrase typed the way people really type it: too few words, too many,
 * numbered, oddly spaced. Each either restores the same wallet or is refused.
 */
test.describe('A. Getting in and staying signed in: a recovery phrase typed in', () => {
  test.beforeEach(async ({ glow }) => {
    await glow.open();
    await glow.landing.restoreWallet.click();
    await expect(glow.restore.phraseInput).toBeVisible();
  });

  test('A15 a 24-word phrase is accepted, not just 12', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    // The screen offers both lengths, so both have to work.
    await glow.restore.phraseInput.fill(`${'abandon '.repeat(23)}art`);
    await glow.restore.confirm.click();

    await expect(
      glow.page.getByText('Please enter a valid 12 or 24-word recovery phrase')
    ).toHaveCount(0);
  });

  for (const [label, phrase] of [
    ['eleven words', 'abandon '.repeat(11).trim()],
    ['thirteen words', 'abandon '.repeat(13).trim()],
  ] as const) {
    test(`A16 ${label} is rejected on length`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
      await glow.restore.phraseInput.fill(phrase);
      await glow.restore.confirm.click();

      await expect(glow.page.getByText('Please enter a valid 12 or 24-word recovery phrase')).toBeVisible();
      await expect(glow.restore.heading).toBeVisible();
      await expect(glow.wallet.balance).toHaveCount(0);
    });
  }

  test('A16 nothing but spaces cannot be restored', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    await glow.restore.phraseInput.fill('      ');

    await expect(glow.restore.confirm).toBeDisabled();
  });

  test('A17 a phrase pasted with its numbering still attached is refused', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    // Glow takes the numbers for words, so the phrase is not one it knows:
    // refused, and no wallet opened in its place.
    await glow.restore.phraseInput.fill(
      '1. abandon 2. abandon 3. abandon 4. abandon 5. abandon 6. abandon ' +
        '7. abandon 8. abandon 9. abandon 10. abandon 11. abandon 12. about'
    );
    await glow.restore.confirm.click();

    await expect(
      glow.page.getByText('Invalid recovery phrase. Please check your words and try again.')
    ).toBeVisible({ timeout: 30_000 });
    await expect(glow.restore.heading).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });

  test('A18 stray spacing and capitals do not change the wallet', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    // A phrase is words, not formatting. Two spellings of the same phrase
    // must reach the same wallet or a user restoring from a written note
    // lands somewhere empty and believes their money is gone.
    const tidy = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    await glow.restore.phraseInput.fill(tidy);
    await glow.restore.confirm.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });
    const first = await glow.walletIdentity();

    await glow.logOut();
    await glow.landing.restoreWallet.click();
    await glow.restore.phraseInput.fill(`  ABANDON   ${tidy.slice(8).toUpperCase()}  `);
    await glow.restore.confirm.click();
    await expect(glow.wallet.balance).toBeVisible({ timeout: 90_000 });

    expect(await glow.walletIdentity()).toBe(first);
  });

  test('A29 a valid 18-word phrase is refused: Glow takes 12 or 24', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ glow }) => {
    // A real phrase of a length Glow does not restore (BIP 39's own example).
    await glow.restore.phraseInput.fill(`${'abandon '.repeat(17)}agent`);
    await glow.restore.confirm.click();

    await expect(glow.page.getByText('Please enter a valid 12 or 24-word recovery phrase')).toBeVisible();
    await expect(glow.restore.heading).toBeVisible();
    await expect(glow.wallet.balance).toHaveCount(0);
  });
});

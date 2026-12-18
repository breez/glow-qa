import { test, expect } from '../../src/fixtures/glow';
import type { GlowApp } from '../../src/pages/GlowApp';
import { topSheet } from '../../src/pages/sheet';
import { LIGHTNING_SATS, lightningCost, NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';
import { sameBreezAccount } from '../../src/utils/safety';
import { playLightningAddress, PLAYED_LIGHTNING_ADDRESS } from '../../src/utils/lnurl';

/**
 * Group C: contacts. The after-payment offer is mainnet only; the form that
 * adds one by hand runs anywhere (C68 to C70, at the end).
 *
 * Glow offers to remember someone only after paying a **Lightning address**,
 * only when that address is not a contact already, and only once the send
 * sheet is closed (`SendPaymentDialog`'s `lightningAddressForSave`, raised on
 * close). Regtest has no address service, so these live on mainnet:
 * wallet A pays wallet B's Lightning address, 5 sats a time. What B receives
 * stays in B until the tester says where it goes.
 *
 * Contacts are kept by the SDK and follow the wallet from run to run. So each
 * test starts and ends by forgetting B: a contact left behind would stop the
 * offer for every test after it, and for every run after that.
 */

const AMOUNT = LIGHTNING_SATS;
const cost = { annotation: lightningCost() };

async function lightningAddressOf(wallet: GlowApp): Promise<string> {
  await wallet.openReceive();
  const address = await wallet.receive.copyLightningAddress();
  await wallet.closeSheet();
  return address;
}

/** Pay, then close Send the way a user does: that is when the offer comes. */
async function payAndClose(glow: GlowApp, address: string): Promise<void> {
  await glow.openSend();
  await glow.send.payLightningAddress(address, AMOUNT);
  await glow.closeSheet();
}

/**
 * Delete every contact saved for this address, through Send's contact list:
 * on breez.cash and on breez.tips alike, the same account (#550), so one
 * saved before the move can't linger.
 */
async function forget(glow: GlowApp, address: string): Promise<void> {
  const same = sameBreezAccount(address);
  await glow.openSend();
  await glow.send.contactsButton.click();
  // The list spins until the wallet's first sync ends (ContactsSubView); counted before that, it is empty.
  await expect(glow.contacts.rows.first().or(glow.contacts.emptyList)).toBeVisible({ timeout: 90_000 });
  const sheet = topSheet(glow.page);
  const rows = sheet
    .locator('div')
    .filter({ hasText: new RegExp(same.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i') })
    .filter({ has: glow.page.getByRole('button', { name: /^Delete / }) });
  for (let i = 0; i < 5 && (await rows.count()) > 0; i++) {
    await rows.last().getByRole('button', { name: /^Delete / }).click();
    await glow.page.getByRole('button', { name: 'Delete', exact: true }).click();
    await glow.page.waitForTimeout(1_000);
  }
  await glow.goHome();
}

test.describe('C. Sending bitcoin: contacts', { tag: ['@mainnet', '@pair'] }, () => {
  test.slow();

  let payee = '';

  test.beforeEach(async ({ fundedWallet: glow, fundedPeer }) => {
    payee ||= await lightningAddressOf(fundedPeer);
    await forget(glow, payee);
  });

  test.afterEach(async ({ fundedWallet: glow }) => {
    await forget(glow, payee).catch(() => {});
  });

  test('C64 paying someone new offers to remember them', cost, async ({ fundedWallet: glow, view }) => {
    await payAndClose(glow, payee);

    // Being offered to remember who you paid is the whole feature, and the
    // offer has to say who.
    await expect(glow.contacts.savePrompt).toBeVisible({ timeout: 30_000 });
    await expect(glow.page.getByText(payee).first()).toBeVisible();

    await view.check('save contact offer');
  });

  test('C65 a saved contact appears in Contacts', cost, async ({ fundedWallet: glow }) => {
    const name = `QA payee ${Date.now()}`;
    await payAndClose(glow, payee);
    await expect(glow.contacts.savePrompt).toBeVisible({ timeout: 30_000 });
    await glow.contacts.save(name);

    await glow.goHome();
    await glow.openSend();
    await glow.send.contactsButton.click();
    // By its row in the list: the name is also on every payment made to it ("Pay to …").
    await expect(topSheet(glow.page).getByRole('button', { name: `Edit ${name}`, exact: true })).toBeVisible({ timeout: 90_000 });
  });

  test('C66 sending to a saved contact fills the destination in', cost, async ({ fundedWallet: glow }) => {
    const name = `QA payee ${Date.now()}`;
    await payAndClose(glow, payee);
    await expect(glow.contacts.savePrompt).toBeVisible({ timeout: 30_000 });
    await glow.contacts.save(name);

    await glow.goHome();
    await glow.openSend();
    await glow.send.contactsButton.click();
    await topSheet(glow.page).getByText(name, { exact: true }).click({ timeout: 90_000 });

    // Back on the destination step with the contact in place, by name and
    // address, and Continue ready.
    const sheet = topSheet(glow.page);
    await expect(sheet.getByText(name, { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(sheet.getByText(payee, { exact: true })).toBeVisible();
    await expect(glow.send.continueButton).toBeEnabled();
  });

  test('C67 declining to save a contact saves nothing', cost, async ({ fundedWallet: glow }) => {
    await payAndClose(glow, payee);
    await expect(glow.contacts.savePrompt).toBeVisible({ timeout: 30_000 });
    await glow.contacts.decline();

    await glow.goHome();
    await glow.openSend();
    await glow.send.contactsButton.click();
    await expect(topSheet(glow.page).getByText(payee)).toHaveCount(0);
  });
});

/**
 * Adding a contact by hand: Send → Contacts → Add, a name and a Lightning
 * address, Save. A normal user reaches it without paying anyone (the tester,
 * 2026-10-18; checked in the live glow-app.co code). Save checks the name,
 * then the address, then its format, before anything is looked up, so none
 * of these four reaches the network. Each is its own test, so a failure
 * names the case.
 */
test.describe('C. Sending bitcoin: a contact added by hand', () => {
  test('C68 a contact added by hand can be edited and deleted', regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
    /*
     * At the played address (src/utils/lnurl.ts), which Glow looks up on Save
     * like any other and which belongs to nobody. Each change is checked
     * after leaving the list and coming back to it.
     */
    const stop = await playLightningAddress(glow.page, PLAYED_LIGHTNING_ADDRESS, { minSats: 1, maxSats: 1_000 });
    const sheet = topSheet(glow.page);
    const row = (name: string) => sheet.getByRole('button', { name: `Edit ${name}`, exact: true });
    const comeBack = async () => {
      await glow.contacts.listBack.click();
      await glow.send.contactsButton.click();
    };
    try {
      await glow.openSend();
      await glow.send.contactsButton.click();

      // Added.
      await glow.contacts.addButton.click();
      await glow.contacts.formName.pressSequentially('QA added', { delay: 50 });
      await glow.contacts.formAddress.pressSequentially(PLAYED_LIGHTNING_ADDRESS, { delay: 20 });
      await glow.contacts.saveButton.click();
      await expect(row('QA added')).toBeVisible({ timeout: 60_000 });
      await comeBack();
      await expect(row('QA added')).toBeVisible({ timeout: 30_000 });
      await expect(sheet.getByText(PLAYED_LIGHTNING_ADDRESS, { exact: true })).toBeVisible();

      // Renamed.
      await row('QA added').click();
      await glow.contacts.formName.clear();
      await glow.contacts.formName.pressSequentially('QA edited', { delay: 50 });
      await glow.contacts.saveButton.click();
      await expect(row('QA edited')).toBeVisible({ timeout: 30_000 });
      await comeBack();
      await expect(row('QA edited')).toBeVisible({ timeout: 30_000 });
      await expect(row('QA added')).toHaveCount(0);

      // Deleted, once confirmed.
      await sheet.getByRole('button', { name: 'Delete QA edited', exact: true }).click();
      await glow.page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(glow.contacts.rows).toHaveCount(0, { timeout: 30_000 });
      await comeBack();
      await expect(glow.contacts.emptyList).toBeVisible({ timeout: 30_000 });

      await glow.contacts.listBack.click();
      await glow.closeSheet();
    } finally {
      // Contacts follow the wallet: one left behind would stay for every run.
      await forget(glow, PLAYED_LIGHTNING_ADDRESS).catch(() => {});
      await stop();
    }
  });

  for (const [label, name, address, message] of [
    ['no name', '', 'glowqa@breez.cash', 'Name is required'],
    ['no address', 'QA test', '', 'Address is required'],
    ['a Bitcoin address instead of a Lightning address', 'QA test', 'own on-chain', 'Invalid Lightning address format'],
    ['a broken Lightning address', 'QA test', 'glowqa@', 'Invalid Lightning address format'],
  ] as [string, string, string, string][]) {
    test(`C69 ${label} is refused`, regtestOnly(NOT_ON_MAINNET.catalogSplit), async ({ emptyWallet: glow }) => {
      // The wallet's own address, so no stranger's is ever typed.
      const typed = address === 'own on-chain' ? await glow.receiveAddress() : address;

      await glow.openSend();
      await glow.send.contactsButton.click();
      await glow.contacts.addButton.click();
      await expect(glow.contacts.formName).toBeVisible();

      if (name) await glow.contacts.formName.pressSequentially(name, { delay: 50 });
      if (typed) await glow.contacts.formAddress.pressSequentially(typed, { delay: 20 });
      await glow.contacts.saveButton.click();

      await expect(glow.contacts.formMessage(message), `expected "${message}"`).toBeVisible({ timeout: 15_000 });

      // Nothing saved: back on the list, still empty. The sheet is still
      // moving as the message appears, so a tap on Cancel can miss (Safari,
      // 2026-11-10): tapped again until the list is back on screen.
      await expect(async () => {
        await glow.contacts.cancelButton.click({ timeout: 5_000 }).catch(() => {});
        await expect(glow.contacts.listBack).toBeInViewport({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      // The list spins until the first sync ends, so it is waited for before its rows are counted.
      await expect(glow.contacts.emptyList).toBeVisible({ timeout: 90_000 });
      await expect(glow.contacts.rows, 'no contact may be saved').toHaveCount(0);

      // Out the way a user leaves: back to Send, then closed. The sheet's
      // Close is hidden while the list is up.
      await glow.contacts.listBack.click();
      await expect(glow.send.destinationInput).toBeVisible();
      await glow.closeSheet();
    });
  }

  test("C70 a contact whose address doesn't exist is refused", async ({ emptyWallet: glow }) => {
    /*
     * Well formed, so it passes C69's checks, but nobody has it. Glow looks
     * the address up on Save, before saving anything (2026-10-18), and
     * a lookup that fails is the end of it. A fresh made-up name each run, so
     * it can never belong to someone.
     */
    const address = `glowqanobody${Math.random().toString(36).slice(2, 10)}@breez.cash`;

    await glow.openSend();
    await glow.send.contactsButton.click();
    await glow.contacts.addButton.click();
    await expect(glow.contacts.formName).toBeVisible();

    await glow.contacts.formName.pressSequentially('QA test', { delay: 50 });
    await glow.contacts.formAddress.pressSequentially(address, { delay: 20 });
    await glow.contacts.saveButton.click();

    const message = 'Lightning address not found';
    await expect(glow.contacts.formMessage(message), `expected "${message}"`).toBeVisible({ timeout: 60_000 });

    await glow.contacts.cancelButton.click();
    await expect(glow.contacts.emptyList).toBeVisible({ timeout: 90_000 });
    await expect(glow.contacts.rows, 'no contact may be saved').toHaveCount(0);

    await glow.contacts.listBack.click();
    await expect(glow.send.destinationInput).toBeVisible();
    await glow.closeSheet();
  });
});

import { test, expect } from '../../src/fixtures/glow';
import { topSheet } from '../../src/pages/sheet';
import { costs, LIGHTNING_FEE_CAP } from '../../src/utils/places';
import { cashAppViaFinland } from '../../src/utils/finland';
import { allowCashApp, CASHAPP_CAP_SATS } from '../../src/utils/safety';

/**
 * Group C: Cash App $cashtags (#538, which closes #522). On mainnet only:
 * Glow turns them on there alone (`CASHTAGS_ENABLED`), since Cash App is
 * mainnet only. The SDK reads `$name` as the Lightning address
 * `name@cash.app`; Glow saves a contact as that address and shows it as
 * `$name` again.
 *
 * `$cashapp` is Cash App's own account, so no stranger's is ever typed. On
 * the empty wallet: nothing is paid, and nothing could be.
 */
const CASHTAG = '$cashapp';

/** Cash App refuses some countries: in the third cycle these can reach it through a tunnel (src/utils/finland.ts). */
let undoFinland: (() => Promise<void>) | undefined;
test.afterEach(async () => {
  await undoFinland?.();
  undoFinland = undefined;
});

test.describe('C. Sending bitcoin: Cash App $cashtags', { tag: '@mainnet' }, () => {
  test.beforeEach(async ({ emptyWallet: glow }) => {
    undoFinland = await cashAppViaFinland(glow.page);
  });

  test('C73 a $cashtag typed into Send opens its amount screen', async ({ emptyWallet: glow }) => {
    await glow.openSend();
    await glow.send.enterDestination(CASHTAG);

    // The amount screen of the Lightning address it stands for, named by the cashtag.
    await expect(glow.send.lnurlAmountInput, 'the cashtag should open its amount screen').toBeVisible({ timeout: 45_000 });
    await expect(topSheet(glow.page).getByText(`Pay to ${CASHTAG}`, { exact: true })).toBeVisible();
    await expect(glow.send.errorBanner).toHaveCount(0);
    await glow.closeSheet();
  });

  test('C74 a contact saved as a $cashtag is listed by its cashtag', async ({ emptyWallet: glow }) => {
    const name = `QA cashtag ${Date.now()}`;
    const sheet = topSheet(glow.page);
    const row = sheet.getByRole('button', { name: `Edit ${name}`, exact: true });
    try {
      await glow.openSend();
      await glow.send.contactsButton.click();
      await glow.contacts.addButton.click();
      await glow.contacts.formName.pressSequentially(name, { delay: 50 });
      await glow.contacts.formAddress.pressSequentially(CASHTAG, { delay: 20 });
      await glow.contacts.saveButton.click();

      // Saved as cashapp@cash.app, shown as $cashapp.
      await expect(row).toBeVisible({ timeout: 60_000 });
      await expect(sheet.getByText(CASHTAG, { exact: true })).toBeVisible();
      await expect(sheet.getByText('cashapp@cash.app')).toHaveCount(0);
    } finally {
      // Contacts follow the wallet: one left behind would stay for every run.
      if (await row.isVisible().catch(() => false)) {
        await sheet.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
        await glow.page.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(row).toHaveCount(0, { timeout: 30_000 });
      }
    }
    await glow.contacts.listBack.click();
    await glow.closeSheet();
  });

  test("C75 a $cashtag nobody has is refused as a contact", async ({ emptyWallet: glow }) => {
    // Well formed, but Cash App has no such account. A fresh one each run.
    const cashtag = `$glowqanobody${Math.random().toString(36).slice(2, 8)}`;

    await glow.openSend();
    await glow.send.contactsButton.click();
    await glow.contacts.addButton.click();
    await expect(glow.contacts.formName).toBeVisible();

    await glow.contacts.formName.pressSequentially('QA test', { delay: 50 });
    await glow.contacts.formAddress.pressSequentially(cashtag, { delay: 20 });
    await glow.contacts.saveButton.click();

    const message = 'Cashtag not found';
    await expect(glow.contacts.formMessage(message), `expected "${message}"`).toBeVisible({ timeout: 60_000 });

    await glow.contacts.cancelButton.click();
    // The list spins until the first sync ends, so it is waited for before its rows are counted.
    await expect(glow.contacts.emptyList).toBeVisible({ timeout: 90_000 });
    await expect(glow.contacts.rows, 'no contact may be saved').toHaveCount(0);

    await glow.contacts.listBack.click();
    await expect(glow.send.destinationInput).toBeVisible();
    await glow.closeSheet();
  });
});

/**
 * Paying a $cashtag for real (C76): wallet A pays Cash App's own `$cashapp`
 * 3 sats, Erdem's suggestion and the second exception to the safety lock
 * (2026-10-28; src/utils/safety.ts). The money is gone: Cash App's.
 * The confirm step's "To" row names the cashtag, not the address it resolves
 * to (#545); then the payments list and the details name the cashtag too, and
 * the details give the address it resolved to.
 */
const CASHAPP_SATS = 3;

test.describe('C. Sending bitcoin: paying a $cashtag', { tag: ['@mainnet', '@pair'] }, () => {
  test.beforeEach(async ({ fundedWallet: glow }) => {
    undoFinland = await cashAppViaFinland(glow.page);
  });

  test('C76 paying $cashapp names the cashtag in the list and the details', { annotation: costs(0, CASHAPP_SATS + LIGHTNING_FEE_CAP) }, async ({ fundedWallet: glow }) => {
    expect(CASHAPP_SATS).toBeLessThanOrEqual(CASHAPP_CAP_SATS);
    allowCashApp(CASHAPP_SATS);

    await glow.openSend();
    await glow.send.enterDestination(CASHTAG);
    await glow.send.lnurlAmountInput.fill(String(CASHAPP_SATS), { timeout: 45_000 });
    await glow.send.stepContinue.click();

    const to = glow.page.getByTestId('send-destination');
    await expect(to, 'the confirm step names the cashtag').toContainText(CASHTAG, { timeout: 60_000 });
    await expect(to, 'not the address it resolves to').not.toContainText('cashapp@cash.app');

    await glow.send.confirm({ timeout: 60_000 });
    await glow.send.success.or(glow.send.failure).first().waitFor({ timeout: 180_000 });
    await expect(glow.send.failure, 'the payment to $cashapp failed').toHaveCount(0);

    await glow.openLatestPayment();
    const details = topSheet(glow.page);
    await expect(details).toContainText(`Pay to ${CASHTAG}`);
    await expect(details).toContainText(/Lightning Address\s*cashapp@cash\.app/i);
    await glow.closeSheet();
    await expect(glow.wallet.transactions.first()).toContainText(`Pay to ${CASHTAG}`);
  });
});

/** Send's hint on mainnet: every kind of destination, the Spark prefix in use and $cashtag among them (C77). */
test.describe('C. Sending bitcoin: the Send hint', { tag: '@mainnet' }, () => {
  test('C77 the Send field lists what it takes, $cashtag included', async ({ emptyWallet: glow }) => {
    await glow.openSend();
    await expect(glow.send.destinationInput).toHaveAttribute(
      'placeholder',
      'lnbc... / bc1... / spark1... / user@domain.com / $cashtag / contact / USDC or USDT address'
    );
    await glow.closeSheet();
  });
});

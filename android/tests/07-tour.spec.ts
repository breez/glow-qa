import { inspect, type Finding } from '../../src/checks/appearance';
import type { GlowApp } from '../../src/pages/GlowApp';
import { expect, test, walletB } from '../fixtures';
import { sleep } from '../steps';

/**
 * The screen tour: the app's main screens, once each, judged by the web
 * plan's rules ("How every screen is judged", src/checks/appearance.ts) on
 * what the app actually draws. A screen passes when nothing is cut short,
 * runs off the screen or breaks a rule; its picture is kept only when
 * something does. The recovery phrase is never revealed here.
 */

const WORDS: Record<string, string> = {
  'within-viewport': 'runs off the screen',
  'text-not-clipped': 'text cut short',
  'no-red': 'red on screen',
  'row-aligned': 'a row out of line',
  'no-horizontal-scroll': 'the screen scrolls sideways',
  'font-loaded': 'a font did not load',
};

const plain = (f: Finding) => `${WORDS[f.rule] ?? f.rule}: ${f.element}${f.detail ? ` (${f.detail})` : ''}`;

async function judge(glow: GlowApp): Promise<void> {
  await sleep(1_200);
  const { blocking } = await inspect(glow.page, { phone: true });
  const problems = [...new Set(blocking.map(plain))];
  for (const p of problems) test.info().annotations.push({ type: 'problem', description: p });
  expect(problems, 'nothing cut short, off the screen or against the rules').toEqual([]);
}

test('Tour: Wallet', async ({ glow }) => {
  await judge(glow);
});

test('Tour: Receive, Lightning', async ({ glow }) => {
  await glow.openReceive();
  await judge(glow);
});

test('Tour: Receive, Bitcoin', async ({ glow }) => {
  await glow.openReceive();
  await glow.receive.methodSwitch.click();
  await glow.receive.bitcoinAddress.waitFor({ timeout: 60_000 });
  await judge(glow);
});

test('Tour: Send, with an invoice on it', async ({ glow }) => {
  await glow.openSend();
  await glow.send.enterDestination(await walletB.invoice(5, 'Glow QA Android tour'));
  await glow.send.confirmButton.waitFor({ timeout: 60_000 });
  await judge(glow);
});

test('Tour: A payment\'s details', async ({ glow }) => {
  await glow.openLatestPayment();
  await judge(glow);
});

test('Tour: Settings', async ({ glow }) => {
  await glow.openSettings();
  await judge(glow);
});

for (const [name, open] of [
  ['Fiat Currencies', (g: GlowApp) => g.settings.fiatCurrencies.click()],
  ['Language', (g: GlowApp) => g.settings.languageRow.click()],
  ['Lock Screen', (g: GlowApp) => g.page.getByRole('button', { name: 'Lock Screen', exact: true }).click()],
  ['Recovery Phrase, before it is revealed', (g: GlowApp) => g.settings.recoveryPhrase.click()],
] as const) {
  test(`Tour: Settings, ${name}`, async ({ glow }) => {
    await glow.openSettings();
    await open(glow);
    await sleep(1_500);
    await judge(glow);
  });
}

test('Tour: The scanner', async ({ glow }) => {
  await glow.wallet.scanButton.click();
  await glow.page.getByText(/Point camera at QR code|Camera not available/).first().waitFor({ timeout: 20_000 });
  await judge(glow);
});

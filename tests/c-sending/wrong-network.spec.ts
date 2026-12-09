import { test, expect } from '../../src/fixtures/glow';
import { NOT_ON_MAINNET, regtestOnly } from '../../src/utils/places';

/**
 * Group C: an address from the other network, pasted into Send.
 *
 * It decodes to a script that is valid here, so a Send that took it would pay
 * coins nobody can spend. #450 found a mainnet wallet accepting regtest and
 * testnet addresses; #451 made Send, the exit and refunds share one check,
 * which names the network. Both ways round, on the empty wallet: nothing could
 * be sent even if it went on. The exit's side is I5 and I6, refunds' D17.
 */
test.describe('C. Sending bitcoin: the wrong network', () => {
  for (const { kind, address, named } of [
    { kind: 'regtest', address: 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080', named: 'regtest' },
    // Testnet and signet share the tb1 prefix, so Glow may name either; it says signet (as in I5).
    { kind: 'testnet', address: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', named: '(testnet|signet)' },
  ]) {
    test(`C71 a ${kind} address is refused on mainnet`, { tag: '@mainnet' }, async ({ emptyWallet: glow }) => {
      await glow.openSend();
      await glow.send.destinationInput.fill(address);
      await glow.send.continueButton.click();

      await expect(glow.send.errorBanner).toHaveText(
        new RegExp(`^That is a ${named} address\\. Enter a mainnet Bitcoin address\\.$`),
        { timeout: 20_000 }
      );
      await expect(glow.send.amountInput, 'the amount step means the address was taken').toHaveCount(0);
      await glow.closeSheet();
    });
  }

  test('C72 a mainnet address is refused on regtest', regtestOnly(NOT_ON_MAINNET.regtestWallet), async ({ emptyWallet: glow }) => {
    await glow.openSend();
    await glow.send.destinationInput.fill('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
    await glow.send.continueButton.click();

    await expect(glow.send.errorBanner).toHaveText(
      'That is a mainnet address. Enter a regtest Bitcoin address.',
      { timeout: 20_000 }
    );
    await expect(glow.send.amountInput, 'the amount step means the address was taken').toHaveCount(0);
    await glow.closeSheet();
  });
});

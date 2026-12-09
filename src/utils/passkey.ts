import type { Page } from '@playwright/test';

/**
 * A simulated passkey device, so the passkey half of onboarding can be tested
 * without a real fingerprint reader.
 *
 * Chromium only: this is a DevTools Protocol feature and WebKit has no
 * equivalent, which is why every passkey test skips outside Chrome.
 */

export const PASSKEY_CHROME_ONLY =
  'Passkeys can only be simulated in Chrome: WebKit has no virtual authenticator.';

export interface VirtualDevice {
  remove(): Promise<void>;
}

/**
 * Glow derives the wallet key from the passkey's PRF extension, so a device
 * without PRF can authenticate but can never unlock a wallet. Both cases are
 * real: pass `prf: false` to get the device a user with an older authenticator
 * actually has.
 */
export async function addPasskeyDevice(
  page: Page,
  /**
   * `verified: false` is a device whose user does not confirm: what a person
   * dismissing the passkey prompt looks like to the page.
   */
  { prf = true, verified = true }: { prf?: boolean; verified?: boolean } = {}
): Promise<VirtualDevice> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: verified,
      automaticPresenceSimulation: true,
      hasPrf: prf,
    },
  });

  return {
    remove: async () => {
      await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    },
  };
}

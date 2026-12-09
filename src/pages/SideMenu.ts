import { expect, type Locator, type Page } from '@playwright/test';
import { stoppedMoving } from './sheet';

const LOGOUT_WARNING = 'Logging out deletes all Glow data stored on this device';

/**
 * The side menu is a plain overlay rather than a react-modal-sheet, so it is
 * anchored on its own landmarks instead of on the sheet container.
 */
export class SideMenu {
  readonly heading: Locator;
  readonly settings: Locator;
  readonly logout: Locator;
  readonly privacyPolicy: Locator;
  readonly support: Locator;
  readonly sdkLink: Locator;

  /**
   * The logout confirmation carries a Logout button of its own, so the dialog
   * has to be narrowed before either button is addressed: the menu behind it
   * still has one.
   */
  readonly logoutWarning: Locator;
  readonly confirmLogout: Locator;
  readonly cancelLogout: Locator;

  /** The frame the panel slides in from; it goes with the menu's layer once the menu has closed. */
  readonly frame: Locator;

  constructor(page: Page) {
    const nav = page.getByRole('navigation');
    this.frame = page.locator('div.fixed.w-72.overflow-hidden');
    this.heading = page.getByRole('heading', { name: 'Glow', level: 2 });
    this.settings = nav.getByRole('button', { name: 'Settings' });
    this.logout = nav.getByRole('button', { name: 'Logout' });
    this.privacyPolicy = page.getByRole('button', { name: 'Privacy Policy' });
    this.support = page.getByRole('button', { name: 'Support' });
    this.sdkLink = page.getByRole('link', { name: 'Powered by Breez SDK' });

    this.logoutWarning = page.getByText(LOGOUT_WARNING);
    const dialog = page
      .locator('div')
      .filter({ has: page.getByText(LOGOUT_WARNING) })
      .filter({ has: page.getByRole('button', { name: 'Cancel' }) })
      .last();
    this.confirmLogout = dialog.getByRole('button', { name: 'Logout' });
    this.cancelLogout = dialog.getByRole('button', { name: 'Cancel' });
  }

  /**
   * Wait for the panel to finish sliding in. Settings tapped as it arrived
   * closed the menu mid-animation, and its invisible layer then stayed over
   * the screen, taking every tap for 30 s and more (G6, Safari, 2026-11-10).
   * Nobody taps that fast.
   */
  async opened(): Promise<void> {
    await stoppedMoving(this.settings);
  }

  /**
   * The menu's layer is gone once the menu has closed. Left behind, it is
   * invisible and takes every tap, which otherwise reads as a 30 s timeout on
   * whatever the test reached for next.
   */
  async closed(): Promise<void> {
    await expect(this.frame, 'the side menu closed, but its invisible layer still covers the screen and takes every tap').toHaveCount(0, {
      timeout: 10_000,
    });
  }

  /**
   * Wait for the logout dialog to finish fading in. Tapped before the fade
   * starts, Cancel leaves the dialog mounted at opacity 0 (mainnet run,
   * 2026-10-27), a tap no person is quick enough to make.
   */
  async logoutDialogShown(): Promise<void> {
    await expect
      .poll(
        () =>
          this.logoutWarning.evaluate((el) => {
            let opacity = 1;
            for (let node: Element | null = el; node; node = node.parentElement) {
              opacity *= Number(getComputedStyle(node).opacity);
            }
            return opacity;
          }),
        { timeout: 15_000, message: 'the logout dialog fades in' }
      )
      .toBe(1);
  }
}

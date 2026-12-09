import { test as base, chromium, type Browser, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';

/**
 * Where the guide's cases run. By default a Chrome on this laptop at phone
 * size (375x812), one fresh context per test. With LOCAL_PHONE=1, a tab in
 * Chrome on the phone instead, reached over USB (adb forward tcp:9222
 * localabstract:chrome_devtools_remote, and adb reverse for the app and the
 * cluster's ports); each test then starts with this origin's storage cleared,
 * and closes its tabs after.
 */
const ON_PHONE = process.env.LOCAL_PHONE === '1';
export const APP = `http://localhost:${process.env.TEST_PORT ?? 5181}`;
const RESULTS = '../results';

export function phoneTab(page: Page, origin = APP): Page {
  const goto = page.goto.bind(page);
  page.goto = ((url: string, options?: Parameters<Page['goto']>[1]) =>
    goto(url.startsWith('/') ? origin + url : url, options)) as Page['goto'];
  return page;
}

/**
 * A second copy of the app with storage of its own. On the phone, a tab on the
 * other origin (localhost and 127.0.0.1 keep separate storage); on the laptop
 * the dev server answers on localhost alone, so a browser context of its own.
 */
export async function newTab(page: Page, origin = APP): Promise<Page> {
  if (!ON_PHONE) {
    const context = await page.context().browser()!.newContext({ viewport: { width: 375, height: 812 }, baseURL: APP });
    return phoneTab(await context.newPage());
  }
  return phoneTab(await page.context().newPage(), origin);
}

/** The checks that failed in the running test: it fails at the end, once every check has had its turn. */
let failedChecks: string[] = [];

/** One check of the guide: recorded pass or fail, and the case goes on either way. */
export async function check(page: Page, scenario: string, name: string, run: () => Promise<void>): Promise<boolean> {
  mkdirSync(RESULTS, { recursive: true });
  const at = new Date().toISOString();
  try {
    await run();
    appendFileSync(`${RESULTS}/manual.jsonl`, JSON.stringify({ at, scenario, name, result: 'pass' }) + '\n');
    console.log(`  PASS  ${scenario} · ${name}`);
    return true;
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).split('\n').filter(Boolean).slice(0, 4).join(' | ');
    const shot = `${RESULTS}/${scenario.replace(/\W+/g, '-')}-${name.replace(/\W+/g, '-').slice(0, 60)}.png`;
    await page.screenshot({ path: shot }).catch(() => {});
    appendFileSync(`${RESULTS}/manual.jsonl`, JSON.stringify({ at, scenario, name, result: 'fail', error, shot }) + '\n');
    console.log(`  FAIL  ${scenario} · ${name}: ${error}`);
    failedChecks.push(`${name}: ${error}`);
    return false;
  }
}

export const test = base.extend<{ page: Page }, { phone: Browser }>({
  phone: [
    async ({}, use) => {
      if (!ON_PHONE) {
        const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
        await use(browser);
        await browser.close();
        return;
      }
      const browser = await chromium.connectOverCDP('http://127.0.0.1:9222', {
        slowMo: Number(process.env.PHONE_SLOWMO ?? 300),
      });
      await use(browser);
      // Not closed: that would close Chrome on the phone. Leaving disconnects.
    },
    { scope: 'worker' },
  ],
  page: async ({ phone }, use) => {
    failedChecks = [];
    if (!ON_PHONE) {
      const context = await phone.newContext({ viewport: { width: 375, height: 812 }, baseURL: APP });
      await use(phoneTab(await context.newPage()));
      await context.close();
    } else {
      const context = phone.contexts()[0];
      const page = phoneTab(await context.newPage());
      const cdp = await context.newCDPSession(page);
      const clear = () =>
        Promise.all(
          [APP, APP.replace('localhost', '127.0.0.1')].map(origin =>
            cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }),
          ),
        );
      await clear();
      await use(page);
      for (const tab of context.pages()) if (tab.url().startsWith(APP) || tab.url().includes('127.0.0.1:')) await tab.close().catch(() => {});
      await clear().catch(() => {});
    }
    if (failedChecks.length) throw new Error(`${failedChecks.length} check(s) failed:\n${failedChecks.join('\n')}`);
  },
});

export { expect } from '@playwright/test';

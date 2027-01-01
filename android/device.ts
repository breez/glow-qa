import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { _android, type AndroidDevice, type Page } from '@playwright/test';
import { GlowApp } from '../src/pages/GlowApp';

const run = promisify(execFile);

/**
 * A phone call that may never answer (a frozen emulator, a WebView that
 * stopped answering) fails after its time with what it was, instead of
 * holding the whole run: one run hung 28 minutes on the first check.
 */
function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`The emulator did not answer in ${Math.round(ms / 1000)} s: ${what}`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export const PKG = 'technology.breez.glow';

/** The PIN the lock checks set, and take off again. Six digits, as Glow asks. */
export const TEST_PIN = '314159';

/** Android's fingerprint prompt, by its words. */
export const FINGERPRINT_PROMPT = /fingerprint|Touch the .*sensor|Use biometric|Unlock Glow|Enable .*unlock/i;

/** What a check says when the emulator is gone; the report then calls the run stopped. */
export const EMULATOR_GONE = 'The emulator stopped.';

/**
 * The emulator, driven two ways. Glow draws its screens in a WebView, which
 * the test machine reads and taps like a browser page (the emulator is a debug
 * build of Android, so every WebView on it can be inspected). What is
 * Android's own (the Back and Home keys, recent apps, the camera and
 * fingerprint prompts, links from other apps, screenshots) goes through adb.
 */
export class Phone {
  private cached: { pid: string; page: Page } | null = null;

  /** The phone of this worker, for steps that are handed only Glow's page. */
  static current: Phone | null = null;

  /** The emulator's adb name, kept for the moments the connection is let go. */
  readonly serial: string;

  private constructor(public device: AndroidDevice) {
    this.serial = device.serial();
  }

  /**
   * After a failed check Playwright starts afresh and connects again; adb can
   * take a moment to answer. Once the emulator is found gone, the checks after
   * it are told at once rather than each waiting for it.
   */
  static async connect(): Promise<Phone> {
    const gone = path.join(process.env.GLOW_ANDROID_STATE ?? os.tmpdir(), 'emulator-gone');
    if (existsSync(gone)) throw new Error(EMULATOR_GONE);
    for (let i = 0; i < 6; i++) {
      const [device] = await _android.devices({ omitDriverInstall: true }).catch(() => []);
      if (device) return (Phone.current = new Phone(device));
      await new Promise((r) => setTimeout(r, 5_000));
    }
    mkdirSync(path.dirname(gone), { recursive: true });
    writeFileSync(gone, new Date().toISOString());
    throw new Error(EMULATOR_GONE);
  }

  async close(): Promise<void> {
    await this.device.close().catch(() => {});
  }

  /**
   * Leaves Glow for the home screen and comes back from its icon, with the
   * test machine let go of Glow's page meanwhile. While it is attached,
   * Android never tells the page it has gone to the background, so Glow's
   * lock never hears of the leaving (on the Redmi, with nothing attached, it
   * does). Connected again afterwards; the page is found afresh.
   */
  async leaveUnwatched(seconds: number): Promise<void> {
    await this.device.close().catch(() => {});
    this.cached = null;
    await this.adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await new Promise((r) => setTimeout(r, seconds * 1_000));
    await this.adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
    await new Promise((r) => setTimeout(r, 1_500));
    for (let i = 0; i < 6; i++) {
      const [device] = await _android.devices({ omitDriverInstall: true }).catch(() => []);
      if (device) {
        this.device = device;
        return;
      }
      await new Promise((r) => setTimeout(r, 5_000));
    }
    throw new Error(EMULATOR_GONE);
  }

  async shell(command: string): Promise<string> {
    return (await within(this.device.shell(command), 90_000, command.split(' ').slice(0, 2).join(' '))).toString();
  }

  /** adb on the test machine, for what the device's own shell cannot do (the emulator's finger). */
  async adb(...args: string[]): Promise<string> {
    const { stdout } = await run('adb', ['-s', this.serial, ...args], { timeout: 120_000 });
    return stdout;
  }

  async key(name: 'BACK' | 'HOME' | 'APP_SWITCH' | 'ENTER' | 'WAKEUP'): Promise<void> {
    await this.shell(`input keyevent KEYCODE_${name}`);
  }

  async tap(x: number, y: number): Promise<void> {
    await this.shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
  }

  async swipe(x1: number, y1: number, x2: number, y2: number, ms = 400): Promise<void> {
    await this.shell(`input swipe ${[x1, y1, x2, y2, ms].map(Math.round).join(' ')}`);
  }

  async size(): Promise<{ width: number; height: number }> {
    const m = /(\d+)x(\d+)/.exec(await this.shell('wm size'));
    return { width: Number(m?.[1] ?? 1080), height: Number(m?.[2] ?? 2400) };
  }

  async pid(): Promise<string> {
    return (await this.shell(`pidof ${PKG}`)).trim();
  }

  async installed(): Promise<boolean> {
    return (await this.shell(`pm list packages ${PKG}`)).includes(PKG);
  }

  async install(apk: string): Promise<void> {
    await this.adb('install', '-r', apk);
    // Glow may not vibrate the phone (android/run.sh says why); a new install forgets this.
    await this.shell(`cmd appops set ${PKG} VIBRATE ignore`).catch(() => '');
    this.cached = null;
  }

  async uninstall(): Promise<void> {
    await this.adb('uninstall', PKG).catch(() => '');
    this.cached = null;
  }

  /** The version Android reports for the installed Glow, as 1.6.1. */
  async version(): Promise<string> {
    return /versionName=(\S+)/.exec(await this.shell(`dumpsys package ${PKG}`))?.[1] ?? '';
  }

  /** Whether Glow is the app in front, as Android sees it. */
  async inFront(): Promise<boolean> {
    const out = await this.shell('dumpsys activity activities');
    const resumed = /(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*/.exec(out)?.[0] ?? '';
    return resumed.includes(PKG);
  }

  /** Opens Glow from its icon: a cold start when it was closed, back to the front when it was not. */
  async launch(): Promise<void> {
    await this.shell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  }

  /** Closes Glow altogether, as swiping it away in recent apps does. */
  async forceStop(): Promise<void> {
    await this.shell(`am force-stop ${PKG}`);
    this.cached = null;
  }

  /** Opens a link the way another app hands one over. */
  async openLink(uri: string): Promise<void> {
    await this.shell(`am start -a android.intent.action.VIEW -d '${uri.replace(/'/g, "'\\''")}'`);
  }

  async screenshot(): Promise<Buffer> {
    return within(this.device.screenshot(), 30_000, 'a screenshot');
  }

  /**
   * Glow's page as it is now. A closed and reopened Glow is a new process with
   * a new page, so the page is found again whenever the process changed.
   */
  async page(timeout = 90_000): Promise<Page> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const pid = await this.pid();
      if (pid && this.cached?.pid === pid && !this.cached.page.isClosed()) return this.cached.page;
      if (pid) {
        const view = this.device.webViews().find((w) => w.pkg() === PKG && String(w.pid()) === pid);
        if (view) {
          const page = await within(view.page(), 60_000, "connecting to Glow's page");
          this.cached = { pid, page };
          return page;
        }
      }
      await new Promise((r) => setTimeout(r, 1_000));
    }
    throw new Error('Glow\'s screen could not be reached: the app is not running or shows no page.');
  }

  /** The suite's page objects, on Glow's page as it is now. */
  async glow(): Promise<GlowApp> {
    return new GlowApp(await this.page(), 'regtest');
  }

  /** Where Glow's WebView sits on the screen, in the screen's pixels (below the status bar). */
  async webViewBounds(): Promise<{ x: number; y: number; width: number; height: number }> {
    const xml = await this.shell('uiautomator dump /dev/tty');
    const m = /class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
    if (!m) return { x: 0, y: 0, ...(await this.size()) };
    const [x1, y1, x2, y2] = m.slice(1, 5).map(Number) as [number, number, number, number];
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  /** Android's own screen elements with their text and centre (dialogs, prompts, recent apps). */
  async nativeTexts(): Promise<{ text: string; x: number; y: number }[]> {
    const xml = await this.shell('uiautomator dump /dev/tty');
    const out: { text: string; x: number; y: number }[] = [];
    for (const m of xml.matchAll(/<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) {
      const text = m[1] || m[2];
      if (!text) continue;
      const [x1, y1, x2, y2] = m.slice(3, 7).map(Number) as [number, number, number, number];
      out.push({ text, x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
    }
    return out;
  }

  /** Waits for one of Android's own texts, and returns it. */
  async waitForNative(pattern: RegExp, timeout = 15_000): Promise<{ text: string; x: number; y: number } | null> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const hit = (await this.nativeTexts()).find((n) => pattern.test(n.text));
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 1_000));
    }
    return null;
  }

  async tapNative(pattern: RegExp, timeout = 15_000): Promise<void> {
    const hit = await this.waitForNative(pattern, timeout);
    if (!hit) throw new Error(`Android showed no "${pattern.source}".`);
    await this.tap(hit.x, hit.y);
  }
}

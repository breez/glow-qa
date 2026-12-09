import type { Page } from '@playwright/test';

/**
 * Rules that are true of any correct Glow screen, checked in the browser
 * against what actually rendered rather than against a reference picture.
 * A design change should never turn these red; only a mistake should.
 */

export interface Finding {
  rule: string;
  detail: string;
  element: string;
}

export interface Findings {
  /** Broken on this screen right now. Fails the test. */
  blocking: Finding[];
  /**
   * True of the design system rather than of this screen, so it would fail
   * every test equally and tell you the same thing each time. Collected and
   * reported once at the end of the run instead.
   */
  advisory: Finding[];
}

/** Rules reported rather than enforced, for the reason above. */
/**
 * Rules that are recorded but do not fail a test.
 *
 * `tap-target` is a guideline (the 44x44 minimum from WCAG 2.5.5 and Apple's
 * HIG) rather than a defect: a 36px Back button works, it is just below the
 * recommendation. Failing on it buried the functional results — 49 of 276
 * failures in one run, across eight specs — so the tester's call is that it is
 * noted on the test and not enforced. If that changes, moving it
 * out of this set is the whole change.
 */
const ADVISORY = new Set(['readable-contrast', 'tap-target']);

export interface InspectOptions {
  /**
   * Treat the page as a phone: tap targets have to be finger sized. Taken
   * from the project's viewport when not given.
   */
  phone?: boolean;
  /**
   * Rules to leave out for one screen, by name, with a reason in the test.
   * Use sparingly: a rule that has to be switched off often is a wrong rule.
   */
  skip?: string[];
}

export async function inspect(page: Page, options: InspectOptions = {}): Promise<Findings> {
  const viewport = page.viewportSize();
  const phone = options.phone ?? (viewport ? viewport.width < 600 : false);

  await settled(page);
  const raw = await page.evaluate(runChecks, { phone });
  const kept = options.skip?.length
    ? raw.filter((f) => !options.skip!.includes(f.rule))
    : raw;

  return {
    blocking: kept.filter((f) => !ADVISORY.has(f.rule)),
    advisory: kept.filter((f) => ADVISORY.has(f.rule)),
  };
}

/**
 * Wait for the screen to stop moving. Sheets and pages slide in, and a check
 * made mid-slide finds everything a few pixels off the side of the screen.
 * Watched runs pause a second per action and never saw this; fast headless
 * runs did (H1, A25, 2026-10-19). Settled is the same layout twice in a row,
 * 150 ms apart, for at most three seconds.
 */
async function settled(page: Page): Promise<void> {
  const layout = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('body *'))
        .slice(0, 400)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`;
        })
        .join(';')
    );
  let before = await layout();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = await layout();
    if (now === before) return;
    before = now;
  }
}

/**
 * Everything below this point runs inside the page. It is one function because
 * it is serialised across, so it cannot reach anything from the module above.
 */
function runChecks({ phone }: { phone: boolean }): Finding[] {
  const findings: Finding[] = [];
  const MIN_TAP = 44;
  const MIN_CONTRAST = 4.5;

  const add = (rule: string, detail: string, el: Element) =>
    findings.push({ rule, detail, element: describe(el) });

  function describe(el: Element): string {
    const testId = el.getAttribute('data-testid');
    if (testId) return `[data-testid="${testId}"]`;
    const label = el.getAttribute('aria-label');
    if (label) return `${el.tagName.toLowerCase()}[aria-label="${label}"]`;
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return text ? `${el.tagName.toLowerCase()} "${text}"` : el.tagName.toLowerCase();
  }

  function isVisible(el: Element): boolean {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    if (Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /**
   * The layer the user can actually touch: the top sheet; else a full-screen
   * page laid over the wallet (Get Refund, Settings, Backup), which Glow
   * slides in over the wallet screen and leaves that screen rendered beneath
   * it; else the page. What is beneath such a page cannot be seen, so it is
   * not checked: D13 once failed on 305 "problems" in the hidden wallet.
   */
  function activeRoot(): Element {
    const sheets = document.querySelectorAll('[data-sheet-state="open"]');
    if (sheets.length) return sheets[sheets.length - 1]!;

    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const coversScreen = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left <= 1 && r.top <= 1 && r.right >= width - 1 && r.bottom >= height - 1;
    };
    // The outermost full-screen layer, with a stacking order of its own,
    // above the middle of the screen, and with something rendered beneath it.
    let layer: Element | null = null;
    for (let el = document.elementFromPoint(width / 2, height / 2); el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).zIndex !== 'auto' && coversScreen(el)) layer = el;
    }
    const beneath = layer && Array.from(layer.parentElement?.children ?? []).indexOf(layer) > 0;
    return layer && beneath ? layer : document.body;
  }

  function parseColor(value: string): [number, number, number, number] | null {
    const m = value.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const parts = m[1]!.split(',').map((p) => parseFloat(p));
    const [r, g, b, a = 1] = parts as [number, number, number, number?];
    if ([r, g, b].some((n) => Number.isNaN(n))) return null;
    return [r!, g!, b!, a ?? 1];
  }

  function relativeLuminance([r, g, b]: [number, number, number, number]): number {
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }

  /**
   * Composite the element's stack of backgrounds down to one opaque colour.
   * Returns null when a gradient or image sits behind the text: there is no
   * single colour to measure against, and guessing one invents failures.
   */
  function effectiveBackground(el: Element): [number, number, number, number] | null {
    let node: Element | null = el;
    let result: [number, number, number, number] = [255, 255, 255, 1];
    const layers: [number, number, number, number][] = [];
    while (node) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return null;
      const bg = parseColor(style.backgroundColor);
      if (bg && bg[3] > 0) {
        layers.push(bg);
        if (bg[3] === 1) break;
      }
      node = node.parentElement;
    }
    if (!layers.length) return result;
    result = layers[layers.length - 1]!;
    for (let i = layers.length - 2; i >= 0; i--) {
      const top = layers[i]!;
      const a = top[3];
      result = [
        top[0] * a + result[0] * (1 - a),
        top[1] * a + result[1] * (1 - a),
        top[2] * a + result[2] * (1 - a),
        1,
      ];
    }
    return result;
  }

  function contrast(fg: [number, number, number, number], bg: [number, number, number, number]): number {
    // Text alpha blends over its background before contrast is judged.
    const blended: [number, number, number, number] = [
      fg[0] * fg[3] + bg[0] * (1 - fg[3]),
      fg[1] * fg[3] + bg[1] * (1 - fg[3]),
      fg[2] * fg[3] + bg[2] * (1 - fg[3]),
      1,
    ];
    const l1 = relativeLuminance(blended);
    const l2 = relativeLuminance(bg);
    const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (hi + 0.05) / (lo + 0.05);
  }

  /**
   * Glow never uses red, even for errors and destructive actions: warnings are
   * amber by deliberate choice. So any red that renders is a mistake, which
   * makes this the one colour rule with no false positives to argue about.
   */
  function isRed([r, g, b, a]: [number, number, number, number]): boolean {
    if (a < 0.2) return false;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 60) return false;
    const saturation = max === 0 ? 0 : (max - min) / max;
    if (saturation < 0.45) return false;
    if (r !== max) return false;
    // Hue within 20 degrees of pure red, in either direction.
    const hue = (((max - min === 0 ? 0 : ((g - b) / (max - min)) * 60) % 360) + 360) % 360;
    return hue <= 20 || hue >= 340;
  }

  const root = activeRoot();
  const all = Array.from(root.querySelectorAll('*')).filter(isVisible);
  const width = document.documentElement.clientWidth;

  // --- The page itself must not scroll sideways -----------------------------
  if (document.documentElement.scrollWidth > width + 1) {
    findings.push({
      rule: 'no-horizontal-scroll',
      detail: `page is ${document.documentElement.scrollWidth}px wide in a ${width}px viewport`,
      element: 'document',
    });
  }

  // --- Fonts must be the ones the app ships --------------------------------
  // Only a font some text on this screen asks for. Safari loads a font when
  // text uses it, so the number font stays unloaded on a screen with no
  // numbers, like the first screen in German, and nothing renders in a
  // fallback face (A51, 2026-11-27).
  const asked = new Set(
    all
      .filter(
        (el) =>
          ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value.trim().length > 0) ||
          Array.from(el.childNodes).some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0
          )
      )
      .map((el) => (getComputedStyle(el).fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase())
  );
  for (const family of ['Plus Jakarta Sans', 'JetBrains Mono']) {
    const used = Array.from(asked).some((f) => f.startsWith(family.toLowerCase()));
    if (used && !document.fonts.check(`16px "${family}"`)) {
      findings.push({
        rule: 'font-loaded',
        detail: `${family} did not load, so text is rendering in a fallback face`,
        element: 'document',
      });
    }
  }

  for (const el of all) {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const text = (el.textContent ?? '').trim();
    const ownText = Array.from(el.childNodes).some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0
    );

    // --- Nothing off the side of the screen --------------------------------
    if (rect.width <= width && (rect.right > width + 1 || rect.left < -1)) {
      add('within-viewport', `spans ${Math.round(rect.left)} to ${Math.round(rect.right)} in a ${width}px viewport`, el);
    }

    // --- Text must not be cut off ------------------------------------------
    // An ellipsis, or an address the app shortened itself, is deliberate.
    const clips = style.overflow === 'hidden' || style.overflowX === 'hidden';
    const ellipsis = style.textOverflow === 'ellipsis';
    if (ownText && clips && !ellipsis && el.scrollWidth > el.clientWidth + 2 && !text.includes('...')) {
      add('text-not-clipped', `content is ${el.scrollWidth}px wide in a ${el.clientWidth}px box`, el);
    }

    // --- No red, anywhere ---------------------------------------------------
    for (const [prop, value] of [
      ['text', style.color],
      ['background', style.backgroundColor],
      ['border', style.borderTopColor],
    ] as const) {
      if (prop === 'border' && parseFloat(style.borderTopWidth) === 0) continue;
      if (prop === 'text' && !ownText) continue;
      const colour = parseColor(value);
      if (colour && isRed(colour)) {
        add('no-red', `${prop} is ${value}, and Glow's UI never uses red`, el);
      }
    }

    // --- Text has to be readable -------------------------------------------
    const inDisabled = el.closest('[disabled], [aria-disabled="true"]') !== null;
    if (ownText && text.length > 1 && !inDisabled) {
      const fg = parseColor(style.color);
      const bg = effectiveBackground(el);
      if (fg && fg[3] > 0 && bg) {
        const ratio = contrast(fg, bg);
        const size = parseFloat(style.fontSize);
        const bold = Number(style.fontWeight) >= 700;
        // Large text is legible at a lower ratio, per the same standard.
        const required = size >= 24 || (size >= 18.66 && bold) ? 3 : MIN_CONTRAST;
        if (ratio < required) {
          add('readable-contrast', `contrast is ${ratio.toFixed(2)}:1, needs ${required}:1`, el);
        }
      }
    }
  }

  // --- Controls have to be usable ------------------------------------------
  const controls = Array.from(
    root.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')
  ).filter(isVisible);

  for (const el of controls) {
    const rect = el.getBoundingClientRect();
    const disabled = el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';

    if (phone && (rect.width < MIN_TAP || rect.height < MIN_TAP)) {
      add('tap-target', `is ${Math.round(rect.width)}x${Math.round(rect.height)}, needs ${MIN_TAP}x${MIN_TAP} on a phone`, el);
    }

    // Whether a control is reachable is not checked here: Playwright refuses
    // to click anything covered or off screen, so every click in every test
    // already enforces it, and enforces it at the moment of the click rather
    // than mid-animation.
    void disabled;
  }

  // --- Things in a row line up ---------------------------------------------
  const rows = Array.from(root.querySelectorAll('*')).filter((el) => {
    const style = getComputedStyle(el);
    if (style.display !== 'flex' || style.flexDirection !== 'row') return false;
    if (style.flexWrap === 'wrap') return false;
    const kids = Array.from(el.children).filter(isVisible);
    return kids.length > 1 && kids.every((k) => k.tagName === 'BUTTON');
  });

  for (const row of rows) {
    const kids = Array.from(row.children).filter(isVisible);
    const tops = kids.map((k) => k.getBoundingClientRect().top);
    const spread = Math.max(...tops) - Math.min(...tops);
    if (spread > 2) {
      add('row-aligned', `buttons in this row are ${spread.toFixed(1)}px out of line`, row);
    }
  }

  return findings;
}

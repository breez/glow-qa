import type { BrowserContext } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * Glow from a folder instead of from glow-app.co: GLOW_BUILD_DIR names a built
 * copy of glow-web (`vite build`), served under glow-app.co's own address, so
 * Glow keeps its real origin, storage and security rules. For testing an SDK
 * release on mainnet before Glow ships it (2026-11-18: 0.28.5, the
 * MoonPay fix). Off unless GLOW_BUILD_DIR is set; a normal run never uses it.
 *
 * The service worker is never registered (its register script is served empty),
 * so nothing is fetched behind the route's back.
 */
const DIR = process.env.GLOW_BUILD_DIR ? path.resolve(process.env.GLOW_BUILD_DIR) : '';
const ORIGIN = 'https://glow-app.co';

// glow-web's vercel.json headers, as glow-app.co sends them.
const HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://raw.githubusercontent.com; font-src 'self'; connect-src 'self' https: wss:; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; manifest-src 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy':
    'camera=(self), microphone=(), geolocation=(), payment=(), publickey-credentials-create=(self), publickey-credentials-get=(self)',
  'cache-control': 'no-store',
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
};

export const servingBuild = Boolean(DIR);

export async function serveBuild(context: BrowserContext): Promise<void> {
  if (!DIR) return;
  await context.route(`${ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/sw-register.js') return route.fulfill({ status: 200, body: '', headers: { ...HEADERS, 'content-type': 'text/javascript' } });
    if (pathname === '/sw.js') return route.fulfill({ status: 404, body: '' });
    let file = path.join(DIR, decodeURIComponent(pathname));
    if (!file.startsWith(DIR)) return route.fulfill({ status: 404, body: '' });
    const isFile = await stat(file).then((s) => s.isFile()).catch(() => false);
    if (!isFile) {
      // The app's own pages fall back to index.html; a missing file is a 404, as on Vercel.
      if (path.extname(pathname)) return route.fulfill({ status: 404, body: '' });
      file = path.join(DIR, 'index.html');
    }
    await route.fulfill({
      status: 200,
      body: await readFile(file),
      headers: { ...HEADERS, 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' },
    });
  });
}

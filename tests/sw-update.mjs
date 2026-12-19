// Service worker update test: a deploy must be adopted as a whole or not at all.
//   node tests/sw-update.mjs
// Simulates a release that changes two modules that depend on each other, with one
// download failing, then an offline launch, then a clean deploy. Exits 1 on failure.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = '/addiction-quitter/';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const overrides = new Map(); // relative path -> replacement body ("the new release")
const failing = new Set(); // relative paths the server refuses (flaky network)
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(BASE)) return void res.writeHead(404).end();
  p = p.slice(BASE.length) || 'index.html';
  if (p.endsWith('/')) p += 'index.html';
  if (failing.has(p)) return void req.socket.destroy();
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
  // Like GitHub Pages: files may be reused from the HTTP cache for ten minutes.
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' });
  res.end(overrides.has(p) ? overrides.get(p) : fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = 'http://127.0.0.1:' + server.address().port + BASE;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-sw-'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let failed = 0;
function ok(cond, what) {
  console.log((cond ? '  ok   ' : '  FAIL ') + what);
  if (!cond) failed++;
}

/** One app launch in a persistent profile. Returns what the page saw. */
async function launch({ offline = false } = {}) {
  const context = await chromium.launchPersistentContext(profile, { viewport: { width: 390, height: 844 } });
  const page = context.pages()[0] || (await context.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.setOffline(offline);
  await page.goto(URL_).catch(() => {});
  await page.waitForTimeout(1200);
  const booted = await page.evaluate(() => document.documentElement.classList.contains('ready'));
  const release = await page.evaluate(() => globalThis.__release || 'v1');
  if (!offline) {
    // Let the worker finish installing / checking for a newer release.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(2500);
  }
  await context.close();
  return { booted, release, errors };
}

try {
  let r = await launch();
  ok(r.booted && r.release === 'v1', 'first visit boots and installs the worker');

  // Release v2: app.js starts importing an export that only the new strings.js has.
  overrides.set(
    'js/app.js',
    read('js/app.js').replace("import { T } from './ui/strings.js';", "import { T, NEW_IN_V2 } from './ui/strings.js';\nglobalThis.__release = NEW_IN_V2;")
  );
  overrides.set('js/ui/strings.js', read('js/ui/strings.js') + "\nexport const NEW_IN_V2 = 'v2';\n");
  ok(overrides.get('js/app.js').includes('NEW_IN_V2'), 'test fixture patched app.js');

  failing.add('js/ui/strings.js');
  r = await launch();
  ok(r.booted && r.release === 'v1', 'launch during a half-failed refresh still runs the old release');

  r = await launch({ offline: true });
  ok(r.booted && r.release === 'v1' && !r.errors.length, 'offline launch after a half-failed refresh boots (no mixed modules)' + (r.errors[0] ? ': ' + r.errors[0] : ''));

  failing.clear();
  r = await launch();
  ok(r.booted && r.release === 'v1', 'launch that downloads the new release still runs the old one, whole');

  r = await launch({ offline: true });
  ok(r.booted && r.release === 'v2' && !r.errors.length, 'next launch runs the new release, even offline' + (r.errors[0] ? ': ' + r.errors[0] : ''));

  r = await launch();
  ok(r.booted && r.release === 'v2', 'and keeps running it');
} finally {
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nservice worker update: all passed');
process.exit(failed ? 1 : 0);

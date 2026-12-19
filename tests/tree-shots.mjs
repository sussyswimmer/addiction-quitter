// Renders the tree at every stage and writes screenshots to .shots/tree-*.png
// Usage: node tests/tree-shots.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.shots');
fs.mkdirSync(out, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.normalize(path.join(root, decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tests/tree-demo.html`;

const browser = await chromium.launch();
const errors = [];

// Frames are stepped by hand (virtual clock) so every screenshot is an exact,
// repeatable moment of the animation, however slow the headless rasteriser is.
const INIT = `
  window.__q = new Map(); window.__id = 0; window.__vt = 1000;
  window.requestAnimationFrame = (cb) => { const id = ++window.__id; window.__q.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { window.__q.delete(id); };
  window.__step = (seconds) => {
    const n = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < n; i++) { window.__vt += 1000 / 60; const q = [...window.__q.values()]; window.__q.clear(); for (const cb of q) cb(window.__vt); }
  };
  const st = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...a) => (ms >= 2000 ? 0 : st(fn, ms, ...a)); // keep wall-clock safety timers out of the way
`;

async function open(dsf, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + query);
  await page.waitForFunction(() => window.tree && window.tree.stats.width > 0);
  return { ctx, page };
}
const shot = (page, name) => page.locator('#stage').screenshot({ path: path.join(out, `tree-${name}.png`) });
const step = (page, seconds) => page.evaluate((s) => window.__step(s), seconds);

// --- growth stages ---------------------------------------------------------
{
  const { ctx, page } = await open(3);
  console.log('stats', await page.evaluate(() => window.tree.stats));
  for (const g of [0, 0.03, 0.1, 0.25, 0.5, 0.75, 1]) {
    await page.evaluate((v) => window.tree.setGrowth(v, { animate: false }), g);
    await step(page, 0.5);
    await shot(page, `g${String(g).replace('.', '_')}`);
  }

  // determinism: same seed + growth, sway frozen => identical pixels
  const hash = () => page.evaluate(() => {
    window.tree.setReducedMotion(true); window.tree.stop(); window.tree.setGrowth(0.6, { animate: false }); window.tree.render();
    const d = document.getElementById('c').toDataURL();
    let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) | 0;
    return h;
  });
  const h1 = await hash();
  await page.reload();
  await page.waitForFunction(() => window.tree && window.tree.stats.width > 0);
  const h2 = await hash();
  console.log('deterministic:', h1 === h2, h1, h2);
  if (h1 !== h2) errors.push('tree is not deterministic');

  // --- hold progress -------------------------------------------------------
  await page.evaluate(() => { window.tree.setReducedMotion(null); window.tree.start(); window.tree.setGrowth(1, { animate: false }); window.tree.setHoldProgress(0.5); });
  await step(page, 0.3); await shot(page, 'hold-0_5');
  await page.evaluate(() => window.tree.setHoldProgress(1));
  await step(page, 0.3); await shot(page, 'hold-1');
  await page.evaluate(() => window.tree.setHoldProgress(0));
  await step(page, 0.3); await shot(page, 'hold-released');

  // --- pulse ---------------------------------------------------------------
  await page.evaluate(() => window.tree.pulse());
  await step(page, 0.6); await shot(page, 'pulse');
  await step(page, 1.2);

  // --- growth animation mid-way -------------------------------------------
  await page.evaluate(() => { window.tree.setGrowth(0.2, { animate: false }); window.tree.setGrowth(0.6); });
  await step(page, 1.2); await shot(page, 'growing-mid');
  await step(page, 2.5);

  // --- shatter -------------------------------------------------------------
  await page.evaluate(() => {
    window.tree.setGrowth(1, { animate: false });
    window.__done = false; window.__sec = 0;
    window.tree.shatter().then(() => { window.__done = true; });
  });
  let at = 0;
  for (const ms of [100, 300, 500, 750, 1050, 1400, 1750]) {
    await step(page, (ms - at) / 1000); at = ms;
    await shot(page, `shatter-${ms}`);
  }
  let extra = 0;
  while (!(await page.evaluate(() => window.__done)) && extra < 3000) { await step(page, 0.05); extra += 50; }
  console.log('shatter resolved after (animation) ms:', at + extra, 'bare:', await page.evaluate(() => window.tree.isBare));
  await step(page, 0.1); await shot(page, 'shatter-bare');
  await page.evaluate(() => window.tree.setGrowth(0));
  await step(page, 0.25); await shot(page, 'seed-settling');
  await step(page, 1.2); await shot(page, 'seed-settled');

  // shatter of a small sapling
  await page.evaluate(() => { window.tree.setGrowth(0.2, { animate: false }); window.tree.shatter(); });
  await step(page, 0.5); await shot(page, 'shatter-sapling-500');
  await step(page, 2);

  // --- reduced motion ------------------------------------------------------
  await page.evaluate(() => { window.tree.setReducedMotion(true); window.tree.setGrowth(0.75, { animate: false }); });
  await step(page, 0.3); await shot(page, 'reduced-g0_75');
  await page.evaluate(() => { window.__done = false; window.tree.shatter().then(() => { window.__done = true; }); });
  let rm = 0;
  while (!(await page.evaluate(() => window.__done)) && rm < 3000) { await step(page, 0.05); rm += 50; }
  console.log('reduced-motion shatter ms:', rm);

  // --- perf: cost of one full frame at g=1, DPR 3 --------------------------
  const perf = await page.evaluate(() => {
    window.tree.setReducedMotion(null); window.tree.stop(); window.tree.setGrowth(1, { animate: false });
    const t = performance.now();
    for (let i = 0; i < 60; i++) window.tree.render();
    return (performance.now() - t) / 60;
  });
  console.log('avg render() ms at g=1 (headless SOFTWARE raster, dpr 3 — not representative of a phone GPU):', perf.toFixed(2));
  await ctx.close();
}

// --- other aspect ratios / DPRs ---------------------------------------------
for (const [shape, dsf] of [['tall', 2], ['square', 1]]) {
  const { ctx, page } = await open(dsf, `?shape=${shape}`);
  await page.evaluate(() => window.tree.setGrowth(1, { animate: false }));
  await step(page, 0.4); await shot(page, `g1-${shape}-dpr${dsf}`);
  await ctx.close();
}
// --- a few other seeds -------------------------------------------------------
for (const s of ['alpha', 'k9x2', '7']) {
  const { ctx, page } = await open(2, `?seed=${s}`);
  await page.evaluate(() => window.tree.setGrowth(1, { animate: false }));
  await step(page, 0.4); await shot(page, `seed-${s}-g1`);
  await page.evaluate(() => window.tree.setGrowth(0.25, { animate: false }));
  await step(page, 0.4); await shot(page, `seed-${s}-g0_25`);
  await ctx.close();
}

await browser.close();
server.close();
if (errors.length) { console.error('ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('ok — screenshots in', out);

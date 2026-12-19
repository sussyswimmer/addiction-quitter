// Renders icons/icon.svg into the PNG icons the manifest and iOS need.
// Usage: node tests/make-icons.mjs
// All outputs are opaque squares (no transparency, no rounded corners):
// iOS and Android apply their own mask.
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = path.join(root, 'icons');
const svg = await readFile(path.join(iconsDir, 'icon.svg'), 'utf8');

// scale = size of the mark relative to the master artwork, around the centre.
// The maskable icon keeps the mark inside the central 80% safe zone.
const targets = [
  { file: 'icon-180.png', size: 180, scale: 1 },
  { file: 'icon-192.png', size: 192, scale: 1 },
  { file: 'icon-512.png', size: 512, scale: 1 },
  { file: 'icon-maskable-512.png', size: 512, scale: 0.74 },
];

function variant(scale) {
  if (scale === 1) return svg;
  const t = `translate(256 256) scale(${scale}) translate(-256 -256)`;
  const out = svg.replace('<g id="mark">', `<g id="mark" transform="${t}">`);
  if (out === svg) throw new Error('icon.svg must contain <g id="mark">');
  return out;
}

await mkdir(iconsDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const { file, size, scale } of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const markup = variant(scale).replace('width="512" height="512"', `width="${size}" height="${size}"`);
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;background:#050505}svg{display:block}</style>${markup}`
    );
    await page.screenshot({ path: path.join(iconsDir, file), omitBackground: false, type: 'png' });
    await page.close();
    console.log('wrote', path.join('icons', file));
  }
} finally {
  await browser.close();
}

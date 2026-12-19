// End-to-end run of the whole app in an iPhone-sized Chromium.
//   node tests/e2e.mjs
// Starts its own static server on a free port, drives every flow, writes
// screenshots to .shots/ui-*.png, and exits 1 on any failed assertion, console
// error or page error.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, '.shots');
const DAY = 86400000;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// Served under a subpath, like GitHub Pages, so an absolute URL anywhere would 404.
const BASE = '/addiction-quitter/';
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(BASE)) {
    res.writeHead(404).end('outside the app subpath: ' + p);
    return;
  }
  p = p.slice(BASE.length) || 'index.html';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end('not found: ' + p);
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = 'http://127.0.0.1:' + server.address().port + BASE;

fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync(SHOTS)) if (f.startsWith('ui-')) fs.unlinkSync(path.join(SHOTS, f));

const problems = [];
let checks = 0;
function ok(cond, what) {
  checks++;
  if (!cond) {
    problems.push('ASSERT: ' + what);
    console.log('  FAIL ' + what);
  }
}
const eq = (a, b, what) => ok(a === b, what + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();

async function newPage(opts = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'en-US',
    timezoneId: 'Europe/Berlin',
    acceptDownloads: true,
    ...opts,
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push('CONSOLE: ' + m.text());
  });
  page.on('pageerror', (e) => problems.push('PAGEERROR: ' + e.message));
  page.on('requestfailed', (r) => {
    if (!context.__offline) problems.push('REQUESTFAILED: ' + r.url());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push('HTTP ' + r.status() + ': ' + r.url());
    if (!r.url().startsWith(URL_)) problems.push('OFF-ORIGIN REQUEST: ' + r.url());
  });
  return { context, page };
}

let shotN = 0;
async function shot(page, name, wait = 450) {
  await sleep(wait);
  shotN++;
  const file = path.join(SHOTS, 'ui-' + String(shotN).padStart(2, '0') + '-' + name + '.png');
  await page.screenshot({ path: file });
}

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('drop.state.v1')));
const text = (page, sel) => page.locator(sel).first().innerText();
// The day count rolls to its value; wait for it to settle before reading.
const days = async (page) => {
  let last = null;
  let same = 0;
  for (let i = 0; i < 60; i++) {
    const v = await text(page, '.count-num');
    same = v === last ? same + 1 : 0;
    if (same >= 3) return v;
    last = v;
    await sleep(150);
  }
  return last;
};

async function travel(page, d) {
  // The clock is moved at the moment the old page goes away. Setting it earlier would
  // let the still-running page see the new time for a few hundred milliseconds,
  // celebrate the milestone itself and mark it done just before the reload.
  await Promise.all([
    page.waitForEvent('load'),
    page
      .evaluate((ms) => {
        addEventListener('pagehide', () => localStorage.setItem('drop.debugOffsetMs', String(ms)));
        location.reload();
      }, Math.round(d * DAY))
      .catch(() => {}),
  ]);
  await page.waitForSelector('.view.active');
}

async function expectCelebration(page, name, shotName) {
  await page.waitForSelector('.celebrate.open', { timeout: 6000 });
  eq(await text(page, '.celebrate-name'), name, 'celebration shows ' + name);
  await shot(page, shotName, 1100);
  await page.locator('.celebrate .btn-primary').tap();
  await page.waitForSelector('.celebrate', { state: 'detached', timeout: 4000 });
}

async function tab(page, label) {
  await page.locator('#tabs .tab', { hasText: label }).tap();
  await sleep(500);
}

// Press and hold with a real touch point (CDP), the way a thumb does.
async function touchHold(page, selector, ms, during) {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  if (during) await during();
  else await sleep(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

try {
  const { context, page } = await newPage();
  await page.goto(URL_);

  // ------------------------------------------------------------ onboarding
  console.log('onboarding');
  await page.waitForSelector('.picker');
  ok((await text(page, '.picker-title')).includes('What are you quitting?'), 'onboarding title');
  eq(await page.locator('.tile').count(), 16, '15 presets + custom tile');
  ok(await page.locator('.picker-foot .btn-primary').isDisabled(), 'Start disabled before a choice');
  ok(await page.locator('#tabs').isHidden(), 'tab bar hidden during onboarding');
  await shot(page, 'onboarding');

  await page.locator('.tile', { hasText: 'Alcohol' }).tap();
  ok((await text(page, '.picker-foot .note')).includes('dangerous'), 'alcohol safety note at onboarding');
  await shot(page, 'onboarding-alcohol');

  await page.locator('.tile', { hasText: 'Something else' }).tap();
  ok(await page.locator('.picker-foot .btn-primary').isDisabled(), 'custom needs a name');
  await page.locator('.picker-custom input').fill('Nail biting');
  ok(await page.locator('.picker-foot .btn-primary').isEnabled(), 'custom with a name can start');
  await shot(page, 'onboarding-custom');

  await page.locator('.picker-scroll').evaluate((el) => (el.scrollTop = 0));
  await page.locator('.tile', { hasText: 'Vaping' }).tap();
  await page.locator('.seg-btn', { hasText: 'Earlier' }).tap();
  ok(await page.locator('.picker-date input').isVisible(), 'earlier shows a date picker');
  // A start in the future is refused inline.
  await page.locator('.picker-date input').fill('2099-01-01T10:00');
  await page.locator('.picker-foot .btn-primary').tap();
  ok((await text(page, '.picker-foot .msg')).includes('future'), 'future start refused');
  await shot(page, 'onboarding-earlier');
  await page.locator('.seg-btn', { hasText: 'Right now' }).tap();
  await page.locator('.picker-foot .btn-primary').tap();

  // ------------------------------------------------------------ home, day 0
  console.log('home');
  await page.waitForSelector('[data-view="home"].active');
  eq(await text(page, '.home-what-name'), 'Vaping / nicotine', 'home shows the tracker name');
  eq(await days(page), '0', 'day count starts at 0');
  ok(await page.locator('#tabs').isVisible(), 'tab bar visible');
  const t1 = await text(page, '.timer');
  await sleep(2100);
  const t2 = await text(page, '.timer');
  ok(t1 !== t2, 'timer ticks (' + t1 + ' -> ' + t2 + ')');
  ok(/^00:00:0\d$/.test(t2.replace(/\s/g, '')), 'timer reads h:m:s near zero: ' + t2);
  ok((await text(page, '.meta-next')).includes('to 1 day'), 'progress toward first milestone');
  ok(!(await page.locator('.home').innerText()).toLowerCase().includes('relapses'), 'no relapse count on home');
  await shot(page, 'home-day0', 1500);
  ok(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => Boolean(r.active))), 'service worker active');

  // ------------------------------------------------------------ time travel + milestones
  console.log('milestones');
  await travel(page, 1.2);
  await expectCelebration(page, 'Seed', 'milestone-1d');
  eq(await days(page), '1', 'day 1');
  eq(await text(page, '.count-label'), 'day', 'singular label');
  await shot(page, 'home-day1', 3400);

  await travel(page, 8.3);
  await expectCelebration(page, 'Seedling', 'milestone-7d');
  eq(await days(page), '8', 'day 8');
  await shot(page, 'home-day8', 3400);
  eq((await state(page)).tracker.badges.length, 3, 'three badges after 8 days');

  // Reload without moving the clock: nothing celebrates twice.
  await page.reload();
  await page.waitForSelector('[data-view="home"].active');
  await sleep(2200);
  eq(await page.locator('.celebrate').count(), 0, 'no repeat celebration on reopen');

  await travel(page, 40.4);
  await expectCelebration(page, 'Young Tree', 'milestone-30d');
  eq(await days(page), '40', 'day 40');
  await shot(page, 'home-day40', 3600);

  // ------------------------------------------------------------ craving (no reasons yet)
  console.log('craving');
  await page.locator('.craving-btn').tap();
  await page.waitForSelector('.craving.open');
  eq(await text(page, '.breath-phase'), 'Breathe in', 'breathing starts with inhale');
  eq(await text(page, '.breath-count'), 'Breath 1 of 4', 'breath counter');
  await shot(page, 'craving-inhale', 2600);
  await sleep(1600);
  eq(await text(page, '.breath-phase'), 'Hold', 'hold phase after 4 s');
  await shot(page, 'craving-hold', 300);
  await page.locator('.craving-stage .btn-quiet').tap();
  ok((await text(page, '.craving-title')).includes("Why you're doing this"), 'reasons pane title');
  ok((await text(page, '.craving-reasons')).includes('No reasons saved yet'), 'empty reasons prompt');
  await shot(page, 'craving-reasons-empty');
  await page.locator('.craving-reasons .empty .btn').tap();
  await page.waitForSelector('[data-view="settings"].active');
  await sleep(500);

  // ------------------------------------------------------------ settings: reasons (tap to add, type, edit, delete)
  console.log('settings: reasons');
  await page.locator('.chip-add', { hasText: 'My health' }).tap();
  await page.locator('.chip-add', { hasText: 'My focus' }).tap();
  await page.locator('.input-row input[type="text"]').fill('To run 10k without stopping');
  await page.locator('.input-row .btn', { hasText: 'Add' }).tap();
  eq((await state(page)).tracker.reasons.length, 3, 'three reasons saved');
  await page.locator('.reason', { hasText: 'My focus' }).getByLabel('Edit reason').tap();
  await page.locator('.reason input').fill('My focus at work');
  await page.locator('.reason .btn', { hasText: 'Save' }).tap();
  await page.locator('.reason', { hasText: 'My health' }).getByLabel('Delete reason').tap();
  const reasons = (await state(page)).tracker.reasons;
  eq(reasons.join('|'), 'My focus at work|To run 10k without stopping', 'reasons after edit + delete');
  // A reason is text, never markup.
  await page.locator('.input-row input[type="text"]').fill('<img src=x onerror=alert(1)>');
  await page.locator('.input-row .btn', { hasText: 'Add' }).tap();
  eq(await page.locator('.reasons img').count(), 0, 'typed HTML is rendered as text');
  await page.locator('.reason', { hasText: '<img' }).getByLabel('Delete reason').tap();
  await shot(page, 'settings-reasons');

  await tab(page, 'Today');
  await page.locator('.craving-btn').tap();
  await page.waitForSelector('.craving.open');
  await page.locator('.craving-stage .btn-quiet').tap();
  eq(await page.locator('.craving-reasons .reason-show').count(), 2, 'craving flow shows the reasons');
  await shot(page, 'craving-reasons', 900);
  await page.locator('.craving-actions .btn-primary').tap();
  await page.waitForSelector('.craving', { state: 'detached' });

  // ------------------------------------------------------------ a year on
  await travel(page, 400.5);
  await expectCelebration(page, 'Evergreen', 'milestone-365d');
  eq(await days(page), '400', 'day 400');
  eq(await text(page, '.meta-next'), 'Every milestone reached', 'no next milestone after a year');
  eq((await state(page)).tracker.badges.length, 9, 'all nine badges');
  await shot(page, 'home-day400', 3600);

  // ------------------------------------------------------------ hold to relapse
  console.log('relapse');
  const labelX = () => page.locator('.hold-label').evaluate((el) => el.getBoundingClientRect().left);
  const labelAtRest = await labelX();
  await touchHold(page, '.hold', 0, async () => {
    await sleep(1400);
    // (The pressed button scales by under 3%, which moves the label about a pixel.)
    ok(Math.abs((await labelX()) - labelAtRest) < 2.5, 'label does not jump sideways when the hint changes');
    const p = Number(await page.locator('.hold').evaluate((el) => el.style.getPropertyValue('--p')));
    ok(p > 0.3 && p < 0.7, 'hold progress mid-way: ' + p);
    eq(await text(page, '.hold-hint-live'), 'Keep holding', 'hint while holding');
    await shot(page, 'hold-midway', 0);
  });
  eq(await text(page, '.hold-hint-live'), 'Released. Nothing logged.', 'early release cancels');
  await sleep(900);
  eq(Number(await page.locator('.hold').evaluate((el) => el.style.getPropertyValue('--p'))), 0, 'hold springs back to 0');
  eq((await state(page)).tracker.relapses.length, 0, 'nothing logged after early release');
  eq(await days(page), '400', 'streak intact after early release');
  await sleep(500);
  ok(Math.abs((await labelX()) - labelAtRest) < 0.5, 'label back in place after release');

  // Sliding the finger off the button (and keeping it on the glass) backs out.
  await sleep(1200);
  {
    const box = await page.locator('.hold').boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await sleep(500);
    // A little thumb wobble inside the button must not cancel.
    for (const d of [4, -5, 6, -3]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + d, y: y + d, id: 1 }] });
    ok(await page.locator('.hold').evaluate((el) => el.classList.contains('holding')), 'small wobble keeps the hold going');
    for (const dy of [60, 160, 320]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - dy, id: 1 }] });
      await sleep(40);
    }
    await sleep(200);
    ok(!(await page.locator('.hold').evaluate((el) => el.classList.contains('holding'))), 'sliding off the button cancels the hold');
    await sleep(2800); // well past the 3 seconds, finger still down
    eq((await state(page)).tracker.relapses.length, 0, 'nothing logged after sliding off');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    eq(await days(page), '400', 'streak intact after sliding off');
    await sleep(600);
  }

  await touchHold(page, '.hold', 0, async () => {
    await sleep(3350);
    await shot(page, 'relapse-shatter', 0);
  });
  await page.waitForSelector('.sheet-layer.open', { timeout: 6000 });
  eq(await text(page, '.sheet-title'), 'Streak reset. Day 0.', 'neutral relapse title');
  eq(await days(page), '0', 'streak reset to 0');
  let st = await state(page);
  eq(st.tracker.relapses.length, 1, 'one relapse logged');
  ok(st.tracker.bestMs >= 400 * DAY, 'best streak kept');
  eq(st.tracker.badges.length, 9, 'badges kept');
  eq(await page.locator('.sheet .chip').count(), 11, '7 triggers + 4 moods');
  eq(await text(page, '.sheet .btn-block'), 'Skip', 'sheet is skippable');
  await shot(page, 'relapse-sheet', 700);
  await page.locator('.sheet .chip', { hasText: 'Stressed' }).tap();
  await page.locator('.sheet .chip', { hasText: 'Flat' }).tap();
  st = await state(page);
  eq(st.tracker.relapses[0].trigger + '/' + st.tracker.relapses[0].mood, 'stressed/flat', 'trigger and mood saved by tap');
  await shot(page, 'relapse-sheet-picked');
  await page.locator('.sheet .btn-block', { hasText: 'Done' }).tap();
  eq(await text(page, '.sheet-title'), 'Why you started', 'reasons shown after a relapse');
  eq(await page.locator('.sheet .reason-show').count(), 2, 'both reasons listed');
  await shot(page, 'relapse-reasons', 800);
  await page.locator('.sheet .btn-block', { hasText: 'Continue' }).tap();
  await page.waitForSelector('.toast.open');
  ok((await text(page, '.toast')).includes('Relapse logged.'), 'toast after relapse');
  await shot(page, 'home-after-relapse', 1600);
  ok((await text(page, '.home-best')).includes('400d'), 'best streak shown on home');

  // Undo from the toast.
  await page.locator('.toast-action').tap();
  await sleep(300);
  st = await state(page);
  eq(st.tracker.relapses.length, 0, 'undo removes the relapse');
  eq(await days(page), '400', 'undo restores the streak');
  await shot(page, 'home-after-undo', 3400);
  eq(await page.locator('.celebrate').count(), 0, 'undo does not re-celebrate');

  // Relapse again, this time with the keyboard (hold Space), then skip both questions.
  await page.locator('.hold').focus();
  await page.keyboard.down('Space');
  await sleep(1000);
  await page.keyboard.up('Space');
  await sleep(700);
  eq((await state(page)).tracker.relapses.length, 0, 'short key press does nothing');
  await page.keyboard.down('Space');
  await sleep(3300);
  await page.keyboard.up('Space');
  await page.waitForSelector('.sheet-layer.open', { timeout: 6000 });
  await page.locator('.sheet .chip', { hasText: 'Bored' }).tap();
  await page.locator('.sheet .chip', { hasText: 'Bored' }).tap(); // tap again clears
  eq((await state(page)).tracker.relapses[0].trigger, null, 'tapping a chip again clears it');
  await page.locator('.sheet .chip', { hasText: 'Bored' }).tap();
  await page.locator('.sheet .chip', { hasText: 'Low' }).tap();
  await page.locator('.sheet .btn-block', { hasText: 'Done' }).tap();
  await page.locator('.sheet .btn-block', { hasText: 'Continue' }).tap();
  await page.waitForSelector('.sheet-layer', { state: 'detached' });
  eq((await state(page)).tracker.relapses.length, 1, 'second relapse stands');

  // ------------------------------------------------------------ stats
  console.log('stats');
  await travel(page, 403.6); // three clean days after the relapse
  await expectCelebration(page, 'Sprout', 'milestone-after-relapse');
  await tab(page, 'Stats');
  eq(await text(page, '.page-title'), 'Stats', 'stats title');
  const tiles = await page.locator('.stat').allInnerTexts();
  ok(tiles[0].startsWith('1'), 'total relapses 1: ' + tiles[0]);
  ok(tiles[1].includes('201d') || tiles[1].includes('202d'), 'average streak about 201 days: ' + tiles[1]);
  ok(tiles[2].includes('400d'), 'best streak 400d: ' + tiles[2]);
  eq(await page.locator('[data-view="stats"] .cal-month').count(), 6, 'six newest months first');
  eq(await page.locator('[data-view="stats"] .cal-relapse:not(.cal-swatch)').count(), 1, 'one relapse day in the heatmap');
  eq(await page.locator('[data-view="stats"] .cal-today:not(.cal-swatch)').count(), 1, 'today marked');
  await shot(page, 'stats-top');
  await page.locator('[data-view="stats"] .btn', { hasText: 'Show earlier months' }).tap();
  ok((await page.locator('[data-view="stats"] .cal-month').count()) > 6, 'earlier months load');
  ok((await text(page, '[data-view="stats"]')).includes('By trigger'), 'trigger pattern section');
  ok((await text(page, '[data-view="stats"]')).includes('By time of day'), 'time of day section');
  await page.locator('[data-view="stats"]').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shot(page, 'stats-patterns', 1200);

  // ------------------------------------------------------------ journey
  console.log('journey');
  await tab(page, 'Journey');
  const journey = await text(page, '[data-view="journey"]');
  ok(journey.includes('Time reclaimed'), 'time reclaimed card');
  ok(journey.includes('YOU ARE HERE') || journey.includes('You are here'), 'you-are-here marker');
  ok(journey.includes('none of this is medical advice'), 'health preface is hedged');
  eq(await page.locator('.tl-reached').count(), 2, 'two timeline entries reached at day 3');
  eq(await text(page, '.card-aside'), '9 of 9', 'badge count');
  await shot(page, 'journey-top');
  await page.locator('[data-view="journey"]').evaluate((el) => (el.scrollTop = 520));
  await shot(page, 'journey-timeline');
  await page.locator('[data-view="journey"]').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shot(page, 'journey-badges');

  // ------------------------------------------------------------ settings
  console.log('settings');
  await tab(page, 'Settings');
  ok((await text(page, '.disclaimer')).includes('not medical advice'), 'quiet medical line');
  ok((await text(page, '.version')).startsWith('Drop '), 'version shown');
  await shot(page, 'settings-top');

  // minutes per day
  const before = (await state(page)).tracker.minutesPerDay;
  await page.getByLabel('Five minutes more').tap();
  await page.getByLabel('Five minutes more').tap();
  await page.getByLabel('Five minutes less').tap();
  eq((await state(page)).tracker.minutesPerDay, before + 5, 'stepper changes minutes per day');

  // edit streak start: refused when earlier than the last relapse or in the future
  const startInput = page.locator('[data-view="settings"] input[type="datetime-local"]');
  await startInput.fill('2020-01-01T10:00');
  await page.locator('[data-view="settings"] .input-row .btn', { hasText: 'Save' }).last().tap();
  ok((await text(page, '[data-view="settings"] .msg:not([hidden])')).includes('earlier than your last relapse'), 'start before last relapse refused inline');
  await shot(page, 'settings-start-error');
  await startInput.fill('2099-01-01T10:00');
  await page.locator('[data-view="settings"] .input-row .btn', { hasText: 'Save' }).last().tap();
  ok((await text(page, '[data-view="settings"] .msg:not([hidden])')).includes('future'), 'future start refused inline');
  // valid: one day later than the real start
  const newStart = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('drop.state.v1')).tracker.startedAt + 86400000;
    const d = new Date(s);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  });
  await startInput.fill(newStart);
  await page.locator('[data-view="settings"] .input-row .btn', { hasText: 'Save' }).last().tap();
  ok((await text(page, '[data-view="settings"] .msg:not([hidden])')).includes('Start updated'), 'start edit saved');
  await tab(page, 'Today');
  eq(await days(page), '2', 'streak follows the edited start');
  await tab(page, 'Settings');
  ok(await page.locator('.row-btn', { hasText: 'Undo last relapse' }).isVisible(), 'undo available in settings');
  await page.locator('[data-view="settings"]').evaluate((el) => (el.scrollTop = 560));
  await shot(page, 'settings-streak');

  // export
  console.log('backup');
  await page.locator('.row-btn', { hasText: 'Export backup' }).tap();
  await page.waitForSelector('.sheet-layer.open');
  ok(/^drop-backup-\d{4}-\d\d-\d\d\.json$/.test(await text(page, '.filename')), 'export filename');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.sheet .btn', { hasText: 'Save file' }).tap()]);
  ok(/^drop-backup-\d{4}-\d\d-\d\d\.json$/.test(download.suggestedFilename()), 'download name ' + download.suggestedFilename());
  const backupPath = path.join(os.tmpdir(), 'drop-e2e-' + Date.now() + '.json');
  await download.saveAs(backupPath);
  const backup = fs.readFileSync(backupPath, 'utf8');
  const parsed = JSON.parse(backup);
  eq(parsed.app + '/' + parsed.kind, 'drop/backup', 'backup envelope');
  eq(parsed.state.tracker.relapses.length, 1, 'backup holds the history');
  await page.locator('.sheet .btn', { hasText: 'Show as text' }).tap();
  eq(await page.locator('.export-text textarea').inputValue(), backup, 'text fallback matches the file');
  await page.locator('.export-text .btn', { hasText: 'Copy' }).tap();
  await shot(page, 'export-sheet');
  await page.locator('.sheet-head .icon-btn').tap();
  await page.waitForSelector('.sheet-layer', { state: 'detached' });

  // import: bad input is refused, nothing changes
  await page.locator('.row-btn', { hasText: 'Import backup' }).tap();
  await page.waitForSelector('.sheet-layer.open');
  await page.locator('.sheet textarea').fill('{"not":"a backup"');
  await page.locator('.sheet .btn', { hasText: 'Check backup' }).tap();
  ok((await text(page, '.sheet .msg')).includes('not valid JSON'), 'invalid JSON refused');
  await page.locator('.sheet textarea').fill(JSON.stringify({ app: 'drop', state: { v: 99, tracker: null } }));
  await page.locator('.sheet .btn', { hasText: 'Check backup' }).tap();
  ok((await text(page, '.sheet .msg')).includes('newer version'), 'newer version refused');
  await shot(page, 'import-error');
  await page.locator('.sheet-head .icon-btn').tap();
  await page.waitForSelector('.sheet-layer', { state: 'detached' });
  eq((await state(page)).tracker.relapses.length, 1, 'failed import leaves data alone');

  // switch addiction
  console.log('switch');
  await page.locator('.row-btn', { hasText: 'Switch what I am quitting' }).tap();
  await page.waitForSelector('.full.open .picker');
  await page.locator('.full .tile', { hasText: 'Something else' }).tap();
  await page.locator('.full .picker-custom input').fill('Nail biting');
  await shot(page, 'switch-picker');
  await page.locator('.full .picker-foot .btn-primary').tap();
  await page.waitForSelector('.dialog-layer.open');
  ok((await text(page, '.dialog-title')).includes('Nail biting'), 'switch asks to confirm');
  await shot(page, 'switch-confirm');
  await page.locator('.dialog [data-confirm]').tap();
  await page.waitForSelector('[data-view="home"].active');
  await sleep(600);
  eq(await text(page, '.home-what-name'), 'Nail biting', 'new tracker active');
  eq(await days(page), '0', 'new tracker starts fresh');
  st = await state(page);
  eq(st.archive.length, 1, 'old tracker archived');
  eq(st.tracker.reasons.length, 0, 'fresh tracker');
  await shot(page, 'home-switched', 1500);
  await tab(page, 'Journey');
  ok((await text(page, '[data-view="journey"]')).includes('From earlier trackers'), 'archived badges still listed');
  eq(await page.locator('.badge-locked').count(), 9, 'new tracker has no badges yet');
  await page.locator('[data-view="journey"]').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shot(page, 'journey-custom-badges');
  await tab(page, 'Stats');
  ok((await text(page, '[data-view="stats"]')).includes('No relapses logged'), 'stats empty state');
  await shot(page, 'stats-empty');

  // erase everything (two steps), then restore the backup from onboarding
  console.log('erase + restore');
  await tab(page, 'Settings');
  await page.locator('.row-btn', { hasText: 'Erase everything' }).tap();
  await page.waitForSelector('.dialog-layer.open');
  await shot(page, 'erase-confirm');
  await page.locator('.dialog [data-confirm]').tap();
  await sleep(500);
  await page.waitForSelector('.dialog-layer.open');
  eq(await text(page, '.dialog-title'), 'This cannot be undone.', 'second erase step');
  await page.locator('.dialog [data-confirm]').tap();
  await page.waitForSelector('[data-view="onboarding"].active');
  eq((await state(page)).tracker, null, 'everything erased');
  await sleep(600);
  await page.locator('.picker-restore').tap();
  await page.waitForSelector('.sheet-layer.open');
  await page.locator('.sheet input[type="file"]').setInputFiles(backupPath);
  await page.waitForSelector('.import-ok:not([hidden])');
  ok((await text(page, '.import-ok')).includes('Vaping / nicotine, 1 relapse, 9 badges'), 'import summary');
  await shot(page, 'import-valid');
  await page.locator('.import-ok .btn-primary').tap();
  await page.waitForSelector('.dialog-layer.open');
  await page.locator('.dialog [data-confirm]').tap();
  await page.waitForSelector('[data-view="home"].active');
  await sleep(500);
  eq(await text(page, '.home-what-name'), 'Vaping / nicotine', 'backup restored');
  st = await state(page);
  eq(JSON.stringify(st), JSON.stringify(parsed.state), 'import round trip is exact');
  eq(await days(page), '2', 'restored streak');
  await shot(page, 'home-restored', 3200);

  // undo from settings
  await tab(page, 'Settings');
  await page.locator('.row-btn', { hasText: 'Undo last relapse' }).tap();
  await sleep(400);
  eq((await state(page)).tracker.relapses.length, 0, 'settings undo works after a restore');
  eq(await page.locator('.row-btn', { hasText: 'Undo last relapse' }).count(), 0, 'undo row gone once used');
  await tab(page, 'Today');
  eq(await days(page), '403', 'streak back to 403 days');

  // ------------------------------------------------------------ layout checks on the live DOM
  console.log('layout');
  for (const view of ['Today', 'Stats', 'Journey', 'Settings']) {
    await tab(page, view);
    const report = await page.evaluate(() => {
      const out = [];
      const active = document.querySelector('.view.active');
      const vw = window.innerWidth;
      for (const el of active.querySelectorAll('button, input, a, label.btn')) {
        const r = el.getBoundingClientRect();
        if (!r.width || el.closest('[hidden]')) continue;
        if (r.width < 44 || r.height < 44) out.push('small target ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + el.className);
        if (r.left < -0.5 || r.right > vw + 0.5) out.push('off-screen ' + el.className);
      }
      if (active.scrollWidth > active.clientWidth + 1) out.push('horizontal overflow');
      return out;
    });
    ok(report.length === 0, view + ' layout: ' + report.join('; '));
  }
  await tab(page, 'Today');
  const overlap = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const tree = r('.tree-canvas');
    const count = r('.count-num');
    const hold = r('.hold');
    const tabs = r('#tabs');
    return { treeBottom: tree.bottom, countTop: count.top, holdBottom: hold.bottom, tabsTop: tabs.top, treeH: tree.height };
  });
  ok(overlap.treeBottom <= overlap.countTop + 8, 'tree does not overlap the day count ' + JSON.stringify(overlap));
  ok(overlap.holdBottom <= overlap.tabsTop, 'hold button sits above the tab bar');
  ok(overlap.treeH >= 250, 'tree has room: ' + overlap.treeH);
  // ------------------------------------------------------------ offline (service worker cache)
  console.log('offline');
  context.__offline = true;
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('[data-view="home"].active');
  eq(await days(page), '403', 'app opens offline with its data');
  for (const view of ['Stats', 'Journey', 'Settings', 'Today']) await tab(page, view);
  await shot(page, 'offline-home', 2500);
  await context.setOffline(false);
  context.__offline = false;
  await context.close();

  // ------------------------------------------------------------ edge cases
  console.log('edge cases');
  {
    // Double-tapping Start must not fall through onto the tab bar that appears under it.
    const { context: c2, page: p2 } = await newPage();
    await p2.goto(URL_);
    await p2.waitForSelector('.picker');
    await p2.locator('.tile', { hasText: 'Gambling' }).tap();
    const b = await p2.locator('.picker-foot .btn-primary').boundingBox();
    await p2.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await p2.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(900);
    ok(await p2.locator('[data-view="home"].active').count(), 'double-tapping Start lands on Home');
    eq((await state(p2)).archive.length, 0, 'double-tapping Start creates one tracker');
    await tab(p2, 'Journey');
    ok(await p2.locator('[data-view="journey"].active').count(), 'tabs work again right after');
    await tab(p2, 'Today');

    // A milestone crossed in the middle of a hold waits for the hold to end.
    await travel(p2, 3 - 120000 / DAY);
    await p2.waitForSelector('.celebrate.open', { timeout: 6000 }); // 1 day, crossed while "closed"
    await p2.locator('.celebrate .btn-primary').tap();
    await p2.waitForSelector('.celebrate', { state: 'detached' });
    // Re-aim the clock so 3 days lands about 1.2 s into the hold.
    await p2.evaluate((dayMs) => {
      const t = JSON.parse(localStorage.getItem('drop.state.v1')).tracker;
      localStorage.setItem('drop.debugOffsetMs', String(t.startedAt + 3 * dayMs - 1200 - Date.now()));
    }, DAY);
    await touchHold(p2, '.hold', 0, async () => {
      await sleep(2300);
      eq(await p2.locator('.celebrate').count(), 0, 'no celebration opens over a hold in progress');
    });
    eq((await state(p2)).tracker.relapses.length, 0, 'released hold logged nothing');
    await p2.waitForSelector('.celebrate.open', { timeout: 6000 });
    eq(await text(p2, '.celebrate .medal-num'), '3', 'the 3-day celebration follows once the hold is released');
    // Dismissing the celebration takes its particles with it.
    await sleep(800);
    await p2.locator('.celebrate .btn-primary').tap();
    await p2.waitForSelector('.celebrate', { state: 'detached' });
    await sleep(250);
    const lit = await p2.evaluate(() => {
      const c = document.getElementById('fx');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n;
    });
    eq(lit, 0, 'no particles left over Home after the celebration closes');
    await c2.close();

    // Storage that refuses writes: the app says so instead of silently forgetting.
    const { context: c3, page: p3 } = await newPage();
    await c3.addInitScript(() => {
      Storage.prototype.setItem = function () {
        throw new DOMException('quota', 'QuotaExceededError');
      };
    });
    await p3.goto(URL_);
    await p3.waitForSelector('.picker');
    ok(await p3.locator('#storage-notice').isVisible(), 'blocked storage shows a standing notice');
    ok((await text(p3, '#storage-notice')).includes('cannot save on this device'), 'notice explains that nothing is saved');
    await shot(p3, 'storage-blocked');
    await p3.locator('.tile', { hasText: 'Sugar' }).tap();
    await p3.locator('.picker-foot .btn-primary').tap();
    await p3.waitForSelector('.toast.open', { timeout: 3000 });
    eq(await text(p3, '.toast-text'), 'Could not save on this device.', 'a failed save is announced');
    const fit = await p3.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { holdBottom: r('.hold').bottom, tabsTop: r('#tabs').top, tree: r('.tree-canvas').height };
    });
    ok(fit.holdBottom <= fit.tabsTop && fit.tree >= 200, 'home still fits with the notice showing ' + JSON.stringify(fit));
    await shot(p3, 'storage-blocked-home', 1200);
    await c3.close();

    // Saved data that cannot be read: onboarding says so and lets the user copy it out.
    const { context: c4, page: p4 } = await newPage();
    await p4.goto(URL_);
    await p4.evaluate(() => localStorage.setItem('drop.state.v1', '{"v":1,"tracker":{"name":"Broken"'));
    await p4.reload();
    await p4.waitForSelector('.picker');
    ok((await text(p4, '.picker-unread')).includes('could not be read'), 'unreadable saved data is reported on onboarding');
    await shot(p4, 'unreadable-notice');
    await p4.locator('.picker-unread .btn').tap();
    await p4.waitForSelector('.sheet-layer.open');
    eq(await p4.locator('.sheet textarea').inputValue(), '{"v":1,"tracker":{"name":"Broken"', 'the raw saved data can be viewed and copied');
    await shot(p4, 'unreadable-sheet');
    await c4.close();
  }

  // ------------------------------------------------------------ small phone + reduced motion
  console.log('small phone, reduced motion');
  const small = await newPage({ viewport: { width: 375, height: 667 }, reducedMotion: 'reduce' });
  await small.page.goto(URL_);
  await small.page.evaluate((b) => {
    localStorage.setItem('drop.state.v1', JSON.stringify(JSON.parse(b).state));
    localStorage.setItem('drop.debugOffsetMs', String(Math.round(403.6 * 86400000)));
  }, backup);
  await small.page.reload();
  await small.page.waitForSelector('[data-view="home"].active');
  await shot(small.page, 'small-home', 1200);
  const sm = await small.page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { tree: r('.tree-canvas').height, holdBottom: r('.hold').bottom, tabsTop: r('#tabs').top };
  });
  ok(sm.tree >= 120 && sm.holdBottom <= sm.tabsTop, 'home fits a 667px-tall phone ' + JSON.stringify(sm));
  await small.page.locator('.craving-btn').tap();
  await small.page.waitForSelector('.craving.open');
  await shot(small.page, 'small-craving', 600);
  await small.page.locator('.full-top .icon-btn').tap();
  await small.page.waitForSelector('.craving', { state: 'detached' });
  await touchHold(small.page, '.hold', 3300);
  await small.page.waitForSelector('.sheet-layer.open', { timeout: 6000 });
  await shot(small.page, 'small-relapse-sheet', 500);
  await small.context.close();
} catch (e) {
  problems.push('EXCEPTION: ' + (e && e.stack ? e.stack : e));
} finally {
  await browser.close();
  server.close();
}

console.log('\n' + checks + ' checks, ' + shotN + ' screenshots in .shots/ui-*.png');
if (problems.length) {
  console.log(problems.length + ' problem(s):');
  for (const p of problems) console.log(' - ' + p);
  process.exit(1);
}
console.log('e2e OK');

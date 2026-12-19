// Drop - UI wiring: boot, navigation, the one-second clock, milestone checks.
import * as S from './store.js';
import { createFx, haptic } from './fx.js';
import { ctx } from './ui/ctx.js';
import { h, icon, toast, hideToast, layersOpen, onLayersIdle } from './ui/dom.js';
import { T } from './ui/strings.js';
import { buildPicker } from './ui/picker.js';
import { buildHome, updateHome, mountTree, syncTree, holdActive } from './ui/home.js';
import { openCelebration } from './ui/flows.js';
import { renderStats } from './ui/stats.js';
import { renderJourney } from './ui/journey.js';
import { renderSettings, openImport, openUnreadData } from './ui/settings.js';

const TABS = [
  { id: 'home', label: T.tabHome, icon: 'home' },
  { id: 'stats', label: T.tabStats, icon: 'stats' },
  { id: 'journey', label: T.tabJourney, icon: 'journey' },
  { id: 'settings', label: T.tabSettings, icon: 'settings' },
];
const RENDER = { stats: renderStats, journey: renderJourney, settings: renderSettings };

const viewsEl = document.getElementById('views');
const tabsEl = document.getElementById('tabs');
const views = {};
const tabButtons = {};
let tickTimer = 0;
let milestoneTimer = 0;
let tabsLockedUntil = 0; // tab taps are ignored until then (see enterApp)

// The tree module is front-loaded visually, and so is store.growth(); raising it to a
// power spreads the change out: 1 day is a sprout, a month a young tree, a year full.
ctx.treeGrowth = (ms) => Math.pow(S.growth(ms), 1.4);

// ---------------------------------------------------------------- shell

function buildShell() {
  for (const tab of TABS) {
    const page = tab.id === 'home' ? buildHome() : h('div', { class: 'page' });
    const view = h('section', { class: 'view' + (tab.id === 'home' ? '' : ' scroller'), 'data-view': tab.id, 'aria-label': tab.label, inert: true }, page);
    views[tab.id] = view;
    viewsEl.append(view);

    const btn = h(
      'button',
      { type: 'button', class: 'tab', 'aria-label': tab.label, onclick: () => performance.now() >= tabsLockedUntil && ctx.go(tab.id) },
      icon(tab.icon, 'tab-icon'),
      h('span', { class: 'tab-label', text: tab.label })
    );
    tabButtons[tab.id] = btn;
    tabsEl.append(btn);
  }
  tabsEl.setAttribute('aria-label', T.tabsLabel);
  views.onboarding = h('section', { class: 'view', 'data-view': 'onboarding', 'aria-label': T.pickTitle, inert: true });
  viewsEl.append(views.onboarding);
}

function show(id) {
  const order = ['onboarding', ...TABS.map((t) => t.id)];
  const to = order.indexOf(id);
  for (const key of Object.keys(views)) {
    const v = views[key];
    const active = key === id;
    v.classList.toggle('active', active);
    v.inert = !active;
    // Inactive views wait on the side they would slide in from.
    v.style.setProperty('--dx', active ? '0px' : order.indexOf(key) < to ? '-28px' : '28px');
  }
  for (const key of Object.keys(tabButtons)) {
    const on = key === id;
    tabButtons[key].classList.toggle('active', on);
    if (on) tabButtons[key].setAttribute('aria-current', 'page');
    else tabButtons[key].removeAttribute('aria-current');
  }
}

function renderTab(id) {
  const fn = RENDER[id];
  if (fn) fn(views[id].querySelector('.page'));
}

ctx.go = (id) => {
  if (!ctx.state.tracker) return;
  const changed = ctx.tab !== id;
  ctx.tab = id;
  renderTab(id);
  if (changed && views[id].classList.contains('scroller')) views[id].scrollTop = 0;
  show(id);
  if (changed) haptic('tick');
  if (ctx.tree) {
    if (id === 'home') ctx.tree.start();
    else ctx.tree.stop();
  }
};

ctx.refresh = ({ self = true, tree = false } = {}) => {
  if (!ctx.state.tracker) return;
  updateHome();
  if (tree) syncTree();
  if (self) renderTab(ctx.tab);
};

// ---------------------------------------------------------------- tracker lifecycle

function showOnboarding() {
  clearTimeout(tickTimer);
  if (ctx.tree) ctx.tree.destroy();
  ctx.tree = null;
  tabsEl.hidden = true;
  views.onboarding.replaceChildren(
    buildPicker({
      mode: 'first',
      onRestore: openImport,
      onShowUnread: S.corruptCopy() != null ? openUnreadData : undefined,
      onSubmit: (opts) => {
        S.startTracker(ctx.state, opts); // throws a readable Error on bad input
        S.requestPersist();
        haptic('success');
        enterApp();
      },
    })
  );
  show('onboarding');
}

function enterApp() {
  // The Start button sits where the tab bar appears: the second tap of a double-tap
  // must not land on a tab.
  if (tabsEl.hidden) tabsLockedUntil = performance.now() + 500;
  tabsEl.hidden = false;
  ctx.tab = 'home';
  show('home');
  mountTree();
  views.onboarding.replaceChildren();
  tick();
  scheduleMilestoneCheck(900);
}

/** The tracker object was replaced (switch, import, erase): rebuild around it. */
ctx.trackerChanged = () => {
  hideToast();
  if (!ctx.state.tracker) return showOnboarding();
  enterApp();
};

ctx.replaceState = (next) => {
  S.save(next);
  ctx.state = next;
  ctx.trackerChanged();
};

ctx.undoRelapse = () => {
  try {
    S.undoLastRelapse(ctx.state);
  } catch (e) {
    toast(e.message);
    return;
  }
  haptic('success');
  ctx.refresh({ tree: true });
  toast(T.relapseUndone);
  scheduleMilestoneCheck(1200);
};

// ---------------------------------------------------------------- milestones

ctx.checkMilestones = () => {
  const t = ctx.state.tracker;
  if (!t || document.hidden || ctx.sequence || layersOpen() || holdActive()) return;
  const pending = S.pendingMilestones(t);
  if (!pending.length) return;
  const top = pending[pending.length - 1];
  S.markCelebrated(ctx.state, pending); // persist first, then celebrate
  ctx.refresh();
  openCelebration(top, pending.length - 1);
};

function scheduleMilestoneCheck(ms) {
  clearTimeout(milestoneTimer);
  milestoneTimer = setTimeout(ctx.checkMilestones, ms);
}
onLayersIdle(() => scheduleMilestoneCheck(400));

// ---------------------------------------------------------------- clock

// One tick per second, re-aligned to the streak's own second boundary every time, and
// always computed from now(): it cannot drift and survives the app being suspended.
function tick() {
  clearTimeout(tickTimer);
  const t = ctx.state.tracker;
  if (!t || document.hidden) return;
  updateHome();
  if (!layersOpen() && !ctx.sequence && !holdActive() && S.pendingMilestones(t).length) ctx.checkMilestones();
  const into = S.streakMs(t) % S.SECOND;
  tickTimer = setTimeout(tick, S.SECOND - into + 4);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return clearTimeout(tickTimer);
  if (!ctx.state.tracker) return;
  ctx.refresh({ tree: true });
  tick();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && ctx.state.tracker) tick();
});

// ---------------------------------------------------------------- boot

// Storage that silently forgets is worse than an error: say so, and keep saying so.
let saveWarnedAt = -Infinity;
function watchStorage() {
  const notice = document.getElementById('storage-notice');
  if (notice && !S.storageWorks()) {
    notice.textContent = T.storageBlocked;
    notice.hidden = false;
  }
  S.onSaveFailed(() => {
    if (notice) {
      notice.textContent = T.storageBlocked;
      notice.hidden = false;
    }
    // One toast per burst of failed saves, shown after the action that caused it.
    if (performance.now() - saveWarnedAt < 4000) return;
    saveWarnedAt = performance.now();
    setTimeout(() => toast(T.saveFailed, { ms: 5000 }), 0);
  });
}

function boot() {
  watchStorage();
  ctx.state = S.load();
  ctx.fx = createFx(document.getElementById('fx'));
  buildShell();
  if (ctx.state.tracker) {
    enterApp();
    S.requestPersist();
  } else {
    showOnboarding();
  }
  document.documentElement.classList.add('ready');
}

// Stray long-press menus and pinch zoom have no place in a Home Screen app.
document.addEventListener('contextmenu', (e) => {
  if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) e.preventDefault();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

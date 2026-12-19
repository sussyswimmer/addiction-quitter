// Home: the tree, the day count, the ticking line, and the hold-to-relapse button.
import * as S from '../store.js';
import { iconFor } from '../data.js';
import { createTree } from '../tree.js';
import { animateNumber, haptic, tween, ease, clamp } from '../fx.js';
import { ctx } from './ctx.js';
import { h, icon, rawIcon, toast, reduced, layersOpen } from './dom.js';
import { T, fmtDur, fmtReclaimed, fmtRemaining, hms } from './strings.js';
import { openCraving, openRelapseSheet } from './flows.js';

const HOLD_MS = 3000;
const RING_C = 2 * Math.PI * 11; // circumference of the progress ring (r = 11)

const els = {};
let shownDays = null; // day count currently painted (null = nothing yet)
let lastGrowth = -1;
let iconFor_ = '';

export function buildHome() {
  els.icon = h('span', { class: 'ic home-what-icon' });
  els.name = h('span', { class: 'home-what-name' });
  els.best = h('span', { class: 'num' });
  els.treeBox = h('div', { class: 'tree-box' });
  els.days = h('span', { class: 'count-num num', text: '0' });
  els.daysLabel = h('span', { class: 'count-label', text: T.days });
  els.timerChars = Array.from('00:00:00', (c) => h('span', { class: c === ':' ? 'sep' : 'dig', text: c }));
  els.timer = h('div', { class: 'timer num', 'aria-hidden': 'true' }, els.timerChars);
  els.sr = h('span', { class: 'sr-only' });
  els.bar = h('span', { class: 'meter-fill' });
  els.next = h('span', { class: 'meta-next' });
  els.reclaimed = h('span', { class: 'meta-reclaimed num' });

  els.holdHint = h('span', { class: 'hold-hint hold-hint-live', text: T.relapseHint });
  els.hold = h(
    'button',
    { type: 'button', class: 'hold', 'aria-label': T.relapseAria },
    h('span', { class: 'hold-fill', 'aria-hidden': 'true' }),
    h('span', {
      class: 'hold-ring',
      'aria-hidden': 'true',
      icon:
        '<svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke-width="2.500" stroke-linecap="round">' +
        '<circle class="hold-ring-track" cx="14" cy="14" r="11"/>' +
        '<circle class="hold-ring-arc" cx="14" cy="14" r="11" transform="rotate(-90 14 14)" stroke-dasharray="' +
        RING_C.toFixed(2) +
        '"/></svg>',
    }),
    // The hint changes while held. An invisible copy of the resting hint holds the
    // width so the ring and label never shift when the text changes.
    h(
      'span',
      { class: 'hold-text' },
      h('span', { class: 'hold-label', text: T.relapseBtn }),
      h('span', { class: 'hold-hint-box' }, h('span', { class: 'hold-hint hold-hint-sizer', 'aria-hidden': 'true', text: T.relapseHint }), els.holdHint)
    )
  );
  setupHold(els.hold);

  return h(
    'div',
    { class: 'home' },
    h(
      'header',
      { class: 'home-top' },
      h('div', { class: 'home-what' }, els.icon, els.name),
      h('div', { class: 'home-best' }, h('span', { class: 'home-best-label', text: T.best }), els.best)
    ),
    els.treeBox,
    h(
      'div',
      { class: 'count' },
      els.days,
      h('div', { class: 'count-sub' }, els.daysLabel, els.timer),
      els.sr
    ),
    h(
      'div',
      { class: 'meta' },
      h('div', { class: 'meter', 'aria-hidden': 'true' }, els.bar),
      h('div', { class: 'meta-row' }, els.next, els.reclaimed)
    ),
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'button', class: 'craving-btn', onclick: () => openCraving() }, icon('breath'), h('span', { text: T.cravingBtn })),
      els.hold
    )
  );
}

/** (Re)create the tree for the active tracker. Each tracker has its own seed. */
export function mountTree() {
  if (ctx.tree) ctx.tree.destroy();
  ctx.tree = null;
  const t = ctx.state.tracker;
  if (!t) {
    els.treeBox.replaceChildren();
    return;
  }
  const canvas = h('canvas', { class: 'tree-canvas', 'aria-hidden': 'true' });
  els.treeBox.replaceChildren(canvas);
  ctx.tree = createTree(canvas, { seed: t.id, maxDpr: 3 });
  const g = ctx.treeGrowth(S.streakMs(t));
  // Open on the seed and let the tree grow to where the streak is.
  ctx.tree.setGrowth(0, { animate: false });
  ctx.tree.setGrowth(g);
  lastGrowth = g;
  shownDays = null;
}

function paintTimer(text) {
  const chars = els.timerChars;
  for (let i = 0; i < chars.length; i++) {
    const c = text[i] || '0';
    const el = chars[i];
    if (el.textContent === c) continue;
    el.textContent = c;
    if (!reduced() && el.animate && !document.hidden) {
      el.animate(
        [
          { transform: 'translateY(0.35em)', opacity: 0.2 },
          { transform: 'translateY(0)', opacity: 1 },
        ],
        { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
  }
}

/** Repaint everything on Home from the clock. Called every second. */
export function updateHome() {
  const t = ctx.state.tracker;
  if (!t || !els.days) return;
  const nowMs = S.now();
  const parts = S.streakParts(t, nowMs);
  const ms = S.streakMs(t, nowMs);

  if (iconFor_ !== t.id) {
    iconFor_ = t.id;
    els.icon.innerHTML = iconFor(t.addictionId); // static SVG from data.js
  }
  if (els.name.textContent !== t.name) els.name.textContent = t.name;

  if (shownDays !== parts.days) {
    const from = shownDays == null ? 0 : shownDays;
    shownDays = parts.days;
    animateNumber(els.days, from, parts.days, parts.days === from ? 0 : clamp(500 + Math.abs(parts.days - from) * 12, 500, 1400));
    els.daysLabel.textContent = parts.days === 1 ? T.day : T.days;
  }
  const clock = hms(parts);
  paintTimer(clock);
  if (parts.seconds === 0 || !els.sr.textContent) els.sr.textContent = T.streakLabel(parts.days, clock);

  els.best.textContent = fmtDur(S.currentBestMs(t, nowMs));

  const next = S.nextMilestone(t, nowMs);
  els.bar.style.transform = 'scaleX(' + (next ? Math.max(0.012, next.progress) : 1).toFixed(4) + ')';
  els.next.textContent = next ? T.toMilestone(fmtRemaining(next.remainingMs), next.label) : T.allMilestones;
  els.reclaimed.textContent = T.reclaimed(fmtReclaimed(S.minutesReclaimed(t, nowMs).currentMinutes));

  if (ctx.tree && !ctx.sequence && !holdActive()) {
    const g = ctx.treeGrowth(ms);
    if (Math.abs(g - lastGrowth) > 0.0015) {
      lastGrowth = g;
      ctx.tree.setGrowth(g);
    }
  }
}

/** Force the tree to the current streak (after undo, start edit, import). */
export function syncTree() {
  const t = ctx.state.tracker;
  if (!t || !ctx.tree) return;
  lastGrowth = ctx.treeGrowth(S.streakMs(t));
  ctx.tree.setGrowth(lastGrowth);
}

// ---------------------------------------------------------------- hold to relapse

let holding = false;
/** True while the relapse button is being held (blocks milestone overlays). */
export const holdActive = () => holding;
const HOLD_SLOP = 24; // px a finger may stray outside the button before the hold cancels

function setupHold(btn) {
  const wash = document.getElementById('wash');
  let p = 0;
  let t0 = 0;
  let raf = 0;
  let timer = 0;
  let back = null;
  let hintTimer = 0;
  let lastSecond = 0;

  const setP = (v, tree = true) => {
    p = v;
    btn.style.setProperty('--p', v.toFixed(4));
    btn.style.setProperty('--dash', (RING_C * (1 - v)).toFixed(2));
    if (wash) wash.style.opacity = (v * 0.6).toFixed(3);
    if (tree && ctx.tree) ctx.tree.setHoldProgress(v);
  };

  function frame() {
    raf = 0;
    if (!holding) return;
    const v = clamp((performance.now() - t0) / HOLD_MS);
    setP(v);
    const second = Math.floor(v * 3);
    if (second !== lastSecond && v < 1) {
      lastSecond = second;
      haptic('tick');
    }
    if (v < 1) raf = requestAnimationFrame(frame);
  }

  function start() {
    if (holding || ctx.sequence || layersOpen() || !ctx.state.tracker) return;
    holding = true;
    if (back) back.cancel();
    clearTimeout(hintTimer);
    t0 = performance.now() - p * HOLD_MS;
    lastSecond = Math.floor(p * 3);
    btn.classList.add('holding');
    els.holdHint.textContent = T.relapseHolding;
    haptic('light');
    raf = requestAnimationFrame(frame);
    // The timer, not the animation frame, decides completion (frames can stall).
    timer = setTimeout(finish, Math.max(0, HOLD_MS * (1 - p)));
  }

  function stopTimers() {
    clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function cancel() {
    if (!holding) return;
    holding = false;
    stopTimers();
    btn.classList.remove('holding');
    els.holdHint.textContent = T.relapseCancelled;
    hintTimer = setTimeout(() => (els.holdHint.textContent = T.relapseHint), 1800);
    // Spring back.
    back = tween({ from: p, to: 0, ms: 520, easing: ease.outBack, respectReducedMotion: true, onUpdate: (v) => setP(Math.max(0, v)) });
  }

  function finish() {
    if (!holding) return;
    holding = false;
    stopTimers();
    btn.classList.remove('holding');
    els.holdHint.textContent = T.relapseHint;
    setP(0, false); // tree.shatter() resets its own hold state
    if (wash) wash.style.opacity = '';
    completeRelapse();
  }

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    start();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) btn.addEventListener(type, cancel);
  // A touch pointer is captured by the element it went down on, so pointerleave does
  // not fire while the finger is still on the glass. Sliding off is how people back
  // out of a press, so the position is checked on every move.
  btn.addEventListener('pointermove', (e) => {
    if (!holding) return;
    const r = btn.getBoundingClientRect();
    if (
      e.clientX < r.left - HOLD_SLOP ||
      e.clientX > r.right + HOLD_SLOP ||
      e.clientY < r.top - HOLD_SLOP ||
      e.clientY > r.bottom + HOLD_SLOP
    ) {
      cancel();
    }
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('dragstart', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) start();
  });
  btn.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') cancel();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
}

async function completeRelapse() {
  const t = ctx.state.tracker;
  if (!t || ctx.sequence) return;
  const prevDays = S.streakDays(t);
  try {
    S.logRelapse(ctx.state); // saved before any animation
  } catch (e) {
    if (ctx.tree) ctx.tree.setHoldProgress(0);
    toast(e.message);
    return;
  }
  ctx.sequence = true;
  haptic('relapse');

  const wash = document.getElementById('wash');
  if (wash) {
    wash.classList.remove('flash');
    void wash.offsetWidth;
    wash.classList.add('flash');
  }
  const r = els.treeBox.getBoundingClientRect();
  if (ctx.fx && !reduced()) {
    ctx.fx.burst(r.left + r.width / 2, r.top + r.height * 0.62, { count: 44, color: 'red', speed: 340, life: 1.1, gravity: 420, size: 2.200 });
  }

  // Digits roll to zero while the tree comes apart.
  shownDays = 0;
  els.daysLabel.textContent = T.days;
  animateNumber(els.days, prevDays, 0, clamp(700 + prevDays * 8, 700, 1500), { easing: ease.outCubic });
  updateHome();

  try {
    if (ctx.tree) {
      await ctx.tree.shatter();
      ctx.tree.setGrowth(0);
      lastGrowth = 0;
    }
  } finally {
    ctx.sequence = false;
    if (wash) wash.classList.remove('flash');
  }
  ctx.refresh();
  openRelapseSheet();
}

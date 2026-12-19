// Full-screen flows: the after-relapse sheet, the craving breathing exercise, and
// the milestone celebration.
import * as S from '../store.js';
import { TRIGGERS, MOODS, pickLine, getMilestone } from '../data.js';
import { haptic } from '../fx.js';
import { ctx } from './ctx.js';
import { h, icon, chipGroup, openLayer, openSheet, toast } from './dom.js';
import { T } from './strings.js';

function reasonsList(reasons) {
  return h(
    'ul',
    { class: 'reasons-show' },
    reasons.map((r, i) => {
      const li = h('li', { class: 'reason-show' }, h('span', { class: 'reason-dot', 'aria-hidden': 'true' }), h('span', { text: r }));
      li.style.setProperty('--i', i);
      return li;
    })
  );
}

// ---------------------------------------------------------------- after a relapse

/** Neutral, factual, no typing: two optional taps, then the user's own reasons. */
export function openRelapseSheet() {
  const t = ctx.state.tracker;
  const relapse = S.lastRelapse(t);
  if (!t || !relapse) return;
  const picked = { trigger: relapse.trigger, mood: relapse.mood };
  let sheet = null;

  const doneBtn = h('button', { type: 'button', class: 'btn btn-solid btn-block', text: T.skip, onclick: next });
  const annotate = (patch) => {
    Object.assign(picked, patch);
    haptic('tick');
    try {
      S.annotateLastRelapse(ctx.state, patch);
    } catch {
      /* the relapse was undone elsewhere: nothing to annotate */
    }
    doneBtn.textContent = picked.trigger || picked.mood ? T.done : T.skip;
  };

  const step1 = h(
    'div',
    { class: 'step' },
    h('p', { class: 'sheet-line', text: pickLine('relapse', relapse.at) }),
    h('h3', { class: 'q', text: T.relapseTriggerQ }),
    chipGroup(TRIGGERS, picked.trigger, (id) => annotate({ trigger: id }), T.relapseTriggerQ),
    h('h3', { class: 'q', text: T.relapseMoodQ }),
    chipGroup(MOODS, picked.mood, (id) => annotate({ mood: id }), T.relapseMoodQ),
    h('p', { class: 'hint', text: T.relapseOptional }),
    doneBtn
  );

  function next() {
    const reasons = ctx.state.tracker ? ctx.state.tracker.reasons : [];
    if (!reasons.length || step1.hidden) return sheet.close();
    step1.hidden = true;
    sheet.setTitle(T.relapseReasonsTitle);
    sheet.body.append(
      h(
        'div',
        { class: 'step step-in' },
        reasonsList(reasons),
        h('button', { type: 'button', class: 'btn btn-solid btn-block', text: T.continue, onclick: () => sheet.close() })
      )
    );
  }

  sheet = openSheet(
    {
      title: T.relapseTitle,
      onClosed: () => {
        ctx.refresh();
        if (S.canUndoRelapse(ctx.state.tracker)) {
          toast(T.relapseLogged, { action: { label: T.undo, fn: () => ctx.undoRelapse() }, ms: 12000 });
        }
      },
    },
    step1
  );
}

// ---------------------------------------------------------------- craving

const PHASES = [
  { key: 'in', label: T.breatheIn, ms: 4000, scale: 1 },
  { key: 'hold', label: T.breatheHold, ms: 4000, scale: 1 },
  { key: 'out', label: T.breatheOut, ms: 6000, scale: 0.4 },
];
const CYCLES = 4; // 4 x 14 s = 56 s
const CYCLE_MS = PHASES.reduce((a, p) => a + p.ms, 0);

export function openCraving() {
  if (ctx.sequence) return;
  let timer = 0;
  let t0 = 0;
  let phaseIndex = -1;
  let layer = null;

  const orb = h('div', { class: 'breath-orb' });
  const phaseEl = h('div', { class: 'breath-phase', 'aria-live': 'polite' });
  const secEl = h('div', { class: 'breath-sec num', 'aria-hidden': 'true' });
  const countEl = h('div', { class: 'breath-count' });
  const dots = h('div', { class: 'breath-dots', 'aria-hidden': 'true' }, Array.from({ length: CYCLES }, () => h('span', { class: 'breath-dot' })));

  const stage = h(
    'div',
    { class: 'craving-stage' },
    h('div', { class: 'breath' }, h('div', { class: 'breath-ring' }), orb, h('div', { class: 'breath-core' }, secEl)),
    phaseEl,
    countEl,
    dots,
    h('button', { type: 'button', class: 'btn btn-quiet', text: T.cravingSkip, onclick: showReasons })
  );
  const reasonsPane = h('div', { class: 'craving-reasons scroller', hidden: true });

  function stop() {
    clearInterval(timer);
    timer = 0;
  }

  function step() {
    const elapsed = performance.now() - t0;
    if (elapsed >= CYCLE_MS * CYCLES) return showReasons();
    const cycle = Math.floor(elapsed / CYCLE_MS);
    let into = elapsed - cycle * CYCLE_MS;
    let i = 0;
    while (into >= PHASES[i].ms) {
      into -= PHASES[i].ms;
      i++;
    }
    const phase = PHASES[i];
    const index = cycle * PHASES.length + i;
    if (index !== phaseIndex) {
      phaseIndex = index;
      phaseEl.textContent = phase.label;
      countEl.textContent = T.breathOf(cycle + 1, CYCLES);
      orb.style.transitionDuration = phase.ms + 'ms';
      orb.style.setProperty('--s', phase.scale);
      orb.dataset.phase = phase.key;
      [...dots.children].forEach((d, n) => d.classList.toggle('on', n <= cycle));
      haptic('tick');
    }
    secEl.textContent = String(Math.max(1, Math.ceil((phase.ms - into) / 1000)));
  }

  function begin() {
    stop();
    reasonsPane.hidden = true;
    stage.hidden = false;
    phaseIndex = -1;
    orb.style.transitionDuration = '0ms';
    orb.style.setProperty('--s', 0.4);
    void orb.offsetWidth;
    t0 = performance.now();
    step();
    timer = setInterval(step, 200);
  }

  function showReasons() {
    stop();
    const t = ctx.state.tracker;
    const reasons = t ? t.reasons : [];
    stage.hidden = true;
    reasonsPane.replaceChildren(
      h('h2', { class: 'craving-title', text: T.reasonsTitle }),
      reasons.length
        ? reasonsList(reasons)
        : h(
            'div',
            { class: 'empty' },
            h('p', { text: T.reasonsEmpty }),
            h('button', {
              type: 'button',
              class: 'btn btn-solid',
              text: T.reasonsAddCta,
              onclick: () => {
                layer.close();
                ctx.go('settings');
              },
            })
          ),
      h(
        'div',
        { class: 'craving-actions' },
        h('button', { type: 'button', class: 'btn btn-primary btn-block', text: T.back, onclick: () => layer.close() }),
        h('button', { type: 'button', class: 'btn btn-quiet btn-block', text: T.breatheAgain, onclick: begin })
      )
    );
    reasonsPane.hidden = false;
  }

  const el = h(
    'div',
    { class: 'full craving' },
    h(
      'div',
      { class: 'full-top' },
      h('span', { class: 'full-kicker', text: T.cravingTitle }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': T.cravingExit, onclick: () => layer.close() }, icon('close'))
    ),
    stage,
    reasonsPane
  );
  if (ctx.tree) ctx.tree.stop();
  layer = openLayer(el, {
    dismiss: () => layer.close(),
    label: T.cravingTitle,
    onClosed: () => {
      stop();
      if (ctx.tree && ctx.tab === 'home') ctx.tree.start();
    },
  });
  const origClose = layer.close;
  layer.close = () => {
    stop();
    origClose();
  };
  begin();
}

// ---------------------------------------------------------------- milestone

let celebrationRun = 0;

/** Full-screen celebration for the highest milestone just crossed. */
export function openCelebration(days, extra = 0) {
  const m = getMilestone(days);
  if (!m) return;
  let layer = null;
  const openedAt = performance.now();
  const close = () => {
    if (performance.now() - openedAt < 700) return; // ignore the tap that was already in flight
    layer.close();
  };
  const el = h(
    'div',
    { class: 'full celebrate', onclick: close },
    h(
      'div',
      { class: 'celebrate-body' },
      h(
        'div',
        { class: 'medal medal-xl' },
        h('span', { class: 'medal-num num', text: String(m.days) }),
        h('span', { class: 'medal-unit', text: m.days === 1 ? T.day : T.days })
      ),
      h('p', { class: 'full-kicker', text: T.milestoneKicker }),
      h('h2', { class: 'celebrate-name', text: m.name }),
      h('p', { class: 'celebrate-label', text: T.milestoneClean(m.label) }),
      h('p', { class: 'celebrate-line', text: pickLine('milestone', m.days) }),
      extra > 0 && h('p', { class: 'celebrate-extra', text: T.milestoneExtra(extra) })
    ),
    h('button', { type: 'button', class: 'btn btn-primary btn-block', text: T.continue, onclick: (e) => { e.stopPropagation(); close(); } })
  );
  // The particle canvas sits above every screen: fade it out with the layer and stop
  // it, so nothing keeps drifting over Home after the celebration is dismissed.
  const fxEl = document.getElementById('fx');
  const run = (celebrationRun = celebrationRun + 1);
  layer = openLayer(el, {
    dismiss: () => layer.close(),
    label: T.milestoneKicker + ': ' + m.name,
    onClosed: () => {
      if (run !== celebrationRun) return; // a newer celebration owns the canvas
      if (ctx.fx) ctx.fx.stop();
      if (fxEl) fxEl.classList.remove('fading');
    },
  });
  const closeLayer = layer.close;
  layer.close = () => {
    if (fxEl && run === celebrationRun) fxEl.classList.add('fading');
    closeLayer();
  };
  if (fxEl) fxEl.classList.remove('fading');
  haptic('milestone');
  if (ctx.tree) ctx.tree.pulse();
  if (ctx.fx) ctx.fx.celebrate({ intensity: days >= 90 ? 'high' : days >= 14 ? 'medium' : 'low' }).catch(() => {});
}

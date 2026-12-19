// Stats: totals, calendar heatmap, relapse patterns.
import * as S from '../store.js';
import { TRIGGERS, MOODS } from '../data.js';
import { ctx } from './ctx.js';
import { h } from './dom.js';
import { T, fmtDur, monthTitle } from './strings.js';

const MONTHS_STEP = 6;

function tile(label, value) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-value num', text: value }), h('div', { class: 'stat-label', text: label }));
}

function monthEl(month, todayKey) {
  let clean = 0;
  let relapse = 0;
  const cells = [];
  for (let i = 0; i < month.firstWeekday; i++) cells.push(h('span', { class: 'cal-cell cal-pad' }));
  for (const d of month.days) {
    if (d.status === 'clean') clean++;
    else if (d.status === 'relapse') relapse++;
    cells.push(
      h('span', { class: 'cal-cell cal-' + d.status + (d.date === todayKey ? ' cal-today' : ''), text: String(d.day), 'data-date': d.date })
    );
  }
  const name = monthTitle(month.year, month.month);
  return h(
    'div',
    { class: 'cal-month', role: 'img', 'aria-label': T.calMonthAria(name, clean, relapse) },
    h('div', { class: 'cal-month-title', text: name }),
    h('div', { class: 'cal-grid', 'aria-hidden': 'true' }, T.weekdays.map((w) => h('span', { class: 'cal-wd', text: w })), cells)
  );
}

function bars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return h(
    'div',
    { class: 'bars' },
    rows.map((r, i) => {
      const fill = h('span', { class: 'bar-fill' });
      fill.style.setProperty('--w', (r.count / max).toFixed(4));
      fill.style.setProperty('--i', i);
      return h(
        'div',
        { class: 'bar-row' + (r.count ? '' : ' bar-zero') },
        h('span', { class: 'bar-label' }, h('span', { text: r.label }), r.sub && h('span', { class: 'bar-sub', text: r.sub })),
        h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'bar-count num', text: String(r.count) })
      );
    })
  );
}

function section(title, ...content) {
  return h('section', { class: 'card' }, h('h2', { class: 'card-title', text: title }), content);
}

export function renderStats(root) {
  const t = ctx.state.tracker;
  if (!t) return root.replaceChildren();
  const nowMs = S.now();
  const st = S.stats(t, nowMs);
  const todayKey = S.localDateKey(nowMs);
  const months = S.calendarMonths(t, nowMs).reverse(); // newest first

  let shown = 0;
  const monthsWrap = h('div', { class: 'cal-months' });
  const moreBtn = h('button', { type: 'button', class: 'btn btn-quiet btn-block', text: T.calMore, onclick: more });
  function more() {
    const next = months.slice(shown, shown + MONTHS_STEP);
    shown += next.length;
    monthsWrap.append(...next.map((m) => monthEl(m, todayKey)));
    moreBtn.hidden = shown >= months.length;
  }
  more();

  const legend = h(
    'div',
    { class: 'cal-legend' },
    h('span', { class: 'cal-key' }, h('span', { class: 'cal-swatch cal-clean' }), T.calClean),
    h('span', { class: 'cal-key' }, h('span', { class: 'cal-swatch cal-relapse' }), T.calRelapse),
    h('span', { class: 'cal-key' }, h('span', { class: 'cal-swatch cal-clean cal-today' }), T.calToday)
  );

  const has = st.totalRelapses > 0;
  const withNone = (items, counts) => {
    const rows = items.map((it) => ({ label: it.label, count: counts[it.id] || 0 }));
    if (counts.none) rows.push({ label: T.notNoted, count: counts.none });
    return rows;
  };

  root.replaceChildren(
    h('header', { class: 'page-head' }, h('h1', { class: 'page-title', text: T.statsTitle }), h('p', { class: 'page-sub', text: t.name })),
    h(
      'div',
      { class: 'stat-row' },
      tile(T.statRelapses, String(st.totalRelapses)),
      tile(T.statAverage, fmtDur(st.averageStreakMs)),
      tile(T.statBest, fmtDur(st.bestMs))
    ),
    section(T.calTitle, legend, monthsWrap, moreBtn),
    ...(has
      ? [
          section(T.byTrigger, bars(withNone(TRIGGERS, st.byTrigger))),
          section(
            T.byTime,
            bars(['morning', 'afternoon', 'evening', 'night'].map((k) => ({ label: T.buckets[k], sub: T.bucketHours[k], count: st.byHourBucket[k] })))
          ),
          section(T.byMood, bars(withNone(MOODS, st.byMood))),
        ]
      : [section(T.byTrigger, h('p', { class: 'empty-text', text: T.patternsEmpty }))])
  );
}

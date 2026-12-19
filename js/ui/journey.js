// Journey: time reclaimed, the health timeline, and the badge shelf.
import * as S from '../store.js';
import { healthFor, HEALTH_PREFACE, MILESTONES } from '../data.js';
import { ctx } from './ctx.js';
import { h, icon } from './dom.js';
import { T, fmtReclaimed, fmtAfter, fmtDur } from './strings.js';

function medal(m, earned) {
  return h(
    'div',
    { class: 'badge' + (earned ? ' badge-earned' : ' badge-locked'), role: 'listitem', 'aria-label': m.name + ', ' + m.label + ', ' + (earned ? T.badgeEarned : T.badgeLocked) },
    h(
      'div',
      { class: 'medal' },
      earned ? h('span', { class: 'medal-num num', text: String(m.days) }) : icon('lock', 'medal-lock'),
      earned && h('span', { class: 'medal-unit', text: m.days === 1 ? T.day : T.days })
    ),
    h('div', { class: 'badge-name', text: m.name }),
    h('div', { class: 'badge-label', text: m.label })
  );
}

export function renderJourney(root) {
  const t = ctx.state.tracker;
  if (!t) return root.replaceChildren();
  const nowMs = S.now();
  const ms = S.streakMs(t, nowMs);
  const rec = S.minutesReclaimed(t, nowMs);
  const { items, note } = healthFor(t.addictionId);

  // Timeline with a "you are here" marker between reached and upcoming entries.
  const rows = [];
  let placed = false;
  const here = () =>
    h('li', { class: 'tl-here' }, h('span', { class: 'tl-here-dot', 'aria-hidden': 'true' }), h('span', { class: 'tl-here-text', text: T.youAreHere + ' \u00b7 ' + fmtDur(ms) }));
  for (const it of items) {
    const reached = ms >= it.afterHours * S.HOUR;
    if (!reached && !placed) {
      rows.push(here());
      placed = true;
    }
    rows.push(
      h(
        'li',
        { class: 'tl-item ' + (reached ? 'tl-reached' : 'tl-upcoming') },
        h('span', { class: 'tl-node', 'aria-hidden': 'true' }, reached && icon('check')),
        h(
          'div',
          { class: 'tl-body' },
          h('div', { class: 'tl-when', text: T.after(fmtAfter(it.afterHours)) }),
          h('div', { class: 'tl-title', text: it.title }),
          h('p', { class: 'tl-text', text: it.text })
        )
      )
    );
  }
  if (!placed) rows.push(here());

  const earned = new Set(t.badges.map((b) => b.days));
  // Badges from archived trackers stay visible forever, grouped by tracker.
  const earlier = new Map();
  for (const b of S.allBadges(ctx.state)) {
    if (b.trackerId === t.id) continue;
    if (!earlier.has(b.trackerId)) earlier.set(b.trackerId, { name: b.trackerName, labels: [] });
    earlier.get(b.trackerId).labels.push(b.name);
  }

  root.replaceChildren(
    h('header', { class: 'page-head' }, h('h1', { class: 'page-title', text: T.journeyTitle }), h('p', { class: 'page-sub', text: t.name })),
    h(
      'section',
      { class: 'card' },
      h('h2', { class: 'card-title', text: T.timeTitle }),
      h(
        'div',
        { class: 'time-row' },
        h('div', { class: 'time-cell' }, h('div', { class: 'time-value num', text: fmtReclaimed(rec.currentMinutes) }), h('div', { class: 'stat-label', text: T.timeStreak })),
        h('div', { class: 'time-cell' }, h('div', { class: 'time-value num', text: fmtReclaimed(rec.lifetimeMinutes) }), h('div', { class: 'stat-label', text: T.timeLifetime }))
      ),
      h('p', { class: 'hint', text: T.timeBasis(rec.minutesPerDay) })
    ),
    h(
      'section',
      { class: 'card' },
      h('h2', { class: 'card-title', text: T.healthTitle }),
      h('p', { class: 'hint', text: HEALTH_PREFACE }),
      note && h('div', { class: 'note note-row' }, icon('info'), h('p', { text: note })),
      h('ol', { class: 'timeline' }, rows)
    ),
    h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title', text: T.badgesTitle }), h('span', { class: 'card-aside num', text: T.badgesCount(earned.size, MILESTONES.length) })),
      h('div', { class: 'badge-grid', role: 'list' }, MILESTONES.map((m) => medal(m, earned.has(m.days)))),
      earlier.size > 0 && [
        h('h3', { class: 'q', text: T.badgesEarlier }),
        h('ul', { class: 'earlier' }, [...earlier.values()].map((e) => h('li', null, h('span', { class: 'earlier-name', text: e.name }), h('span', { class: 'earlier-badges', text: e.labels.join(', ') })))),
      ]
    )
  );
}

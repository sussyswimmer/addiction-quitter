// Run: node --test tests/store.test.mjs
// Pins the timezone so the DST assertions are deterministic on any machine.
process.env.TZ = 'America/New_York';

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import * as S from '../js/store.js';
import {
  PRESETS, GENERIC_HEALTH, MILESTONES, MILESTONE_DAYS, TRIGGERS, MOODS, LINES,
  REASON_SUGGESTIONS, DISCLAIMER, pickLine, healthFor, getPreset, iconFor, CUSTOM_ICON,
} from '../js/data.js';

const { DAY, HOUR, MINUTE } = S;

function makeShim() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

let shim;
beforeEach(() => {
  shim = makeShim();
  S.setStorage(shim);
});

// Local wall-clock time in the pinned zone.
const local = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const T0 = local(2026, 1, 10, 9, 0);

function fresh(opts = {}) {
  const state = S.emptyState();
  S.switchAddiction(state, { addictionId: 'cigarettes', nowMs: T0, ...opts });
  return state;
}

// ------------------------------------------------------------------ clock / storage

test('timezone is pinned', () => {
  assert.equal(new Date(local(2026, 7, 1, 12)).getTimezoneOffset(), 240);
  assert.equal(new Date(local(2026, 1, 1, 12)).getTimezoneOffset(), 300);
});

test('now() applies drop.debugOffsetMs', () => {
  const a = S.now();
  assert.ok(Math.abs(a - Date.now()) < 50);
  shim.setItem('drop.debugOffsetMs', String(10 * DAY));
  assert.ok(Math.abs(S.now() - Date.now() - 10 * DAY) < 50);
  shim.setItem('drop.debugOffsetMs', 'garbage');
  assert.ok(Math.abs(S.now() - Date.now()) < 50);
});

test('load() returns an empty state when nothing is stored', () => {
  assert.deepEqual(S.load(), { v: 1, tracker: null, archive: [] });
});

test('mutators save; load() round-trips exactly', () => {
  const state = fresh({ reasons: ['My health'] });
  assert.ok(shim.map.has('drop.state.v1'));
  S.logRelapse(state, { at: T0 + 3 * DAY, trigger: 'bored' });
  assert.deepEqual(S.load(), state);
});

test('load() survives corrupt storage and keeps the raw string', () => {
  shim.setItem('drop.state.v1', '{not json');
  assert.deepEqual(S.load(), S.emptyState());
  assert.equal(shim.getItem('drop.state.v1.corrupt'), '{not json');
  shim.setItem('drop.state.v1', JSON.stringify({ v: 99, tracker: null }));
  assert.deepEqual(S.load(), S.emptyState());
});

test('save() reports failure instead of throwing', () => {
  S.setStorage({ getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem() {} });
  assert.equal(S.save(S.emptyState()), false);
});

test('requestPersist never throws', async () => {
  assert.equal(typeof (await S.requestPersist()), 'boolean');
});

// ------------------------------------------------------------------ tracker creation

test('createTracker: preset defaults', () => {
  const t = S.createTracker({ addictionId: 'alcohol', nowMs: T0 });
  assert.equal(t.name, 'Alcohol');
  assert.equal(t.minutesPerDay, getPreset('alcohol').defaultMinutesPerDay);
  assert.equal(t.startedAt, T0);
  assert.equal(t.createdAt, T0);
  assert.deepEqual(t.relapses, []);
  assert.equal(t.undo, null);
  assert.match(t.id, /^[A-Za-z0-9_-]{1,64}$/);
});

test('createTracker: custom needs a name, caps it, allows backdating, rejects future', () => {
  assert.throws(() => S.createTracker({ addictionId: 'custom', nowMs: T0 }), /name/i);
  assert.throws(() => S.createTracker({ addictionId: 'custom', name: '   ', nowMs: T0 }), /name/i);
  assert.throws(() => S.createTracker({ addictionId: 'nope', nowMs: T0 }));
  const t = S.createTracker({ addictionId: 'custom', name: '  Nail   biting ' + 'x'.repeat(100), nowMs: T0 });
  assert.equal(t.name.length, 40);
  assert.ok(t.name.startsWith('Nail biting'));
  const back = S.createTracker({ addictionId: 'sugar', startedAt: T0 - 40 * DAY, nowMs: T0 });
  assert.equal(S.streakDays(back, T0), 40);
  assert.throws(() => S.createTracker({ addictionId: 'sugar', startedAt: T0 + 1, nowMs: T0 }), /future/);
  assert.throws(() => S.createTracker({ addictionId: 'sugar', startedAt: NaN, nowMs: T0 }));
});

// ------------------------------------------------------------------ streak maths

test('streak maths', () => {
  const t = fresh().tracker;
  assert.equal(S.streakMs(t, T0), 0);
  assert.equal(S.streakMs(t, T0 - 5000), 0, 'never negative');
  assert.equal(S.streakDays(t, T0 + DAY - 1), 0);
  assert.equal(S.streakDays(t, T0 + DAY), 1);
  assert.equal(S.streakDays(t, T0 + 10 * DAY + 5 * HOUR), 10);
  assert.deepEqual(S.streakParts(t, T0 + 2 * DAY + 3 * HOUR + 4 * MINUTE + 5000), {
    days: 2, hours: 3, minutes: 4, seconds: 5,
  });
  assert.equal(S.streakMs(null), 0);
});

test('a streak day is 24 elapsed hours, even across a DST change', () => {
  const start = local(2026, 3, 7, 12, 0); // day before spring forward
  const state = fresh({ startedAt: start, nowMs: local(2026, 3, 7, 12, 0) });
  const nextNoon = local(2026, 3, 8, 12, 0); // only 23h later
  assert.equal(nextNoon - start, 23 * HOUR);
  assert.equal(S.streakDays(state.tracker, nextNoon), 0);
  assert.equal(S.streakDays(state.tracker, nextNoon + HOUR), 1);
});

// ------------------------------------------------------------------ relapse / undo

test('logRelapse resets the streak, keeps history and best', () => {
  const state = fresh();
  const t = state.tracker;
  S.logRelapse(state, { at: T0 + 5 * DAY });
  assert.equal(t.relapses.length, 1);
  assert.deepEqual(t.relapses[0], { at: T0 + 5 * DAY, trigger: null, mood: null, streakMs: 5 * DAY });
  assert.equal(t.startedAt, T0 + 5 * DAY);
  assert.equal(S.streakMs(t, T0 + 5 * DAY), 0);
  assert.equal(t.bestMs, 5 * DAY);

  S.logRelapse(state, { at: T0 + 7 * DAY, trigger: 'stressed', mood: 'low' });
  assert.equal(t.bestMs, 5 * DAY, 'a shorter streak does not lower the best');
  assert.equal(t.relapses[1].streakMs, 2 * DAY);
  assert.equal(t.relapses[1].trigger, 'stressed');
  assert.equal(t.relapses[1].mood, 'low');
});

test('currentBestMs is the max of stored best and the running streak', () => {
  const state = fresh();
  const t = state.tracker;
  assert.equal(S.currentBestMs(t, T0 + 2 * DAY), 2 * DAY);
  S.logRelapse(state, { at: T0 + 5 * DAY });
  assert.equal(S.currentBestMs(t, T0 + 6 * DAY), 5 * DAY);
  assert.equal(S.currentBestMs(t, T0 + 5 * DAY + 9 * DAY), 9 * DAY);
  assert.equal(S.currentBestMs(null), 0);
});

test('logRelapse clamps a time before the streak start and rejects bad input', () => {
  const state = fresh();
  S.logRelapse(state, { at: T0 - DAY });
  assert.equal(state.tracker.relapses[0].at, T0);
  assert.equal(state.tracker.relapses[0].streakMs, 0);
  const before = JSON.stringify(state);
  assert.throws(() => S.logRelapse(state, { at: 'yesterday' }));
  assert.throws(() => S.logRelapse(state, { at: T0 + DAY, trigger: 'aliens' }), /trigger/);
  assert.throws(() => S.logRelapse(state, { at: T0 + DAY, mood: 42 }), /mood/);
  assert.equal(JSON.stringify(state), before, 'failed calls change nothing');
  assert.throws(() => S.logRelapse(S.emptyState(), { at: T0 }), /tracker/);
});

test('logRelapse defaults `at` to the clock', () => {
  const state = fresh({ nowMs: Date.now() - DAY });
  S.logRelapse(state);
  assert.ok(Math.abs(state.tracker.relapses[0].at - Date.now()) < 200);
});

test('annotateLastRelapse sets, keeps and clears', () => {
  const state = fresh();
  assert.throws(() => S.annotateLastRelapse(state, { trigger: 'bored' }), /no relapse/);
  S.logRelapse(state, { at: T0 + DAY });
  S.annotateLastRelapse(state, { trigger: 'tired' });
  assert.deepEqual([S.lastRelapse(state.tracker).trigger, S.lastRelapse(state.tracker).mood], ['tired', null]);
  S.annotateLastRelapse(state, { mood: 'flat' });
  assert.deepEqual([S.lastRelapse(state.tracker).trigger, S.lastRelapse(state.tracker).mood], ['tired', 'flat']);
  S.annotateLastRelapse(state, { trigger: null });
  assert.equal(S.lastRelapse(state.tracker).trigger, null);
  S.annotateLastRelapse(state, {}); // skipping both is fine
  assert.throws(() => S.annotateLastRelapse(state, { mood: 'ecstatic' }), /mood/);
  assert.equal(S.load().tracker.relapses[0].mood, 'flat');
});

test('relapse then undo restores the tracker exactly', () => {
  const state = fresh();
  const t = state.tracker;
  S.logRelapse(state, { at: T0 + 4 * DAY, trigger: 'habit' });
  S.markCelebrated(state, S.pendingMilestones(t, T0 + 4 * DAY + 8 * DAY)); // 1,3,7 in streak two
  const before = structuredClone(t);
  assert.equal(S.canUndoRelapse(t), true, 'undo of relapse one still available');

  S.logRelapse(state, { at: T0 + 4 * DAY + 20 * DAY, trigger: 'social', mood: 'okay' });
  assert.equal(t.bestMs, 20 * DAY);
  assert.deepEqual(t.celebrated, []);
  assert.equal(S.canUndoRelapse(t), true);

  S.undoLastRelapse(state);
  assert.equal(t.startedAt, before.startedAt);
  assert.equal(t.bestMs, before.bestMs);
  assert.deepEqual(t.celebrated, before.celebrated);
  assert.deepEqual(t.relapses, before.relapses);
  assert.equal(t.undo, null);
  assert.equal(S.canUndoRelapse(t), false, 'only the latest relapse, only once');
  assert.throws(() => S.undoLastRelapse(state), /nothing to undo/);
  assert.deepEqual(S.load(), state);

  // 14 was crossed by the 20-day streak but never celebrated: badge kept, and it is
  // pending again now that the streak is back.
  assert.ok(t.badges.some((b) => b.days === 14));
  assert.deepEqual(S.pendingMilestones(t, T0 + 4 * DAY + 20 * DAY), [14]);
});

test('undo of the very first relapse returns to a clean record', () => {
  const state = fresh();
  const snapshot = structuredClone(state.tracker);
  S.logRelapse(state, { at: T0 + 6 * HOUR });
  S.undoLastRelapse(state);
  assert.deepEqual(state.tracker, snapshot);
  assert.equal(S.streakMs(state.tracker, T0 + 7 * HOUR), 7 * HOUR);
});

// ------------------------------------------------------------------ backdating rules

test('setStartedAt: backdate with no relapses', () => {
  const state = fresh();
  S.setStartedAt(state, T0 - 12 * DAY, T0);
  assert.equal(S.streakDays(state.tracker, T0), 12);
  assert.equal(S.load().tracker.startedAt, T0 - 12 * DAY);
  assert.deepEqual(S.pendingMilestones(state.tracker, T0), [1, 3, 7]);
});

test('setStartedAt: rejects the future, garbage, and the absurd past', () => {
  const state = fresh();
  assert.throws(() => S.setStartedAt(state, T0 + 1, T0), /future/);
  assert.throws(() => S.setStartedAt(state, NaN, T0), /not valid/);
  assert.throws(() => S.setStartedAt(state, '2026-01-01', T0), /not valid/);
  assert.throws(() => S.setStartedAt(state, T0 - 120 * 366 * DAY, T0), /too far/);
  assert.equal(state.tracker.startedAt, T0);
  S.setStartedAt(state, T0, T0); // exactly now is allowed
});

test('setStartedAt: cannot go earlier than the last relapse', () => {
  const state = fresh();
  const r = T0 + 5 * DAY;
  S.logRelapse(state, { at: r });
  const nowMs = r + 3 * DAY;
  assert.throws(() => S.setStartedAt(state, r - 1, nowMs), /last relapse/);
  assert.deepEqual(S.startBounds(state.tracker, nowMs), { min: r, max: nowMs });
  S.setStartedAt(state, r + DAY, nowMs);
  assert.equal(S.streakDays(state.tracker, nowMs), 2);
  S.setStartedAt(state, r, nowMs);
  assert.equal(S.streakDays(state.tracker, nowMs), 3);
  assert.equal(state.tracker.bestMs, 5 * DAY, 'best untouched');
  // after undoing the relapse, the earlier bound is lifted
  S.undoLastRelapse(state);
  S.setStartedAt(state, T0 - 30 * DAY, nowMs);
  assert.equal(S.streakDays(state.tracker, nowMs), 38);
});

test('setStartedAt: moving the start later trims celebrated so milestones can recur', () => {
  const state = fresh();
  const nowMs = T0 + 10 * DAY;
  S.markCelebrated(state, [1, 3, 7]);
  S.setStartedAt(state, nowMs - 4 * DAY, nowMs);
  assert.deepEqual(state.tracker.celebrated, [1, 3]);
  assert.deepEqual(S.pendingMilestones(state.tracker, nowMs + 3 * DAY), [7]);
  assert.equal(state.tracker.badges.length, 3, 'badges are never removed');
});

// ------------------------------------------------------------------ milestones

test('milestones crossed while the app was closed are all pending, once', () => {
  const state = fresh();
  const t = state.tracker;
  assert.deepEqual(S.pendingMilestones(t, T0 + DAY - 1), []);
  assert.deepEqual(S.pendingMilestones(t, T0 + DAY), [1]);
  S.markCelebrated(state, 1);
  assert.deepEqual(S.pendingMilestones(t, T0 + 2 * DAY), []);

  const reopened = T0 + 45 * DAY; // closed for six weeks
  assert.deepEqual(S.pendingMilestones(t, reopened), [3, 7, 14, 30]);
  S.markCelebrated(state, S.pendingMilestones(t, reopened));
  assert.deepEqual(S.pendingMilestones(t, reopened), []);
  assert.deepEqual(t.celebrated, [1, 3, 7, 14, 30]);
  assert.deepEqual(t.badges.map((b) => b.days), [1, 3, 7, 14, 30]);
  assert.equal(t.badges[4].earnedAt, T0 + 30 * DAY, 'earnedAt is when it was crossed');
  assert.deepEqual(S.load().tracker.celebrated, [1, 3, 7, 14, 30]);
  assert.deepEqual(S.pendingMilestones(t, T0 + 400 * DAY), [60, 90, 180, 365]);
});

test('milestones recur per streak, badges are kept forever and not duplicated', () => {
  const state = fresh();
  const t = state.tracker;
  S.markCelebrated(state, S.pendingMilestones(t, T0 + 8 * DAY));
  const firstEarned = t.badges.find((b) => b.days === 7).earnedAt;
  S.logRelapse(state, { at: T0 + 8 * DAY });
  assert.deepEqual(t.celebrated, []);
  assert.deepEqual(t.badges.map((b) => b.days), [1, 3, 7]);
  const later = T0 + 8 * DAY + 15 * DAY;
  assert.deepEqual(S.pendingMilestones(t, later), [1, 3, 7, 14]);
  S.markCelebrated(state, S.pendingMilestones(t, later));
  assert.deepEqual(t.badges.map((b) => b.days), [1, 3, 7, 14]);
  assert.equal(t.badges.find((b) => b.days === 7).earnedAt, firstEarned);
  S.markCelebrated(state, [2, 999, 'x']); // ignored
  assert.deepEqual(t.celebrated, [1, 3, 7, 14]);
});

test('a relapse awards badges for uncelebrated milestones of the ended streak', () => {
  const state = fresh();
  S.logRelapse(state, { at: T0 + 31 * DAY });
  assert.deepEqual(state.tracker.badges.map((b) => b.days), [1, 3, 7, 14, 30]);
});

test('nextMilestone progress', () => {
  const t = fresh().tracker;
  let n = S.nextMilestone(t, T0);
  assert.deepEqual([n.days, n.prevDays, n.progress, n.remainingMs], [1, 0, 0, DAY]);
  assert.equal(n.name, MILESTONES[0].name);
  n = S.nextMilestone(t, T0 + 12 * HOUR);
  assert.equal(n.progress, 0.5);
  n = S.nextMilestone(t, T0 + DAY);
  assert.deepEqual([n.days, n.prevDays, n.progress], [3, 1, 0]);
  n = S.nextMilestone(t, T0 + 5 * DAY);
  assert.deepEqual([n.days, n.prevDays, n.progress, n.remainingMs], [7, 3, 0.5, 2 * DAY]);
  n = S.nextMilestone(t, T0 + 364.5 * DAY);
  assert.equal(n.days, 365);
  assert.ok(n.progress > 0.99 && n.progress < 1);
  assert.equal(S.nextMilestone(t, T0 + 365 * DAY), null);
  assert.equal(S.nextMilestone(null), null);
  let prev = -1;
  for (let h = 0; h < 24; h++) {
    const p = S.nextMilestone(t, T0 + h * HOUR).progress;
    assert.ok(p > prev && p >= 0 && p <= 1);
    prev = p;
  }
});

// ------------------------------------------------------------------ growth

test('growth is 0..1, monotonic, smooth and hits the design anchors', () => {
  assert.equal(S.growth(0), 0);
  assert.equal(S.growth(-5), 0);
  assert.equal(S.growth(NaN), 0);
  assert.equal(S.growth(undefined), 0);
  assert.equal(S.growth(365 * DAY), 1);
  assert.equal(S.growth(5000 * DAY), 1);

  let prev = 0;
  let maxStep = 0;
  for (let h = 1; h <= 365 * 24; h++) {
    const g = S.growth(h * HOUR);
    assert.ok(g > prev, 'strictly increasing at hour ' + h);
    assert.ok(g <= 1);
    maxStep = Math.max(maxStep, g - prev);
    prev = g;
  }
  assert.ok(maxStep < 0.01, 'no visible jumps hour to hour');
  for (let d = 365; d < 800; d += 7) assert.ok(S.growth(d * DAY) >= S.growth((d - 7) * DAY));

  const g = (d) => S.growth(d * DAY);
  assert.ok(g(0.25) > 0.015 && g(0.25) < 0.06, 'a sprout within hours');
  assert.ok(g(7) > 0.22 && g(7) < 0.36, 'sapling at a week');
  assert.ok(g(30) > 0.45 && g(30) < 0.62, 'clearly a tree at 30 days');
  assert.ok(g(180) > 0.8 && g(180) < 0.95);
  assert.ok(g(364) > 0.99);
});

// ------------------------------------------------------------------ time reclaimed

test('minutesReclaimed: current streak and lifetime clean time', () => {
  const state = fresh({ minutesPerDay: 60 });
  const t = state.tracker;
  let r = S.minutesReclaimed(t, T0 + 2 * DAY);
  assert.deepEqual([r.currentMinutes, r.lifetimeMinutes], [120, 120]);
  S.logRelapse(state, { at: T0 + 2 * DAY });
  r = S.minutesReclaimed(t, T0 + 2 * DAY + 12 * HOUR);
  assert.deepEqual([r.currentMinutes, r.lifetimeMinutes], [30, 150]);
  assert.equal(r.lifetimeCleanMs, 2.5 * DAY);
  assert.equal(S.lifetimeCleanMs(t, T0 + 2 * DAY + 12 * HOUR), 2.5 * DAY);
  S.setMinutesPerDay(state, 90.4);
  assert.equal(t.minutesPerDay, 90);
  assert.equal(S.minutesReclaimed(t, T0 + 3 * DAY).currentMinutes, 90);
  S.setMinutesPerDay(state, 99999);
  assert.equal(t.minutesPerDay, 1440);
  assert.throws(() => S.setMinutesPerDay(state, -1));
  assert.throws(() => S.setMinutesPerDay(state, '30'));
  assert.equal(S.minutesReclaimed(null).lifetimeMinutes, 0);
});

test('setReasons trims, dedupes and caps', () => {
  const state = fresh();
  S.setReasons(state, ['  My health ', 'My health', '', 7, 'x'.repeat(500), 'Line\nbreak']);
  assert.deepEqual(state.tracker.reasons, ['My health', 'x'.repeat(200), 'Line break']);
  S.setReasons(state, Array.from({ length: 60 }, (_, i) => 'r' + i));
  assert.equal(state.tracker.reasons.length, 20);
  assert.throws(() => S.setReasons(state, 'nope'));
  assert.equal(S.load().tracker.reasons.length, 20);
});

// ------------------------------------------------------------------ calendar

function assertConsecutive(days) {
  for (let i = 1; i < days.length; i++) {
    const a = new Date(days[i - 1].date + 'T00:00:00Z').getTime();
    const b = new Date(days[i].date + 'T00:00:00Z').getTime();
    assert.equal(b - a, DAY, days[i - 1].date + ' -> ' + days[i].date);
  }
  assert.equal(new Set(days.map((d) => d.date)).size, days.length);
}

test('calendar: month boundary and spring-forward DST', () => {
  const created = local(2026, 2, 26, 10, 0);
  const state = fresh({ nowMs: created });
  S.logRelapse(state, { at: local(2026, 3, 8, 12, 0) }); // the 23-hour day
  const nowMs = local(2026, 3, 12, 8, 0);
  const days = S.calendar(state.tracker, nowMs);

  assert.equal(days.length, 3 + 12);
  assert.equal(days[0].date, '2026-02-26');
  assert.equal(days[2].date, '2026-02-28');
  assert.equal(days[3].date, '2026-03-01');
  assert.equal(days.at(-1).date, '2026-03-12');
  assertConsecutive(days);
  for (const d of days) {
    assert.equal(d.status, d.date === '2026-03-08' ? 'relapse' : 'clean', d.date);
    assert.equal(d.relapses, d.date === '2026-03-08' ? 1 : 0);
  }
  assert.deepEqual([days[0].year, days[0].month, days[0].day, days[0].weekday], [2026, 2, 26, 4]);
  assert.equal(days[10].weekday, 0, 'March 8 2026 is a Sunday');
});

test('calendar: relapses just either side of the missing DST hour and of midnight', () => {
  const created = local(2026, 3, 6, 9, 0);
  const state = fresh({ nowMs: created });
  S.logRelapse(state, { at: local(2026, 3, 7, 23, 59) });
  S.logRelapse(state, { at: local(2026, 3, 8, 0, 1) });
  S.logRelapse(state, { at: local(2026, 3, 8, 3, 30) }); // after the jump
  S.logRelapse(state, { at: local(2026, 3, 8, 23, 59) });
  const days = S.calendar(state.tracker, local(2026, 3, 9, 0, 0));
  assert.deepEqual(
    days.map((d) => [d.date, d.status, d.relapses]),
    [
      ['2026-03-06', 'clean', 0],
      ['2026-03-07', 'relapse', 1],
      ['2026-03-08', 'relapse', 3],
      ['2026-03-09', 'clean', 0],
    ]
  );
});

test('calendar: fall-back DST (25-hour day) and year boundary do not repeat or skip days', () => {
  const state = fresh({ nowMs: local(2026, 10, 30, 22, 0) });
  S.logRelapse(state, { at: local(2026, 11, 1, 1, 30) });
  const days = S.calendar(state.tracker, local(2027, 1, 2, 6, 0));
  assert.equal(days[0].date, '2026-10-30');
  assert.equal(days.at(-1).date, '2027-01-02');
  assert.equal(days.length, 2 + 30 + 31 + 2);
  assertConsecutive(days);
  assert.equal(days.filter((d) => d.status === 'relapse').length, 1);
  assert.equal(days[2].date, '2026-11-01');
  assert.equal(days[2].status, 'relapse');
  assert.ok(days.every((d) => d.status !== 'before'));
});

test('calendar: backdated start extends the range; a later start leaves "before" gaps', () => {
  const created = local(2026, 5, 10, 9, 0);
  const state = fresh({ nowMs: created, startedAt: local(2026, 4, 28, 20, 0) });
  let days = S.calendar(state.tracker, local(2026, 5, 11, 9, 0));
  assert.equal(days[0].date, '2026-04-28');
  assert.equal(days.length, 3 + 11);
  assert.ok(days.every((d) => d.status === 'clean'));

  const s2 = fresh({ nowMs: created });
  const nowMs = local(2026, 5, 20, 9, 0);
  S.setStartedAt(s2, local(2026, 5, 15, 9, 0), nowMs);
  days = S.calendar(s2.tracker, nowMs);
  assert.equal(days[0].date, '2026-05-10');
  assert.deepEqual(days.slice(0, 5).map((d) => d.status), Array(5).fill('before'));
  assert.deepEqual(days.slice(5).map((d) => d.status), Array(6).fill('clean'));
});

test('calendar: same-day tracker, empty tracker, and the size cap', () => {
  const state = fresh();
  const days = S.calendar(state.tracker, T0 + HOUR);
  assert.deepEqual(days.map((d) => [d.date, d.status]), [['2026-01-10', 'clean']]);
  assert.deepEqual(S.calendar(null), []);
  const old = fresh({ startedAt: T0 - 30 * 365 * DAY });
  const capped = S.calendar(old.tracker, T0);
  assert.equal(capped.length, S.LIMITS.calendarDays);
  assert.equal(capped.at(-1).date, '2026-01-10');
});

test('calendarMonths pads whole months with before/future', () => {
  const state = fresh({ nowMs: local(2026, 2, 26, 10, 0) });
  S.logRelapse(state, { at: local(2026, 3, 8, 12, 0) });
  const months = S.calendarMonths(state.tracker, local(2026, 3, 12, 8, 0));
  assert.deepEqual(months.map((m) => [m.key, m.days.length, m.firstWeekday]), [
    ['2026-02', 28, 0],
    ['2026-03', 31, 0],
  ]);
  assert.equal(months[0].days[24].status, 'before');
  assert.equal(months[0].days[25].status, 'clean');
  assert.equal(months[1].days[7].status, 'relapse');
  assert.equal(months[1].days[11].status, 'clean');
  assert.equal(months[1].days[12].status, 'future');
  assert.deepEqual(S.calendarMonths(null), []);
});

test('localDateKey and exportFilename use the local date', () => {
  assert.equal(S.localDateKey(local(2026, 3, 8, 23, 59)), '2026-03-08');
  assert.equal(S.localDateKey(local(2026, 12, 31, 23, 59)), '2026-12-31');
  assert.equal(S.exportFilename(local(2026, 3, 8, 23, 59)), 'drop-backup-2026-03-08.json');
});

// ------------------------------------------------------------------ stats

test('stats: totals, average, patterns by trigger and time of day', () => {
  const state = fresh({ nowMs: local(2026, 6, 1, 8, 0) });
  const t = state.tracker;
  let s = S.stats(t, local(2026, 6, 3, 8, 0));
  assert.equal(s.totalRelapses, 0);
  assert.equal(s.averageStreakMs, 2 * DAY);
  assert.equal(s.bestMs, 2 * DAY);

  S.logRelapse(state, { at: local(2026, 6, 5, 2, 0), trigger: 'bored', mood: 'low' }); // night
  S.logRelapse(state, { at: local(2026, 6, 6, 6, 0), trigger: 'bored' }); // morning
  S.logRelapse(state, { at: local(2026, 6, 8, 12, 0), trigger: 'stressed', mood: 'flat' }); // afternoon
  S.logRelapse(state, { at: local(2026, 6, 9, 17, 59) }); // afternoon
  S.logRelapse(state, { at: local(2026, 6, 10, 18, 0), trigger: 'other' }); // evening
  S.logRelapse(state, { at: local(2026, 6, 10, 23, 59), trigger: 'habit', mood: 'fine' }); // evening
  const nowMs = local(2026, 6, 14, 23, 59);
  s = S.stats(t, nowMs);
  assert.equal(s.totalRelapses, 6);
  assert.deepEqual(s.byHourBucket, { night: 1, morning: 1, afternoon: 2, evening: 2 });
  assert.deepEqual(s.byTrigger, {
    bored: 2, stressed: 1, tired: 0, lonely: 0, social: 0, habit: 1, other: 1, none: 1,
  });
  assert.deepEqual(s.byMood, { low: 1, flat: 1, okay: 0, fine: 1, none: 3 });
  assert.equal(s.lifetimeCleanMs, nowMs - local(2026, 6, 1, 8, 0));
  assert.equal(s.averageStreakMs, s.lifetimeCleanMs / 7);
  assert.equal(s.currentMs, 4 * DAY);
  assert.equal(s.bestMs, 4 * DAY, 'running streak is now the best');
  assert.equal(t.bestMs, local(2026, 6, 5, 2, 0) - local(2026, 6, 1, 8, 0));
  assert.equal(Object.values(s.byTrigger).reduce((a, b) => a + b), 6);

  const empty = S.stats(null);
  assert.equal(empty.totalRelapses, 0);
  assert.equal(empty.byTrigger.bored, 0);
});

test('hourBucket boundaries', () => {
  assert.deepEqual([0, 5, 6, 11, 12, 17, 18, 23].map(S.hourBucket), [
    'night', 'night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening',
  ]);
});

// ------------------------------------------------------------------ switching

test('switchAddiction archives the old tracker and starts fresh', () => {
  const state = fresh({ reasons: ['My health'] });
  const oldId = state.tracker.id;
  S.logRelapse(state, { at: T0 + 2 * DAY });
  const nowMs = T0 + 2 * DAY + 10 * DAY;
  S.switchAddiction(state, { addictionId: 'custom', name: 'Nail biting', nowMs });

  assert.equal(state.tracker.name, 'Nail biting');
  assert.equal(state.tracker.addictionId, 'custom');
  assert.notEqual(state.tracker.id, oldId);
  assert.deepEqual(state.tracker.relapses, []);
  assert.deepEqual(state.tracker.badges, []);
  assert.deepEqual(state.tracker.reasons, []);
  assert.equal(state.tracker.startedAt, nowMs);

  assert.equal(state.archive.length, 1);
  const old = state.archive[0];
  assert.equal(old.id, oldId);
  assert.equal(old.archivedAt, nowMs);
  assert.equal(old.bestMs, 10 * DAY, 'the running streak is frozen into best');
  assert.deepEqual(old.badges.map((b) => b.days), [1, 3, 7]);
  assert.equal(old.undo, null);
  assert.deepEqual(S.load(), state);

  const badges = S.allBadges(state);
  assert.equal(badges.length, 3);
  assert.equal(badges[0].trackerName, 'Cigarettes');
  assert.equal(badges[0].name, MILESTONES[0].name);

  const before = JSON.stringify(state);
  assert.throws(() => S.switchAddiction(state, { addictionId: 'custom', nowMs }));
  assert.equal(JSON.stringify(state), before, 'a failed switch changes nothing');

  S.startTracker(state, { addictionId: 'sugar', nowMs: nowMs + DAY });
  assert.deepEqual(state.archive.map((t) => t.name), ['Nail biting', 'Cigarettes']);
});

test('archive is capped', () => {
  const state = S.emptyState();
  for (let i = 0; i < 60; i++) S.switchAddiction(state, { addictionId: 'sugar', nowMs: T0 + i * HOUR });
  assert.equal(state.archive.length, S.LIMITS.archive);
  assert.deepEqual(S.load(), state);
});

test('eraseAll', () => {
  fresh();
  const s = S.eraseAll();
  assert.deepEqual(s, S.emptyState());
  assert.deepEqual(S.load(), S.emptyState());
});

// ------------------------------------------------------------------ export / import

function busyState() {
  const state = fresh({ reasons: ['My health', 'My focus'], minutesPerDay: 35 });
  S.logRelapse(state, { at: T0 + 9 * DAY, trigger: 'lonely', mood: 'low' });
  S.markCelebrated(state, [1, 3]);
  S.switchAddiction(state, { addictionId: 'custom', name: 'Nail biting', nowMs: T0 + 20 * DAY });
  S.logRelapse(state, { at: T0 + 22 * DAY });
  S.annotateLastRelapse(state, { trigger: 'habit' });
  return state;
}

test('export -> import round trip is lossless', () => {
  const state = busyState();
  const text = S.exportJSON(state, T0 + 30 * DAY);
  const env = JSON.parse(text);
  assert.deepEqual([env.app, env.kind, env.v, env.exportedAt], ['drop', 'backup', 1, T0 + 30 * DAY]);
  const back = S.importJSON(text);
  assert.deepEqual(back, state);
  assert.notEqual(back, state);
  assert.equal(S.canUndoRelapse(back.tracker), true);
  assert.deepEqual(S.importJSON(JSON.stringify(state)), state, 'a bare state is accepted too');
});

test('importJSON does not save or touch storage', () => {
  const state = busyState();
  const text = S.exportJSON(state);
  shim.map.clear();
  S.importJSON(text);
  assert.equal(shim.map.size, 0);
});

test('importJSON rejects garbage with readable errors', () => {
  const good = () => JSON.parse(JSON.stringify(busyState()));
  const bad = (value, pattern) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    assert.throws(() => S.importJSON(text), (err) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.length > 10 && err.message.length < 200, err.message);
      assert.doesNotMatch(err.message, /undefined|\[object|SyntaxError|at JSON/);
      if (pattern) assert.match(err.message, pattern);
      return true;
    });
  };

  assert.throws(() => S.importJSON(undefined), /cannot be read/);
  assert.throws(() => S.importJSON(null), Error);
  assert.throws(() => S.importJSON({ v: 1 }), Error);
  bad('', /empty/);
  bad('   \n', /empty/);
  bad('hello', /not valid JSON/);
  bad('{"v":1,', /not valid JSON/);
  bad('null', /not a Drop backup/);
  bad('[]', /not a Drop backup/);
  bad('42', /not a Drop backup/);
  bad('"drop"', /not a Drop backup/);
  bad({}, /not a Drop backup/);
  bad({ v: '1', tracker: null }, /not a Drop backup/);
  bad({ v: 0, tracker: null });
  bad({ v: 1.5, tracker: null });
  bad({ v: 2, tracker: null, archive: [] }, /newer version/);
  bad({ app: 'other', state: good() }, /not a Drop backup/);
  bad({ app: 'drop', state: null }, /not a Drop backup/);
  bad({ app: 'drop', state: [] });
  bad({ v: 1, tracker: 'me', archive: [] }, /tracker/);
  bad({ v: 1, tracker: [], archive: [] }, /tracker/);
  bad({ v: 1, tracker: null, archive: {} }, /archive/);
  bad({ v: 1, tracker: null, archive: [null] }, /archive\[0\]/);
  bad({ v: 1, tracker: null, archive: Array(51).fill(good().tracker) }, /too long/);
  bad('x'.repeat(2_000_001), /too large/);

  const mutate = (fn, pattern) => {
    const s = good();
    fn(s.tracker, s);
    bad(s, pattern);
  };
  mutate((t) => { t.startedAt = '2026-01-01'; }, /startedAt/);
  mutate((t) => { t.startedAt = null; }, /startedAt/);
  mutate((t) => { delete t.startedAt; }, /startedAt/);
  mutate((t) => { t.startedAt = 1e300; }, /startedAt/);
  mutate((t) => { t.startedAt = -1e15; }, /startedAt/);
  mutate((t) => { t.startedAt = t.relapses[0].at - 1; }, /startedAt/);
  mutate((t) => { t.createdAt = {}; }, /createdAt/);
  mutate((t) => { t.name = 5; }, /name/);
  mutate((t) => { t.name = '   '; }, /name/);
  mutate((t) => { delete t.addictionId; }, /addictionId/);
  mutate((t) => { t.relapses = 'none'; }, /relapses/);
  mutate((t) => { t.relapses = [7]; }, /relapses\[0\]/);
  mutate((t) => { t.relapses[0].at = 'now'; }, /relapses\[0\]\.at/);
  mutate((t) => { t.relapses[0].streakMs = -5; }, /streakMs/);
  mutate((t) => { t.relapses[0].streakMs = Infinity; }, /streakMs/); // serialises to null
  mutate((t) => { t.relapses = Array(5001).fill(t.relapses[0]); }, /too long/);
  mutate((t) => { t.bestMs = 'lots'; }, /bestMs/);
  mutate((t) => { t.bestMs = -1; }, /bestMs/);
  mutate((_, s) => { s.archive[0].startedAt = 'x'; }, /archive\[0\]\.startedAt/);
});

test('importJSON strips junk, caps strings and neutralises odd values', () => {
  const s = JSON.parse(JSON.stringify(busyState()));
  s.junk = { evil: true };
  s.tracker.extra = '<script>alert(1)</script>';
  s.tracker.id = '<img src=x onerror=alert(1)>';
  s.tracker.name = '  ' + 'N'.repeat(500) + '  ';
  s.tracker.addictionId = 'something-from-the-future';
  s.tracker.minutesPerDay = 1e9;
  s.tracker.reasons = ['ok', 5, null, { a: 1 }, 'r'.repeat(1000), ...Array(100).fill(0).map((_, i) => 'r' + i)];
  s.tracker.relapses[0].trigger = 'aliens';
  s.tracker.relapses[0].mood = { toString: 'x' };
  s.tracker.relapses[0].note = 'x'.repeat(10000);
  s.tracker.celebrated = [1, 1, 2, '3', 7, 1e9, null];
  s.tracker.badges = [
    { days: 7, earnedAt: T0 }, { days: 7, earnedAt: T0 + 1 }, { days: 8, earnedAt: T0 },
    { days: 1, earnedAt: 'x' }, null, 'badge', { days: 3, earnedAt: T0, html: '<b>' },
  ];
  s.tracker.undo = { startedAt: 'bad', bestMs: 0, celebrated: [] };
  s.archive[0].minutesPerDay = 'many';
  s.archive[0].undo = { startedAt: T0, bestMs: 0, celebrated: [] };
  const text = JSON.stringify({ app: 'drop', kind: 'backup', v: 1, exportedAt: 1, state: s, more: 'junk' })
    .replace('"junk":{', '"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"junk":{');

  const out = S.importJSON(text);
  assert.deepEqual(Object.keys(out), ['v', 'tracker', 'archive']);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  const t = out.tracker;
  assert.deepEqual(Object.keys(t), [
    'id', 'addictionId', 'name', 'createdAt', 'startedAt', 'relapses', 'bestMs',
    'minutesPerDay', 'reasons', 'celebrated', 'badges', 'undo',
  ]);
  assert.match(t.id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(t.name, 'N'.repeat(40));
  assert.equal(t.addictionId, 'custom');
  assert.equal(t.minutesPerDay, 1440);
  assert.equal(t.reasons.length, 20);
  assert.equal(t.reasons[0], 'ok');
  assert.equal(t.reasons[1], 'r'.repeat(200));
  assert.ok(t.reasons.every((r) => typeof r === 'string' && r.length <= 200));
  assert.deepEqual(Object.keys(t.relapses[0]), ['at', 'trigger', 'mood', 'streakMs']);
  assert.equal(t.relapses[0].trigger, null);
  assert.equal(t.relapses[0].mood, null);
  assert.deepEqual(t.celebrated, [1, 7]);
  assert.deepEqual(t.badges, [{ days: 3, earnedAt: T0 }, { days: 7, earnedAt: T0 }]);
  assert.equal(t.undo, null);
  assert.equal(out.archive[0].minutesPerDay, getPreset('cigarettes').defaultMinutesPerDay);
  assert.equal(out.archive[0].undo, null);
  assert.doesNotMatch(JSON.stringify(out), /script|onerror|polluted|junk/);
  // and the result is fully usable
  S.logRelapse(out, { at: t.startedAt + DAY });
  assert.equal(S.stats(out.tracker, t.startedAt + 2 * DAY).totalRelapses, 2);
});

test('importJSON sorts relapses and repairs bestMs', () => {
  const state = fresh();
  S.logRelapse(state, { at: T0 + 5 * DAY });
  S.logRelapse(state, { at: T0 + 6 * DAY });
  const s = JSON.parse(JSON.stringify(state));
  s.tracker.relapses.reverse();
  s.tracker.bestMs = 0;
  delete s.archive;
  const out = S.importJSON(JSON.stringify(s));
  assert.deepEqual(out.tracker.relapses.map((r) => r.at), [T0 + 5 * DAY, T0 + 6 * DAY]);
  assert.equal(out.tracker.bestMs, 5 * DAY);
  assert.deepEqual(out.archive, []);
});

test('migrate and sanitizeState guard versions', () => {
  assert.throws(() => S.migrate(null), /not a Drop backup/);
  assert.throws(() => S.migrate({}), /version/);
  assert.throws(() => S.migrate({ v: 7 }), /newer version/);
  const s = S.emptyState();
  assert.equal(S.migrate(s), s);
  assert.throws(() => S.sanitizeState({ v: 3, tracker: null, archive: [] }), /version/);
  assert.deepEqual(S.sanitizeState({ v: 1, tracker: null }), S.emptyState());
});

test('store imports without any localStorage and falls back to memory', () => {
  S.setStorage(null);
  const state = S.emptyState();
  S.switchAddiction(state, { addictionId: 'gaming' });
  assert.equal(S.load().tracker.name, 'Gaming');
  assert.ok(Math.abs(S.now() - Date.now()) < 50);
  S.eraseAll();
});

// ------------------------------------------------------------------ data.js

test('data: presets are complete and well formed', () => {
  assert.equal(PRESETS.length, 15);
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, 15);
  for (const p of PRESETS) {
    assert.match(p.id, /^[a-z]+$/);
    assert.notEqual(p.id, 'custom');
    assert.ok(p.name && p.short && p.short.length <= 14, p.id);
    assert.ok(p.icon.startsWith('<svg viewBox="0 0 24 24"') && p.icon.endsWith('</svg>'), p.id);
    assert.ok(p.icon.includes('currentColor'));
    assert.doesNotMatch(p.icon, /#[0-9a-f]{3,6}|rgb|script|href/i);
    assert.ok(Number.isInteger(p.defaultMinutesPerDay) && p.defaultMinutesPerDay > 0 && p.defaultMinutesPerDay <= 600);
    assert.ok(p.health.length >= 6 && p.health.length <= 9, p.id + ' health count');
    let prev = 0;
    for (const h of p.health) {
      assert.ok(h.afterHours > prev, p.id + ' ascending');
      prev = h.afterHours;
      assert.ok(h.title.length > 2 && h.title.length <= 32, p.id + ': ' + h.title);
      assert.ok(h.text.length > 10 && h.text.length <= 190, p.id + ': ' + h.text);
    }
  }
  assert.ok(GENERIC_HEALTH.length >= 6 && GENERIC_HEALTH.length <= 9);
});

test('data: health wording stays hedged and carries the safety notes', () => {
  const all = [...PRESETS.flatMap((p) => p.health.map((h) => h.title + ' ' + h.text)), ...GENERIC_HEALTH.map((h) => h.text)];
  for (const text of all) {
    assert.doesNotMatch(text, /\b(cure[sd]?|guarantee[sd]?|proven|will (heal|recover|repair|be)|detox|dopamine|rewire[sd]?)\b/i, text);
  }
  const alcohol = getPreset('alcohol');
  assert.match(alcohol.note, /dangerous/);
  assert.match(alcohol.note, /doctor/);
  assert.match(DISCLAIMER, /not medical advice/);
  assert.match(DISCLAIMER, /someone you trust or a professional/);
  assert.deepEqual(healthFor('alcohol'), { items: alcohol.health, note: alcohol.note });
  assert.deepEqual(healthFor('custom'), { items: GENERIC_HEALTH, note: null });
  assert.equal(healthFor('cigarettes').note, null);
  assert.equal(iconFor('custom'), CUSTOM_ICON);
  assert.equal(iconFor('weed'), getPreset('weed').icon);
});

test('data: milestones, triggers, moods', () => {
  assert.deepEqual(MILESTONE_DAYS, [1, 3, 7, 14, 30, 60, 90, 180, 365]);
  assert.equal(new Set(MILESTONES.map((m) => m.name)).size, 9);
  assert.ok(MILESTONES.every((m) => m.name && m.label));
  assert.deepEqual(TRIGGERS.map((t) => t.label), ['Bored', 'Stressed', 'Tired', 'Lonely', 'Social', 'Habit', 'Other']);
  assert.deepEqual(MOODS.map((m) => m.label), ['Low', 'Flat', 'Okay', 'Fine']);
  assert.ok(REASON_SUGGESTIONS.length >= 8 && REASON_SUGGESTIONS.every((r) => r.length <= 200));
});

test('data: no emoji anywhere, lines are short, pickLine is deterministic', () => {
  const blob = JSON.stringify({ PRESETS, GENERIC_HEALTH, MILESTONES, TRIGGERS, MOODS, LINES, REASON_SUGGESTIONS, DISCLAIMER });
  assert.doesNotMatch(blob, /\p{Extended_Pictographic}/u);
  for (const kind of ['milestone', 'relapse']) {
    assert.ok(LINES[kind].length >= 8);
    assert.equal(new Set(LINES[kind]).size, LINES[kind].length);
    for (const line of LINES[kind]) assert.ok(line.length <= 60, line);
    const seen = new Set();
    for (let seed = 0; seed < 400; seed++) {
      const a = pickLine(kind, seed);
      assert.equal(a, pickLine(kind, seed));
      assert.ok(LINES[kind].includes(a));
      seen.add(a);
    }
    assert.equal(seen.size, LINES[kind].length, 'every line is reachable');
  }
  assert.equal(pickLine('relapse', 'abc'), pickLine('relapse', 'abc'));
  assert.ok(LINES.relapse.includes(pickLine('relapse', T0)));
  assert.ok(LINES.milestone.includes(pickLine('milestone')));
  assert.equal(pickLine('nope', 1), '');
  for (const line of LINES.relapse) assert.doesNotMatch(line, /!|fail|shame|weak|proud|amazing/i, line);
});

test('importJSON refuses times in the future, load() does not', () => {
  const state = fresh();
  const base = JSON.parse(S.exportJSON(state, T0));
  const nowMs = S.now();

  const ahead = structuredClone(base);
  ahead.state.tracker.createdAt = nowMs;
  ahead.state.tracker.startedAt = nowMs + 50 * DAY;
  assert.throws(() => S.importJSON(JSON.stringify(ahead)), /times in the future/);

  const futureRelapse = structuredClone(base);
  futureRelapse.state.tracker.relapses = [{ at: nowMs + 2 * DAY, trigger: null, mood: null, streakMs: DAY }];
  futureRelapse.state.tracker.startedAt = nowMs + 2 * DAY;
  assert.throws(() => S.importJSON(JSON.stringify(futureRelapse)), /times in the future/);

  const archived = structuredClone(base);
  archived.state.archive = [{ ...base.state.tracker, id: 'old1', startedAt: nowMs + 9 * DAY, archivedAt: nowMs }];
  assert.throws(() => S.importJSON(JSON.stringify(archived)), /times in the future/);

  // A couple of minutes of clock skew between two phones is fine.
  const skew = structuredClone(base);
  skew.state.tracker.startedAt = nowMs + 2 * MINUTE;
  assert.equal(S.importJSON(JSON.stringify(skew)).tracker.startedAt, nowMs + 2 * MINUTE);

  // Data already on the device survives the clock moving backwards.
  shim.setItem(S.STORAGE_KEY, JSON.stringify(ahead.state));
  const loaded = S.load();
  assert.equal(loaded.tracker.startedAt, nowMs + 50 * DAY);
  assert.equal(S.streakMs(loaded.tracker), 0);
  assert.equal(shim.getItem(S.CORRUPT_KEY), null);
});

test('an undo snapshot that does not fit the history is dropped on import', () => {
  const state = fresh();
  S.logRelapse(state, { at: T0 + 5 * DAY });
  S.logRelapse(state, { at: T0 + 9 * DAY });
  const good = JSON.parse(S.exportJSON(state, T0 + 10 * DAY));
  assert.ok(S.importJSON(JSON.stringify(good)).tracker.undo, 'a consistent snapshot is kept');

  const early = structuredClone(good);
  early.state.tracker.undo.startedAt = T0 + 2 * DAY; // before the previous relapse
  let back = S.importJSON(JSON.stringify(early));
  assert.equal(back.tracker.undo, null);
  assert.equal(S.canUndoRelapse(back.tracker), false);

  const late = structuredClone(good);
  late.state.tracker.undo.startedAt = T0 + 9.5 * DAY; // after the relapse it would undo
  assert.equal(S.importJSON(JSON.stringify(late)).tracker.undo, null);

  // Whatever import accepts, undo must leave a state that load() accepts.
  back = S.importJSON(JSON.stringify(good));
  S.undoLastRelapse(back);
  const again = S.load();
  assert.equal(again.tracker.relapses.length, 1);
  assert.equal(shim.getItem(S.CORRUPT_KEY), null);
});

test('failed saves are reported; storageWorks and the unreadable copy', () => {
  assert.equal(S.storageWorks(), true);
  assert.equal(shim.getItem(S.STORAGE_KEY + '.probe'), null, 'the probe key is cleaned up');

  let failures = 0;
  S.onSaveFailed(() => failures++);
  const state = fresh();
  assert.equal(failures, 0);
  const broken = { ...makeShim(), setItem: () => { throw new Error('QuotaExceededError'); } };
  S.setStorage(broken);
  assert.equal(S.storageWorks(), false);
  assert.equal(S.save(state), false);
  S.logRelapse(state, { at: T0 + DAY });
  assert.equal(failures, 2, 'every failed save calls the listener');
  S.onSaveFailed(null);
  assert.equal(S.save(state), false);
  assert.equal(failures, 2);

  S.setStorage(shim);
  assert.equal(S.corruptCopy(), null);
  shim.setItem(S.STORAGE_KEY, '{"v":1,"tracker":{');
  assert.equal(S.load().tracker, null);
  assert.equal(S.corruptCopy(), '{"v":1,"tracker":{');
  S.discardCorruptCopy();
  assert.equal(S.corruptCopy(), null);
});

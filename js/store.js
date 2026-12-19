// Drop - state, persistence and all streak maths. No DOM. Imports cleanly in Node.
//
// CONVENTIONS
// - One clock: now(). Every function that needs the time takes an optional `nowMs`
//   argument that defaults to now(), so tests and the UI can pin time.
// - MUTATORS (switchAddiction/startTracker, logRelapse, annotateLastRelapse,
//   undoLastRelapse, setStartedAt, markCelebrated, setMinutesPerDay, setReasons)
//   MUTATE THE PASSED STATE IN PLACE, SAVE IT, AND RETURN THE SAME STATE OBJECT.
//   They throw an Error with a readable message on invalid input and, in that case,
//   change nothing.
// - Everything else is a pure read (takes a tracker, returns a value).
// - A "day" of streak is 24 elapsed hours (DAY ms), not a calendar day. Only
//   calendar() and the time-of-day stats use LOCAL calendar dates.

import {
  PRESETS,
  MILESTONES,
  TRIGGERS,
  MOODS,
  CUSTOM_ID,
  CUSTOM_DEFAULT_MINUTES,
} from './data.js';

export const STORAGE_KEY = 'drop.state.v1';
export const CORRUPT_KEY = 'drop.state.v1.corrupt';
export const DEBUG_OFFSET_KEY = 'drop.debugOffsetMs';
export const VERSION = 1;

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const LIMITS = Object.freeze({
  nameLength: 40,
  reasons: 20,
  reasonLength: 200,
  relapses: 5000,
  archive: 50,
  importBytes: 2_000_000,
  calendarDays: 3660,
  minutesPerDay: 1440,
});

const MILESTONE_DAYS = MILESTONES.map((m) => m.days);
const TRIGGER_IDS = TRIGGERS.map((t) => t.id);
const MOOD_IDS = MOODS.map((m) => m.id);
const PRESET_IDS = PRESETS.map((p) => p.id);
const MIN_TS = -2208988800000; // 1900-01-01
const MAX_TS = 4102444800000; // 2100-01-01
const MAX_BACKDATE_MS = 100 * 365.25 * DAY;
const FUTURE_TOLERANCE_MS = 5 * MINUTE; // clock skew allowed in an imported backup

// ---------------------------------------------------------------- storage

let injectedStorage = null;

const memoryStorage = (() => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
})();

/**
 * Inject a Storage-like object ({getItem,setItem,removeItem}). Used by tests.
 * Pass null to go back to window.localStorage (or an in-memory fallback in Node).
 */
export function setStorage(storageLike) {
  injectedStorage = storageLike || null;
}

function storage() {
  if (injectedStorage) return injectedStorage;
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.getItem === 'function') return ls;
  } catch {
    /* access can throw in locked-down contexts */
  }
  return memoryStorage;
}

/** The one clock. Date.now() plus the debug offset stored in localStorage. */
export function now() {
  let offset = 0;
  try {
    offset = Number(storage().getItem(DEBUG_OFFSET_KEY) || 0);
  } catch {
    offset = 0;
  }
  return Date.now() + (Number.isFinite(offset) ? offset : 0);
}

// ---------------------------------------------------------------- helpers

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isTs = (x) => typeof x === 'number' && Number.isFinite(x) && x >= MIN_TS && x <= MAX_TS;
const isDur = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MAX_TS - MIN_TS;

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  // Strip control characters, collapse whitespace, trim, cap.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanReasons(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const text = cleanText(item, LIMITS.reasonLength);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= LIMITS.reasons) break;
  }
  return out;
}

function cleanMinutes(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(LIMITS.minutesPerDay, Math.max(0, Math.round(value)));
}

function cleanMilestoneDays(list) {
  if (!Array.isArray(list)) return [];
  return MILESTONE_DAYS.filter((d) => list.includes(d));
}

function newId(ms) {
  return 't' + Math.max(0, Math.trunc(ms)).toString(36) + Math.random().toString(36).slice(2, 8);
}

function requireTracker(state) {
  if (!isObj(state) || !isObj(state.tracker)) throw new Error('There is no active tracker.');
  return state.tracker;
}

function defaultMinutesFor(addictionId) {
  const preset = PRESETS.find((p) => p.id === addictionId);
  return preset ? preset.defaultMinutesPerDay : CUSTOM_DEFAULT_MINUTES;
}

// ---------------------------------------------------------------- state

/**
 * @typedef {{at:number, trigger:string|null, mood:string|null, streakMs:number}} Relapse
 * @typedef {{days:number, earnedAt:number}} Badge
 * @typedef {{startedAt:number, bestMs:number, celebrated:number[]}} UndoSnapshot
 * @typedef {Object} Tracker
 * @property {string} id
 * @property {string} addictionId   preset id from data.js, or 'custom'
 * @property {string} name          display name (preset name or the custom name)
 * @property {number} createdAt     when tracking began in the app (ms epoch)
 * @property {number} startedAt     start of the CURRENT streak (ms epoch)
 * @property {Relapse[]} relapses   oldest first
 * @property {number} bestMs        longest COMPLETED streak (see currentBestMs)
 * @property {number} minutesPerDay minutes per day the habit used to take
 * @property {string[]} reasons
 * @property {number[]} celebrated  milestone days already celebrated in this streak
 * @property {Badge[]} badges       earned forever, one per milestone, ascending
 * @property {UndoSnapshot|null} undo  exact pre-relapse values for the latest relapse
 * @property {number} [archivedAt]  only on trackers inside state.archive
 * @typedef {{v:1, tracker:Tracker|null, archive:Tracker[]}} State
 */

/** @returns {State} */
export function emptyState() {
  return { v: VERSION, tracker: null, archive: [] };
}

/**
 * Read state from storage. Never throws: missing, corrupt or newer-version data
 * yields an empty state (the unreadable raw string is kept under CORRUPT_KEY).
 * @returns {State}
 */
export function load() {
  let raw = null;
  try {
    raw = storage().getItem(STORAGE_KEY);
  } catch {
    return emptyState();
  }
  if (raw == null || raw === '') return emptyState();
  try {
    return sanitizeState(migrate(JSON.parse(raw)));
  } catch {
    try {
      storage().setItem(CORRUPT_KEY, raw);
    } catch {
      /* ignore */
    }
    return emptyState();
  }
}

/**
 * Persist state. @returns {boolean} false if storage refused (quota, private mode).
 */
export function save(state) {
  try {
    storage().setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    if (saveFailedCb) {
      try {
        saveFailedCb();
      } catch {
        /* a broken listener must not break the caller */
      }
    }
    return false;
  }
}

let saveFailedCb = null;
/** Register one listener called every time save() fails. Pass null to remove it. */
export function onSaveFailed(cb) {
  saveFailedCb = typeof cb === 'function' ? cb : null;
}

/**
 * True when data written now will still be there after a relaunch: real storage is
 * reachable (not the in-memory fallback) and a probe key can be written and read back.
 */
export function storageWorks() {
  const s = storage();
  if (s === memoryStorage) return false;
  const key = STORAGE_KEY + '.probe';
  try {
    s.setItem(key, '1');
    const ok = s.getItem(key) === '1';
    s.removeItem(key);
    return ok;
  } catch {
    return false;
  }
}

/**
 * The raw text of saved data that load() could not read, or null. It is kept so it
 * can be shown to the user and copied out; see discardCorruptCopy().
 * @returns {string|null}
 */
export function corruptCopy() {
  try {
    const raw = storage().getItem(CORRUPT_KEY);
    return typeof raw === 'string' && raw !== '' ? raw : null;
  } catch {
    return null;
  }
}

export function discardCorruptCopy() {
  try {
    storage().removeItem(CORRUPT_KEY);
  } catch {
    /* ignore */
  }
}

/** Ask the browser to keep our storage. Safe everywhere. @returns {Promise<boolean>} */
export async function requestPersist() {
  try {
    const s = globalThis.navigator && globalThis.navigator.storage;
    if (s && typeof s.persist === 'function') return Boolean(await s.persist());
  } catch {
    /* ignore */
  }
  return false;
}

/** Wipe everything and return a fresh, saved, empty state. */
export function eraseAll() {
  const state = emptyState();
  try {
    storage().removeItem(CORRUPT_KEY);
  } catch {
    /* ignore */
  }
  save(state);
  return state;
}

/**
 * Upgrade a parsed raw object to the current version. Keyed on `v`.
 * Throws a readable Error for unknown or newer versions.
 */
export function migrate(raw) {
  if (!isObj(raw)) throw new Error('This is not a Drop backup.');
  let state = raw;
  let v = state.v;
  if (!Number.isInteger(v) || v < 1) throw new Error('This is not a Drop backup (no version).');
  if (v > VERSION) {
    throw new Error('This backup was made by a newer version of Drop. Update the app, then try again.');
  }
  while (v < VERSION) {
    const step = MIGRATIONS[v];
    if (typeof step !== 'function') throw new Error('This backup version is not supported.');
    state = step(state);
    v = state.v;
  }
  return state;
}

// v -> function(stateAtV) returning state at v+1. Empty while VERSION is 1.
const MIGRATIONS = {};

// ---------------------------------------------------------------- tracker

/**
 * Pure factory. Does not touch state or storage.
 * @param {{addictionId:string, name?:string, startedAt?:number, minutesPerDay?:number,
 *          reasons?:string[], nowMs?:number}} opts
 * Rules: addictionId must be a preset id or 'custom'; 'custom' needs a non-empty name
 * (capped at 40 chars); startedAt defaults to now and may be backdated up to 100 years
 * but not set in the future.
 * @returns {Tracker}
 */
export function createTracker(opts = {}) {
  const nowMs = isTs(opts.nowMs) ? opts.nowMs : now();
  const addictionId = opts.addictionId;
  const preset = PRESETS.find((p) => p.id === addictionId);
  if (!preset && addictionId !== CUSTOM_ID) throw new Error('Choose what you are quitting.');
  const name = preset ? preset.name : cleanText(opts.name, LIMITS.nameLength);
  if (!name) throw new Error('Give it a name.');
  const startedAt = opts.startedAt == null ? nowMs : opts.startedAt;
  assertStart(startedAt, nowMs);
  return {
    id: newId(nowMs),
    addictionId,
    name,
    createdAt: nowMs,
    startedAt,
    relapses: [],
    bestMs: 0,
    minutesPerDay: cleanMinutes(opts.minutesPerDay, defaultMinutesFor(addictionId)),
    reasons: cleanReasons(opts.reasons),
    celebrated: [],
    badges: [],
    undo: null,
  };
}

function assertStart(ms, nowMs) {
  if (!isTs(ms)) throw new Error('That date is not valid.');
  if (ms > nowMs) throw new Error('The start cannot be in the future.');
  if (ms < nowMs - MAX_BACKDATE_MS) throw new Error('That start date is too far in the past.');
}

/**
 * Start tracking something. If a tracker is active it is archived first (most recent
 * first in state.archive, capped at 50) and the new one starts fresh: no relapses,
 * no badges, no reasons unless given. Works for first-time setup too.
 * @param {State} state
 * @param {Parameters<typeof createTracker>[0]} opts
 * @returns {State}
 */
export function switchAddiction(state, opts = {}) {
  if (!isObj(state)) throw new Error('No state.');
  const nowMs = isTs(opts.nowMs) ? opts.nowMs : now();
  const next = createTracker({ ...opts, nowMs }); // throws before anything changes
  if (isObj(state.tracker)) {
    const old = state.tracker;
    // Freeze the old tracker's record as of now: the running streak counts as its last.
    old.bestMs = currentBestMs(old, nowMs);
    for (const d of MILESTONE_DAYS) {
      if (d <= streakDays(old, nowMs)) awardBadge(old, d);
    }
    old.undo = null;
    old.archivedAt = nowMs;
    if (!Array.isArray(state.archive)) state.archive = [];
    state.archive.unshift(old);
    state.archive.length = Math.min(state.archive.length, LIMITS.archive);
  }
  state.tracker = next;
  save(state);
  return state;
}

/** Alias of switchAddiction, for first-time setup readability. */
export const startTracker = switchAddiction;

// ---------------------------------------------------------------- streak maths

/** Length of the running streak in ms. Never negative. 0 without a tracker. */
export function streakMs(tracker, nowMs = now()) {
  if (!tracker) return 0;
  return Math.max(0, nowMs - tracker.startedAt);
}

/** Whole 24-hour days in the running streak. */
export function streakDays(tracker, nowMs = now()) {
  return Math.floor(streakMs(tracker, nowMs) / DAY);
}

/** { days, hours, minutes, seconds } of the running streak, for the ticking line. */
export function streakParts(tracker, nowMs = now()) {
  const ms = streakMs(tracker, nowMs);
  return {
    days: Math.floor(ms / DAY),
    hours: Math.floor((ms % DAY) / HOUR),
    minutes: Math.floor((ms % HOUR) / MINUTE),
    seconds: Math.floor((ms % MINUTE) / SECOND),
  };
}

/** Best streak including the one in progress: max(stored best, running streak). */
export function currentBestMs(tracker, nowMs = now()) {
  if (!tracker) return 0;
  return Math.max(tracker.bestMs || 0, streakMs(tracker, nowMs));
}

function awardBadge(tracker, days) {
  if (tracker.badges.some((b) => b.days === days)) return;
  tracker.badges.push({ days, earnedAt: tracker.startedAt + days * DAY });
  tracker.badges.sort((a, b) => a.days - b.days);
}

// ---------------------------------------------------------------- relapse

/**
 * Record a relapse: streak resets to zero at `at`, best streak and history are kept.
 * - `at` defaults to now; it is clamped so it is never before the current streak start.
 * - Any milestone the ending streak had reached is awarded as a badge (silently), so
 *   nothing earned is lost if the app was closed while it was crossed.
 * - Stores an exact undo snapshot (startedAt, bestMs, celebrated) for THIS relapse only.
 * @param {State} state
 * @param {{at?:number, trigger?:string|null, mood?:string|null}} [info]
 * @returns {State}
 */
export function logRelapse(state, info = {}) {
  const t = requireTracker(state);
  let at = info.at == null ? now() : info.at;
  if (!isTs(at)) throw new Error('That time is not valid.');
  const trigger = checkChoice(info.trigger, TRIGGER_IDS, 'trigger');
  const mood = checkChoice(info.mood, MOOD_IDS, 'mood');
  if (t.relapses.length >= LIMITS.relapses) throw new Error('History is full.');
  at = Math.max(at, t.startedAt);
  const ended = at - t.startedAt;
  t.undo = { startedAt: t.startedAt, bestMs: t.bestMs, celebrated: t.celebrated.slice() };
  for (const d of MILESTONE_DAYS) {
    if (d * DAY <= ended) awardBadge(t, d);
  }
  t.relapses.push({ at, trigger: trigger ?? null, mood: mood ?? null, streakMs: ended });
  t.bestMs = Math.max(t.bestMs, ended);
  t.startedAt = at;
  t.celebrated = [];
  save(state);
  return state;
}

// undefined -> undefined (leave alone), null -> null (clear), known id -> id, else throw.
function checkChoice(value, allowed, what) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string' && allowed.includes(value)) return value;
  throw new Error('Unknown ' + what + '.');
}

/**
 * Attach the tapped trigger and/or mood to the latest relapse. Omitted keys are left
 * as they are; null clears. Both are optional (the sheet is skippable).
 * @param {State} state
 * @param {{trigger?:string|null, mood?:string|null}} info
 * @returns {State}
 */
export function annotateLastRelapse(state, info = {}) {
  const t = requireTracker(state);
  const last = t.relapses[t.relapses.length - 1];
  if (!last) throw new Error('There is no relapse to annotate.');
  const trigger = checkChoice(info.trigger, TRIGGER_IDS, 'trigger');
  const mood = checkChoice(info.mood, MOOD_IDS, 'mood');
  if (trigger !== undefined) last.trigger = trigger;
  if (mood !== undefined) last.mood = mood;
  save(state);
  return state;
}

/** The latest relapse, or null. */
export function lastRelapse(tracker) {
  if (!tracker || !tracker.relapses.length) return null;
  return tracker.relapses[tracker.relapses.length - 1];
}

/**
 * True when the latest relapse can be undone. Only the most recent relapse is ever
 * undoable, and only once. There is no time limit.
 */
export function canUndoRelapse(tracker) {
  return Boolean(tracker && tracker.undo && tracker.relapses.length > 0);
}

/**
 * Remove the latest relapse and restore startedAt, bestMs and celebrated exactly as
 * they were before it. Badges are never removed. Throws if nothing can be undone.
 * @returns {State}
 */
export function undoLastRelapse(state) {
  const t = requireTracker(state);
  if (!canUndoRelapse(t)) throw new Error('There is nothing to undo.');
  const snap = t.undo;
  t.relapses.pop();
  t.startedAt = snap.startedAt;
  t.bestMs = snap.bestMs;
  t.celebrated = snap.celebrated.slice();
  t.undo = null;
  save(state);
  return state;
}

// ---------------------------------------------------------------- corrections

/**
 * Earliest and latest start the current streak may be edited to.
 * @returns {{min:number, max:number}}
 */
export function startBounds(tracker, nowMs = now()) {
  const last = lastRelapse(tracker);
  return { min: last ? last.at : nowMs - MAX_BACKDATE_MS, max: nowMs };
}

/**
 * Edit when the current streak started (backdating or correcting).
 * RULES:
 *  1. Must be a valid time and not in the future.
 *  2. With no relapses: any time up to 100 years back.
 *  3. With relapses: not earlier than the latest relapse (a streak cannot begin
 *     before the relapse that ended the previous one). To go earlier, undo that
 *     relapse first.
 * EFFECTS: bestMs (completed streaks) is untouched; `celebrated` is trimmed to the
 * milestones the new streak length still covers, so moving the start later lets them
 * be celebrated again and moving it earlier makes newly covered milestones pending.
 * The undo snapshot for the latest relapse is kept.
 * @returns {State}
 */
export function setStartedAt(state, ms, nowMs = now()) {
  const t = requireTracker(state);
  if (!isTs(ms)) throw new Error('That date is not valid.');
  if (ms > nowMs) throw new Error('The start cannot be in the future.');
  const { min } = startBounds(t, nowMs);
  if (ms < min) {
    throw new Error(
      t.relapses.length
        ? 'The start cannot be earlier than your last relapse.'
        : 'That start date is too far in the past.'
    );
  }
  t.startedAt = ms;
  const days = streakDays(t, nowMs);
  t.celebrated = t.celebrated.filter((d) => d <= days);
  save(state);
  return state;
}

/** Minutes per day the habit used to take (0..1440, rounded). @returns {State} */
export function setMinutesPerDay(state, minutes) {
  const t = requireTracker(state);
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
    throw new Error('Enter minutes per day as a number.');
  }
  t.minutesPerDay = cleanMinutes(minutes, t.minutesPerDay);
  save(state);
  return state;
}

/**
 * Replace the reasons list. Trims, drops empties and duplicates, caps each at 200
 * characters and the list at 20. @returns {State}
 */
export function setReasons(state, reasons) {
  const t = requireTracker(state);
  if (!Array.isArray(reasons)) throw new Error('Reasons must be a list.');
  t.reasons = cleanReasons(reasons);
  save(state);
  return state;
}

// ---------------------------------------------------------------- milestones

/**
 * Milestone days the running streak has crossed but that have not been celebrated in
 * this streak, ascending. Works after any time away. If several are pending (long
 * absence or backdating), celebrate the highest and pass the whole list to
 * markCelebrated.
 * @returns {number[]}
 */
export function pendingMilestones(tracker, nowMs = now()) {
  if (!tracker) return [];
  const days = streakDays(tracker, nowMs);
  return MILESTONE_DAYS.filter((d) => d <= days && !tracker.celebrated.includes(d));
}

/**
 * Mark milestone(s) celebrated for this streak and award their badges (kept forever,
 * earnedAt = the moment the milestone was crossed). Unknown numbers are ignored.
 * @param {State} state
 * @param {number|number[]} days
 * @returns {State}
 */
export function markCelebrated(state, days) {
  const t = requireTracker(state);
  const list = Array.isArray(days) ? days : [days];
  for (const d of MILESTONE_DAYS) {
    if (!list.includes(d)) continue;
    if (!t.celebrated.includes(d)) t.celebrated.push(d);
    awardBadge(t, d);
  }
  t.celebrated.sort((a, b) => a - b);
  save(state);
  return state;
}

/**
 * The next milestone ahead of the running streak.
 * progress runs 0..1 from the previous milestone (or the streak start) to this one.
 * @returns {{days:number, name:string, label:string, prevDays:number, progress:number,
 *            remainingMs:number}|null} null once past the last milestone (365 days)
 */
export function nextMilestone(tracker, nowMs = now()) {
  if (!tracker) return null;
  const ms = streakMs(tracker, nowMs);
  let prev = 0;
  for (const m of MILESTONES) {
    if (ms < m.days * DAY) {
      const span = (m.days - prev) * DAY;
      const progress = Math.min(1, Math.max(0, (ms - prev * DAY) / span));
      return {
        days: m.days,
        name: m.name,
        label: m.label,
        prevDays: prev,
        progress,
        remainingMs: m.days * DAY - ms,
      };
    }
    prev = m.days;
  }
  return null;
}

/**
 * Every badge ever earned: the active tracker's, then archived trackers' (most
 * recently archived first). @returns {{days:number, earnedAt:number, name:string,
 * label:string, trackerId:string, trackerName:string, addictionId:string}[]}
 */
export function allBadges(state) {
  const out = [];
  const trackers = [];
  if (state && state.tracker) trackers.push(state.tracker);
  if (state && Array.isArray(state.archive)) trackers.push(...state.archive);
  for (const t of trackers) {
    for (const b of t.badges) {
      const m = MILESTONES.find((x) => x.days === b.days);
      out.push({
        days: b.days,
        earnedAt: b.earnedAt,
        name: m ? m.name : String(b.days),
        label: m ? m.label : b.days + ' days',
        trackerId: t.id,
        trackerName: t.name,
        addictionId: t.addictionId,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- tree growth

const GROWTH_FULL_DAYS = 365;
const GROWTH_K = 2;
const GROWTH_DENOM = Math.log1p(GROWTH_FULL_DAYS / GROWTH_K);

/**
 * Tree growth 0..1 for a streak length. growth = ln(1 + days/2) / ln(1 + 365/2),
 * clamped to [0,1]. Continuous, strictly increasing up to 365 days, then exactly 1.
 * Reference points: 1h 0.004, 6h 0.023, 1d 0.078, 3d 0.176, 7d 0.289, 14d 0.399,
 * 30d 0.532, 60d 0.659, 90d 0.735, 180d 0.866, 365d 1.
 */
export function growth(ms) {
  if (typeof ms !== 'number' || !(ms > 0)) return 0;
  const g = Math.log1p(ms / DAY / GROWTH_K) / GROWTH_DENOM;
  return g >= 1 ? 1 : g;
}

// ---------------------------------------------------------------- time reclaimed

/** Total clean time across every streak of this tracker, including the running one. */
export function lifetimeCleanMs(tracker, nowMs = now()) {
  if (!tracker) return 0;
  let total = streakMs(tracker, nowMs);
  for (const r of tracker.relapses) total += r.streakMs;
  return total;
}

/**
 * Time the habit would have taken, at minutesPerDay, pro rata.
 * @returns {{currentMinutes:number, lifetimeMinutes:number, currentMs:number,
 *            lifetimeCleanMs:number, minutesPerDay:number}} minutes are whole numbers
 */
export function minutesReclaimed(tracker, nowMs = now()) {
  if (!tracker) {
    return { currentMinutes: 0, lifetimeMinutes: 0, currentMs: 0, lifetimeCleanMs: 0, minutesPerDay: 0 };
  }
  const currentMs = streakMs(tracker, nowMs);
  const lifetime = lifetimeCleanMs(tracker, nowMs);
  const perDay = tracker.minutesPerDay;
  return {
    currentMinutes: Math.floor((currentMs / DAY) * perDay),
    lifetimeMinutes: Math.floor((lifetime / DAY) * perDay),
    currentMs,
    lifetimeCleanMs: lifetime,
    minutesPerDay: perDay,
  };
}

// ---------------------------------------------------------------- calendar

const pad2 = (n) => (n < 10 ? '0' + n : '' + n);

// Local calendar date of a timestamp as a day number (days since 1970-01-01 of that
// LOCAL date). Stepping day numbers is immune to DST: no 23h/25h day can skip or repeat.
function localDayNumber(ms) {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}

function dayFromNumber(n) {
  const d = new Date(n * DAY);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return { date: year + '-' + pad2(month) + '-' + pad2(day), year, month, day, weekday: d.getUTCDay() };
}

/** 'YYYY-MM-DD' of the LOCAL date containing a timestamp. */
export function localDateKey(ms) {
  return dayFromNumber(localDayNumber(ms)).date;
}

// Clean stretches as [start, end] timestamps: every completed streak plus the running one.
function cleanSegments(tracker, nowMs) {
  const segs = tracker.relapses.map((r) => ({ start: r.at - r.streakMs, end: r.at }));
  if (tracker.startedAt <= nowMs) segs.push({ start: tracker.startedAt, end: nowMs });
  return segs;
}

/**
 * One entry per LOCAL calendar day, oldest first, from the earliest known date (the
 * earlier of createdAt, the first streak's start and startedAt) through today.
 * status:
 *   'relapse' - at least one relapse was logged on that local date
 *   'clean'   - part of a streak touches that date and there was no relapse on it
 *   'before'  - not tracked (before the streak began, or a gap created by moving the
 *               start later)
 * Capped at the most recent 3660 days.
 * @returns {{date:string, year:number, month:number, day:number, weekday:number,
 *            status:'clean'|'relapse'|'before', relapses:number}[]}
 *          month is 1-12, weekday is 0 (Sunday) - 6
 */
export function calendar(tracker, nowMs = now()) {
  if (!tracker) return [];
  const segs = cleanSegments(tracker, nowMs);
  let earliest = Math.min(tracker.createdAt, tracker.startedAt, nowMs);
  for (const s of segs) if (s.start < earliest) earliest = s.start;
  const last = localDayNumber(nowMs);
  let first = Math.min(localDayNumber(earliest), last);
  if (last - first + 1 > LIMITS.calendarDays) first = last - LIMITS.calendarDays + 1;

  const count = last - first + 1;
  const status = new Array(count).fill('before');
  const counts = new Array(count).fill(0);
  for (const s of segs) {
    const a = Math.max(first, localDayNumber(s.start));
    const b = Math.min(last, localDayNumber(s.end));
    for (let n = a; n <= b; n++) status[n - first] = 'clean';
  }
  for (const r of tracker.relapses) {
    const n = localDayNumber(r.at);
    if (n < first || n > last) continue;
    status[n - first] = 'relapse';
    counts[n - first] += 1;
  }
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const d = dayFromNumber(first + i);
    d.status = status[i];
    d.relapses = counts[i];
    out[i] = d;
  }
  return out;
}

/**
 * calendar() grouped into whole months for a heatmap grid, oldest first. Every month
 * is complete (day 1 to its last day): days before tracking are 'before', days after
 * today are 'future'.
 * @returns {{key:string, year:number, month:number, firstWeekday:number,
 *            days:{date:string, year:number, month:number, day:number, weekday:number,
 *                  status:'clean'|'relapse'|'before'|'future', relapses:number}[]}[]}
 */
export function calendarMonths(tracker, nowMs = now()) {
  const days = calendar(tracker, nowMs);
  if (!days.length) return [];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const months = [];
  let y = firstDay.year;
  let m = firstDay.month;
  while (y < lastDay.year || (y === lastDay.year && m <= lastDay.month)) {
    const startN = Math.round(Date.UTC(y, m - 1, 1) / DAY);
    const endN = Math.round(Date.UTC(y, m, 1) / DAY);
    const list = [];
    for (let n = startN; n < endN; n++) {
      const d = dayFromNumber(n);
      const known = byDate.get(d.date);
      if (known) list.push(known);
      else {
        d.status = d.date > lastDay.date ? 'future' : 'before';
        d.relapses = 0;
        list.push(d);
      }
    }
    months.push({ key: y + '-' + pad2(m), year: y, month: m, firstWeekday: list[0].weekday, days: list });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

// ---------------------------------------------------------------- stats

/** Local hour -> bucket. night 00-05, morning 06-11, afternoon 12-17, evening 18-23. */
export function hourBucket(hour) {
  if (hour < 6) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/**
 * @returns {{
 *   totalRelapses:number,
 *   averageStreakMs:number,   // mean of every streak INCLUDING the running one
 *   bestMs:number,            // currentBestMs
 *   currentMs:number,
 *   lifetimeCleanMs:number,
 *   byTrigger:Record<string,number>,   // every trigger id, plus 'none' for skipped
 *   byMood:Record<string,number>,      // every mood id, plus 'none'
 *   byHourBucket:{night:number, morning:number, afternoon:number, evening:number}
 * }} hour buckets use the LOCAL time of each relapse
 */
export function stats(tracker, nowMs = now()) {
  const byTrigger = {};
  for (const id of TRIGGER_IDS) byTrigger[id] = 0;
  byTrigger.none = 0;
  const byMood = {};
  for (const id of MOOD_IDS) byMood[id] = 0;
  byMood.none = 0;
  const byHourBucket = { night: 0, morning: 0, afternoon: 0, evening: 0 };
  if (!tracker) {
    return {
      totalRelapses: 0,
      averageStreakMs: 0,
      bestMs: 0,
      currentMs: 0,
      lifetimeCleanMs: 0,
      byTrigger,
      byMood,
      byHourBucket,
    };
  }
  for (const r of tracker.relapses) {
    byTrigger[r.trigger && r.trigger in byTrigger ? r.trigger : 'none'] += 1;
    byMood[r.mood && r.mood in byMood ? r.mood : 'none'] += 1;
    byHourBucket[hourBucket(new Date(r.at).getHours())] += 1;
  }
  const lifetime = lifetimeCleanMs(tracker, nowMs);
  return {
    totalRelapses: tracker.relapses.length,
    averageStreakMs: lifetime / (tracker.relapses.length + 1),
    bestMs: currentBestMs(tracker, nowMs),
    currentMs: streakMs(tracker, nowMs),
    lifetimeCleanMs: lifetime,
    byTrigger,
    byMood,
    byHourBucket,
  };
}

// ---------------------------------------------------------------- validation

function fail(path, what) {
  throw new Error('This backup cannot be used: ' + path + ' ' + what + '.');
}

function sanitizeTracker(raw, path, archived) {
  if (!isObj(raw)) fail(path, 'is not a tracker');
  if (!isTs(raw.startedAt)) fail(path + '.startedAt', 'is not a valid time');
  if (!isTs(raw.createdAt)) fail(path + '.createdAt', 'is not a valid time');
  if (typeof raw.name !== 'string') fail(path + '.name', 'is missing');
  const name = cleanText(raw.name, LIMITS.nameLength);
  if (!name) fail(path + '.name', 'is empty');
  if (typeof raw.addictionId !== 'string') fail(path + '.addictionId', 'is missing');
  // Unknown ids (e.g. a preset removed later) fall back to custom, keeping the name.
  const addictionId = PRESET_IDS.includes(raw.addictionId) ? raw.addictionId : CUSTOM_ID;

  if (!Array.isArray(raw.relapses)) fail(path + '.relapses', 'is not a list');
  if (raw.relapses.length > LIMITS.relapses) fail(path + '.relapses', 'is too long');
  const relapses = raw.relapses.map((r, i) => {
    const p = path + '.relapses[' + i + ']';
    if (!isObj(r)) fail(p, 'is not a relapse');
    if (!isTs(r.at)) fail(p + '.at', 'is not a valid time');
    if (!isDur(r.streakMs)) fail(p + '.streakMs', 'is not a valid duration');
    return {
      at: r.at,
      trigger: TRIGGER_IDS.includes(r.trigger) ? r.trigger : null,
      mood: MOOD_IDS.includes(r.mood) ? r.mood : null,
      streakMs: r.streakMs,
    };
  });
  relapses.sort((a, b) => a.at - b.at);
  if (relapses.length && raw.startedAt < relapses[relapses.length - 1].at) {
    fail(path + '.startedAt', 'is earlier than the last relapse');
  }

  if (raw.bestMs != null && !isDur(raw.bestMs)) fail(path + '.bestMs', 'is not a valid duration');
  let bestMs = raw.bestMs || 0;
  for (const r of relapses) if (r.streakMs > bestMs) bestMs = r.streakMs;

  const badges = [];
  if (Array.isArray(raw.badges)) {
    for (const b of raw.badges) {
      if (!isObj(b) || !MILESTONE_DAYS.includes(b.days) || !isTs(b.earnedAt)) continue;
      if (!badges.some((x) => x.days === b.days)) badges.push({ days: b.days, earnedAt: b.earnedAt });
    }
    badges.sort((a, b) => a.days - b.days);
  }

  let undo = null;
  if (!archived && relapses.length && isObj(raw.undo)) {
    const u = raw.undo;
    // The snapshot must fit the history: the streak it restores began at or after
    // the previous relapse and no later than the relapse it undoes. Anything else
    // would produce a state that load() itself rejects after an undo.
    const last = relapses[relapses.length - 1].at;
    const prev = relapses.length > 1 ? relapses[relapses.length - 2].at : MIN_TS;
    if (isTs(u.startedAt) && isDur(u.bestMs) && u.startedAt >= prev && u.startedAt <= last) {
      undo = { startedAt: u.startedAt, bestMs: u.bestMs, celebrated: cleanMilestoneDays(u.celebrated) };
    }
  }

  const tracker = {
    id: typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : newId(raw.createdAt),
    addictionId,
    name,
    createdAt: raw.createdAt,
    startedAt: raw.startedAt,
    relapses,
    bestMs,
    minutesPerDay: cleanMinutes(raw.minutesPerDay, defaultMinutesFor(addictionId)),
    reasons: cleanReasons(raw.reasons),
    celebrated: cleanMilestoneDays(raw.celebrated),
    badges,
    undo,
  };
  if (archived) tracker.archivedAt = isTs(raw.archivedAt) ? raw.archivedAt : raw.startedAt;
  return tracker;
}

/**
 * Rebuild a state from untrusted data: only known fields are copied, into fresh
 * objects. Throws a readable Error if the shape is wrong. Expects current-version
 * data (run migrate() first).
 * @returns {State}
 */
export function sanitizeState(raw) {
  if (!isObj(raw)) fail('The file', 'is not a Drop backup');
  if (raw.v !== VERSION) fail('The file', 'has an unsupported version');
  if (raw.tracker !== null && raw.tracker !== undefined && !isObj(raw.tracker)) {
    fail('tracker', 'is not a tracker');
  }
  if (raw.archive !== undefined && !Array.isArray(raw.archive)) fail('archive', 'is not a list');
  const archiveRaw = raw.archive || [];
  if (archiveRaw.length > LIMITS.archive) fail('archive', 'is too long');
  return {
    v: VERSION,
    tracker: raw.tracker ? sanitizeTracker(raw.tracker, 'tracker', false) : null,
    archive: archiveRaw.map((t, i) => sanitizeTracker(t, 'archive[' + i + ']', true)),
  };
}

// ---------------------------------------------------------------- backup

/**
 * Backup file contents (pretty JSON): { app:'drop', kind:'backup', v, exportedAt, state }.
 * @returns {string}
 */
export function exportJSON(state, nowMs = now()) {
  return JSON.stringify(
    { app: 'drop', kind: 'backup', v: VERSION, exportedAt: nowMs, state: sanitizeState(state) },
    null,
    2
  );
}

/** Suggested download name, e.g. 'drop-backup-2026-03-08.json' (local date). */
export function exportFilename(nowMs = now()) {
  return 'drop-backup-' + localDateKey(nowMs) + '.json';
}

/**
 * Parse and validate a backup. Accepts the exportJSON envelope or a bare state
 * object. Returns a brand-new validated State; it does NOT save and does not touch
 * the current state, so the caller decides: `state = importJSON(text); save(state)`.
 * Throws an Error with a message fit to show the user for: non-strings, empty or
 * oversized (> 2 MB) input, invalid JSON, wrong shapes, bad timestamps, newer
 * versions. Unknown fields are dropped, strings are trimmed and capped, unknown
 * trigger/mood ids become null, unknown addiction ids become 'custom'.
 * @param {string} text
 * @returns {State}
 */
export function importJSON(text) {
  if (typeof text !== 'string') throw new Error('This backup cannot be read.');
  if (!text.trim()) throw new Error('This file is empty.');
  if (text.length > LIMITS.importBytes) throw new Error('This file is too large to be a Drop backup.');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON, so it is not a Drop backup.');
  }
  if (!isObj(parsed)) throw new Error('This is not a Drop backup.');
  let raw = parsed;
  if ('state' in parsed) {
    if (parsed.app !== 'drop') throw new Error('This is not a Drop backup.');
    raw = parsed.state;
  }
  const state = sanitizeState(migrate(raw));
  assertNotFuture(state, now());
  return state;
}

/**
 * A backup made on a device whose clock was ahead (or edited by hand) can hold times
 * that have not happened yet. The streak would sit frozen at zero with no way to
 * correct it, so such a file is refused with a reason instead.
 * load() does not apply this: data already on the device is never thrown away
 * because the clock moved.
 */
function assertNotFuture(state, nowMs) {
  const limit = nowMs + FUTURE_TOLERANCE_MS;
  const check = (t) => {
    if (t.startedAt > limit || t.relapses.some((r) => r.at > limit)) {
      throw new Error(
        'This backup contains times in the future, so it cannot be used. Check the date and time on this device.'
      );
    }
  };
  if (state.tracker) check(state.tracker);
  state.archive.forEach(check);
}

// Every UI string and every language-dependent formatter lives here, so the app can
// be localized later by swapping this one module. (Content strings such as preset
// names, health timelines and milestone lines live in ../data.js.)
import { DAY, HOUR, MINUTE } from '../store.js';

export const APP_VERSION = '1.0.0';

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

export const T = {
  appName: 'Drop',
  close: 'Close',
  cancel: 'Cancel',
  done: 'Done',
  skip: 'Skip',
  save: 'Save',
  back: 'Back',
  continue: 'Continue',
  add: 'Add',
  undo: 'Undo',
  copy: 'Copy',
  copied: 'Copied.',

  // Tabs
  tabHome: 'Today',
  tabStats: 'Stats',
  tabJourney: 'Journey',
  tabSettings: 'Settings',
  tabsLabel: 'Sections',

  // Onboarding / picker
  tagline: 'Quit one thing. Watch it grow.',
  pickTitle: 'What are you quitting?',
  pickSwitchTitle: 'Switch to something else',
  pickSwitchSub: 'Your current tracker is archived. The new one starts fresh.',
  pickCustom: 'Something else',
  pickCustomLabel: 'Name it',
  pickCustomPlaceholder: 'For example: Nail biting',
  pickSince: 'Clean since',
  pickNow: 'Right now',
  pickEarlier: 'Earlier',
  pickWhen: 'Date and time you stopped',
  pickStart: 'Start',
  pickStartSwitch: 'Switch',
  pickRestore: 'Have a backup? Restore it',
  pickNeedChoice: 'Choose one to begin.',
  pickNeedDate: 'Pick the date and time you stopped.',
  unreadTitle: 'Saved data on this device could not be read. It has not been deleted.',
  unreadShow: 'Show the saved data',
  unreadSheetTitle: 'Saved data',
  unreadBody: 'This is the data exactly as it was stored. Copy it and keep it somewhere safe. If it is a Drop backup that got damaged, it may be repairable.',
  unreadTextLabel: 'Saved data text',
  storageBlocked: 'Drop cannot save on this device, so nothing is kept when the app closes. Check that Safari is not blocking cookies and website data.',
  saveFailed: 'Could not save on this device.',

  // Home
  day: 'day',
  days: 'days',
  best: 'Best',
  streakLabel: (d, hms) => plural(d, 'day', 'days') + ', ' + hms + ' clean',
  toMilestone: (left, label) => left + ' to ' + label,
  allMilestones: 'Every milestone reached',
  reclaimed: (v) => v + ' reclaimed',
  cravingBtn: 'Craving? Breathe first',
  relapseBtn: 'I relapsed',
  relapseHint: 'Hold for 3 seconds',
  relapseHolding: 'Keep holding',
  relapseCancelled: 'Released. Nothing logged.',
  relapseAria: 'I relapsed. Press and hold for 3 seconds to log it.',

  // Relapse
  relapseTitle: 'Streak reset. Day 0.',
  relapseTriggerQ: 'What was going on?',
  relapseMoodQ: 'How do you feel?',
  relapseOptional: 'Both are optional.',
  relapseReasonsTitle: 'Why you started',
  relapseLogged: 'Relapse logged.',
  relapseUndone: 'Relapse undone. Streak restored.',

  // Craving
  cravingTitle: 'Breathe',
  breatheIn: 'Breathe in',
  breatheHold: 'Hold',
  breatheOut: 'Breathe out',
  breathOf: (i, n) => 'Breath ' + i + ' of ' + n,
  cravingSkip: 'Skip to my reasons',
  cravingExit: 'Stop the exercise',
  reasonsTitle: "Why you're doing this",
  reasonsEmpty: 'No reasons saved yet. Adding a few takes ten seconds.',
  reasonsAddCta: 'Add reasons',
  breatheAgain: 'Breathe again',

  // Milestone
  milestoneKicker: 'Milestone',
  milestoneClean: (label) => label + ' clean',
  milestoneExtra: (n) => '+ ' + plural(n, 'earlier badge', 'earlier badges') + ' added',

  // Stats
  statsTitle: 'Stats',
  statRelapses: 'Relapses',
  statAverage: 'Average streak',
  statBest: 'Best streak',
  calTitle: 'Calendar',
  calClean: 'Clean',
  calRelapse: 'Relapse',
  calToday: 'Today',
  calMore: 'Show earlier months',
  calMonthAria: (name, clean, relapse) =>
    name + ': ' + plural(clean, 'clean day', 'clean days') + ', ' + plural(relapse, 'relapse day', 'relapse days'),
  weekdays: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
  byTrigger: 'By trigger',
  byTime: 'By time of day',
  byMood: 'Mood afterwards',
  notNoted: 'Not noted',
  patternsEmpty: 'No relapses logged. If one happens, the patterns show up here.',
  buckets: {
    morning: 'Morning',
    afternoon: 'Afternoon',
    evening: 'Evening',
    night: 'Night',
  },
  bucketHours: { morning: '6\u201312', afternoon: '12\u201318', evening: '18\u201324', night: '0\u20136' },

  // Journey
  journeyTitle: 'Journey',
  timeTitle: 'Time reclaimed',
  timeStreak: 'This streak',
  timeLifetime: 'All clean time',
  timeBasis: (min) => 'Based on ' + min + ' min a day. Change it in Settings.',
  healthTitle: 'What tends to change',
  after: (when) => 'After ' + when,
  youAreHere: 'You are here',
  badgesTitle: 'Badges',
  badgesCount: (n, total) => n + ' of ' + total,
  badgeLocked: 'Locked',
  badgeEarned: 'Earned',
  badgesEarlier: 'From earlier trackers',

  // Settings
  settingsTitle: 'Settings',
  setReasons: 'Why I am quitting',
  setReasonsHint: 'Shown when a craving hits and after a relapse.',
  setReasonsSuggest: 'Tap to add',
  setReasonPlaceholder: 'Or write your own',
  setReasonEdit: 'Edit reason',
  setReasonDelete: 'Delete reason',
  setReasonInput: 'Reason',
  setReasonsFull: 'That is the most reasons the list can hold.',
  setMinutes: 'Time it used to take',
  setMinutesHint: 'Minutes a day. Used for the time reclaimed counter.',
  setMinutesUnit: 'min a day',
  setMinutesLess: 'Five minutes less',
  setMinutesMore: 'Five minutes more',
  setMinutesInput: 'Minutes per day',
  setStreak: 'Streak',
  setStart: 'Clean since',
  setStartHint: 'Correct the start of the current streak.',
  setStartSaved: 'Start updated.',
  setStartInvalid: 'Pick a date and time.',
  setUndo: 'Undo last relapse',
  setUndoDetail: (when) => 'Logged ' + when + '. Restores the streak it ended.',
  setBackup: 'Backup',
  setBackupHint: 'Everything stays on this phone. Export a backup file now and then.',
  setExport: 'Export backup',
  setImport: 'Import backup',
  setTracker: 'Tracker',
  setTracking: 'Tracking',
  setSwitch: 'Switch what I am quitting',
  setErase: 'Erase everything',
  version: (v) => 'Drop ' + v,

  // Export
  exportTitle: 'Export backup',
  exportBody: 'A small file with your tracker, history, badges and reasons. Keep it somewhere safe, like Files or iCloud Drive.',
  exportSave: 'Save file',
  exportShare: 'Share',
  exportShow: 'Show as text',
  exportTextLabel: 'Backup text',
  exportSaved: 'Backup file saved.',
  exportFailed: 'Could not save a file here. Use Show as text, then copy it.',
  copyFailed: 'Could not copy. Select the text and copy it by hand.',

  // Import
  importTitle: 'Import backup',
  importBody: 'Choose a Drop backup file, or paste the backup text.',
  importFile: 'Choose file',
  importPasteLabel: 'Backup text',
  importPastePlaceholder: 'Paste backup text here',
  importCheck: 'Check backup',
  importReading: 'Could not read that file.',
  importOk: 'This backup is valid.',
  importSummary: (name, relapses, badges) =>
    name + ', ' + plural(relapses, 'relapse', 'relapses') + ', ' + plural(badges, 'badge', 'badges'),
  importSummaryEmpty: 'It contains no active tracker.',
  importReplace: 'Replace my data',
  importConfirmTitle: 'Replace everything on this phone?',
  importConfirmBody: 'Your current tracker and history are overwritten by the backup. This cannot be undone.',
  importConfirm: 'Replace',
  importDone: 'Backup restored.',

  // Switch / erase
  switchConfirmTitle: (from, to) => 'Stop tracking ' + from + ' and start ' + to + '?',
  switchConfirmBody: 'The current tracker is archived with its history. The new one starts fresh.',
  switchConfirm: 'Switch',
  switchDone: (name) => 'Now tracking ' + name + '.',
  eraseTitle: 'Erase everything?',
  eraseBody: 'Your tracker, history, badges and reasons are deleted from this phone.',
  eraseNext: 'Continue',
  eraseTitle2: 'This cannot be undone.',
  eraseBody2: 'There is no copy anywhere else unless you exported a backup.',
  eraseConfirm: 'Erase everything',
  erased: 'Everything erased.',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n) => (n < 10 ? '0' + n : '' + n);

export const monthTitle = (year, month) => MONTHS[month - 1] + ' ' + year;

/** Compact duration for streak figures: "12d 4h", "4h 12m", "12m". */
export function fmtDur(ms) {
  ms = Math.max(0, ms || 0);
  const d = Math.floor(ms / DAY);
  const hr = Math.floor((ms % DAY) / HOUR);
  const m = Math.floor((ms % HOUR) / MINUTE);
  if (d >= 30) return d + 'd';
  if (d >= 1) return hr ? d + 'd ' + hr + 'h' : d + 'd';
  if (hr >= 1) return m ? hr + 'h ' + m + 'm' : hr + 'h';
  return m + 'm';
}

/** Reclaimed time from whole minutes: "45 min", "7.5 h", "3.2 days". */
export function fmtReclaimed(minutes) {
  minutes = Math.max(0, minutes || 0);
  if (minutes < 60) return minutes + ' min';
  const hours = minutes / 60;
  if (hours < 48) return (hours < 10 ? hours.toFixed(1) : String(Math.round(hours))) + ' h';
  const days = hours / 24;
  return (days < 100 ? days.toFixed(1) : String(Math.round(days))) + ' days';
}

/** Time left to a milestone: "3 days", "5 hours", "12 min". */
export function fmtRemaining(ms) {
  if (ms >= DAY) return plural(Math.ceil(ms / DAY), 'day', 'days');
  if (ms >= HOUR) return plural(Math.ceil(ms / HOUR), 'hour', 'hours');
  return Math.max(1, Math.ceil(ms / MINUTE)) + ' min';
}

/** Health timeline offsets: "1 hour", "3 days", "2 weeks", "3 months", "1 year". */
export function fmtAfter(hours) {
  if (hours < 24) return plural(hours, 'hour', 'hours');
  const days = Math.round(hours / 24);
  if (days >= 365) return plural(Math.round(days / 365), 'year', 'years');
  if (days >= 30 && days % 30 === 0) return plural(days / 30, 'month', 'months');
  if (days >= 7 && days % 7 === 0) return plural(days / 7, 'week', 'weeks');
  return plural(days, 'day', 'days');
}

/** "Dec 19, 16:02" in local time. */
export function fmtDateTime(ms) {
  const d = new Date(ms);
  return MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getDate() + ', ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** "Dec 19, 2026" in local time. */
export function fmtDate(ms) {
  const d = new Date(ms);
  return MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getDate() + ', ' + d.getFullYear();
}

/** ms -> value for <input type="datetime-local"> (local time, minute precision). */
export function toLocalInput(ms) {
  const d = new Date(ms);
  return (
    d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  );
}

/** datetime-local value -> ms (NaN when empty or invalid). */
export function fromLocalInput(value) {
  if (!value) return NaN;
  return new Date(value).getTime();
}

export const hms = (p) => pad2(p.hours) + ':' + pad2(p.minutes) + ':' + pad2(p.seconds);

// Settings: reasons, minutes per day, streak corrections, backup, switch, erase.
import * as S from '../store.js';
import { REASON_SUGGESTIONS, DISCLAIMER, iconFor } from '../data.js';
import { haptic } from '../fx.js';
import { ctx } from './ctx.js';
import { h, icon, rawIcon, openLayer, openSheet, confirmDialog, toast, messageSlot } from './dom.js';
import { T, APP_VERSION, fmtDateTime, toLocalInput, fromLocalInput } from './strings.js';
import { buildPicker } from './picker.js';

const rerender = () => {
  const root = document.querySelector('[data-view="settings"] .page');
  if (root) renderSettings(root);
};

function section(title, hint, ...content) {
  return h('section', { class: 'card' }, h('h2', { class: 'card-title', text: title }), hint && h('p', { class: 'hint', text: hint }), content);
}

function rowButton(iconName, label, onclick, detail) {
  return h(
    'button',
    { type: 'button', class: 'row-btn', onclick },
    icon(iconName, 'row-icon'),
    h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: label }), detail && h('span', { class: 'row-detail', text: detail })),
    icon('chevron', 'row-chev')
  );
}

// ---------------------------------------------------------------- reasons

function reasonsSection(t) {
  const msg = messageSlot();
  const apply = (list) => {
    try {
      S.setReasons(ctx.state, list);
      rerender();
    } catch (e) {
      msg.set(e.message);
    }
  };
  const add = (text) => {
    if (!text.trim()) return;
    if (t.reasons.length >= S.LIMITS.reasons) return msg.set(T.setReasonsFull);
    haptic('tick');
    apply([...t.reasons, text]);
  };

  const list = h(
    'ul',
    { class: 'reasons' },
    t.reasons.map((reason, i) => {
      const li = h('li', { class: 'reason' });
      const view = () =>
        li.replaceChildren(
          h('span', { class: 'reason-text', text: reason }),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': T.setReasonEdit, onclick: edit }, icon('edit')),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': T.setReasonDelete, onclick: () => apply(t.reasons.filter((_, n) => n !== i)) }, icon('trash'))
        );
      const edit = () => {
        const input = h('input', { class: 'field', type: 'text', value: reason, maxlength: S.LIMITS.reasonLength, 'aria-label': T.setReasonInput, enterkeyhint: 'done' });
        const saveEdit = () => {
          const next = t.reasons.slice();
          next[i] = input.value;
          apply(next);
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') saveEdit();
          if (e.key === 'Escape') view();
        });
        li.replaceChildren(input, h('button', { type: 'button', class: 'btn btn-solid btn-small', text: T.save, onclick: saveEdit }));
        input.focus();
      };
      view();
      return li;
    })
  );

  const input = h('input', {
    class: 'field',
    type: 'text',
    maxlength: S.LIMITS.reasonLength,
    placeholder: T.setReasonPlaceholder,
    'aria-label': T.setReasonInput,
    enterkeyhint: 'done',
    autocomplete: 'off',
    onkeydown: (e) => {
      if (e.key === 'Enter') add(input.value);
    },
  });
  const suggestions = REASON_SUGGESTIONS.filter((s) => !t.reasons.includes(s));

  return section(
    T.setReasons,
    T.setReasonsHint,
    t.reasons.length > 0 && list,
    suggestions.length > 0 && [
      h('div', { class: 'label', text: T.setReasonsSuggest }),
      h(
        'div',
        { class: 'chips' },
        suggestions.map((s) => h('button', { type: 'button', class: 'chip chip-add', onclick: () => add(s) }, icon('plus'), h('span', { text: s })))
      ),
    ],
    h('div', { class: 'input-row' }, input, h('button', { type: 'button', class: 'btn btn-solid btn-small', text: T.add, onclick: () => add(input.value) })),
    msg.el
  );
}

// ---------------------------------------------------------------- minutes per day

function minutesSection(t) {
  const msg = messageSlot();
  const input = h('input', {
    class: 'field stepper-input num',
    type: 'number',
    inputmode: 'numeric',
    min: 0,
    max: S.LIMITS.minutesPerDay,
    step: 5,
    value: String(t.minutesPerDay),
    'aria-label': T.setMinutesInput,
    onchange: () => commit(Number(input.value)),
  });
  function commit(v) {
    msg.clear();
    try {
      if (input.value === '' && Number.isNaN(v)) throw new Error(T.setMinutesHint);
      S.setMinutesPerDay(ctx.state, v);
      input.value = String(ctx.state.tracker.minutesPerDay);
      ctx.refresh({ self: false });
    } catch (e) {
      msg.set(e.message);
    }
  }
  const nudge = (d) => {
    haptic('tick');
    const cur = Number(input.value) || 0;
    commit(Math.max(0, Math.min(S.LIMITS.minutesPerDay, Math.round((cur + d) / 5) * 5)));
  };
  return section(
    T.setMinutes,
    T.setMinutesHint,
    h(
      'div',
      { class: 'stepper' },
      h('button', { type: 'button', class: 'icon-btn stepper-btn', 'aria-label': T.setMinutesLess, onclick: () => nudge(-5) }, icon('minus')),
      h('div', { class: 'stepper-mid' }, input, h('span', { class: 'stepper-unit', text: T.setMinutesUnit })),
      h('button', { type: 'button', class: 'icon-btn stepper-btn', 'aria-label': T.setMinutesMore, onclick: () => nudge(5) }, icon('plus'))
    ),
    msg.el
  );
}

// ---------------------------------------------------------------- streak corrections

function streakSection(t) {
  const msg = messageSlot();
  const nowMs = S.now();
  const bounds = S.startBounds(t, nowMs);
  const input = h('input', {
    class: 'field',
    type: 'datetime-local',
    value: toLocalInput(t.startedAt),
    max: toLocalInput(bounds.max),
    'aria-label': T.setStart,
  });
  const saveStart = () => {
    msg.clear();
    let ms = fromLocalInput(input.value);
    if (!Number.isFinite(ms)) return msg.set(T.setStartInvalid);
    // The picker works in whole minutes; do not let that rounding trip the limits.
    const now = S.now();
    const b = S.startBounds(ctx.state.tracker, now);
    if (ms > now && ms - now < S.MINUTE) ms = now;
    if (ms < b.min && b.min - ms < S.MINUTE) ms = b.min;
    if (toLocalInput(ms) === toLocalInput(ctx.state.tracker.startedAt)) ms = ctx.state.tracker.startedAt;
    try {
      S.setStartedAt(ctx.state, ms, now);
      ctx.refresh({ self: false, tree: true });
      msg.set(T.setStartSaved, 'ok');
      setTimeout(() => ctx.checkMilestones(), 500);
    } catch (e) {
      msg.set(e.message);
    }
  };
  const last = S.lastRelapse(t);
  return section(
    T.setStreak,
    T.setStartHint,
    h('label', { class: 'label', text: T.setStart }),
    h('div', { class: 'input-row' }, input, h('button', { type: 'button', class: 'btn btn-solid btn-small', text: T.save, onclick: saveStart })),
    msg.el,
    S.canUndoRelapse(t) && last && rowButton('undo', T.setUndo, () => ctx.undoRelapse(), T.setUndoDetail(fmtDateTime(last.at)))
  );
}

// ---------------------------------------------------------------- export

async function copyText(text, textarea) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the selection method */
  }
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

function openExport() {
  const nowMs = S.now();
  const json = S.exportJSON(ctx.state, nowMs);
  const filename = S.exportFilename(nowMs);
  const msg = messageSlot();

  let file = null;
  try {
    file = new File([json], filename, { type: 'application/json' });
  } catch {
    file = null;
  }
  const canShare = Boolean(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));

  const textarea = h('textarea', { class: 'field code', readOnly: true, rows: 8, 'aria-label': T.exportTextLabel, spellcheck: 'false' });
  textarea.value = json;
  const textWrap = h(
    'div',
    { class: 'export-text', hidden: true },
    textarea,
    h('button', {
      type: 'button',
      class: 'btn btn-solid btn-block',
      text: T.copy,
      onclick: async () => {
        const done = await copyText(json, textarea);
        try {
          window.getSelection().removeAllRanges();
          textarea.blur();
        } catch {
          /* ignore */
        }
        if (done) msg.set(T.copied, 'ok');
        else msg.set(T.copyFailed);
      },
    })
  );

  const saveFile = () => {
    msg.clear();
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = h('a', { href: url, download: filename, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      msg.set(T.exportSaved, 'ok');
    } catch {
      msg.set(T.exportFailed);
      textWrap.hidden = false;
    }
  };
  const shareFile = async () => {
    msg.clear();
    try {
      await navigator.share({ files: [file], title: filename });
    } catch (e) {
      if (!e || e.name !== 'AbortError') {
        msg.set(T.exportFailed);
        textWrap.hidden = false;
      }
    }
  };

  openSheet(
    { title: T.exportTitle },
    h('p', { class: 'hint', text: T.exportBody }),
    h('p', { class: 'filename', text: filename }),
    h(
      'div',
      { class: 'stack' },
      // On an installed iPhone app the share sheet is the dependable route to Files.
      canShare && h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: shareFile }, icon('share'), h('span', { text: T.exportShare })),
      h('button', { type: 'button', class: 'btn btn-block ' + (canShare ? 'btn-solid' : 'btn-primary'), onclick: saveFile }, icon('download'), h('span', { text: T.exportSave })),
      h('button', { type: 'button', class: 'btn btn-quiet btn-block', text: T.exportShow, onclick: () => (textWrap.hidden = !textWrap.hidden) })
    ),
    msg.el,
    textWrap
  );
}

/** Saved data that could not be read at launch, shown as text so it can be copied out. */
export function openUnreadData() {
  const raw = S.corruptCopy();
  if (raw == null) return;
  const msg = messageSlot();
  const textarea = h('textarea', { class: 'field code', readOnly: true, rows: 10, 'aria-label': T.unreadTextLabel, spellcheck: 'false' });
  textarea.value = raw;
  openSheet(
    { title: T.unreadSheetTitle },
    h('p', { class: 'hint', text: T.unreadBody }),
    textarea,
    h('button', {
      type: 'button',
      class: 'btn btn-solid btn-block',
      text: T.copy,
      onclick: async () => {
        const done = await copyText(raw, textarea);
        try {
          window.getSelection().removeAllRanges();
          textarea.blur();
        } catch {
          /* ignore */
        }
        if (done) msg.set(T.copied, 'ok');
        else msg.set(T.copyFailed);
      },
    }),
    msg.el
  );
}

// ---------------------------------------------------------------- import

export function openImport() {
  const msg = messageSlot();
  let sheet = null;
  let pending = null;

  const textarea = h('textarea', {
    class: 'field code',
    rows: 5,
    placeholder: T.importPastePlaceholder,
    'aria-label': T.importPasteLabel,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    oninput: () => reset(),
  });
  const fileInput = h('input', {
    type: 'file',
    class: 'sr-only',
    accept: '.json,application/json,text/plain',
    'aria-label': T.importFile,
    onchange: async () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      reset();
      try {
        if (f.size > S.LIMITS.importBytes) throw new Error('too large');
        textarea.value = await f.text();
        check();
      } catch {
        msg.set(T.importReading);
      }
      fileInput.value = '';
    },
  });

  const summary = h('div', { class: 'import-ok', hidden: true });
  const checkBtn = h('button', { type: 'button', class: 'btn btn-solid btn-block', text: T.importCheck, onclick: () => check() });

  function reset() {
    pending = null;
    summary.hidden = true;
    checkBtn.hidden = false;
    msg.clear();
  }

  function check() {
    reset();
    try {
      pending = S.importJSON(textarea.value); // validated copy; nothing is saved yet
    } catch (e) {
      return msg.set(e.message);
    }
    const tr = pending.tracker;
    summary.replaceChildren(
      h('p', { class: 'import-ok-title' }, icon('check'), h('span', { text: T.importOk })),
      h('p', { class: 'import-ok-text', text: tr ? T.importSummary(tr.name, tr.relapses.length, tr.badges.length) : T.importSummaryEmpty }),
      h('button', { type: 'button', class: 'btn btn-primary btn-block', text: T.importReplace, onclick: replace })
    );
    summary.hidden = false;
    checkBtn.hidden = true;
  }

  async function replace() {
    if (!pending) return;
    const ok = await confirmDialog({ title: T.importConfirmTitle, body: T.importConfirmBody, confirm: T.importConfirm });
    if (!ok || !pending) return;
    const next = pending;
    pending = null;
    sheet.close();
    ctx.replaceState(next);
    toast(T.importDone);
  }

  sheet = openSheet(
    { title: T.importTitle },
    h('p', { class: 'hint', text: T.importBody }),
    h('label', { class: 'btn btn-solid btn-block file-btn' }, icon('upload'), h('span', { text: T.importFile }), fileInput),
    textarea,
    msg.el,
    checkBtn,
    summary
  );
}

// ---------------------------------------------------------------- switch / erase

function openSwitch() {
  let layer = null;
  const picker = buildPicker({
    mode: 'switch',
    onCancel: () => layer.close(),
    onSubmit: async (opts) => {
      const from = ctx.state.tracker.name;
      // Validate first so an error shows in the picker, not after the confirm.
      const draft = S.createTracker(opts);
      const ok = await confirmDialog({ title: T.switchConfirmTitle(from, draft.name), body: T.switchConfirmBody, confirm: T.switchConfirm });
      if (!ok) return;
      S.switchAddiction(ctx.state, opts);
      layer.close();
      ctx.trackerChanged();
      toast(T.switchDone(ctx.state.tracker.name));
    },
  });
  layer = openLayer(h('div', { class: 'full' }, picker), { dismiss: () => layer.close(), label: T.pickSwitchTitle });
}

async function eraseEverything() {
  if (!(await confirmDialog({ title: T.eraseTitle, body: T.eraseBody, confirm: T.eraseNext }))) return;
  if (!(await confirmDialog({ title: T.eraseTitle2, body: T.eraseBody2, confirm: T.eraseConfirm }))) return;
  ctx.replaceState(S.eraseAll());
  toast(T.erased);
}

// ---------------------------------------------------------------- view

export function renderSettings(root) {
  const t = ctx.state.tracker;
  if (!t) return root.replaceChildren();
  const scroller = root.closest('.scroller');
  const top = scroller ? scroller.scrollTop : 0;
  root.replaceChildren(
    h('header', { class: 'page-head' }, h('h1', { class: 'page-title', text: T.settingsTitle })),
    reasonsSection(t),
    minutesSection(t),
    streakSection(t),
    section(T.setBackup, T.setBackupHint, rowButton('download', T.setExport, openExport), rowButton('upload', T.setImport, openImport)),
    section(
      T.setTracker,
      null,
      h('div', { class: 'tracking' }, rawIcon(iconFor(t.addictionId), 'tracking-icon'), h('span', { class: 'tracking-label', text: T.setTracking }), h('span', { class: 'tracking-name', text: t.name })),
      rowButton('swap', T.setSwitch, openSwitch),
      rowButton('trash', T.setErase, eraseEverything)
    ),
    h('footer', { class: 'page-foot' }, h('p', { class: 'disclaimer', text: DISCLAIMER }), h('p', { class: 'version num', text: T.version(APP_VERSION) }))
  );
  if (scroller) scroller.scrollTop = top;
}

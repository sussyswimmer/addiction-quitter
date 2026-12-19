// DOM helpers, icons, and the overlay primitives (layers, sheets, dialogs, toasts).
import { prefersReducedMotion } from '../fx.js';
import { T } from './strings.js';

const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'tabIndex', 'readOnly', 'inert']);

/**
 * Tiny element factory. `text` uses textContent. `icon` takes a TRUSTED static SVG
 * string (from ICONS or data.js) and is the only innerHTML path in the app.
 */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'icon') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (PROPS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid);
  }
  return el;
}

const svg = (inner) =>
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';

export const ICONS = {
  home: svg('<path d="M12 21v-8"/><path d="M12 13c-3.6 0-6-2.3-6-6 3.6 0 6 2.300 6 6z"/><path d="M12 10.500c0-3 2-5 5.500-5 0 3-2 5-5.500 5z"/><path d="M7 21h10"/>'),
  stats: svg('<path d="M5 20v-6"/><path d="M12 20V5"/><path d="M19 20v-9"/>'),
  journey: svg('<circle cx="6" cy="18.500" r="2"/><circle cx="18" cy="5.500" r="2"/><path d="M8 18.500h6.500a3.500 3.500 0 0 0 0-7h-5a3.500 3.500 0 0 1 0-7H16"/>'),
  settings: svg('<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h2"/><path d="M10 17h10"/><circle cx="8" cy="17" r="2"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  trash: svg('<path d="M4.500 7h15"/><path d="M9.500 7V4.500h5V7"/><path d="M6.500 7l.8 12a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12"/>'),
  edit: svg('<path d="M4 20l1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19l-4 1z"/><path d="M14.500 6.500l3 3"/>'),
  breath: svg('<path d="M3 9h9.500a2.500 2.500 0 1 0-2.500-2.500"/><path d="M3 13h15a2.500 2.500 0 1 1-2.500 2.500"/><path d="M3 17h7"/>'),
  lock: svg('<rect x="5.500" y="10.500" width="13" height="9.500" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>'),
  undo: svg('<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.500 5.500 0 0 1 0 11h-3"/>'),
  download: svg('<path d="M12 4v11"/><path d="M7.500 11l4.500 4.500L16.500 11"/><path d="M5 19.500h14"/>'),
  upload: svg('<path d="M12 15.500V4.500"/><path d="M7.500 9L12 4.500 16.500 9"/><path d="M5 19.500h14"/>'),
  share: svg('<path d="M12 14.500V3.500"/><path d="M8 7l4-3.500L16 7"/><path d="M7 10.500H6A1.500 1.500 0 0 0 4.500 12v7A1.500 1.500 0 0 0 6 20.500h12a1.500 1.500 0 0 0 1.500-1.500v-7a1.500 1.500 0 0 0-1.500-1.500h-1"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500"/><path d="M12 7.600h.01"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.200 2"/>'),
  swap: svg('<path d="M4 8h14"/><path d="M14.500 4.500L18 8l-3.500 3.500"/><path d="M20 16H6"/><path d="M9.500 12.500L6 16l3.500 3.500"/>'),
  chevron: svg('<path d="M9 5.500l6.500 6.500L9 18.500"/>'),
};

export const icon = (name, cls = '') => h('span', { class: 'ic ' + cls, icon: ICONS[name] });
export const rawIcon = (svgString, cls = '') => h('span', { class: 'ic ' + cls, icon: svgString });

export const reduced = () => prefersReducedMotion();

/** Radio-like chip group. Tapping the selected chip clears it. onPick(id|null). */
export function chipGroup(items, selected, onPick, label) {
  const wrap = h('div', { class: 'chips', role: 'group', 'aria-label': label });
  const paint = () => {
    for (const b of wrap.children) b.setAttribute('aria-pressed', String(b.dataset.id === selected));
  };
  for (const it of items) {
    const b = h('button', {
      type: 'button',
      class: 'chip',
      text: it.label,
      onclick: () => {
        selected = selected === it.id ? null : it.id;
        paint();
        onPick(selected);
      },
    });
    b.dataset.id = it.id;
    wrap.append(b);
  }
  paint();
  return wrap;
}

// ---------------------------------------------------------------- layers

const root = () => document.getElementById('layers');
const stack = [];
let idleCb = null;

export const layersOpen = () => stack.length;
/** Called (after the close animation) whenever the last layer has gone. */
export function onLayersIdle(fn) {
  idleCb = fn;
}

function syncInert() {
  const shell = document.getElementById('shell');
  if (shell) shell.inert = stack.length > 0;
  stack.forEach((l, i) => (l.el.inert = i !== stack.length - 1));
}

/**
 * Show a modal layer. Returns { el, close() }. `dismiss` is called for Escape.
 * The element gets class "open" on the next frame so CSS transitions run.
 */
export function openLayer(el, { dismiss = null, label = '', onClosed = null } = {}) {
  const prevFocus = document.activeElement;
  el.classList.add('layer');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  if (label) el.setAttribute('aria-label', label);
  el.tabIndex = -1;
  const entry = { el, dismiss, closed: false };
  stack.push(entry);
  root().append(el);
  syncInert();
  void el.offsetWidth; // commit the closed state so the transition runs
  el.classList.add('open');
  const target = el.querySelector('[data-autofocus]') || el;
  try {
    target.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }

  function close() {
    if (entry.closed) return;
    entry.closed = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    syncInert();
    el.classList.remove('open');
    el.classList.add('closing');
    el.inert = true;
    setTimeout(
      () => {
        el.remove();
        if (onClosed) onClosed();
        if (!stack.length && idleCb) idleCb();
      },
      reduced() ? 0 : 340
    );
    if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
      try {
        prevFocus.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }
  entry.close = close;
  return { el, close };
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !stack.length) return;
  const top = stack[stack.length - 1];
  if (top.dismiss) {
    e.preventDefault();
    top.dismiss();
  }
});

/** Bottom sheet. Returns { el, body, close(), setTitle() }. */
export function openSheet({ title, dismissable = true, onClosed = null } = {}, ...content) {
  const body = h('div', { class: 'sheet-body' }, content);
  const titleEl = h('h2', { class: 'sheet-title', text: title || '' });
  let api = null;
  const dismiss = () => api && api.close();
  const el = h(
    'div',
    { class: 'sheet-layer' },
    h('div', { class: 'backdrop', onclick: dismissable ? dismiss : null }),
    h(
      'div',
      { class: 'sheet' },
      h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        titleEl,
        dismissable &&
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': T.close, onclick: dismiss }, icon('close'))
      ),
      body
    )
  );
  api = openLayer(el, { dismiss: dismissable ? dismiss : null, label: title, onClosed });
  return { el, body, close: api.close, setTitle: (t) => (titleEl.textContent = t) };
}

/** Centered confirm dialog. Resolves true (confirm) or false (cancel / Escape). */
export function confirmDialog({ title, body, confirm, cancel = T.cancel }) {
  return new Promise((resolve) => {
    let api = null;
    let answered = false;
    const answer = (v) => {
      if (answered) return;
      answered = true;
      api.close();
      resolve(v);
    };
    const el = h(
      'div',
      { class: 'dialog-layer' },
      h('div', { class: 'backdrop', onclick: () => answer(false) }),
      h(
        'div',
        { class: 'dialog' },
        h('h2', { class: 'dialog-title', text: title }),
        body && h('p', { class: 'dialog-body', text: body }),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { type: 'button', class: 'btn btn-quiet', text: cancel, onclick: () => answer(false) }),
          h('button', { type: 'button', class: 'btn btn-solid', text: confirm, 'data-confirm': true, onclick: () => answer(true) })
        )
      )
    );
    api = openLayer(el, { dismiss: () => answer(false), label: title });
  });
}

// ---------------------------------------------------------------- toast

let toastTimer = 0;
let toastEl = null;

export function hideToast() {
  clearTimeout(toastTimer);
  if (!toastEl) return;
  const el = toastEl;
  toastEl = null;
  el.classList.remove('open');
  setTimeout(() => el.remove(), reduced() ? 0 : 300);
}

/** One toast at a time. action = { label, fn }. */
export function toast(text, { action = null, ms = 3600 } = {}) {
  hideToast();
  const el = h(
    'div',
    { class: 'toast', role: 'status' },
    h('span', { class: 'toast-text', text }),
    action &&
      h('button', {
        type: 'button',
        class: 'toast-action',
        text: action.label,
        onclick: () => {
          hideToast();
          action.fn();
        },
      })
  );
  document.getElementById('toasts').append(el);
  void el.offsetWidth;
  el.classList.add('open');
  toastEl = el;
  toastTimer = setTimeout(hideToast, ms);
}

/** Inline message slot for forms: msg.set('text', 'error'|'ok'), msg.clear(). */
export function messageSlot() {
  const el = h('p', { class: 'msg', role: 'alert', hidden: true });
  return {
    el,
    set(text, kind = 'error') {
      el.textContent = text;
      el.dataset.kind = kind;
      el.hidden = false;
    },
    clear() {
      el.hidden = true;
      el.textContent = '';
    },
  };
}

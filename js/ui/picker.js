// "Pick and go": choose what to quit and when the streak started.
// Used for first-time onboarding and for switching addiction.
import * as S from '../store.js';
import { PRESETS, CUSTOM_ID, CUSTOM_ICON, getPreset } from '../data.js';
import { haptic } from '../fx.js';
import { h, icon, rawIcon, messageSlot } from './dom.js';
import { T, toLocalInput, fromLocalInput } from './strings.js';

/**
 * @param {{mode:'first'|'switch', onSubmit:(opts:object)=>void|Promise<void>, onCancel?:()=>void, onRestore?:()=>void, onShowUnread?:()=>void}} cfg
 * onShowUnread is passed only when saved data exists that could not be read.
 * onSubmit receives { addictionId, name?, startedAt? } and may throw an Error whose
 * message is shown inline.
 */
export function buildPicker({ mode, onSubmit, onCancel, onRestore, onShowUnread }) {
  let selected = null;
  let when = 'now';
  const msg = messageSlot();

  const nameInput = h('input', {
    class: 'field',
    type: 'text',
    maxlength: S.LIMITS.nameLength,
    placeholder: T.pickCustomPlaceholder,
    'aria-label': T.pickCustomLabel,
    autocomplete: 'off',
    autocapitalize: 'sentences',
    enterkeyhint: 'done',
    oninput: () => sync(),
    onkeydown: (e) => {
      if (e.key === 'Enter') nameInput.blur();
    },
  });
  const customRow = h('div', { class: 'picker-custom', hidden: true }, h('label', { class: 'label', text: T.pickCustomLabel }), nameInput);

  const tiles = [];
  const tile = (id, label, svg) => {
    const b = h(
      'button',
      { type: 'button', class: 'tile', 'aria-pressed': 'false', onclick: () => choose(id) },
      rawIcon(svg, 'tile-icon'),
      h('span', { class: 'tile-label', text: label })
    );
    b.dataset.id = id;
    tiles.push(b);
    return b;
  };
  const grid = h(
    'div',
    { class: 'tile-grid', role: 'group', 'aria-label': T.pickTitle },
    PRESETS.map((p) => tile(p.id, p.short, p.icon)),
    tile(CUSTOM_ID, T.pickCustom, CUSTOM_ICON)
  );

  const note = h('p', { class: 'note', hidden: true });

  const dateInput = h('input', {
    class: 'field',
    type: 'datetime-local',
    'aria-label': T.pickWhen,
    oninput: () => sync(),
  });
  const dateRow = h('div', { class: 'picker-date', hidden: true }, dateInput);

  const segBtn = (id, label) => {
    const b = h('button', { type: 'button', class: 'seg-btn', text: label, 'aria-pressed': String(id === when), onclick: () => setWhen(id) });
    b.dataset.id = id;
    return b;
  };
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': T.pickSince }, segBtn('now', T.pickNow), segBtn('earlier', T.pickEarlier));

  const startBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    text: mode === 'switch' ? T.pickStartSwitch : T.pickStart,
    disabled: true,
    onclick: submit,
  });

  function choose(id) {
    selected = id;
    haptic('tick');
    for (const b of tiles) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    const isCustom = id === CUSTOM_ID;
    customRow.hidden = !isCustom;
    const preset = getPreset(id);
    // Safety note (alcohol): shown before starting, not only later in the timeline.
    note.hidden = !(preset && preset.note && id === 'alcohol');
    note.textContent = preset && preset.note ? preset.note : '';
    msg.clear();
    sync();
    if (isCustom) {
      customRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
      nameInput.focus({ preventScroll: true });
    }
  }

  function setWhen(id) {
    when = id;
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    dateRow.hidden = id !== 'earlier';
    if (id === 'earlier') {
      const now = S.now();
      dateInput.max = toLocalInput(now);
      if (!dateInput.value) dateInput.value = toLocalInput(now);
    }
    msg.clear();
    sync();
  }

  function sync() {
    const okName = selected !== CUSTOM_ID || nameInput.value.trim().length > 0;
    startBtn.disabled = !(selected && okName);
  }

  async function submit() {
    msg.clear();
    if (!selected) return msg.set(T.pickNeedChoice);
    const opts = { addictionId: selected };
    if (selected === CUSTOM_ID) opts.name = nameInput.value;
    if (when === 'earlier') {
      let ms = fromLocalInput(dateInput.value);
      if (!Number.isFinite(ms)) return msg.set(T.pickNeedDate);
      // The picker has minute precision: "this minute" means now, not the future.
      const now = S.now();
      if (ms > now && ms - now < S.MINUTE) ms = now;
      opts.startedAt = ms;
    }
    try {
      await onSubmit(opts);
    } catch (e) {
      msg.set(e && e.message ? e.message : String(e));
    }
  }

  const head =
    mode === 'switch'
      ? h(
          'header',
          { class: 'picker-head' },
          h('button', { type: 'button', class: 'icon-btn picker-close', 'aria-label': T.cancel, onclick: onCancel }, icon('close')),
          h('h1', { class: 'picker-title', text: T.pickSwitchTitle }),
          h('p', { class: 'picker-sub', text: T.pickSwitchSub })
        )
      : h(
          'header',
          { class: 'picker-head' },
          h('div', { class: 'brand' }, h('img', { class: 'brand-mark', src: './icons/icon.svg', alt: '', width: 40, height: 40 }), h('span', { class: 'brand-name', text: T.appName })),
          h('p', { class: 'picker-sub', text: T.tagline }),
          h('h1', { class: 'picker-title', text: T.pickTitle })
        );

  return h(
    'div',
    { class: 'picker picker-' + mode },
    h(
      'div',
      { class: 'picker-scroll scroller' },
      head,
      onShowUnread &&
        h(
          'div',
          { class: 'picker-unread' },
          h('p', { class: 'note', text: T.unreadTitle }),
          h('button', { type: 'button', class: 'btn btn-solid btn-block', text: T.unreadShow, onclick: onShowUnread })
        ),
      grid,
      customRow,
      onRestore && h('button', { type: 'button', class: 'btn btn-quiet btn-block picker-restore', text: T.pickRestore, onclick: onRestore })
    ),
    h(
      'div',
      { class: 'picker-foot' },
      note,
      h('div', { class: 'picker-when' }, h('span', { class: 'label', text: T.pickSince }), seg),
      dateRow,
      msg.el,
      startBtn
    )
  );
}

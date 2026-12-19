// fx.js — particle effects and shared motion helpers for Drop.
// No dependencies, no network. Animation timing uses performance.now() only
// (visual time, not app time — app logic must use now() from store.js).

export const ACCENT = '#3DFFA2';
export const OFF_WHITE = '#F2F1EC';
export const MUTED_RED = '#C8504A';

// ---------------------------------------------------------------------------
// Easing / math helpers
// ---------------------------------------------------------------------------

export const clamp = (v, min = 0, max = 1) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  // Overshoots slightly past 1, then settles.
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

// CSS timing functions matching the JS feel, for transitions written in CSS/JS.
export const CSS_EASE = {
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  springSoft: 'cubic-bezier(0.3, 1.25, 0.5, 1)',
};

/**
 * Closed-form damped spring, normalised: spring(0) = 0, settles at 1.
 * t is progress 0..1 over the animation's duration.
 * bounce 0 = no overshoot, ~0.3 = lively, 0.6 = very bouncy.
 */
export function spring(t, bounce = 0.3) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const zeta = clamp(1 - bounce, 0.05, 1);
  const w0 = 14; // tuned so the motion is settled by t = 1
  if (zeta >= 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
}

let reducedQuery = null;
export function prefersReducedMotion() {
  if (typeof matchMedia !== 'function') return false;
  if (!reducedQuery) reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  return reducedQuery.matches;
}

/**
 * Generic tween. onUpdate(value, progress) is called every frame.
 * Returns { promise, cancel() }. Under reduced motion it jumps to the end.
 */
export function tween({ from = 0, to = 1, ms = 400, easing = ease.outCubic, onUpdate, respectReducedMotion = true }) {
  let raf = 0;
  let done = false;
  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  const finish = (completed) => {
    if (done) return;
    done = true;
    if (raf) cancelAnimationFrame(raf);
    resolveFn(completed);
  };
  if (ms <= 0 || (respectReducedMotion && prefersReducedMotion())) {
    if (onUpdate) onUpdate(to, 1);
    finish(true);
    return { promise, cancel: () => {} };
  }
  let start = 0;
  const step = (ts) => {
    if (done) return;
    if (!start) start = ts;
    const p = clamp((ts - start) / ms);
    if (onUpdate) onUpdate(from + (to - from) * easing(p), p);
    if (p >= 1) finish(true);
    else raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return { promise, cancel: () => finish(false) };
}

const numberAnims = new WeakMap();

/**
 * Count an element's text from `from` to `to`.
 * opts: { format(value) -> string, easing, decimals }.
 * Starting a new animation on the same element cancels the previous one.
 * Returns a Promise that resolves when the final value is shown.
 */
export function animateNumber(el, from, to, ms = 600, opts = {}) {
  const decimals = opts.decimals || 0;
  const format = opts.format || ((v) => (decimals ? v.toFixed(decimals) : String(Math.round(v))));
  const prev = numberAnims.get(el);
  if (prev) prev.cancel();
  let last = null;
  const write = (v) => {
    const s = format(v);
    if (s !== last) {
      last = s;
      el.textContent = s;
    }
  };
  const t = tween({ from, to, ms, easing: opts.easing || ease.outExpo, onUpdate: write });
  numberAnims.set(el, t);
  return t.promise.then((completed) => {
    if (completed) write(to);
    if (numberAnims.get(el) === t) numberAnims.delete(el);
  });
}

// ---------------------------------------------------------------------------
// Haptics
// ---------------------------------------------------------------------------

const HAPTIC_PATTERNS = {
  tick: 4,
  tap: 8,
  light: 10,
  medium: 18,
  heavy: 36,
  success: [12, 70, 24],
  warning: [24, 50, 24],
  relapse: [50, 40, 110],
  milestone: [14, 60, 14, 60, 40],
};

let iosSwitchLabel = null;

/**
 * Best-effort haptic feedback. Uses navigator.vibrate where it exists
 * (Android). iOS Safari has no Vibration API; there we toggle a hidden
 * <input type="checkbox" switch>, which gives a light system tick on
 * iOS 17.4+ when called inside a user gesture. Otherwise a silent no-op.
 * Never throws.
 */
export function haptic(kind = 'tap') {
  try {
    const pattern = HAPTIC_PATTERNS[kind] ?? HAPTIC_PATTERNS.tap;
    // Browsers block (and log an error for) vibration before the first user gesture,
    // e.g. a milestone celebrated right after launch.
    if (typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
      return true;
    }
    if (typeof document === 'undefined') return false;
    if (!iosSwitchLabel) {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
      iosSwitchLabel = label;
    }
    iosSwitchLabel.click();
    return false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Particle system
// ---------------------------------------------------------------------------

const MAX = 520;
const KIND_EMBER = 0;
const KIND_LEAF = 1;
const COL_ACCENT = 0;
const COL_WHITE = 1;
const COL_RED = 2;
const FILLS = [ACCENT, OFF_WHITE, MUTED_RED];
const TAU = Math.PI * 2;

const INTENSITY_NAMES = { low: 0.6, medium: 1, high: 1.4 };

function makeGlowSprite(rgb) {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, `rgba(${rgb},0.95)`);
  grad.addColorStop(0.35, `rgba(${rgb},0.28)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

function colorIndex(name) {
  if (name === 'white') return COL_WHITE;
  if (name === 'red') return COL_RED;
  return COL_ACCENT;
}

/**
 * createFx(canvas) — one particle layer on a canvas the caller positions
 * (normally position:fixed; inset:0; pointer-events:none).
 * Coordinates are CSS pixels relative to the canvas' top-left corner.
 */
export function createFx(canvas) {
  const ctx = canvas.getContext('2d');

  // Struct-of-arrays pool: nothing is allocated after this point.
  const px = new Float32Array(MAX);
  const py = new Float32Array(MAX);
  const vx = new Float32Array(MAX);
  const vy = new Float32Array(MAX);
  const life = new Float32Array(MAX);
  const maxLife = new Float32Array(MAX);
  const size = new Float32Array(MAX);
  const rot = new Float32Array(MAX);
  const vr = new Float32Array(MAX);
  const phase = new Float32Array(MAX);
  const wob = new Float32Array(MAX);
  const grav = new Float32Array(MAX);
  const drag = new Float32Array(MAX);
  const kind = new Uint8Array(MAX);
  const col = new Uint8Array(MAX);
  let count = 0;

  const sprites = [makeGlowSprite('61,255,162'), makeGlowSprite('242,241,236'), makeGlowSprite('200,80,74')];

  // Unit leaf, pointing up, roughly 1 x 2.
  const leafPath = new Path2D();
  leafPath.moveTo(0, -1);
  leafPath.bezierCurveTo(0.62, -0.45, 0.62, 0.45, 0, 1);
  leafPath.bezierCurveTo(-0.62, 0.45, -0.62, -0.45, 0, -1);
  leafPath.closePath();

  let w = 0;
  let h = 0;
  let dpr = 1;
  let raf = 0;
  let lastTs = 0;
  let clock = 0; // seconds of fx time; does not advance while hidden
  let destroyed = false;

  // Celebration emitter state.
  let emitUntil = -1;
  let emitRate = 0;
  let emitAcc = 0;
  let emitStill = false;
  let glowStart = -1;
  let glowDur = 1.4;
  let glowPeak = 0;
  const waiters = [];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    w = rect.width || canvas.clientWidth || window.innerWidth;
    h = rect.height || canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(w * dpr));
    const ch = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
  }

  function spawn(x, y, velX, velY, lifeS, sizePx, k, c, g, d, wobble) {
    if (count >= MAX) return;
    const i = count++;
    px[i] = x;
    py[i] = y;
    vx[i] = velX;
    vy[i] = velY;
    life[i] = 0;
    maxLife[i] = lifeS;
    size[i] = sizePx;
    rot[i] = Math.random() * TAU;
    vr[i] = (Math.random() - 0.5) * 7;
    phase[i] = Math.random() * TAU;
    wob[i] = wobble;
    grav[i] = g;
    drag[i] = d;
    kind[i] = k;
    col[i] = c;
  }

  function kill(i) {
    const j = --count;
    if (i === j) return;
    px[i] = px[j];
    py[i] = py[j];
    vx[i] = vx[j];
    vy[i] = vy[j];
    life[i] = life[j];
    maxLife[i] = maxLife[j];
    size[i] = size[j];
    rot[i] = rot[j];
    vr[i] = vr[j];
    phase[i] = phase[j];
    wob[i] = wob[j];
    grav[i] = grav[j];
    drag[i] = drag[j];
    kind[i] = kind[j];
    col[i] = col[j];
  }

  function emitEmber() {
    const x = Math.random() * w;
    const leaf = Math.random() < 0.22;
    const c = Math.random() < 0.72 ? COL_ACCENT : COL_WHITE;
    if (emitStill) {
      spawn(x, Math.random() * h, 0, 0, 1.2 + Math.random() * 0.6, 1.5 + Math.random() * 2.5, KIND_EMBER, c, 0, 0, 0);
      return;
    }
    if (leaf) {
      spawn(x, h + 12, (Math.random() - 0.5) * 60, -(h * 0.5 + Math.random() * h * 0.5), 1.5 + Math.random() * 0.8, 4 + Math.random() * 4, KIND_LEAF, c, 120, 0.9, 26);
    } else {
      spawn(x, h + 8, (Math.random() - 0.5) * 36, -(h * 0.45 + Math.random() * h * 0.6), 1.3 + Math.random() * 1.0, 1.4 + Math.random() * 2.8, KIND_EMBER, c, -20, 0.55, 18);
    }
  }

  function update(dt) {
    clock += dt;
    if (clock < emitUntil) {
      emitAcc += emitRate * dt;
      while (emitAcc >= 1) {
        emitAcc -= 1;
        emitEmber();
      }
    }
    for (let i = count - 1; i >= 0; i--) {
      life[i] += dt;
      if (life[i] >= maxLife[i]) {
        kill(i);
        continue;
      }
      const d = 1 - drag[i] * dt;
      vx[i] *= d;
      vy[i] = vy[i] * d + grav[i] * dt;
      phase[i] += dt * 3.2;
      px[i] += (vx[i] + Math.sin(phase[i]) * wob[i]) * dt;
      py[i] += vy[i] * dt;
      rot[i] += vr[i] * dt;
    }
  }

  function alphaOf(i) {
    const t = life[i] / maxLife[i];
    if (t < 0.12) return t / 0.12;
    if (t > 0.55) return (1 - t) / 0.45;
    return 1;
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Soft accent bloom behind the particles.
    if (glowStart >= 0) {
      const t = (clock - glowStart) / glowDur;
      if (t >= 1) {
        glowStart = -1;
      } else {
        const a = (t < 0.14 ? t / 0.14 : 1 - (t - 0.14) / 0.86) * glowPeak;
        const r = Math.max(w, h) * (0.55 + 0.35 * ease.outCubic(t));
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.drawImage(sprites[COL_ACCENT], w / 2 - r, h * 0.42 - r, r * 2, r * 2);
      }
    }

    // Pass 1: glowing embers, additive.
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      if (kind[i] !== KIND_EMBER) continue;
      const s = size[i] * 7;
      ctx.globalAlpha = alphaOf(i);
      ctx.drawImage(sprites[col[i]], px[i] - s / 2, py[i] - s / 2, s, s);
    }

    // Pass 2: leaves, solid, tumbling.
    ctx.globalCompositeOperation = 'source-over';
    let lastCol = -1;
    for (let i = 0; i < count; i++) {
      if (kind[i] !== KIND_LEAF) continue;
      if (col[i] !== lastCol) {
        lastCol = col[i];
        ctx.fillStyle = FILLS[lastCol];
      }
      const s = size[i];
      const flip = 0.25 + 0.75 * Math.abs(Math.cos(phase[i] * 0.9)); // fake 3D tumble
      const c = Math.cos(rot[i]);
      const sn = Math.sin(rot[i]);
      ctx.globalAlpha = alphaOf(i) * 0.92;
      ctx.setTransform(dpr * c * s * flip, dpr * sn * s * flip, -dpr * sn * s, dpr * c * s, dpr * px[i], dpr * py[i]);
      ctx.fill(leafPath);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function idle() {
    return count === 0 && clock >= emitUntil && glowStart < 0;
  }

  function settle() {
    while (waiters.length) waiters.pop()();
  }

  function frame(ts) {
    raf = 0;
    if (destroyed) return;
    const dt = lastTs ? Math.min((ts - lastTs) / 1000, 1 / 30) : 1 / 60;
    lastTs = ts;
    update(dt);
    draw();
    if (idle()) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      lastTs = 0;
      settle();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (destroyed || raf || document.hidden) return;
    lastTs = 0;
    raf = requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (document.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      lastTs = 0;
    } else if (!idle()) {
      kick();
    } else {
      settle();
    }
  }

  /**
   * Full-screen celebration, about 3 seconds. Resolves when the last
   * particle is gone (or when stop()/destroy() is called).
   * intensity: number (0.3..2, default 1) or 'low' | 'medium' | 'high'.
   */
  function celebrate(opts = {}) {
    if (destroyed) return Promise.resolve();
    let k = opts.intensity ?? 1;
    if (typeof k === 'string') k = INTENSITY_NAMES[k] ?? 1;
    k = clamp(Number(k) || 1, 0.3, 2);
    if (!w || !h) resize();

    const promise = new Promise((resolve) => waiters.push(resolve));
    glowStart = clock;
    glowPeak = Math.min(0.2 + 0.12 * k, 0.42);

    if (prefersReducedMotion()) {
      // No movement: a calm bloom with a field of still points fading in and out.
      glowDur = 1.8;
      emitStill = true;
      const n = Math.round(46 * k);
      for (let i = 0; i < n; i++) emitEmber();
      emitUntil = clock;
      kick();
      return promise;
    }

    emitStill = false;
    glowDur = 1.4;
    const cx = w / 2;
    const cy = h * 0.42;
    const reach = Math.min(w, h);

    // Opening burst from the centre.
    const n = Math.round(90 * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = reach * (0.35 + Math.random() * 1.25);
      const leaf = Math.random() < 0.38;
      const c = Math.random() < 0.7 ? COL_ACCENT : COL_WHITE;
      if (leaf) {
        spawn(cx, cy, Math.cos(a) * sp, Math.sin(a) * sp - reach * 0.35, 1.7 + Math.random() * 1.2, 4 + Math.random() * 5, KIND_LEAF, c, 260, 1.9, 30);
      } else {
        spawn(cx, cy, Math.cos(a) * sp * 1.15, Math.sin(a) * sp * 1.15 - reach * 0.2, 1.0 + Math.random() * 1.2, 1.3 + Math.random() * 2.6, KIND_EMBER, c, 90, 2.3, 10);
      }
    }

    // Then embers and leaves rise from the bottom edge.
    emitRate = 70 * k;
    emitAcc = 0;
    emitUntil = clock + 1.25;
    kick();
    return promise;
  }

  /**
   * Small radial burst at (x, y).
   * opts: { count=18, color='accent'|'white'|'red'|'mix', speed=220, life=0.7,
   *         size=2, gravity=260, spread=TAU, angle=-PI/2, leaves=0 (0..1 share) }
   */
  function burst(x, y, opts = {}) {
    if (destroyed) return;
    if (!w || !h) resize();
    const still = prefersReducedMotion();
    const n = Math.round((opts.count ?? 18) * (still ? 0.5 : 1));
    const speed = still ? 0 : opts.speed ?? 220;
    const lifeS = opts.life ?? 0.7;
    const sz = opts.size ?? 2;
    const g = still ? 0 : opts.gravity ?? 260;
    const spread = opts.spread ?? TAU;
    const angle = opts.angle ?? -Math.PI / 2;
    const leaves = opts.leaves ?? 0;
    const mix = opts.color === 'mix';
    const fixed = colorIndex(opts.color);
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const sp = speed * (0.35 + Math.random() * 0.9);
      const c = mix ? (Math.random() < 0.7 ? COL_ACCENT : COL_WHITE) : fixed;
      const leaf = Math.random() < leaves;
      const jx = still ? (Math.random() - 0.5) * 36 : 0;
      const jy = still ? (Math.random() - 0.5) * 36 : 0;
      spawn(
        x + jx,
        y + jy,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        lifeS * (0.6 + Math.random() * 0.8),
        leaf ? sz * (1.6 + Math.random() * 1.4) : sz * (0.6 + Math.random() * 0.9),
        leaf ? KIND_LEAF : KIND_EMBER,
        c,
        g,
        leaf ? 1.8 : 2.4,
        leaf ? 20 : 0
      );
    }
    kick();
  }

  /** Remove everything immediately and resolve pending celebrate() promises. */
  function stop() {
    count = 0;
    emitUntil = -1;
    glowStart = -1;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastTs = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    settle();
  }

  function destroy() {
    if (destroyed) return;
    stop();
    destroyed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', resize);
    window.removeEventListener('orientationchange', resize);
  }

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  resize();

  return {
    celebrate,
    burst,
    stop,
    resize,
    destroy,
    /** true while anything is on screen */
    get active() {
      return !idle();
    },
  };
}

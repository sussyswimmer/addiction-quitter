// Drop — the procedural tree.
//
// A deterministic, seeded, animated tree drawn on a <canvas>.
// The whole branch + leaf structure is generated ONCE from the seed; growth
// only reveals / extends / thickens it (nothing is ever rearranged), so the
// same seed always gives the same tree at every growth value.
//
//   import { createTree } from './tree.js';
//   const tree = createTree(canvas, { seed: 'abc' });
//   tree.setGrowth(0.4);
//
// No dependencies, no network, no per-frame allocations in the hot path.

const TAU = Math.PI * 2;
const NP = 9;               // points per branch polyline
const NSEG = NP - 1;
const NB_FILL = 8;          // filled-leaf colour buckets
const NB = 10;              // + 2 outline-only buckets
const UNFURL = 0.07;        // leaf unfurl time, in structural-time units
const LEAF_DIE = 0.07;      // juvenile leaf shed time
const LEAF = 0.025;         // base leaf length, in tree units
const COT_F = 0.6;          // where the two seed leaves sit on the stem
const SHATTER_SECONDS = 2.0;
const TINT_STEPS = 24;

const LEAF_SHADE = [0.26, 0.34, 0.44, 0.55, 0.68, 0.82, 0.95, 1, 0.75, 1];
const LEAF_WHITE = [0, 0, 0, 0, 0, 0, 0, 0.15, 0, 0.05];
const SWAY_AMP = [0.003, 0.008, 0.012, 0.016, 0.02, 0.026, 0.03];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };
const easeInOutCubic = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const easeOutBack = (v) => { const c1 = 1.70158, c3 = c1 + 1, u = v - 1; return 1 + c3 * u * u * u + c1 * u * u; };

function hashSeed(seed) {
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseColor(str, fallback) {
  let s = String(str || '').trim().replace('#', '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return fallback;
  const n = parseInt(s, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/* ------------------------------------------------------------------ */
/* Structure generation (runs once per tree)                           */
/* ------------------------------------------------------------------ */

// Try a few deterministic variations of the seed and keep the best-balanced
// tree, so every seed gives a well-proportioned crown that fills the canvas.
function buildTree(seed) {
  let best = null;
  for (let i = 0; i < 6; i++) {
    const t = buildCandidate(i === 0 ? String(seed) : String(seed) + '#' + i);
    if (!best || t.score < best.score) best = t;
    if (best.score < 0.1) break;
  }
  return best;
}

function buildCandidate(seed) {
  const rnd = mulberry32(hashSeed(seed));
  const R = (a, b) => a + (b - a) * rnd();
  const L0 = 0.4;
  const MAXD = 5;
  const br = [];

  function add(parent, f, ang, len, depth, b, w) {
    if (ang > 1.85) ang = 1.85; else if (ang < -1.85) ang = -1.85;
    const dur = 0.42 * Math.pow(len / L0, 0.6);
    const px = new Float32Array(NP), py = new Float32Array(NP), hd = new Float32Array(NP);
    let h = ang, x = 0, y = 0;
    const step = len / NSEG;
    const curl = depth === 0 ? R(-0.1, 0.1) : R(-0.6, 0.6);
    hd[0] = h;
    for (let k = 1; k < NP; k++) {
      h += curl / NSEG + R(-0.07, 0.07) * (depth === 0 ? 0.6 : 1);
      if (depth === 0) h -= h * 0.25;                 // trunk stays upright
      else if (depth <= 2) h -= h * 0.055;             // limbs reach up a little
      else h += (h >= 0 ? 1 : -1) * 0.012;            // twigs arch outward
      x += Math.sin(h) * step; y -= Math.cos(h) * step;
      px[k] = x; py[k] = y; hd[k] = h;
    }
    const terminal = depth >= MAXD || len < 0.05;
    const tip = terminal ? 0.3 : 0.62;
    const B = { parent, f, px, py, hd, len, depth, b, dur, w, tip, terminal };
    const idx = br.length;
    br.push(B);
    if (terminal) return idx;

    const hAt = (ff) => hd[Math.min(NSEG, Math.round(ff * NSEG))];
    const wAt = (ff) => w * (1 - ff * (1 - tip));
    const bAt = (ff) => b + dur * (1 - Math.sqrt(1 - Math.min(ff, 0.9999)));
    const hTip = hd[NSEG];

    if (depth === 0) {
      const j = R(-0.08, 0.08);
      const tipAngles = [-0.52 + j + R(-0.07, 0.07), j + R(-0.1, 0.1), 0.52 + j + R(-0.07, 0.07)];
      for (let i = 0; i < 3; i++) {
        add(idx, 1, hTip + tipAngles[i], L0 * R(0.64, 0.74) * (i === 1 ? 1.12 : 1), 1, b + dur * 0.72, wAt(1) * 0.82);
      }
      let side = rnd() < 0.5 ? 1 : -1;
      const fs = [R(0.6, 0.7), R(0.78, 0.88)];
      for (let i = 0; i < 2; i++) {
        add(idx, fs[i], hAt(fs[i]) + side * R(0.85, 1.05), L0 * R(0.5, 0.6), 1, bAt(fs[i]), wAt(fs[i]) * 0.6);
        side = -side;
      }
    } else {
      const spread = R(0.5, 0.82);
      const bias = R(-0.14, 0.14);
      const split = R(0.4, 0.6);
      add(idx, 1, hTip + bias - spread * split, len * R(0.7, 0.82), depth + 1, b + dur * 0.72, wAt(1) * 0.84);
      add(idx, 1, hTip + bias + spread * (1 - split), len * R(0.7, 0.82), depth + 1, b + dur * 0.72, wAt(1) * 0.84);
      let nSide = 0;
      if (depth === 1) nSide = 1 + (rnd() < 0.6 ? 1 : 0);
      else if (depth === 2) nSide = 1;
      else if (depth === 3) nSide = rnd() < 0.55 ? 1 : 0;
      let side = rnd() < 0.5 ? 1 : -1;
      for (let i = 0; i < nSide; i++) {
        const ff = nSide === 2 ? (i === 0 ? R(0.3, 0.48) : R(0.58, 0.8)) : R(0.38, 0.75);
        add(idx, ff, hAt(ff) + side * R(0.6, 1.0), len * R(0.48, 0.64), depth + 1, bAt(ff), wAt(ff) * 0.68);
        side = -side;
      }
    }
    return idx;
  }

  add(-1, 0, R(-0.05, 0.05), L0, 0, 0, 0.021);

  // Leaves ---------------------------------------------------------------
  const THICK = 0.0042;
  const leaves = [];
  function addLeaf(bi, f, side, off, sizeMul) {
    const B = br[bi];
    const wHere = B.w * (1 - f * (1 - B.tip));
    leaves.push({
      bi, f, side, off,
      size: LEAF * sizeMul * R(0.75, 1.25),
      birth: B.b + B.dur * (1 - Math.sqrt(1 - Math.min(f, 0.999))) + R(0, 0.02) + (B.depth === 0 ? 0.07 : 0),
      decid: wHere > THICK,
      lifeR: rnd(),
      bucketR: rnd(),
      outlineR: rnd(),
      ph: R(0, TAU),
      fr: R(1.1, 2.6),
    });
  }
  for (let bi = 0; bi < br.length; bi++) {
    const B = br[bi];
    const spacing = B.terminal ? 0.028 : (B.depth >= 3 ? 0.032 : 0.038);
    const n = Math.max(1, Math.floor(B.len / spacing));
    const startF = B.depth === 0 ? 0.84 : 0.1;
    let side = rnd() < 0.5 ? 1 : -1;
    for (let q = 0; q < n; q++) {
      const f = (q + 0.5 + R(-0.25, 0.25)) / n;
      if (f < startF) { rnd(); continue; }
      addLeaf(bi, f, side, R(0.5, 1.15), 1);
      side = -side;
    }
    if (B.terminal) {
      addLeaf(bi, 1, 1, R(-0.2, 0.2), 1.2);
      addLeaf(bi, 0.96, 1, R(0.5, 0.9), 1.05);
      addLeaf(bi, 0.96, -1, R(0.5, 0.9), 1.05);
    }
  }

  // Normalise structural time so everything is complete at T = 1 --------
  let maxEnd = 0;
  for (const B of br) maxEnd = Math.max(maxEnd, B.b + B.dur);
  let maxBirth = 0;
  for (const l of leaves) maxBirth = Math.max(maxBirth, l.birth);
  const tk = Math.min(1 / maxEnd, (1 - UNFURL - 0.004) / maxBirth);

  // Rest-pose bounding box, then normalise size ----------------------------
  const nb = br.length;
  const ax = new Float32Array(nb), ay = new Float32Array(nb);
  let minX = 0, maxX = 0, minY = 0;
  for (let i = 0; i < nb; i++) {
    const B = br[i];
    if (B.parent >= 0) {
      const P = br[B.parent];
      const ff = B.f * NSEG; let k = ff | 0; if (k >= NSEG) k = NSEG - 1; const fr = ff - k;
      ax[i] = ax[B.parent] + P.px[k] + (P.px[k + 1] - P.px[k]) * fr;
      ay[i] = ay[B.parent] + P.py[k] + (P.py[k + 1] - P.py[k]) * fr;
    }
    for (let k = 0; k < NP; k++) {
      const x = ax[i] + B.px[k], y = ay[i] + B.py[k];
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y;
    }
  }
  const rawH = -minY, rawW = maxX - minX;
  const sc = 1 / Math.max(rawH, rawW * 0.9);
  const pad = LEAF * 1.1;

  const T = {
    nb,
    par: new Int16Array(nb), f: new Float32Array(nb), b: new Float32Array(nb), dur: new Float32Array(nb),
    w: new Float32Array(nb), tip: new Float32Array(nb), depth: new Uint8Array(nb),
    amp: new Float32Array(nb), freq: new Float32Array(nb), ph: new Float32Array(nb),
    PX: new Float32Array(nb * NP), PY: new Float32Array(nb * NP),
    HC: new Float32Array(nb * NP), HS: new Float32Array(nb * NP),
    bboxHalfW: Math.max(-minX, maxX) * sc + pad,
    bboxH: rawH * sc + pad,
    minX: minX * sc - pad, maxX: maxX * sc + pad,
  };
  for (let i = 0; i < nb; i++) {
    const B = br[i];
    T.par[i] = B.parent; T.f[i] = B.f; T.b[i] = B.b * tk; T.dur[i] = B.dur * tk;
    T.w[i] = B.w * sc; T.tip[i] = B.tip; T.depth[i] = B.depth;
    T.amp[i] = SWAY_AMP[Math.min(B.depth, SWAY_AMP.length - 1)] * R(0.7, 1.3);
    T.freq[i] = R(0.55, 1.35); T.ph[i] = R(0, TAU);
    for (let k = 0; k < NP; k++) {
      T.PX[i * NP + k] = B.px[k] * sc; T.PY[i * NP + k] = B.py[k] * sc;
      T.HC[i * NP + k] = Math.cos(B.hd[k]); T.HS[i * NP + k] = Math.sin(B.hd[k]);
    }
  }

  // Leaves → typed arrays, sorted by bucket so each bucket is one path.
  for (const l of leaves) {
    l.bucket = l.outlineR < 0.16 ? NB_FILL + (l.bucketR < 0.5 ? 0 : 1) : Math.min(NB_FILL - 1, Math.floor(l.bucketR * NB_FILL));
  }
  const order = leaves.map((_, i) => i).sort((a, b2) => (leaves[a].bucket - leaves[b2].bucket) || (a - b2));
  const nl = leaves.length;
  T.nl = nl;
  T.lBr = new Int16Array(nl); T.lX = new Float32Array(nl); T.lY = new Float32Array(nl);
  T.lTan = new Float32Array(nl); T.lOff = new Float32Array(nl); T.lSize = new Float32Array(nl);
  T.lBirth = new Float32Array(nl); T.lDeath = new Float32Array(nl);
  T.lPh = new Float32Array(nl); T.lFr = new Float32Array(nl);
  T.bucketStart = new Int32Array(NB + 1);
  for (let j = 0; j < nl; j++) {
    const l = leaves[order[j]];
    const B = br[l.bi];
    const ff = l.f * NSEG; let k = ff | 0; if (k >= NSEG) k = NSEG - 1; const fr = ff - k;
    T.lBr[j] = l.bi;
    T.lX[j] = (B.px[k] + (B.px[k + 1] - B.px[k]) * fr) * sc;
    T.lY[j] = (B.py[k] + (B.py[k + 1] - B.py[k]) * fr) * sc;
    T.lTan[j] = B.hd[Math.min(NSEG, Math.round(ff))];
    T.lOff[j] = l.side * l.off;
    T.lSize[j] = l.size;
    T.lBirth[j] = l.birth * tk;
    T.lDeath[j] = l.decid ? l.birth * tk + 0.2 + l.lifeR * 0.16 : 9;
    T.lPh[j] = l.ph; T.lFr[j] = l.fr;
    T.bucketStart[l.bucket + 1] = j + 1;
  }
  for (let q = 1; q <= NB; q++) if (T.bucketStart[q] < T.bucketStart[q - 1]) T.bucketStart[q] = T.bucketStart[q - 1];

  // Soil specks (purely decorative, deterministic).
  T.specks = new Float32Array(18 * 3);
  for (let i = 0; i < 18; i++) {
    T.specks[i * 3] = R(-1, 1) * Math.abs(R(-1, 1));
    T.specks[i * 3 + 1] = R(0.15, 1);
    T.specks[i * 3 + 2] = R(0.5, 1.1);
  }
  T.seedTilt = R(0.35, 0.6) * (rnd() < 0.5 ? -1 : 1);
  T.score = Math.abs(minX + maxX) / rawW + 0.6 * Math.abs(Math.log(rawW / rawH / 1.02));
  return T;
}

/* ------------------------------------------------------------------ */
/* Controller                                                          */
/* ------------------------------------------------------------------ */

export function createTree(canvas, options = {}) {
  const {
    seed = 1,
    accent = '#3DFFA2',
    danger = '#C2453C',
    maxDpr = 3,
    glow = true,
    autoStart = true,
    adaptive = true,        // lower the internal resolution if frames run slow
    reducedMotion = null,   // true / false to force, null = follow the OS setting
  } = options;

  const ctx = canvas.getContext('2d');
  const T = buildTree(seed);
  const nb = T.nb, nl = T.nl;
  const accRGB = parseColor(accent, { r: 61, g: 255, b: 162 });
  const redRGB = parseColor(danger, { r: 216, g: 87, b: 76 });

  // per-frame branch state
  const ext = new Float32Array(nb), bx = new Float32Array(nb), by = new Float32Array(nb);
  const rot = new Float32Array(nb), cosR = new Float32Array(nb), sinR = new Float32Array(nb);
  // scratch for one branch outline
  const tLx = new Float32Array(NP + 1), tLy = new Float32Array(NP + 1);
  const tRx = new Float32Array(NP + 1), tRy = new Float32Array(NP + 1);
  const tCx = new Float32Array(NP + 1), tCy = new Float32Array(NP + 1), tHw = new Float32Array(NP + 1);

  // layout
  let W = 0, H = 0, dpr = 1, cx = 0, gy = 0, unitPx = 1, kpx = 1;
  let bloom = [];
  let soilGrad = null, soilKey = -1;
  let branchGrad = null, branchKeyQ = -1, branchKeyS = -1;

  // state
  let cur = 0, from = 0, target = 0, gT0 = 0, gDur = 0, growing = false;
  let hold = 0;
  let pulseT0 = -1e9;
  let mode = 'tree';               // 'tree' | 'shatter' | 'bare'
  let seedT0 = -1e9;
  let clock = 0, lastTs = 0, raf = 0;
  let running = false, destroyed = false;
  let forcedReduced = reducedMotion;
  let mql = null;
  let osReduced = false;
  let shT0 = 0, shPromise = null, shResolve = null, shTimer = 0, shPending = null, shHold = 0;

  // particles (allocated on first shatter)
  let P = null;
  const crack = new Float32Array((NP + 1) * 2);
  let crackN = 0;
  // pulse sparkles
  const NSPARK = 30;
  const spk = new Float32Array(NSPARK * 5);

  const palettes = new Array(TINT_STEPS + 1);

  function isReduced() { return forcedReduced === null ? osReduced : !!forcedReduced; }

  function palette(q) {
    let p = palettes[q];
    if (p) return p;
    const m = q / TINT_STEPS;
    // drain a little saturation on the way to red so it reads "muted"
    const r = accRGB.r + (redRGB.r - accRGB.r) * m;
    const g = accRGB.g + (redRGB.g - accRGB.g) * m;
    const b = accRGB.b + (redRGB.b - accRGB.b) * m;
    const mk = (shade, white, a) => {
      const rr = Math.round((r * shade) + (255 - r * shade) * white);
      const gg = Math.round((g * shade) + (255 - g * shade) * white);
      const bb = Math.round((b * shade) + (255 - b * shade) * white);
      return a >= 1 ? `rgb(${rr},${gg},${bb})` : `rgba(${rr},${gg},${bb},${a})`;
    };
    p = { leaf: [], mk };
    for (let i = 0; i < NB; i++) p.leaf.push(mk(LEAF_SHADE[i], LEAF_WHITE[i], 1));
    p.full = mk(1, 0, 1);
    p.bright = mk(1, 0.45, 1);
    p.branchTop = mk(0.86, 0, 1);
    p.branchMid = mk(0.62, 0, 1);
    p.branchBot = mk(0.36, 0, 1);
    p.soil0 = mk(1, 0, 0);
    p.soil1 = mk(1, 0, 0.5);
    p.seedFill = mk(1, 0, 0.16);
    palettes[q] = p;
    return p;
  }

  /* ---------------- layout ---------------- */

  function resize() {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(canvas.clientWidth || rect.width || 0);
    const h = Math.round(canvas.clientHeight || rect.height || 0);
    if (w < 2 || h < 2) { W = 0; H = 0; return; }
    const d = Math.max(1, Math.min(dprCap, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    if (w === W && h === H && d === dpr && canvas.width === Math.round(w * d)) { invalidate(); return; }
    W = w; H = h; dpr = d;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    cx = W / 2;
    gy = Math.round(H * 0.875);
    const top = Math.max(10, H * 0.045);
    unitPx = Math.min((gy - top) / T.bboxH, (W * 0.95) / (2 * T.bboxHalfW));
    kpx = unitPx / 340;
    soilGrad = null; branchGrad = null; soilKey = -1; branchKeyQ = -1;
    // bloom chain: successive half-size buffers
    bloom = [];
    if (glow) {
      let bw = canvas.width, bh = canvas.height;
      const limit = W / 7;
      while (bw > limit && bloom.length < 7) {
        bw = Math.max(2, Math.round(bw / 2)); bh = Math.max(2, Math.round(bh / 2));
        const c = document.createElement('canvas');
        c.width = bw; c.height = bh;
        bloom.push({ c, x: c.getContext('2d') });
      }
    }
    if (running) invalidate(); else render();
  }

  /* ---------------- growth mapping ---------------- */

  const structT = (g) => Math.sqrt(g);
  const sizeS = (t) => 0.45 + 0.55 * Math.pow(t, 1.2);

  /* ---------------- geometry ---------------- */

  function compute(t, Tt, S, swayK, trem) {
    const wind = Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.61 + 1.3) * 0.4;
    const par = T.par, PX = T.PX, PY = T.PY;
    for (let i = 0; i < nb; i++) {
      const b = T.b[i];
      const p = par[i];
      if (Tt <= b || (p >= 0 && ext[p] <= 0)) { ext[i] = 0; continue; }
      const x = (Tt - b) / T.dur[i];
      const e = x >= 1 ? 1 : 1 - (1 - x) * (1 - x);
      ext[i] = e;
      let sw = 0;
      if (swayK > 0) sw = T.amp[i] * swayK * (Math.sin(t * T.freq[i] + T.ph[i]) * 0.7 + wind * 0.8);
      if (trem > 0) sw += trem * (0.004 + T.amp[i] * 0.5) * Math.sin(t * 43 + T.ph[i] * 9);
      let r;
      if (p < 0) { bx[i] = cx; by[i] = gy; r = sw; }
      else {
        let f = T.f[i]; if (f > ext[p]) f = ext[p];
        const ff = f * NSEG; let k = ff | 0; if (k >= NSEG) k = NSEG - 1; const fr = ff - k; const o = p * NP + k;
        const lx = PX[o] + (PX[o + 1] - PX[o]) * fr, ly = PY[o] + (PY[o + 1] - PY[o]) * fr;
        const c = cosR[p], s = sinR[p];
        bx[i] = bx[p] + (lx * c - ly * s) * S; by[i] = by[p] + (lx * s + ly * c) * S;
        r = rot[p] + sw;
      }
      rot[i] = r; cosR[i] = Math.cos(r); sinR[i] = Math.sin(r);
    }
  }

  // Fills tL*/tR*/tC*/tHw for branch i, returns number of segments (0 = skip).
  function branchPoints(i, Tt, S) {
    const e = ext[i];
    if (e <= 0.002) return 0;
    const b = T.b[i];
    const mat = 0.3 + 0.7 * Math.pow((Tt - b) / (1.0001 - b), 0.85);
    const w0 = T.w[i] * mat * S, tipR = T.tip[i];
    const segs = e * NSEG;
    let m = Math.ceil(segs - 1e-4); if (m < 1) m = 1; if (m > NSEG) m = NSEG;
    const o = i * NP, c = cosR[i], s = sinR[i], x0 = bx[i], y0 = by[i];
    const PX = T.PX, PY = T.PY, HC = T.HC, HS = T.HS;
    for (let k = 0; k <= m; k++) {
      let lx, ly, pos, hk = k;
      if (k < m || segs >= m) { lx = PX[o + k]; ly = PY[o + k]; pos = k / NSEG; }
      else {
        const fr = segs - (m - 1);
        lx = PX[o + m - 1] + (PX[o + m] - PX[o + m - 1]) * fr;
        ly = PY[o + m - 1] + (PY[o + m] - PY[o + m - 1]) * fr;
        pos = e; hk = m - 1;
      }
      let hw = w0 * (1 - (pos / e) * (1 - tipR));
      if (i === 0) hw *= 1 + 0.6 * Math.exp(-pos * 16);
      if (hw < 0.5) hw = 0.5;
      const wx = x0 + (lx * c - ly * s) * S, wy = y0 + (lx * s + ly * c) * S;
      const nx = HC[o + hk] * c - HS[o + hk] * s, ny = HC[o + hk] * s + HS[o + hk] * c;
      tCx[k] = wx; tCy[k] = wy; tHw[k] = hw;
      tLx[k] = wx + nx * hw; tLy[k] = wy + ny * hw;
      tRx[k] = wx - nx * hw; tRy[k] = wy - ny * hw;
    }
    return m;
  }

  function leafPath(x, y, ang, L) {
    const dx = Math.sin(ang), dy = -Math.cos(ang);
    const mx = x + dx * L * 0.46, my = y + dy * L * 0.46;
    const wx = -dy * L * 0.4, wy = dx * L * 0.4;
    const tx = x + dx * L, ty = y + dy * L;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx + wx, my + wy, tx, ty);
    ctx.quadraticCurveTo(mx - wx, my - wy, x, y);
  }

  // Adds bucket leaves to the current path, or (emit) to the particle buffers.
  function leaves(lo, hi, t, Tt, S, leafPx, flutter, fold, pulseK, emit) {
    const lBr = T.lBr, lX = T.lX, lY = T.lY;
    const treeH = T.bboxH * S + 1;
    for (let j = lo; j < hi; j++) {
      const bi = lBr[j];
      if (ext[bi] <= 0) continue;
      const tb = Tt - T.lBirth[j];
      if (tb <= 0) continue;
      const un = tb >= UNFURL ? 1 : tb / UNFURL;
      let u = un >= 1 ? 1 : easeOutBack(un);
      const dth = T.lDeath[j];
      if (dth < Tt) { const d = (Tt - dth) / LEAF_DIE; if (d >= 1) continue; u *= 1 - d; }
      const c = cosR[bi], s = sinR[bi];
      const x = bx[bi] + (lX[j] * c - lY[j] * s) * S, y = by[bi] + (lX[j] * s + lY[j] * c) * S;
      let L = T.lSize[j] * leafPx * u;
      if (pulseK >= 0) {
        const d = (pulseK - (gy - y) / treeH) / 0.2;
        L *= 1 + 0.5 * Math.exp(-d * d);
      }
      let ang = T.lTan[j] + T.lOff[j] * (0.35 + 0.65 * (un > 1 ? 1 : un)) * fold + rot[bi];
      if (flutter > 0) ang += flutter * Math.sin(t * T.lFr[j] + T.lPh[j]);
      if (emit) emitParticle(1, x, y, ang, L, 0);
      else leafPath(x, y, ang, L);
    }
  }

  /* ---------------- drawing ---------------- */

  function drawSoil(pal, q) {
    const half = Math.min(W * 0.4, 190 * Math.max(0.8, kpx));
    if (!soilGrad || soilKey !== q) {
      soilGrad = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
      soilGrad.addColorStop(0, pal.soil0);
      soilGrad.addColorStop(0.3, pal.soil1);
      soilGrad.addColorStop(0.7, pal.soil1);
      soilGrad.addColorStop(1, pal.soil0);
      soilKey = q;
    }
    ctx.strokeStyle = soilGrad;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - half, gy + 0.5); ctx.lineTo(cx + half, gy + 0.5);
    ctx.stroke();
    // specks under the line
    const sp = T.specks, depthPx = Math.min(H - gy - 4, 30 * Math.max(0.8, kpx));
    if (depthPx > 6) {
      ctx.fillStyle = pal.full;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      for (let i = 0; i < 18; i++) {
        const x = cx + sp[i * 3] * half * 0.8, y = gy + 4 + sp[i * 3 + 1] * depthPx * (1 - Math.abs(sp[i * 3]) * 0.6);
        const r = sp[i * 3 + 2];
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function seedPath(r) {
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3);
    ctx.bezierCurveTo(r * 1.0, -r * 0.55, r * 0.95, r * 0.8, 0, r * 0.85);
    ctx.bezierCurveTo(-r * 0.95, r * 0.8, -r * 1.0, -r * 0.55, 0, -r * 1.3);
  }

  function drawSeed(pal, t, g, reduced) {
    let a = 1 - smooth((g - 0.012) / 0.07);
    if (a <= 0.01) return;
    const r = 6.4 * Math.max(0.85, kpx);
    let dy = 0, extraRot = 0;
    const st = clock - seedT0;
    if (st < 1.0) {
      if (reduced) a *= clamp01(st / 0.2);
      else {
        const q = st / 1.0;
        // drop + damped bounce
        const fall = q < 0.42 ? 1 - (q / 0.42) * (q / 0.42) : 0.16 * Math.exp(-(q - 0.42) * 7) * Math.abs(Math.sin((q - 0.42) * 15));
        dy = -46 * kpx * fall;
        extraRot = (1 - smooth(q / 0.55)) * 1.4;
        a *= clamp01(q * 5);
      }
    }
    const breath = reduced ? 0 : Math.sin(t * 1.5);
    ctx.save();
    ctx.translate(cx, gy - r * 0.42 + dy);
    ctx.rotate(T.seedTilt + extraRot);
    ctx.scale(1 + breath * 0.025, 1 + breath * 0.025);
    ctx.globalAlpha = a;
    seedPath(r);
    ctx.fillStyle = pal.seedFill; ctx.fill();
    ctx.globalAlpha = a * (0.86 + breath * 0.14);
    ctx.strokeStyle = pal.full; ctx.lineWidth = 1.5; ctx.stroke();
    // seam
    ctx.globalAlpha = a * 0.55;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.quadraticCurveTo(r * 0.38, -r * 0.1, 0, r * 0.62);
    ctx.lineWidth = 1; ctx.stroke();
    // soft core
    ctx.globalAlpha = a * (0.3 + breath * 0.12);
    ctx.fillStyle = pal.full;
    ctx.beginPath(); ctx.arc(0, -r * 0.1, r * 0.42, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawBranches(pal, q, Tt, S, emit) {
    if (!emit) {
      const top = gy - Math.max(24, T.bboxH * S * 0.92);
      const sKey = Math.round(top);
      if (!branchGrad || branchKeyQ !== q || branchKeyS !== sKey) {
        branchGrad = ctx.createLinearGradient(0, gy, 0, top);
        branchGrad.addColorStop(0, pal.branchBot);
        branchGrad.addColorStop(0.45, pal.branchMid);
        branchGrad.addColorStop(1, pal.branchTop);
        branchKeyQ = q; branchKeyS = sKey;
      }
      ctx.fillStyle = branchGrad;
      ctx.beginPath();
    }
    for (let i = 0; i < nb; i++) {
      const m = branchPoints(i, Tt, S);
      if (m === 0) continue;
      if (emit) {
        for (let k = 0; k < m; k++) {
          const dx = tCx[k + 1] - tCx[k], dy = tCy[k + 1] - tCy[k];
          const len = Math.sqrt(dx * dx + dy * dy);
          if (len < 0.4) continue;
          emitParticle(0, (tCx[k] + tCx[k + 1]) * 0.5, (tCy[k] + tCy[k + 1]) * 0.5, Math.atan2(dy, dx), len * 0.5, (tHw[k] + tHw[k + 1]) * 0.5);
        }
        continue;
      }
      ctx.moveTo(tLx[0], tLy[0]);
      for (let k = 1; k <= m; k++) ctx.lineTo(tLx[k], tLy[k]);
      for (let k = m; k >= 0; k--) ctx.lineTo(tRx[k], tRy[k]);
      ctx.closePath();
    }
    if (!emit) ctx.fill();
  }

  function drawCotyledons(pal, t, Tt, S, leafPx, flutter, fold, emit) {
    const e = ext[0];
    if (e <= 0) return;
    const tb = Tt - 0.045;
    if (tb <= 0) return;
    let u = tb >= 0.07 ? 1 : easeOutBack(tb / 0.07);
    const d = (Tt - 0.36) / 0.1;
    if (d >= 1) return;
    if (d > 0) u *= 1 - d;
    const f = Math.min(COT_F, e);
    const ff = f * NSEG; let k = ff | 0; if (k >= NSEG) k = NSEG - 1; const fr = ff - k;
    const lx = T.PX[k] + (T.PX[k + 1] - T.PX[k]) * fr, ly = T.PY[k] + (T.PY[k + 1] - T.PY[k]) * fr;
    const x = bx[0] + (lx * cosR[0] - ly * sinR[0]) * S, y = by[0] + (lx * sinR[0] + ly * cosR[0]) * S;
    const L = LEAF * 2.05 * leafPx * u;
    const open = (0.25 + 0.75 * clamp01(tb / 0.07)) * 1.08 * fold;
    const a1 = rot[0] - open + (flutter > 0 ? flutter * 0.6 * Math.sin(t * 1.3) : 0);
    const a2 = rot[0] + open + (flutter > 0 ? flutter * 0.6 * Math.sin(t * 1.55 + 2) : 0);
    if (emit) { emitParticle(1, x, y, a1, L, 0); emitParticle(1, x, y, a2, L * 0.92, 0); return; }
    ctx.fillStyle = pal.leaf[6];
    ctx.beginPath();
    leafPath(x, y, a1, L);
    leafPath(x, y, a2, L * 0.92);
    ctx.fill();
  }

  function drawTree(pal, q, t, g, reduced, holdP, pulseP) {
    const Tt = structT(g), S = sizeS(Tt) * unitPx;
    const sRel = S / unitPx;
    const swayK = reduced ? 0 : 1 + 1.6 * (1 - sRel);
    const trem = reduced ? 0 : holdP * holdP;
    compute(t, Tt, S, swayK, trem);
    const leafPx = unitPx * (0.62 + 0.38 * sRel) * (1 - 0.1 * holdP);
    const flutter = reduced ? 0 : 0.12 + 0.25 * trem;
    const fold = 1 + 0.5 * holdP;
    const pulseK = pulseP >= 0 ? pulseP * 1.5 - 0.25 : -1;
    const bs = T.bucketStart;

    for (let bkt = 0; bkt < 3; bkt++) {
      if (bs[bkt + 1] === bs[bkt]) continue;
      ctx.fillStyle = pal.leaf[bkt];
      ctx.beginPath();
      leaves(bs[bkt], bs[bkt + 1], t, Tt, S, leafPx, flutter, fold, pulseK, false);
      ctx.fill();
    }
    drawBranches(pal, q, Tt, S, false);
    for (let bkt = 3; bkt < NB_FILL; bkt++) {
      if (bs[bkt + 1] === bs[bkt]) continue;
      ctx.fillStyle = pal.leaf[bkt];
      if (!reduced) ctx.globalAlpha = 0.86 + 0.14 * Math.sin(t * 0.9 + bkt * 1.7);
      ctx.beginPath();
      leaves(bs[bkt], bs[bkt + 1], t, Tt, S, leafPx, flutter, fold, pulseK, false);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1; ctx.lineJoin = 'round';
    for (let bkt = NB_FILL; bkt < NB; bkt++) {
      if (bs[bkt + 1] === bs[bkt]) continue;
      ctx.strokeStyle = pal.leaf[bkt];
      ctx.beginPath();
      leaves(bs[bkt], bs[bkt + 1], t, Tt, S, leafPx, flutter, fold, pulseK, false);
      ctx.stroke();
    }
    drawCotyledons(pal, t, Tt, S, leafPx, flutter, fold, false);
  }

  function drawMotes(pal, t, g) {
    const S = sizeS(structT(g));
    const spanX = Math.max(46 * kpx, (T.maxX - T.minX) * unitPx * S * 0.95);
    const spanY = T.bboxH * unitPx * S + 34 * kpx;
    const n = 3 + Math.round(9 * g);
    ctx.fillStyle = pal.bright;
    for (let i = 0; i < n; i++) {
      const per = 7 + (i % 5) * 1.9;
      let p = t / per + i * 0.381; p -= Math.floor(p);
      const hx = ((i * 0.618034) % 1) - 0.5;
      const x = cx + hx * spanX + Math.sin(t * 0.5 + i * 2.1) * 7 * kpx;
      const y = gy - 8 - p * spanY;
      const a = Math.sin(Math.PI * p);
      ctx.globalAlpha = a * a * 0.55;
      const r = (0.75 + (i % 3) * 0.3) * Math.max(0.8, kpx);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawSparkles(pal, pulseP) {
    ctx.fillStyle = pal.bright;
    for (let i = 0; i < NSPARK; i++) {
      const o = i * 5;
      const p = (pulseP - spk[o + 4]) / (1 - spk[o + 4] * 1.0 + 0.001) ;
      if (p <= 0 || p >= 1) continue;
      const x = spk[o] + Math.sin(p * 5 + i) * 5 * kpx;
      const y = spk[o + 1] - spk[o + 2] * (1 - (1 - p) * (1 - p));
      const a = Math.sin(Math.PI * p);
      ctx.globalAlpha = a * 0.9;
      const r = spk[o + 3] * (0.6 + 0.6 * a);
      ctx.beginPath();
      // four-point glint
      ctx.moveTo(x, y - r * 2.4); ctx.quadraticCurveTo(x, y, x + r * 2.4, y);
      ctx.quadraticCurveTo(x, y, x, y + r * 2.4); ctx.quadraticCurveTo(x, y, x - r * 2.4, y);
      ctx.quadraticCurveTo(x, y, x, y - r * 2.4);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function applyBloom(strength) {
    if (!bloom.length || strength <= 0.01) return;
    let src = canvas;
    for (let i = 0; i < bloom.length; i++) {
      const L = bloom[i];
      L.x.clearRect(0, 0, L.c.width, L.c.height);
      L.x.drawImage(src, 0, 0, L.c.width, L.c.height);
      src = L.c;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const n = bloom.length;
    const al = [0.26, 0.2, 0.15];
    for (let i = 0; i < 3 && i < n; i++) {
      ctx.globalAlpha = Math.min(1, al[i] * strength);
      ctx.drawImage(bloom[n - 1 - i].c, 0, 0, canvas.width, canvas.height);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------------- shatter ---------------- */

  function ensureParticles() {
    if (P) return;
    const max = nb * NSEG + nl + 16;
    P = {
      max, n: 0, nShards: 0,
      x: new Float32Array(max), y: new Float32Array(max), vx: new Float32Array(max), vy: new Float32Array(max),
      rot: new Float32Array(max), vr: new Float32Array(max), a: new Float32Array(max), b: new Float32Array(max),
      rel: new Float32Array(max), life: new Float32Array(max), land: new Float32Array(max),
      bucketStart: new Int32Array(NB + 2),
    };
  }

  function emitParticle(kind, x, y, ang, a, b) {
    if (P.n >= P.max) return;
    const i = P.n++;
    P.x[i] = x; P.y[i] = y; P.rot[i] = ang; P.a[i] = a; P.b[i] = b;
    P.land[i] = 0;
    // release wave spreads out from a point on the trunk
    const ox = cx, oy = P.oy;
    let dx = x - ox, dy = y - oy;
    const d = Math.sqrt(dx * dx + dy * dy) + 0.001;
    dx /= d; dy /= d;
    const rr = Math.random();
    P.rel[i] = 0.13 + 0.4 * Math.min(1, d / P.maxD) + rr * 0.09;
    if (kind === 0) {
      const sp = (70 + 230 * Math.random()) * kpx;
      P.vx[i] = dx * sp + (Math.random() - 0.5) * 60 * kpx;
      P.vy[i] = dy * sp * 0.7 - (40 + 130 * Math.random()) * kpx;
      P.vr[i] = (Math.random() - 0.5) * 12;
      P.life[i] = 0.75 + Math.random() * 0.5;
    } else {
      const sp = (20 + 150 * Math.random()) * kpx;
      P.vx[i] = dx * sp + (Math.random() - 0.5) * 70 * kpx;
      P.vy[i] = dy * sp * 0.8 - (30 + 120 * Math.random()) * kpx;
      P.vr[i] = (Math.random() - 0.5) * 14;
      P.life[i] = Math.min(1.0 + Math.random() * 0.6, SHATTER_SECONDS - 0.08 - P.rel[i]);
    }
  }

  function beginShatter() {
    ensureParticles();
    const g = cur, reduced = isReduced();
    const Tt = structT(g), S = sizeS(Tt) * unitPx, sRel = S / unitPx;
    P.n = 0;
    const hpx = Math.max(30 * kpx, T.bboxH * S);
    P.oy = gy - hpx * 0.34;
    P.maxD = Math.max(40 * kpx, hpx * 0.8);
    crackN = 0;
    if (W > 0 && !reduced) {
      compute(clock, Tt, S, 1, 0);
      drawBranches(null, 0, Tt, S, true);
      // seed husk, if it is still visible
      if (g < 0.07) {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU;
          emitParticle(0, cx + Math.cos(a) * 5 * kpx, gy - 4 * kpx + Math.sin(a) * 6 * kpx, a + 1.57, 2.6 * kpx, 0.7);
        }
      }
      P.nShards = P.n;
      const leafPx = unitPx * (0.62 + 0.38 * sRel);
      const bs = T.bucketStart;
      for (let bkt = 0; bkt < NB; bkt++) {
        P.bucketStart[bkt] = P.n;
        leaves(bs[bkt], bs[bkt + 1], clock, Tt, S, leafPx, 0.12, 1, -1, true);
        if (bkt === 6) drawCotyledons(null, clock, Tt, S, leafPx, 0, 1, true);
      }
      P.bucketStart[NB] = P.n;
      // crack line up the trunk
      const m = branchPoints(0, Tt, S);
      if (m > 0 && gy - tCy[m] > 14) {
        for (let k = 0; k <= m; k++) {
          const j = (k === 0 || k === m) ? 0 : ((k % 2) ? 1 : -1) * (1.5 + Math.random() * 3.5) * Math.max(0.5, sRel) * kpx;
          crack[k * 2] = tCx[k] + j; crack[k * 2 + 1] = tCy[k];
        }
        crackN = m + 1;
      }
    }
    shT0 = clock;
    shHold = hold;
    hold = 0;               // the shatter consumes the hold
    mode = 'shatter';
  }

  function drawShatter(tau, dt, palFn) {
    const n = P.n, nS = P.nShards;
    const X = P.x, Y = P.y, VX = P.vx, VY = P.vy, RO = P.rot, VR = P.vr, A = P.a, Bw = P.b, REL = P.rel, LIFE = P.life, LAND = P.land;
    const gS = 1150 * kpx, gL = 260 * kpx;
    const dragS = Math.exp(-0.5 * dt), dragL = Math.exp(-2.1 * dt);
    const pre = 1.7 * kpx * Math.min(1, tau / 0.12);
    // integrate
    for (let i = 0; i < n; i++) {
      if (tau < REL[i]) continue;
      if (i < nS) {
        if (LAND[i] > 0) { LAND[i] += dt; continue; }
        VY[i] += gS * dt; VX[i] *= dragS; VY[i] *= dragS;
        X[i] += VX[i] * dt; Y[i] += VY[i] * dt; RO[i] += VR[i] * dt;
        if (Y[i] > gy - 1) { Y[i] = gy - 1; LAND[i] = 0.0001; RO[i] = RO[i] * 0.2; }
      } else {
        VY[i] += gL * dt; VX[i] *= dragL; VY[i] *= dragL;
        VX[i] += Math.sin(tau * 7 + i * 1.7) * 120 * kpx * dt;
        X[i] += VX[i] * dt; Y[i] += VY[i] * dt; RO[i] += VR[i] * dt;
        if (Y[i] > gy - 1) { Y[i] = gy - 1; VX[i] = 0; VY[i] = 0; VR[i] = 0; }
      }
    }
    const redness = Math.max(shHold * 0.85 * (1 - smooth(tau / 0.2)), smooth(tau / 0.1) * (1 - 0.2 * smooth((tau - 0.8) / 1.0)));
    const q = Math.round(clamp01(redness) * TINT_STEPS);
    const pal = palFn(q);
    const endFade = 1 - smooth((tau - (SHATTER_SECONDS - 0.4)) / 0.36);
    ctx.globalAlpha = endFade;

    // leaves behind (dim buckets)
    const drawLeafBucket = (bkt, stroke) => {
      const lo = P.bucketStart[bkt], hi = P.bucketStart[bkt + 1];
      if (hi <= lo) return;
      ctx.beginPath();
      for (let i = lo; i < hi; i++) {
        let sc = 1, jx = 0, jy = 0;
        if (tau < REL[i]) { jx = pre * Math.sin(tau * 91 + i); jy = pre * Math.cos(tau * 77 + i * 1.3); }
        else { const age = (tau - REL[i]) / LIFE[i]; if (age >= 1) continue; sc = 1 - age * age; }
        leafPath(X[i] + jx, Y[i] + jy, RO[i], A[i] * sc);
      }
      if (stroke) { ctx.strokeStyle = pal.leaf[bkt]; ctx.stroke(); } else { ctx.fillStyle = pal.leaf[bkt]; ctx.fill(); }
    };
    for (let bkt = 0; bkt < 3; bkt++) drawLeafBucket(bkt, false);

    // shards
    ctx.fillStyle = pal.branchTop;
    ctx.beginPath();
    for (let i = 0; i < nS; i++) {
      let sc = 1, jx = 0, jy = 0;
      if (tau < REL[i]) { jx = pre * Math.sin(tau * 91 + i); jy = pre * Math.cos(tau * 77 + i * 1.3); }
      else {
        let age = (tau - REL[i]) / LIFE[i];
        if (LAND[i] > 0) { const la = LAND[i] / 0.3; if (la > age) age = la; }
        if (age >= 1) continue;
        sc = 1 - age * age;
      }
      const c = Math.cos(RO[i]), s = Math.sin(RO[i]);
      const hl = A[i] * (0.45 + 0.55 * sc), hw = Math.max(0.5, Bw[i]) * sc;
      const x = X[i] + jx, y = Y[i] + jy;
      const ax = c * hl, ay = s * hl, px = -s * hw, py = c * hw;
      ctx.moveTo(x - ax + px, y - ay + py);
      ctx.lineTo(x + ax + px, y + ay + py);
      ctx.lineTo(x + ax - px, y + ay - py);
      ctx.lineTo(x - ax - px, y - ay - py);
      ctx.closePath();
    }
    ctx.fill();

    for (let bkt = 3; bkt < NB_FILL; bkt++) drawLeafBucket(bkt, false);
    ctx.lineWidth = 1;
    for (let bkt = NB_FILL; bkt < NB; bkt++) drawLeafBucket(bkt, true);

    // crack flash
    if (crackN > 1 && tau < 0.5) {
      const prog = clamp01(tau / 0.11) * (crackN - 1);
      const a = 1 - smooth((tau - 0.14) / 0.34);
      ctx.globalAlpha = a * endFade;
      ctx.strokeStyle = pal.mk(1, 0.72, 1);
      ctx.lineWidth = 1.7 * Math.max(0.8, kpx); ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(crack[0], crack[1]);
      const full = prog | 0;
      for (let k = 1; k <= full; k++) ctx.lineTo(crack[k * 2], crack[k * 2 + 1]);
      if (full < crackN - 1) {
        const fr = prog - full;
        ctx.lineTo(crack[full * 2] + (crack[full * 2 + 2] - crack[full * 2]) * fr, crack[full * 2 + 1] + (crack[full * 2 + 3] - crack[full * 2 + 1]) * fr);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function finishShatter() {
    if (mode !== 'shatter') return;
    mode = 'bare';
    cur = 0; from = 0; target = 0; growing = false;
    if (shTimer) { clearTimeout(shTimer); shTimer = 0; }
    const res = shResolve;
    shResolve = null; shPromise = null;
    const pend = shPending; shPending = null;
    if (pend) setGrowth(pend.g, pend.o);
    if (res) res();
  }

  /* ---------------- frame ---------------- */

  function animating() {
    return growing || mode === 'shatter' || (clock - pulseT0) < 1.5 || (clock - seedT0) < 1.05;
  }

  function render() {
    if (destroyed || W === 0) return;
    const reduced = isReduced();
    const t = clock;

    if (growing) {
      const v = gDur <= 0 ? 1 : (t - gT0) / gDur;
      if (v >= 1) { cur = target; growing = false; }
      else cur = from + (target - from) * (reduced ? v : easeInOutCubic(v));
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let bloomK = 1;

    if (mode === 'shatter') {
      const tau = t - shT0;
      if (reduced || P.n === 0) {
        // quick fade
        const D = 0.4;
        const a = 1 - clamp01(tau / D);
        const q = Math.round(0.8 * TINT_STEPS * smooth(tau / 0.12));
        const pal = palette(q);
        drawSoil(palette(0), 0);
        ctx.save();
        ctx.globalAlpha = a;
        // draw into the alpha by scaling leaf/branch colours: simplest is a full redraw with globalAlpha
        fadeDraw(pal, q, t, a);
        ctx.restore();
        applyBloom(a);
        if (tau >= D) finishShatter();
        return;
      }
      const shake = 5 * kpx * Math.exp(-tau * 7);
      drawSoil(palette(0), 0);
      ctx.save();
      if (shake > 0.05) ctx.translate(Math.sin(tau * 71) * shake, Math.cos(tau * 87) * shake * 0.7);
      drawShatter(tau, lastDt, palette);
      ctx.restore();
      applyBloom(0.72 + 0.7 * Math.exp(-tau * 7));
      if (tau >= SHATTER_SECONDS) finishShatter();
      return;
    }

    const holdP = hold;
    const q = Math.round(Math.pow(holdP, 1.25) * 0.86 * TINT_STEPS);
    const pal = palette(q);
    drawSoil(pal, q);

    if (mode === 'tree') {
      const g = cur;
      let pulseP = -1;
      const pt = t - pulseT0;
      if (pt >= 0 && pt < 1.5) pulseP = pt / 1.5;
      if (!reduced) drawMotes(pal, t, g);
      drawSeed(pal, t, g, reduced);
      if (g > 0.0005) drawTree(pal, q, t, g, reduced, holdP, reduced ? -1 : pulseP);
      if (pulseP >= 0) {
        if (!reduced) drawSparkles(pal, pulseP);
        bloomK += 0.8 * Math.sin(Math.PI * pulseP);
      }
      bloomK *= 1 - 0.3 * holdP;
      if (!reduced) bloomK *= 0.95 + 0.07 * Math.sin(t * 1.1);
    }
    applyBloom(bloomK);
  }

  // Reduced-motion shatter: the still tree fading out.
  function fadeDraw(pal, q, t, a) {
    const g = cur;
    if (g <= 0.0005) { drawSeed(pal, t, g, true); return; }
    // globalAlpha is reset inside drawTree, so fade through an offscreen-free trick:
    // draw normally, then knock back with destination-out.
    drawSeed(pal, t, g, true);
    drawTree(pal, q, t, g, true, 0, -1);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1 - a;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, gy - 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  let lastDt = 0.016, slowFrames = 0, dprCap = maxDpr;
  function frame(ts) {
    raf = 0;
    if (!running || destroyed) return;
    let dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
    lastTs = ts;
    if (adaptive && lastDtRaw(dt)) {
      slowFrames = 0;
      dprCap = dpr > 2 ? 2 : dpr > 1.5 ? 1.5 : 1;
      resize();
    }
    if (dt > 0.1) dt = 0.1; else if (dt < 0) dt = 0;
    lastDt = dt;
    clock += dt;
    render();
    if (!isReduced() || animating()) schedule();
    else lastTs = 0;
  }

  // true when ~45 recent frames were slower than ~42fps and we can still step down
  function lastDtRaw(dt) {
    if (dt > 0.024 && dt < 0.25) slowFrames++; else if (slowFrames > 0) slowFrames -= 2;
    return slowFrames > 45 && dpr > 1;
  }

  function schedule() {
    if (raf || !running || destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    raf = requestAnimationFrame(frame);
  }
  function invalidate() { schedule(); }

  function onVisibility() {
    if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } lastTs = 0; }
    else { lastTs = 0; schedule(); }
  }
  function onMotionChange(e) { osReduced = !!e.matches; lastTs = 0; invalidate(); }

  /* ---------------- public API ---------------- */

  function setGrowth(g, o = {}) {
    if (destroyed) return;
    g = clamp01(Number(g) || 0);
    const animate = o.animate !== false;
    if (mode === 'shatter') { shPending = { g, o: { animate } }; return; }
    if (mode === 'bare') { mode = 'tree'; cur = 0; seedT0 = clock; }
    target = g;
    if (!animate || Math.abs(g - cur) < 1e-5) { cur = g; growing = false; }
    else {
      from = cur; gT0 = clock;
      gDur = isReduced() ? 0.18 : Math.min(3.2, 0.7 + 2.6 * Math.sqrt(Math.abs(g - cur)));
      growing = true;
    }
    if (running) invalidate(); else render();
  }

  function setHoldProgress(p) {
    if (destroyed) return;
    p = clamp01(Number(p) || 0);
    if (mode === 'shatter' || p === hold) return;
    hold = p;
    if (running) invalidate(); else render();
  }

  function pulse() {
    if (destroyed || mode !== 'tree') return;
    pulseT0 = clock;
    const S = sizeS(structT(cur));
    const spanX = Math.max(50 * kpx, (T.maxX - T.minX) * unitPx * S * 0.9);
    const hpx = Math.max(40 * kpx, T.bboxH * unitPx * S);
    for (let i = 0; i < NSPARK; i++) {
      const o = i * 5;
      const a = Math.random() * TAU, rr = Math.sqrt(Math.random());
      spk[o] = cx + Math.cos(a) * rr * spanX * 0.5;
      spk[o + 1] = gy - hpx * (cur < 0.08 ? 0.6 : 0.62) + Math.sin(a) * rr * hpx * 0.36;
      spk[o + 2] = (26 + Math.random() * 60) * kpx;
      spk[o + 3] = (0.9 + Math.random() * 1.2) * Math.max(0.8, kpx);
      spk[o + 4] = Math.random() * 0.45;
    }
    if (running) invalidate(); else render();
  }

  function shatter() {
    if (destroyed) return Promise.resolve();
    if (shPromise) return shPromise;
    if (mode === 'bare') return Promise.resolve();
    growing = false;
    beginShatter();
    shPromise = new Promise((res) => { shResolve = res; });
    const p = shPromise;
    const visible = running && W > 0 && !(typeof document !== 'undefined' && document.hidden);
    if (!visible) { finishShatter(); render(); return p; }
    // Safety net: never leave the caller hanging if frames stop arriving.
    shTimer = setTimeout(() => { shTimer = 0; finishShatter(); if (running) invalidate(); else render(); }, (isReduced() ? 0.4 : SHATTER_SECONDS) * 1000 + 700);
    invalidate();
    return p;
  }

  function start() {
    if (destroyed || running) return;
    running = true; lastTs = 0;
    if (W === 0) resize();
    schedule();
  }

  function stop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    lastTs = 0;
  }

  let ro = null;
  function destroy() {
    if (destroyed) return;
    stop();
    if (mode === 'shatter') finishShatter();
    destroyed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    if (typeof window !== 'undefined') window.removeEventListener('resize', resize);
    if (mql) { if (mql.removeEventListener) mql.removeEventListener('change', onMotionChange); else if (mql.removeListener) mql.removeListener(onMotionChange); }
    if (ro) ro.disconnect();
    bloom = []; P = null;
    try { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); } catch (_) { /* canvas gone */ }
  }

  // wiring
  if (typeof window !== 'undefined' && window.matchMedia) {
    mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    osReduced = mql.matches;
    if (mql.addEventListener) mql.addEventListener('change', onMotionChange); else if (mql.addListener) mql.addListener(onMotionChange);
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(canvas); }
  else if (typeof window !== 'undefined') window.addEventListener('resize', resize);

  resize();
  if (autoStart) start();

  return {
    setGrowth,
    setHoldProgress,
    pulse,
    shatter,
    resize,
    start,
    stop,
    destroy,
    /** Draw one frame right now (also works while stopped). */
    render,
    /** Force reduced motion on/off; null follows the OS setting again. */
    setReducedMotion(v) { forcedReduced = (v === null || v === undefined) ? null : !!v; lastTs = 0; if (running) invalidate(); else render(); },
    /** Currently displayed growth (animates toward the target). */
    get growth() { return cur; },
    /** Growth last requested with setGrowth(). */
    get targetGrowth() { return shPending ? shPending.g : target; },
    get isShattering() { return mode === 'shatter'; },
    /** True after shatter() until the next setGrowth(): bare ground, no seed. */
    get isBare() { return mode === 'bare'; },
    get isRunning() { return running; },
    get reducedMotion() { return isReduced(); },
    /** Structure size, handy for tests and perf checks. */
    get stats() { return { branches: nb, leaves: nl, dpr, width: W, height: H }; },
  };
}

export default createTree;

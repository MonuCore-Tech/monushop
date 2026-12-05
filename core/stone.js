'use strict';
// Stone geometry: a stone is a recipe, the outline is regenerated from it.
// Die top curves, shoulders, arcs and shoulder faces, checked against hand-measured stones.
// Stone Builder (docs/SPEC.md). First stone: die bottom at y = 0, centred on x = 0.
const G = require('./geom');

const STYLES = ['Serp Top', 'Half Serp Top', 'Roof Top', 'Oval Top', 'Flat Top'];
const SHOULDERS = ['None', 'Scotia', 'Round', 'Chamfer'];

// Shop presets (spec "Key shop numbers"); editable in settings.
const DEFAULT_RECIPE = {
  style: 'Serp Top',
  dieLength: 36, dieHeight: 20,
  dropL: 1.5, dropR: 1.5, dropLock: true,
  taperL: 0, taperR: 0,
  topOffset: 0,
  shoulder: 'None', shoulderSize: 0.75,
  faces: false,
  includeBase: true, baseLength: 48, baseHeight: 6, baseMargin: 0,
  addVases: false, vaseLength: 5, vaseHeight: 9,
  applyFills: true,
};

// Base lengths go in 6 in steps (the shop's rule). With vases, the base is long enough that each vase has
// 1 in clear on both sides beside the die, rounded up to the next 6 in step; a base already long enough is kept.
const BASE_STEP = 6;
const VASE_CLEAR = 1; // GUESS (from the shop lengthening 48 to 54 for 5 in vases on a 36 in die): confirm
function suggestBaseLength(r) {
  const cur = r.baseLength || 0;
  if (!r.addVases) return cur;
  const need = (r.dieLength || 0) + 2 * ((r.vaseLength || 5) + 2 * VASE_CLEAR);
  if (cur >= need) return cur;
  return Math.ceil(need / BASE_STEP - 1e-9) * BASE_STEP;
}

function normalize(r) {
  const out = { ...DEFAULT_RECIPE, ...(r || {}) };
  if (!STYLES.includes(out.style)) throw new Error(`Unknown top style "${out.style}"`);
  if (!SHOULDERS.includes(out.shoulder)) throw new Error(`Unknown shoulder "${out.shoulder}"`);
  return out;
}

// Picking Half Serp sets the drops to L 0, R = the drop
function pickStyle(recipe, style) {
  const r = { ...recipe, style };
  if (style === 'Half Serp Top') {
    const d = Math.max(recipe.dropL || 0, recipe.dropR || 0) || 3;
    r.dropL = 0; r.dropR = d; r.dropLock = false;
  }
  return r;
}

function toward(px, py, qx, qy, d) {
  const len = Math.hypot(qx - px, qy - py);
  if (len === 0) return [px, py];
  return [px + ((qx - px) * d) / len, py + ((qy - py) * d) / len];
}

// circular arc around (cx,cy) from A to B as one bezier (handle 4/3 tan(theta/4) r)
function arcSeg(cx, cy, ax, ay, bx, by) {
  const r = Math.hypot(ax - cx, ay - cy);
  if (r === 0) return G.L(bx, by);
  const ux = (ax - cx) / r, uy = (ay - cy) / r, vx = (bx - cx) / r, vy = (by - cy) / r;
  let dt = Math.max(-1, Math.min(1, ux * vx + uy * vy));
  let th = Math.atan(Math.sqrt(1 - dt * dt) / (Math.abs(dt) < 1e-7 ? 1e-7 : dt));
  if (th < 0) th += Math.PI;
  const k = (4 / 3) * Math.tan(th / 4) * r;
  let t1x = vx - dt * ux, t1y = vy - dt * uy;
  let n = Math.hypot(t1x, t1y); if (n > 0) { t1x /= n; t1y /= n; }
  let t2x = -(ux - dt * vx), t2y = -(uy - dt * vy);
  n = Math.hypot(t2x, t2y); if (n > 0) { t2x /= n; t2y /= n; }
  return G.C(ax + k * t1x, ay + k * t1y, bx - k * t2x, by - k * t2y, bx, by);
}

function shoulderSeg(segs, corner, px, py, ax, ay, bx, by) {
  if (Math.abs(ax - bx) < 1e-6 && Math.abs(ay - by) < 1e-6) return;
  if (corner === 'Scotia') segs.push(arcSeg(px, py, ax, ay, bx, by));
  else if (corner === 'Round') segs.push(arcSeg(ax + bx - px, ay + by - py, ax, ay, bx, by));
  else segs.push(G.L(bx, by));
}

// S-curve from P to Q, flat at both ends, reversing halfway (handles level with each end, meeting at ix)
function sCurve(px, py, qx, qy, ix) { return G.C(ix, py, ix, qy, qx, qy); }

// Die outline. Returns { path, pts:{sL,sR,tL,tR}, handles:[...], peak:{x,y}, shoulders:{L:{x,y},R:{x,y}} }
function dieOutline(recipe) {
  const r = normalize(recipe);
  let st = r.style;
  const w = r.dieLength, h = r.dieHeight, dL = r.dropL, dR = r.dropR;
  const off = r.topOffset || 0;
  let corner = r.shoulder, cr = r.shoulderSize || 0;
  const x0 = -w / 2, x1 = w / 2;
  const a = x0 + (r.taperL || 0), b = x1 - (r.taperR || 0);
  let mid = (a + b) / 2;
  if (st !== 'Half Serp Top' && st !== 'Flat Top') mid += off;
  if (st === 'Serp Top' && (dL <= 0 || dR <= 0)) st = 'Flat Top';
  if (st === 'Oval Top') corner = 'None';
  const pRx = b, pLx = a;
  const pRy = st === 'Flat Top' ? h : h - dR;
  const pLy = st === 'Flat Top' ? h : h - dL;
  let [sRx, sRy, tRx, tRy] = [pRx, pRy, pRx, pRy];
  let [sLx, sLy, tLx, tLy] = [pLx, pLy, pLx, pLy];
  if (corner !== 'None' && cr > 0) {
    [sRx, sRy] = toward(pRx, pRy, x1, 0, cr);
    [sLx, sLy] = toward(pLx, pLy, x0, 0, cr);
    if (st === 'Roof Top') {
      [tRx, tRy] = toward(pRx, pRy, mid, h, cr);
      [tLx, tLy] = toward(pLx, pLy, mid, h, cr);
    } else {
      tRx = pRx - cr; tLx = pLx + cr;
    }
  }
  const segs = [G.M(x0, 0), G.L(x1, 0), G.L(sRx, sRy)];
  shoulderSeg(segs, corner, pRx, pRy, sRx, sRy, tRx, tRy);
  const handles = [];
  const K = G.K;
  switch (st) {
    case 'Serp Top': {
      const ixR = (tRx + mid) / 2, ixL = (tLx + mid) / 2;
      segs.push(sCurve(tRx, tRy, mid, h, ixR));
      segs.push(sCurve(mid, h, tLx, tLy, ixL));
      handles.push([ixR, tRy], [ixR, h], [ixL, h], [ixL, tLy]);
      break;
    }
    case 'Half Serp Top':
      if (Math.abs(dL - dR) > 0.0001) {
        const ix = (tRx + tLx) / 2;
        segs.push(sCurve(tRx, tRy, tLx, tLy, ix));
        handles.push([ix, tRy], [ix, tLy]);
      } else segs.push(G.L(tLx, tLy));
      break;
    case 'Roof Top':
      segs.push(G.L(mid, h), G.L(tLx, tLy));
      break;
    case 'Oval Top':
      segs.push(G.C(b, h - dR + K * dR, mid + K * (b - mid), h, mid, h));
      segs.push(G.C(mid - K * (mid - a), h, a, h - dL + K * dL, a, h - dL));
      break;
    default:
      segs.push(G.L(tLx, tLy));
  }
  shoulderSeg(segs, corner, pLx, pLy, tLx, tLy, sLx, sLy);
  return {
    path: [G.sub(segs, true)],
    style: st,
    pts: { sL: [sLx, sLy], sR: [sRx, sRy], tL: [tLx, tLy], tR: [tRx, tRy] },
    shoulders: { L: [pLx, pLy], R: [pRx, pRy] },
    peak: [st === 'Half Serp Top' ? (dL <= dR ? pLx : pRx) : mid, h],
    handles,
  };
}

function lineY(x1, y1, x2, y2, x) { return Math.abs(x2 - x1) < 1e-6 ? y1 : y1 + ((y2 - y1) * (x - x1)) / (x2 - x1); }

// Shoulder faces: die split at the two bed lines into top face, shoulder band and body (proof shading)
function shoulderFaces(die, r) {
  const w = r.dieLength, h = r.dieHeight;
  const big = w + h + 10;
  const xa = -w / 2 - big, xb = w / 2 + big;
  const { sL, sR, tL, tR } = die.pts;
  const yLo1 = lineY(sL[0], sL[1], sR[0], sR[1], xa), yLo2 = lineY(sL[0], sL[1], sR[0], sR[1], xb);
  const yUp1 = lineY(tL[0], tL[1], tR[0], tR[1], xa), yUp2 = lineY(tL[0], tL[1], tR[0], tR[1], xb);
  const quads = [
    { nm: 'top', q: [[xa, yUp1], [xb, yUp2], [xb, h + big], [xa, h + big]], fade: [85, 100] },
    { nm: 'band', q: [[xa, yLo1], [xb, yLo2], [xb, yUp2], [xa, yUp1]], fade: [55, 80] },
    { nm: 'body', q: [[xa, -big], [xb, -big], [xb, yLo2], [xa, yLo1]], fade: [80, 100] },
  ];
  return quads.map((f) => ({ name: f.nm, fade: f.fade, path: G.intersection(G.polygon(f.q), die.path) })).filter((f) => f.path.length);
}

// Every piece of a stone (centred on x = 0, die bottom at y = 0), not yet placed in a document
function buildStoneGeometry(recipe) {
  const r = normalize(recipe);
  const die = dieOutline(r);
  const parts = [{ part: 'stone-die', name: 'Stone die', finish: 'Polish', path: die.path }];
  if (r.includeBase) {
    const bl = r.baseLength, bh = r.baseHeight, m = r.baseMargin;
    parts.push({ part: 'stone-base', name: 'Stone base', finish: 'Rock Pitch', path: G.rect(-bl / 2, -bh, bl / 2, 0) });
    if (m > 0) parts.push({ part: 'stone-margin', name: 'Stone margin', finish: 'Polish', path: G.rect(-bl / 2, -m, bl / 2, 0) });
    if (r.addVases) {
      for (const side of [-1, 1]) {
        const cx = side * (r.dieLength / 2 + (bl - r.dieLength) / 4);
        parts.push({ part: 'stone-vase', name: 'Stone vase', finish: 'Polish', side, path: G.rect(cx - r.vaseLength / 2, 0, cx + r.vaseLength / 2, r.vaseHeight) });
      }
    }
  }
  const faces = r.faces && r.shoulder !== 'None' && die.style !== 'Oval Top' ? shoulderFaces(die, r) : [];
  return { recipe: r, die, parts, faces };
}

// Plain-English line under the live preview
function summary(recipe) {
  const r = normalize(recipe);
  const f = (v) => String(Math.round(v * 1000) / 1000);
  let s = `${r.style}: die ${f(r.dieLength)} x ${f(r.dieHeight)} in`;
  if (r.style !== 'Flat Top') s += `, shoulders ${f(r.dieHeight - r.dropL)}${r.dropL !== r.dropR ? ' / ' + f(r.dieHeight - r.dropR) : ''} in, peak ${f(r.dieHeight)} in`;
  if (r.shoulder !== 'None') s += `, ${r.shoulder.toLowerCase()} shoulders ${f(r.shoulderSize)} in`;
  if (r.includeBase) s += `; base ${f(r.baseLength)} x ${f(r.baseHeight)} in${r.baseMargin > 0 ? `, ${f(r.baseMargin)} in margin` : ''}`;
  if (r.addVases) s += `; vases ${f(r.vaseLength)} x ${f(r.vaseHeight)} in`;
  return s + '.';
}

// What's wrong with these numbers (null = fine)
function problem(recipe) {
  const r = normalize(recipe);
  if (!(r.dieLength > 0) || !(r.dieHeight > 0)) return 'Die length and height must be more than 0.';
  if (r.dropL < 0 || r.dropR < 0) return 'Top drop cannot be negative.';
  if (r.style !== 'Flat Top' && Math.max(r.dropL, r.dropR) >= r.dieHeight) return 'Top drop must be less than the die height.';
  if (r.taperL + r.taperR >= r.dieLength) return 'Side tapers are wider than the die.';
  if (r.includeBase && (!(r.baseLength > 0) || !(r.baseHeight > 0))) return 'Base length and height must be more than 0.';
  if (r.includeBase && r.baseLength < r.dieLength) return 'The base is shorter than the die.';
  if (r.includeBase && r.baseMargin >= r.baseHeight) return 'The margin must be less than the base height.';
  if (r.shoulder !== 'None' && r.shoulderSize > Math.min(r.dropL || r.dieHeight, r.dieLength / 4) && r.style === 'Roof Top' && r.shoulderSize * 2 > r.dieLength / 2) return 'Shoulder size is too big for this die.';
  return null;
}

// "1 1/2" / "1-1/2" / "3/4" / "1.5" -> number
function parseInches(text) {
  if (typeof text === 'number') return text;
  const t = String(text || '').trim().replace(/["”]|in$/g, '').trim();
  if (!t) return NaN;
  let m = /^(-?\d+)[\s-]+(\d+)\/(\d+)$/.exec(t);
  if (m) return Math.sign(+m[1] || 1) * (Math.abs(+m[1]) + +m[2] / +m[3]);
  m = /^(-?\d+)\/(\d+)$/.exec(t);
  if (m) return +m[1] / +m[2];
  // feet-inches 3-6 (vendor callouts) are handled by parseFeetInches
  return Number(t);
}
// Vendor die size "3-6 X 0-6 X 2-0" (feet-inches, width x thickness x height) -> inches
function parseVendorSize(text) {
  const parts = String(text).toUpperCase().split('X').map((p) => p.trim());
  const one = (p) => { const m = /^(\d+)-(\d+(?:\.\d+)?)$/.exec(p); return m ? +m[1] * 12 + +m[2] : parseInches(p); };
  const [w, d, h] = parts.map(one);
  return { width: w, thickness: d, height: h };
}

module.exports = { BASE_STEP, VASE_CLEAR, suggestBaseLength, STYLES, SHOULDERS, DEFAULT_RECIPE, normalize, pickStyle, dieOutline, shoulderFaces, buildStoneGeometry, summary, problem, parseInches, parseVendorSize };

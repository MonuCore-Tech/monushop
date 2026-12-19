'use strict';
// Lines the knife would run twice, and lines that cross. Works on flattened cut paths:
// [{ pts: [[x, y], ...], closed, ... }]. A stretch of cut counts as doubled when it runs alongside
// (within tol, nearly parallel) a line that is already being cut. Lines that only meet or cross are not doubles.
const SAME_TOL = 0.003; // in: two cuts closer than this are one cut on the stencil
const PARALLEL = Math.sin((15 * Math.PI) / 180);
const CELL = 0.05;

function segsOf(poly) {
  const pts = poly.closed ? [...poly.pts, poly.pts[0]] : poly.pts;
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 1e-9) out.push({ a, b, len, ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len });
  }
  return out;
}

class SegGrid {
  constructor(tol) { this.tol = tol; this.cells = new Map(); }
  key(i, j) { return i * 1000003 + j; }
  add(s, tag) {
    const t = this.tol;
    const i0 = Math.floor((Math.min(s.a[0], s.b[0]) - t) / CELL), i1 = Math.floor((Math.max(s.a[0], s.b[0]) + t) / CELL);
    const j0 = Math.floor((Math.min(s.a[1], s.b[1]) - t) / CELL), j1 = Math.floor((Math.max(s.a[1], s.b[1]) + t) / CELL);
    const rec = { ...s, tag };
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      let c = this.cells.get(k);
      if (!c) { c = []; this.cells.set(k, c); }
      c.push(rec);
    }
  }
  // is (x, y), running in direction (ux, uy), on a line already in the grid (other than tag `skip`)?
  covered(x, y, ux, uy, skip) {
    const c = this.cells.get(this.key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!c) return false;
    for (const s of c) {
      if (skip != null && s.tag === skip) continue;
      if (Math.abs(ux * s.uy - uy * s.ux) > PARALLEL) continue;
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
      let t = ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / (s.len * s.len);
      t = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - (s.a[0] + t * dx), y - (s.a[1] + t * dy)) <= this.tol) return true;
    }
    return false;
  }
}

function polyArea(pts) { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(a / 2); }
function polyLen(poly) { return segsOf(poly).reduce((s, g) => s + g.len, 0); }

// Length of cut that runs over another path's cut (each doubled stretch counted once per extra pass)
function doubledLength(polys, tol = SAME_TOL, step = 0.005) {
  const grid = new SegGrid(tol);
  polys.forEach((p, k) => { for (const s of segsOf(p)) grid.add(s, k); });
  let total = 0;
  polys.forEach((p, k) => {
    for (const s of segsOf(p)) {
      const n = Math.max(1, Math.ceil(s.len / step));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        if (grid.covered(s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t, s.ux, s.uy, k)) total += s.len / n;
      }
    }
  });
  return total / 2; // both partners of a doubled stretch were counted
}

/**
 * Each line cut once: paths are taken biggest first; any stretch that runs over a line already kept is
 * dropped. A path that loses nothing stays closed; one that loses a stretch comes back as open runs.
 */
// Sample at the 0.003 inch overlap tolerance so short shared runs are not skipped.
function cutOnce(polys, tol = SAME_TOL, step = SAME_TOL) {
  const grid = new SegGrid(tol);
  const order = polys.map((p, i) => ({ p, i, size: p.closed ? polyArea(p.pts) : 0, len: polyLen(p) }))
    .sort((a, b) => (b.p.closed - a.p.closed) || b.size - a.size || b.len - a.len || a.i - b.i);
  const kept = [];
  for (const { p } of order) {
    const segs = segsOf(p);
    if (!segs.length) continue;
    // sample each segment; refine where coverage changes
    const at = (s, t) => [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
    const cov = (s, t) => { const q = at(s, t); return grid.covered(q[0], q[1], s.ux, s.uy, null); };
    const runs = []; // { seg, t0, t1, covered } in path order
    for (let si = 0; si < segs.length; si++) {
      const s = segs[si];
      const n = Math.max(1, Math.ceil(s.len / step));
      let prevT = 0, prevC = cov(s, 0.5 / n);
      for (let i = 1; i < n; i++) {
        const t = (i + 0.5) / n, c = cov(s, t);
        if (c !== prevC) {
          let lo = (i - 0.5) / n, hi = t; // coverage flips between these
          for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (cov(s, mid) === prevC) lo = mid; else hi = mid; }
          runs.push({ seg: si, t0: prevT, t1: (lo + hi) / 2, covered: prevC });
          prevT = (lo + hi) / 2; prevC = c;
        }
      }
      runs.push({ seg: si, t0: prevT, t1: 1, covered: prevC });
    }
    if (!runs.some((r) => r.covered)) { kept.push(p); for (const s of segs) grid.add(s); continue; }
    // stitch the uncovered runs into open polylines (a closed path may wrap past its start)
    let start = runs.findIndex((r) => r.covered);
    const chains = [];
    let cur = null;
    for (let k = 1; k <= runs.length; k++) {
      const r = runs[(start + k) % runs.length];
      if (r.covered) { if (cur) { chains.push(cur); cur = null; } continue; }
      const s = segs[r.seg];
      if (!cur) cur = [at(s, r.t0)];
      cur.push(at(s, r.t1));
    }
    if (cur) chains.push(cur);
    for (const c of chains) {
      const clean = c.filter((q, i) => i === 0 || Math.hypot(q[0] - c[i - 1][0], q[1] - c[i - 1][1]) > 1e-9);
      const poly = { ...p, pts: clean, closed: false };
      if (clean.length < 2 || polyLen(poly) < 2 * tol) continue;
      kept.push(poly);
      for (const s of segsOf(poly)) grid.add(s);
    }
  }
  return kept;
}

// Pairs of cut paths whose lines cross (not just touch)
function crossings(polys, eps = 1e-6) {
  const out = [];
  const segs = polys.map((p) => segsOf(p));
  const boxes = polys.map((p) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of p.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  });
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0) continue;
      let hit = null;
      for (const s of segs[i]) {
        for (const t of segs[j]) {
          const rx = s.b[0] - s.a[0], ry = s.b[1] - s.a[1], qx = t.b[0] - t.a[0], qy = t.b[1] - t.a[1];
          const den = rx * qy - ry * qx;
          if (Math.abs(den) < 1e-12) continue;
          const wx = t.a[0] - s.a[0], wy = t.a[1] - s.a[1];
          const u = (wx * qy - wy * qx) / den, v = (wx * ry - wy * rx) / den;
          const eu = eps / s.len, ev = eps / t.len;
          if (u > eu && u < 1 - eu && v > ev && v < 1 - ev) { hit = [s.a[0] + u * rx, s.a[1] + u * ry]; break; }
        }
        if (hit) break;
      }
      if (hit) out.push({ a: i, b: j, at: hit });
    }
  }
  return out;
}

module.exports = { SAME_TOL, doubledLength, cutOnce, crossings, segsOf };

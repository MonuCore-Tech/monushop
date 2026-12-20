'use strict';
// Geometry core. All units are inches, y up, the first stone's die bottom at y = 0.
//
// A path is an array of subpaths: { closed: boolean, segs: [ {t:'M',x,y}, {t:'L',x,y}, {t:'C',x1,y1,x2,y2,x,y} ] }.
// The first seg of every subpath is 'M'. Curves stay curves until something needs polygons
// (boolean math, offsets, cutting); then they are flattened to a tight tolerance.

const ClipperLib = require('clipper-lib');

const K = 0.5523; // quarter-ellipse handle length (same constant MonuShop uses)
const CLIP_SCALE = 100000; // clipper works in integers: 1 unit = 0.00001 in
const FLAT_TOL = 0.0005; // flattening chord tolerance for boolean math (in)

// ---------- builders ----------
function M(x, y) { return { t: 'M', x, y }; }
function L(x, y) { return { t: 'L', x, y }; }
function C(x1, y1, x2, y2, x, y) { return { t: 'C', x1, y1, x2, y2, x, y }; }

function sub(segs, closed = true) { return { closed, segs }; }

function rect(x0, y0, x1, y1) {
  return [sub([M(x0, y0), L(x0, y1), L(x1, y1), L(x1, y0)], true)];
}

function ellipse(cx, cy, rx, ry) {
  return [sub([
    M(cx + rx, cy),
    C(cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry),
    C(cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy),
    C(cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry),
    C(cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy),
  ], true)];
}

function polygon(pts, closed = true) {
  if (!pts.length) return [];
  const segs = [M(pts[0][0], pts[0][1])];
  for (let i = 1; i < pts.length; i++) segs.push(L(pts[i][0], pts[i][1]));
  return [sub(segs, closed)];
}

function polyline(pts) { return polygon(pts, false); }

function clone(path) { return JSON.parse(JSON.stringify(path)); }

// ---------- transforms ----------
// matrix [a,b,c,d,e,f]: x' = a x + c y + e, y' = b x + d y + f
function mapPt(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
function mulMat(A, B) {
  return [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}
function transform(path, m) {
  return path.map((sp) => ({
    closed: sp.closed,
    segs: sp.segs.map((s) => {
      const [x, y] = mapPt(m, s.x, s.y);
      if (s.t === 'C') {
        const [x1, y1] = mapPt(m, s.x1, s.y1);
        const [x2, y2] = mapPt(m, s.x2, s.y2);
        return { t: 'C', x1, y1, x2, y2, x, y };
      }
      return { t: s.t, x, y };
    }),
  }));
}
function translate(path, dx, dy) { return transform(path, [1, 0, 0, 1, dx, dy]); }
function scaleAbout(path, sx, sy, cx, cy) { return transform(path, [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy]); }
function mirrorX(path, axisX) { return transform(path, [-1, 0, 0, 1, 2 * axisX, 0]); }
function reverseSub(sp) {
  // reverse direction of one subpath
  const segs = sp.segs;
  const n = segs.length;
  if (n === 0) return sp;
  const out = [M(segs[n - 1].x, segs[n - 1].y)];
  for (let i = n - 1; i >= 1; i--) {
    const s = segs[i];
    const prev = segs[i - 1];
    if (s.t === 'C') out.push(C(s.x2, s.y2, s.x1, s.y1, prev.x, prev.y));
    else out.push(L(prev.x, prev.y));
  }
  return { closed: sp.closed, segs: out };
}

// ---------- bezier math ----------
function bez(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}
function bezExtremaT(p0, p1, p2, p3) {
  // roots of derivative in (0,1)
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const ts = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) ts.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      ts.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
    }
  }
  return ts.filter((t) => t > 0 && t < 1);
}

function bbox(path) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const sp of path) {
    let px = 0, py = 0;
    for (const s of sp.segs) {
      if (s.t === 'C') {
        for (const t of bezExtremaT(px, s.x1, s.x2, s.x)) add(bez(px, s.x1, s.x2, s.x, t), bez(py, s.y1, s.y2, s.y, t));
        for (const t of bezExtremaT(py, s.y1, s.y2, s.y)) add(bez(px, s.x1, s.x2, s.x, t), bez(py, s.y1, s.y2, s.y, t));
      }
      add(s.x, s.y);
      px = s.x; py = s.y;
    }
  }
  if (x0 === Infinity) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

function unionBox(boxes) {
  const bs = boxes.filter(Boolean);
  if (!bs.length) return null;
  const x0 = Math.min(...bs.map((b) => b.x0)), y0 = Math.min(...bs.map((b) => b.y0));
  const x1 = Math.max(...bs.map((b) => b.x1)), y1 = Math.max(...bs.map((b) => b.y1));
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

// ---------- flattening ----------
function cubicSteps(x0, y0, s, tol) {
  // number of steps so the chord error stays under tol (standard bound on second differences)
  const ddx = Math.max(Math.abs(x0 - 2 * s.x1 + s.x2), Math.abs(s.x1 - 2 * s.x2 + s.x));
  const ddy = Math.max(Math.abs(y0 - 2 * s.y1 + s.y2), Math.abs(s.y1 - 2 * s.y2 + s.y));
  const dd = Math.hypot(ddx, ddy);
  const n = Math.ceil(Math.sqrt((3 * dd) / (4 * tol)));
  return Math.max(2, Math.min(2000, n));
}

// -> array of { closed, pts:[[x,y],...] } (closed polygons do not repeat the first point)
function flatten(path, tol = FLAT_TOL) {
  const out = [];
  for (const sp of path) {
    const pts = [];
    let px = 0, py = 0;
    for (const s of sp.segs) {
      if (s.t === 'M') { pts.push([s.x, s.y]); }
      else if (s.t === 'L') { pts.push([s.x, s.y]); }
      else if (s.t === 'C') {
        const n = cubicSteps(px, py, s, tol);
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          pts.push([bez(px, s.x1, s.x2, s.x, t), bez(py, s.y1, s.y2, s.y, t)]);
        }
      }
      px = s.x; py = s.y;
    }
    // drop consecutive duplicates
    const clean = [];
    for (const p of pts) {
      const q = clean[clean.length - 1];
      if (!q || Math.abs(q[0] - p[0]) > 1e-9 || Math.abs(q[1] - p[1]) > 1e-9) clean.push(p);
    }
    if (sp.closed && clean.length > 1) {
      const a = clean[0], b = clean[clean.length - 1];
      if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) clean.pop();
    }
    if (clean.length) out.push({ closed: !!sp.closed, pts: clean });
  }
  return out;
}

function polysToPath(polys) {
  return polys.filter((p) => p.pts.length >= 2).map((p) => polygon(p.pts, p.closed !== false)[0]);
}

// ---------- measurements ----------
function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return -a / 2; // positive = counter-clockwise (y up)
}
function area(path) {
  // even-odd style net area of closed subpaths (holes subtract when they wind the other way; uses abs per nesting)
  const polys = flatten(path).filter((p) => p.closed);
  let total = 0;
  for (const p of polys) {
    const a = Math.abs(polyArea(p.pts));
    const inside = polys.filter((q) => q !== p && pointInPoly(p.pts[0], q.pts)).length;
    total += inside % 2 === 0 ? a : -a;
  }
  return total;
}
function pointInPoly(pt, pts) {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pointInPath(path, x, y) {
  // even-odd over all closed subpaths
  let n = 0;
  for (const p of flatten(path)) if (p.closed && pointInPoly([x, y], p.pts)) n++;
  return n % 2 === 1;
}
function pathLength(path, tol = 0.001) {
  let len = 0;
  for (const p of flatten(path, tol)) {
    const pts = p.closed ? [...p.pts, p.pts[0]] : p.pts;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

// ---------- clipper bridge ----------
function toClip(polys) {
  return polys.map((p) => p.pts.map(([x, y]) => ({ X: Math.round(x * CLIP_SCALE), Y: Math.round(y * CLIP_SCALE) })));
}
function fromClip(paths) {
  return paths.filter((p) => p.length >= 3).map((p) => ({ closed: true, pts: p.map((q) => [q.X / CLIP_SCALE, q.Y / CLIP_SCALE]) }));
}
function closedPolys(path, tol) { return flatten(path, tol).filter((p) => p.closed && p.pts.length >= 3); }

function clipOp(type, subj, clip, fillType = ClipperLib.PolyFillType.pftNonZero) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(toClip(closedPolys(subj)), ClipperLib.PolyType.ptSubject, true);
  if (clip) c.AddPaths(toClip(closedPolys(clip)), ClipperLib.PolyType.ptClip, true);
  const solution = new ClipperLib.Paths();
  c.Execute(type, solution, fillType, fillType);
  return polysToPath(fromClip(solution));
}
// Even-odd for anything with holes (rings, letters, combined art)
const EO = ClipperLib.PolyFillType.pftEvenOdd;
function union(a, b) { return clipOp(ClipperLib.ClipType.ctUnion, a, b || [], EO); }
function unionNonzero(path) { return clipOp(ClipperLib.ClipType.ctUnion,path,[],ClipperLib.PolyFillType.pftNonZero); }
function unionAll(paths) {
  // union several shapes, each read even-odd on its own (so ring holes stay holes)
  let acc = [];
  for (const p of paths) acc = clipOp2(ClipperLib.ClipType.ctUnion, acc, p);
  return acc;
}
function clipOp2(type, a, b) {
  // a and b each interpreted even-odd, then combined
  const na = clipOp(ClipperLib.ClipType.ctUnion, a, [], EO);
  const nb = clipOp(ClipperLib.ClipType.ctUnion, b, [], EO);
  return clipOp(type, na, nb, ClipperLib.PolyFillType.pftNonZero);
}
// Union of many shapes in one pass (each read even-odd on its own first)
function unionMany(paths) {
  const list = paths.filter((p) => p && p.length);
  if (!list.length) return [];
  if (list.length === 1) return clipOp(ClipperLib.ClipType.ctUnion, list[0], [], EO);
  const c = new ClipperLib.Clipper();
  for (const p of list) c.AddPaths(toClip(closedPolys(clipOp(ClipperLib.ClipType.ctUnion, p, [], EO))), ClipperLib.PolyType.ptSubject, true);
  const solution = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, solution, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return polysToPath(fromClip(solution));
}
function difference(a, b) { return clipOp2(ClipperLib.ClipType.ctDifference, a, b); }
function intersection(a, b) { return clipOp2(ClipperLib.ClipType.ctIntersection, a, b); }
function xor(a, b) { return clipOp2(ClipperLib.ClipType.ctXor, a, b); }

// Grow (+d) or shrink (-d) a closed shape. join: 'miter' | 'round' | 'square'.
function offset(path, d, join = 'miter', miterLimit = 4) {
  const norm = clipOp(ClipperLib.ClipType.ctUnion, path, [], EO);
  const jt = join === 'round' ? ClipperLib.JoinType.jtRound : join === 'square' ? ClipperLib.JoinType.jtSquare : ClipperLib.JoinType.jtMiter;
  const co = new ClipperLib.ClipperOffset(miterLimit, 0.0002 * CLIP_SCALE);
  co.AddPaths(toClip(closedPolys(norm)), jt, ClipperLib.EndType.etClosedPolygon);
  const sol = new ClipperLib.Paths();
  co.Execute(sol, d * CLIP_SCALE);
  return polysToPath(fromClip(sol));
}
// Band around an open or closed line (stroke -> filled shape). cap: 'butt' | 'round' | 'square'
function strokeToShape(path, width, join = 'round', cap = 'round') {
  const co = new ClipperLib.ClipperOffset(4, 0.0002 * CLIP_SCALE);
  const jt = join === 'round' ? ClipperLib.JoinType.jtRound : join === 'square' ? ClipperLib.JoinType.jtSquare : ClipperLib.JoinType.jtMiter;
  for (const p of flatten(path)) {
    const et = p.closed ? ClipperLib.EndType.etClosedLine
      : cap === 'butt' ? ClipperLib.EndType.etOpenButt : cap === 'square' ? ClipperLib.EndType.etOpenSquare : ClipperLib.EndType.etOpenRound;
    co.AddPath(toClip([p])[0], jt, et);
  }
  const sol = new ClipperLib.Paths();
  co.Execute(sol, (width / 2) * CLIP_SCALE);
  return polysToPath(fromClip(sol));
}
// A ring between offsets dIn and dOut outside the shape (dIn 0 = the shape's own edge)
function ring(path, dIn, dOut, join = 'miter', miterLimit = 4) {
  const outer = offset(path, dOut, join, miterLimit);
  const inner = dIn > 0 ? offset(path, dIn, join, miterLimit) : path;
  return difference(outer, inner);
}

// ---------- probing an outline (Corner Bevel / Frosted Connector) ----------
// Highest point of the shape at x (top edge), or null
function topAt(path, x) {
  let best = null;
  for (const p of flatten(path)) {
    if (!p.closed) continue;
    const pts = p.pts;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xa, ya] = pts[j], [xb, yb] = pts[i];
      if ((xa <= x && xb >= x) || (xb <= x && xa >= x)) {
        const y = Math.abs(xb - xa) < 1e-12 ? Math.max(ya, yb) : ya + ((yb - ya) * (x - xa)) / (xb - xa);
        if (best === null || y > best) best = y;
      }
    }
  }
  return best;
}
// Outer edge at height y on one side (side -1 = left, +1 = right)
function sideAt(path, y, side) {
  let best = null;
  for (const p of flatten(path)) {
    if (!p.closed) continue;
    const pts = p.pts;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xa, ya] = pts[j], [xb, yb] = pts[i];
      if ((ya <= y && yb >= y) || (yb <= y && ya >= y)) {
        const x = Math.abs(yb - ya) < 1e-12 ? (side < 0 ? Math.min(xa, xb) : Math.max(xa, xb)) : xa + ((xb - xa) * (y - ya)) / (yb - ya);
        if (best === null || (side < 0 ? x < best : x > best)) best = x;
      }
    }
  }
  return best;
}

// ---------- svg path text (y flipped for screen) ----------
function toSvgD(path, flipY = true, digits = 4) {
  const f = (v) => +v.toFixed(digits);
  const Y = (y) => f(flipY ? -y : y);
  let d = '';
  for (const sp of path) {
    for (const s of sp.segs) {
      if (s.t === 'M') d += `M${f(s.x)} ${Y(s.y)}`;
      else if (s.t === 'L') d += `L${f(s.x)} ${Y(s.y)}`;
      else d += `C${f(s.x1)} ${Y(s.y1)} ${f(s.x2)} ${Y(s.y2)} ${f(s.x)} ${Y(s.y)}`;
    }
    if (sp.closed) d += 'Z';
  }
  return d;
}

function isClosed(path) { return path.length > 0 && path.every((sp) => sp.closed); }

// ---------- what is inside what ----------
function distToSegment(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}
function distToPolyline(x, y, poly) {
  const pts = poly.closed ? [...poly.pts, poly.pts[0]] : poly.pts;
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(x, y, pts[i - 1], pts[i]));
  return best;
}
// Same outline within tol (direction and start point may differ)
function samePath(a, b, tol = 0.001) {
  const fa = flatten(a, 0.002), fb = flatten(b, 0.002);
  if (fa.length !== fb.length) return false;
  const ba = bbox(a), bb = bbox(b);
  if (!ba || !bb) return false;
  if (Math.abs(ba.x0 - bb.x0) > tol || Math.abs(ba.y0 - bb.y0) > tol || Math.abs(ba.x1 - bb.x1) > tol || Math.abs(ba.y1 - bb.y1) > tol) return false;
  const near = (pts, polys) => pts.every(([x, y]) => polys.some((p) => distToPolyline(x, y, p) <= tol));
  return fa.every((p) => near(p.pts, fb)) && fb.every((p) => near(p.pts, fa));
}

// For closed subpaths: depth (how many of the others hold it) and parent (index of the smallest one that holds it).
// "Holds" is decided by real outline (most of its points inside the other), never by bounding box.
function nest(subs) {
  const polys = subs.map((sp) => { const f = flatten([sp], 0.002)[0]; return f && f.pts.length >= 3 ? f.pts : null; });
  const areas = polys.map((p) => (p ? Math.abs(polyArea(p)) : 0));
  const boxes = polys.map((p) => (p ? bbox(polygon(p)) : null));
  const holds = (j, i) => {
    if (!polys[i] || !polys[j] || areas[j] <= areas[i] * (1 + 1e-9) + 1e-12) return false;
    const bi = boxes[i], bj = boxes[j];
    if (bi.x0 < bj.x0 - 1e-6 || bi.x1 > bj.x1 + 1e-6 || bi.y0 < bj.y0 - 1e-6 || bi.y1 > bj.y1 + 1e-6) return false;
    const pts = polys[i];
    const n = Math.min(9, pts.length);
    let inside = 0;
    for (let k = 0; k < n; k++) if (pointInPoly(pts[Math.floor((k * pts.length) / n)], polys[j])) inside++;
    return inside * 2 > n;
  };
  return subs.map((_, i) => {
    let depth = 0, parent = -1;
    for (let j = 0; j < subs.length; j++) {
      if (j === i || !holds(j, i)) continue;
      depth++;
      if (parent < 0 || areas[j] < areas[parent]) parent = j;
    }
    return { depth, parent, area: areas[i] };
  });
}

// Split a shape into its separate pieces: each outer outline with its own holes (islands in holes are pieces too)
function components(path) {
  const closed = path.filter((sp) => sp.closed);
  const info = nest(closed);
  const out = [];
  const byOuter = new Map();
  closed.forEach((sp, i) => { if (info[i].depth % 2 === 0) { const c = [sp]; byOuter.set(i, c); out.push(c); } });
  closed.forEach((sp, i) => { if (info[i].depth % 2 === 1 && byOuter.has(info[i].parent)) byOuter.get(info[i].parent).push(sp); });
  return out;
}

// A point that lies inside the filled shape (even-odd), or null
function interiorPoint(path) {
  for (const p of flatten(path, 0.002)) {
    if (!p.closed || p.pts.length < 3) continue;
    const pts = p.pts;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-4) continue;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      for (const e of [2e-4, -2e-4, 2e-3, -2e-3]) if (pointInPath(path, mx + nx * e, my + ny * e)) return [mx + nx * e, my + ny * e];
    }
  }
  return null;
}

// Drop hairline slivers left by shape math: subpaths whose average width (area / half the perimeter) is under minWidth
function dropSlivers(path, minWidth = 0.0005) {
  return path.filter((sp) => {
    if (!sp.closed) return true;
    const f = flatten([sp])[0];
    if (!f || f.pts.length < 3) return false;
    const a = Math.abs(polyArea(f.pts));
    let per = 0;
    for (let i = 0; i < f.pts.length; i++) { const p = f.pts[i], q = f.pts[(i + 1) % f.pts.length]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); }
    return per > 0 && (2 * a) / per >= minWidth;
  });
}

function nodes(path) {
  // every on-curve node with its subpath/seg index (node editing)
  const out = [];
  path.forEach((sp, i) => sp.segs.forEach((s, j) => out.push({ sub: i, seg: j, x: s.x, y: s.y, t: s.t })));
  return out;
}
function moveNode(path, subIdx, segIdx, dx, dy) {
  const p = clone(path);
  const sp = p[subIdx];
  const segs = sp.segs;
  const last = segs.length - 1;
  const shift = (i) => {
    const s = segs[i];
    s.x += dx; s.y += dy;
    if (s.t === 'C') { s.x2 += dx; s.y2 += dy; } // the handle coming into this node
    const next = segs[i + 1];
    if (next && next.t === 'C') { next.x1 += dx; next.y1 += dy; } // the handle leaving it
  };
  shift(segIdx);
  if (sp.closed) {
    const a = segs[0], b = segs[last];
    const same = (u, v) => Math.abs(u.x - v.x) < 1e-9 && Math.abs(u.y - v.y) < 1e-9;
    // a closed curve whose last segment lands back on its start: that point is one node, move both ends
    if (segIdx === 0 && last > 0 && same({ x: a.x - dx, y: a.y - dy }, b)) shift(last);
    else if (segIdx === last && last > 0 && same({ x: b.x - dx, y: b.y - dy }, a)) shift(0);
    // the start node's leaving handle (first curve) is handled by shift(0); a closing curve back to the
    // start keeps its own incoming handle (moved by shift(last) above)
  }
  return p;
}

module.exports = {
  K, CLIP_SCALE, FLAT_TOL, M, L, C, sub, rect, ellipse, polygon, polyline, clone,
  mapPt, mulMat, transform, translate, scaleAbout, mirrorX, reverseSub,
  bez, bbox, unionBox, flatten, polysToPath, polyArea, area, pointInPoly, pointInPath, pathLength,
  union, unionAll, unionNonzero, unionMany, difference, intersection, xor, offset, strokeToShape, ring,
  topAt, sideAt, toSvgD, isClosed, nodes, moveNode,
  distToSegment, distToPolyline, samePath, nest, components, interiorPoint, dropSlivers,
};

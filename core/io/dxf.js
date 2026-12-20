'use strict';
// DXF in and out.
// Import: lines, polylines (with bulge arcs), circles, arcs, ellipses, splines and block inserts -> paths in inches, y up.
// Export: DXF R12 (AC1009) with the same layers MonuDraw writes (TEXT, PANELS, ART, DIE, BASE), every outline
// as a POLYLINE/VERTEX/SEQEND so old sign-shop and stencil software can read it.
const G = require('../geom');

// ---------- reading group-code pairs ----------
function readPairs(text) {
  const lines = String(text).split(/\r\n|\r|\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) { i -= 1; continue; } // resync on junk line
    pairs.push([code, lines[i + 1].trim()]);
  }
  return pairs;
}

// Split pairs into sections -> { NAME: [entity, ...] } where entity = { type, codes:[[c,v],...] }
function sections(pairs) {
  const out = {};
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION' && pairs[i + 1] && pairs[i + 1][0] === 2) {
      const name = pairs[i + 1][1];
      i += 2;
      const ents = [];
      let cur = null;
      while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC')) {
        const [c, v] = pairs[i];
        if (c === 0) { cur = { type: v, codes: [] }; ents.push(cur); }
        else if (cur) cur.codes.push([c, v]);
        else { cur = { type: '', codes: [[c, v]] }; ents.push(cur); } // header variables before first 0
        i++;
      }
      out[name] = ents;
    }
    i++;
  }
  return out;
}

const getNum = (e, code, def = 0) => { const p = e.codes.find((c) => c[0] === code); return p ? parseFloat(p[1]) : def; };
const getStr = (e, code, def = '') => { const p = e.codes.find((c) => c[0] === code); return p ? p[1] : def; };
const allNum = (e, code) => e.codes.filter((c) => c[0] === code).map((c) => parseFloat(c[1]));

// ---------- curves -> cubic beziers ----------
// Parametric arc (pt(t), der(t)) from t0 to t1 as cubics, each spanning at most 90 degrees of parameter.
function paramArc(pt, der, t0, t1) {
  const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-9));
  const d = (t1 - t0) / n;
  const k = (4 / 3) * Math.tan(d / 4);
  const segs = [];
  for (let i = 0; i < n; i++) {
    const a = t0 + i * d, b = a + d;
    const p0 = pt(a), p3 = pt(b), d0 = der(a), d3 = der(b);
    segs.push(G.C(p0[0] + k * d0[0], p0[1] + k * d0[1], p3[0] - k * d3[0], p3[1] - k * d3[1], p3[0], p3[1]));
  }
  return segs;
}
function circleArc(cx, cy, r, a0, a1) {
  return paramArc((t) => [cx + r * Math.cos(t), cy + r * Math.sin(t)], (t) => [-r * Math.sin(t), r * Math.cos(t)], a0, a1);
}
// Bulge segment from p to q (bulge = tan(sweep/4), positive = counter-clockwise)
function bulgeSegs(p, q, bulge) {
  if (!bulge || Math.abs(bulge) < 1e-9) return [G.L(q[0], q[1])];
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (chord < 1e-12) return [];
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  const h = r * Math.cos(Math.abs(theta) / 2); // distance from chord midpoint to centre
  const ux = (q[0] - p[0]) / chord, uy = (q[1] - p[1]) / chord;
  // centre lies left of p->q for ccw arcs (h turns negative past 180 degrees, moving it to the right)
  const side = bulge > 0 ? 1 : -1;
  const cx = mx - uy * h * side, cy = my + ux * h * side;
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  const segs = circleArc(cx, cy, Math.abs(r), a0, a0 + theta);
  const last = segs[segs.length - 1];
  last.x = q[0]; last.y = q[1];
  return segs;
}
function polyWithBulges(verts, closed) {
  // verts: [{x,y,b}]
  if (verts.length < 1) return [];
  const segs = [G.M(verts[0].x, verts[0].y)];
  const n = verts.length;
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const a = verts[i], b = verts[(i + 1) % n];
    if (closed && i === n - 1 && Math.hypot(a.x - b.x, a.y - b.y) < 1e-12) break;
    const s = bulgeSegs([a.x, a.y], [b.x, b.y], a.b || 0);
    // closing straight segment is implicit in a closed subpath
    if (closed && i === n - 1 && s.length === 1 && s[0].t === 'L') break;
    segs.push(...s);
  }
  return [G.sub(segs, closed)];
}

// ---------- splines ----------
function deBoor(k, degree, ctrl, weights, knots, t) {
  // ctrl: [[x,y]], homogeneous with weights
  const d = [];
  for (let j = 0; j <= degree; j++) {
    const idx = j + k - degree;
    const w = weights ? weights[idx] : 1;
    d.push([ctrl[idx][0] * w, ctrl[idx][1] * w, w]);
  }
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = j + k - degree;
      const den = knots[i + degree - r + 1] - knots[i];
      const a = den === 0 ? 0 : (t - knots[i]) / den;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1], (1 - a) * d[j - 1][2] + a * d[j][2]];
    }
  }
  const p = d[degree];
  return [p[0] / p[2], p[1] / p[2]];
}
function splinePoints(e, tol) {
  const degree = getNum(e, 71, 3);
  const knots = allNum(e, 40);
  let weights = allNum(e, 41);
  const xs = allNum(e, 10), ys = allNum(e, 20);
  const ctrl = xs.map((x, i) => [x, ys[i] || 0]);
  if (ctrl.length > degree && knots.length === ctrl.length + degree + 1) {
    if (weights.length !== ctrl.length) weights = null;
    const pts = [];
    const n = ctrl.length;
    for (let k = degree; k < n; k++) {
      const t0 = knots[k], t1 = knots[k + 1];
      if (t1 <= t0) continue;
      let len = 0;
      for (let j = k - degree; j < k; j++) len += Math.hypot(ctrl[j + 1][0] - ctrl[j][0], ctrl[j + 1][1] - ctrl[j][1]);
      const steps = Math.max(8, Math.min(2000, Math.ceil(Math.sqrt(len / tol) * 2)));
      for (let s = pts.length ? 1 : 0; s <= steps; s++) {
        const t = s === steps ? t1 - 1e-12 * (t1 - t0) : t0 + ((t1 - t0) * s) / steps;
        pts.push(deBoor(k, degree, ctrl, weights, knots, t));
      }
    }
    return { pts, smooth: false };
  }
  const fx = allNum(e, 11), fy = allNum(e, 21);
  if (fx.length >= 2) return { pts: fx.map((x, i) => [x, fy[i] || 0]), smooth: true };
  return { pts: ctrl, smooth: false };
}
// Catmull-Rom through fit points as cubic beziers
function smoothThrough(pts, closed) {
  const n = pts.length;
  const segs = [G.M(pts[0][0], pts[0][1])];
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    segs.push(G.C(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]));
  }
  return [G.sub(segs, closed)];
}

const UNITS = { 0: ['in', 1], 1: ['in', 1], 2: ['ft', 12], 4: ['mm', 1 / 25.4], 5: ['cm', 1 / 2.54], 6: ['m', 1 / 0.0254] };

/**
 * Import a DXF drawing.
 * @param {string} text
 * @returns {{shapes:Array<{path,closed:boolean,layer:string}>, units:string, warnings:string[]}}
 */
function importDxf(text) {
  const warnings = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  const secs = sections(readPairs(text));
  // units
  let unitsCode = 0;
  const hdr = secs.HEADER || [];
  for (let i = 0; i < hdr.length; i++) {
    const e = hdr[i];
    const at = e.codes.findIndex((c) => c[0] === 9 && c[1] === '$INSUNITS');
    if (at >= 0) { const v = e.codes[at + 1]; if (v) unitsCode = parseInt(v[1], 10) || 0; }
  }
  const [units, toIn] = UNITS[unitsCode] || ['in', 1];
  if (!UNITS[unitsCode]) warn(`Unknown drawing units (code ${unitsCode}); read as inches.`);

  // blocks: name -> { base:[x,y], ents:[...] }
  const blocks = new Map();
  let curBlock = null;
  for (const e of secs.BLOCKS || []) {
    if (e.type === 'BLOCK') { curBlock = { name: getStr(e, 2), base: [getNum(e, 10), getNum(e, 20)], ents: [] }; blocks.set(curBlock.name, curBlock); }
    else if (e.type === 'ENDBLK') curBlock = null;
    else if (curBlock) curBlock.ents.push(e);
  }

  const shapes = [];
  function walk(ents, m, inheritLayer, depth) {
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      let layer = getStr(e, 8, '0');
      if (layer === '0' && inheritLayer) layer = inheritLayer;
      const ocsFlip = getNum(e, 230, 1) < 0; // 2D entities drawn with a reversed extrusion are mirrored in x
      const om = ocsFlip ? G.mulMat(m, [-1, 0, 0, 1, 0, 0]) : m;
      let path = null;
      switch (e.type) {
        case 'LINE':
          path = G.polyline([[getNum(e, 10), getNum(e, 20)], [getNum(e, 11), getNum(e, 21)]]);
          break;
        case 'LWPOLYLINE': {
          const verts = [];
          for (const [c, v] of e.codes) {
            if (c === 10) verts.push({ x: parseFloat(v), y: 0, b: 0 });
            else if (c === 20 && verts.length) verts[verts.length - 1].y = parseFloat(v);
            else if (c === 42 && verts.length) verts[verts.length - 1].b = parseFloat(v);
          }
          path = polyWithBulges(verts, (getNum(e, 70) & 1) === 1);
          path = G.transform(path, om); emitT(path, layer); path = null;
          break;
        }
        case 'POLYLINE': {
          const flags = getNum(e, 70);
          const verts = [];
          let j = i + 1;
          for (; j < ents.length && ents[j].type === 'VERTEX'; j++) {
            const v = ents[j];
            if (getNum(v, 70) & 16) continue; // spline frame control point
            verts.push({ x: getNum(v, 10), y: getNum(v, 20), b: getNum(v, 42) });
          }
          if (ents[j] && ents[j].type === 'SEQEND') i = j; else i = j - 1;
          if (flags & (16 | 64)) { warn('3D mesh polylines were skipped.'); break; }
          emitT(G.transform(polyWithBulges(verts, (flags & 1) === 1), om), layer);
          break;
        }
        case 'CIRCLE': {
          const r = getNum(e, 40);
          if (r > 0) emitT(G.transform(G.ellipse(getNum(e, 10), getNum(e, 20), r, r), om), layer);
          break;
        }
        case 'ARC': {
          const cx = getNum(e, 10), cy = getNum(e, 20), r = getNum(e, 40);
          let a0 = (getNum(e, 50) * Math.PI) / 180, a1 = (getNum(e, 51) * Math.PI) / 180;
          while (a1 <= a0) a1 += 2 * Math.PI;
          const segs = circleArc(cx, cy, r, a0, a1);
          emitT(G.transform([G.sub([G.M(cx + r * Math.cos(a0), cy + r * Math.sin(a0)), ...segs], false)], om), layer);
          break;
        }
        case 'ELLIPSE': {
          const cx = getNum(e, 10), cy = getNum(e, 20), mx = getNum(e, 11), my = getNum(e, 21), ratio = getNum(e, 40, 1);
          let t0 = getNum(e, 41, 0), t1 = getNum(e, 42, 2 * Math.PI);
          while (t1 <= t0) t1 += 2 * Math.PI;
          const nx = -my * ratio, ny = mx * ratio;
          const pt = (t) => [cx + mx * Math.cos(t) + nx * Math.sin(t), cy + my * Math.cos(t) + ny * Math.sin(t)];
          const der = (t) => [-mx * Math.sin(t) + nx * Math.cos(t), -my * Math.sin(t) + ny * Math.cos(t)];
          const full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-6;
          const p0 = pt(t0);
          const segs = paramArc(pt, der, t0, t1);
          if (full) { const l = segs[segs.length - 1]; l.x = p0[0]; l.y = p0[1]; }
          emitT(G.transform([G.sub([G.M(p0[0], p0[1]), ...segs], full)], om), layer);
          break;
        }
        case 'SPLINE': {
          const closed = (getNum(e, 70) & 1) === 1;
          const { pts, smooth } = splinePoints(e, 0.0005 / toIn);
          if (pts.length < 2) break;
          let p;
          if (smooth) p = smoothThrough(pts, closed);
          else {
            const q = pts.slice();
            const a = q[0], b = q[q.length - 1];
            const isClosed = closed || Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
            if (isClosed && q.length > 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) q.pop();
            p = G.polygon(q, isClosed);
          }
          emitT(G.transform(p, m), layer);
          break;
        }
        case 'INSERT': {
          const b = blocks.get(getStr(e, 2));
          if (!b) { warn(`Block "${getStr(e, 2)}" not found; insert skipped.`); break; }
          if (depth > 16) { warn('Blocks nested too deep; some skipped.'); break; }
          const sx = getNum(e, 41, 1), sy = getNum(e, 42, 1), rot = (getNum(e, 50) * Math.PI) / 180;
          const c = Math.cos(rot), s = Math.sin(rot);
          const cols = Math.max(1, getNum(e, 70, 1)), rows = Math.max(1, getNum(e, 71, 1));
          const dc = getNum(e, 44), dr = getNum(e, 45);
          for (let r = 0; r < rows; r++) {
            for (let k = 0; k < cols; k++) {
              let bm = [1, 0, 0, 1, getNum(e, 10), getNum(e, 20)];
              bm = G.mulMat(bm, [c, s, -s, c, 0, 0]);
              bm = G.mulMat(bm, [1, 0, 0, 1, k * dc, r * dr]);
              bm = G.mulMat(bm, [sx, 0, 0, sy, 0, 0]);
              bm = G.mulMat(bm, [1, 0, 0, 1, -b.base[0], -b.base[1]]);
              walk(b.ents, G.mulMat(om, bm), layer, depth + 1);
            }
          }
          break;
        }
        case 'TEXT': case 'MTEXT': case 'ATTRIB': case 'ATTDEF':
          warn('DXF text was skipped; explode text to outlines before exporting.'); break;
        case 'HATCH': case 'SOLID': warn('Hatches and solids were skipped (their outlines usually exist as separate lines).'); break;
        case 'DIMENSION': case 'LEADER': case 'MLEADER': warn('Dimensions and leaders were skipped.'); break;
        case 'VERTEX': case 'SEQEND': case 'POINT': case '': break;
        default: warn(`DXF entity type ${e.type} was skipped.`);
      }
      if (path) emitT(G.transform(path, m), layer);
    }
  }
  function emitT(path, layer) {
    if (!path.length || path[0].segs.length < 2) return;
    const p = toIn === 1 ? path : G.transform(path, [toIn, 0, 0, toIn, 0, 0]);
    shapes.push({ path: p, closed: p.every((sp) => sp.closed), layer });
  }
  walk(secs.ENTITIES || [], [1, 0, 0, 1, 0, 0], null, 0);
  if (!shapes.length) warnings.push('No drawable lines or curves were found in the DXF.');
  return { shapes, units, warnings };
}

// ---------- export ----------
const EXPORT_LAYERS = [
  { name: '0', color: 7 }, { name: 'TEXT', color: 1 }, { name: 'PANELS', color: 3 },
  { name: 'ART', color: 5 }, { name: 'DIE', color: 7 }, { name: 'BASE', color: 8 },
];

/** Which DXF layer an object goes on, or null when MonuDraw leaves it out. */
function dxfLayerFor(o) {
  if (o.type === 'image') return null;
  const part = o.part || '';
  if (part.startsWith('shade-') || part === 'stone-vase' || part === 'art-vase' || part === 'art-flowers') return null;
  if (o.type === 'text') return 'TEXT';
  if (part === 'stone-die') return 'DIE';
  if (part === 'stone-base' || part === 'stone-margin') return 'BASE';
  if (part.startsWith('panel-') || part === 'engaged-background' || part.startsWith('ceramic-')) return 'PANELS';
  return 'ART';
}

/**
 * Export the active page as an R12 DXF string (inches, y up).
 * @param {Doc} doc
 * @param {{tolerance?:number, objects?:Array}} [opts]
 */
function exportDxf(doc, opts = {}) {
  if (doc.allPages().some(o => o.type === 'text' && require('../monufont').isNativeName(o.font))) {
    throw new Error('MonuFont Studio v1 lettering is draft-only. Remove it or choose an engraving-ready font before DXF export.');
  }
  const tol = opts.tolerance || 0.001;
  const out = [];
  const pair = (c, v) => { out.push(String(c).padStart(3, ' ')); out.push(String(v)); };
  const f = (v) => (Math.abs(v) < 0.00005 ? 0 : v).toFixed(4);
  pair(0, 'SECTION'); pair(2, 'HEADER');
  pair(9, '$ACADVER'); pair(1, 'AC1009');
  pair(9, '$INSUNITS'); pair(70, 1);
  pair(0, 'ENDSEC');
  pair(0, 'SECTION'); pair(2, 'TABLES');
  pair(0, 'TABLE'); pair(2, 'LTYPE'); pair(70, 1);
  pair(0, 'LTYPE'); pair(2, 'CONTINUOUS'); pair(70, 0); pair(3, 'Solid line'); pair(72, 65); pair(73, 0); pair(40, '0.0');
  pair(0, 'ENDTAB');
  pair(0, 'TABLE'); pair(2, 'LAYER'); pair(70, EXPORT_LAYERS.length);
  for (const l of EXPORT_LAYERS) { pair(0, 'LAYER'); pair(2, l.name); pair(70, 0); pair(62, l.color); pair(6, 'CONTINUOUS'); }
  pair(0, 'ENDTAB');
  pair(0, 'ENDSEC');
  pair(0, 'SECTION'); pair(2, 'ENTITIES');
  const objs = opts.objects || doc.objects;
  for (const o of objs) {
    const lay = doc.layer ? doc.layer(o.layer) : null;
    if (lay && lay.visible === false) continue;
    const L = dxfLayerFor(o);
    if (!L) continue;
    const path = doc.geometry(o);
    for (const poly of G.flatten(path, tol)) {
      if (poly.pts.length < 2) continue;
      pair(0, 'POLYLINE'); pair(8, L); pair(66, 1); pair(10, '0.0'); pair(20, '0.0'); pair(30, '0.0'); pair(70, poly.closed ? 1 : 0);
      for (const [x, y] of poly.pts) { pair(0, 'VERTEX'); pair(8, L); pair(10, f(x)); pair(20, f(y)); pair(30, '0.0'); }
      pair(0, 'SEQEND'); pair(8, L);
    }
  }
  pair(0, 'ENDSEC');
  pair(0, 'EOF');
  return out.join('\n') + '\n';
}

/** Layer names defined in the LAYER table. */
function parseDxfLayers(text) {
  const t = (sections(readPairs(text)).TABLES) || [];
  const names = [];
  let inLayer = false;
  for (const e of t) {
    if (e.type === 'TABLE') inLayer = getStr(e, 2) === 'LAYER';
    else if (e.type === 'ENDTAB') inLayer = false;
    else if (inLayer && e.type === 'LAYER') names.push(getStr(e, 2));
  }
  return names;
}

/** Set of layer names used by entities in the ENTITIES section. */
function dxfEntityLayers(text) {
  const set = new Set();
  for (const e of sections(readPairs(text)).ENTITIES || []) { const l = e.codes.find((c) => c[0] === 8); if (l) set.add(l[1]); }
  return set;
}

module.exports = { importDxf, exportDxf, parseDxfLayers, dxfEntityLayers, dxfLayerFor, bulgeSegs, EXPORT_LAYERS };

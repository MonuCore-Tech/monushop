'use strict';
// Cut prep: Cut Page, Cut Check, Open Ends, Remove Doubles, Specks, Join Lines.
const G = require('../geom');
const L = require('../tools/lettering');

const SPECK = 0.09;

function printable(doc, o) { const l = doc.layer(o.layer); return !l || (l.visible !== false && l.printable !== false); }

// Cut Page: copy everything (or the given ids) to a new "PLOT mm-dd-yyyy" page as plain outlines.
// Proof shading (chamfer and shoulder faces) and photos are left off; text becomes curves; connectors and panels stay.
function plotPage(doc, ids, date = new Date()) {
  return doc.transaction('Cut Page', () => {
    const src = (ids && ids.length ? doc.expand(ids).map((id) => doc.get(id)) : doc.objects.slice()).filter((o) => o && printable(doc, o));
    const name = `PLOT ${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}-${date.getFullYear()}`;
    const shapes = [];
    for (const o of src) {
      if (o.type === 'image') continue;
      if ((o.part || '').startsWith('shade-')) continue;
      if (o.part === 'panel-guide') continue;
      if (o.type === 'text') { for (const s of L.textToShapes(doc, o)) shapes.push(s); continue; }
      if (o.type === 'shape') {
        // an outline that should be cut as a band must go through Outline to Shape first; plain outlines cut as lines
        shapes.push({ type: 'shape', path: G.clone(o.path), part: o.part, finish: o.finish, finishId: o.finishId, stoneId: o.stoneId, name: o.name, sourceId: o.id });
      }
    }
    doc.addPage(name);
    for (const s of shapes) {
      // fills and effects stripped: plain hairline outlines; the finish tag stays on the shape
      doc.add({ ...s, id: undefined, layer: doc.activeLayer, fill: null, fillPlot: null, stroke: { width: 0.003, color: '#000000' }, plot: true });
    }
    return { page: doc.pageIndex, name, count: shapes.length };
  });
}

function openShapes(doc, ids) {
  const out = [];
  for (const o of objectsFor(doc, ids)) {
    if (o.type !== 'shape') continue;
    o.path.forEach((sp, i) => {
      if (sp.closed) return;
      const a = sp.segs[0], b = sp.segs[sp.segs.length - 1];
      out.push({ id: o.id, sub: i, ends: [[a.x, a.y], [b.x, b.y]] });
    });
  }
  return out;
}

function objectsFor(doc, ids) {
  return (ids && ids.length ? doc.expand(ids).map((id) => doc.get(id)) : doc.objects).filter((o) => o && printable(doc, o));
}

// same outline within tol (stacked copies)
function sameShape(a, b, tol) {
  const fa = G.flatten(a, 0.002), fb = G.flatten(b, 0.002);
  if (fa.length !== fb.length) return false;
  const ba = G.bbox(a), bb = G.bbox(b);
  if (!ba || !bb) return false;
  if (Math.abs(ba.x0 - bb.x0) > tol || Math.abs(ba.y0 - bb.y0) > tol || Math.abs(ba.x1 - bb.x1) > tol || Math.abs(ba.y1 - bb.y1) > tol) return false;
  // every point of a lies on b's outline and vice versa (direction/start point may differ)
  const near = (pts, polys) => pts.every(([x, y]) => polys.some((p) => distToPoly(x, y, p) <= tol));
  return fa.every((p) => near(p.pts, fb)) && fb.every((p) => near(p.pts, fa));
}
function distToPoly(x, y, poly) {
  const pts = poly.closed ? [...poly.pts, poly.pts[0]] : poly.pts;
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distSeg(x, y, pts[i - 1], pts[i]));
  if (pts.length === 1) best = Math.hypot(x - pts[0][0], y - pts[0][1]);
  return best;
}
function distSeg(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

function duplicates(doc, ids, tol = 0.001) {
  const shapes = objectsFor(doc, ids).filter((o) => o.type === 'shape');
  const dupes = [];
  for (let i = 0; i < shapes.length; i++) {
    if (dupes.includes(shapes[i].id)) continue;
    for (let j = i + 1; j < shapes.length; j++) {
      if (dupes.includes(shapes[j].id)) continue;
      if (sameShape(shapes[i].path, shapes[j].path, tol)) dupes.push(shapes[j].id);
    }
  }
  return dupes;
}
function removeDuplicates(doc, ids, tol = 0.001) {
  const d = duplicates(doc, ids, tol);
  if (d.length) doc.transaction('Remove Doubles', () => doc.remove(d));
  return d.length;
}

// Specks: pieces smaller than 0.09 in both ways (each separate piece of a shape counts)
function specks(doc, ids, size = SPECK) {
  const out = [];
  for (const o of objectsFor(doc, ids)) {
    if (o.type !== 'shape') continue;
    o.path.forEach((sp, i) => { const b = G.bbox([sp]); if (b && b.w < size && b.h < size) out.push({ id: o.id, sub: i, w: b.w, h: b.h }); });
  }
  return out;
}
function deleteSmall(doc, ids, size = SPECK) {
  const sp = specks(doc, ids, size);
  if (!sp.length) return 0;
  doc.transaction('Delete Small', () => {
    const bySub = new Map();
    for (const s of sp) { if (!bySub.has(s.id)) bySub.set(s.id, new Set()); bySub.get(s.id).add(s.sub); }
    for (const [id, subs] of bySub) {
      const o = doc.get(id);
      o.path = o.path.filter((_, i) => !subs.has(i));
      if (!o.path.length) doc.remove([id]);
    }
  });
  return sp.length;
}

// One pass before anything goes to the cutter
function cutCheck(doc, ids) {
  const objs = objectsFor(doc, ids);
  const open = openShapes(doc, ids);
  const dupes = duplicates(doc, ids);
  const small = specks(doc, ids);
  const liveText = objs.filter((o) => o.type === 'text').length;
  const bitmaps = objs.filter((o) => o.type === 'image').length;
  const pass = open.length + dupes.length + small.length + liveText + bitmaps === 0;
  const mark = (ok) => (ok ? '[OK]  ' : '[!!]  ');
  const lines = [
    pass ? 'PASS - ready to cut' : 'FIX BEFORE CUTTING',
    `${mark(!open.length)}Open shapes: ${open.length}`,
    `${mark(!dupes.length)}Stacked duplicates: ${dupes.length}${dupes.length ? '  (run Remove Doubles)' : ''}`,
    `${mark(!small.length)}Specks under ${SPECK} in: ${small.length}${small.length ? '  (run Specks)' : ''}`,
    `${mark(!liveText)}Live text not converted: ${liveText}${liveText ? '  (run Cut Page)' : ''}`,
    `${mark(!bitmaps)}Photos/bitmaps: ${bitmaps}`,
  ];
  return { pass, open, duplicates: dupes, specks: small, liveText, bitmaps, report: lines.join('\n') };
}

// Join Lines: join loose line ends in passes (small, medium, then up to ~1 in), close what closes, then Auto Finish
function dxfFix(doc, ids, passes = [0.005, 0.05, 1]) {
  return doc.transaction('Join Lines', () => {
    const objs = objectsFor(doc, ids).filter((o) => o.type === 'shape');
    // every subpath as a polyline (curves kept as segments)
    let subs = [];
    for (const o of objs) for (const sp of o.path) subs.push(G.clone(sp));
    let joined = 0, closed = 0;
    const endP = (sp, which) => { const s = which ? sp.segs[sp.segs.length - 1] : sp.segs[0]; return [s.x, s.y]; };
    const reverse = (sp) => G.reverseSub(sp);
    for (const tol of passes) {
      let changed = true;
      while (changed) {
        changed = false;
        // close paths whose own ends meet
        for (const sp of subs) {
          if (sp.closed || sp.segs.length < 3) continue;
          const a = endP(sp, 0), b = endP(sp, 1);
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol) {
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) sp.segs.pop(), sp.segs.push(G.L(a[0], a[1]));
            sp.closed = true; closed++; changed = true;
          }
        }
        // join the nearest pair of open ends within tol
        let best = null;
        const open = subs.filter((s) => !s.closed);
        for (let i = 0; i < open.length; i++) {
          for (let j = i + 1; j < open.length; j++) {
            for (const ei of [0, 1]) for (const ej of [0, 1]) {
              const p = endP(open[i], ei), q = endP(open[j], ej);
              const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
              if (d <= tol && (!best || d < best.d)) best = { i, j, ei, ej, d };
            }
          }
        }
        if (best) {
          let A = open[best.i], B = open[best.j];
          if (best.ei === 0) A = reverse(A); // A must end at the join
          if (best.ej === 1) B = reverse(B); // B must start at the join
          const merged = { closed: false, segs: [...A.segs, ...B.segs.slice(1).map((s, k) => (k === 0 && best.d < 1e-9 ? s : s))] };
          if (best.d >= 1e-9) merged.segs.splice(A.segs.length, 0, G.L(B.segs[0].x, B.segs[0].y));
          subs = subs.filter((s) => s !== open[best.i] && s !== open[best.j]);
          subs.push(merged);
          joined++; changed = true;
        }
      }
    }
    const stillOpen = subs.filter((s) => !s.closed).length;
    // put the fixed line work back as one shape per closed piece group, then Auto Finish
    doc.remove(objs.map((o) => o.id));
    const closedSubs = subs.filter((s) => s.closed);
    const openSubs = subs.filter((s) => !s.closed);
    const made = [];
    if (closedSubs.length) {
      // largest piece = blast outline (Black), the rest combined = Frost
      const areaOf = (s) => { const b = G.bbox([s]); return b.w * b.h; };
      const big = closedSubs.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a));
      made.push(doc.add({ type: 'shape', path: [big], finish: 'Black', finishId: '0', name: 'DXF outline' }));
      const rest = closedSubs.filter((s) => s !== big);
      if (rest.length) made.push(doc.add({ type: 'shape', path: rest, finish: 'Frost', finishId: '4', name: 'DXF fill' }));
    }
    if (openSubs.length) made.push(doc.add({ type: 'shape', path: openSubs, finish: null, stroke: { width: 0.003, color: '#ff0000' }, name: 'DXF still open' }));
    const msg = `${joined} gap(s) joined, ${closed} shape(s) closed, ${stillOpen ? stillOpen + ' still open' : 'everything is closed'}`;
    return { joined, closed, stillOpen, ids: made.map((o) => o.id), message: msg };
  });
}

module.exports = { SPECK, plotPage, openShapes, duplicates, removeDuplicates, specks, deleteSmall, cutCheck, dxfFix, sameShape };

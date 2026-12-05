'use strict';
// Cut prep: Cut Page, Cut Check, Open Ends, Remove Doubles, Specks, Join Lines.
const G = require('../geom');
const L = require('../tools/lettering');
const FT = require('../tools/finish-tools');
const OV = require('./overlap');
const F = require('../finish');

const SPECK = 0.09;
// Join Lines passes (in): tiny, about a tenth, then up to an inch. Still open for the shop to confirm; a preset.
const DXF_PASSES = [0.001, 0.1, 1];
// Never cut: proof shading, panel guides, Stone Builder vase placeholders
const NEVER_CUT = (o) => (o.part || '').startsWith('shade-') || o.part === 'panel-guide' || o.part === 'stone-vase';
// Left off unless picked on purpose: the base (and its margin) and vase art go on the stone, not the stencil
const ONLY_IF_PICKED = ['stone-base', 'stone-margin', 'art-vase', 'art-flowers'];

function printable(doc, o) { const l = doc.layer(o.layer); return !l || (l.visible !== false && l.printable !== false); }
function isPlotPage(page) { return !!page && /^plot\b/i.test(page.name || ''); }

// The finish map flattened for the stencil: front pieces cover back ones, pieces of one finish that touch become
// one piece, and every piece comes back closed with no overlaps - so a line shared by two pieces is one line.
// pieces: back to front, each { path, key, meta }. Returns [{ path, meta }] (one per separate piece).
function flattenFinishes(pieces, opts = {}) {
  const speck = opts.speck || SPECK;
  const vis = new Array(pieces.length);
  const cut = new Array(pieces.length).fill(false); // partly covered by something in front
  const geo = pieces.map((p) => G.union(p.path));
  const boxes = geo.map((g) => G.bbox(g));
  const meets = (a, b) => a && b && !(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0);
  for (let i = pieces.length - 1; i >= 0; i--) {
    const fronts = [];
    for (let j = i + 1; j < pieces.length; j++) if (meets(boxes[i], boxes[j])) fronts.push(geo[j]);
    vis[i] = G.dropSlivers(fronts.length ? G.difference(geo[i], G.unionMany(fronts)) : geo[i]);
    if (fronts.length) cut[i] = Math.abs(G.area(vis[i]) - G.area(geo[i])) > 1e-6;
  }
  const keys = [...new Set(pieces.map((p) => p.key))];
  let out = [];
  for (const key of keys) {
    const idx = pieces.map((p, i) => (p.key === key && vis[i].length ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const region = G.dropSlivers(idx.length === 1 ? vis[idx[0]] : G.unionMany(idx.map((i) => vis[i])));
    for (const comp of G.components(region)) {
      const pt = G.interiorPoint(comp);
      let src = idx[idx.length - 1];
      if (pt) { const hit = [...idx].reverse().find((i) => G.pointInPath(vis[i], pt[0], pt[1])); if (hit != null) src = hit; }
      out.push({ path: comp, meta: pieces[src].meta, order: src, key, box: G.bbox(comp) });
    }
  }
  // a crumb left where front pieces almost cover a back one (smaller than a speck both ways) goes to the piece in
  // front that covered the rest of it: it would blow out in the blast. Pieces that stand on their own stay.
  let merged = 0;
  if (opts.mergeCrumbs !== false) {
    const tiny = (o) => o.box && o.box.w < speck && o.box.h < speck && cut[o.order];
    const into = new Map();
    for (const c of out.filter(tiny)) {
      const gb = { x0: c.box.x0 - 0.003, y0: c.box.y0 - 0.003, x1: c.box.x1 + 0.003, y1: c.box.y1 + 0.003 };
      let best = null;
      const pts = G.flatten(c.path, 0.002).flatMap((q) => q.pts);
      for (const o of out) {
        if (o === c || o.order <= c.order || tiny(o) || (best && o.order <= best.order)) continue;
        if (o.box.x1 < gb.x0 || o.box.x0 > gb.x1 || o.box.y1 < gb.y0 || o.box.y0 > gb.y1) continue;
        o.polys = o.polys || G.flatten(o.path, 0.002);
        const touches = o.polys.some((q) => {
          const ring = [...q.pts, q.pts[0]];
          for (let k = 1; k < ring.length; k++) {
            const a = ring[k - 1], b = ring[k];
            if (Math.max(a[0], b[0]) < gb.x0 || Math.min(a[0], b[0]) > gb.x1 || Math.max(a[1], b[1]) < gb.y0 || Math.min(a[1], b[1]) > gb.y1) continue;
            if (pts.some(([x, y]) => G.distToSegment(x, y, a, b) < 0.002)) return true;
          }
          return false;
        });
        if (touches) best = o;
      }
      if (!best) continue;
      if (!into.has(best)) into.set(best, []);
      into.get(best).push(c);
      c.dead = true; merged++;
    }
    for (const [o, cs] of into) { o.path = G.dropSlivers(G.unionMany([o.path, ...cs.map((c) => c.path)])); o.box = G.bbox(o.path); delete o.polys; }
    out = out.filter((o) => !o.dead);
  }
  out.merged = merged;
  for (const o of out) delete o.polys;
  return out.sort((a, b) => a.order - b.order);
}

/**
 * Cut Page: copy the selection (or, with nothing selected, the stone's die and everything on it) to a new page
 * named "Plot" as plain outlines, sized to what was copied. Proof shading, photos, panel guides and vase
 * placeholders are always left off; with nothing selected the base, its margin and vase art are left off too.
 * Lettering becomes curves, and the finish map is flattened so a line shared by two pieces is cut once
 * (lettering and its outline band, panel rings, art welded into a panel line, the connector on the die top).
 */
function plotPage(doc, ids, opts = {}) {
  if (opts instanceof Date) opts = {};
  return doc.transaction('Cut Page', () => {
    const picked = !!(ids && ids.length);
    const left = new Map();
    let src = (picked ? doc.expand(ids).map((id) => doc.get(id)) : doc.objects.slice()).filter((o) => o && printable(doc, o));
    src = src.filter((o) => {
      const off = o.type === 'image' || NEVER_CUT(o) || (!picked && ONLY_IF_PICKED.includes(o.part));
      if (off && o.part && !(o.part || '').startsWith('shade-')) left.set(o.part, (left.get(o.part) || 0) + 1);
      return !off;
    }).sort((a, b) => doc.indexOf(a.id) - doc.indexOf(b.id));
    const areas = [], lines = [];
    const metaOf = (o, finish, name) => ({ part: o.part || null, finish: finish || null, finishId: finish ? F.finishId(finish) : null, stoneId: o.stoneId, name: name || o.name, sourceId: o.id });
    for (const o of src) {
      if (o.type === 'text') {
        for (const s of L.textToShapes(doc, o)) areas.push({ path: s.path, key: s.finish || 'none', meta: metaOf(o, s.finish, s.name) });
        continue;
      }
      if (o.type !== 'shape') continue;
      const closed = o.path.filter((sp) => sp.closed), open = o.path.filter((sp) => !sp.closed);
      const filled = !!(o.finish || o.fill);
      if (filled && closed.length) areas.push({ path: closed, key: o.finish ? o.finish : `fill ${o.fill}`, meta: metaOf(o, o.finish) });
      const asLines = filled ? open : o.path;
      if (asLines.length) lines.push({ path: G.clone(asLines), meta: metaOf(o, o.finish) });
    }
    const flat = flattenFinishes(areas, { speck: opts.speck });
    const shapes = [...flat, ...lines];
    const n = doc.pages.filter(isPlotPage).length;
    const name = n ? `Plot ${n + 1}` : 'Plot';
    doc.addPage(name);
    for (const s of shapes) {
      // fills and effects stripped: plain hairline outlines; the finish tag stays on the shape
      doc.add({ type: 'shape', ...s.meta, path: s.path, layer: doc.activeLayer, fill: null, stroke: { width: 0.003, color: '#000000' }, plot: true });
    }
    const box = G.unionBox(shapes.map((s) => G.bbox(s.path)));
    doc.page.size = box ? { w: box.w, h: box.h, x0: box.x0, y0: box.y0 } : null;
    const names = { 'stone-base': 'base', 'stone-margin': 'base margin', 'stone-vase': 'vase placeholders', 'art-vase': 'vases', 'art-flowers': 'flowers', 'panel-guide': 'panel guides' };
    const leftOff = [...left.keys()].map((k) => names[k] || k);
    return { page: doc.pageIndex, name, count: shapes.length, size: doc.page.size, leftOff, crumbsMerged: flat.merged };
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
function sameShape(a, b, tol) { return G.samePath(a, b, tol); }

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

/**
 * Specks: objects smaller than `size` both ways (whole objects, the default). With { pieces: true } it looks at the
 * separate pieces inside each object instead - but never at a hole (a letter's counter is not a speck).
 * Returns [{ id, sub, w, h }] (sub -1 = the whole object).
 */
function specks(doc, ids, size = SPECK, opts = {}) {
  const out = [];
  for (const o of objectsFor(doc, ids)) {
    if (o.type !== 'shape') continue;
    if (!opts.pieces) {
      const b = G.bbox(o.path);
      if (b && b.w < size && b.h < size) out.push({ id: o.id, sub: -1, w: b.w, h: b.h });
      continue;
    }
    const closedIdx = o.path.map((sp, i) => (sp.closed ? i : -1)).filter((i) => i >= 0);
    const info = G.nest(closedIdx.map((i) => o.path[i]));
    const depth = new Map(closedIdx.map((i, k) => [i, info[k].depth]));
    o.path.forEach((sp, i) => {
      if (depth.has(i) && depth.get(i) % 2 === 1) return; // a hole
      const b = G.bbox([sp]);
      if (b && b.w < size && b.h < size) out.push({ id: o.id, sub: i, w: b.w, h: b.h });
    });
  }
  return out;
}
// Delete exactly the specks found in `ids` (the same pieces the dialog showed); a deleted piece takes its holes with it
function deleteSmall(doc, ids, size = SPECK, opts = {}) {
  const sp = specks(doc, ids, size, opts);
  if (!sp.length) return 0;
  doc.transaction('Delete Small', () => {
    const bySub = new Map();
    for (const s of sp) { if (!bySub.has(s.id)) bySub.set(s.id, new Set()); bySub.get(s.id).add(s.sub); }
    for (const [id, subs] of bySub) {
      const o = doc.get(id);
      if (subs.has(-1)) { doc.remove([id]); continue; }
      const closedIdx = o.path.map((q, i) => (q.closed ? i : -1)).filter((i) => i >= 0);
      const info = G.nest(closedIdx.map((i) => o.path[i]));
      const drop = new Set(subs);
      closedIdx.forEach((i, k) => { if (info[k].parent >= 0 && drop.has(closedIdx[info[k].parent])) drop.add(i); });
      o.path = o.path.filter((_, i) => !drop.has(i));
      if (!o.path.length) doc.remove([id]);
    }
  });
  return sp.length;
}
// The Specks button: count and delete within the same selection (nothing it didn't show)
function selectSmall(doc, ids, size = SPECK, opts = {}) { return deleteSmall(doc, ids, size, opts); }

// One pass before anything goes to the cutter. opts.speck: the shop's speck size (default 0.09)
function cutCheck(doc, ids, opts = {}) {
  const size = opts.speck || SPECK;
  const objs = objectsFor(doc, ids);
  const open = openShapes(doc, ids);
  const dupes = duplicates(doc, ids);
  const small = specks(doc, ids, size, { pieces: true });
  const liveText = objs.filter((o) => o.type === 'text').length;
  const bitmaps = objs.filter((o) => o.type === 'image').length;
  const H = require('./hpgl');
  const cut = H.collectCutPaths(doc, ids);
  const doubled = OV.doubledLength(cut);
  const cross = OV.crossings(cut);
  const pass = open.length + dupes.length + small.length + liveText + bitmaps + cross.length === 0 && doubled < 0.05;
  const mark = (ok) => (ok ? '[OK]  ' : '[!!]  ');
  const lines = [
    pass ? 'PASS - ready to cut' : 'FIX BEFORE CUTTING',
    `${mark(!open.length)}Open shapes: ${open.length}`,
    `${mark(!dupes.length)}Stacked duplicates: ${dupes.length}${dupes.length ? '  (run Remove Doubles)' : ''}`,
    `${mark(doubled < 0.05)}Lines cut twice: ${doubled.toFixed(2)} in${doubled >= 0.05 ? '  (run Cut Page: it cuts shared lines once)' : ''}`,
    `${mark(!cross.length)}Cut lines that cross: ${cross.length}${cross.length ? '  (run Cut Page: it merges pieces of one finish)' : ''}`,
    `${mark(!small.length)}Specks under ${size} in: ${small.length}${small.length ? '  (run Specks)' : ''}`,
    `${mark(!liveText)}Live text not converted: ${liveText}${liveText ? '  (run Cut Page)' : ''}`,
    `${mark(!bitmaps)}Photos/bitmaps: ${bitmaps}`,
  ];
  return { pass, open, duplicates: dupes, specks: small, liveText, bitmaps, doubled, crossings: cross, report: lines.join('\n') };
}

// ---------- Join Lines ----------
// The way the line runs out of an end: which=1 the last point, 0 the first. Returns { p, dir } (dir points outward).
function endInfo(sp, which) {
  const segs = sp.segs;
  if (which) {
    const s = segs[segs.length - 1], prev = segs[segs.length - 2];
    const from = s.t === 'C' ? [s.x2, s.y2] : [prev.x, prev.y];
    return { p: [s.x, s.y], dir: unit(s.x - from[0], s.y - from[1]) };
  }
  const s0 = segs[0], s1 = segs[1];
  const to = s1.t === 'C' ? [s1.x1, s1.y1] : [s1.x, s1.y];
  return { p: [s0.x, s0.y], dir: unit(s0.x - to[0], s0.y - to[1]) };
}
function unit(x, y) { const l = Math.hypot(x, y); return l > 1e-12 ? [x / l, y / l] : [0, 0]; }
// Where two loose ends meet if each runs straight on (only if both run forward, within twice the gap)
function meetPoint(a, b, gap) {
  const cr = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
  if (Math.abs(cr) < 1e-6 || gap < 1e-9) return null;
  const qx = b.p[0] - a.p[0], qy = b.p[1] - a.p[1];
  const s = (qx * b.dir[1] - qy * b.dir[0]) / cr, t = (qx * a.dir[1] - qy * a.dir[0]) / cr;
  if (s < -1e-9 || t < -1e-9 || s > 2 * gap || t > 2 * gap) return null;
  return [a.p[0] + s * a.dir[0], a.p[1] + s * a.dir[1]];
}
// run the end of a subpath on to point m (which=1 the last point, 0 the first)
function extendEnd(sp, which, m) {
  if (which) {
    const s = sp.segs[sp.segs.length - 1];
    if (s.t === 'L') { s.x = m[0]; s.y = m[1]; } else sp.segs.push(G.L(m[0], m[1]));
  } else {
    const s0 = sp.segs[0], s1 = sp.segs[1];
    if (s1.t === 'L') { s0.x = m[0]; s0.y = m[1]; } else sp.segs.splice(0, 1, G.M(m[0], m[1]), G.L(s0.x, s0.y));
  }
}
const PROTECTED = /^(stone-|panel-|shade-|engaged-|ceramic-)/;

/**
 * Join Lines: on the selected imported line work only (stone, panel and lettering pieces are never touched).
 * In each pass the shortest gap goes first, whether it closes a piece on itself or joins two pieces. Two loose
 * ends that would meet by running on are extended to that point (no corner cut off); otherwise they are bridged
 * straight. Then every outline is coloured by nesting: outer outlines Black, the pockets inside them Frost.
 */
function dxfFix(doc, ids, passes = DXF_PASSES) {
  if (!ids || !ids.length) throw new Error('Select the imported art first. Join Lines only works on the line work you pick.');
  return doc.transaction('Join Lines', () => {
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && o.type === 'shape' && printable(doc, o) && !PROTECTED.test(o.part || ''));
    if (!objs.length) throw new Error('Nothing to join in the selection (stone, panel and lettering pieces are left alone).');
    let subs = [];
    for (const o of objs) for (const sp of o.path) { const b = G.bbox([sp]); if (b && (b.w > 1e-6 || b.h > 1e-6) && sp.segs.length >= 2) subs.push(G.clone(sp)); }
    let joined = 0, closed = 0;
    const bridges = [];
    for (const tol of passes) {
      for (;;) {
        let best = null;
        const open = subs.filter((s) => !s.closed);
        for (let i = 0; i < open.length; i++) {
          const A = open[i];
          if (A.segs.length >= 3) {
            const a = endInfo(A, 1), b = endInfo(A, 0), d = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
            if (d <= tol && (!best || d < best.d)) best = { self: true, i, d };
          }
          for (let j = i + 1; j < open.length; j++) {
            for (const ei of [0, 1]) for (const ej of [0, 1]) {
              const p = endInfo(open[i], ei).p, q = endInfo(open[j], ej).p;
              const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
              if (d <= tol && (!best || d < best.d)) best = { i, j, ei, ej, d };
            }
          }
        }
        if (!best) break;
        if (best.self) {
          const A = open[best.i];
          const a = endInfo(A, 1), b = endInfo(A, 0);
          const m = meetPoint(a, b, best.d);
          if (m) { extendEnd(A, 1, m); extendEnd(A, 0, m); }
          bridges.push({ kind: m ? 'extend' : best.d < 1e-9 ? 'touch' : 'straight', length: best.d, at: m || a.p });
          const s0 = A.segs[0], sl = A.segs[A.segs.length - 1];
          if (Math.hypot(s0.x - sl.x, s0.y - sl.y) < 1e-9 && sl.t === 'L' && A.segs.length > 3) A.segs.pop();
          A.closed = true; closed++;
          continue;
        }
        let A = open[best.i], B = open[best.j];
        if (best.ei === 0) A = G.reverseSub(A); // A must end at the join
        if (best.ej === 1) B = G.reverseSub(B); // B must start at the join
        A = G.clone(A); B = G.clone(B);
        const a = endInfo(A, 1), b = endInfo(B, 0);
        const m = meetPoint(a, b, best.d);
        if (m) { extendEnd(A, 1, m); extendEnd(B, 0, m); }
        const merged = { closed: false, segs: [...A.segs] };
        const last = A.segs[A.segs.length - 1], first = B.segs[0];
        if (Math.hypot(last.x - first.x, last.y - first.y) > 1e-9) merged.segs.push(G.L(first.x, first.y));
        merged.segs.push(...B.segs.slice(1));
        bridges.push({ kind: m ? 'extend' : best.d < 1e-9 ? 'touch' : 'straight', length: best.d, at: m || a.p });
        subs = subs.filter((s) => s !== open[best.i] && s !== open[best.j]);
        subs.push(merged);
        joined++;
      }
    }
    const stillOpen = subs.filter((s) => !s.closed).length;
    const first = objs.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a));
    const anchor = doc.add({ type: 'shape', path: [], name: 'anchor' }, { behind: first.id });
    doc.remove(objs.map((o) => o.id));
    const made = [];
    for (const e of FT.finishByNesting(subs.filter((s) => s.closed))) {
      const b = doc.add({ type: 'shape', path: e.black, finish: 'Black', finishId: '0', name: 'Joined outline (Black)' }, { behind: anchor.id });
      made.push(b);
      if (e.frost.length) made.push(doc.add({ type: 'shape', path: e.frost, finish: 'Frost', finishId: '4', name: 'Joined pockets (Frost)' }, { front: b.id }));
    }
    const openSubs = subs.filter((s) => !s.closed);
    if (openSubs.length) made.push(doc.add({ type: 'shape', path: openSubs, finish: null, stroke: { width: 0.003, color: '#ff0000' }, name: 'Join Lines: still open' }, { behind: anchor.id }));
    doc.remove([anchor.id]);
    const long = bridges.filter((x) => x.kind === 'straight' && x.length > (passes.length > 1 ? passes[1] : passes[0])).length;
    const msg = `${joined} gap(s) joined, ${closed} shape(s) closed, ${stillOpen ? stillOpen + ' still open' : 'everything is closed'}${long ? ` (${long} straight bridge(s) to check)` : ''}`;
    return { joined, closed, stillOpen, bridges, ids: made.map((o) => o.id), message: msg };
  });
}

module.exports = { SPECK, DXF_PASSES, NEVER_CUT, ONLY_IF_PICKED, isPlotPage, flattenFinishes, plotPage, openShapes, duplicates, removeDuplicates, specks, deleteSmall, selectSmall, cutCheck, dxfFix, sameShape, doubledLength: OV.doubledLength, crossings: OV.crossings };

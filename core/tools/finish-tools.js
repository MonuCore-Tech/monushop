'use strict';
// Finish buttons, Auto Finish, Show Polish, Bold, Hard-Line Border, Size by Line, Min Line, Outline to Shape, Hairline.
const G = require('../geom');
const F = require('../finish');

const BOLD_STEP = 0.015; // per side per click (spec)
const BLAST_LINE = 0.09;
const HAIRLINE = 0.003;

function shapes(doc, ids) {
  return doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && o.type === 'shape');
}

function applyFinish(doc, ids, finish) {
  if (!F.finishByName(finish)) throw new Error(`Unknown finish "${finish}"`);
  return doc.transaction(`Finish ${finish}`, () => {
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && (o.type === 'shape' || o.type === 'text'));
    for (const o of objs) { doc.setFinish(o, finish); if (o.type === 'shape') o.stroke = null; }
    return objs.length;
  });
}
// "Forget fills": clears the finish tag and the fill (SHIFT + Auto Finish)
function removeFills(doc, ids) {
  return doc.transaction('Remove Fills', () => {
    for (const o of shapes(doc, ids)) { o.finish = null; o.finishId = null; o.fill = null; o.stroke = { width: HAIRLINE, color: '#000000' }; }
  });
}

// Pieces that belong to the stone or a panel are never art: Auto Finish, Show Polish and Min Line leave them alone
const KEEP_OUT = /^(stone-|panel-|shade-|engaged-|ceramic-)/;
function isArtPiece(o) { return o && o.type === 'shape' && !KEEP_OUT.test(o.part || ''); }

// Sort closed outlines by what is inside what: each outermost outline is Black (one per emblem), everything
// inside it goes into that emblem's Frost (even-odd, so a hole in the frost shows the black: a line detail).
// Identical stacked outlines (the black's inner edge and the frost piece) are counted once.
function finishByNesting(subs) {
  const closed = subs.filter((sp) => sp.closed);
  const boxes = closed.map((sp) => G.bbox([sp]));
  const keep = [];
  closed.forEach((sp, i) => {
    const b = boxes[i];
    const dup = keep.some((j) => { const c = boxes[j]; return Math.abs(b.x0 - c.x0) < 1e-3 && Math.abs(b.x1 - c.x1) < 1e-3 && Math.abs(b.y0 - c.y0) < 1e-3 && Math.abs(b.y1 - c.y1) < 1e-3 && G.samePath([sp], [closed[j]], 1e-3); });
    if (!dup) keep.push(i);
  });
  const list = keep.map((i) => closed[i]);
  const info = G.nest(list);
  const rootOf = (i) => { let k = i; while (info[k].depth > 0 && info[k].parent >= 0) k = info[k].parent; return k; };
  const emblems = new Map();
  list.forEach((sp, i) => { if (info[i].depth === 0) emblems.set(i, { black: [sp], frost: [] }); });
  list.forEach((sp, i) => { if (info[i].depth > 0) { const e = emblems.get(rootOf(i)); if (e) e.frost.push(sp); } });
  return [...emblems.values()];
}

// Auto Finish: every outermost outline Black, what lies inside each one combined as its Frost. Combined art is
// split first; stone and panel pieces in the selection are left alone. Run it on artwork only.
function fillGreyscale(doc, ids) {
  return doc.transaction('Auto Finish', () => {
    const all = shapes(doc, ids);
    const art = all.filter(isArtPiece);
    const skipped = all.length - art.length;
    if (!art.length) return null;
    for (const o of art) if (o.group) doc.ungroup(o.group);
    const subs = art.flatMap((o) => o.path);
    const open = subs.filter((sp) => !sp.closed);
    const emblems = finishByNesting(subs);
    const first = art.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a));
    const tags = { part: first.part, stoneId: first.stoneId, layer: first.layer };
    const blacks = [], frosts = [];
    let anchor = first.id;
    for (const e of emblems) {
      const b = doc.add({ type: 'shape', ...tags, path: e.black, finish: 'Black', finishId: '0', stroke: null, name: 'Outline (Black)' }, { behind: anchor });
      blacks.push(b.id);
      if (e.frost.length) frosts.push(doc.add({ type: 'shape', ...tags, path: e.frost, finish: 'Frost', finishId: '4', stroke: null, name: 'Inside (Frost)' }, { front: b.id }).id);
    }
    if (open.length) doc.add({ type: 'shape', ...tags, path: open, finish: null, stroke: { width: HAIRLINE, color: '#ff0000' }, name: 'Open lines (not finished)' }, { behind: anchor });
    void anchor;
    doc.remove(art.map((o) => o.id));
    return { black: blacks[0] != null ? blacks[0] : null, frost: frosts[0] != null ? frosts[0] : null, blacks, frosts, skipped };
  });
}

// Show Polish: the frost art piece under the point (its real outline, not its box) is pulled out of the frost and
// combined into the black of the same art, cutting a hole so polish shows through. Never touches stone or panel pieces.
function knockOut(doc, x, y) {
  const visible = (o) => { const l = doc.layer(o.layer); return !(l && (l.visible === false || l.locked)); };
  let frost = null;
  for (const o of doc.objects) if (isArtPiece(o) && visible(o) && o.finish === 'Frost' && G.pointInPath(o.path, x, y)) frost = o; // frontmost wins
  if (!frost) throw new Error('No frost piece where you clicked.');
  const inBox = (o) => { const b = doc.bbox(o); return b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1; };
  const area = (o) => { const b = doc.bbox(o); return b.w * b.h; };
  const blacks = doc.objects.filter((o) => o !== frost && isArtPiece(o) && visible(o) && o.finish === 'Black' && inBox(o));
  const same = frost.group ? blacks.filter((o) => o.group === frost.group) : [];
  const pool = same.length ? same : blacks.filter((o) => !frost.group || !o.group || o.group === frost.group);
  const blk = pool.reduce((a, b) => (!a || area(b) < area(a) ? b : a), null);
  if (!blk) throw new Error('No black (blast) layer of the same art under that spot - run Auto Finish first.');
  // the innermost outline of the frost piece holding the point, with anything nested in it
  const info = G.nest(frost.path);
  let best = -1;
  frost.path.forEach((sp, i) => {
    if (!sp.closed) return;
    const f = G.flatten([sp])[0];
    if (f && G.pointInPoly([x, y], f.pts) && (best < 0 || info[i].area < info[best].area)) best = i;
  });
  if (best < 0) throw new Error('Could not find the piece under that spot.');
  const take = new Set([best]);
  let grew = true;
  while (grew) { grew = false; info.forEach((n, i) => { if (!take.has(i) && take.has(n.parent)) { take.add(i); grew = true; } }); }
  return doc.transaction('Show Polish', () => {
    blk.path = [...blk.path, ...frost.path.filter((_, i) => take.has(i))];
    const rest = frost.path.filter((_, i) => !take.has(i));
    if (!rest.length) doc.remove([frost.id]); else frost.path = rest;
    return blk.id;
  });
}

// Bold: grow (or thin) by 0.015 in per side per click; keeps name and tags. Live lettering is turned into
// curves first (it can't be bolded and stay live). Returns { count, converted }.
function bold(doc, ids, step = BOLD_STEP, thin = false) {
  return doc.transaction(thin ? 'Thin' : 'Bold', () => {
    const L = require('./lettering');
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && (o.type === 'shape' || o.type === 'text'));
    let count = 0, converted = 0;
    for (const o of objs) {
      let targets = [o];
      if (o.type === 'text') {
        const made = L.textToShapes(doc, o).map((sh) => doc.add({ ...sh, part: sh.part || o.part || null, group: o.group || null }, { front: o.id }));
        doc.remove([o.id]);
        converted++;
        targets = made.filter((m) => m.name.startsWith('Lettering "')); // the letters, not their outline band
      }
      for (const t of targets) {
        const p = G.offset(t.path, thin ? -step : step, 'miter', 10);
        if (p.length) { t.path = p; count++; }
      }
    }
    return { count, converted };
  });
}

// Hard-Line Border: black 0.09 hard-line band around a shape, face Frost
function frostedOutline(doc, ids, band = BLAST_LINE) {
  return doc.transaction('Hard-Line Border', () => {
    const made = [];
    for (const o of shapes(doc, ids).filter((x) => !isBand(x))) {
      doc.setFinish(o, 'Frost'); o.stroke = null;
      doc.remove(doc.objects.filter((b) => b.owner === `shape ${o.id}` && b.name === 'Frosted outline').map((b) => b.id));
      made.push(doc.add({ type: 'shape', path: G.ring(o.path, 0, band, 'miter', 10), finish: 'Black', finishId: '0', part: o.part === 'panel-connector' ? 'panel-hardline' : null, name: 'Frosted outline', owner: `shape ${o.id}`, stoneId: o.stoneId, recipe: { band } }, { front: o.id }));
    }
    return made;
  });
}

// After a scale: every hard-line band whose shape (or the band itself) was scaled is rebuilt from its shape at
// its own width, so a 0.09 band stays 0.09 at any size (one band, never a thinned copy)
function isBand(o) { return o && o.type === 'shape' && o.name === 'Frosted outline' && /^shape \d+$/.test(o.owner || ''); }
function rebuildBands(doc, scaledIds) {
  const set = new Set(scaledIds);
  let n = 0;
  for (const b of doc.objects.filter(isBand)) {
    const owner = doc.get(Number(b.owner.slice(6)));
    if (!owner || owner.type !== 'shape' || (!set.has(owner.id) && !set.has(b.id))) continue;
    b.path = G.ring(owner.path, 0, (b.recipe && b.recipe.band) || BLAST_LINE, 'miter', 10);
    n++;
  }
  return n;
}

// Size by Line: the objects are scaled so the reference line measures `length` (0 = just remove the line).
// The line is found by what it is (an open drawn line), wherever it falls in the selection; nothing else is
// ever removed. Call as autoSize(doc, ids, length), or the older autoSize(doc, lineId, objIds, length).
function autoSize(doc, a, b, c) {
  const ids = c !== undefined ? [a, ...(b || [])] : a;
  const length = c !== undefined ? c : b;
  const objs = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
  const refs = objs.filter(isReferenceLine);
  if (!refs.length) throw new Error('Size by Line needs a reference line: draw a line across the part you know the size of, then select it with the object.');
  if (refs.length > 1 && refs.length === objs.length) throw new Error('Select one reference line and the object to size.');
  // several open lines: the shortest two-point one is the reference (art line work is usually longer and curved)
  const line = refs.length === 1 ? refs[0] : refs.slice().sort((p, q) => (p.path[0].segs.length - q.path[0].segs.length) || (lineLength(p) - lineLength(q)))[0];
  const cur = lineLength(line);
  if (!(cur > 0)) throw new Error('The reference line has no length.');
  return doc.transaction('Size by Line', () => {
    const rest = objs.filter((o) => o !== line).map((o) => o.id);
    if (length > 0 && rest.length) {
      const k = length / cur;
      const bb = doc.bbox(rest);
      doc.scale(rest, k, k, bb.cx, bb.cy);
    }
    doc.remove([line.id]);
    return length > 0 ? length / cur : 1;
  });
}

// An open drawn line (the reference line for Min Line and Size by Line)
function isReferenceLine(o) {
  return !!o && o.type === 'shape' && !o.finish && o.path.length === 1 && !o.path[0].closed && o.path[0].segs.length >= 2;
}
function lineLength(o) {
  const pts = G.flatten(o.path)[0].pts;
  const a = pts[0], b = pts[pts.length - 1];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

// Min Line (the shop's Blastable): draw a reference line edge to edge across a typical v-line, select it, then
// Shift-select the art. The black grows (or shrinks) by half the difference so every v-line ends at `width`, the frost
// inside moves the other way, and the reference line is removed. Without a reference line it sets outline widths
// (Line Width), and refuses on filled art so nothing silently does nothing.
function blastable(doc, ids, width = BLAST_LINE) {
  const objs = shapes(doc, ids);
  const refs = objs.filter(isReferenceLine);
  if (!refs.length || refs.length === objs.length) {
    const stroked = objs.filter((o) => o.stroke);
    if (!stroked.length) throw new Error('Min Line needs a reference line: draw a line edge to edge across a typical v-line, select it, then Shift-select the art.');
    return doc.transaction('Line Width', () => { for (const o of stroked) o.stroke = { ...o.stroke, width }; return { mode: 'line', count: stroked.length, lost: 0 }; });
  }
  if (refs.length > 1) throw new Error('Select just one reference line (and the art).');
  const ref = refs[0];
  const m = lineLength(ref);
  if (!(m > 0)) throw new Error('The reference line has no length.');
  const art = objs.filter((o) => o !== ref && isArtPiece(o) && o.finish);
  if (!art.length) throw new Error('Shift-select the art to fix as well as the reference line.');
  const d = (width - m) / 2;
  return doc.transaction('Min Line', () => {
    let lost = 0;
    for (const o of art) {
      const before = o.path.length;
      const p = G.offset(o.path, o.finish === 'Black' ? d : -d, 'miter', 10);
      lost += Math.max(0, before - p.length);
      if (p.length) o.path = p; else { doc.remove([o.id]); }
    }
    doc.remove([ref.id]);
    return { mode: 'blast', measured: m, change: d, count: art.length, lost };
  });
}
function lineWidth(doc, ids, width = HAIRLINE) {
  return doc.transaction('Hairline', () => { for (const o of shapes(doc, ids)) if (o.stroke) o.stroke = { ...o.stroke, width }; });
}

// Outline to Shape: outline -> filled cuttable band (Black); the original goes if it had no fill
function cuttable(doc, ids, forceWidth = 0) {
  return doc.transaction('Outline to Shape', () => {
    const made = [];
    for (const o of doc.expand(ids).map((id) => doc.get(id)).filter(Boolean)) {
      if (o.type === 'text' && o.outline > 0) {
        const L = require('./lettering');
        const parts = L.textToShapes(doc, o);
        for (const p of parts) made.push(doc.add(p, { front: o.id }));
        doc.remove([o.id]);
        continue;
      }
      if (o.type !== 'shape' || !o.stroke) continue;
      const w = forceWidth > 0 ? forceWidth : o.stroke.width;
      const band = G.strokeToShape(o.path, w, o.stroke.join === 'miter' ? 'miter' : 'round', 'round');
      made.push(doc.add({ type: 'shape', path: band, finish: 'Black', finishId: '0', name: (o.name || 'Line') + ' (cuttable)', part: o.part && o.part.startsWith('art') ? o.part : null, group: o.group }, { front: o.id }));
      if (!o.finish && !o.fill) doc.remove([o.id]); else o.stroke = null;
    }
    return made;
  });
}

module.exports = { BOLD_STEP, BLAST_LINE, HAIRLINE, KEEP_OUT, isArtPiece, finishByNesting, isReferenceLine, isBand, rebuildBands, applyFinish, removeFills, fillGreyscale, knockOut, bold, frostedOutline, autoSize, blastable, lineWidth, cuttable };

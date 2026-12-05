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

// Largest selected shape -> Black (blast outline); everything else combined -> Frost. Run it on artwork only.
function fillGreyscale(doc, ids) {
  return doc.transaction('Auto Finish', () => {
    const art = shapes(doc, ids);
    for (const o of art) if (o.group) doc.ungroup(o.group);
    if (!art.length) return null;
    const areaOf = (o) => { const b = G.bbox(o.path); return b ? b.w * b.h : 0; };
    const big = art.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a));
    doc.setFinish(big, 'Black'); big.stroke = null;
    const rest = art.filter((o) => o !== big);
    let comb = null;
    if (rest.length) {
      comb = rest[0];
      if (rest.length > 1) {
        comb.path = rest.flatMap((o) => o.path);
        doc.remove(rest.slice(1).map((o) => o.id));
      }
      doc.setFinish(comb, 'Frost'); comb.stroke = null;
      doc.orderFront(comb.id, big.id);
    }
    return { black: big.id, frost: comb ? comb.id : null };
  });
}

// Show Polish: the frost piece under the point is pulled out of the frost and combined into the black,
// cutting a hole so polish shows through.
function knockOut(doc, x, y) {
  const inBox = (o) => { const b = doc.bbox(o); return b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1; };
  const area = (o) => { const b = doc.bbox(o); return b.w * b.h; };
  let frost = null, blk = null;
  for (const o of doc.objects) {
    if (o.type !== 'shape' || !inBox(o)) continue;
    if (o.finish === 'Black') { if (!blk || area(o) < area(blk)) blk = o; }
    else if (!blk || o !== blk) { if (o.finish && (!frost || area(o) < area(frost))) frost = o; }
  }
  if (!frost) throw new Error('No frost piece where you clicked.');
  if (!blk) throw new Error('No black (blast) layer under that spot - run Auto Finish first.');
  let best = -1, bestA = 0;
  frost.path.forEach((sp, i) => {
    const b = G.bbox([sp]);
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) { const a = b.w * b.h; if (best < 0 || a < bestA) { best = i; bestA = a; } }
  });
  if (best < 0) throw new Error('Could not find the piece under that spot.');
  return doc.transaction('Show Polish', () => {
    const piece = frost.path[best];
    blk.path = [...blk.path, piece];
    if (frost.path.length === 1) doc.remove([frost.id]);
    else frost.path = frost.path.filter((_, i) => i !== best);
    return blk.id;
  });
}

// Bold: grow (or thin) by 0.015 in per side per click; keeps name and tags
function bold(doc, ids, step = BOLD_STEP, thin = false) {
  return doc.transaction(thin ? 'Thin' : 'Bold', () => {
    for (const o of shapes(doc, ids)) {
      const p = G.offset(o.path, thin ? -step : step, 'miter', 10);
      if (p.length) o.path = p;
    }
  });
}

// Hard-Line Border: black 0.09 hard-line band around a shape, face Frost
function frostedOutline(doc, ids, band = BLAST_LINE) {
  return doc.transaction('Hard-Line Border', () => {
    const made = [];
    for (const o of shapes(doc, ids)) {
      doc.setFinish(o, 'Frost'); o.stroke = null;
      made.push(doc.add({ type: 'shape', path: G.ring(o.path, 0, band, 'miter', 10), finish: 'Black', finishId: '0', part: o.part === 'panel-connector' ? 'panel-hardline' : null, name: 'Frosted outline', owner: `shape ${o.id}`, stoneId: o.stoneId }, { front: o.id }));
    }
    return made;
  });
}

// Size by Line: the object is scaled so the reference line measures `length`; the line is removed.
function autoSize(doc, lineId, objIds, length) {
  const line = doc.get(lineId);
  if (!line || line.type !== 'shape') throw new Error('Select the reference line first.');
  const pts = G.flatten(line.path)[0].pts;
  const a = pts[0], b = pts[pts.length - 1];
  const cur = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(cur > 0)) throw new Error('The reference line has no length.');
  return doc.transaction('Size by Line', () => {
    const objs = doc.expand(objIds).filter((id) => id !== lineId);
    if (length > 0) {
      const k = length / cur;
      const bb = doc.bbox(objs);
      doc.scale(objs, k, k, bb.cx, bb.cy);
    }
    doc.remove([lineId]);
    return length > 0 ? length / cur : 1;
  });
}

// Min Line: every V-line (outline) to 0.09 in
function blastable(doc, ids, width = BLAST_LINE) {
  return doc.transaction('Min Line', () => {
    let n = 0;
    for (const o of shapes(doc, ids)) if (o.stroke) { o.stroke = { ...o.stroke, width }; n++; }
    return n;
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

module.exports = { BOLD_STEP, BLAST_LINE, HAIRLINE, applyFinish, removeFills, fillGreyscale, knockOut, bold, frostedOutline, autoSize, blastable, lineWidth, cuttable };

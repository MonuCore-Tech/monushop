'use strict';
// Art Library (fit 85% of the selected shape, finish-ready on the way in), the finish-ready check for
// library art, Vases (follows the base) and Photo Seat.
const G = require('../geom');
const F = require('../finish');

const FIT = 0.85;
const MIN_FEATURE = 0.09;
const REFERENCE_HEIGHT = 6; // GUESS: library art without a physical size is checked at 6 in tall
const CERAMIC = { w: 3, h: 4, ring: 0.09 }; // GUESS: confirm the shop's standard ceramic sizes

function loadArt(file, text) {
  if (/\.dxf$/i.test(file)) {
    const { importDxf } = require('../io/dxf');
    const r = importDxf(text);
    return { shapes: r.shapes.map((s) => ({ path: s.path, fill: s.closed ? '#000000' : null, stroke: s.closed ? null : { width: 0.01, color: '#000000' }, closed: s.closed })), warnings: r.warnings || [] };
  }
  if (/\.ai$/i.test(file)) { const { importAi } = require('../io/ai-import'); return importAi(text); }
  const { importSvg } = require('../io/svg-import');
  return importSvg(typeof text === 'string' ? text : text.toString('utf8'));
}

// Library art rule: black line work -> Black blast line, everything else Frost, outlines removed.
// Stroke-only line work becomes a cuttable band (Black) so nothing reaches the stencil as an outline.
// opts.scale: inches per art unit at the size it will be cut; pieces under 0.09 in both ways at that size
// are dropped (they blow out in the blast) and counted in out.removed.
// opts.matrix: place the art first (fill outlines and line centrelines), then build the bands, so a line keeps
// its true width at any size: the line's own width (in the file's inches), never under opts.lineWidth (0.09).
function finishReady(shapes, opts = {}) {
  const out = [];
  out.removed = 0;
  const m = opts.matrix || null;
  const scale = m ? 1 : opts.scale || 0;
  const minLine = opts.lineWidth > 0 ? opts.lineWidth : MIN_FEATURE;
  const despeckle = (path) => {
    if (!scale) return path;
    const keep = path.filter((sp) => { const b = G.bbox([sp]); return !(b && b.w * scale < MIN_FEATURE && b.h * scale < MIN_FEATURE); });
    out.removed += path.length - keep.length;
    return keep;
  };
  for (const s of shapes) {
    const hasFill = !!s.fill;
    if (hasFill) {
      // a filled path is closed by the fill (SVG rule), so close it for cutting
      let path = s.path.map((sp) => ({ ...sp, closed: true }));
      if (m) path = G.transform(path, m);
      path = despeckle(path);
      const fin = F.isDarkColor(F.parseColor(s.fill)) ? 'Black' : 'Frost';
      if (path.length) out.push({ path, finish: fin });
    } else if (s.stroke && s.stroke.width > 0) {
      const centerline = m ? G.transform(s.path, m) : s.path;
      const width = m ? Math.max(s.stroke.width, minLine) : s.stroke.width;
      const path = despeckle(G.strokeToShape(centerline, width, 'round', 'round'));
      if (path.length) out.push({ path, finish: 'Black', fromStroke: true, centerline, lineWidth: width });
    }
  }
  return out;
}

// Finish-ready check (cut rules): closed shapes, finishes set, no outlines, nothing under 0.09 in
function checkFinishReady(pieces, scale = 1) {
  const problems = [];
  let specks = 0, open = 0;
  for (const p of pieces) {
    if (!G.isClosed(p.path)) open++;
    for (const sp of p.path) {
      const b = G.bbox([sp]);
      if (b && b.w * scale < MIN_FEATURE && b.h * scale < MIN_FEATURE) specks++;
    }
  }
  if (!pieces.length) problems.push('no cuttable shapes');
  if (open) problems.push(`${open} open shape(s)`);
  if (specks) problems.push(`${specks} piece(s) under ${MIN_FEATURE} in`);
  if (!pieces.some((p) => p.finish === 'Black')) problems.push('no black blast line found');
  return { ok: problems.length === 0, problems, specks, open, count: pieces.length };
}

// Load + convert + check one library item. Returns { ok, problems, pieces, size }
function prepareLibraryItem(item, text) {
  const imp = loadArt(item.file, text);
  const raw = G.unionBox(imp.shapes.map((s) => G.bbox(s.path)));
  if (!raw || !(raw.h > 0)) return { ok: false, problems: ['nothing drawable in the file'], pieces: [], size: null, removed: 0, warnings: imp.warnings || [] };
  const scale = REFERENCE_HEIGHT / raw.h;
  const pieces = finishReady(imp.shapes, { scale });
  const chk = checkFinishReady(pieces, scale);
  return { ...chk, pieces, removed: pieces.removed, size: { w: raw.w, h: raw.h }, checkedAt: `${REFERENCE_HEIGHT} in tall`, warnings: imp.warnings || [] };
}

/**
 * Art Library: brings art in grouped and named; with a target shape it is sized to 85% of it
 * (width or height, whichever runs out first) and centred on it; else centred at (cx, cy) at full size.
 * opts: { targetId, setFinishes=true, name, file, center:[x,y], part='art-design', stoneId }
 */
function insertDesign(doc, shapes, opts = {}) {
  const setF = opts.setFinishes !== false;
  return doc.transaction('Art Library', () => {
    const bb = G.unionBox(shapes.map((s) => G.bbox(s.path)));
    if (!bb) throw new Error('Nothing came in from that design.');
    let k = 1, cx = opts.center ? opts.center[0] : 0, cy = opts.center ? opts.center[1] : 0;
    const target = opts.targetId != null ? doc.get(opts.targetId) : null;
    const tb = target ? doc.bbox(target) : null;
    if (tb) { k = Math.min((FIT * tb.w) / bb.w, (FIT * tb.h) / bb.h); cx = tb.cx; cy = tb.cy; }
    else if (opts.height > 0) k = opts.height / bb.h;
    // place first, then finish-ready at the size it lands (bands at true width, nothing under 0.09 in);
    // line bands don't shrink with the art, so the fit is settled in a few rounds
    let items = [], m = null;
    for (let round = 0; round < 8; round++) {
      m = [k, 0, 0, k, cx - k * bb.cx, cy - k * bb.cy];
      items = setF ? finishReady(shapes, { matrix: m, scale: opts.despeckle === false ? 0 : 1, lineWidth: opts.lineWidth })
        : shapes.map((s) => ({ path: G.transform(s.path, m), fill: s.fill, stroke: s.stroke ? { ...s.stroke, width: s.stroke.width * k } : null }));
      if (!items.length) break;
      const nb = G.unionBox(items.map((p) => G.bbox(p.path)));
      const dx = cx - nb.cx, dy = cy - nb.cy;
      const c = tb ? Math.min((FIT * tb.w) / nb.w, (FIT * tb.h) / nb.h) : (opts.height > 0 && !items.some((p) => p.fromStroke) ? opts.height / nb.h : 1);
      if (Math.abs(c - 1) < 1e-10) {
        if (Math.abs(dx) + Math.abs(dy) > 1e-12) for (const p of items) { p.path = G.translate(p.path, dx, dy); if (p.centerline) p.centerline = G.translate(p.centerline, dx, dy); }
        break;
      }
      k *= c;
    }
    const removed = items.removed || 0;
    const made = items.map((p, i) => doc.add({
      type: 'shape', path: p.path, part: opts.part || 'art-design', stoneId: opts.stoneId != null ? opts.stoneId : (target ? target.stoneId : undefined),
      finish: setF ? p.finish : null, finishId: setF ? F.finishId(p.finish) : null,
      fill: setF ? null : p.fill || null, stroke: setF ? null : p.stroke || null,
      name: `${opts.name || 'Design'} ${i + 1}`,
      recipe: opts.file || p.centerline ? { ...(opts.file ? { file: opts.file } : {}), ...(p.centerline ? { centerline: p.centerline, lineWidth: p.lineWidth } : {}) } : undefined,
    }));
    const gid = doc.group(made.map((o) => o.id), opts.name || 'Design');
    return { groupId: gid, ids: made.map((o) => o.id), scale: k, removedSpecks: removed };
  });
}

// Vases: vase art on the base top beside the die, a mirrored copy on the other side; replaces the
// stone's Stone Builder placeholders. Warns (after the job) if it is wider than the base beside the die.
// The stone vases go on: a picked stone part's stone, else the stone whose die (or base) the selection sits on,
// else the newest stone
function vaseStone(doc, selectedIds = []) {
  const objs = doc.expand(selectedIds).map((id) => doc.get(id)).filter(Boolean);
  const own = objs.find((o) => o.stoneId != null && /^(stone-|shade-|panel-connector|art-vase)/.test(o.part || ''));
  if (own) return String(own.stoneId);
  const sb = objs.length ? doc.bbox(objs.map((o) => o.id)) : null;
  if (sb) {
    for (const part of ['stone-die', 'stone-base']) {
      for (const o of doc.objects.filter((x) => x.part === part && x.stoneId != null)) {
        const b = G.bbox(o.path);
        if (sb.cx >= b.x0 && sb.cx <= b.x1 && sb.cy >= b.y0 && sb.cy <= b.y1) return String(o.stoneId);
      }
    }
  }
  const ids = doc.stoneIds();
  return ids.length ? ids[ids.length - 1] : null;
}

// The built-in vase: a tapered body (narrow at the foot, wide under the rim) on a short foot, with a rim band
// on top; drawn at w x h (the Stone Builder vase, 5 x 9 to start). Body Polish, rim and foot Frost.
// GUESS: proportions (foot 0.5 in, rim 0.9 in, body 3.4 in at the bottom to 4.4 in at the top) - easy to change here.
function builtInVase(w = 5, h = 9) {
  const sx = w / 5, sy = h / 9;
  const P = (pts) => G.polygon(pts.map(([x, y]) => [x * sx, y * sy]));
  const body = P([[0.8, 0.5], [4.2, 0.5], [4.7, 8.1], [0.3, 8.1]]);
  const foot = P([[0.6, 0], [4.4, 0], [4.4, 0.5], [0.6, 0.5]]);
  const rim = P([[0, 8.1], [5, 8.1], [5, 9], [0, 9]]);
  return [
    { path: body, finish: 'Polish', name: 'body' },
    { path: foot, finish: 'Frost', name: 'foot' },
    { path: rim, finish: 'Frost', name: 'rim' },
  ];
}

function addVase(doc, stoneId, shapes, opts = {}) {
  const die = doc.die(stoneId), base = doc.base(stoneId);
  if (!die || !base) throw new Error('The stone needs a die and a base for vases.');
  let warn = null;
  const res = doc.transaction('Vases', () => {
    // Set finishes off: the file's own fills and strokes are kept, as Art Library does
    const rec0 = die.recipe || {};
    let items = opts.builtIn ? builtInVase(rec0.vaseLength || 5, rec0.vaseHeight || 9)
      : opts.setFinishes === false ? shapes.map((s) => ({ path: s.path, finish: null, fill: s.fill || null, stroke: s.stroke || null })) : finishReady(shapes);
    let bb = G.unionBox(items.map((p) => G.bbox(p.path)));
    // sized to the stone's own vase (Stone Builder's vase length x height, 5 x 9 to start), not the file's size
    const rec = die.recipe || {};
    const size = opts.size || (opts.fit === 'none' ? null : { w: rec.vaseLength || 5, h: rec.vaseHeight || 9 });
    if (size && bb.w > 0 && bb.h > 0) {
      const sx = size.w / bb.w, sy = size.h / bb.h;
      items = items.map((p) => ({ ...p, path: G.transform(p.path, [sx, 0, 0, sy, bb.x0 * (1 - sx), bb.y0 * (1 - sy)]) }));
      bb = G.unionBox(items.map((p) => G.bbox(p.path)));
    }
    const db = G.bbox(die.path), nb = G.bbox(base.path);
    const room = nb.x1 - db.x1;
    if (bb.w > room) warn = `Vase is ${bb.w.toFixed(2)} in wide; there's only ${room.toFixed(2)} in of base beside the die. Placed it anyway - resize or widen the base (one undo takes it out).`;
    const ids = [];
    // the right vase is centred in the base beside the die; the left one is it mirrored about the die
    const tx = db.x1 + (nb.x1 - db.x1) / 2;
    for (const side of [1, -1]) {
      const made = items.map((p) => {
        let path = G.translate(p.path, tx - bb.cx, nb.y1 - bb.y0);
        if (side < 0) path = G.mirrorX(path, db.cx).map(G.reverseSub);
        const look = p.finish ? { finish: p.finish, finishId: F.finishId(p.finish) } : { finish: null, fill: p.fill, stroke: p.stroke };
        return doc.add({ type: 'shape', path, part: 'art-vase', ...look, stoneId, name: `Vase ${side > 0 ? 'right' : 'left'}${p.name ? ' ' + p.name : ''}`, ...(opts.builtIn ? { recipe: { builtInVase: true } } : {}) });
      });
      doc.group(made.map((o) => o.id), 'Vase');
      ids.push(...made.map((o) => o.id));
    }
    doc.remove(doc.objects.filter((o) => o.part === 'stone-vase' && String(o.stoneId) === String(stoneId)).map((o) => o.id));
    return ids;
  });
  return { ids: res, warning: warn };
}

// Photo Seat: oval (or the selected shape) with a white face and a 0.09 black hard-line seat ring
function ceramicPhoto(doc, opts = {}) {
  const w = opts.w || CERAMIC.w, h = opts.h || CERAMIC.h, ring = opts.ring || CERAMIC.ring;
  return doc.transaction('Photo Seat', () => {
    let frame = opts.frameId != null ? doc.get(opts.frameId) : null;
    if (!frame) {
      const [cx, cy] = opts.center || [0, 0];
      frame = doc.add({ type: 'shape', path: G.ellipse(cx, cy, w / 2, h / 2) });
    }
    frame.name = 'Ceramic frame'; frame.part = 'ceramic-frame'; doc.setFinish(frame, 'White'); frame.stroke = null;
    const ringObj = doc.add({ type: 'shape', path: G.ring(frame.path, 0, ring, 'round'), part: 'ceramic-ring', finish: 'Black', finishId: '0', name: 'Ceramic ring' }, { front: frame.id });
    const ids = [ringObj.id, frame.id];
    if (opts.photoId != null) {
      const ph = doc.get(opts.photoId);
      const fb = G.bbox(frame.path);
      ph.x = fb.cx - ph.w / 2; ph.y = fb.cy - ph.h / 2; ph.clipTo = frame.id;
      doc.orderFront(ph.id, frame.id);
      ids.push(ph.id);
    }
    const gid = doc.group(ids, 'MonuShop Ceramic');
    return { groupId: gid, frameId: frame.id, ringId: ringObj.id };
  });
}

module.exports = { builtInVase, vaseStone, FIT, MIN_FEATURE, REFERENCE_HEIGHT, CERAMIC, loadArt, finishReady, checkFinishReady, prepareLibraryItem, insertDesign, addVase, ceramicPhoto };

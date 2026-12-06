'use strict';
// Panel Maker (the shop's panel fields and line styles; true rings,
// even-width scallops, panel right behind the lettering, every piece tagged).
const G = require('../geom');
const T = require('../text');
const PS = require('../panel-shapes');

const STYLES = ['Frost Line', 'Single Line', 'Single Line with Frost', 'Double Line'];
const PANEL_DEFAULTS = {
  style: 'Single Line', shape: 'Rectangle',
  offset: 0, hardLine: 0.09, frostLine: 0.125, barLine: 0.25, radius: 0.75, scallop: false, rounded: false, roundRadius: 1,
  textSpacing: 0.375, panelSpacing: 'auto', endSpacing: 'auto', fixedWidth: 0, toInside: false,
  filled: true, recreate: true, openBottom: false, groupText: false,
};
const MITER_LIMIT = 10; // contours keep sharp mitred corners (star/pyramid tips measured that way)

function isPanelPart(o) { return !!o.part && o.part.startsWith('panel-') && o.part !== 'panel-connector' && o.part !== 'panel-guide'; }

// top of the capitals and the baseline (descenders and commas don't count); anything else uses its box
function letterBox(doc, o) {
  if (o.type === 'text') return T.letterBox(o);
  return doc.bbox(o);
}
function letterHeight(doc, o) {
  if (o.type === 'text') return T.measureCap(o);
  const b = doc.bbox(o); return b ? b.h : 0;
}
function moveUnit(doc, o, dx, dy) { doc.move([o.id], dx, dy); }

// lower's capital tops sit gap below upper's baseline
function placeBelow(doc, lower, upper, gap) {
  const u = letterBox(doc, upper), l = letterBox(doc, lower);
  moveUnit(doc, lower, 0, u.y0 - gap - l.y1);
}

function stackLines(doc, content, gap) {
  const arr = [...content].sort((a, b) => doc.bbox(b).y1 - doc.bbox(a).y1);
  const cx = doc.bbox(arr[0]).cx;
  for (let i = 1; i < arr.length; i++) {
    moveUnit(doc, arr[i], cx - doc.bbox(arr[i]).cx, 0);
    placeBelow(doc, arr[i], arr[i - 1], gap);
  }
}

function ringParts(base, st, o, rectBox, r) {
  // rings outward from the inner outline, innermost first
  const hl = o.hardLine, fl = o.frostLine, bl = o.barLine;
  const mk = (dIn, dOut) => rectBox
    ? PS.rectRing(rectBox[0], rectBox[1], rectBox[2], rectBox[3], dIn, dOut, r)
    : G.ring(base, dIn, dOut, 'miter', MITER_LIMIT);
  // a filled panel's hard line is a solid black backing (the face grown by the hard line) stacked behind the
  // frost face, the way the shop builds it; Cut Page flattens the stack, so each edge is still cut once
  const solid = (d) => rectBox
    ? PS.rectCurve(rectBox[0] - d, rectBox[1] - d, rectBox[2] + d, rectBox[3] + d, r > 0 ? r + 0.41421356 * d : 0)
    : G.offset(base, d, 'miter', MITER_LIMIT);
  if (o.backing && st !== 'Frost Line') {
    const back = { path: solid(hl), finish: 'Black', part: 'panel-hardline', backing: true };
    const rest = ringParts(base, st, { ...o, backing: false }, rectBox, r).filter((p) => p.part !== 'panel-hardline');
    return [back, ...rest];
  }
  switch (st) {
    case 'Frost Line': return []; // a plain frost box at the inner size: the fill is the whole panel
    case 'Single Line': return [{ path: mk(0, hl), finish: 'Black', part: 'panel-hardline' }];
    case 'Single Line with Frost': return [
      { path: mk(0, hl), finish: 'Black', part: 'panel-hardline' },
      { path: mk(hl, hl + fl), finish: 'Frost', part: 'panel-frostline' }];
    default: return [
      { path: mk(0, hl), finish: 'Black', part: 'panel-hardline' },
      { path: mk(hl + bl, hl + bl + hl), finish: 'Black', part: 'panel-hardline-outer' }];
  }
}

// The pieces of a panel on an inner outline, back to front: a filled panel is the black backing, then the frost
// face, then any outer lines; an open panel is just its lines.
function stackPieces(base, rec, rectBox, r, fillPath) {
  if (!hasFill(rec)) return ringParts(base, rec.style, rec, rectBox, r);
  const lines = ringParts(base, rec.style, { ...rec, backing: true }, rectBox, r);
  const back = lines.filter((p) => p.backing), rest = lines.filter((p) => !p.backing);
  return [...back, { path: fillPath, finish: 'Frost', part: 'panel-fill' }, ...rest];
}

function ringWidth(o) {
  return o.style === 'Frost Line' ? 0 : o.style === 'Single Line' ? o.hardLine
    : o.style === 'Single Line with Frost' ? o.hardLine + o.frostLine : o.hardLine + o.barLine + o.hardLine;
}

// The pieces of a panel built around an inner box [x0, y0, x1, y1] (the lettering plus its clearances).
// rec: the panel options plus cutY (the die bottom, for Open Bottom).
function roundRect(x0, y0, x1, y1, r) {
  if (!(r > 0)) return G.rect(x0, y0, x1, y1);
  const k = G.K * r;
  return [G.sub([
    G.M(x0 + r, y0), G.L(x1 - r, y0), G.C(x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r),
    G.L(x1, y1 - r), G.C(x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1),
    G.L(x0 + r, y1), G.C(x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r),
    G.L(x0, y0 + r), G.C(x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0),
  ], true)];
}
// To Inside: the lines run inward from the box, so the outermost line sits on it.
function hasFill(rec) { return !!rec.filled || rec.style === 'Frost Line'; }
function boxPieces(rec, box) {
  let [x0, y0, x1, y1] = box;
  const ring = ringWidth(rec);
  if (rec.toInside && ring > 0) { x0 += ring; y0 += ring; x1 -= ring; y1 -= ring; }
  const parts = [];
  const openB = !!rec.openBottom && PS.OPEN_BOTTOM_SHAPES.includes(rec.shape);
  const cutY = rec.cutY != null ? rec.cutY : y0;
  if (openB && rec.shape === 'Rectangle') y0 = cutY - (ring + (rec.scallop ? rec.radius : 0) + 1);
  if (rec.shape === 'Rectangle' && rec.rounded && !rec.scallop) {
    // rounded (outward) corners: the frost face has the radius, each line follows it at an even width
    const rr = Math.max(0, Math.min(rec.roundRadius > 0 ? rec.roundRadius : 1, (x1 - x0) / 2, (y1 - y0) / 2));
    const base = roundRect(x0, y0, x1, y1, rr);
    parts.push(...stackPieces(base, rec, null, 0, base));
  } else if (rec.shape === 'Rectangle') {
    const r = rec.scallop ? rec.radius : 0;
    parts.push(...stackPieces(null, rec, [x0, y0, x1, y1], r, PS.rectCurve(x0, y0, x1, y1, r)));
  } else {
    let base = PS.shapeAround(rec.shape, x0, y0, x1, y1);
    if (openB) {
      // keep the top half, carry the sides straight down past the cut line
      const bb = G.bbox(base);
      const legBottom = cutY - (ring + 1);
      base = G.union(G.rect(bb.x0, legBottom, bb.x1, bb.cy), base);
      y0 = legBottom;
    }
    parts.push(...stackPieces(base, rec, null, 0, base));
  }
  if (openB) {
    // cut every piece off at the die bottom: no bottom line, it runs off the stone
    const keep = G.rect(x0 - ring - 50, cutY, x1 + ring + 50, y1 + ring + 50);
    for (const p of parts) p.path = G.intersection(p.path, keep);
  }
  return parts;
}
// The pieces of a panel built on a chosen closed shape (ReCreate off)
function guidePieces(rec, guidePath) {
  let base = Math.abs(rec.offset) > 0.0001 ? G.offset(guidePath, rec.offset, 'miter', MITER_LIMIT) : guidePath;
  const ring = ringWidth(rec);
  if (rec.toInside && ring > 0) base = G.offset(base, -ring, 'miter', MITER_LIMIT); // lines run inward: the outer one sits on the shape
  if (!base.length) throw new Error(rec.offset < 0 ? `The shape is too small for a panel ${Math.abs(rec.offset)} in inside it.` : 'The shape is too small for these lines to run inward.');
  return stackPieces(base, rec, null, 0, base);
}
const RECIPE_KEYS = ['style', 'shape', 'offset', 'hardLine', 'frostLine', 'barLine', 'radius', 'scallop', 'rounded', 'roundRadius', 'textSpacing', 'panelSpacing', 'endSpacing', 'fixedWidth', 'toInside', 'filled', 'recreate', 'openBottom'];
function recipeFrom(o, extra) { const r = {}; for (const k of RECIPE_KEYS) r[k] = o[k]; return { ...r, ...extra }; }

// ---------- which panel a piece belongs to ----------
// A panel's pieces carry recipe.panel (the panel's key) and recipe.content (the ids of the lettering or guide
// shape it was built around). Lettering is never grouped with its panel unless the shop asks (groupText), so
// lines can be picked, nudged, spaced and restyled on their own. Older drawings kept everything in one
// 'MonuShop Panel' group; those are still understood (key 'g' + group id).
function isLegacyGroup(doc, gid) { return !!gid && !!doc.groups[gid] && doc.groups[gid].name === 'MonuShop Panel'; }
function partKey(doc, o) {
  if (!isPanelPart(o)) return null;
  if (o.recipe && o.recipe.panel) return o.recipe.panel;
  return isLegacyGroup(doc, o.group) ? 'g' + o.group : 'x' + o.id;
}
function panelParts(doc, key) {
  if (!key) return [];
  if (key[0] === 'g' && doc.groups[key.slice(1)]) return doc.members(key.slice(1)).filter((o) => isPanelPart(o) && !(o.recipe && o.recipe.panel));
  if (key[0] === 'x') { const o = doc.get(Number(key.slice(1))); return o && isPanelPart(o) ? [o] : []; }
  return doc.objects.filter((o) => isPanelPart(o) && o.recipe && o.recipe.panel === key);
}
function panelContent(doc, key) {
  if (key && key[0] === 'g' && doc.groups[key.slice(1)]) return doc.members(key.slice(1)).filter((o) => !isPanelPart(o) && o.part !== 'engaged-background');
  const p = panelParts(doc, key).find((o) => o.recipe && o.recipe.content);
  return p ? p.recipe.content.map((id) => doc.get(id)).filter(Boolean) : [];
}
// content id -> panel key, for every panel on the page
function contentIndex(doc) {
  const m = new Map();
  for (const o of doc.objects) {
    if (!isPanelPart(o)) continue;
    const key = partKey(doc, o);
    if (o.recipe && o.recipe.content) for (const id of o.recipe.content) m.set(id, key);
  }
  for (const [gid, g] of Object.entries(doc.groups)) {
    if (g.name !== 'MonuShop Panel') continue;
    for (const o of doc.members(gid)) if (!isPanelPart(o)) m.set(o.id, 'g' + gid);
  }
  return m;
}
function backgroundsOf(doc, texts) {
  const ids = new Set(texts.map((t) => t.id));
  return doc.objects.filter((o) => o.part === 'engaged-background' && o.recipe && (o.recipe.texts || []).some((id) => ids.has(id)));
}
// One "unit" per thing that moves as a piece: a group, or a panel with its lettering (when any of the panel's
// pieces is among ids), or a single object. Returns [{ ids, key }].
function unitsOf(doc, ids, opts = {}) {
  const idx = contentIndex(doc);
  const objs = ids.map((id) => doc.get(id)).filter(Boolean);
  const panelsPicked = new Set(objs.map((o) => partKey(doc, o)).filter(Boolean));
  if (opts.allPanels) for (const o of objs) if (idx.has(o.id)) panelsPicked.add(idx.get(o.id));
  const out = [], seen = new Set();
  for (const o of objs) {
    const pk = partKey(doc, o) || (panelsPicked.has(idx.get(o.id)) ? idx.get(o.id) : null);
    const key = pk ? 'panel ' + pk : o.group ? 'group ' + o.group : 'obj ' + o.id;
    if (seen.has(key)) continue; seen.add(key);
    let unit;
    if (pk) {
      const content = panelContent(doc, pk);
      unit = [...panelParts(doc, pk), ...content, ...backgroundsOf(doc, content.filter((c) => c.type === 'text'))];
      for (const u of [...unit]) if (u.group && !isLegacyGroup(doc, u.group)) unit.push(...doc.members(u.group));
    } else unit = o.group ? doc.members(o.group) : [o];
    out.push({ key, ids: [...new Set(unit.map((u) => u.id))] });
  }
  return out;
}

// the box lines are built on: the lettering (capital tops to baselines) plus its clearances, holding any
// raised-letter background whole (and clear of the lines when they run inward)
function frameAround(doc, content, o) {
  const ring = ringWidth(o);
  const ps = o.panelSpacing === 'auto' || o.panelSpacing == null ? o.textSpacing : o.panelSpacing;
  const outline = doc.bbox(content.map((c) => c.id));
  let x0 = outline.x0, x1 = outline.x1;
  let y0 = Infinity, y1 = -Infinity, tall = 0;
  for (const c of content) {
    const lb = letterBox(doc, c);
    y1 = Math.max(y1, lb.y1); y0 = Math.min(y0, lb.y0);
    tall = Math.max(tall, letterHeight(doc, c));
  }
  const es = o.endSpacing === 'auto' || o.endSpacing == null ? tall : o.endSpacing;
  const cx = (x0 + x1) / 2;
  if (o.fixedWidth > 0) {
    const room = o.toInside ? o.fixedWidth - 2 * ring : o.fixedWidth;
    if (room < x1 - x0) throw new Error(`Fixed width is narrower than the lettering (${(x1 - x0).toFixed(3)} in${o.toInside ? ' plus the lines' : ''}).`);
    x0 = cx - o.fixedWidth / 2; x1 = cx + o.fixedWidth / 2;
  } else { x0 -= es; x1 += es; }
  y0 -= ps; y1 += ps;
  const bgs = backgroundsOf(doc, content.filter((c) => c.type === 'text'));
  if (bgs.length) {
    const b = G.unionBox(bgs.map((g) => G.bbox(g.path)));
    const k = o.toInside ? ring : 0;
    x0 = Math.min(x0, b.x0 - k); y0 = Math.min(y0, b.y0 - k); x1 = Math.max(x1, b.x1 + k); y1 = Math.max(y1, b.y1 + k);
  }
  return [x0, y0, x1, y1];
}

/**
 * Build (or rebuild) panels. Bare lettering gets a new panel: multi-line text is split into lines, lines are
 * stacked with Text Spacing. Lettering already in a panel (or a panel's own pieces) rebuilds that panel in
 * place, each panel on its own; the lettering stays where it is and the inner frame is kept unless Fixed Width,
 * End Spacing or Panel Spacing changed. With ReCreate off the lines are built on one selected closed shape.
 * Every panel piece keeps the panel's recipe, so a stretched panel is rebuilt rather than stretched.
 * Returns { panelId, groupId, partIds, ids, width, height, message, panels: [every panel built] }.
 */
function buildPanel(doc, ids, options = {}) {
  const o = { ...PANEL_DEFAULTS, ...options };
  if (!STYLES.includes(o.style)) throw new Error(`Unknown panel style "${o.style}"`);
  if (!PS.PANEL_SHAPES.includes(o.shape)) throw new Error(`Unknown panel shape "${o.shape}"`);
  if (o.style !== 'Frost Line' && !(o.hardLine > 0)) throw new Error('Hard line must be more than 0.');
  return doc.transaction('Panel', () => {
    const sel = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
    if (!sel.length) throw new Error('Select the lettering first.');
    const idx = contentIndex(doc);
    const units = new Map(); // panel key -> Set of content
    const loose = [];
    const unit = (k) => { if (!units.has(k)) units.set(k, new Set()); return units.get(k); };
    for (const x of sel) {
      if (x.part === 'engaged-background') continue; // follows its lettering
      const pk = partKey(doc, x);
      if (pk) { const u = unit(pk); for (const c of panelContent(doc, pk)) u.add(c); continue; }
      if (idx.has(x.id)) { unit(idx.get(x.id)).add(x); continue; }
      if (x.part === 'panel-guide' && !o.recreate) { loose.push(x); continue; }
      if (x.part !== 'panel-guide') loose.push(x);
    }
    const results = [];
    for (const [key, set] of units) results.push(rebuildOne(doc, key, [...set], o));
    // a shape that already has a panel following it: picking it again rebuilds that panel
    for (const x of [...loose]) {
      const fk = followKey(doc, x);
      if (fk && loose.length === 1) { loose.splice(loose.indexOf(x), 1); results.push(rebuildOne(doc, fk, [], o)); }
    }
    if (loose.length) results.push(buildOne(doc, loose, o, null));
    if (!results.length) throw new Error('Nothing left to put a panel around.');
    const r0 = results[0];
    if (results.length === 1) return { ...r0, panels: results };
    return { ...r0, ids: results.flatMap((r) => r.ids), panels: results, message: `${results.length} panels rebuilt as ${o.style}.` };
  });
}

function followKey(doc, shape) {
  const p = doc.objects.find((x) => isPanelPart(x) && x.recipe && x.recipe.follow && x.recipe.source === shape.id);
  return p ? p.recipe.panel : null;
}
function rebuildOne(doc, key, content, o) {
  const parts = panelParts(doc, key);
  const old = (parts.find((p) => p.recipe && (p.recipe.inner || p.recipe.guide)) || {}).recipe || null;
  if (key[0] === 'g') doc.ungroup(key.slice(1));
  for (const c of content) if (isLegacyGroup(doc, c.group)) doc.ungroup(c.group);
  const anchor = parts.length ? parts.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a)) : null;
  const layer = anchor ? anchor.layer : undefined;
  // keep the inner frame when only the look changes (style, widths, shape, fill...), so hand spacing survives
  let keep = null;
  if (old && old.inner && o.recreate && content.length && !content.some((c) => c.part === 'panel-guide')) {
    const same = (k) => JSON.stringify(old[k] == null ? PANEL_DEFAULTS[k] : old[k]) === JSON.stringify(o[k]);
    const lb = G.unionBox(content.map((c) => letterBox(doc, c)));
    const [x0, y0, x1, y1] = old.inner;
    const fits = lb && lb.x0 >= x0 - 1e-6 && lb.x1 <= x1 + 1e-6 && lb.y0 >= y0 - 1e-6 && lb.y1 <= y1 + 1e-6;
    if (same('fixedWidth') && same('endSpacing') && same('panelSpacing') && fits) keep = old.inner.slice();
  }
  // the new pieces go where the old ones were in the stack
  const marker = anchor ? doc.add({ type: 'shape', path: [], name: 'panel marker' }, { behind: anchor.id }) : null;
  doc.remove(parts.map((p) => p.id));
  const followPath = old && old.follow ? old.outline : null;
  const res = buildOne(doc, followPath ? [] : content, o, { keepInner: keep, marker, layer, rebuilt: true, followPath });
  if (marker) doc.remove([marker.id]);
  return res;
}

// one closed shape and no lettering - a stone piece (the die) or a plain drawn outline (no finish, no fill):
// the panel follows it. A filled piece (lettering turned to curves, art) still gets a panel framed around it.
function followable(content) {
  const c = content.length === 1 ? content[0] : null;
  if (!c || c.type !== 'shape' || c.part === 'panel-guide' || isPanelPart(c)) return false;
  if (!(/^stone-/.test(c.part || '') || (!c.finish && !c.fill))) return false;
  const closed = c.path.filter((sp) => sp.closed);
  return closed.length > 0 && G.isClosed(closed);
}
function buildOne(doc, contentIn, o, ctx) {
  ctx = ctx || {};
  const L = require('./lettering');
  let content = contentIn.filter(Boolean);
  if (!content.length && !ctx.followPath) throw new Error('Nothing left to put a panel around.');
  let parts = [], guide = null, rec = null;
  let note = '';
  if (!o.recreate) {
    if (content.length !== 1 || content[0].type !== 'shape' || !G.isClosed(content[0].path)) {
      throw new Error('With ReCreate off, select one closed shape to build the panel on.');
    }
    guide = content[0];
    rec = recipeFrom(o, { guide: true });
    parts = guidePieces(rec, guide.path);
    guide.part = 'panel-guide'; guide.finish = null; guide.fill = null; guide.stroke = null; guide.name = 'Panel guide';
  } else if (ctx.followPath || followable(content)) {
    // a die (or any closed shape) with no lettering: the panel follows its outline, Offset in (negative) or out.
    // The shape itself is left alone; the panel keeps a copy of the outline so it can be rebuilt or stretched.
    const outline = ctx.followPath || G.clone(content[0].path.filter((sp) => sp.closed));
    rec = recipeFrom(o, { follow: true, outline, source: content[0] ? content[0].id : undefined });
    parts = guidePieces(rec, outline);
    content = [];
  } else {
    content = content.filter((c) => c.part !== 'panel-guide');
    if (!content.length) throw new Error('Nothing left to put a panel around.');
    let frame = ctx.keepInner;
    if (!frame) {
      if (!ctx.rebuilt) {
        // bare lettering: one text per line, stacked under the first with Text Spacing
        content = content.flatMap((c) => (c.type === 'text' ? L.splitLines(doc, c) : [c]));
        if (content.length > 1) stackLines(doc, content, o.textSpacing);
        L.refreshEngaged(doc, content.filter((c) => c.type === 'text').map((c) => c.id));
      }
      frame = frameAround(doc, content, o);
    }
    if (o.openBottom && !PS.OPEN_BOTTOM_SHAPES.includes(o.shape)) note = ' Open Bottom left off - it works on Rectangle, Oval, Circle, Hexagon and Octagon.';
    let cutY = frame[1];
    if (o.openBottom) for (const d of doc.objects.filter((x) => x.part === 'stone-die')) cutY = Math.min(cutY, G.bbox(d.path).y0);
    rec = recipeFrom(o, { inner: frame, cutY });
    parts = boxPieces(rec, frame);
  }
  const contentObjs = guide ? [guide] : content;
  const bgs = guide ? [] : backgroundsOf(doc, content.filter((c) => c.type === 'text'));
  const key = 'p' + doc.newId();
  rec = { ...rec, panel: key, content: contentObjs.map((c) => c.id) };
  // panel pieces go directly behind the lettering (and its raised-letter background): fill lowest, rings above it
  const stack = [...contentObjs, ...bgs];
  const followed = rec.follow ? doc.get(rec.source) : null;
  const behind = ctx.marker || guide || (stack.length ? stack.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a)) : null);
  const made = [];
  // added back to front: each new piece goes just behind the lettering (or just in front of the followed shape)
  let front = followed && !ctx.marker ? followed.id : null;
  for (const p of parts) {
    const obj = { type: 'shape', path: p.path, part: p.part, finish: p.finish, name: 'Panel ' + p.part.replace('panel-', ''), recipe: { ...rec } };
    if (ctx.layer !== undefined) obj.layer = ctx.layer;
    const m = front != null ? doc.add(obj, { front }) : behind ? doc.add(obj, { behind: behind.id }) : doc.add(obj);
    if (front != null) front = m.id;
    made.push(m);
  }
  const all = [...made, ...bgs, ...contentObjs];
  let gid = null;
  if (o.groupText) gid = doc.group(all.map((x) => x.id), 'MonuShop Panel');
  const pb = G.unionBox(made.map((m) => G.bbox(m.path))) || doc.bbox(all.map((x) => x.id));
  return {
    // after a build the frost face is what's picked (to restyle or knock out); no face: the lines
    selectIds: made.some((m) => m.part === 'panel-fill') ? made.filter((m) => m.part === 'panel-fill').map((m) => m.id) : made.map((m) => m.id),
    panelId: key, groupId: gid, partIds: made.map((m) => m.id), ids: all.map((x) => x.id), width: pb.w, height: pb.h,
    message: `${o.style} panel ${ctx.rebuilt ? 'rebuilt' : 'built'}: ${pb.w.toFixed(3)} x ${pb.h.toFixed(3)} in overall.${note}`,
  };
}

/**
 * Die Panel: one step for the panel that follows the die. The die outline is brought in by `inset` (2 in to
 * start), that is the frost face, and the panel's lines (Single Line: a 0.09 black band) go outside it. Tagged
 * to the stone, so a Stone Builder re-run rebuilds it; picking it again replaces it.
 * opts: { inset, style, hardLine, frostLine, barLine }. Returns { faceId, bandId, panelId, ids }.
 */
function diePanel(doc, ids, opts = {}) {
  const CH = require('./chamfer');
  const o = { ...PANEL_DEFAULTS, style: 'Single Line', inset: 2, ...opts, filled: true, toInside: false, offset: 0 };
  if (!(o.inset > 0)) throw new Error('Type how far in from the die edge the panel goes (inches).');
  return doc.transaction('Die Panel', () => {
    const die = CH.findDie(doc, ids || []);
    if (!die) throw new Error('Select the die (or any part of the stone).');
    const owner = CH.ownerKey(die);
    doc.remove(doc.objects.filter((x) => isPanelPart(x) && x.recipe && x.recipe.dieInset != null && x.owner === owner).map((x) => x.id));
    const base = G.offset(die.path, -o.inset, 'miter', MITER_LIMIT);
    if (!base.length) throw new Error(`The die is too small for a panel ${o.inset} in in from its edge.`);
    const key = 'p' + doc.newId();
    const rec = { ...recipeFrom(o), dieInset: o.inset, panel: key, content: [] };
    const pieces = stackPieces(base, o, null, 0, base);
    let at = die.id;
    const made = [];
    for (const p of pieces) {
      const m = doc.add({ type: 'shape', path: p.path, part: p.part, finish: p.finish, name: 'Die panel ' + p.part.replace('panel-', ''), stoneId: die.stoneId, owner, recipe: { ...rec } }, { front: at });
      made.push(m); at = m.id;
    }
    const band = made.find((m) => m.part === 'panel-hardline') || made[made.length - 1];
    const face = made.find((m) => m.part === 'panel-fill');
    return { faceId: face.id, bandId: band.id, panelId: key, ids: made.map((m) => m.id) };
  });
}

// Stretching a panel: the panel is rebuilt at the new inner size with its lines at their true width; lettering
// that is being stretched with it moves along but keeps its ordered height. Returns { ids, backgrounds } of what
// it took care of, or null (an older panel with no recipe: it scales like any shape).
function rescalePanel(doc, key, sx, sy, cx, cy, selected = null) {
  if (typeof key === 'string' && doc.groups[key]) key = 'g' + key; // a group id from an older caller
  const parts = panelParts(doc, key);
  const withRec = parts.find((p) => p.recipe && (p.recipe.inner || p.recipe.guide || p.recipe.follow));
  if (!withRec) return null;
  let rec = withRec.recipe;
  const content = panelContent(doc, key);
  const moving = content.filter((c) => c.part !== 'panel-guide' && (!selected || selected.has(c.id)));
  let pieces;
  if (rec.follow) {
    rec = { ...rec, outline: G.transform(rec.outline, [sx, 0, 0, sy, cx * (1 - sx), cy * (1 - sy)]) };
    pieces = guidePieces(rec, rec.outline);
  } else if (rec.guide) {
    const guide = content.find((m) => m.part === 'panel-guide');
    if (!guide) return null;
    doc.scale([guide.id], sx, sy, cx, cy);
    pieces = guidePieces(rec, guide.path);
  } else {
    const [x0, y0, x1, y1] = rec.inner;
    const X = (x) => cx + (x - cx) * sx, Y = (y) => cy + (y - cy) * sy;
    const inner = [Math.min(X(x0), X(x1)), Math.min(Y(y0), Y(y1)), Math.max(X(x0), X(x1)), Math.max(Y(y0), Y(y1))];
    rec = { ...rec, inner };
    pieces = boxPieces(rec, inner);
  }
  for (const c of moving) {
    if (c.type === 'text') { const b = T.letterBox(c); doc.move([c.id], cx + (b.cx - cx) * sx - b.cx, cy + (b.cy - cy) * sy - b.cy); }
    else doc.scale([c.id], sx, sy, cx, cy);
  }
  const first = parts.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a));
  for (const p of pieces) {
    doc.add({ type: 'shape', path: p.path, part: p.part, finish: p.finish, name: 'Panel ' + p.part.replace('panel-', ''), recipe: { ...rec }, group: first.group || null, layer: first.layer }, { behind: first.id });
  }
  doc.remove(parts.map((p) => p.id));
  const guideIds = content.filter((c) => c.part === 'panel-guide').map((c) => c.id);
  const bgs = backgroundsOf(doc, moving.filter((c) => c.type === 'text')).map((b) => b.id);
  return { ids: [...doc.objects.filter((x) => x.recipe && x.recipe.panel === rec.panel && isPanelPart(x)).map((x) => x.id), ...moving.map((c) => c.id), ...guideIds, ...parts.map((p) => p.id)], backgrounds: bgs };
}

// Space Lines: stack the selected lines top to bottom with an exact gap (capital tops to baselines). A
// multi-line text is split into one text per line first. A panel moves as one piece only when its own lines
// (hard line, fill) are picked too; lines inside a panel are spaced on their own.
function spaceLines(doc, ids, gap = 0.5) {
  return doc.transaction('Space Lines', () => {
    const L = require('./lettering');
    const picked = [];
    for (const id of doc.expand(ids)) { const o = doc.get(id); if (!o) continue; if (o.type === 'text') picked.push(...L.splitLines(doc, o).map((t) => t.id)); else picked.push(id); }
    const units = unitsOf(doc, picked).filter((u) => !(u.ids.length === 1 && doc.get(u.ids[0]).part === 'engaged-background'));
    const arr = units.sort((a, b) => doc.bbox(b.ids).y1 - doc.bbox(a.ids).y1);
    for (let i = 1; i < arr.length; i++) {
      const u = unitBox(doc, arr[i - 1]), l = unitBox(doc, arr[i]);
      doc.move(arr[i].ids, 0, u.y0 - gap - l.y1);
    }
    L.refreshEngaged(doc, arr.filter((u) => u.ids.length === 1).map((u) => u.ids[0]));
    return arr.length;
  });
}
// Space Across: line them up left to right with an exact side gap; the leftmost stays put
function spaceAcross(doc, ids, gap = 0.25) {
  return doc.transaction('Space Across', () => {
    const arr = unitsOf(doc, doc.expand(ids), { allPanels: true }).sort((a, b) => doc.bbox(a.ids).x0 - doc.bbox(b.ids).x0);
    let x = doc.bbox(arr[0].ids).x1;
    for (let i = 1; i < arr.length; i++) {
      const b = doc.bbox(arr[i].ids);
      doc.move(arr[i].ids, x + gap - b.x0, 0);
      x = x + gap + b.w;
    }
    return arr.length;
  });
}
function unitBox(doc, u) {
  const objs = u.ids.map((id) => doc.get(id));
  const texts = objs.filter((o) => o.type === 'text');
  if (texts.length && texts.length === objs.filter((o) => o.part !== 'engaged-background').length) return G.unionBox(texts.map((t) => T.letterBox(t)));
  return doc.bbox(u.ids);
}

module.exports = { diePanel, roundRect, STYLES, PANEL_DEFAULTS, ringWidth, boxPieces, guidePieces, buildPanel, rescalePanel, spaceLines, spaceAcross, isPanelPart, panelParts, panelContent, partKey, contentIndex, unitsOf };

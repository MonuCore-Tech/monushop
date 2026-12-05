'use strict';
// Lettering (letter height by true capital, V-Cut / Frost / Polish, outline, quick edit list) and
// Raised Letters (blasted background with letter-shaped holes, linked to its lettering).
const G = require('../geom');
const T = require('../text');
const F = require('../finish');

const ENGAGED_MARGIN = 0.375; // GUESS (preset, spec): confirm with the shop
const OUTLINE_BAND = 0.09;

function addText(doc, props) {
  return doc.transaction('Add Text', () => doc.add({
    type: 'text', text: 'TEXT', font: 'MonuShop Block', capHeight: 1.5, x: 0, y: 0, align: 'center',
    lineGap: null, letterSpacing: 0, style: 'vcut', outline: 0, finish: 'Black', finishId: '0', ...props,
  }));
}

// Letter Height: the reference capital measures exactly the typed height; the baseline stays put
function setLetterHeight(doc, ids, height, ref = 'H') {
  if (!(height > 0)) throw new Error('Type a letter height in inches.');
  return doc.transaction('Letter Height', () => {
    const texts = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && o.type === 'text');
    if (!texts.length) throw new Error('No live text in the selection (text converted to curves can be sized with Size by Line).');
    for (const t of texts) {
      for (let i = 0; i < 3; i++) { // measured, so any font's capital comes out exact
        const cap = T.measureCap(t, ref);
        if (!(cap > 0)) break;
        t.capHeight *= height / cap;
        if (Math.abs(T.measureCap(t, ref) - height) < 1e-7) break;
      }
    }
    refreshEngaged(doc, texts.map((t) => t.id)); // a raised-letter background follows the new height
    return { count: texts.length, measured: T.measureCap(texts[0], ref) };
  });
}

// Letter Style: V-Cut / Frost / Polish, optional outline band (never on V-Cut)
function setLetterStyle(doc, ids, style, outline = 0) {
  const st = String(style).toLowerCase().replace('-', '');
  const fin = st === 'vcut' ? 'Black' : st === 'frost' ? 'Frost' : st === 'polish' ? 'Polish' : null;
  if (!fin) throw new Error(`Unknown letter style "${style}"`);
  if (outline > 0 && st === 'vcut') throw new Error("V-Cut letters don't take an outline - pick Frost or Polish, or untick Outline.");
  return doc.transaction('Letter Style', () => {
    // lettering only: panel lines, fills, raised-letter backgrounds, stone pieces and proof shading are never restyled
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && (o.type === 'text' || (o.type === 'shape' && !/^(panel-|engaged-|stone-|shade-)/.test(o.part || ''))));
    if (!objs.length) throw new Error('No lettering in the selection.');
    for (const o of objs) {
      doc.setFinish(o, fin);
      o.style = (st === 'vcut' ? 'vcut' : st) + (outline > 0 ? '-outline' : '');
      o.outline = outline > 0 ? outline : 0;
      if (o.type === 'shape') o.stroke = outline > 0 ? { width: 2 * outline, color: '#000000', behindFill: true, scaleWithShape: false, join: 'round' } : null;
    }
    return objs.length;
  });
}

// One text per line: a multi-line text becomes separate live texts at the same places (same font, height,
// alignment and style), so each line can be spaced and nudged on its own. Returns the texts, top line first.
function splitLines(doc, t) {
  const lines = String(t.text || '').split('\n');
  if (lines.length < 2 || t.type !== 'text') return [t];
  const cap = t.capHeight || 1;
  const gap = t.lineGap != null ? t.lineGap : 0.5 * cap;
  const props = { ...t };
  delete props.id;
  const out = [t];
  let prev = t;
  for (let i = 1; i < lines.length; i++) {
    const n = doc.add({ ...props, text: lines[i], y: t.y - i * (cap + gap), lineGap: null }, { front: prev.id });
    out.push(n); prev = n;
  }
  t.text = lines[0]; t.lineGap = null;
  for (const bg of doc.objects.filter((o) => o.part === 'engaged-background' && o.recipe && (o.recipe.texts || []).includes(t.id))) {
    bg.recipe = { ...bg.recipe, texts: [...bg.recipe.texts, ...out.slice(1).map((n) => n.id)] };
  }
  return out;
}

// Quick Edit: every text on the page
function quickEditList(doc) {
  return doc.objects.filter((o) => o.type === 'text').map((o) => ({ id: o.id, text: o.text, capHeight: o.capHeight, font: o.font, style: o.style }));
}
function retype(doc, id, text) {
  return doc.transaction('Edit Text', () => {
    const o = doc.get(id); if (!o || o.type !== 'text') throw new Error('Not a text object');
    o.text = text;
    refreshEngaged(doc, [id]);
  });
}

// Raised Letters: rectangle margin around the lettering (or a chosen closed shape) becomes the
// blasted Frost background with letter-shaped holes; the live letters stay on top as Polish.
function buildEngaged(doc, ids, opts = {}) {
  const margin = opts.margin != null ? opts.margin : ENGAGED_MARGIN;
  return doc.transaction('Raised Letters', () => {
    const sel = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
    const texts = sel.filter((o) => o.type === 'text');
    // a selected background brings its lettering along
    for (const bg of sel.filter((o) => o.part === 'engaged-background')) {
      const m = /^text (\d+)$/.exec(bg.owner || '');
      if (m) { const t = doc.get(Number(m[1])); if (t && !texts.includes(t)) texts.push(t); }
    }
    if (!texts.length) throw new Error('Select the lettering (live text).');
    const area = opts.areaId ? doc.get(opts.areaId) : sel.find((o) => o.type === 'shape' && o.part !== 'engaged-background' && G.isClosed(o.path));
    return engagedFor(doc, texts, { margin, areaPath: area ? area.path : null, areaId: area ? area.id : null });
  });
}

function engagedFor(doc, texts, { margin, areaPath, areaId }) {
  const keys = new Set(texts.map((t) => `text ${t.id}`));
  const olds = doc.objects.filter((o) => o.part === 'engaged-background' && keys.has(o.owner));
  const prevArea = olds.find((o) => o.recipe && o.recipe.areaId != null);
  doc.remove(olds.map((o) => o.id));
  const letters = G.unionAll(texts.map((t) => T.outline(t)));
  let area = areaPath;
  if (!area && prevArea && doc.get(prevArea.recipe.areaId)) { area = doc.get(prevArea.recipe.areaId).path; areaId = prevArea.recipe.areaId; }
  if (!area) {
    const b = G.unionBox(texts.map((t) => G.bbox(T.outline(t))));
    area = G.rect(b.x0 - margin, b.y0 - margin, b.x1 + margin, b.y1 + margin);
  }
  const bgPath = G.difference(area, letters);
  const front = texts.reduce((a, b) => (doc.indexOf(b.id) > doc.indexOf(a.id) ? b : a));
  const bg = doc.add({
    type: 'shape', path: bgPath, part: 'engaged-background', finish: 'Frost', finishId: '4',
    owner: `text ${texts[0].id}`, recipe: { margin, areaId: areaId || null, texts: texts.map((t) => t.id) },
    name: 'Engaged background', group: front.group || null,
  }, { behind: texts.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a)).id });
  for (const t of texts) { doc.setFinish(t, 'Polish'); t.style = 'engaged'; t.outline = 0; }
  return bg;
}

// Live link: after lettering moves or is retyped, its background is rebuilt to match
function refreshEngaged(doc, changedIds) {
  const changed = new Set(changedIds.map(Number));
  const bgs = doc.objects.filter((o) => o.part === 'engaged-background' && o.recipe && o.recipe.texts && o.recipe.texts.some((id) => changed.has(id)));
  for (const bg of bgs) {
    if (changed.has(bg.id)) continue; // moved together with its lettering: already in place
    const texts = bg.recipe.texts.map((id) => doc.get(id)).filter(Boolean);
    if (!texts.length) { doc.remove([bg.id]); continue; }
    engagedFor(doc, texts, { margin: bg.recipe.margin, areaPath: null, areaId: bg.recipe.areaId });
  }
  return bgs.length;
}

// Turn live lettering into cut shapes: letters (and their outline band, if any)
function textToShapes(doc, t) {
  const letters = G.unionAll([T.outline(t)]);
  const out = [{ type: 'shape', path: letters, part: t.part || null, finish: t.finish, finishId: F.finishId(t.finish), name: `Lettering "${t.text}"`, layer: t.layer }];
  if (t.outline > 0) out.push({ type: 'shape', path: G.ring(letters, 0, t.outline, 'round'), finish: 'Black', finishId: '0', name: `Lettering outline "${t.text}"`, layer: t.layer });
  return out;
}

module.exports = { ENGAGED_MARGIN, OUTLINE_BAND, addText, splitLines, setLetterHeight, setLetterStyle, quickEditList, retype, buildEngaged, refreshEngaged, textToShapes };

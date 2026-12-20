'use strict';
// Lettering (letter height by true capital, V-Cut / Frost / Polish, outline, quick edit list) and
// Raised Letters (blasted background with letter-shaped holes, linked to its lettering).
const G = require('../geom');
const T = require('../text');
const fonts = require('../fonts');
const F = require('../finish');

const ENGAGED_MARGIN = 0.375; // GUESS (preset, spec): confirm with the shop
const OUTLINE_BAND = 0.09;

// The shop's default lettering font and height (Settings), used when new lettering doesn't name its own
const BUILT_IN = { font: 'MonuShop Block', capHeight: 1.5 };
let defaults = { ...BUILT_IN };
function setDefaults(d) {
  defaults = { ...BUILT_IN };
  if (d && d.font) defaults.font = d.font;
  if (d && d.capHeight > 0) defaults.capHeight = d.capHeight;
  return { ...defaults };
}
function getDefaults() { return { ...defaults }; }

function addText(doc, props) {
  const p = { ...props };
  for (const k of ['font', 'capHeight']) if (p[k] == null || p[k] === '') delete p[k];
  return doc.transaction('Add Text', () => doc.add({
    type: 'text', text: 'TEXT', font: defaults.font, capHeight: defaults.capHeight, x: 0, y: 0, align: 'center',
    lineGap: null, letterSpacing: 0, style: 'vcut', outline: 0, finish: 'Black', finishId: '0', ...p,
  }));
}

// Letter Height: the reference capital measures exactly the typed height; the baseline stays put.
// opts.smallerBelow: lines after the first are that much smaller (the shop's dates, 1/4 in under the name).
// Without it, lines that already have their own height keep the same step under the first line.
function setLetterHeight(doc, ids, height, ref = 'H', opts = {}) {
  if (!(height > 0)) throw new Error('Type a letter height in inches.');
  return doc.transaction('Letter Height', () => {
    const texts = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && o.type === 'text');
    if (!texts.length) throw new Error('No live text in the selection (text converted to curves can be sized with Size by Line).');
    for (const t of texts) {
      const n = String(t.text || '').split('\n').length;
      const first0 = T.measureCap(t, ref);
      let lh = null;
      if (opts.smallerBelow > 0 && n > 1) lh = [null, ...Array(n - 1).fill(height - opts.smallerBelow)];
      else if (Array.isArray(t.lineHeights) && t.lineHeights.some((v) => v > 0)) lh = t.lineHeights.slice(0, n).map((v, i) => (i && v > 0 ? v - first0 + height : null));
      if (lh && lh.some((v) => v != null && !(v > 0))) throw new Error('The lower lines would have no height left - pick a smaller step.');
      t.lineHeights = lh && lh.some((v) => v > 0) ? lh : undefined;
      if (t.lineHeights === undefined) delete t.lineHeights;
      for (let i = 0; i < 3; i++) { // measured, so any font's capital comes out exact
        const cap = T.measureCap(t, ref);
        if (!(cap > 0)) break;
        t.capHeight *= height / cap;
        if (Math.abs(T.measureCap(t, ref) - height) < 1e-7) break;
      }
      // the lower lines measured too (their step is in true inches whatever the font)
      if (opts.smallerBelow > 0 && t.lineHeights) calibrateLines(t, t.lineHeights.map((v, i) => (i ? height - opts.smallerBelow : null)), ref);
    }
    refreshEngaged(doc, texts.map((t) => t.id)); // a raised-letter background follows the new height
    return { count: texts.length, measured: T.measureCap(texts[0], ref) };
  });
}

// Lines 2 on with their own height: adjust each until its reference capital measures the wanted true height
function calibrateLines(t, want, ref = 'H') {
  if (!Array.isArray(t.lineHeights)) return;
  for (let i = 1; i < t.lineHeights.length; i++) {
    if (!(want[i] > 0) || !(t.lineHeights[i] > 0)) continue;
    for (let k = 0; k < 3; k++) {
      const m = T.measureLineCap(t, i, ref);
      if (!(m > 0) || Math.abs(m - want[i]) < 1e-7) break;
      t.lineHeights[i] *= want[i] / m;
    }
  }
}

// Font: the selected lettering takes another font and keeps its true capital height (each line measured the
// same as before), in one undo step.
function setFont(doc, ids, font) {
  if (!font) throw new Error('Pick a font.');
  return doc.transaction('Font', () => {
    const texts = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && o.type === 'text');
    for (const t of texts) {
      const n = String(t.text || '').split('\n').length;
      const caps = [...Array(n).keys()].map((i) => T.measureLineCap(t, i));
      fonts.assertText(font, t.text);
      t.font = font;
      if (caps[0] > 0) setLetterHeight(doc, [t.id], caps[0]);
      calibrateLines(t, caps);
    }
    refreshEngaged(doc, texts.map((t) => t.id));
    return texts.length;
  });
}

// New lettering whose reference capital measures exactly the typed height (whatever the font), one undo step
function addTrueText(doc, props) {
  return doc.transaction('Add Text', () => {
    const t = addText(doc, props);
    const h = props && props.capHeight > 0 ? props.capHeight : defaults.capHeight;
    if (T.measureCap(t) > 0) setLetterHeight(doc, [t.id], h);
    return t;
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
    // raised letters given another style: their background goes (or is rebuilt around the lines still raised)
    const leaving = new Set(objs.filter((o) => o.type === 'text' && o.style === 'engaged').map((o) => o.id));
    for (const bg of doc.objects.filter((b) => b.part === 'engaged-background' && b.recipe && (b.recipe.texts || []).some((id) => leaving.has(id)))) {
      const keep = bg.recipe.texts.filter((id) => !leaving.has(id)).map((id) => doc.get(id)).filter(Boolean);
      doc.remove([bg.id]);
      if (keep.length) engagedFor(doc, keep, { margin: bg.recipe.margin, areaPath: null, areaId: bg.recipe.areaId });
    }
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
  const lay = T.layout(t).lines;
  const props = { ...t };
  delete props.id; delete props.lineHeights;
  const out = [t];
  let prev = t;
  for (let i = 1; i < lines.length; i++) {
    const n = doc.add({ ...props, text: lines[i], capHeight: T.lineCap(t, i), y: lay[i].baseline, lineGap: null }, { front: prev.id });
    out.push(n); prev = n;
  }
  t.text = lines[0]; t.lineGap = null; delete t.lineHeights;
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
    fonts.assertText(o.font, text);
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
  if (texts.some(t => fonts.isNativeName(t.font))) throw new Error('MonuFont Studio v1 lettering is draft-only; raised-letter production geometry is not available.');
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
  if (fonts.isNativeName(t.font)) throw new Error('MonuFont Studio v1 lettering is draft-only; conversion to cut shapes is not available.');
  const letters = G.unionAll([T.outline(t)]);
  const out = [{ type: 'shape', path: letters, part: t.part || null, finish: t.finish, finishId: F.finishId(t.finish), name: `Lettering "${t.text}"`, layer: t.layer }];
  if (t.outline > 0) out.push({ type: 'shape', path: G.ring(letters, 0, t.outline, 'round'), finish: 'Black', finishId: '0', name: `Lettering outline "${t.text}"`, layer: t.layer });
  return out;
}

module.exports = { setFont, addTrueText, setDefaults, getDefaults, ENGAGED_MARGIN, OUTLINE_BAND, addText, splitLines, setLetterHeight, setLetterStyle, quickEditList, retype, buildEngaged, refreshEngaged, textToShapes };

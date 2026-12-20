'use strict';
// Monument lettering. A text object stays live (retype any time) and carries its ordered letter height
// as the true capital height in inches, its style (V-Cut / Frost / Polish / Engaged) and outline band.
// Text fields: text (lines split on \n), font, capHeight, x (centre, left or right per align), y (first
// baseline), align 'center'|'left'|'right', lineGap (cap top of a line to the baseline above), letterSpacing,
// hScale (width only: 0.5 = condensed to half width; the capital keeps the ordered height),
// lineHeights (optional, per line: the measured capital height in inches of that line; empty = capHeight).
const G = require('./geom');
const fonts = require('./fonts');

const LETTER_STYLES = ['vcut', 'frost', 'polish', 'frost-outline', 'polish-outline', 'engaged'];

const cache = new Map();
function key(t) { return JSON.stringify([t.text, t.font, t.capHeight, t.x, t.y, t.align, t.lineGap, t.letterSpacing, t.hScale, t.lineHeights || null]); }

// The font's capital "H" height per inch of capHeight, so a line can be drawn at an exact measured height
const ratios = new Map();
function capRatio(fontName) {
  const font = fonts.getFont(fontName);
  if (font.monufont) return font.referenceRatio;
  if (ratios.has(font.name)) return ratios.get(font.name);
  const b = G.bbox(font.layoutLine('H', 0).path);
  const r = b && b.h > 0 ? b.h : 1;
  ratios.set(font.name, r);
  return r;
}
// capHeight setting that line i is drawn with
function lineCap(t, i) {
  const lh = Array.isArray(t.lineHeights) ? t.lineHeights[i] : null;
  return lh > 0 ? lh / capRatio(t.font) : t.capHeight || 1;
}

// Letter outlines in page inches (curves), plus metrics
function layout(t) {
  const k = key(t);
  if (cache.has(k)) return cache.get(k);
  const font = fonts.getFont(t.font);
  const cap = lineCap({ ...t, lineHeights: null }, 0);
  const lines = String(t.text || '').split('\n');
  const hs = t.hScale > 0 ? t.hScale : 1;
  let path = [];
  const lineBoxes = [];
  let base = t.y;
  lines.forEach((line, i) => {
    // each line at its own height; the gap above a line comes from that line's height
    const c = i === 0 ? cap : lineCap(t, i);
    if (i > 0) base -= (t.lineGap != null ? t.lineGap : 0.5 * c) + c;
    const res = font.layoutLine(line, (t.letterSpacing || 0) / c);
    const width = res.advance * c * hs;
    let left;
    if (t.align === 'left') left = t.x;
    else if (t.align === 'right') left = t.x - width;
    else left = t.x - width / 2;
    const p = G.transform(res.path, [c * hs, 0, 0, c, left, base]);
    path = path.concat(p);
    lineBoxes.push({ x0: left, x1: left + width, baseline: base, capTop: base + c, cap: c });
  });
  const out = { path, lines: lineBoxes, font: font.name };
  if (cache.size > 2000) cache.clear();
  cache.set(k, out);
  return out;
}

function outline(t) { return layout(t).path; }

// Box the shop measures lettering by: sides from the outline, top = capital tops, bottom = last baseline
function letterBox(t) {
  const L = layout(t);
  const b = G.bbox(L.path);
  const capTop = Math.max(...L.lines.map((l) => l.capTop));
  const baseline = Math.min(...L.lines.map((l) => l.baseline));
  const x0 = b ? b.x0 : Math.min(...L.lines.map((l) => l.x0));
  const x1 = b ? b.x1 : Math.max(...L.lines.map((l) => l.x1));
  return { x0, x1, y0: baseline, y1: capTop, w: x1 - x0, h: capTop - baseline, cx: (x0 + x1) / 2, cy: (baseline + capTop) / 2 };
}

// Measure the reference capital ("H") the way MonuShop does: draw it with the same settings, read its height
function measureCap(t, ref = 'H') {
  const font = fonts.getFont(t.font);
  if (font.monufont && ref === 'H') {
    if (!font.reference) return t.capHeight || 1;
    ref = font.reference;
  }
  const p = outline({ ...t, text: ref, lineGap: 0, lineHeights: null });
  const b = G.bbox(p);
  return b ? b.h : 0;
}

// Outline band (frost-outline / polish-outline): a ring of the given width around the letters
function outlineBand(t, band) {
  const letters = fillRule(t)==='nonzero'?G.unionNonzero(outline(t)):G.unionAll([outline(t)]);
  return G.ring(letters, 0, band, 'round');
}

// Measured capital height of line i (line 0 follows capHeight; later lines may have their own height)
function measureLineCap(t, i, ref = 'H') {
  if (!i) return measureCap(t, ref);
  return measureCap({ ...t, capHeight: lineCap(t, i), lineHeights: null }, ref);
}

function fillRule(t){return fonts.getFont(t.font).fillRule==='nonzero'?'nonzero':'evenodd';}

module.exports = { fillRule, LETTER_STYLES, layout, outline, letterBox, measureCap, measureLineCap, lineCap, capRatio, outlineBand };

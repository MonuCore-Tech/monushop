'use strict';
// Monument lettering. A text object stays live (retype any time) and carries its ordered letter height
// as the true capital height in inches, its style (V-Cut / Frost / Polish / Engaged) and outline band.
// Text fields: text (lines split on \n), font, capHeight, x (centre, left or right per align), y (first
// baseline), align 'center'|'left'|'right', lineGap (cap top of a line to the baseline above), letterSpacing,
// hScale (width only: 0.5 = condensed to half width; the capital keeps the ordered height).
const G = require('./geom');
const fonts = require('./fonts');

const LETTER_STYLES = ['vcut', 'frost', 'polish', 'frost-outline', 'polish-outline', 'engaged'];

const cache = new Map();
function key(t) { return JSON.stringify([t.text, t.font, t.capHeight, t.x, t.y, t.align, t.lineGap, t.letterSpacing, t.hScale]); }

// Letter outlines in page inches (curves), plus metrics
function layout(t) {
  const k = key(t);
  if (cache.has(k)) return cache.get(k);
  const font = fonts.getFont(t.font);
  const cap = t.capHeight || 1;
  const lines = String(t.text || '').split('\n');
  const gap = t.lineGap != null ? t.lineGap : 0.5 * cap;
  const hs = t.hScale > 0 ? t.hScale : 1;
  let path = [];
  const lineBoxes = [];
  lines.forEach((line, i) => {
    const res = font.layoutLine(line, (t.letterSpacing || 0) / cap);
    const width = res.advance * cap * hs;
    const base = t.y - i * (cap + gap);
    let left;
    if (t.align === 'left') left = t.x;
    else if (t.align === 'right') left = t.x - width;
    else left = t.x - width / 2;
    const p = G.transform(res.path, [cap * hs, 0, 0, cap, left, base]);
    path = path.concat(p);
    lineBoxes.push({ x0: left, x1: left + width, baseline: base, capTop: base + cap });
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
  const p = outline({ ...t, text: ref, lineGap: 0 });
  const b = G.bbox(p);
  return b ? b.h : 0;
}

// Outline band (frost-outline / polish-outline): a ring of the given width around the letters
function outlineBand(t, band) {
  const letters = G.unionAll([outline(t)]);
  return G.ring(letters, 0, band, 'round');
}

module.exports = { LETTER_STYLES, layout, outline, letterBox, measureCap, outlineBand };

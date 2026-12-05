'use strict';
// Proof drawing as SVG: either the finish map (grays) or the granite view (real stone images at true size).
// drawItems() is the shared "what gets drawn, in what order, in what color" list that raster.js and pdf.js use too.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const G = require('../geom');
const GR = require('./granite');

// Live lettering style -> finish when the text object carries no finish of its own
const STYLE_FINISH = { vcut: 'Black', frost: 'Frost', 'frost-outline': 'Frost', polish: 'Polish', 'polish-outline': 'Polish', engaged: 'Black' };

/**
 * Ordered list of things to draw on the active page.
 * @returns {{items:Array, box:object|null}} item = {kind:'path', path, fill, finish, opacity, stroke, slot, tile}
 *   or {kind:'image', href, x, y, w, h, opacity}. tile = absolute granite image path (granite view only).
 */
function drawItems(doc, opts = {}) {
  const view = opts.view || 'finish';
  const granite = opts.granite || null;
  const includeShading = opts.includeShading !== false;
  const items = [];
  for (const o of doc.objects) {
    const lay = doc.layer ? doc.layer(o.layer) : null;
    if (lay && lay.visible === false) continue;
    const part = o.part || '';
    if (part.startsWith('shade-') && !includeShading) continue;
    const opacity = o.opacity != null ? o.opacity : 1;
    if (o.type === 'image') {
      items.push({ kind: 'image', href: o.href, x: o.x, y: o.y, w: o.w, h: o.h, opacity });
      continue;
    }
    const p = doc.geometry(o);
    if (!p || !p.length) continue;
    let finish = o.finish || null;
    let fill;
    if (o.type === 'text' && o.outline > 0) {
      // frost / polish outline letters: the 0.09 black hard-line band sits behind the letters
      const band = require('../text').outlineBand(o, o.outline);
      if (band.length) items.push({ kind: 'path', path: band, fill: '#000000', finish: 'Black', opacity, stroke: null, slot: null, tile: null, part });
    }
    if (o.type === 'text') {
      finish = finish || STYLE_FINISH[o.style] || 'Black';
      fill = doc.fillOf({ ...o, finish }) || '#000000';
    } else fill = doc.fillOf(o);
    const item = { kind: 'path', path: p, fill, finish, opacity, stroke: o.type === 'shape' && o.stroke && o.stroke.width > 0 ? o.stroke : null, slot: null, tile: null, part };
    if (view === 'granite' && granite && finish && !part.startsWith('shade-')) {
      const slot = GR.finishSlot(finish, granite);
      if (slot && granite.finishes[slot]) { item.slot = slot; item.tile = granite.finishes[slot]; }
    }
    items.push(item);
  }
  const box = G.unionBox(items.map((it) => (it.kind === 'image' ? { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h } : G.bbox(it.path))));
  return { items, box };
}

/** Page frame: drawing bbox + margin, in inches. */
function frame(box, margin) {
  const b = box || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const x0 = b.x0 - margin, y0 = b.y0 - margin, x1 = b.x1 + margin, y1 = b.y1 + margin;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n4 = (v) => +(+v).toFixed(4);

function imageUrl(file, embed) {
  if (/^(data:|https?:|file:)/i.test(file)) return file;
  if (embed) {
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  return pathToFileURL(file).href;
}

/**
 * Render the active page to an SVG string.
 * @param {Doc} doc
 * @param {{view?:'finish'|'granite', granite?:object, includeShading?:boolean, margin?:number, pxPerInch?:number,
 *   title?:string, embedImages?:boolean, background?:string|null}} [opts]
 */
function renderSvg(doc, opts = {}) {
  const view = opts.view || 'finish';
  if (view === 'granite' && !opts.granite) throw new Error('Granite view needs a granite (opts.granite).');
  const margin = opts.margin != null ? opts.margin : 1;
  const { items, box } = drawItems(doc, opts);
  const fr = frame(box, margin);
  const defs = [];
  const patIds = new Map();
  const patternFor = (it) => {
    if (patIds.has(it.tile)) return patIds.get(it.tile);
    const id = `granite-${it.slot}-${patIds.size}`;
    const t = n4(opts.granite.tileInches);
    defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="0" y="0" width="${t}" height="${t}">` +
      `<image href="${esc(imageUrl(it.tile, opts.embedImages))}" x="0" y="0" width="${t}" height="${t}" preserveAspectRatio="none"/></pattern>`);
    patIds.set(it.tile, id);
    return id;
  };
  const body = [];
  if (opts.background !== null) body.push(`<rect x="${n4(fr.x0)}" y="${n4(-fr.y1)}" width="${n4(fr.w)}" height="${n4(fr.h)}" fill="${esc(opts.background || '#ffffff')}"/>`);
  for (const it of items) {
    const op = it.opacity < 1 ? ` opacity="${n4(it.opacity)}"` : '';
    if (it.kind === 'image') {
      let href = it.href;
      try { if (href && !/^(data:|https?:|file:)/i.test(href) && opts.embedImages && fs.existsSync(href)) href = imageUrl(href, true); else if (href && path.isAbsolute(href)) href = imageUrl(href, false); } catch (e) { /* leave as is */ }
      body.push(`<image href="${esc(href || '')}" x="${n4(it.x)}" y="${n4(-(it.y + it.h))}" width="${n4(it.w)}" height="${n4(it.h)}" preserveAspectRatio="none"${op}/>`);
      continue;
    }
    const d = G.toSvgD(it.path, true);
    const fill = it.tile ? `url(#${patternFor(it)})` : it.fill || 'none';
    const st = it.stroke ? ` stroke="${esc(it.stroke.color || '#000000')}" stroke-width="${n4(it.stroke.width)}"` : '';
    body.push(`<path d="${d}" fill="${esc(fill)}" fill-rule="evenodd"${st}${op}/>`);
  }
  const ppi = opts.pxPerInch || 96;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n4(fr.w)}in" height="${n4(fr.h)}in" ` +
      `viewBox="${n4(fr.x0)} ${n4(-fr.y1)} ${n4(fr.w)} ${n4(fr.h)}" data-px-per-inch="${ppi}" data-view="${view}">`,
  ];
  if (opts.title) out.push(`<title>${esc(opts.title)}</title>`);
  if (defs.length) out.push(`<defs>${defs.join('')}</defs>`);
  out.push(...body, '</svg>');
  return out.join('\n');
}

module.exports = { renderSvg, drawItems, frame, STYLE_FINISH, imageUrl };

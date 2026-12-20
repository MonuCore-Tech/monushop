'use strict';
// Proof drawing as SVG: either the finish map (grays) or the granite view (real stone images at true size).
// drawItems() is the shared "what gets drawn, in what order, in what color" list that raster.js and pdf.js use too.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const G = require('../geom');
const rock = require('./rock-pitch');
const render = require('../monu-render');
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
    const item = { kind: 'path', id: o.id, proofWash: o.proofWash, path: p, fill, fillRule:o.type==='text'?require('../text').fillRule(o):'evenodd', finish, opacity, stroke: o.type === 'shape' && o.stroke && o.stroke.width > 0 ? o.stroke : null, slot: null, tile: null, part };
    let strips = [];
    // the piece's own granite when it has one and it is on this computer, else the job's
    const g = (o.granite && typeof opts.graniteFor === 'function' && opts.graniteFor(o.granite)) || granite;
    if (view === 'granite' && g && finish && !part.startsWith('shade-')) {
      const granite = g;
      const slot = GR.finishSlot(finish, granite);
      if (slot && granite.finishes[slot]) {
        // the piece's own grain direction and offset (banded stones run different ways on different pieces)
        const off = Array.isArray(o.grainOffset) ? o.grainOffset : [0, 0];
        Object.assign(item, { slot, tile: granite.finishes[slot], ...render.physicalTile(granite), angle: +o.grainAngle || 0, ox: +off[0] || 0, oy: +off[1] || 0, repeat: null });
      }
      if (finish === 'Rock Pitch') {
        strips = GR.pitchStrips(granite, G.bbox(p)).map((st) => ({ ...item, ...st, angle: 0, stroke: null }));
      }
      // Crop the outer edges of the vertical photograph, leaving the polished face intact.
      if (includeShading && (opts.rockPitchSides ?? doc.meta?.rockPitchSides) &&
          part === 'stone-die' && finish === 'Polish' && granite.finishes.pitchV && granite.pitch?.pitchV) {
        const b = G.bbox(p), {w, h} = granite.pitch.pitchV;
        const band = Math.min(.55, b.w / 10, w);
        if (band > 0 && h > 0 && rock.pitchEdges(p,true)) {
          strips = [b.x0 + band - w, b.x1 - band].map(ox => ({
            ...item, slot:'pitchV', tile:granite.finishes.pitchV, tw:w, th:h,
            ox, oy:b.y1, repeat:'y', angle:0, stroke:null
          }));
        }
      }
    }
    items.push(item, ...strips);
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
 * @param {{view?:'finish'|'granite', granite?:object, graniteFor?:(id:string)=>object|null, includeShading?:boolean, margin?:number, pxPerInch?:number,
 *   title?:string, embedImages?:boolean, background?:string|null}} [opts]
 */
function renderSvg(doc, opts = {}) {
  const view = opts.view || 'finish';
  if (view === 'granite' && !opts.granite) throw new Error('Granite view needs a granite (opts.granite).');
  const margin = opts.margin != null ? opts.margin : 1;
  const { items, box } = drawItems(doc, opts);
  const fr = frame(box, margin);
  const defs = [];
  const litVase = it => opts.includeShading !== false && (it.part === 'art-vase' || it.part === 'stone-vase') && it.slot === 'polish' && it.tile;
  if (items.some(litVase)) defs.push(render.vaseLighting());
  const patIds = new Map();
  // one pattern per (image, size, angle, offset, strip); a pitch strip's pattern is one strip deep, so it
  // repeats along its edge only
  const patternFor = (it) => {
    const b = G.bbox(it.path);
    const tw = n4(it.tw || opts.granite.tileInches), th = n4(it.th || opts.granite.tileInches);
    const pw = it.repeat === 'y' ? n4(tw + b.w + 1) : tw, ph = it.repeat === 'x' ? n4(th + b.h + 1) : th;
    const a = n4(it.angle || 0), ox = n4(it.ox || 0), oy = n4(it.oy || 0);
    const key = [it.tile, tw, th, pw, ph, a, ox, oy].join('|');
    if (patIds.has(key)) return patIds.get(key);
    const id = `granite-${it.slot}-${patIds.size}`;
    const tf = a || ox || oy ? ` patternTransform="translate(${ox} ${n4(-oy)}) rotate(${n4(-a)})"` : '';
    defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="0" y="0" width="${pw}" height="${ph}"${tf}>` +
      `<image href="${esc(imageUrl(it.tile, opts.embedImages))}" x="0" y="0" width="${tw}" height="${th}" preserveAspectRatio="none"/></pattern>`);
    patIds.set(key, id);
    return id;
  };
  const body = [];
  if (opts.background !== null) body.push(`<rect x="${n4(fr.x0)}" y="${n4(-fr.y1)}" width="${n4(fr.w)}" height="${n4(fr.h)}" fill="${esc(opts.background || '#ffffff')}"/>`);
  let reliefReady=false;
  const sides=opts.rockPitchSides ?? doc.meta?.rockPitchSides;
  const broken=new Map();
  const lastPiece=new Map(items.map(it=>[it.path,it]));
  for (const it of items) {
    const op = it.opacity < 1 ? ` opacity="${n4(it.opacity)}"` : '';
    if (it.kind === 'image') {
      let href = it.href;
      try { if (href && !/^(data:|https?:|file:)/i.test(href) && opts.embedImages && fs.existsSync(href)) href = imageUrl(href, true); else if (href && path.isAbsolute(href)) href = imageUrl(href, false); } catch (e) { /* leave as is */ }
      body.push(`<image href="${esc(href || '')}" x="${n4(it.x)}" y="${n4(-(it.y + it.h))}" width="${n4(it.w)}" height="${n4(it.h)}" preserveAspectRatio="none"${op}/>`);
      continue;
    }
    const face = it.finish === 'Rock Pitch';
    const side = sides && it.part === 'stone-die' && it.finish === 'Polish';
    const pitched = view === 'granite' && opts.includeShading !== false &&
      ((face && it.part === 'stone-base') || side);
    if (pitched && !broken.has(it.path)) broken.set(it.path,rock.pitchEdges(it.path,!face));
    const edge=broken.get(it.path);
    const d = edge ? edge.outline : G.toSvgD(it.path, true);
    const fill = it.tile ? `url(#${patternFor(it)})` : it.fill || 'none';
    const st = it.stroke ? ` stroke="${esc(it.stroke.color || '#000000')}" stroke-width="${n4(it.stroke.width)}"` : '';
    const did = it.id != null ? ` data-id="${esc(String(it.id))}"` : '';
    body.push(`<path${did} d="${d}" fill="${esc(fill)}" fill-rule="${it.fillRule||'evenodd'}"${st}${op}/>`);
    // Optional white lithochrome wash for proof display only. Never add a cut path.
    if (it.slot === 'frost' && it.tile && Number.isFinite(it.proofWash) && it.proofWash > 0) {
      body.push(`<path d="${d}" fill="#fff" fill-rule="${it.fillRule||'evenodd'}" opacity="${n4(Math.min(1,it.proofWash)*it.opacity)}"${st}/>`);
    }
    // Draw the relief once, above any directional pitch strips.
    if (edge && lastPiece.get(it.path)===it) {
      const fallback = face && !it.tile;
      if (fallback && !reliefReady) {
        defs.push(`<pattern id="quarry" patternUnits="userSpaceOnUse" width="36" height="9"><image width="36" height="9" preserveAspectRatio="none" href="${rock.relief()}"/></pattern>`);
        reliefReady=true;
      }
      if(fallback) body.push(`<path d="${d}" fill="url(#quarry)" opacity="${n4(.63*it.opacity)}"/>`);
      body.push(`<g opacity="${n4(it.opacity)}">${edge.facets}</g>`);
    }
    if (litVase(it)) for (const id of ['turned-stone','rim-glint']) {
      body.push(`<path d="${d}" fill="url(#${id})" fill-rule="${it.fillRule||'evenodd'}"${op}/>`);
    }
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

/**
 * Where a granite image lands for a tiled item, in tile space: page point = (ox, oy) + rotate(angle) * q.
 * The image's top-left is at q = (0, 0) and it covers q.x 0..tw, q.y 0..-th (one tile), repeated; strips
 * repeat along x only (repeat 'x') or y only ('y'). Returns the tile cells covering the item's box:
 * [{ qx, qy, w, h }] with (qx, qy) the cell's lower-left corner in tile space.
 */
function tileCells(it) {
  const a = ((it.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const b = G.bbox(it.path);
  const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => {
    const dx = x - (it.ox || 0), dy = y - (it.oy || 0);
    return [c * dx + s * dy, -s * dx + c * dy];
  });
  const qx0 = Math.min(...corners.map((q) => q[0])), qx1 = Math.max(...corners.map((q) => q[0]));
  const qy0 = Math.min(...corners.map((q) => q[1])), qy1 = Math.max(...corners.map((q) => q[1]));
  const tw = it.tw, th = it.th;
  let i0 = Math.floor(qx0 / tw), i1 = Math.ceil(qx1 / tw) - 1;
  let j0 = Math.floor(-qy1 / th), j1 = Math.ceil(-qy0 / th) - 1; // cell j covers q.y from -(j+1)th to -j th
  if (it.repeat === 'x') { j0 = Math.max(j0, 0); j1 = Math.min(j1, 0); }
  if (it.repeat === 'y') { i0 = Math.max(i0, 0); i1 = Math.min(i1, 0); }
  const out = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) out.push({ qx: i * tw, qy: -(j + 1) * th, w: tw, h: th });
  return out;
}
// Colour sampler for a tiled item: (x, y) page inches -> [u, v] in the image (0..1), or null outside a strip
function tileUV(it) {
  const a = ((it.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const tw = it.tw, th = it.th, ox = it.ox || 0, oy = it.oy || 0;
  return (x, y) => {
    const dx = x - ox, dy = y - oy;
    const qx = c * dx + s * dy, qy = -s * dx + c * dy;
    if (it.repeat === 'x' && !(qy <= 0 && qy > -th)) return null;
    if (it.repeat === 'y' && !(qx >= 0 && qx < tw)) return null;
    let u = (qx / tw) % 1; if (u < 0) u += 1;
    let v = (-qy / th) % 1; if (v < 0) v += 1;
    return [u, v];
  };
}

module.exports = { renderSvg, drawItems, frame, STYLE_FINISH, imageUrl, tileCells, tileUV };

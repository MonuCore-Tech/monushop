'use strict';
// Proof as a picture (RGBA pixels / JPEG). Our own scanline filler: even-odd rule, anti-aliased by
// sampling supersample x supersample points per pixel, granite tiles sampled at true size.
const fs = require('fs');
const jpeg = require('jpeg-js');
const G = require('../geom');
const F = require('../finish');
const { drawItems, frame, tileUV } = require('./render-svg');

function rgbOf(hex) {
  const c = F.parseColor(hex || '#000000') || { r: 0, g: 0, b: 0 };
  return [c.r, c.g, c.b];
}

// Load a JPEG tile/image into {width,height,data}; null with a warning for anything else
function loadPicture(src, cache, warn) {
  if (cache.has(src)) return cache.get(src);
  let pic = null;
  try {
    let buf = null;
    const m = /^data:image\/jpe?g;base64,(.*)$/i.exec(src);
    if (m) buf = Buffer.from(m[1], 'base64');
    else if (/\.jpe?g$/i.test(src) && fs.existsSync(src)) buf = fs.readFileSync(src);
    else if (/\.png$/i.test(src) || /^data:image\/png/i.test(src)) warn('PNG images are not drawn in the picture proof yet; shown as the finish gray. Use JPEG tiles.');
    else warn(`Image not found or not JPEG: ${String(src).slice(0, 80)}`);
    if (buf) pic = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  } catch (e) { warn(`Could not decode image: ${e.message}`); pic = null; }
  cache.set(src, pic);
  return pic;
}

/**
 * Coverage of a filled path (even-odd) on the pixel grid.
 * @returns {{x0,y0,w,h,cov:Uint16Array,max:number}|null} cov counts samples inside (0..max) per pixel
 */
function coverage(path, toPx, W, H, ss) {
  const edges = [];
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const poly of G.flatten(path, 0.25 / (toPx.scale * ss) || 0.001)) {
    const pts = poly.pts.map(([x, y]) => toPx(x, y));
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[1] === b[1]) continue;
      const [lo, hi] = a[1] < b[1] ? [a, b] : [b, a];
      edges.push({ y0: lo[1], y1: hi[1], x0: lo[0], dxdy: (hi[0] - lo[0]) / (hi[1] - lo[1]) });
      minY = Math.min(minY, lo[1]); maxY = Math.max(maxY, hi[1]);
      minX = Math.min(minX, a[0], b[0]); maxX = Math.max(maxX, a[0], b[0]);
    }
  }
  if (!edges.length) return null;
  const px0 = Math.max(0, Math.floor(minX)), px1 = Math.min(W, Math.ceil(maxX));
  const py0 = Math.max(0, Math.floor(minY)), py1 = Math.min(H, Math.ceil(maxY));
  if (px1 <= px0 || py1 <= py0) return null;
  const bw = px1 - px0, bh = py1 - py0;
  const cov = new Uint16Array(bw * bh);
  edges.sort((a, b) => a.y0 - b.y0);
  let next = 0;
  let active = [];
  const xs = [];
  for (let row = py0; row < py1; row++) {
    for (let s = 0; s < ss; s++) {
      const sy = row + (s + 0.5) / ss;
      while (next < edges.length && edges[next].y0 <= sy) active.push(edges[next++]);
      active = active.filter((e) => e.y1 > sy);
      xs.length = 0;
      for (const e of active) if (e.y0 <= sy) xs.push(e.x0 + (sy - e.y0) * e.dxdy);
      xs.sort((a, b) => a - b);
      const base = (row - py0) * bw;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        // sub-sample columns j (position (j+0.5)/ss) with xa <= pos < xb
        let j0 = Math.ceil(xs[k] * ss - 0.5), j1 = Math.ceil(xs[k + 1] * ss - 0.5);
        j0 = Math.max(j0, px0 * ss); j1 = Math.min(j1, px1 * ss);
        let j = j0;
        while (j < j1 && j % ss !== 0) { cov[base + ((j / ss) | 0) - px0]++; j++; }
        while (j + ss <= j1) { cov[base + j / ss - px0] += ss; j += ss; }
        while (j < j1) { cov[base + ((j / ss) | 0) - px0]++; j++; }
      }
    }
  }
  return { x0: px0, y0: py0, w: bw, h: bh, cov, max: ss * ss };
}

/**
 * Rasterize the active page.
 * @param {Doc} doc
 * @param {{view?:string, granite?:object, dpi?:number, margin?:number, background?:string, maxPixels?:number,
 *   supersample?:number, includeShading?:boolean}} [opts]
 * @returns {{width:number, height:number, data:Buffer, dpi:number, warnings:string[]}}
 */
function rasterize(doc, opts = {}) {
  const warnings = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  const view = opts.view || 'finish';
  if (view === 'granite' && !opts.granite) throw new Error('Granite view needs a granite (opts.granite).');
  const margin = opts.margin != null ? opts.margin : 1;
  const ss = Math.max(1, Math.round(opts.supersample || 2));
  const maxPixels = opts.maxPixels || 16e6;
  const { items, box } = drawItems(doc, opts);
  const fr = frame(box, margin);
  let dpi = opts.dpi || 40;
  if (fr.w * dpi * fr.h * dpi > maxPixels) {
    dpi = Math.sqrt(maxPixels / (fr.w * fr.h));
    warn(`Picture size limited: resolution lowered to ${dpi.toFixed(1)} dpi.`);
  }
  const W = Math.max(1, Math.round(fr.w * dpi)), H = Math.max(1, Math.round(fr.h * dpi));
  const sx = W / fr.w, sy = H / fr.h;
  const toPx = (x, y) => [(x - fr.x0) * sx, (fr.y1 - y) * sy];
  toPx.scale = Math.min(sx, sy);
  const data = Buffer.alloc(W * H * 4);
  const bg = rgbOf(opts.background || '#ffffff');
  for (let i = 0; i < W * H; i++) { data[4 * i] = bg[0]; data[4 * i + 1] = bg[1]; data[4 * i + 2] = bg[2]; data[4 * i + 3] = 255; }
  const pics = new Map();

  const blend = (i, r, g, b, a) => {
    const k = 4 * i;
    data[k] = Math.round(data[k] + (r - data[k]) * a);
    data[k + 1] = Math.round(data[k + 1] + (g - data[k + 1]) * a);
    data[k + 2] = Math.round(data[k + 2] + (b - data[k + 2]) * a);
  };
  const paint = (path, colorAt, opacity) => {
    const c = coverage(path, toPx, W, H, ss);
    if (!c) return;
    for (let yy = 0; yy < c.h; yy++) {
      for (let xx = 0; xx < c.w; xx++) {
        const n = c.cov[yy * c.w + xx];
        if (!n) continue;
        const px = c.x0 + xx, py = c.y0 + yy;
        const col = colorAt(px, py);
        if (!col) continue;
        blend(py * W + px, col[0], col[1], col[2], (n / c.max) * opacity);
      }
    }
  };

  for (const it of items) {
    if (it.kind === 'image') {
      const pic = it.href ? loadPicture(it.href, pics, warn) : null;
      if (!pic) continue;
      const rect = G.rect(it.x, it.y, it.x + it.w, it.y + it.h);
      paint(rect, (px, py) => {
        const x = fr.x0 + (px + 0.5) / sx, y = fr.y1 - (py + 0.5) / sy;
        const u = Math.min(pic.width - 1, Math.max(0, Math.floor(((x - it.x) / it.w) * pic.width)));
        const v = Math.min(pic.height - 1, Math.max(0, Math.floor(((it.y + it.h - y) / it.h) * pic.height)));
        const k = 4 * (v * pic.width + u);
        return [pic.data[k], pic.data[k + 1], pic.data[k + 2]];
      }, it.opacity);
      continue;
    }
    let colorAt = null;
    if (it.tile) {
      const pic = loadPicture(it.tile, pics, warn);
      if (pic) {
        const uv = tileUV({ tw: opts.granite.tileInches, th: opts.granite.tileInches, ...it });
        colorAt = (px, py) => {
          const q = uv(fr.x0 + (px + 0.5) / sx, fr.y1 - (py + 0.5) / sy);
          if (!q) return null; // outside a pitch strip
          const k = 4 * (Math.min(pic.height - 1, (q[1] * pic.height) | 0) * pic.width + Math.min(pic.width - 1, (q[0] * pic.width) | 0));
          return [pic.data[k], pic.data[k + 1], pic.data[k + 2]];
        };
      } else if (it.repeat) continue; // a strip with no picture: the face under it is already drawn
    }
    if (!colorAt && it.fill) { const c = rgbOf(it.fill); colorAt = () => c; }
    if (colorAt) paint(it.fillRule==='nonzero'?G.unionNonzero(it.path):it.path, colorAt, it.opacity);
    if (it.stroke) {
      const band = G.strokeToShape(it.path, it.stroke.width);
      const c = rgbOf(it.stroke.color || '#000000');
      paint(band, () => c, it.opacity);
    }
  }
  return { width: W, height: H, data, dpi, warnings };
}

/** Rasterize and encode as JPEG (quality 90 by default). @returns {Buffer} */
function exportJpg(doc, opts = {}) {
  const img = rasterize(doc, opts);
  return Buffer.from(jpeg.encode({ data: img.data, width: img.width, height: img.height }, opts.quality || 90).data);
}

module.exports = { rasterize, exportJpg, coverage };

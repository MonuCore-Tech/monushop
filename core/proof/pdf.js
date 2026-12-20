'use strict';
// Proof as a PDF, written by hand (PDF 1.4, no libraries). One page the size of the drawing plus margin,
// vector outlines, opacity through ExtGState, granite tiles placed at true size inside each shape's clip.
const fs = require('fs');
const zlib = require('zlib');
const F = require('../finish');
const G = require('../geom');
const { drawItems, frame, tileCells } = require('./render-svg');

const num = (v) => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
};
const color = (hex) => {
  const c = F.parseColor(hex || '#000000') || { r: 0, g: 0, b: 0 };
  return [c.r / 255, c.g / 255, c.b / 255].map(num).join(' ');
};

/** Width, height and color components of a JPEG, read from its SOF marker (null if not a baseline/progressive JPEG). */
function jpegInfo(buf) {
  if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), comps: buf[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}

function pathOps(path) {
  let s = '';
  for (const sp of path) {
    for (const g of sp.segs) {
      if (g.t === 'M') s += `${num(g.x)} ${num(g.y)} m\n`;
      else if (g.t === 'L') s += `${num(g.x)} ${num(g.y)} l\n`;
      else s += `${num(g.x1)} ${num(g.y1)} ${num(g.x2)} ${num(g.y2)} ${num(g.x)} ${num(g.y)} c\n`;
    }
    if (sp.closed) s += 'h\n';
  }
  return s;
}
// PDF text strings: base-14 fonts take Latin-1; escape the specials
const pdfText = (t) => String(t).replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/([\\()])/g, '\\$1');

/**
 * Export the active page as a PDF.
 * @param {Doc} doc
 * @param {{view?:'finish'|'granite', granite?:object, includeShading?:boolean, margin?:number, title?:string,
 *   lines?:string[], compress?:boolean}} [opts]
 * @returns {Buffer}
 */
function exportPdf(doc, opts = {}) {
  const view = opts.view || 'finish';
  if (view === 'granite' && !opts.granite) throw new Error('Granite view needs a granite (opts.granite).');
  const margin = opts.margin != null ? opts.margin : 1;
  const { items, box } = drawItems(doc, opts);
  const fr = frame(box, margin);
  const lines = opts.lines || [];
  const titleH = opts.title || lines.length ? 0.5 + 0.22 * lines.length + 0.25 : 0; // inches of title strip at the bottom
  const pageW = fr.w * 72, pageH = (fr.h + titleH) * 72;

  const objects = []; // index i -> object number i+1; entries are Buffers or strings (body only)
  const alloc = () => { objects.push(null); return objects.length; };
  const catalog = alloc(), pages = alloc(), page = alloc(), content = alloc(), font = alloc();
  const gstates = new Map(); // opacity -> name
  const images = new Map(); // file -> { name, obj, info }
  const warnings = [];

  const gsName = (a) => {
    const key = num(a);
    if (!gstates.has(key)) gstates.set(key, { name: `GS${gstates.size}`, obj: alloc(), a: key });
    return gstates.get(key).name;
  };
  const imageFor = (file) => {
    if (images.has(file)) return images.get(file);
    let rec = null;
    try {
      const buf = fs.readFileSync(file);
      const info = jpegInfo(buf);
      if (info) rec = { name: `Im${images.size}`, obj: alloc(), info, buf };
      else warnings.push(`Not a JPEG, shown as the finish gray: ${file}`);
    } catch (e) { warnings.push(`Image not found: ${file}`); }
    images.set(file, rec);
    return rec;
  };

  let c = 'q\n';
  // drawing space: inches, y up, frame lower-left at the top of the title strip
  c += `72 0 0 72 ${num(-fr.x0 * 72)} ${num((titleH - fr.y0) * 72)} cm\n`;
  for (const it of items) {
    const alpha = it.opacity < 1 ? gsName(it.opacity) : null;
    c += 'q\n';
    if (alpha) c += `/${alpha} gs\n`;
    if (it.kind === 'image') {
      const im = it.href && !/^data:/.test(it.href) ? imageFor(it.href) : null;
      if (im) c += `${num(it.w)} 0 0 ${num(it.h)} ${num(it.x)} ${num(it.y)} cm /${im.name} Do\n`;
      c += 'Q\n';
      continue;
    }
    const ops = pathOps(it.path);
    const im = it.tile ? imageFor(it.tile) : null;
    if (im) {
      const ti = tiled(it, opts.granite);
      c += ops + (it.fillRule==='nonzero'?'W n\n':'W* n\n');
      // tiles line up with the SVG pattern grid, turned and shifted by the piece's grain angle and offset
      const a = (ti.angle * Math.PI) / 180;
      const turned = ti.angle || ti.ox || ti.oy;
      if (turned) c += `q ${num(Math.cos(a))} ${num(Math.sin(a))} ${num(-Math.sin(a))} ${num(Math.cos(a))} ${num(ti.ox)} ${num(ti.oy)} cm\n`;
      for (const cell of tileCells(ti)) c += `q ${num(cell.w)} 0 0 ${num(cell.h)} ${num(cell.qx)} ${num(cell.qy)} cm /${im.name} Do Q\n`;
      if (turned) c += 'Q\n';
      c += 'Q\n';
      if (it.stroke) c += `q\n${alpha ? `/${alpha} gs\n` : ''}${color(it.stroke.color)} RG ${num(it.stroke.width)} w\n${ops}S\nQ\n`;
      continue;
    }
    const fill = it.fill || (it.tile ? F.finishColor(it.finish) : null);
    if (fill) c += `${color(fill)} rg\n`;
    if (it.stroke) c += `${color(it.stroke.color)} RG ${num(it.stroke.width)} w\n`;
    if (fill && it.stroke) c += ops + (it.fillRule==='nonzero'?'B\n':'B*\n');
    else if (fill) c += ops + (it.fillRule==='nonzero'?'f\n':'f*\n');
    else if (it.stroke) c += ops + 'S\n';
    c += 'Q\n';
  }
  c += 'Q\n';
  if (titleH) {
    c += `q 0 0 0 RG 0.75 w 18 ${num(titleH * 72)} m ${num(pageW - 18)} ${num(titleH * 72)} l S Q\n`;
    const y = titleH * 72 - 24;
    if (opts.title) c += `BT 0 0 0 rg /F1 14 Tf 18 ${num(y)} Td (${pdfText(opts.title)}) Tj ET\n`;
    let ly = y - 18;
    for (const line of lines) { c += `BT /F1 10 Tf 18 ${num(ly)} Td (${pdfText(line)}) Tj ET\n`; ly -= 0.22 * 72; }
  }

  // ---------- objects ----------
  const compress = opts.compress !== false;
  const contentBytes = compress ? zlib.deflateSync(Buffer.from(c, 'latin1')) : Buffer.from(c, 'latin1');
  objects[content - 1] = Buffer.concat([
    Buffer.from(`<< /Length ${contentBytes.length}${compress ? ' /Filter /FlateDecode' : ''} >>\nstream\n`, 'latin1'),
    contentBytes, Buffer.from('\nendstream', 'latin1'),
  ]);
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`;
  objects[font - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  let res = `/Font << /F1 ${font} 0 R >>`;
  if (gstates.size) res += ` /ExtGState << ${[...gstates.values()].map((g) => `/${g.name} ${g.obj} 0 R`).join(' ')} >>`;
  const imgs = [...images.values()].filter(Boolean);
  if (imgs.length) res += ` /XObject << ${imgs.map((im) => `/${im.name} ${im.obj} 0 R`).join(' ')} >>`;
  objects[page - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << ${res} >> /Contents ${content} 0 R >>`;
  for (const g of gstates.values()) objects[g.obj - 1] = `<< /Type /ExtGState /ca ${g.a} /CA ${g.a} >>`;
  for (const im of imgs) {
    const cs = im.info.comps === 1 ? '/DeviceGray' : im.info.comps === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
    objects[im.obj - 1] = Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${im.info.width} /Height ${im.info.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.buf.length} >>\nstream\n`, 'latin1'),
      im.buf, Buffer.from('\nendstream', 'latin1'),
    ]);
  }

  // ---------- file with cross-reference table ----------
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let pos = chunks[0].length;
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
    chunks.push(b); pos += b.length;
  });
  const xrefAt = pos;
  let x = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) x += `${String(o).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  chunks.push(Buffer.from(x, 'latin1'));
  const out = Buffer.concat(chunks);
  out.warnings = warnings;
  return out;
}

function tiled(it, granite) {
  return { tw: granite.tileInches, th: granite.tileInches, angle: 0, ox: 0, oy: 0, ...it, ...(it.tw ? {} : { tw: granite.tileInches, th: granite.tileInches }) };
}
/**
 * Where each granite image is placed in the PDF proof (for checking): [{ id, slot, x, y, w, h, angle }], with
 * (x, y) the image's lower-left corner on the page.
 */
function granitePlacements(doc, opts = {}) {
  const { items } = drawItems(doc, opts);
  const out = [];
  for (const it of items) {
    if (it.kind !== 'path' || !it.tile) continue;
    const ti = tiled(it, opts.granite);
    const a = (ti.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    for (const cell of tileCells(ti)) {
      out.push({ id: it.id, slot: it.slot, x: ti.ox + c * cell.qx - s * cell.qy, y: ti.oy + s * cell.qx + c * cell.qy, w: cell.w, h: cell.h, angle: ti.angle });
    }
  }
  return out;
}

module.exports = { granitePlacements, exportPdf, jpegInfo };

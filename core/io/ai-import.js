'use strict';
// .ai file import (PDF-based and older PostScript-based .ai files).
// Modern .ai files are PDF files inside: we read the first page's drawing commands (decompressing them),
// follow form XObjects, and turn paths into MonuShop shapes. Old PostScript-based .ai files are
// PostScript text with a similar set of one-letter drawing commands; we read those too.
// Output matches importSvg: inches, y up, drawing moved so its lower-left corner is at (0,0).
const zlib = require('zlib');
const G = require('../geom');

const PT = 1 / 72; // one PDF/PostScript point in inches

// ---------- generic tokenizer (PDF content streams and PostScript) ----------
const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);
function isWs(c) { return WS.has(c.charCodeAt(0)); }

function* tokens(s) {
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (isWs(c)) { i++; continue; }
    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    if (c === '(') {
      let depth = 1, j = i + 1, out = '';
      while (j < n && depth > 0) {
        const ch = s[j];
        if (ch === '\\') { out += s[j + 1] || ''; j += 2; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth === 0) break; }
        out += ch; j++;
      }
      yield { k: 'str', v: out }; i = j + 1; continue;
    }
    if (c === '<' && s[i + 1] === '<') { yield { k: 'op', v: '<<' }; i += 2; continue; }
    if (c === '>' && s[i + 1] === '>') { yield { k: 'op', v: '>>' }; i += 2; continue; }
    if (c === '<') { const e = s.indexOf('>', i); yield { k: 'str', v: '' }; i = e < 0 ? n : e + 1; continue; }
    if (c === '[' || c === ']' || c === '{' || c === '}') { yield { k: 'op', v: c }; i++; continue; }
    if (c === '/') {
      let j = i + 1;
      while (j < n && !isWs(s[j]) && !DELIM.has(s[j])) j++;
      yield { k: 'name', v: s.slice(i + 1, j) }; i = j; continue;
    }
    let j = i;
    while (j < n && !isWs(s[j]) && !DELIM.has(s[j])) j++;
    if (j === i) { i++; continue; }
    const w = s.slice(i, j);
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(w)) yield { k: 'num', v: parseFloat(w) };
    else {
      yield { k: 'op', v: w, end: j };
      if (w === 'ID') { // inline image data: skip to EI
        const m = /\sEI(?=[\s]|$)/g; m.lastIndex = j; const r = m.exec(s); j = r ? r.index + 3 : n;
      }
    }
    i = j;
  }
}

// ---------- colors ----------
const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
const rgbHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const grayHex = (g) => rgbHex(g, g, g);
const cmykHex = (c, m, y, k) => rgbHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
function colorFrom(nums, space) {
  if (nums.length >= 4) return cmykHex(nums[0], nums[1], nums[2], nums[3]);
  if (nums.length === 3) return rgbHex(nums[0], nums[1], nums[2]);
  if (nums.length >= 1) return space && space !== 'DeviceGray' && space !== 'CalGray' ? grayHex(1 - nums[0]) : grayHex(nums[0]); // spot tint: 1 = full ink
  return '#000000';
}

// ---------- shared path interpreter ----------
function interpreter(mode, warn) {
  const shapes = [];
  let gs = { ctm: [1, 0, 0, 1, 0, 0], fill: '#000000', stroke: '#000000', lw: 1, fcs: 'DeviceGray', scs: 'DeviceGray' };
  const stack = [];
  let path = [], cur = null, cx = 0, cy = 0;
  let compound = null; // AI *u ... *U compound path collects subpaths
  const P = (x, y) => G.mapPt(gs.ctm, x, y);
  const move = (x, y) => { const [a, b] = P(x, y); cur = G.sub([G.M(a, b)], false); path.push(cur); cx = x; cy = y; };
  const line = (x, y) => { if (!cur) move(cx, cy); const [a, b] = P(x, y); cur.segs.push(G.L(a, b)); cx = x; cy = y; };
  const curve = (x1, y1, x2, y2, x, y) => {
    if (!cur) move(cx, cy);
    const [a1, b1] = P(x1, y1), [a2, b2] = P(x2, y2), [a, b] = P(x, y);
    cur.segs.push(G.C(a1, b1, a2, b2, a, b)); cx = x; cy = y;
  };
  const close = () => {
    if (!cur) return;
    cur.closed = true;
    const s = cur.segs, f = s[0], l = s[s.length - 1];
    if (s.length > 2 && l.t === 'L' && Math.abs(l.x - f.x) < 1e-9 && Math.abs(l.y - f.y) < 1e-9) s.pop();
    cur = null;
  };
  const paint = (fill, stroke, closeFirst, evenOdd) => {
    if (closeFirst) for (const sp of path) sp.closed = true;
    let p = path.filter((sp) => sp.segs.length > 1);
    if (fill) for (const sp of p) sp.closed = true; // fills close their subpaths
    path = []; cur = null;
    if (!p.length) return;
    if (compound) { compound.path.push(...p); if (fill) compound.fill = gs.fill; if (stroke) compound.stroke = { width: gs.lw * scaleOf(gs.ctm) * PT, color: gs.stroke }; return; }
    shapes.push({
      path: p, fill: fill ? gs.fill : null,
      stroke: stroke ? { width: gs.lw * scaleOf(gs.ctm) * PT, color: gs.stroke } : null,
      closed: p.every((sp) => sp.closed), sourceId: null, fillRule: evenOdd ? 'evenodd' : 'nonzero', opacity: 1,
    });
  };
  const ops = {
    m: (a) => move(a[0], a[1]),
    l: (a) => line(a[0], a[1]),
    c: (a) => curve(a[0], a[1], a[2], a[3], a[4], a[5]),
    v: (a) => curve(cx, cy, a[0], a[1], a[2], a[3]),
    y: (a) => curve(a[0], a[1], a[2], a[3], a[2], a[3]),
    h: () => close(),
    S: () => paint(false, true, false),
    s: () => paint(false, true, true),
    B: () => paint(true, true, false),
    'B*': () => paint(true, true, false, true),
    b: () => paint(true, true, true),
    'b*': () => paint(true, true, true, true),
    g: (a) => { gs.fill = grayHex(a[0]); gs.fcs = 'DeviceGray'; },
    G: (a) => { gs.stroke = grayHex(a[0]); gs.scs = 'DeviceGray'; },
    k: (a) => { gs.fill = cmykHex(a[0], a[1], a[2], a[3]); },
    K: (a) => { gs.stroke = cmykHex(a[0], a[1], a[2], a[3]); },
    w: (a) => { gs.lw = a[0]; },
  };
  if (mode === 'pdf') {
    Object.assign(ops, {
      f: () => paint(true, false, false), F: () => paint(true, false, false), 'f*': () => paint(true, false, false, true),
      n: () => { path = []; cur = null; }, W: () => {}, 'W*': () => {},
      re: (a) => {
        const [x, y, w, h] = a; move(x, y); line(x + w, y); line(x + w, y + h); line(x, y + h); close();
      },
      q: () => stack.push({ ...gs }), Q: () => { if (stack.length) gs = stack.pop(); },
      cm: (a) => { gs.ctm = G.mulMat(gs.ctm, a.slice(0, 6)); },
      rg: (a) => { gs.fill = rgbHex(a[0], a[1], a[2]); gs.fcs = 'DeviceRGB'; },
      RG: (a) => { gs.stroke = rgbHex(a[0], a[1], a[2]); gs.scs = 'DeviceRGB'; },
      cs: (a, names) => { gs.fcs = names[0] || 'DeviceGray'; gs.fill = '#000000'; },
      CS: (a, names) => { gs.scs = names[0] || 'DeviceGray'; gs.stroke = '#000000'; },
      sc: (a, names) => { if (a.length) gs.fill = colorFrom(a, gs.fcs); else if (names.length) { warn('Pattern fills were shown as gray.'); gs.fill = '#808080'; } },
      scn: (a, names) => ops.sc(a, names),
      SC: (a, names) => { if (a.length) gs.stroke = colorFrom(a, gs.scs); else if (names.length) gs.stroke = '#808080'; },
      SCN: (a, names) => ops.SC(a, names),
    });
  } else {
    // .ai PostScript dialect: lowercase paint ops close first; uppercase L/C/V/Y are corner variants
    Object.assign(ops, {
      L: ops.l, C: ops.c, V: ops.v, Y: ops.y, H: ops.h,
      F: () => paint(true, false, false), f: () => paint(true, false, true),
      N: () => { path = []; cur = null; }, n: () => { path = []; cur = null; },
      x: (a) => { gs.fill = cmykHex(a[0] * (a[4] ?? 1), a[1] * (a[4] ?? 1), a[2] * (a[4] ?? 1), a[3] * (a[4] ?? 1)); },
      X: (a) => { gs.stroke = cmykHex(a[0] * (a[4] ?? 1), a[1] * (a[4] ?? 1), a[2] * (a[4] ?? 1), a[3] * (a[4] ?? 1)); },
      Xa: (a) => { gs.fill = rgbHex(a[0], a[1], a[2]); },
      XA: (a) => { gs.stroke = rgbHex(a[0], a[1], a[2]); },
      '*u': () => { compound = { path: [], fill: null, stroke: null }; },
      '*U': () => {
        if (compound && compound.path.length) {
          shapes.push({ path: compound.path, fill: compound.fill, stroke: compound.stroke, closed: compound.path.every((sp) => sp.closed), sourceId: null, fillRule: 'evenodd', opacity: 1 });
        }
        compound = null;
      },
    });
  }
  return {
    shapes,
    gs: () => gs,
    setCtm: (m) => { gs.ctm = m; },
    save: () => stack.push({ ...gs }),
    restore: () => { if (stack.length) gs = stack.pop(); },
    run(src, onDo) {
      let nums = [], names = [];
      for (const t of tokens(src)) {
        if (t.k === 'num') { nums.push(t.v); continue; }
        if (t.k === 'name') { names.push(t.v); continue; }
        if (t.k === 'str') continue;
        const op = t.v;
        if (op === '[' || op === ']' || op === '<<' || op === '>>' || op === '{' || op === '}') continue;
        const fn = ops[op];
        if (fn) {
          const need = { m: 2, l: 2, L: 2, c: 6, C: 6, v: 4, V: 4, y: 4, Y: 4, re: 4, cm: 6, g: 1, G: 1, k: 4, K: 4, rg: 3, RG: 3, w: 1, Xa: 3, XA: 3, x: 4, X: 4 }[op] || 0;
          if (nums.length >= need) {
            const args = op === 'x' || op === 'X' || need === 0 ? nums : nums.slice(nums.length - need);
            try { fn(args, names); } catch (e) { /* skip bad op */ }
          }
        } else if (op === 'Do' && onDo && names.length) onDo(names[names.length - 1]);
        nums = []; names = [];
      }
    },
  };
}
function scaleOf(m) { return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }

// ---------- PDF object parsing ----------
function parseValue(s, i) {
  const skip = () => {
    for (;;) {
      while (i < s.length && isWs(s[i])) i++;
      if (s[i] === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; } else break;
    }
  };
  skip();
  const c = s[i];
  if (c === '<' && s[i + 1] === '<') {
    i += 2; const d = {};
    for (;;) {
      skip();
      if (s[i] === '>' && s[i + 1] === '>') { i += 2; break; }
      if (i >= s.length) break;
      if (s[i] !== '/') { i++; continue; }
      const k = parseValue(s, i); i = k.end;
      const v = parseValue(s, i); i = v.end;
      d[k.v.name] = v.v;
    }
    return { v: d, end: i };
  }
  if (c === '[') {
    i++; const a = [];
    for (;;) {
      skip();
      if (s[i] === ']') { i++; break; }
      if (i >= s.length) break;
      const v = parseValue(s, i); i = v.end; a.push(v.v);
    }
    return { v: a, end: i };
  }
  if (c === '/') {
    let j = i + 1; while (j < s.length && !isWs(s[j]) && !DELIM.has(s[j])) j++;
    return { v: { name: s.slice(i + 1, j) }, end: j };
  }
  if (c === '(') {
    let depth = 1, j = i + 1;
    while (j < s.length && depth > 0) { if (s[j] === '\\') j++; else if (s[j] === '(') depth++; else if (s[j] === ')') depth--; j++; }
    return { v: { str: s.slice(i + 1, j - 1) }, end: j };
  }
  if (c === '<') { const e = s.indexOf('>', i); return { v: { str: '' }, end: e + 1 }; }
  const m = /^[-+]?(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 32));
  if (m) {
    const r = /^(\d+)\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(i, i + 40));
    if (r) return { v: { ref: +r[1] }, end: i + r[0].length };
    return { v: parseFloat(m[0]), end: i + m[0].length };
  }
  let j = i; while (j < s.length && !isWs(s[j]) && !DELIM.has(s[j])) j++;
  const w = s.slice(i, j);
  return { v: w === 'true' ? true : w === 'false' ? false : null, end: Math.max(j, i + 1) };
}

function readPdf(buf, warn) {
  const s = buf.toString('latin1');
  const objs = new Map(); // num -> { dict/value, streamStart, raw }
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    try {
      const v = parseValue(s, m.index + m[0].length);
      const rec = { v: v.v };
      const after = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(v.end, v.end + 20));
      if (after && v.v && typeof v.v === 'object') {
        rec.streamStart = v.end + after[0].length;
        const e = s.indexOf('endstream', rec.streamStart);
        re.lastIndex = e < 0 ? rec.streamStart : e;
      }
      objs.set(+m[1], rec);
    } catch (e) { /* skip unreadable object */ }
  }
  const resolve = (v) => { let k = 0; while (v && v.ref != null && k++ < 32) { const o = objs.get(v.ref); v = o ? o.v : null; } return v; };
  const streamData = (rec) => {
    if (!rec || rec.streamStart == null) return null;
    const d = rec.v;
    let len = resolve(d.Length);
    let end = typeof len === 'number' ? rec.streamStart + len : -1;
    if (end < 0 || !/^\s*endstream/.test(s.slice(end, end + 20))) {
      end = s.indexOf('endstream', rec.streamStart);
      if (end < 0) return null;
      if (s[end - 1] === '\n') end--; if (s[end - 1] === '\r') end--;
    }
    let data = buf.subarray(rec.streamStart, end);
    let filters = resolve(d.Filter);
    filters = filters == null ? [] : Array.isArray(filters) ? filters.map(resolve) : [filters];
    for (const f of filters) {
      const name = f && f.name;
      if (name === 'FlateDecode' || name === 'Fl') {
        try { data = zlib.inflateSync(data); } catch (e) {
          try { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e2) { warn('A compressed stream could not be read.'); return null; }
        }
      } else { return null; } // image / unsupported filter: not drawing commands
    }
    return data;
  };
  // object streams (PDF 1.5+): objects packed inside a compressed stream
  for (const [, rec] of [...objs]) {
    const d = rec.v;
    if (d && d.Type && d.Type.name === 'ObjStm') {
      const data = streamData(rec);
      if (!data) continue;
      const t = data.toString('latin1');
      const first = resolve(d.First), N = resolve(d.N);
      const head = t.slice(0, first).trim().split(/\s+/).map(Number);
      for (let k = 0; k < N; k++) {
        const num = head[2 * k], off = head[2 * k + 1];
        if (!objs.has(num)) { try { objs.set(num, { v: parseValue(t, first + off).v }); } catch (e) { /* skip */ } }
      }
    }
  }
  return { objs, resolve, streamData, text: s };
}

function importPdfAi(buf, warn) {
  const pdf = readPdf(buf, warn);
  const { objs, resolve, streamData } = pdf;
  const typeOf = (d) => (d && d.Type && d.Type.name) || null;
  // find the first page via the catalog, else the first /Type /Page object
  let page = null;
  for (const [, rec] of objs) {
    if (typeOf(rec.v) === 'Catalog') {
      let node = resolve(rec.v.Pages), guard = 0;
      while (node && typeOf(node) === 'Pages' && guard++ < 32) node = resolve((resolve(node.Kids) || [])[0]);
      if (node && typeOf(node) === 'Page') page = node;
      break;
    }
  }
  if (!page) for (const [, rec] of objs) if (typeOf(rec.v) === 'Page') { page = rec.v; break; }
  const it = interpreter('pdf', warn);
  const inheritRes = (node) => { let n = node, g = 0; while (n && g++ < 32) { if (n.Resources) return resolve(n.Resources); n = resolve(n.Parent); } return null; };
  const runContent = (src, res, depth) => {
    it.run(src, (name) => {
      if (depth > 8) return;
      const ref = res ? (resolve(res.XObject) || {})[name] : null;
      const rec = ref && ref.ref != null ? objs.get(ref.ref) : null;
      const xo = rec ? rec.v : null;
      if (!rec || !xo || !xo.Subtype || xo.Subtype.name !== 'Form') return;
      const data = streamData(rec);
      if (!data) return;
      it.save();
      const mat = resolve(xo.Matrix);
      if (Array.isArray(mat) && mat.length === 6) it.setCtm(G.mulMat(it.gs().ctm, mat.map(resolve)));
      runContent(data.toString('latin1'), resolve(xo.Resources) || res, depth + 1);
      it.restore();
    });
  };
  let ran = false;
  if (page) {
    let c = page.Contents;
    const list = Array.isArray(resolve(c)) ? resolve(c) : [c];
    const parts = [];
    for (const r of list) { const rec = r && r.ref != null ? objs.get(r.ref) : null; const d = streamData(rec); if (d) parts.push(d.toString('latin1')); }
    if (parts.length) { runContent(parts.join('\n'), inheritRes(page), 0); ran = true; }
  }
  if (!ran) {
    warn('Could not find the page contents; read every drawing stream instead.');
    for (const [, rec] of objs) {
      const d = rec.v;
      if (rec.streamStart == null || (d.Subtype && d.Subtype.name === 'Image') || d.Type) continue;
      const data = streamData(rec);
      if (data) it.run(data.toString('latin1'));
    }
  }
  return it.shapes;
}

function importPsAi(text, warn) {
  let body = text;
  const at = text.indexOf('%%EndSetup');
  if (at >= 0) body = text.slice(at + 10);
  else { const p = text.indexOf('%%EndProlog'); if (p >= 0) body = text.slice(p + 11); else warn('No %%EndSetup found; reading the whole file.'); }
  const tr = body.indexOf('%%Trailer');
  if (tr >= 0) body = body.slice(0, tr);
  // drop AI private-data lines (%_...) and text blocks are ignored by the op table
  const it = interpreter('ps', warn);
  it.run(body);
  return it.shapes;
}

/**
 * Import an .ai file.
 * @param {Buffer|string} buffer
 * @returns {{shapes:Array, width:number, height:number, warnings:string[]}}
 */
function importAi(buffer) {
  const warnings = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(String(buffer), 'latin1');
  const head = buf.subarray(0, 1024).toString('latin1');
  let shapes = [];
  try {
    if (head.indexOf('%PDF') >= 0) shapes = importPdfAi(buf, warn);
    else if (/%!PS-Adobe/.test(head)) shapes = importPsAi(buf.toString('latin1'), warn);
    else warn('This does not look like an .ai file (no %PDF or %!PS-Adobe header).');
  } catch (e) {
    warn('Could not read the .ai file: ' + e.message);
  }
  // points -> inches, then move lower-left to (0,0)
  for (const s of shapes) {
    s.path = G.transform(s.path, [PT, 0, 0, PT, 0, 0]);
  }
  const box = G.unionBox(shapes.map((s) => G.bbox(s.path)));
  if (box) for (const s of shapes) s.path = G.translate(s.path, -box.x0, -box.y0);
  if (!shapes.length) warn('No paths were found in the .ai file. Try saving it as SVG or PDF instead.');
  return { shapes, width: box ? box.w : 0, height: box ? box.h : 0, warnings };
}

module.exports = { importAi, tokens, readPdf };

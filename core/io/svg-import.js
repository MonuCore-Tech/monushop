'use strict';
// SVG import: turns an SVG file (exports from any drawing program) into MonuShop paths.
// Output is in inches, y up, moved so the drawing's lower-left corner sits at (0,0).
const G = require('../geom');
const F = require('../finish');
const { parseXml } = require('./xml');

const KAPPA = 4 / 3; // used in the arc -> bezier handle formula

// ---------- units ----------
const UNIT_IN = { in: 1, mm: 1 / 25.4, cm: 1 / 2.54, pt: 1 / 72, pc: 1 / 6, px: 1 / 96, '': 1 / 96 };
/** Length string -> inches, or null when it is a percentage / unparseable. */
function lengthIn(str) {
  if (str == null) return null;
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(String(str));
  if (!m) return null;
  const u = m[2].toLowerCase();
  if (UNIT_IN[u] === undefined) return null;
  return parseFloat(m[1]) * UNIT_IN[u];
}
/** Length string -> user units (px-ish), ignoring units except converting physical ones to px. */
function num(str, def = 0) {
  if (str == null || str === '') return def;
  const s = String(str).trim();
  const v = lengthIn(s);
  if (v !== null && /[a-z]$/i.test(s)) return v * 96; // physical units inside the drawing -> px
  const f = parseFloat(s);
  return Number.isFinite(f) ? f : def;
}

// ---------- numbers in path data / lists ----------
function numberList(s) {
  const m = String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  return m ? m.map(Number) : [];
}

// ---------- transforms ----------
const I = [1, 0, 0, 1, 0, 0];
function parseTransform(str) {
  let m = I;
  if (!str) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let r;
  while ((r = re.exec(str))) {
    const a = numberList(r[2]);
    let t = I;
    switch (r[1]) {
      case 'matrix': if (a.length >= 6) t = a.slice(0, 6); break;
      case 'translate': t = [1, 0, 0, 1, a[0] || 0, a[1] || 0]; break;
      case 'scale': t = [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0]; break;
      case 'rotate': {
        const ang = ((a[0] || 0) * Math.PI) / 180, c = Math.cos(ang), s = Math.sin(ang);
        t = [c, s, -s, c, 0, 0];
        if (a.length >= 3) t = G.mulMat(G.mulMat([1, 0, 0, 1, a[1], a[2]], t), [1, 0, 0, 1, -a[1], -a[2]]);
        break;
      }
      case 'skewX': t = [1, 0, Math.tan(((a[0] || 0) * Math.PI) / 180), 1, 0, 0]; break;
      case 'skewY': t = [1, Math.tan(((a[0] || 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
      default: break;
    }
    m = G.mulMat(m, t);
  }
  return m;
}

// ---------- arcs ----------
/** SVG elliptical arc (endpoint form) -> array of cubic segs {t:'C'...}. */
function arcToCubics(x1, y1, rx, ry, phiDeg, largeArc, sweep, x2, y2) {
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx < 1e-12 || ry < 1e-12) return [{ t: 'L', x: x2, y: y2 }];
  const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num2 / den));
  if (!!largeArc === !!sweep) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  else if (sweep && dth < 0) dth += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9));
  const d = dth / n;
  const k = (KAPPA * Math.tan(d / 4));
  const pt = (t) => {
    const ct = Math.cos(t), st = Math.sin(t);
    return [cx + rx * ct * cp - ry * st * sp, cy + rx * ct * sp + ry * st * cp];
  };
  const der = (t) => {
    const ct = Math.cos(t), st = Math.sin(t);
    return [-rx * st * cp - ry * ct * sp, -rx * st * sp + ry * ct * cp];
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = th1 + i * d, b = a + d;
    const p0 = pt(a), p3 = i === n - 1 ? [x2, y2] : pt(b);
    const d0 = der(a), d3 = der(b);
    out.push({ t: 'C', x1: p0[0] + k * d0[0], y1: p0[1] + k * d0[1], x2: p3[0] - k * d3[0], y2: p3[1] - k * d3[1], x: p3[0], y: p3[1] });
  }
  return out;
}

// ---------- path data ----------
/** Parse SVG path data into our path model (still in SVG user units, y down). */
function parsePathData(d) {
  const path = [];
  let cur = null;
  let x = 0, y = 0, sx = 0, sy = 0;
  let lastC = null, lastQ = null; // reflected control points for S/T
  const s = String(d || '');
  let i = 0;
  const skip = () => { while (i < s.length && /[\s,]/.test(s[i])) i++; };
  const numRe = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
  const readNum = () => {
    skip();
    numRe.lastIndex = i;
    const m = numRe.exec(s);
    if (!m) return null;
    i = numRe.lastIndex;
    return parseFloat(m[0]);
  };
  const readFlag = () => { skip(); const c = s[i]; if (c === '0' || c === '1') { i++; return c === '1'; } return null; };
  const start = (px, py) => { cur = { closed: false, segs: [{ t: 'M', x: px, y: py }] }; path.push(cur); };
  const ensure = () => { if (!cur) start(x, y); };
  const quad = (qx, qy, ex, ey) => ({ t: 'C', x1: x + (2 / 3) * (qx - x), y1: y + (2 / 3) * (qy - y), x2: ex + (2 / 3) * (qx - ex), y2: ey + (2 / 3) * (qy - ey), x: ex, y: ey });
  let cmd = null;
  while (true) {
    skip();
    if (i >= s.length) break;
    if (/[a-zA-Z]/.test(s[i])) { cmd = s[i]; i++; }
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') {
      if (cur) {
        cur.closed = true;
        // drop a final point that just repeats the start
        const segs = cur.segs, last = segs[segs.length - 1];
        if (segs.length > 1 && last.t === 'L' && Math.abs(last.x - sx) < 1e-9 && Math.abs(last.y - sy) < 1e-9) segs.pop();
      }
      x = sx; y = sy; cur = null; lastC = lastQ = null;
      // after Z a number implies a new subpath at the same point; keep cmd but nothing to read
      cmd = null;
      continue;
    }
    if (C === 'M') {
      const a = readNum(), b = readNum();
      if (a === null || b === null) { cmd = null; continue; }
      x = ox + a; y = oy + b; sx = x; sy = y; start(x, y);
      cmd = rel ? 'l' : 'L'; lastC = lastQ = null;
      continue;
    }
    if (C === 'L' || C === 'H' || C === 'V') {
      let nx = x, ny = y;
      if (C === 'L') { const a = readNum(), b = readNum(); if (a === null || b === null) { cmd = null; continue; } nx = ox + a; ny = oy + b; }
      else if (C === 'H') { const a = readNum(); if (a === null) { cmd = null; continue; } nx = ox + a; }
      else { const a = readNum(); if (a === null) { cmd = null; continue; } ny = oy + a; }
      ensure(); cur.segs.push({ t: 'L', x: nx, y: ny }); x = nx; y = ny; lastC = lastQ = null;
      continue;
    }
    if (C === 'C' || C === 'S') {
      const v = [];
      const cnt = C === 'C' ? 6 : 4;
      for (let k = 0; k < cnt; k++) { const a = readNum(); if (a === null) break; v.push(a); }
      if (v.length < cnt) { cmd = null; continue; }
      let x1, y1, x2, y2, ex, ey;
      if (C === 'C') { x1 = ox + v[0]; y1 = oy + v[1]; x2 = ox + v[2]; y2 = oy + v[3]; ex = ox + v[4]; ey = oy + v[5]; }
      else {
        x1 = lastC ? 2 * x - lastC[0] : x; y1 = lastC ? 2 * y - lastC[1] : y;
        x2 = ox + v[0]; y2 = oy + v[1]; ex = ox + v[2]; ey = oy + v[3];
      }
      ensure(); cur.segs.push({ t: 'C', x1, y1, x2, y2, x: ex, y: ey });
      lastC = [x2, y2]; lastQ = null; x = ex; y = ey;
      continue;
    }
    if (C === 'Q' || C === 'T') {
      let qx, qy, ex, ey;
      if (C === 'Q') {
        const v = [readNum(), readNum(), readNum(), readNum()];
        if (v.includes(null)) { cmd = null; continue; }
        qx = ox + v[0]; qy = oy + v[1]; ex = ox + v[2]; ey = oy + v[3];
      } else {
        const v = [readNum(), readNum()];
        if (v.includes(null)) { cmd = null; continue; }
        qx = lastQ ? 2 * x - lastQ[0] : x; qy = lastQ ? 2 * y - lastQ[1] : y;
        ex = ox + v[0]; ey = oy + v[1];
      }
      ensure(); cur.segs.push(quad(qx, qy, ex, ey));
      lastQ = [qx, qy]; lastC = null; x = ex; y = ey;
      continue;
    }
    if (C === 'A') {
      const rx = readNum(), ry = readNum(), rot = readNum(), la = readFlag(), sw = readFlag(), a = readNum(), b = readNum();
      if ([rx, ry, rot, la, sw, a, b].includes(null)) { cmd = null; continue; }
      const ex = ox + a, ey = oy + b;
      ensure();
      for (const sg of arcToCubics(x, y, rx, ry, rot, la, sw, ex, ey)) cur.segs.push(sg);
      x = ex; y = ey; lastC = lastQ = null;
      continue;
    }
    i++; cmd = null; // unknown command letter
  }
  return path.filter((sp) => sp.segs.length > 1 || sp.closed);
}

// ---------- shapes ----------
function rectPath(x, y, w, h, rx, ry) {
  if (w <= 0 || h <= 0) return [];
  if (rx == null && ry == null) { rx = ry = 0; }
  else if (rx == null) rx = ry; else if (ry == null) ry = rx;
  rx = Math.min(Math.max(0, rx), w / 2); ry = Math.min(Math.max(0, ry), h / 2);
  if (rx === 0 || ry === 0) return G.rect(x, y, x + w, y + h);
  const k = G.K;
  const M = G.M, L = G.L, C = G.C;
  return [G.sub([
    M(x + rx, y), L(x + w - rx, y),
    C(x + w - rx + k * rx, y, x + w, y + ry - k * ry, x + w, y + ry), L(x + w, y + h - ry),
    C(x + w, y + h - ry + k * ry, x + w - rx + k * rx, y + h, x + w - rx, y + h), L(x + rx, y + h),
    C(x + rx - k * rx, y + h, x, y + h - ry + k * ry, x, y + h - ry), L(x, y + ry),
    C(x, y + ry - k * ry, x + rx - k * rx, y, x + rx, y),
  ], true)];
}

// ---------- CSS ----------
function parseDecls(str) {
  const out = {};
  for (const part of String(str || '').split(';')) {
    const c = part.indexOf(':');
    if (c < 0) continue;
    const k = part.slice(0, c).trim().toLowerCase();
    const v = part.slice(c + 1).replace(/!important/i, '').trim();
    if (k) out[k] = v;
  }
  return out;
}
function parseCss(text) {
  const rules = [];
  const src = String(text || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[1].trim().startsWith('@')) continue;
    const decls = parseDecls(m[2]);
    for (const sel of m[1].split(',')) rules.push({ sel: sel.trim(), decls });
  }
  return rules;
}
function selMatches(sel, el) {
  // supports: tag, .cls, #id, tag.cls, .a.b, tag#id (no combinators)
  if (!/^[a-zA-Z0-9_\-.#*]+$/.test(sel)) return false;
  const m = /^([a-zA-Z][\w-]*|\*)?((?:[.#][\w-]+)*)$/.exec(sel);
  if (!m) return false;
  if (m[1] && m[1] !== '*' && m[1] !== el.name) return false;
  const classes = String(el.attrs.class || '').split(/\s+/).filter(Boolean);
  for (const p of (m[2].match(/[.#][\w-]+/g) || [])) {
    if (p[0] === '.' && !classes.includes(p.slice(1))) return false;
    if (p[0] === '#' && el.attrs.id !== p.slice(1)) return false;
  }
  return true;
}

const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'display', 'visibility', 'opacity', 'fill-opacity', 'color'];
const INHERITED = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'visibility', 'color'];
const SKIP = new Set(['defs', 'clipPath', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'marker', 'symbol',
  'title', 'desc', 'metadata', 'style', 'script', 'filter', 'font', 'font-face', 'switch-off']);

/**
 * Import an SVG document.
 * @param {string} svgText
 * @param {{normalize?:boolean}} [opts] normalize (default true) moves the drawing's bbox min to (0,0)
 * @returns {{shapes:Array, width:number, height:number, docWidth:number|null, docHeight:number|null, warnings:string[]}}
 */
function importSvg(svgText, opts = {}) {
  const warnings = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  let root;
  try { root = parseXml(String(svgText)); } catch (e) { return { shapes: [], width: 0, height: 0, warnings: ['Could not read the SVG: ' + e.message] }; }
  if (!root || root.name.replace(/^.*:/, '') !== 'svg') {
    return { shapes: [], width: 0, height: 0, warnings: ['Not an SVG file (no <svg> root).'] };
  }

  // index ids and collect <style> rules anywhere in the file
  const byId = new Map();
  let css = [];
  (function walk(el) {
    if (el.attrs.id) byId.set(el.attrs.id, el);
    if (el.name === 'style') css = css.concat(parseCss(el.text));
    for (const c of el.children) walk(c);
  })(root);

  // root mapping: user units -> inches, then flip y
  const vb = numberList(root.attrs.viewBox);
  const wIn = lengthIn(root.attrs.width), hIn = lengthIn(root.attrs.height);
  let R;
  let docW = wIn, docH = hIn;
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    const W = wIn != null ? wIn : (hIn != null ? (hIn * vb[2]) / vb[3] : vb[2] / 96);
    const H = hIn != null ? hIn : (wIn != null ? (wIn * vb[3]) / vb[2] : vb[3] / 96);
    docW = W; docH = H;
    R = viewBoxMatrix(vb, W, H, root.attrs.preserveAspectRatio);
  } else {
    R = [1 / 96, 0, 0, 1 / 96, 0, 0];
  }
  const ROOT = G.mulMat([1, 0, 0, -1, 0, 0], R);

  const shapes = [];
  function styleOf(el, parent) {
    const own = {};
    for (const p of STYLE_PROPS) if (el.attrs[p] != null) own[p] = el.attrs[p];
    for (const r of css) if (selMatches(r.sel, el)) Object.assign(own, pick(r.decls));
    Object.assign(own, pick(parseDecls(el.attrs.style)));
    const st = {};
    for (const p of INHERITED) st[p] = own[p] !== undefined && own[p] !== 'inherit' ? own[p] : parent[p];
    st.display = own.display;
    st.opacity = (parent.opacity == null ? 1 : parent.opacity) * (own.opacity != null ? clamp01(parseFloat(own.opacity)) : 1);
    st.fillOpacity = own['fill-opacity'] != null ? clamp01(parseFloat(own['fill-opacity'])) : parent.fillOpacity;
    return st;
  }
  function pick(d) { const o = {}; for (const p of STYLE_PROPS) if (d[p] !== undefined) o[p] = d[p]; return o; }

  function paint(v, st) {
    if (v == null) return null;
    v = String(v).trim();
    if (v === 'none' || v === 'transparent') return null;
    if (v === 'currentColor') v = st.color || '#000000';
    const u = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)\s*(.*)$/.exec(v);
    if (u) {
      const g = gradientColor(u[1]);
      if (g) { warn('Gradient fills were replaced by their first color.'); return g; }
      if (u[2]) return paint(u[2], st);
      warn('A pattern or unknown paint server was replaced with black.');
      return '#000000';
    }
    const c = F.parseColor(v);
    if (!c) { warn(`Unknown color "${v}" treated as black.`); return '#000000'; }
    return hex(c);
  }
  function gradientColor(id, depth = 0) {
    const g = byId.get(id);
    if (!g || depth > 5) return null;
    if (!/Gradient$/.test(g.name)) return null;
    const stop = g.children.find((c) => c.name === 'stop');
    if (stop) {
      const s = { ...stop.attrs, ...parseDecls(stop.attrs.style) };
      const c = F.parseColor(s['stop-color'] || '#000000');
      return c ? hex(c) : '#000000';
    }
    const href = g.attrs['xlink:href'] || g.attrs.href;
    return href && href[0] === '#' ? gradientColor(href.slice(1), depth + 1) : null;
  }

  function emit(path, el, st, ctm, forceOpen) {
    if (!path.length) return;
    const m = G.mulMat(ROOT, ctm);
    const p = G.transform(path, m);
    if (forceOpen) for (const sp of p) sp.closed = false;
    const fill = paint(st.fill === undefined ? '#000000' : st.fill, st);
    const strokeColor = paint(st.stroke === undefined ? 'none' : st.stroke, st);
    let stroke = null;
    if (strokeColor) {
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      const sw = st['stroke-width'] != null ? num(st['stroke-width'], 1) : 1;
      stroke = { width: sw * scale, color: strokeColor };
    }
    const closed = p.every((sp) => sp.closed);
    shapes.push({
      path: p, fill, stroke, closed, sourceId: el.attrs.id || null,
      fillRule: st['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
      opacity: st.opacity * (st.fillOpacity == null ? 1 : st.fillOpacity),
    });
  }

  function render(el, parentSt, ctm, depth) {
    if (depth > 64) { warn('Nesting too deep; some content skipped.'); return; }
    const name = el.name.replace(/^svg:/, '');
    if (SKIP.has(name)) return;
    const st = styleOf(el, parentSt);
    if (st.display === 'none') return;
    let m = G.mulMat(ctm, parseTransform(el.attrs.transform));
    const hidden = st.visibility === 'hidden' || st.visibility === 'collapse';
    const a = el.attrs;
    switch (name) {
      case 'svg': {
        if (depth > 0) {
          const x = num(a.x), y = num(a.y);
          const vbn = numberList(a.viewBox);
          m = G.mulMat(m, [1, 0, 0, 1, x, y]);
          if (vbn.length === 4 && vbn[2] > 0 && vbn[3] > 0) {
            const w = a.width != null ? num(a.width) : vbn[2], h = a.height != null ? num(a.height) : vbn[3];
            m = G.mulMat(m, viewBoxMatrix(vbn, w, h, a.preserveAspectRatio));
          }
        }
        for (const c of el.children) render(c, st, m, depth + 1);
        return;
      }
      case 'g': case 'a': case 'switch':
        for (const c of el.children) render(c, st, m, depth + 1);
        return;
      case 'use': {
        const href = a['xlink:href'] || a.href;
        const ref = href && href[0] === '#' ? byId.get(href.slice(1)) : null;
        if (!ref) { warn('A <use> pointed at something missing; skipped.'); return; }
        const mm = G.mulMat(m, [1, 0, 0, 1, num(a.x), num(a.y)]);
        if (ref.name === 'symbol') {
          let sm = mm;
          const vbn = numberList(ref.attrs.viewBox);
          if (vbn.length === 4 && vbn[2] > 0 && vbn[3] > 0) {
            const w = a.width != null ? num(a.width) : vbn[2], h = a.height != null ? num(a.height) : vbn[3];
            sm = G.mulMat(mm, viewBoxMatrix(vbn, w, h, ref.attrs.preserveAspectRatio));
          }
          const sst = styleOf(ref, st);
          for (const c of ref.children) render(c, sst, sm, depth + 1);
        } else {
          render(ref, st, mm, depth + 1);
        }
        return;
      }
      case 'path': if (!hidden) emit(parsePathData(a.d), el, st, m); return;
      case 'rect': {
        if (hidden) return;
        emit(rectPath(num(a.x), num(a.y), num(a.width), num(a.height), a.rx != null ? num(a.rx) : null, a.ry != null ? num(a.ry) : null), el, st, m);
        return;
      }
      case 'circle': { if (hidden) return; const r = num(a.r); if (r > 0) emit(G.ellipse(num(a.cx), num(a.cy), r, r), el, st, m); return; }
      case 'ellipse': {
        if (hidden) return;
        let rx = a.rx != null ? num(a.rx) : null, ry = a.ry != null ? num(a.ry) : null;
        if (rx == null) rx = ry; if (ry == null) ry = rx;
        if (rx > 0 && ry > 0) emit(G.ellipse(num(a.cx), num(a.cy), rx, ry), el, st, m);
        return;
      }
      case 'line': if (!hidden) emit(G.polyline([[num(a.x1), num(a.y1)], [num(a.x2), num(a.y2)]]), el, { ...st, fill: 'none' }, m, true); return;
      case 'polyline': case 'polygon': {
        if (hidden) return;
        const v = numberList(a.points);
        const pts = [];
        for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]);
        if (pts.length >= 2) emit(G.polygon(pts, name === 'polygon'), el, st, m);
        return;
      }
      case 'text': case 'tspan': case 'textPath':
        warn('Live SVG text was skipped; convert text to outlines (curves) before exporting.');
        return;
      case 'image': warn('Embedded raster images were skipped.'); return;
      default:
        // unknown containers: still look inside (e.g. private <i:pgf> data is skipped as an unknown leaf)
        if (el.children.length && !/:/.test(el.name)) for (const c of el.children) render(c, st, m, depth + 1);
    }
  }

  render(root, { fill: undefined, stroke: undefined, opacity: 1 }, I, 0);

  // move the drawing so its lower-left is at (0,0)
  const box = G.unionBox(shapes.map((s) => G.bbox(s.path)));
  if (box && opts.normalize !== false) {
    for (const s of shapes) s.path = G.translate(s.path, -box.x0, -box.y0);
  }
  if (!shapes.length) warnings.push('No drawable shapes were found in the SVG.');
  return { shapes, width: box ? box.w : 0, height: box ? box.h : 0, docWidth: docW, docHeight: docH, warnings };
}

function viewBoxMatrix(vb, W, H, par) {
  const [vx, vy, vw, vh] = vb;
  let sx = W / vw, sy = H / vh;
  const p = String(par || 'xMidYMid meet').trim();
  let tx = -vx * sx, ty = -vy * sy;
  if (!/^none/.test(p)) {
    const s = /slice/.test(p) ? Math.max(sx, sy) : Math.min(sx, sy);
    const ax = /xMin/.test(p) ? 0 : /xMax/.test(p) ? 1 : 0.5;
    const ay = /YMin/.test(p) ? 0 : /YMax/.test(p) ? 1 : 0.5;
    sx = sy = s;
    tx = -vx * s + (W - vw * s) * ax;
    ty = -vy * s + (H - vh * s) * ay;
  }
  return [sx, 0, 0, sy, tx, ty];
}

function clamp01(v) { return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; }
function hex(c) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

module.exports = { importSvg, parsePathData, parseTransform, arcToCubics, lengthIn, parseCss };

'use strict';
// Fonts: MixFont OTF/TTF files read from a folder the shop chooses (opentype.js), plus one font of our
// own built into the code ("MonuShop Block", plain block capitals) so the program works before any
// font folder is set. No other fonts are shipped.
const fs = require('fs');
const path = require('path');
const G = require('./geom');
const native = require('./monufont');

// ---------------- MonuShop Block (our own) ----------------
// Strokes on a grid: gx 0..2 across, gy 0..4 up. Square-capped strokes of width SW, cap height exactly 1.
const SW = 0.15;
const GW = 0.72; // glyph box width for a 2-unit-wide glyph
const TRACK = 0.16; // space between glyphs
const O = [[0, 0], [0, 4], [2, 4], [2, 0], [0, 0]];
const GLYPHS = {
  A: [[[0, 0], [0, 4], [2, 4], [2, 0]], [[0, 2], [2, 2]]],
  B: [[[0, 0], [0, 4], [1.5, 4], [1.5, 2], [2, 2], [2, 0], [0, 0]], [[0, 2], [1.5, 2]]],
  C: [[[2, 4], [0, 4], [0, 0], [2, 0]]],
  D: [[[0, 0], [0, 4], [1.3, 4], [2, 3.2], [2, 0.8], [1.3, 0], [0, 0]]],
  E: [[[2, 4], [0, 4], [0, 0], [2, 0]], [[0, 2], [1.5, 2]]],
  F: [[[2, 4], [0, 4], [0, 0]], [[0, 2], [1.5, 2]]],
  G: [[[2, 4], [0, 4], [0, 0], [2, 0], [2, 2], [1, 2]]],
  H: [[[0, 0], [0, 4]], [[2, 0], [2, 4]], [[0, 2], [2, 2]]],
  I: [[[1, 0], [1, 4]], [[0.3, 4], [1.7, 4]], [[0.3, 0], [1.7, 0]]],
  J: [[[2, 4], [2, 0], [0, 0], [0, 1.2]]],
  K: [[[0, 0], [0, 4]], [[2, 4], [0.1, 2], [2, 0]]],
  L: [[[0, 4], [0, 0], [2, 0]]],
  M: { w: 2.8, s: [[[0, 0], [0, 4], [1.4, 2], [2.8, 4], [2.8, 0]]] },
  N: [[[0, 0], [0, 4], [2, 0], [2, 4]]],
  O: [O],
  P: [[[0, 0], [0, 4], [2, 4], [2, 2], [0, 2]]],
  Q: [O, [[1.2, 0.9], [2, 0]]],
  R: [[[0, 0], [0, 4], [2, 4], [2, 2], [0, 2]], [[0.9, 2], [2, 0]]],
  S: [[[2, 4], [0, 4], [0, 2], [2, 2], [2, 0], [0, 0]]],
  T: [[[0, 4], [2, 4]], [[1, 4], [1, 0]]],
  U: [[[0, 4], [0, 0], [2, 0], [2, 4]]],
  V: [[[0, 4], [1, 0], [2, 4]]],
  W: { w: 2.8, s: [[[0, 4], [0.6, 0], [1.4, 2.6], [2.2, 0], [2.8, 4]]] },
  X: [[[0, 0], [2, 4]], [[0, 4], [2, 0]]],
  Y: [[[0, 4], [1, 2], [2, 4]], [[1, 2], [1, 0]]],
  Z: [[[0, 4], [2, 4], [0, 0], [2, 0]]],
  0: [O],
  1: { w: 1.4, s: [[[0, 3.2], [0.8, 4], [0.8, 0]], [[0, 0], [1.4, 0]]] },
  2: [[[0, 4], [2, 4], [2, 2], [0, 2], [0, 0], [2, 0]]],
  3: [[[0, 4], [2, 4], [2, 0], [0, 0]], [[0.6, 2], [2, 2]]],
  4: [[[0, 4], [0, 2], [2, 2]], [[2, 4], [2, 0]]],
  5: [[[2, 4], [0, 4], [0, 2], [2, 2], [2, 0], [0, 0]]],
  6: [[[2, 4], [0, 4], [0, 0], [2, 0], [2, 2], [0, 2]]],
  7: [[[0, 4], [2, 4], [0.8, 0]]],
  8: [O, [[0, 2], [2, 2]]],
  9: [[[2, 2], [0, 2], [0, 4], [2, 4], [2, 0], [0, 0]]],
  '-': { w: 1.4, s: [[[0, 2], [1.4, 2]]] },
  '.': { w: 0, s: [[[0, 0], [0, 0.001]]] },
  ',': { w: 0.4, s: [[[0.4, 0], [0, -0.7]]] },
  "'": { w: 0, s: [[[0, 4], [0, 3]]] },
  '/': [[[0, 0], [2, 4]]],
  '(': { w: 0.8, s: [[[0.8, 4], [0, 3], [0, 1], [0.8, 0]]] },
  ')': { w: 0.8, s: [[[0, 4], [0.8, 3], [0.8, 1], [0, 0]]] },
  '&': [[[2, 0], [0, 3], [0.4, 4], [1.2, 4], [1.4, 3], [0, 1.3], [0, 0], [1.4, 0], [2, 1]]],
  '+': [[[1, 1], [1, 3]], [[0, 2], [2, 2]]],
  '"': { w: 0.6, s: [[[0, 4], [0, 3]], [[0.6, 4], [0.6, 3]]] },
  ':': { w: 0, s: [[[0, 0], [0, 0.001]], [[0, 2.2], [0, 2.201]]] },
};
const UNIT_X = (GW - SW) / 2; // inches per grid unit across (at cap height 1)
const UNIT_Y = (1 - SW) / 4;

const blockCache = new Map();
function blockGlyph(ch) {
  if (blockCache.has(ch)) return blockCache.get(ch);
  let def = GLYPHS[ch] || GLYPHS[ch.toUpperCase()];
  let g;
  if (ch === ' ') g = { path: [], advance: GW * 0.6 + TRACK };
  else if (!def) g = { path: [], advance: GW + TRACK };
  else {
    if (Array.isArray(def)) def = { w: 2, s: def };
    const strokes = def.s.map((pl) => pl.map(([gx, gy]) => [SW / 2 + gx * UNIT_X, SW / 2 + gy * UNIT_Y]));
    let shape = [];
    for (const pl of strokes) {
      const closed = pl.length > 2 && pl[0][0] === pl[pl.length - 1][0] && pl[0][1] === pl[pl.length - 1][1];
      const p = closed ? G.polygon(pl.slice(0, -1), true) : G.polyline(pl);
      shape = G.unionAll([shape, G.strokeToShape(p, SW, 'miter', 'square')]);
    }
    // sharp joins poke past the cap line / baseline: trim to them (descenders keep their room below)
    const low = Math.min(...def.s.flat().map((q) => q[1])) < 0 ? -1 : 0;
    shape = G.intersection(shape, G.rect(-1, low, 10, 1));
    g = { path: shape, advance: SW + def.w * UNIT_X + TRACK };
  }
  blockCache.set(ch, g);
  return g;
}

const BlockFont = {
  name: 'MonuShop Block',
  builtin: true,
  // returns glyph outlines for one line at cap height 1, baseline y=0, starting x=0
  layoutLine(text, letterSpacing = 0) {
    let x = 0;
    const parts = [];
    for (const ch of text) {
      const g = blockGlyph(ch);
      if (g.path.length) parts.push(G.translate(g.path, x, 0));
      x += g.advance + letterSpacing;
    }
    const width = Math.max(0, x - TRACK - letterSpacing);
    return { path: parts.flat(), advance: width };
  },
  capHeightUnits: 1,
};

// ---------------- opentype (MixFont and any OTF/TTF the shop adds) ----------------
let opentype = null;
function ot() { if (!opentype) opentype = require('opentype.js'); return opentype; }

function wrapOpentype(font, file) {
  const upm = font.unitsPerEm;
  // true capital height measured from the 'H' glyph outline (MonuShop measures the capital, not the font size)
  let cap = null;
  try {
    const H = font.charToGlyph('H');
    const bb = H.getBoundingBox();
    if (bb && bb.y2 > bb.y1) cap = bb.y2 - Math.max(0, bb.y1);
  } catch (e) { /* ignore */ }
  if (!cap) cap = (font.tables.os2 && font.tables.os2.sCapHeight) || upm * 0.7;
  const name = (font.names.fullName && (font.names.fullName.en || Object.values(font.names.fullName)[0])) || path.basename(file);
  return {
    name,
    file,
    builtin: false,
    capHeightUnits: cap / upm,
    // outlines at 1 unit = 1 em... scaled so cap height = 1
    layoutLine(text, letterSpacing = 0) {
      const s = 1 / cap; // font units -> cap-height units
      const glyphs = font.stringToGlyphs(text);
      let x = 0;
      const parts = [];
      for (let i = 0; i < glyphs.length; i++) {
        const gl = glyphs[i];
        const segs = [];
        let cur = null, px = 0, py = 0;
        const subs = [];
        for (const c of gl.path.commands) {
          if (c.type === 'M') { cur = { closed: false, segs: [G.M(x + c.x * s, c.y * s)] }; subs.push(cur); px = c.x; py = c.y; }
          else if (c.type === 'L') { cur.segs.push(G.L(x + c.x * s, c.y * s)); px = c.x; py = c.y; }
          else if (c.type === 'C') { cur.segs.push(G.C(x + c.x1 * s, c.y1 * s, x + c.x2 * s, c.y2 * s, x + c.x * s, c.y * s)); px = c.x; py = c.y; }
          else if (c.type === 'Q') {
            // quadratic -> cubic
            const c1x = px + (2 / 3) * (c.x1 - px), c1y = py + (2 / 3) * (c.y1 - py);
            const c2x = c.x + (2 / 3) * (c.x1 - c.x), c2y = c.y + (2 / 3) * (c.y1 - c.y);
            cur.segs.push(G.C(x + c1x * s, c1y * s, x + c2x * s, c2y * s, x + c.x * s, c.y * s)); px = c.x; py = c.y;
          } else if (c.type === 'Z') { if (cur) cur.closed = true; }
        }
        void segs;
        parts.push(...subs.filter((sp) => sp.segs.length > 1));
        let adv = gl.advanceWidth * s;
        if (i < glyphs.length - 1) adv += font.getKerningValue(gl, glyphs[i + 1]) * s;
        x += adv + letterSpacing;
      }
      return { path: parts, advance: x - letterSpacing };
    },
  };
}

// ---------------- registry ----------------
const registry = new Map([[BlockFont.name, BlockFont]]);

function registerMonuFont(raw) {
  const f = native.wrap(raw);
  const prior = registry.get(f.name);
  if (prior) {
    if (!prior.monufont || prior.digest !== f.digest) throw new Error('MonuFont revision identity collision.');
    return prior;
  }
  registry.set(f.name, f);
  return f;
}
function loadFontFile(file) {
  if (/\.mnfnt$/i.test(file)) return registerMonuFont(native.read(file));
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const f = wrapOpentype(ot().parse(ab), file);
  // several AI-made fonts can carry the same inside name - then the file name tells them apart
  const had = registry.get(f.name);
  if (had && had.file !== file) f.name = path.basename(file).replace(/\.(otf|ttf)$/i, '');
  if (native.isNativeName(f.name)) f.name = 'OpenType: ' + f.name; // reserved native identities
  if (f.name === BlockFont.name) f.name = `${f.name} (${path.basename(file)})`; // never replace the built-in font
  registry.set(f.name, f);
  return f;
}

// Loads every .otf/.ttf/.mnfnt under a folder (local fonts). Returns { loaded:[names], failed:[{file,error}] }
function loadFontFolder(folder) {
  const loaded = [], failed = [];
  if (!folder || !fs.existsSync(folder)) return { loaded, failed, missing: true };
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(otf|ttf|mnfnt)$/i.test(e.name)) {
        try { loaded.push(loadFontFile(p).name); } catch (err) { failed.push({ file: p, error: String(err.message || err) }); }
      }
    }
  };
  walk(folder);
  return { loaded, failed, missing: false };
}

function getFont(name) {
  const f = registry.get(name);
  if (!f && native.isNativeName(name)) throw new Error('Missing embedded MonuFont revision: ' + name);
  return f || BlockFont;
}
function assertText(name, text) { const f = getFont(name); if (f.monufont) f.assertText(text); }
function installMonuFont(file, folder) {
  return installMonuFontProject(native.read(file), folder);
}
function installMonuFontProject(project, folder) {
  const f = native.wrap(native.validate(project));
  fs.mkdirSync(folder, { recursive: true });
  const destination = path.join(folder, f.digest + '.mnfnt');
  const data = JSON.stringify(f.project, null, 2);
  if (Buffer.byteLength(data, 'utf8') > native.MAX_BYTES) throw new Error('.mnfnt exceeds the 4 MB limit.');
  // Never replace a different font file; identical imports are idempotent.
  try { fs.writeFileSync(destination, data, { flag: 'wx' }); }
  catch (err) {
    if (err.code !== 'EEXIST') throw err;
    if (native.wrap(native.read(destination)).digest !== f.digest) throw new Error('Existing MonuFont file does not match its revision.');
  }
  return registerMonuFont(f.project);
}
function listFonts() { return [...registry.keys()]; }

module.exports = { BlockFont, getFont, listFonts, loadFontFile, loadFontFolder, registry, registerMonuFont, installMonuFont, installMonuFontProject, assertText, isNativeName: native.isNativeName };

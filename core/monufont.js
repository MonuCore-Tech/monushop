'use strict';
// MonuFont Studio's released v1 prototype: a single editable, polygonal A.
// This is JSON geometry, never executable code or an operating-system font.
const fs = require('fs');
const crypto = require('crypto');
const G = require('./geom');
const MAX_BYTES = 65536;
const PREFIX = 'MonuFont draft: ';
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const isNativeName = name => typeof name === 'string' && name.startsWith(PREFIX);
function invalid() { throw new Error('Unsupported or invalid .mnfnt v1 (Studio currently supports A only).'); }
function validate(raw) {
  if (!object(raw) || raw.format !== 'monufont' || raw.version !== 1 ||
      typeof raw.family !== 'string' || !raw.family.trim() || raw.family.length > 80 ||
      /[\x00-\x1f\x7f]/.test(raw.family) ||
      raw.unitsPerEm !== 1000 || raw.capHeight !== 1000 || raw.baseline !== 0 ||
      !object(raw.glyphs) || Object.keys(raw.glyphs).length !== 1 || !own(raw.glyphs, 'A')) invalid();
  const a = raw.glyphs.A;
  if (!object(a) || !Number.isInteger(a.advance) || a.advance < 100 || a.advance > 2000 ||
      !Array.isArray(a.contours) || a.contours.length !== 2 ||
      !a.contours.every((c, i) => Array.isArray(c) && c.length === [8, 3][i] &&
        c.every(p => Array.isArray(p) && p.length === 2 &&
          p.every(v => Number.isInteger(v) && v >= 0 && v <= 1000)))) invalid();
  if (raw.readiness !== undefined && raw.readiness !== 'draft') invalid();
  if (raw.provenance !== undefined && (typeof raw.provenance !== 'string' || raw.provenance.length > 2000)) invalid();
  // Rebuild only the specified data. Stable property order makes the identity independent of JSON whitespace.
  return { format: 'monufont', version: 1, family: raw.family.trim(), unitsPerEm: 1000,
    capHeight: 1000, baseline: 0, glyphs: { A: { advance: a.advance,
      contours: a.contours.map(c => c.map(p => [...p])) } },
    provenance: raw.provenance || 'Unspecified', readiness: 'draft' };
}
function parse(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('.mnfnt exceeds the 64 KB prototype limit.');
  let raw;
  try { raw = JSON.parse(text); } catch (_) { throw new Error('Invalid .mnfnt JSON.'); }
  return validate(raw);
}
function read(file) {
  // Read a fixed maximum even if the file changes between stat and read.
  const fd = fs.openSync(file, 'r');
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('Select a .mnfnt file.');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let n = 0;
    while (n < bytes.length) {
      const got = fs.readSync(fd, bytes, n, bytes.length - n, null);
      if (!got) break;
      n += got;
    }
    if (n > MAX_BYTES) throw new Error('.mnfnt exceeds the 64 KB prototype limit.');
    return parse(bytes.subarray(0, n).toString('utf8'));
  } finally { fs.closeSync(fd); }
}
function wrap(raw) {
  const project = validate(raw);
  const digest = crypto.createHash('sha256').update(JSON.stringify(project)).digest('hex');
  const name = PREFIX + project.family + ' [' + digest.slice(0,16) + ']';
  const a = project.glyphs.A;
  // Studio uses even-odd fill. Normalize to correctly wound contours for the CAD renderer and proof paths.
  const shape = G.unionAll([a.contours.flatMap(c => G.polygon(c.map(([x,y]) => [x / 1000, y / 1000])))]);
  const bounds = G.bbox(shape);
  if (!bounds || !(bounds.h > 0) || !(bounds.w > 0)) throw new Error('MonuFont A has no usable outline.');
  const cap = bounds.h;
  const outline = G.transform(shape, [1/cap, 0, 0, 1/cap, 0, 0]);
  const advance = a.advance / 1000 / cap;
  function assertText(text) {
    const missing = [...new Set([...String(text || '')].filter(ch => !['A', ' ', '\n'].includes(ch)))];
    if (missing.length) throw new Error('This MonuFont draft contains only uppercase A and spaces. Missing: ' + missing.map(ch => JSON.stringify(ch)).join(', '));
  }
  return { name, digest, monufont: true, capHeightUnits: cap, builtin: false, assertText,
    // Return a fresh project so edits to a serialized job cannot modify a registered revision.
    get project() { return validate(project); },
    layoutLine(text, spacing = 0) {
      assertText(text);
      let x = 0; const path = [];
      for (const ch of text) {
        if (ch === 'A') path.push(...G.translate(outline, x, 0));
        x += (ch === 'A' ? advance : advance / 2) + spacing;
      }
      return { path, advance: text.length ? x - spacing : 0 };
    }
  };
}
module.exports = { MAX_BYTES, isNativeName, validate, parse, read, wrap };

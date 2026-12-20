'use strict';
// MonuFont Studio's released v1 prototype: a single editable, polygonal A.
// This is JSON geometry, never executable code or an operating-system font.
const fs = require('fs');
const crypto = require('crypto');
const G = require('./geom');
const format = require('./mnfnt-format');
const MAX_BYTES = format.MAX_BYTES;
const PREFIX = 'MonuFont draft: ';
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const isNativeName = name => typeof name === 'string' && name.startsWith(PREFIX);
function invalid() { throw new Error('Unsupported or invalid .mnfnt v1 (Studio currently supports A only).'); }
function validateV1(raw) {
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
function validate(raw) {
  if (raw && raw.version === 2) return format.validate(raw);
  return validateV1(raw);
}
function parse(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('.mnfnt exceeds the 4 MB limit.');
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
    if (n > MAX_BYTES) throw new Error('.mnfnt exceeds the 4 MB limit.');
    return parse(bytes.subarray(0, n).toString('utf8'));
  } finally { fs.closeSync(fd); }
}
function wrapV1(raw) {
  const project = validateV1(raw);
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
  return { name, digest, monufont: true, capHeightUnits: cap, reference: 'A', referenceRatio: 1, caseMode: 'mixed', coverage: 'A and spaces', builtin: false, assertText,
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
// Convert native segments without flattening cubic or quadratic curves; both CAD and Studio use even-odd fill.
function pathFrom(contours, scale) {
  const xy = p => [p[0]*scale,p[1]*scale];
  return contours.map(c => {
    const segs = [G.M(...xy(c.start))]; let from=c.start;
    for(const seg of c.segments) {
      if(seg.type==='L') segs.push(G.L(...xy(seg.to)));
      else if(seg.type==='C') segs.push(G.C(...xy(seg.c1),...xy(seg.c2),...xy(seg.to)));
      else {
        const a=from.map((v,i)=>v+2/3*(seg.control[i]-v));
        const b=seg.to.map((v,i)=>v+2/3*(seg.control[i]-v));
        segs.push(G.C(...xy(a),...xy(b),...xy(seg.to)));
      }
      from=seg.to;
    }
    return {closed:true,segs};
  });
}
function wrapV2(raw) {
  const project = format.validate(raw);
  const digest = crypto.createHash('sha256').update(JSON.stringify(project)).digest('hex');
  const name = PREFIX + project.family + ' [' + digest.slice(0,16) + ']';
  const scale = 1/project.capHeight;
  const paths = new Map(), kern = format.kernMap(project);
  function pathFor(key) {
    if(!paths.has(key))paths.set(key,pathFrom(project.glyphs[key].contours,scale));
    return paths.get(key);
  }
  const reference=['H','A',...Object.keys(project.glyphs).filter(ch=>/^[A-Z]$/.test(ch))].find(ch=>{
    const r=format.resolve(project,ch);return r && (G.bbox(pathFor(r.key))?.h||0)>0;
  })||null;
  const referenceRatio=reference ? G.bbox(pathFor(format.resolve(project,reference).key)).h : 1;
  function assertText(text) {
    const absent=format.missing(project,text);
    if (absent.length) throw new Error('Missing glyphs in '+project.family+': '+absent.map(ch=>JSON.stringify(ch)).join(', '));
  }
  return {name,digest,monufont:true,caseMode:project.caseMode,reference,referenceRatio,
    fillRule:project.fillRule,coverage:Object.keys(project.glyphs).length+' glyphs'+(project.caseMode==='uppercase'?' · all caps':' · mixed case'),
    capHeightUnits:project.capHeight/1000,builtin:false,assertText,
    get project(){return format.validate(project);},
    layoutLine(text,spacing=0) {
      const laid=format.layoutLine(project,text,spacing/scale,kern);
      const path=[];
      for(const g of laid.placements)path.push(...G.translate(pathFor(g.key),g.x*scale,0));
      return {path,advance:laid.advance*scale};
    }
  };
}
function wrap(raw) {return raw && raw.version===2?wrapV2(raw):wrapV1(raw);}
module.exports = { MAX_BYTES, isNativeName, validate, parse, read, wrap };

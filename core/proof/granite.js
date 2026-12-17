'use strict';
// Granite library. A folder holds one subfolder per granite; each has granite.json, e.g.
//   {"name":"Georgia Gray","tileInches":12,"finishes":{"polish":"polish.jpg","frost":"frost.jpg","rough":"rough.jpg","starburst":"starburst.jpg"}}
// Each finish image is one seamless tile showing tileInches x tileInches of real stone.
// Optional pitching strips for rock-pitch faces (true length and height in inches):
//   "pitching":{"h":{"file":"pitch-h.jpg","inches":[24,3]},"v":{"file":"pitch-v.jpg","inches":[3,24]}}
// h runs along the top edge of a base; v runs down a pitched side. They load as the pitchH / pitchV slots.
const fs = require('fs');
const path = require('path');
const render = require('../monu-render');

const SLOTS = ['polish', 'frost', 'rough', 'starburst', 'pitchH', 'pitchV'];
const PITCH = { h: 'pitchH', v: 'pitchV' };
const canonSlot = (k) => SLOTS.find((s) => s.toLowerCase() === String(k).toLowerCase()) || String(k).toLowerCase();
const IMAGE_EXT = /\.(jpe?g|png)$/i;

/**
 * Granite slot a finish shows as, or null when it stays a solid color (Black, White, unknown).
 * @param {string} finishName
 * @param {object} [granite] when given, Starburst falls back to 'rough' if the granite has no starburst image
 */
function finishSlot(finishName, granite) {
  return render.slot(finishName, granite && granite.finishes, true);
}

/** Problems with one granite record (empty array = good). */
function validateGranite(g) {
  const problems = [];
  if (!g || typeof g !== 'object') return ['Not a granite record.'];
  if (!g.name) problems.push('Missing name.');
  if (!(typeof g.tileInches === 'number' && g.tileInches > 0)) problems.push('Missing or invalid tileInches (true size of one tile in inches).');
  const fin = g.finishes || {};
  for (const slot of ['polish', 'frost', 'rough']) {
    if (!fin[slot]) problems.push(`Missing ${slot} image.`);
  }
  for (const slot of Object.values(PITCH)) {
    if (fin[slot] && !(g.pitch && g.pitch[slot] && g.pitch[slot].w > 0 && g.pitch[slot].h > 0)) problems.push(`${slot} strip needs its true size in inches (pitching ${slot === 'pitchH' ? 'h' : 'v'} inches: [length, height]).`);
  }
  for (const [slot, file] of Object.entries(fin)) {
    if (!SLOTS.includes(slot)) problems.push(`Unknown finish slot "${slot}".`);
    if (!file) continue;
    if (!IMAGE_EXT.test(file)) problems.push(`${slot} image is not .jpg, .jpeg or .png: ${path.basename(file)}`);
    else if (path.isAbsolute(file) && !fs.existsSync(file)) problems.push(`${slot} image not found: ${path.basename(file)}`);
  }
  return problems;
}

/**
 * Load every granite in a library folder.
 * @param {string} folder
 * @returns {{granites:Array<{id,name,tileInches,finishes:Object,folder}>, errors:string[]}}
 */
function loadGraniteLibrary(folder) {
  const granites = [];
  const errors = [];
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch (e) {
    return { granites, errors: [`Granite folder cannot be read: ${folder}`] };
  }
  for (const ent of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = path.join(folder, ent.name);
    const jf = path.join(dir, 'granite.json');
    if (!fs.existsSync(jf)) { errors.push(`${ent.name}: no granite.json`); continue; }
    let spec;
    try { spec = JSON.parse(fs.readFileSync(jf, 'utf8')); } catch (e) { errors.push(`${ent.name}: granite.json is not valid JSON (${e.message})`); continue; }
    const finishes = {};
    for (const [slot, file] of Object.entries(spec.finishes || {})) {
      if (file) finishes[canonSlot(slot)] = path.resolve(dir, String(file));
    }
    const pitch = {};
    for (const [k, slot] of Object.entries(PITCH)) {
      const ps = spec.pitching && spec.pitching[k];
      if (!ps || !ps.file) continue;
      finishes[slot] = path.resolve(dir, String(ps.file));
      const [w, h] = Array.isArray(ps.inches) ? ps.inches.map(Number) : [NaN, NaN];
      pitch[slot] = { w, h };
    }
    const g = { id: ent.name, name: spec.name || ent.name, tileInches: Number(spec.tileInches), finishes, pitch, folder: dir };
    if (render.physicalTile({...spec, tileInches:null})) {
      g.textureWidthIn = spec.textureWidthIn;
      g.textureHeightIn = spec.textureHeightIn;
      if (!(g.tileInches > 0)) g.tileInches = g.textureWidthIn;
    }
    const problems = validateGranite(g);
    if (problems.length) {
      errors.push(...problems.map((p) => `${ent.name}: ${p}`));
      // keep it if it can still be drawn (has a size and at least one image on disk)
      const usable = g.tileInches > 0 && Object.values(finishes).some((f) => fs.existsSync(f));
      if (!usable) continue;
      for (const k of Object.keys(finishes)) if (!fs.existsSync(finishes[k])) delete finishes[k];
    }
    granites.push(g);
  }
  return { granites, errors };
}

/** Absolute image path for a finish on a granite, or null (solid color). */
function graniteImage(granite, finishName) {
  if (!granite) return null;
  const slot = finishSlot(finishName, granite);
  return slot ? granite.finishes[slot] || null : null;
}

/**
 * Pitch strips for a rock-pitch face with box b: a wide face gets the long strip along its top edge, a tall face
 * gets the tall strip down each side. Strips repeat along the edge at their true size (never stretched) and
 * ignore the piece's grain angle. Returns [{ slot, tile, tw, th, ox, oy, repeat }] (empty: no strips).
 */
function pitchStrips(granite, b) {
  if (!granite || !granite.finishes || !b) return [];
  const sz = granite.pitch || {};
  const H = granite.finishes.pitchH && sz.pitchH, V = granite.finishes.pitchV && sz.pitchV;
  const wide = b.w >= b.h;
  if ((wide && H) || (!V && H)) return [{ slot: 'pitchH', tile: granite.finishes.pitchH, tw: H.w, th: H.h, ox: b.x0, oy: b.y1, repeat: 'x' }];
  if (V) {
    const out = [{ slot: 'pitchV', tile: granite.finishes.pitchV, tw: V.w, th: V.h, ox: b.x0, oy: b.y1, repeat: 'y' }];
    if (b.w > V.w) out.push({ slot: 'pitchV', tile: granite.finishes.pitchV, tw: V.w, th: V.h, ox: b.x1 - V.w, oy: b.y1, repeat: 'y' });
    return out;
  }
  return [];
}

module.exports = { pitchStrips, SLOTS, finishSlot, validateGranite, loadGraniteLibrary, graniteImage };

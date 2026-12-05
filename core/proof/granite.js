'use strict';
// Granite library. A folder holds one subfolder per granite; each has granite.json, e.g.
//   {"name":"Georgia Gray","tileInches":12,"finishes":{"polish":"polish.jpg","frost":"frost.jpg","rough":"rough.jpg","starburst":"starburst.jpg"}}
// Each finish image is one seamless tile showing tileInches x tileInches of real stone.
const fs = require('fs');
const path = require('path');
const F = require('../finish');

const SLOTS = ['polish', 'frost', 'rough', 'starburst'];
const IMAGE_EXT = /\.(jpe?g|png)$/i;

/**
 * Granite slot a finish shows as, or null when it stays a solid color (Black, White, unknown).
 * @param {string} finishName
 * @param {object} [granite] when given, Starburst falls back to 'rough' if the granite has no starburst image
 */
function finishSlot(finishName, granite) {
  const f = F.finishByName(finishName);
  if (!f || !f.granite) return null;
  let slot = f.granite;
  if (slot === 'starburst' && granite && !(granite.finishes && granite.finishes.starburst)) slot = 'rough';
  return slot;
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
      if (file) finishes[String(slot).toLowerCase()] = path.resolve(dir, String(file));
    }
    const g = { id: ent.name, name: spec.name || ent.name, tileInches: Number(spec.tileInches), finishes, folder: dir };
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

module.exports = { SLOTS, finishSlot, validateGranite, loadGraniteLibrary, graniteImage };

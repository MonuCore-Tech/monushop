'use strict';
// MixFont (mixfont.com) AI font generation, run from the main process.
// The API key is NEVER in the code, the repo or the installer. Each shop types its own key into
// Settings; it is kept only on that computer, encrypted with the operating system's own key store
// (Electron safeStorage = Windows DPAPI / macOS Keychain) in <userData>/mixfont-key.bin.
// API: font-generation guide in the MixFont docs (mixfont.com/docs)
const fs = require('fs');
const path = require('path');

const API = 'https://api.mixfont.com/v1';
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

function keyFile(app) { return path.join(app.getPath('userData'), 'mixfont-key.bin'); }

function setKey(app, safeStorage, key) {
  const f = keyFile(app);
  key = String(key || '').trim();
  if (!key) { try { fs.unlinkSync(f); } catch (e) { /* none */ } return false; }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer cannot store the key securely, so it was not saved.');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, safeStorage.encryptString(key));
  return true;
}
function getKey(app, safeStorage) {
  const f = keyFile(app);
  if (!fs.existsSync(f)) return null;
  try { return safeStorage.decryptString(fs.readFileSync(f)); } catch (e) { return null; }
}
function hasKey(app, safeStorage) { return !!getKey(app, safeStorage); }

async function call(key, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'x-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
  if (!res.ok) {
    const why = (data && (data.message || data.error || (data.error && data.error.message))) || text || res.statusText;
    if (res.status === 401 || res.status === 403) throw new Error('MixFont refused the API key. Check it in Settings.');
    if (res.status === 402) throw new Error('MixFont says the account is out of credits.');
    throw new Error(`MixFont error ${res.status}: ${String(why).slice(0, 300)}`);
  }
  return data;
}

const safeName = (s) => String(s || 'MixFont font').replace(/[^\w -]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'MixFont font';

/**
 * Generate a font and save the TTF into the fonts folder.
 * @param {object} o { prompt | imageUrl, glyphSet: 'standard'|'extended', name, fontsFolder }
 * @param {function} progress (status, percent) for the progress line
 * @returns {Promise<{file, id, name}>}
 */
async function generate(app, safeStorage, o, progress = () => {}) {
  const key = getKey(app, safeStorage);
  if (!key) throw new Error('No MixFont API key yet. Add it in Settings first.');
  if (!o.fontsFolder) throw new Error('No fonts folder set. Pick one in Settings.');
  const glyph_set = o.glyphSet === 'extended' ? 'extended' : 'standard';
  const job = o.imageUrl
    ? await call(key, 'POST', `${API}/font-generations/image`, { image_url: o.imageUrl, glyph_set })
    : await call(key, 'POST', `${API}/font-generations/text`, { prompt: String(o.prompt || '').trim(), glyph_set });
  if (!job || !job.id) throw new Error('MixFont did not return a job.');
  progress(job.status || 'preparing', job.progress_percent || 0);
  let cur = job;
  const t0 = Date.now();
  while (!TERMINAL.has(cur.status)) {
    if (Date.now() - t0 > 10 * 60000) throw new Error(`MixFont is still working after 10 minutes (job ${job.id}). Try again later.`);
    await new Promise((r) => setTimeout(r, 3000));
    cur = await call(key, 'GET', `${API}/font-generations/${encodeURIComponent(job.id)}`);
    progress(cur.status, cur.progress_percent || 0);
  }
  if (cur.status !== 'succeeded' || !cur.ttf_url) throw new Error(`MixFont generation ${cur.status}.`);
  // the download link only lasts 24 hours - save the file now
  const res = await fetch(cur.ttf_url);
  if (!res.ok) throw new Error(`Could not download the font (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(o.fontsFolder, { recursive: true });
  const base = safeName(o.name || cur.name);
  let file = path.join(o.fontsFolder, `${base}.ttf`);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(o.fontsFolder, `${base} ${i}.ttf`);
  fs.writeFileSync(file, buf);
  // keep a note of how it was made next to the font (no key in it)
  fs.writeFileSync(file.replace(/\.ttf$/i, '.json'), JSON.stringify({ source: 'MixFont', id: cur.id, prompt: o.prompt || null, imageUrl: o.imageUrl || null, glyphSet: glyph_set, made: new Date().toISOString(), license: 'MixFont: unique, licensed for commercial use' }, null, 2));
  return { file, id: cur.id, name: path.basename(file, '.ttf') };
}

module.exports = { setKey, hasKey, generate, API };

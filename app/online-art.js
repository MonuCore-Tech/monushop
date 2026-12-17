'use strict';
// Online art: the free MonuClip stencil collection (github.com/MonuCore-Tech/monuclip-art, CC0).
// Reads the public catalog and fetches previews and designs ONE AT A TIME, only when the user asks.
// Nothing about the user or their work is sent. Runs in the main process (the window's security
// policy keeps it off the internet).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASES = process.env.MONUSHOP_ART_BASE ? [process.env.MONUSHOP_ART_BASE] : [ // MONUSHOP_ART_BASE: a test or shop mirror
  'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/',
  'https://raw.githubusercontent.com/MonuCore-Tech/monuclip-art/main/',
];
const UA = { 'User-Agent': 'MonuDraft' };

async function fetchBuf(url, ms = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: UA, signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}
async function fromAnyBase(rel) {
  let last;
  for (const b of BASES) { try { return await fetchBuf(b + rel); } catch (e) { last = e; } }
  throw new Error(`Could not reach the online art library (${last && last.message}).`);
}

/** The catalog: online when possible, else the last copy kept on this computer. */
async function catalog(cacheDir) {
  const cacheFile = path.join(cacheDir, 'art-catalog.json');
  try {
    const buf = await fromAnyBase('catalog.json');
    const cat = JSON.parse(buf.toString('utf8'));
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, buf);
    return { catalog: cat, fromCache: false };
  } catch (e) {
    if (fs.existsSync(cacheFile)) return { catalog: JSON.parse(fs.readFileSync(cacheFile, 'utf8')), fromCache: true, error: e.message };
    throw e;
  }
}

/** A preview picture, kept on this computer after the first look. Returns its local path. */
async function thumb(cacheDir, item) {
  if (!item || !item.thumb) return null;
  const file = path.join(cacheDir, 'art-thumbs', `${item.id}.webp`);
  if (fs.existsSync(file)) return file;
  const buf = await fromAnyBase(item.thumb);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return file;
}

const safe = (s) => String(s || 'Other').replace(/[^\w -]+/g, '').trim() || 'Other';

/** Download one design into the library folder (checked against its SHA-256). Returns its path. */
async function getDesign(libraryFolder, item) {
  const file = path.join(libraryFolder, 'online', safe(item.folder || item.category), `${item.id}.svg`);
  if (fs.existsSync(file)) return file;
  const buf = await fromAnyBase(item.svg);
  if (item.sha256 && crypto.createHash('sha256').update(buf).digest('hex') !== item.sha256) throw new Error(`${item.id} did not download cleanly - try again.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return file;
}

function localPath(libraryFolder, item) { return path.join(libraryFolder, 'online', safe(item.folder || item.category), `${item.id}.svg`); }

module.exports = { catalog, thumb, getDesign, localPath, BASES };

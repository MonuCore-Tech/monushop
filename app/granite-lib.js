'use strict';
// Granite fills from the free online library (MonuClip granites, CC0): the list (index.json) and the pictures,
// downloaded into the user folder (<user folder>/granites/<id>/ with a granite.json in the fill spec) only when
// asked or when a granite is first picked. Every picture is checked against its SHA-256 before it is kept.
// Runs in the main process (the window's security policy keeps it off the internet). Nothing about the user
// or their work is sent.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_URL = 'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/granites/index.json';
const MIRRORS = { [DEFAULT_URL]: ['https://raw.githubusercontent.com/MonuCore-Tech/monuclip-art/main/granites/index.json'] };
const UA = { 'User-Agent': 'MonuDraft' };

/** Where the list comes from: MONUSHOP_GRANITE_URL (tests, a shop mirror), else settings.graniteUrl, else the public library. */
function indexUrl(settings = {}) { return process.env.MONUSHOP_GRANITE_URL || settings.graniteUrl || DEFAULT_URL; }

async function fetchBuf(url, ms = 60000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: UA, signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}
const safeId = (s) => String(s || '').replace(/[^\w-]+/g, '').slice(0, 80);
const baseOf = (url, idx) => (idx && idx.base) || url.replace(/granites\/index\.json(\?.*)?$/, '');

/** The granite list: online when possible (kept in <dir>/index.json), else the last copy on this computer. */
async function readIndex(dir, url) {
  const cache = path.join(dir, 'index.json');
  let last;
  for (const u of [url, ...(MIRRORS[url] || [])]) {
    try {
      const buf = await fetchBuf(u, 20000);
      const idx = JSON.parse(buf.toString('utf8'));
      if (!Array.isArray(idx.items)) throw new Error('not a granite list');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(cache, buf);
      return { ...idx, base: baseOf(url, idx), fromCache: false };
    } catch (e) { last = e; }
  }
  if (fs.existsSync(cache)) { const idx = JSON.parse(fs.readFileSync(cache, 'utf8')); return { ...idx, base: baseOf(url, idx), fromCache: true, error: last && last.message }; }
  throw new Error(`Could not reach the online granite library (${last && last.message}).`);
}

function filesOf(item) {
  const out = [];
  for (const [slot, f] of Object.entries(item.finishes || {})) if (f && f.file) out.push({ slot, ...f });
  for (const [k, f] of Object.entries(item.pitching || {})) if (f && f.file) out.push({ slot: `pitch-${k}`, ...f });
  return out;
}
function isDownloaded(dir, item) {
  const g = path.join(dir, safeId(item.id));
  // A file whose size no longer matches the list was updated online, so the granite counts as not downloaded
  // and Get granites fetches the new pictures (getGranite then re-checks each file by SHA-256).
  return fs.existsSync(path.join(g, 'granite.json')) && filesOf(item).every((f) => {
    const p = path.join(g, path.basename(f.file));
    return fs.existsSync(p) && (!f.bytes || fs.statSync(p).size === f.bytes);
  });
}

/**
 * Download one granite into <dir>/<id>/ (pictures checked against SHA-256, then granite.json written last, so a
 * half-finished download never shows as a granite). onFile(doneFiles, totalFiles) reports progress.
 */
async function getGranite(dir, idx, item, onFile = () => {}) {
  const id = safeId(item.id);
  if (!id) throw new Error('A granite in the list has no name.');
  const g = path.join(dir, id);
  fs.mkdirSync(g, { recursive: true });
  const files = filesOf(item);
  let done = 0;
  await Promise.all(files.map(async (f) => {
    const name = path.basename(f.file);
    const out = path.join(g, name);
    const ok = (buf) => !f.sha256 || crypto.createHash('sha256').update(buf).digest('hex') === f.sha256;
    if (!(fs.existsSync(out) && ok(fs.readFileSync(out)))) {
      const buf = await fetchBuf(new URL(f.file, idx.base).href);
      if (!ok(buf)) throw new Error(`${item.name || id}: ${name} did not download cleanly (its SHA-256 check failed) - try again.`);
      fs.writeFileSync(out + '.part', buf);
      fs.renameSync(out + '.part', out);
    }
    onFile(++done, files.length);
  }));
  const spec = { name: item.name || id, tileInches: item.tileInches, finishes: {}, source: 'online' };
  for (const [slot, f] of Object.entries(item.finishes || {})) if (f && f.file) spec.finishes[slot] = path.basename(f.file);
  for (const [k, f] of Object.entries(item.pitching || {})) if (f && f.file) { spec.pitching = spec.pitching || {}; spec.pitching[k] = { file: path.basename(f.file), inches: f.inches }; }
  fs.writeFileSync(path.join(g, 'granite.json'), JSON.stringify(spec, null, 2));
  return g;
}

/** Download every granite not on this computer yet. onProgress({ done, total, name, failed }). */
async function getAll(dir, idx, onProgress = () => {}) {
  const want = idx.items.filter((it) => !isDownloaded(dir, it));
  const total = idx.items.length;
  let done = total - want.length;
  const failed = [];
  onProgress({ done, total, name: null, failed });
  for (const it of want) {
    onProgress({ done, total, name: it.name, failed });
    try { await getGranite(dir, idx, it); } catch (e) { failed.push(e.message); }
    done++;
    onProgress({ done, total, name: it.name, failed });
  }
  return { total, failed };
}

module.exports = { DEFAULT_URL, indexUrl, readIndex, getGranite, getAll, isDownloaded, filesOf };

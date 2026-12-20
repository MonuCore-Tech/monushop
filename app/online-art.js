'use strict';
// Online art: the free MonuClip stencil collection (github.com/MonuCore-Tech/monuclip-art, CC0).
// Reads the public catalog and fetches previews and designs ONE AT A TIME, only when the user asks.
// Nothing about the user or their work is sent. Runs in the main process (the window's security
// policy keeps it off the internet).
//
// Refresh / repaired files: the list is read from the CC0 repo pinned to its current commit, so a
// CDN copy of "@main" (kept up to 12 h) can never hide a repair or a new design. Each preview is
// kept under the design's SHA-256, and a design already on this computer is checked against the
// SHA-256 in the list: when the CC0 repo has a repaired file, the old copy is replaced (a copy of
// the old one is kept beside it). Designs already placed in a job are part of that job and are
// never touched here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'MonuCore-Tech/monuclip-art'; // the approved CC0-1.0 art route; nothing else is read
const CC0 = 'CC0-1.0';
const CDN = `https://cdn.jsdelivr.net/gh/${REPO}@`;
const RAW = `https://raw.githubusercontent.com/${REPO}/`;
const HEAD_API = `https://api.github.com/repos/${REPO}/commits/main`;
const MIRROR = process.env.MONUSHOP_ART_BASE || null; // a test or shop mirror of the same CC0 repo
const BASES = MIRROR ? [MIRROR] : [`${CDN}main/`, `${RAW}main/`];
const UA = { 'User-Agent': 'MonuDraft' };
const SHA_RE = /^[0-9a-f]{40}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function fetchBuf(url, ms = 20000, headers = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { ...UA, ...headers }, signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}

/** The current commit of the CC0 repo's main branch, or null when it cannot be read. */
async function headCommit() {
  if (MIRROR) return null;
  try {
    const sha = (await fetchBuf(HEAD_API, 8000, { Accept: 'application/vnd.github.sha' })).toString('utf8').trim().toLowerCase();
    return SHA_RE.test(sha) ? sha : null;
  } catch (e) { return null; }
}

/** Where to read from, freshest first: the pinned commit, then the raw branch, then the CDN branch. */
function basesFor(commit) {
  if (MIRROR) return [MIRROR];
  const list = [];
  if (commit) list.push(`${CDN}${commit}/`, `${RAW}${commit}/`);
  list.push(`${RAW}main/`, `${CDN}main/`);
  return list;
}

async function fromBases(bases, rel) {
  let last;
  for (const b of bases) { try { return await fetchBuf(b + rel); } catch (e) { last = e; } }
  throw new Error(`Could not reach the online art library (${last && last.message}).`);
}
async function fromAnyBase(rel) { return fromBases(basesFor(await headCommit()), rel); }

/** A path inside the CC0 repo (no other host, no ".."). */
function repoPath(rel, prefix) {
  const s = String(rel || '');
  return !!s && s.startsWith(prefix) && !s.includes('..') && !s.includes('\\') && !/^[a-z]+:/i.test(s) && !s.startsWith('/');
}

/**
 * Keep only what the CC0 catalog itself lists as usable: unique ids, files inside the repo.
 * The catalog's own license label is kept exactly as published (never relabeled).
 */
function eligible(cat, heldIds) {
  const items = Array.isArray(cat && cat.items) ? cat.items : [];
  const held = new Set(heldIds || []);
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!it || typeof it.id !== 'string' || !it.id || seen.has(it.id)) continue;
    if (held.has(it.id)) continue;
    if (!repoPath(it.svg, 'svg/') || (it.thumb && !repoPath(it.thumb, 'thumb/'))) continue;
    if (it.sha256 && !HASH_RE.test(String(it.sha256))) continue;
    seen.add(it.id);
    out.push(it);
  }
  return out;
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } }
function writeAtomic(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

/** The catalog: online when possible, else the last copy kept on this computer. */
async function catalog(cacheDir) {
  const cacheFile = path.join(cacheDir, 'art-catalog.json');
  const stateFile = path.join(cacheDir, 'art-catalog-state.json');
  const commit = await headCommit();
  const bases = basesFor(commit);
  try {
    const buf = await fromBases(bases, 'catalog.json');
    const cat = JSON.parse(buf.toString('utf8'));
    if (cat && cat.license && cat.license !== CC0) throw new Error(`The online art list is not marked ${CC0} (${cat.license}); not used.`);
    // held-back designs (QC holds, hidden) are not in catalog.json; if a list ever names one, drop it
    let heldIds = [];
    try {
      const held = JSON.parse((await fromBases(bases, 'held.json')).toString('utf8'));
      heldIds = (Array.isArray(held) ? held : (held && held.items) || []).map((h) => (typeof h === 'string' ? h : h && h.id)).filter(Boolean);
    } catch (e) { heldIds = []; }
    const items = eligible(cat, heldIds);
    const view = { ...cat, items };
    fs.mkdirSync(cacheDir, { recursive: true });
    writeAtomic(cacheFile, buf);
    writeAtomic(stateFile, JSON.stringify({ heldIds, commit: commit || null, sha256: sha256(buf), license: cat && cat.license, count: items.length, checkedAt: new Date().toISOString() }));
    return { catalog: view, fromCache: false, commit: commit || null, license: cat && cat.license };
  } catch (e) {
    if (fs.existsSync(cacheFile)) {
      const cat = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      const st = readJson(stateFile) || {};
      return { catalog: { ...cat, items: eligible(cat, st.heldIds || []) }, fromCache: true, error: e.message, commit: st.commit || null, license: cat && cat.license };
    }
    throw e;
  }
}

const safeId = (s) => String(s || '').replace(/[^\w.-]+/g, '_') || 'design';

/** A preview picture, kept on this computer per design version. Returns its local path. */
async function thumb(cacheDir, item) {
  if (!item || !item.thumb) return null;
  if (!repoPath(item.thumb, 'thumb/')) return null;
  const dir = path.join(cacheDir, 'art-thumbs');
  const ver = item.sha256 && HASH_RE.test(item.sha256) ? item.sha256.slice(0, 16) : null;
  const file = path.join(dir, ver ? `${safeId(item.id)}-${ver}.webp` : `${safeId(item.id)}.webp`);
  if (fs.existsSync(file)) return file;
  // older copies (<id>.webp, no version) are left as they are; the versioned copy is fetched once
  const buf = await fromAnyBase(item.thumb);
  writeAtomic(file, buf);
  return file;
}

const safe = (s) => String(s || 'Other').replace(/[^\w -]+/g, '').trim() || 'Other';

/** Download one design into the library folder (checked against its SHA-256). Returns its path.
 *  A copy already there is kept while it matches the list; a repaired design replaces it. */
async function getDesign(libraryFolder, item) {
  const file = localPath(libraryFolder, item);
  if (!repoPath(item && item.svg, 'svg/')) throw new Error(`${item && item.id} is not in the free art collection.`);
  const want = item.sha256 && HASH_RE.test(item.sha256) ? item.sha256 : null;
  if (fs.existsSync(file)) {
    if (!want) return file; // older lists without a hash: keep what is there
    const have = sha256(fs.readFileSync(file));
    if (have === want) return file;
    // repaired online: fetch the new file first, keep the old copy, then replace
    const buf = await fromAnyBase(item.svg);
    if (sha256(buf) !== want) throw new Error(`${item.id} did not download cleanly - try again.`);
    const keep = path.join(path.dirname(file), '.previous', `${item.id}.${have.slice(0, 12)}.svg`);
    fs.mkdirSync(path.dirname(keep), { recursive: true });
    if (!fs.existsSync(keep)) fs.copyFileSync(file, keep);
    writeAtomic(file, buf);
    return file;
  }
  const buf = await fromAnyBase(item.svg);
  if (want && sha256(buf) !== want) throw new Error(`${item.id} did not download cleanly - try again.`);
  writeAtomic(file, buf);
  return file;
}

function localPath(libraryFolder, item) { return path.join(libraryFolder, 'online', safe(item.folder || item.category), `${item.id}.svg`); }

module.exports = { catalog, thumb, getDesign, localPath, eligible, basesFor, BASES, REPO, CC0 };

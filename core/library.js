'use strict';
// The design library = MonuClip. Reads the MonuClip stencil SVGs (and the starter set's DXFs) from a
// folder the shop chooses, with names, numbers and subjects from the artworks / artwork_variants row
// export and the WebP previews for the picker. MonuClip's PNGs are laser/tonal art: not cuttable, left out.
//
// Built so the library can later read straight from MonuClip's storage: everything goes through a
// "source" with list() / readArt(item) / previewPath(item). LocalFolderSource is the only one today;
// a storage source would implement the same three calls (no keys live in this program).
const fs = require('fs');
const path = require('path');

const ART_EXT = /\.(svg|dxf)$/i;
const PREVIEW_EXT = /\.(webp|png|jpe?g)$/i;

function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// ---- row export (artworks / artwork_variants): JSON array, {rows:[...]}, or CSV with a header ----
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map((h) => h.trim());
  return rows.filter((r) => r.length > 1 || (r[0] || '').trim()).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
function readRows(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.json$/i.test(file)) {
    const d = JSON.parse(text);
    if (Array.isArray(d)) return d;
    for (const k of ['rows', 'data', 'artworks', 'artwork_variants', 'records']) if (Array.isArray(d[k])) return d[k];
    return [];
  }
  return parseCsv(text);
}
const pick = (row, keys) => { for (const k of keys) if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim(); return null; };
const stem = (p) => path.basename(String(p)).replace(/\.[^.]+$/, '').toLowerCase();

class LocalFolderSource {
  constructor(root) { this.root = root; this.kind = 'local'; }
  exists() { return !!this.root && fs.existsSync(this.root); }
  list() {
    const files = walk(this.root);
    const art = files.filter((f) => ART_EXT.test(f));
    const previews = files.filter((f) => PREVIEW_EXT.test(f) && /preview|webp/i.test(f));
    const rowFiles = files.filter((f) => /\.(json|csv)$/i.test(f) && /artwork|variant|rows|export/i.test(path.basename(f)));
    const rows = [];
    for (const f of rowFiles) { try { rows.push(...readRows(f)); } catch (e) { /* reported by index() */ } }
    return { art, previews, rows, rowFiles };
  }
  readArt(item) { return fs.readFileSync(item.file, /\.svg$/i.test(item.file) ? 'utf8' : 'utf8'); }
  previewPath(item) { return item.preview || null; }
}

// MonuClip's own index (metadata/index.csv): one row per design with its local SVG / DXF / preview paths
function indexFromMetadata(source) {
  const file = path.join(source.root, 'metadata', 'index.csv');
  if (!fs.existsSync(file)) return null;
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  const abs = (p) => (p ? path.join(source.root, p) : null);
  const warnings = [];
  const items = [];
  for (const r of rows) {
    const svg = abs(r.local_svg_path), dxf = abs(r.local_dxf_path);
    const art = svg && fs.existsSync(svg) ? svg : dxf && fs.existsSync(dxf) ? dxf : null;
    if (!art) { warnings.push(`${r.code}: no art file on disk`); continue; }
    const preview = abs(r.local_preview_path);
    items.push({
      id: r.code, number: r.code || '', name: r.name || r.code, subject: r.subject || '',
      file: art, format: path.extname(art).slice(1).toLowerCase(), dxf: dxf && fs.existsSync(dxf) ? dxf : null,
      preview: preview && fs.existsSync(preview) ? preview : null, hidden: String(r.hidden).toLowerCase() === 'true', row: true,
    });
  }
  return { items, missing: false, rows: rows.length, warnings, source: 'metadata/index.csv' };
}

// Build the searchable index: [{ id, number, name, subject, file, format, preview, hidden }]
function buildIndex(source) {
  if (!source.exists()) return { items: [], missing: true, rows: 0, warnings: [`Library folder not found: ${source.root}`] };
  const meta = indexFromMetadata(source);
  if (meta) return meta;
  const { art, previews, rows } = source.list();
  const warnings = [];
  const byStem = new Map();
  for (const r of rows) {
    const keys = [pick(r, ['svg_path', 'file_path', 'storage_path', 'path', 'file', 'filename', 'svg']), pick(r, ['number', 'art_number', 'design_number', 'code', 'sku']), pick(r, ['slug'])].filter(Boolean);
    for (const k of keys) byStem.set(stem(k), r);
  }
  const prevByStem = new Map(previews.map((p) => [stem(p), p]));
  const items = art.map((file, i) => {
    const s = stem(file);
    const row = byStem.get(s) || byStem.get(s.replace(/[-_ ](svg|stencil|cut)$/i, '')) || null;
    const numMatch = /(\d{2,})/.exec(path.basename(file));
    const number = (row && pick(row, ['number', 'art_number', 'design_number', 'code', 'sku'])) || (numMatch ? numMatch[1] : '');
    const name = (row && pick(row, ['name', 'title', 'display_name'])) || path.basename(file).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    const subjectRaw = (row && pick(row, ['subject', 'category', 'subjects', 'tags', 'collection'])) || path.relative(source.root, path.dirname(file)).split(path.sep).filter((x) => x && !/^monuclip-svg$/i.test(x)).join(' / ');
    const preview = prevByStem.get(s) || (row && pick(row, ['preview_path', 'preview', 'thumbnail']) && prevByStem.get(stem(pick(row, ['preview_path', 'preview', 'thumbnail'])))) || prevByStem.get(String(number).toLowerCase()) || null;
    return { id: (row && pick(row, ['id', 'uuid'])) || `local-${i}`, number: String(number || ''), name, subject: subjectRaw || '', file, format: path.extname(file).slice(1).toLowerCase(), preview, row: !!row };
  });
  if (rows.length && !items.some((x) => x.row)) warnings.push('The row export did not match any art file by name or number.');
  return { items, missing: false, rows: rows.length, warnings };
}

// MonuShop's search order: exact number or name first, then names containing it, then subjects containing it
function search(index, query, opts = {}) {
  const q = String(query || '').trim().toLowerCase();
  const pool = opts.includeHidden ? index.items : index.items.filter((it) => !it.hidden);
  if (!q) return pool.slice();
  const exact = [], named = [], subject = [];
  for (const it of pool) {
    const n = it.name.toLowerCase();
    const num = it.number.toLowerCase();
    // "1354" finds SB-MN-1354; "001" finds SB-MN-001
    if (num === q || num.endsWith('-' + q) || n === q || stem(it.file) === q) exact.push(it);
    else if (n.includes(q) || num.includes(q)) named.push(it);
    else if (it.subject.toLowerCase().includes(q)) subject.push(it);
  }
  return [...exact, ...named, ...subject];
}

// pages of 12 previews, like MonuShop's picker
function page(results, n, perPage = 12) {
  const pages = Math.max(1, Math.ceil(results.length / perPage));
  const p = Math.max(1, Math.min(pages, n));
  return { page: p, pages, items: results.slice((p - 1) * perPage, p * perPage) };
}

// Browse by folder: the online collection's folder (Religious, Floral...), or a local design's subject
function folderOf(it) {
  const f = it.folder || it.subject || it.category || '';
  return String(f).trim() || 'Other';
}
function folders(items) {
  const counts = new Map();
  for (const it of items) { const f = folderOf(it); counts.set(f, (counts.get(f) || 0) + 1); }
  return [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
}
function inFolder(items, folder) { return folder ? items.filter((it) => folderOf(it) === folder) : items.slice(); }

module.exports = { LocalFolderSource, buildIndex, search, page, parseCsv, folders, inFolder, folderOf };

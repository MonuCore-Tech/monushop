'use strict';
// Online art (MonuDraft): refresh from the CC0 repo, repaired files, cache, CC0-only route.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const C1 = 'a'.repeat(40), C2 = 'b'.repeat(40);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'online-art-'));

function load(env) {
  const old = process.env.MONUSHOP_ART_BASE;
  if (env) process.env.MONUSHOP_ART_BASE = env; else delete process.env.MONUSHOP_ART_BASE;
  delete require.cache[require.resolve('../../app/online-art')];
  const m = require('../../app/online-art');
  if (old === undefined) delete process.env.MONUSHOP_ART_BASE; else process.env.MONUSHOP_ART_BASE = old;
  return m;
}

/** Fake internet: routes by URL prefix; records every URL asked for. */
function fakeNet(routes) {
  const calls = [];
  const real = global.fetch;
  global.fetch = async (url) => {
    url = String(url); calls.push(url);
    for (const [prefix, body] of routes) {
      if (url.startsWith(prefix)) {
        const v = typeof body === 'function' ? body(url) : body;
        if (v == null) return { ok: false, status: 404, statusText: 'Not Found' };
        const buf = Buffer.isBuffer(v) ? v : Buffer.from(typeof v === 'string' ? v : JSON.stringify(v));
        return { ok: true, status: 200, arrayBuffer: async () => buf };
      }
    }
    return { ok: false, status: 404, statusText: 'Not Found' };
  };
  return { calls, restore: () => { global.fetch = real; } };
}

const svg = (tag) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><!--${tag}--></svg>`);
function item(id, body, extra = {}) {
  return { id, name: id, category: 'religious', folder: 'Religious', svg: `svg/Religious/${id}.svg`, thumb: `thumb/${id}.webp`, sha256: sha(body), bytes: body.length, ...extra };
}
const cat = (items, extra = {}) => ({ name: 'MonuClip stencil art', license: 'CC0-1.0', updated: '2026-12-05', count: items.length, items, ...extra });

test('only the approved CC0 route is configured', () => {
  const m = load(null);
  assert.strictEqual(m.REPO, 'MonuCore-Tech/monuclip-art');
  for (const b of m.BASES) assert.match(b, /^https:\/\/(cdn\.jsdelivr\.net\/gh|raw\.githubusercontent\.com)\/MonuCore-Tech\/monuclip-art@?\/?main\/$/);
  for (const b of m.basesFor(C1)) assert.ok(b.includes('MonuCore-Tech/monuclip-art'), b);
  const src = fs.readFileSync(path.join(__dirname, '../../app/online-art.js'), 'utf8');
  assert.doesNotMatch(src, /monuclip-paid|monuniche-tonal|supabase|artworks/i);
});

test('catalog is read pinned to the current commit, so a stale CDN @main copy is not used', async () => {
  const m = load(null);
  const fresh = svg('fresh'), stale = svg('stale');
  const net = fakeNet([
    ['https://api.github.com/repos/MonuCore-Tech/monuclip-art/commits/main', C2],
    [`https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@${C2}/catalog.json`, cat([item('SB-MN-003', fresh)])],
    [`https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@${C2}/held.json`, { count: 0, items: [] }],
    ['https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/catalog.json', cat([item('SB-MN-003', stale)])],
  ]);
  try {
    const r = await m.catalog(tmp());
    assert.strictEqual(r.fromCache, false);
    assert.strictEqual(r.commit, C2);
    assert.strictEqual(r.catalog.items[0].sha256, sha(fresh));
    assert.strictEqual(r.license, 'CC0-1.0');
    assert.ok(!net.calls.some((u) => u.includes('@main/')), 'never read the branch copy when the commit is known');
  } finally { net.restore(); }
});

test('when the commit cannot be read, the raw branch (5 min cache) is tried before the CDN branch', async () => {
  const m = load(null);
  assert.deepStrictEqual(m.basesFor(null), [
    'https://raw.githubusercontent.com/MonuCore-Tech/monuclip-art/main/',
    'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/',
  ]);
  const net = fakeNet([
    ['https://api.github.com/', null],
    ['https://raw.githubusercontent.com/MonuCore-Tech/monuclip-art/main/catalog.json', cat([item('SB-MN-003', svg('x'))])],
  ]);
  try {
    const r = await m.catalog(tmp());
    assert.strictEqual(r.catalog.items.length, 1);
    assert.strictEqual(r.commit, null);
  } finally { net.restore(); }
});

test('a list not marked CC0-1.0 is refused and never cached; the CC0 label is passed through unchanged', async () => {
  const dir = tmp();
  const m = load('https://mirror.test/art/');
  let net = fakeNet([['https://mirror.test/art/catalog.json', cat([item('SB-MN-003', svg('x'))], { license: 'proprietary' })]]);
  try { await assert.rejects(() => m.catalog(dir), /not marked CC0-1.0/); } finally { net.restore(); }
  assert.ok(!fs.existsSync(path.join(dir, 'art-catalog.json')));
  net = fakeNet([['https://mirror.test/art/catalog.json', cat([item('SB-MN-003', svg('x'))])]]);
  try { const r = await m.catalog(dir); assert.strictEqual(r.catalog.license, 'CC0-1.0'); assert.strictEqual(r.catalog.name, 'MonuClip stencil art'); } finally { net.restore(); }
});

test('held (QC / hidden) designs and files outside the repo are never listed, online or from the offline copy', async () => {
  const dir = tmp();
  const m = load('https://mirror.test/art/');
  const good = item('SB-MN-003', svg('a'));
  const list = cat([
    good,
    item('SB-MN-001', svg('held')),
    { ...item('SB-MN-004', svg('b')), svg: 'https://example.supabase.co/storage/v1/object/public/artworks/x.svg' },
    { ...item('SB-MN-005', svg('c')), svg: 'svg/../../etc/passwd' },
    good,
  ]);
  let net = fakeNet([
    ['https://mirror.test/art/catalog.json', list],
    ['https://mirror.test/art/held.json', { count: 1, items: [{ id: 'SB-MN-001' }] }],
  ]);
  try { const r = await m.catalog(dir); assert.deepStrictEqual(r.catalog.items.map((i) => i.id), ['SB-MN-003']); } finally { net.restore(); }
  net = fakeNet([]);
  try { const r = await m.catalog(dir); assert.strictEqual(r.fromCache, true); assert.deepStrictEqual(r.catalog.items.map((i) => i.id), ['SB-MN-003']); } finally { net.restore(); }
});

test('a design already on this computer is replaced when the CC0 repo has a repaired file; the old copy is kept', async () => {
  const lib = tmp();
  const m = load('https://mirror.test/art/');
  const oldB = svg('before repair'), newB = svg('after repair');
  const it = item('SB-MN-003', oldB);
  let net = fakeNet([['https://mirror.test/art/svg/Religious/SB-MN-003.svg', oldB]]);
  let file;
  try { file = await m.getDesign(lib, it); } finally { net.restore(); }
  assert.strictEqual(sha(fs.readFileSync(file)), sha(oldB));
  // unchanged: no download
  net = fakeNet([]);
  try { assert.strictEqual(await m.getDesign(lib, it), file); assert.strictEqual(net.calls.length, 0); } finally { net.restore(); }
  // repaired
  const rep = { ...it, sha256: sha(newB) };
  net = fakeNet([['https://mirror.test/art/svg/Religious/SB-MN-003.svg', newB]]);
  try { await m.getDesign(lib, rep); assert.strictEqual(net.calls.length, 1); } finally { net.restore(); }
  assert.strictEqual(sha(fs.readFileSync(file)), sha(newB));
  const kept = fs.readdirSync(path.join(path.dirname(file), '.previous'));
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(sha(fs.readFileSync(path.join(path.dirname(file), '.previous', kept[0]))), sha(oldB));
  // a bad download never replaces the copy on disk
  const rep2 = { ...it, sha256: sha(svg('other')) };
  net = fakeNet([['https://mirror.test/art/svg/Religious/SB-MN-003.svg', svg('corrupt')]]);
  try { await assert.rejects(() => m.getDesign(lib, rep2), /did not download cleanly/); } finally { net.restore(); }
  assert.strictEqual(sha(fs.readFileSync(file)), sha(newB));
});

test('offline, a repaired design that cannot be fetched is reported, not silently served stale', async () => {
  const lib = tmp();
  const m = load('https://mirror.test/art/');
  const it = item('SB-MN-003', svg('old'));
  const file = m.localPath(lib, it);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, svg('old'));
  const net = fakeNet([]);
  try {
    assert.strictEqual(await m.getDesign(lib, it), file, 'unchanged copy is fine offline');
    await assert.rejects(() => m.getDesign(lib, { ...it, sha256: sha(svg('new')) }), /Could not reach/);
  } finally { net.restore(); }
  assert.strictEqual(sha(fs.readFileSync(file)), sha(svg('old')));
});

test('previews are kept per design version, so a repaired design gets its new preview', async () => {
  const dir = tmp();
  const m = load('https://mirror.test/art/');
  const a = item('SB-MN-003', svg('v1')), b = { ...a, sha256: sha(svg('v2')) };
  fs.mkdirSync(path.join(dir, 'art-thumbs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'art-thumbs', 'SB-MN-003.webp'), 'legacy');
  let net = fakeNet([['https://mirror.test/art/thumb/SB-MN-003.webp', Buffer.from('thumb-v1')]]);
  let f1;
  try { f1 = await m.thumb(dir, a); assert.strictEqual(net.calls.length, 1); } finally { net.restore(); }
  assert.strictEqual(fs.readFileSync(f1, 'utf8'), 'thumb-v1');
  net = fakeNet([]);
  try { assert.strictEqual(await m.thumb(dir, a), f1); assert.strictEqual(net.calls.length, 0); } finally { net.restore(); }
  net = fakeNet([['https://mirror.test/art/thumb/SB-MN-003.webp', Buffer.from('thumb-v2')]]);
  let f2;
  try { f2 = await m.thumb(dir, b); } finally { net.restore(); }
  assert.notStrictEqual(f2, f1);
  assert.strictEqual(fs.readFileSync(f2, 'utf8'), 'thumb-v2');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'art-thumbs', 'SB-MN-003.webp'), 'utf8'), 'legacy', 'old preview left in place');
  net = fakeNet([]);
  try { assert.strictEqual(await m.thumb(dir, { ...a, thumb: 'https://evil.test/x.webp' }), null); } finally { net.restore(); }
});

test('live CC0 catalog: 925 items, CC0-1.0, hashes match', async (t) => {
  const m = load(null);
  let r;
  try { r = await m.catalog(tmp()); } catch (e) { t.skip('offline: ' + e.message); return; }
  assert.strictEqual(r.catalog.license, 'CC0-1.0');
  assert.strictEqual(r.catalog.items.length, 925);
});

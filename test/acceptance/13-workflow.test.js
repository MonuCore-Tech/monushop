'use strict';
// The shop's own workflow asks (gap list items 23-31): smaller date lines in one block, one-step die panel,
// rounded panels, the frost face picked after a panel build, vases at the stone's vase size, Mirror from a
// picked object, a shop default font, Revision, and the online art gallery browsed by folder.
const { test } = require('node:test');
const path = require('path');
const { assert, near, core, FIX, tmpDir } = require('./helpers');
const { Doc, geom: G, commands: CMD, text: T } = core;
const SB = core.tools.shapeBuilder;
const P = core.tools.panels;
const L = core.tools.lettering;
const A = core.tools.art;
const LY = core.tools.layout;
const S = core.stone;

test('G-23 Lettering: dates a quarter inch smaller than the name, in one block', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH\nMAY 2, 1940\nJAN 5, 2020', capHeight: 1, x: 0, y: 10 });
  L.setLetterHeight(d, [t.id], 1.5, 'H', { smallerBelow: 0.25 });
  const o = d.get(t.id);
  near(T.measureLineCap(o, 0), 1.5, 1e-6, 'line 1 measures 1.5');
  near(T.measureLineCap(o, 1), 1.25, 1e-6, 'line 2 measures 1.25');
  near(T.measureLineCap(o, 2), 1.25, 1e-6, 'line 3 measures 1.25');
  // each line's gap comes from its own height (half its capital, as for a single-height block)
  const lines = T.layout(o).lines;
  near(lines[0].baseline - lines[1].baseline, 1.5 * lines[1].cap, 1e-9, 'line 2 spaced by its own height');
  assert.ok(lines[1].cap < lines[0].cap, 'line 2 drawn smaller');
  // a new height keeps the dates a quarter inch smaller
  L.setLetterHeight(d, [t.id], 2);
  near(T.measureLineCap(d.get(t.id), 0), 2, 1e-6); near(T.measureLineCap(d.get(t.id), 2), 1.75, 1e-6, 'still 1/4 smaller');
  // splitting the block for a panel keeps each line's height
  P.buildPanel(d, [t.id], { style: 'Single Line' });
  const texts = d.objects.filter((x) => x.type === 'text').sort((a, b) => b.y - a.y);
  assert.equal(texts.length, 3);
  near(T.measureCap(texts[0]), 2, 1e-6); near(T.measureCap(texts[1]), 1.75, 1e-6); near(T.measureCap(texts[2]), 1.75, 1e-6);
  // saved and re-opened
  const back = Doc.parse(d.serialize());
  assert.equal(back.serialize(), d.serialize());
});

test('G-24 Die Panel: one step makes the frost face 2 in inside the die and its 0.09 band, rebuilt with the stone', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  const res = P.diePanel(d, [d.die('1').id], { inset: 2 });
  const face = d.get(res.faceId), band = d.get(res.bandId);
  assert.equal(face.finish, 'Frost'); assert.equal(band.finish, 'Black');
  const fb = G.bbox(face.path), bb = G.bbox(band.path);
  near(fb.w, 32, 1e-6, 'face width'); near(fb.h, 16, 1e-6, 'face height');
  near(bb.w, 32.18, 1e-4, 'band outer width'); near(bb.h, 16.18, 1e-3, 'band outer height');
  assert.equal(String(face.stoneId), '1'); assert.equal(String(band.stoneId), '1');
  near(G.topAt(face.path, 0), G.topAt(d.die('1').path, 0) - 2, 0.002, 'follows the serp top 2 in down');
  // a Stone Builder re-run rebuilds it on the new die
  SB.buildStone(d, { ...SB.recipeOf(d, '1'), dieLength: 40 }, { mode: 'replace', stoneId: '1' });
  const faces = d.objects.filter((o) => o.part === 'panel-fill' && o.recipe && o.recipe.dieInset != null);
  assert.equal(faces.length, 1, 'one face after the rebuild');
  near(G.bbox(faces[0].path).w, 36, 1e-6, 'face 2 in inside the 40 in die');
  // picking it again with another inset replaces it
  P.diePanel(d, [d.die('1').id], { inset: 3 });
  assert.equal(d.objects.filter((o) => o.part === 'panel-fill' && o.recipe && o.recipe.dieInset != null).length, 1, 'replaced, not stacked');
});

test('G-25 Panels: rounded corners at radius 1 (outward curves), band 0.09 outside the frost face', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SIMPSON', capHeight: 2, x: 0, y: 0 });
  const res = P.buildPanel(d, [t.id], { style: 'Single Line', rounded: true, roundRadius: 1 });
  const face = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-fill');
  const ring = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-hardline');
  const fb = G.bbox(face.path);
  const cx = fb.x0 + 1, cy = fb.y1 - 1, k = Math.SQRT1_2; // the top-left corner's arc centre
  assert.ok(G.pointInPath(face.path, cx - 0.995 * k, cy + 0.995 * k), 'face reaches radius 1 at 45 degrees');
  assert.ok(!G.pointInPath(face.path, cx - 1.005 * k, cy + 1.005 * k), 'and no further: the corner is round');
  assert.ok(G.pointInPath(ring.path, cx - 1.045 * k, cy + 1.045 * k), 'the band runs round the corner');
  assert.ok(!G.pointInPath(ring.path, cx - 1.1 * k, cy + 1.1 * k), '0.09 wide');
  near(G.bbox(ring.path).w - fb.w, 0.18, 1e-4, 'band 0.09 each side');
});

test('G-26 Panels: after a build only the frost face is picked; nothing is grouped', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 0 });
  const res = P.buildPanel(d, [t.id], { style: 'Single Line' });
  assert.equal(res.selectIds.length, 1, 'one piece to pick');
  assert.equal(d.get(res.selectIds[0]).part, 'panel-fill', 'the frost face');
  assert.ok(P.panelParts(d, res.panelId).every((o) => !o.group), 'panel pieces not grouped');
  // with Filled Panel off, the panel's lines are picked instead
  const e = new Doc();
  const u = L.addText(e, { text: 'SMITH', capHeight: 1.5, x: 0, y: 0 });
  const r2 = P.buildPanel(e, [u.id], { style: 'Single Line', filled: false });
  assert.deepEqual(r2.selectIds, r2.partIds);
});

test('G-27 Vases: placed at the stone\'s own vase size (5 x 9), mirrored about the die; base lengths go in 6 in steps', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, baseLength: 54, addVases: true, vaseLength: 5, vaseHeight: 9 });
  // the vase file is drawn 6 x 10 (too big, as the shop's file comes in)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="6in" height="10in" viewBox="0 0 600 1000"><path fill="#000" d="M0 0 L600 0 L500 1000 L100 1000 Z M40 30 L560 30 L470 970 L130 970 Z" fill-rule="evenodd"/><path fill="#e5e5e5" d="M40 30 L560 30 L470 970 L130 970 Z"/></svg>';
  const art = A.loadArt('vase.svg', svg);
  const r = A.addVase(d, '1', art.shapes);
  const groups = [...new Set(r.ids.map((id) => d.get(id).group))].map((g) => d.bbox(d.members(g).map((m) => m.id)));
  assert.equal(groups.length, 2);
  for (const b of groups) { near(b.w, 5, 1e-6, 'vase 5 wide'); near(b.h, 9, 1e-6, 'vase 9 tall'); near(b.y0, 0, 1e-9, 'on the base top'); }
  const dieCx = G.bbox(d.die('1').path).cx;
  const [lb, rb] = groups.sort((a, b) => a.cx - b.cx);
  near(dieCx - lb.cx, rb.cx - dieCx, 1e-9, 'mirrored about the die');
  const right = d.objects.filter((o) => o.name === 'Vase right'), left = d.objects.filter((o) => o.name === 'Vase left');
  near(G.area(right[0].path), G.area(left[0].path), 1e-9, 'the left vase is the right one mirrored');
  // base length: 6 in steps, long enough that the vases aren't crowded
  assert.equal(S.suggestBaseLength({ dieLength: 36, vaseLength: 5, addVases: true, baseLength: 48 }), 54);
  assert.equal(S.suggestBaseLength({ dieLength: 36, vaseLength: 5, addVases: true, baseLength: 60 }), 60, 'a long enough base is left alone');
  assert.equal(S.suggestBaseLength({ dieLength: 36, addVases: false, baseLength: 44 }), 44, 'no vases: no suggestion');
  assert.equal(S.BASE_STEP, 6);
});

test('G-28 Mirror Copy mirrors from the object the shop picks (the die, or a panel)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 }, { mode: 'new' });
  const die2 = d.die('2');
  const c2 = G.bbox(die2.path).cx;
  const fl = d.add({ type: 'shape', path: G.rect(c2 - 15, 5, c2 - 12, 8), finish: 'Frost' });
  const ids = LY.mirror(d, [fl.id], { fromId: die2.id });
  near(d.bbox(ids).cx, c2 + 13.5, 1e-9, 'copy across stone 2\'s die');
  // a panel as the object to mirror from
  const panel = d.add({ type: 'shape', path: G.rect(-10, 0, 2, 4), finish: 'Frost' });
  const orn = d.add({ type: 'shape', path: G.rect(-9, 1, -8, 2), finish: 'Black' });
  const m = LY.mirror(d, [orn.id], { fromId: panel.id });
  near(d.bbox(m).cx, -4 + 4.5, 1e-9, 'symmetric about the panel centre (-4)');
  // the target must be another object
  assert.throws(() => LY.mirror(d, [orn.id], { fromId: orn.id }), /another object/);
  // a raised-letter background copied with its lettering points at the copied lettering
  const e = new Doc();
  SB.buildStone(e, { style: 'Flat Top', dieLength: 36, dieHeight: 20 });
  const t = L.addText(e, { text: 'ANN', capHeight: 1.5, x: -9, y: 10 });
  const bg = L.buildEngaged(e, [t.id]);
  const made = LY.mirror(e, [t.id, bg.id], { fromId: e.die('1').id });
  const bgCopy = made.map((id) => e.get(id)).find((o) => o.part === 'engaged-background');
  const tCopy = made.map((id) => e.get(id)).find((o) => o.type === 'text');
  assert.deepEqual(bgCopy.recipe.texts, [tCopy.id], 'the copy\'s background follows the copy');
  CMD.move(e, [t.id], 0, 1);
  assert.equal(e.objects.filter((o) => o.part === 'engaged-background').length, 2, 'moving the original keeps both backgrounds');
});

test('G-29 Lettering: the shop default font (and height) is used for new lettering', () => {
  const d = new Doc();
  try {
    L.setDefaults({ font: 'MonuShop Roman', capHeight: 2 });
    const t = L.addText(d, {});
    assert.equal(t.font, 'MonuShop Roman'); assert.equal(t.capHeight, 2);
    assert.equal(L.addText(d, { font: 'MonuShop Block' }).font, 'MonuShop Block', 'an explicit font still wins');
  } finally { L.setDefaults(null); }
  assert.equal(L.addText(d, {}).font, 'MonuShop Block', 'without a setting it stays MonuShop Block');
  const st = core.settings.load(path.join(tmpDir('settings'), 'none.json'));
  assert.ok('letterFont' in st.presets && 'letterHeight' in st.presets && 'rememberFont' in st.presets, 'settings carry the shop default font');
});

test('G-30 Revision copies the page to a new tab; editing the copy leaves the original alone', () => {
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('rev') });
  assert.deepEqual(job.errors, []);
  const d = job.doc;
  d.setPage(0);
  const before = d.page.objects.map((o) => ({ id: o.id, part: o.part || null, type: o.type }));
  const snap = JSON.stringify(d.page.objects);
  const n = d.pages.length;
  const r = CMD.revision(d);
  assert.equal(d.pages.length, n + 1, 'one new page');
  assert.equal(d.pageIndex, d.pages.length - 1, 'the copy is the page being worked on');
  assert.match(d.page.name, /Rev 2$/, 'named Rev 2');
  const after = d.page.objects;
  assert.equal(after.length, before.length, 'same object count');
  assert.deepEqual(after.map((o) => o.part || null), before.map((o) => o.part), 'same part tags, same stacking');
  const oldIds = new Set(before.map((o) => o.id));
  assert.ok(after.every((o) => !oldIds.has(o.id)), 'new ids');
  // links stay inside the copy
  const ids = new Set(after.map((o) => o.id));
  for (const o of after) {
    if (o.recipe && o.recipe.content) assert.ok(o.recipe.content.every((id) => ids.has(id)), 'panel lettering links point into the copy');
    if (o.recipe && o.recipe.texts) assert.ok(o.recipe.texts.every((id) => ids.has(id)), 'raised-letter links point into the copy');
  }
  const t = after.find((o) => o.type === 'text');
  CMD.move(d, [t.id], 1, 0);
  d.setPage(0);
  assert.equal(JSON.stringify(d.page.objects), snap, 'page 1 unchanged');
  // a second revision of page 1 is Rev 3
  CMD.revision(d);
  assert.match(d.page.name, /Rev 3$/);
  assert.ok(r.page >= 0);
});

test('G-31 Art Library: the online collection is browsed by folder with thumbnails', () => {
  const items = [
    { id: 'SB-MN-003', name: 'Celtic cross', category: 'religious', folder: 'Religious', thumb: 'thumb/SB-MN-003.webp' },
    { id: 'SB-MN-010', name: 'Praying hands', category: 'religious', folder: 'Religious', thumb: 'thumb/SB-MN-010.webp' },
    { id: 'SB-MN-200', name: 'Rose', category: 'floral', folder: 'Floral', thumb: 'thumb/SB-MN-200.webp' },
    { id: 'LOCAL-1', name: 'Local deer', subject: 'Animals' },
  ];
  const lib = core.library;
  assert.deepEqual(lib.folders(items), [{ name: 'Animals', count: 1 }, { name: 'Floral', count: 1 }, { name: 'Religious', count: 2 }]);
  assert.deepEqual(lib.inFolder(items, 'Religious').map((i) => i.id), ['SB-MN-003', 'SB-MN-010']);
  assert.equal(lib.inFolder(items, '').length, 4, 'all folders');
  assert.ok(items.filter((i) => i.thumb).every((i) => /^thumb\//.test(i.thumb)), 'each online design has its own thumbnail');
});

'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const { assert, near, core, blocked, FIX, folders, assets } = require('./helpers');
const { Doc, geom: G, library: LIB } = core;
const A = core.tools.art;

const fixtureIndex = () => LIB.buildIndex(new LIB.LocalFolderSource(path.join(FIX, 'library')));

test('D-1 Art Library: search by number, name and subject (library engine, stand-in library)', () => {
  const idx = fixtureIndex();
  assert.equal(idx.items.length, 3, 'three stencil SVGs; the PNG laser art is left out');
  assert.ok(!idx.items.some((i) => /\.png$/i.test(i.file)), 'no PNGs in the stencil library');
  const byNum = LIB.search(idx, 'SB-1300');
  assert.equal(byNum[0].name, 'Latin Cross', 'exact number first');
  const byName = LIB.search(idx, 'dogwood');
  assert.equal(byName[0].number, 'SB-1201'); assert.equal(byName[0].subject, 'Flowers / Dogwood');
  assert.ok(byName[0].preview && byName[0].preview.endsWith('SB-1201.webp'), 'preview found for the picker');
  const bySubject = LIB.search(idx, 'religious');
  assert.deepEqual(bySubject.map((i) => i.number).sort(), ['SB-1300', 'SB-1301'], 'subject search');
  const order = LIB.search(idx, 'hands');
  assert.equal(order[0].name, 'Praying Hands', 'names containing it before subjects');
  assert.equal(LIB.page(LIB.search(idx, ''), 1).items.length, 3, '12 a page');
});

test('D-1b Art Library: search over the real MonuClip library', (t) => {
  if (!assets.svgs) return blocked(t, `no MonuClip SVGs in ${folders.library} (assets folder not set up)`);
  const idx = LIB.buildIndex(new LIB.LocalFolderSource(folders.library));
  assert.ok(idx.items.length >= assets.svgs, 'every SVG indexed');
  const dog = LIB.search(idx, 'dogwood');
  assert.ok(dog.length > 0, 'dogwood designs found');
  const one = idx.items.find((i) => i.number);
  if (one) assert.equal(LIB.search(idx, one.number)[0].number, one.number, 'search by number');
  assert.ok(idx.items.filter((i) => i.subject).length > 0, 'subjects read');
});

test('D-2 Art Library: fits 85% of the selected shape, centred on it', () => {
  const d = new Doc();
  const panel = d.add({ type: 'shape', path: G.rect(-5, 8, 5, 12), finish: 'Frost' }); // 10 x 4
  const imp = A.loadArt('x.svg', fs.readFileSync(path.join(FIX, 'standin-dogwood.svg'), 'utf8'));
  const res = A.insertDesign(d, imp.shapes, { targetId: panel.id, name: 'Dogwood' });
  const b = d.bbox(res.ids);
  near(b.h, 0.85 * 4, 1e-6, 'height runs out first: 85% of 4');
  assert.ok(b.w <= 0.85 * 10 + 1e-9);
  near(b.cx, 0, 1e-6, 'centred across'); near(b.cy, 10, 1e-6, 'centred up');
  // wide target: width runs out first
  const wide = d.add({ type: 'shape', path: G.rect(0, 0, 2, 30) });
  const r2 = A.insertDesign(d, imp.shapes, { targetId: wide.id });
  near(d.bbox(r2.ids).w, 0.85 * 2, 1e-6, '85% of the width');
  assert.equal(d.groups[res.groupId].name, 'Dogwood', 'grouped and named after the design');
});

test('D-3 Art Library: black -> Black (0), the rest -> Frost (229), no outlines', () => {
  const d = new Doc();
  const imp = A.loadArt('x.svg', fs.readFileSync(path.join(FIX, 'standin-dogwood.svg'), 'utf8'));
  const res = A.insertDesign(d, imp.shapes, { name: 'Dogwood' });
  const objs = res.ids.map((id) => d.get(id));
  const black = objs.filter((o) => o.finish === 'Black'), frost = objs.filter((o) => o.finish === 'Frost');
  assert.equal(black.length, 6, '4 petal lines + tip + centre line'); assert.equal(frost.length, 5, '4 petals + centre');
  for (const o of black) { assert.equal(d.fillOf(o), '#000000'); assert.equal(o.finishId, '0'); }
  for (const o of frost) { assert.equal(d.fillOf(o), '#e5e5e5'); assert.equal(core.finish.finishGray(o.finish), 229); assert.equal(o.finishId, '4'); }
  assert.ok(objs.every((o) => !o.stroke), 'no outlines');
  // stroke-only line work comes in as a cuttable black band, not an outline
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="2in" viewBox="0 0 200 200"><path d="M10 10 L190 190" fill="none" stroke="#000" stroke-width="9"/></svg>';
  const r2 = A.insertDesign(d, core.io.svg.importSvg(svg).shapes, {});
  const line = d.get(r2.ids[0]);
  assert.equal(line.finish, 'Black'); assert.equal(line.stroke, null); assert.ok(G.isClosed(line.path));
});

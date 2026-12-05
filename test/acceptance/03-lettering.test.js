'use strict';
const { test } = require('node:test');
const { assert, near, core, blocked, folders, assets } = require('./helpers');
const { Doc, geom: G, text: T } = core;
const L = core.tools.lettering;

test('L-1 Lettering: the capital measures exactly the typed height (built-in MonuShop Block font)', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.37, x: 0, y: 5 });
  for (const h of [1, 1.25, 1.5, 2, 2.5, 3]) {
    L.setLetterHeight(d, [t.id], h);
    near(T.measureCap(d.get(t.id)), h, 1e-9, `H at ${h}`);
    near(d.get(t.id).y, 5, 0, 'baseline stays put');
    const b = G.bbox(T.outline(d.get(t.id)));
    near(b.y1 - 5, h, 1e-9, 'capitals stand exactly that tall on the stone');
  }
});

test('L-1b Lettering: MixFont fonts load and the capital measures the typed height', (t) => {
  if (!assets.fonts) return blocked(t, `no MixFont OTF/TTF files in ${folders.fonts || 'the assets folder'} (assets folder not set up)`);
  const res = core.fonts.loadFontFolder(folders.fonts);
  assert.equal(res.failed.length, 0, `fonts that failed: ${JSON.stringify(res.failed)}`);
  const d = new Doc();
  for (const name of res.loaded) {
    const txt = L.addText(d, { text: 'SMITH', font: name, capHeight: 1, x: 0, y: 0 });
    L.setLetterHeight(d, [txt.id], 2);
    near(T.measureCap(d.get(txt.id)), 2, 1e-6, `${name}: H at 2 in`);
    assert.ok(G.bbox(T.outline(d.get(txt.id))).w > 0, `${name}: outlines drawn`);
  }
});

test('L-2 Lettering: outline is a 0.09 band around the letters (Frost/Polish only, never V-Cut)', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'JONES', capHeight: 2, x: 0, y: 0 });
  assert.throws(() => L.setLetterStyle(d, [t.id], 'V-Cut', 0.09), /V-Cut letters don't take an outline/);
  L.setLetterStyle(d, [t.id], 'Frost', 0.09);
  const o = d.get(t.id);
  assert.equal(o.style, 'frost-outline'); assert.equal(o.finish, 'Frost'); assert.equal(o.outline, 0.09);
  const [letters, band] = L.textToShapes(d, o);
  assert.equal(band.finish, 'Black');
  const lb = G.bbox(letters.path), bb = G.bbox(band.path);
  near(bb.w - lb.w, 0.18, 0.001, 'band adds 0.09 each side across');
  near(bb.h - lb.h, 0.18, 0.001, 'band adds 0.09 top and bottom');
  // J's left edge: 0.045 out is inside the band, 0.10 out is outside it, the letter itself is not band
  const y = 1.0, x = lb.x0;
  const onLeft = G.flatten(letters.path).some((p) => p.pts.some(([px]) => Math.abs(px - x) < 1e-6));
  assert.ok(onLeft);
  assert.equal(G.pointInPath(band.path, lb.x0 - 0.045, lb.y0 + 0.05), true, 'inside band');
  assert.equal(G.pointInPath(band.path, lb.x0 - 0.1, lb.y0 + 0.05), false, 'outside band');
  void y;
});

test('L-3 Lettering: engaged background 3/8 in around the lettering, rebuilt when the lettering moves', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 10 });
  const bg = L.buildEngaged(d, [t.id]);
  assert.equal(bg.finish, 'Frost'); assert.equal(d.get(t.id).finish, 'Polish'); assert.equal(d.get(t.id).style, 'engaged');
  const tb = G.bbox(T.outline(d.get(t.id))), gb = G.bbox(bg.path);
  for (const [k, s] of [['x0', -1], ['y0', -1], ['x1', 1], ['y1', 1]]) near(gb[k] - tb[k], s * 0.375, 1e-4, `margin ${k}`);
  // letter-shaped holes: the middle of the S's top bar is not blasted
  const sTop = tb.y1 - 0.05;
  assert.equal(G.pointInPath(bg.path, tb.x0 + 0.2, sTop), false, 'letters are holes in the background');
  assert.ok(d.indexOf(bg.id) < d.indexOf(t.id), 'background sits behind the lettering');
  // live link: move the lettering 4 in, the background follows (one background, rebuilt)
  core.commands.move(d, [t.id], 4, 0);
  const bgs = d.objects.filter((o) => o.part === 'engaged-background');
  assert.equal(bgs.length, 1, 'still one background');
  near(G.bbox(bgs[0].path).x0, gb.x0 + 4, 1e-4, 'background followed the lettering');
  // retyping rebuilds it too
  L.retype(d, t.id, 'SMITHSON');
  const nb = G.bbox(d.objects.find((o) => o.part === 'engaged-background').path);
  near(nb.x1, G.bbox(T.outline(d.get(t.id))).x1 + 0.375, 1e-4, 'rebuilt around the new lettering');
});

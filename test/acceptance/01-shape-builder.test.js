'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const { assert, near, core, FIX, smithStandIn } = require('./helpers');
const { Doc, geom: G, stone: S } = core;
const SB = core.tools.shapeBuilder;

const segsOf = (doc, sid = '1') => doc.die(sid).path[0].segs;

test('SB-1 Stone Builder: 36 x 20 serp, 3 in drop -> shoulders at 17, peak at 20, handles meet at x = 9', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3 });
  const segs = segsOf(d);
  const nodes = segs.map((s) => [s.x, s.y]);
  assert.ok(nodes.some(([x, y]) => x === 18 && y === 17), 'right shoulder node at (18, 17)');
  assert.ok(nodes.some(([x, y]) => x === -18 && y === 17), 'left shoulder node at (-18, 17)');
  assert.ok(nodes.some(([x, y]) => x === 0 && y === 20), 'peak node at (0, 20)');
  const curves = segs.filter((s) => s.t === 'C');
  assert.equal(curves.length, 2, 'one bezier per half');
  // right half: handles level with each end and meeting at the quarter point x = 9
  const right = curves[0], left = curves[1];
  assert.deepEqual([right.x1, right.y1, right.x2, right.y2], [9, 17, 9, 20]);
  assert.deepEqual([left.x1, left.y1, left.x2, left.y2], [-9, 20, -9, 17]);
  const b = G.bbox(d.die('1').path);
  near(b.h, 20, 1e-9, 'die height'); near(b.w, 36, 1e-9, 'die width');
  // the curve reverses halfway down the drop: at x = 9 the top is at 18.5 (1 1/2 in down)
  near(G.topAt(d.die('1').path, 9), 18.5, 0.002, 'half-drop at the quarter point');
});

test('SB-2 Stone Builder: roof with 1 in drop + 3/4 in scotia (KB apex-with-scotia)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Roof Top', dieLength: 36, dieHeight: 20, dropL: 1, dropR: 1, shoulder: 'Scotia', shoulderSize: 0.75 });
  const segs = segsOf(d);
  const P = [18, 19];
  // the scotia leaves the side 3/4 in below the shoulder and joins the roof 3/4 in along it
  const start = segs.findIndex((s) => s.t === 'L' && s.x === 18 && near0(s.y, 18.25));
  assert.ok(start >= 0, 'side ends 0.75 below the shoulder');
  const arc = segs[start + 1];
  assert.equal(arc.t, 'C', 'scotia is one bezier');
  near(Math.hypot(arc.x - P[0], arc.y - P[1]), 0.75, 1e-9, 'scotia joins the roof 0.75 from the corner');
  // cove: the arc is centred on the corner, so its middle is 0.75 from it and inside the stone
  const mx = G.bez(18, arc.x1, arc.x2, arc.x, 0.5), my = G.bez(18.25, arc.y1, arc.y2, arc.y, 0.5);
  near(Math.hypot(mx - P[0], my - P[1]), 0.75, 0.002, 'arc radius');
  assert.ok(mx < 18 && my < 19, 'cove is cut into the corner');
  // never on the peak: the apex stays a sharp node at (0, 20)
  assert.ok(segs.some((s) => s.t === 'L' && s.x === 0 && s.y === 20), 'peak not notched');
  near(G.bbox(d.die('1').path).h, 20, 1e-9, 'height');
});
function near0(a, b) { return Math.abs(a - b) < 1e-9; }

test('SB-3 Stone Builder: half serp sets L 0 / R 3 (high on the left, one S-curve to the right shoulder)', () => {
  const r = S.pickStyle({ ...S.DEFAULT_RECIPE, dropL: 3, dropR: 3 }, 'Half Serp Top');
  assert.equal(r.dropL, 0); assert.equal(r.dropR, 3);
  const d = new Doc();
  SB.buildStone(d, { ...r, dieLength: 36, dieHeight: 20 });
  const segs = segsOf(d);
  assert.ok(segs.some((s) => s.x === 18 && s.y === 17), 'right shoulder at 17');
  assert.ok(segs.some((s) => s.x === -18 && s.y === 20), 'left side runs to the full 20');
  assert.equal(segs.filter((s) => s.t === 'C').length, 1, 'one S-curve');
  near(G.topAt(d.die('1').path, 0), 18.5, 0.002, 'reverses halfway');
});

test('SB-4 Stone Builder: top offset slides the peak', () => {
  for (const style of ['Roof Top', 'Serp Top', 'Oval Top']) {
    const d = new Doc();
    SB.buildStone(d, { style, dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3, topOffset: 3 });
    const segs = segsOf(d);
    assert.ok(segs.some((s) => near0(s.x, 3) && near0(s.y, 20)), `${style}: peak node at x = 3`);
    near(G.topAt(d.die('1').path, 3), 20, 1e-6, `${style}: highest point at x = 3`);
  }
});

test('SB-5 Stone Builder: re-open shows the stone\'s own recipe; Add as new stone goes 6 in right', () => {
  const d = new Doc();
  const mine = { style: 'Roof Top', dieLength: 42, dieHeight: 24, dropL: 1, dropR: 1, shoulder: 'Scotia', shoulderSize: 0.75, faces: true, baseLength: 54, baseHeight: 8, baseMargin: 1.5, addVases: true, vaseLength: 5, vaseHeight: 9 };
  SB.buildStone(d, mine);
  SB.buildStone(d, { style: 'Serp Top', dieLength: 30, dieHeight: 22 }, { mode: 'new' });
  const r1 = SB.recipeOf(d, '1'), r2 = SB.recipeOf(d, '2');
  for (const k of Object.keys(mine)) assert.deepEqual(r1[k], mine[k], `stone 1 ${k}`);
  assert.equal(r2.style, 'Serp Top'); assert.equal(r2.dieLength, 30);
  const right1 = Math.max(...d.objects.filter((o) => o.stoneId === '1' && o.part.startsWith('stone-')).map((o) => G.bbox(o.path).x1));
  const left2 = Math.min(...d.objects.filter((o) => o.stoneId === '2' && o.part.startsWith('stone-')).map((o) => G.bbox(o.path).x0));
  near(left2 - right1, 6, 1e-9, 'new stone gap');
  assert.ok(d.objects.some((o) => o.part === 'shade-face' && o.stoneId === '1'), 'shoulder faces built');
});

test('SB-6 Stone Builder: die 20 -> 24 tall moves the lettering proportionally (panel Y 9.783 -> 11.74)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3 });
  const smith = smithStandIn(d, 9.783);
  const panel = core.tools.panels.buildPanel(d, [smith.id], { style: 'Single Line' });
  const before = d.bbox(panel.ids);
  near(before.cy, 9.783, 1e-6, 'panel Y before');
  SB.buildStone(d, { ...SB.recipeOf(d, '1'), dieHeight: 24 });
  const after = d.bbox(panel.ids);
  near(after.cy, 11.74, 0.0005, 'panel Y after (9.783 x 24/20)');
  near(after.w, before.w, 1e-9, 'width unchanged'); near(after.h, before.h, 1e-9, 'height unchanged');
});

test('SB-7 Stone Builder: base 48 -> 60 moves the vases to X -24 / +24 on the base top', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, baseLength: 48, addVases: true });
  const placeholders = d.objects.filter((o) => o.part === 'stone-vase').map((o) => G.bbox(o.path).cx).sort((a, b) => a - b);
  assert.deepEqual(placeholders, [-21, 21], 'placeholders centred in the base beside the die');
  const vase = core.tools.art.loadArt('vase.svg', fs.readFileSync(path.join(FIX, 'standin-vase.svg'), 'utf8'));
  core.tools.art.addVase(d, '1', vase.shapes);
  const cxs = () => [...new Set(d.objects.filter((o) => o.part === 'art-vase').map((o) => o.group))].map((g) => d.bbox(d.members(g).map((m) => m.id)));
  assert.deepEqual(cxs().map((b) => Math.round(b.cx * 1000) / 1000).sort((a, b) => a - b), [-21, 21]);
  assert.equal(d.objects.filter((o) => o.part === 'stone-vase').length, 0, 'placeholders replaced');
  SB.buildStone(d, { ...SB.recipeOf(d, '1'), baseLength: 60 });
  const after = cxs();
  assert.deepEqual(after.map((b) => Math.round(b.cx * 1000) / 1000).sort((a, b) => a - b), [-24, 24]);
  for (const b of after) near(b.y0, 0, 1e-9, 'vase sits on the base top');
  assert.equal(d.objects.filter((o) => o.part === 'stone-vase').length, 0, 'placeholders not redrawn over vase art');
});

test('SB-8 Stone Builder: one undo restores everything', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3, addVases: true });
  core.tools.chamfer.applyChamfer(d, d.die('1'), {});
  core.tools.chamfer.applyConnector(d, d.die('1'), {});
  const smith = smithStandIn(d, 12);
  core.tools.panels.buildPanel(d, [smith.id], { style: 'Double Line', scallop: true });
  const vase = core.tools.art.loadArt('vase.svg', fs.readFileSync(path.join(FIX, 'standin-vase.svg'), 'utf8'));
  core.tools.art.addVase(d, '1', vase.shapes);
  const before = d.snapshot();
  SB.buildStone(d, { ...SB.recipeOf(d, '1'), style: 'Roof Top', dieHeight: 24, baseLength: 60, dropL: 1, dropR: 1 });
  assert.notEqual(d.snapshot(), before, 'the rebuild changed the drawing');
  assert.equal(d.undo(), 'Stone Builder');
  assert.equal(d.snapshot(), before, 'one undo put every piece back');
});

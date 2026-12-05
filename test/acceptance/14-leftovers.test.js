'use strict';
// Leftovers from the gap sections (no list number): small wrong results found next to the listed items.
const { test } = require('node:test');
const { assert, near, core } = require('./helpers');
const { Doc, geom: G, commands: CMD } = core;
const SB = core.tools.shapeBuilder;
const CH = core.tools.chamfer;
const L = core.tools.lettering;
const A = core.tools.art;
const LY = core.tools.layout;
const P = core.tools.panels;

test('L-V1 Vases go on the stone the selection sits on (not always the newest)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 }, { mode: 'new' });
  const t = L.addText(d, { text: 'ANN', capHeight: 1.5, x: 0, y: 10 });
  assert.equal(A.vaseStone(d, [t.id]), '1', 'lettering on stone 1');
  assert.equal(A.vaseStone(d, [d.base('2').id]), '2', 'a picked stone part wins');
  assert.equal(A.vaseStone(d, []), '2', 'nothing picked: the newest stone');
});

test('L-V3 Vases with Set finishes off keep the file\'s own fills (as Art Library does)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, addVases: true });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="5in" height="9in" viewBox="0 0 500 900"><path fill="#000" d="M0 0 L500 0 L420 900 L80 900 Z M40 30 L460 30 L392 870 L108 870 Z" fill-rule="evenodd"/><path fill="#e5e5e5" d="M40 30 L460 30 L392 870 L108 870 Z"/></svg>';
  const r = A.addVase(d, '1', A.loadArt('v.svg', svg).shapes, { setFinishes: false });
  const objs = r.ids.map((id) => d.get(id));
  assert.ok(objs.every((o) => o.finish !== 'Polish'), 'nothing forced to Polish');
  const fills = new Set(objs.map((o) => (o.fill || '').toLowerCase()));
  assert.ok(fills.has('#000000') || fills.has('#000'), 'black kept'); assert.ok(fills.has('#e5e5e5'), 'grey kept');
});

test('L-M3 Mirror / Flip on a hand-drawn stone use the stone (largest filled shape behind), not a panel', () => {
  const d = new Doc();
  d.add({ type: 'shape', path: G.rect(-20, 0, 20, 24), finish: 'Polish', name: 'hand-drawn stone' });
  d.add({ type: 'shape', path: G.rect(-16, 4, 4, 14), finish: 'Frost', name: 'panel' });
  const orn = d.add({ type: 'shape', path: G.rect(-14, 6, -12, 8), finish: 'Black' });
  near(LY.stoneAxis(d, [orn.id]), 0, 1e-12, 'the stone\'s centre');
  // two stones side by side, a block on stone 1's base: never stone 2
  const e = new Doc();
  SB.buildStone(e, { style: 'Serp Top', dieLength: 36, dieHeight: 20, baseLength: 54 });
  SB.buildStone(e, { style: 'Serp Top', dieLength: 36, dieHeight: 20, baseLength: 54 }, { mode: 'new' });
  const c1 = G.bbox(e.die('1').path).cx;
  const blk = e.add({ type: 'shape', path: G.rect(c1 + 19, -5, c1 + 24, 0), finish: 'Black' });
  near(LY.stoneAxis(e, [blk.id]), c1, 1e-9, 'a piece on stone 1\'s base uses stone 1');
});

test('L-E2 Raised letters set to V-Cut lose their background (no orphan frost with letter holes)', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 10 });
  L.buildEngaged(d, [t.id]);
  L.setLetterStyle(d, [t.id], 'vcut');
  assert.equal(d.objects.filter((o) => o.part === 'engaged-background').length, 0, 'background removed');
  assert.equal(d.get(t.id).finish, 'Black');
  d.undo();
  assert.equal(d.objects.filter((o) => o.part === 'engaged-background').length, 1, 'one undo brings it back');
});

test('L-S3 Moving or stretching the die by hand brings its connector, chamfer and die panel along', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  const die = d.die('1');
  CH.applyConnector(d, die, { inset: 2, depth: 1 });
  CH.applyChamfer(d, die, {});
  P.diePanel(d, [die.id], { inset: 2 });
  const con = () => d.objects.find((o) => o.part === 'panel-connector');
  const face = () => d.objects.find((o) => o.recipe && o.recipe.dieInset != null && o.part === 'panel-fill');
  const cx0 = G.bbox(con().path).cx, fx0 = G.bbox(face().path).cx;
  const ch0 = d.objects.filter((o) => o.part === 'shade-chamfer').map((o) => G.bbox(o.path).cx);
  CMD.move(d, [die.id], 5, 0);
  near(G.bbox(con().path).cx, cx0 + 5, 1e-9, 'connector moved with the die');
  near(G.bbox(face().path).cx, fx0 + 5, 1e-9, 'die panel moved with the die');
  d.objects.filter((o) => o.part === 'shade-chamfer').forEach((o, i) => near(G.bbox(o.path).cx, ch0[i] + 5, 1e-9, 'chamfer moved'));
  // stretched: redrawn on the new outline (the connector's top still follows the die's top)
  const b = G.bbox(d.die('1').path);
  CMD.scale(d, [d.die('1').id], 42 / 36, 1, b.cx, b.y0);
  const nd = d.die('1');
  const cb = G.bbox(con().path);
  near(cb.w, G.bbox(nd.path).w - 4, 1e-6, 'connector 2 in in from each side of the 42 in die');
  near(G.topAt(con().path, cb.cx), G.topAt(nd.path, cb.cx), 0.002, 'connector top on the die top');
  near(G.bbox(face().path).w, 38, 1e-6, 'die panel rebuilt 2 in inside');
});

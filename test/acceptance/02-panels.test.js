'use strict';
const { test } = require('node:test');
const { assert, near, core, smithStandIn } = require('./helpers');
const { Doc, geom: G } = core;
const P = core.tools.panels;

// Single Line panels on 1.5 in "SMITH" (spec, measured by hand on real panels)
function panelOn(shape, extra = {}) {
  const d = new Doc();
  const s = smithStandIn(d, 0.75);
  const res = P.buildPanel(d, [s.id], { style: 'Single Line', shape, ...extra });
  const parts = P.panelParts(d, res.panelId).filter((o) => o.part && o.part.startsWith('panel-'));
  const b = G.unionBox(parts.map((o) => G.bbox(o.path)));
  return { d, res, b, parts };
}
const TOL = 0.0015; // spec give 3 decimals

test('P-1 Panels: Single Line rectangle on 1.5 in SMITH = 7.99 x 2.43 (black backing 0.09 larger under a 7.81 x 2.25 frost face)', () => {
  const { b, parts: all } = panelOn('Rectangle');
  near(b.w, 7.99, TOL, 'width'); near(b.h, 2.43, TOL, 'height');
  // Filled Panel is on by default (gap 19): a frost face behind the hard line
  const fill = all.filter((o) => o.part === 'panel-fill');
  assert.equal(fill.length, 1); assert.equal(fill[0].finish, 'Frost'); near(G.area(fill[0].path), 7.81 * 2.25, 0.0005, 'frost face');
  const parts = all.filter((o) => o.part !== 'panel-fill');
  assert.equal(parts.length, 1); assert.equal(parts[0].finish, 'Black'); assert.equal(parts[0].part, 'panel-hardline');
  // a solid black backing behind the face (the shop's stack); what shows is a true 0.09 ring
  near(G.area(parts[0].path), 7.99 * 2.43, 0.0005, 'backing area');
  near(G.area(G.difference(parts[0].path, fill[0].path)), 7.99 * 2.43 - 7.81 * 2.25, 0.0005, 'black that shows');
});
test('P-2 Panels: Oval 11.225 x 3.362', () => { const { b } = panelOn('Oval'); near(b.w, 11.225, TOL, 'width'); near(b.h, 3.362, TOL, 'height'); });
test('P-3 Panels: Circle 8.308', () => { const { b } = panelOn('Circle'); near(b.w, 8.308, TOL, 'width'); near(b.h, 8.308, TOL, 'height'); });
test('P-4 Panels: Hexagon 10.315 x 2.43', () => { const { b } = panelOn('Hexagon'); near(b.w, 10.315, TOL, 'width'); near(b.h, 2.43, TOL, 'height'); });
test('P-5 Panels: Octagon 8.665 x 3.105', () => { const { b } = panelOn('Octagon'); near(b.w, 8.665, TOL, 'width'); near(b.h, 3.105, TOL, 'height'); });
test('P-6 Panels: Pentagon 9.256 x 8.426', (t) => {
  const { b } = panelOn('Pentagon');
  // the original pentagon outline is 1 wide x 0.9 tall, so width/height is fixed at 1.111 (plus the ring).
  // 9.256 / 8.426 = 1.098 cannot come from that outline; 9.356 (what we draw) can. Likely a field-notes typo.
  t.diagnostic(`drawn ${b.w.toFixed(3)} x ${b.h.toFixed(3)}; width/height ${(b.w / b.h).toFixed(4)} (original outline 1.111, spec 9.256/8.426 = ${(9.256 / 8.426).toFixed(4)})`);
  near(b.h, 8.426, TOL, 'height');
  near(b.w, 9.256, TOL, 'width (spec; we draw 9.356 from the same original outline - to be measured)');
});
test('P-7 Panels: Pyramid 10.352', () => { const { b } = panelOn('Pyramid'); near(b.w, 10.352, TOL, 'width'); });
test('P-8 Panels: Star 14.637 x 13.899', () => { const { b } = panelOn('Star'); near(b.w, 14.637, TOL, 'width'); near(b.h, 13.899, TOL, 'height'); });

test('P-9 Panels: open-bottom oval = 11.225 wide running to the die bottom, no bottom line', () => {
  const d = new Doc();
  core.tools.shapeBuilder.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  const s = smithStandIn(d, 9.783); // SMITH where it sat in the field test (panel Y 9.783)
  const res = P.buildPanel(d, [s.id], { style: 'Single Line', shape: 'Oval', openBottom: true });
  const hl = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-hardline');
  const face = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-fill');
  const ring = { path: G.difference(hl.path, face.path) }; // the black that shows around the frost face
  const b = G.bbox(ring.path);
  near(b.w, 11.225, TOL, 'width (same as the closed oval)');
  near(b.y0, 0, 1e-6, 'runs to the die bottom');
  near(b.h, 11.464, TOL, 'height to the die bottom (spec)');
  // no bottom line: just above the die bottom, the middle is open (not inside the ring) but the sides are
  assert.equal(G.pointInPath(ring.path, b.cx, 0.02), false, 'no bottom line across the middle');
  assert.equal(G.pointInPath(ring.path, b.x0 + 0.045, 0.02), true, 'left side runs down');
  assert.equal(G.pointInPath(ring.path, b.x1 - 0.045, 0.02), true, 'right side runs down');
});

test('P-10 Spacing: Space Across 0.25 gap (two 5.093 in vases -> 10.436 across, left one unmoved)', () => {
  const d = new Doc();
  const a = d.add({ type: 'shape', path: G.rect(-20, 0, -20 + 5.093, 9) });
  const b = d.add({ type: 'shape', path: G.rect(3, 1, 3 + 5.093, 10) });
  P.spaceAcross(d, [b.id, a.id], 0.25);
  const bb = d.bbox([a.id, b.id]);
  near(bb.w, 2 * 5.093 + 0.25, 1e-9, 'overall width');
  near(d.bbox(a).x0, -20, 1e-12, 'leftmost stays put');
  near(d.bbox(b).x0 - d.bbox(a).x1, 0.25, 1e-9, 'gap');
  // Space Lines: exact vertical gap from baseline to capital tops
  const t1 = core.tools.lettering.addText(d, { text: 'SMITH', capHeight: 2, x: 0, y: 30 });
  const t2 = core.tools.lettering.addText(d, { text: '1940 - 2020', capHeight: 1.25, x: 5, y: 20 });
  P.spaceLines(d, [t1.id, t2.id], 0.5);
  near(core.text.letterBox(d.get(t1.id)).y0 - core.text.letterBox(d.get(t2.id)).y1, 0.5, 1e-9, 'line gap');
});

test('P-11 Panels: ReCreate off builds on any closed shape and rebuilds on it; scallops, frost band, fixed width', () => {
  const d = new Doc();
  const sh = d.add({ type: 'shape', path: G.ellipse(30, 0, 4, 3) });
  P.buildPanel(d, [sh.id], { recreate: false, style: 'Double Line' });
  const res = P.buildPanel(d, [sh.id], { recreate: false, style: 'Single Line' });
  assert.equal(d.get(sh.id).part, 'panel-guide', 'the chosen shape stays as the guide');
  const ring = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-hardline');
  near(G.bbox(ring.path).w, 8.18, 0.001, 'ring grown 0.09 outside the shape');
  assert.equal(P.panelParts(d, res.panelId).filter((o) => o.part === 'panel-hardline-outer').length, 0, 'old Double Line pieces replaced');
  const s = smithStandIn(d, 0.75);
  const wf = P.buildPanel(d, [s.id], { style: 'Single Line with Frost', filled: true });
  const parts = P.panelParts(d, wf.panelId).map((o) => o.part);
  assert.deepEqual(parts.filter(Boolean).sort(), ['panel-fill', 'panel-frostline', 'panel-hardline']);
  near(wf.width, 7.99 + 0.25, 1e-6, 'Single Line with Frost adds a 0.125 frost band (8.24, spec)');
  const fw = P.buildPanel(d, [s.id], { style: 'Single Line', fixedWidth: 12, toInside: false });
  near(G.bbox(P.panelParts(d, fw.panelId).find((o) => o.part === 'panel-hardline').path).w, 12.18, 1e-6, 'fixed width');
  const sc = P.buildPanel(d, [s.id], { style: 'Double Line', scallop: true });
  const inner = P.panelParts(d, sc.panelId).find((o) => o.part === 'panel-hardline');
  assert.ok(inner.path.some((sp) => sp.segs.some((g) => g.t === 'C')), 'scalloped corners');
});

'use strict';
// Fix-first gaps: wrong things that reach the cutter or the stone (gap list items 1-12a).
const { test } = require('node:test');
const path = require('path');
const { assert, near, core, FIX, ROOT, tmpDir } = require('./helpers');
const { Doc, geom: G, commands: CMD, text: T } = core;
const prep = core.cut.prep;
const H = core.cut.hpgl;
const SB = core.tools.shapeBuilder;
const P = core.tools.panels;
const L = core.tools.lettering;
const FT = core.tools.finishTools;
const LY = core.tools.layout;
const A = core.tools.art;

const plotIndex = (d) => { for (let i = d.pages.length - 1; i >= 0; i--) if (prep.isPlotPage(d.pages[i])) return i; return -1; };
function fullJob() {
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('fix1') });
  assert.deepEqual(job.errors, [], 'full job ran');
  return job;
}
// Thickness of a band along a vertical line at x, around y (scan for the filled run that holds y)
function thicknessAt(p, x, y, span = 0.3, step = 0.0002) {
  let lo = y, hi = y;
  if (!G.pointInPath(p, x, y)) return 0;
  while (lo - y > -span && G.pointInPath(p, x, lo - step)) lo -= step;
  while (hi - y < span && G.pointInPath(p, x, hi + step)) hi += step;
  return hi - lo;
}

test('G-1 Cut Page: with nothing selected the base, margin, vases and vase art stay off; page "Plot" sized to the die', () => {
  const { doc: d } = fullJob();
  const pi = plotIndex(d);
  assert.ok(pi > 0, 'a plot page was made');
  const page = d.pages[pi];
  assert.equal(page.name, 'Plot', 'named "Plot", as in the shop\'s reference workflow');
  const parts = page.objects.map((o) => o.part);
  for (const p of ['stone-base', 'stone-margin', 'stone-vase', 'art-vase', 'art-flowers']) assert.ok(!parts.includes(p), `${p} left off`);
  near(page.size.w, 36, 1e-3, 'page as wide as the die'); near(page.size.h, 20, 1e-3, 'page as tall as the die');
  d.setPage(pi);
  const out = H.writeHpgl(H.collectCutPaths(d), core.cut.profiles.getProfile('usb-roll-cutter'));
  assert.ok(out.stats.width < 48, `cut job ${out.stats.width.toFixed(2)} in wide (was the 48 in base)`);
  near(out.stats.width, 36, 0.01, 'the cut job is the die');
  // a selection still copies exactly what is selected (here: the base on its own)
  d.setPage(0);
  const r = prep.plotPage(d, [d.base('1').id]);
  assert.equal(r.name, 'Plot 2', 'a second run makes "Plot 2"');
  assert.ok(d.objects.some((o) => o.part === 'stone-base'), 'a selected base is copied');
});

test('G-2 Cut file: shared edges are cut once (letters + band, panel rings, connector + die)', () => {
  const { doc: d } = fullJob();
  // what the old Cut Page made: every object's own outline
  const raw = [];
  for (const o of d.pages[0].objects) {
    if (o.type === 'image' || (o.part || '').startsWith('shade-') || ['stone-base', 'stone-margin', 'stone-vase'].includes(o.part)) continue;
    const ps = o.type === 'text' ? L.textToShapes(d, o).map((s) => s.path) : [o.path];
    for (const p of ps) for (const poly of G.flatten(p, H.CUT_TOL)) raw.push({ ...poly, id: o.id });
  }
  const before = prep.doubledLength(raw);
  assert.ok(before > 100, `the old way doubles ${before.toFixed(1)} in of cutting`);
  d.setPage(plotIndex(d));
  const cut = H.collectCutPaths(d);
  const after = prep.doubledLength(cut);
  assert.ok(after < 0.05, `doubled cut on the plot page: ${after.toFixed(3)} in`);
  assert.equal(prep.openShapes(d).length, 0, 'the plot page holds closed pieces only');
  const chk = prep.cutCheck(d);
  assert.equal(chk.pass, true, chk.report);
});

test('G-2b Cut Page: art crossing a panel band is merged into the band (no crossing cuts, black = band + art)', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Flat Top', dieLength: 30, dieHeight: 16, includeBase: false });
  const face = d.add({ type: 'shape', path: G.rect(-10, 4, 10, 12), finish: 'Frost', part: 'panel-fill' });
  const band = d.add({ type: 'shape', path: G.ring(face.path, 0, 0.09), finish: 'Black', part: 'panel-hardline' });
  const art = d.add({ type: 'shape', path: G.ellipse(-10, 12, 1.2, 0.8), finish: 'Black', part: 'art-design' });
  const expected = G.area(G.unionAll([band.path, art.path]));
  prep.plotPage(d);
  const blacks = d.objects.filter((o) => o.finish === 'Black');
  near(blacks.reduce((s, o) => s + G.area(o.path), 0), expected, 0.002, 'black area = band united with the art');
  const cut = H.collectCutPaths(d);
  assert.equal(prep.crossings(cut).length, 0, 'no two cut lines cross');
  assert.ok(prep.doubledLength(cut) < 0.02, 'nothing cut twice');
});

test('G-2a Scaling keeps a hard-line band at 0.09 (rebuilt, still one band)', () => {
  const d = new Doc();
  const s = d.add({ type: 'shape', path: G.rect(0, 0, 4, 6), finish: 'Frost' });
  FT.frostedOutline(d, [s.id]);
  CMD.scale(d, d.objects.map((o) => o.id), 0.5, 0.5, 2, 3);
  const bands = d.objects.filter((o) => o.owner === `shape ${s.id}`);
  assert.equal(bands.length, 1, 'one band');
  const sb = G.bbox(d.get(s.id).path), bb = G.bbox(bands[0].path);
  near(sb.w, 2, 1e-9, 'shape halved');
  near((bb.w - sb.w) / 2, 0.09, 0.001, 'band 0.09 across'); near((bb.h - sb.h) / 2, 0.09, 0.001, 'band 0.09 up and down');
  // scaling only the shape brings its band along too
  CMD.scale(d, [s.id], 2, 2, 2, 3);
  const b2 = G.bbox(d.objects.find((o) => o.owner === `shape ${s.id}`).path);
  near((b2.w - G.bbox(d.get(s.id).path).w) / 2, 0.09, 0.001, 'band rebuilt after scaling the shape alone');
});

test('G-3 Vases: placeholders and vase art never reach the cutter unless picked on purpose', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', addVases: true });
  const imp = A.loadArt('v.svg', require('fs').readFileSync(path.join(FIX, 'standin-vase.svg'), 'utf8'));
  SB.buildStone(d, { style: 'Serp Top', addVases: true }, { mode: 'new' });
  A.addVase(d, '1', imp.shapes);
  assert.ok(!H.collectCutPaths(d).some((p) => ['stone-vase', 'art-vase', 'art-flowers', 'stone-base'].includes(p.part)), 'cut file of the design page leaves them off');
  prep.plotPage(d);
  assert.ok(!d.objects.some((o) => ['stone-vase', 'art-vase'].includes(o.part)), 'Cut Page leaves them off');
});

test('G-4 Join Lines: needs a selection and never touches stone, panel or lettering pieces', () => {
  const { doc: d } = fullJob();
  d.setPage(0);
  const before = d.serialize();
  assert.throws(() => prep.dxfFix(d), /Select the imported art first/);
  assert.equal(d.serialize(), before, 'nothing changed');
  const tagged = d.objects.filter((o) => o.part && !o.part.startsWith('art-')).map((o) => JSON.stringify(o.path || o.text));
  const loose = d.add({ type: 'shape', path: G.polyline([[30, 0], [32, 0], [32, 2], [30, 2], [30, 0.01]]), stroke: { width: 0.003, color: '#000' } });
  prep.dxfFix(d, d.objects.map((o) => o.id));
  const after = d.objects.filter((o) => o.part && !o.part.startsWith('art-')).map((o) => JSON.stringify(o.path || o.text));
  assert.deepEqual(after, tagged, 'every tagged piece unchanged');
  assert.equal(d.get(loose.id), null, 'the loose line work was joined');
});

test('G-5 Specks: deletes only what it showed; never fills letter holes', () => {
  const d = new Doc();
  const a = d.add({ type: 'shape', path: G.rect(0, 0, 0.05, 0.05), finish: 'Black' });
  const b = d.add({ type: 'shape', path: G.rect(1, 0, 1.05, 0.05), finish: 'Black' });
  assert.equal(prep.selectSmall(d, [a.id]), 1, 'one piece deleted');
  assert.equal(d.get(a.id), null); assert.ok(d.get(b.id), 'the unselected speck is still there');
  core.fonts.loadFontFolder(path.join(ROOT, 'fonts'));
  const t = L.addText(d, { text: "Mrs. J. O'Neil, 1:20; i j", font: 'MonuShop Heavy Condensed', capHeight: 0.5, x: 0, y: 5 });
  const [id] = CMD.textToCurves(d, [t.id]);
  const holes = (o) => G.nest(o.path).filter((n) => n.depth % 2 === 1).length;
  const h0 = holes(d.get(id));
  assert.ok(h0 > 0, 'the lettering has counters');
  assert.equal(prep.specks(d, [id]).length, 0, 'whole objects: the lettering is not a speck');
  const pieces = prep.specks(d, [id], 0.09, { pieces: true });
  const info = G.nest(d.get(id).path);
  assert.ok(pieces.every((s) => info[s.sub].depth % 2 === 0), 'no hole is ever offered as a speck');
  prep.deleteSmall(d, [id], 0.09, { pieces: true });
  assert.equal(holes(d.get(id)), h0, 'every letter keeps its counters');
});

test('G-6 Show Polish: only frost art pieces, hit by their real shape; the die is never touched', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', includeBase: false });
  const die = d.die('1');
  const n0 = die.path.length;
  d.add({ type: 'shape', path: [...G.rect(-3, 5, 3, 11), ...G.rect(-2, 6, 2, 10)], finish: 'Black', part: 'art-design' });
  assert.throws(() => FT.knockOut(d, 0, 8), /No frost piece where you clicked/);
  assert.ok(d.get(die.id), 'die still there'); assert.equal(d.get(die.id).finish, 'Polish'); assert.equal(d.get(die.id).path.length, n0);
  // L-shaped frost piece: a click in its empty notch does nothing
  const e = new Doc();
  e.add({ type: 'shape', path: G.rect(0, 0, 10, 10), finish: 'Black' });
  const Lsh = G.polygon([[1, 1], [6, 1], [6, 3], [3, 3], [3, 6], [1, 6]]);
  const fr = e.add({ type: 'shape', path: [...Lsh, ...G.rect(7, 7, 8, 8)], finish: 'Frost' });
  const before = e.serialize();
  assert.throws(() => FT.knockOut(e, 5, 5), /No frost piece where you clicked/);
  assert.equal(e.serialize(), before, 'nothing changed');
  FT.knockOut(e, 2, 2);
  assert.equal(e.get(fr.id).path.length, 1, 'the L itself knocks out when clicked');
});

test('G-7 Flip Sides mirrors each piece about its own stone; stones, chamfers and connectors stay put', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, dropL: 1.5, dropR: 1.5 });
  const die = d.die('1');
  core.tools.chamfer.applyChamfer(d, die, {});
  const corner = d.add({ type: 'shape', path: G.intersection(G.rect(-18, 15, -14, 21), die.path), finish: 'Frost', part: 'art-design' });
  LY.reverseFacings(d, [corner.id]);
  const out = G.area(G.difference(d.get(corner.id).path, d.die('1').path));
  assert.ok(out < 1e-4, `corner piece stays inside the die (outside: ${out})`);
  near(G.bbox(d.get(corner.id).path).cx, 16, 1e-6, 'now on the right corner');
  const faces = () => JSON.stringify(d.objects.filter((o) => o.part === 'shade-chamfer').map((o) => [o.path, o.fill]));
  const f0 = faces(), die0 = JSON.stringify(d.die('1').path);
  LY.reverseFacings(d, d.objects.map((o) => o.id));
  assert.equal(faces(), f0, 'chamfer faces untouched (light side kept)');
  assert.equal(JSON.stringify(d.die('1').path), die0, 'die untouched');
  // two stones, a panel on each: each flips on its own stone, the stones don't trade places
  const e = new Doc();
  SB.buildStone(e, { style: 'Serp Top' });
  SB.buildStone(e, { style: 'Serp Top' }, { mode: 'new' });
  const c1 = G.bbox(e.die('1').path).cx, c2 = G.bbox(e.die('2').path).cx;
  const t1 = L.addText(e, { text: 'ANN', x: c1 - 6, y: 10 }), t2 = L.addText(e, { text: 'BOB', x: c2 - 6, y: 10 });
  const p1 = P.buildPanel(e, [t1.id], {}), p2 = P.buildPanel(e, [t2.id], {});
  LY.reverseFacings(e, e.objects.map((o) => o.id));
  near(G.bbox(e.die('1').path).cx, c1, 1e-9, 'die 1 stays'); near(G.bbox(e.die('2').path).cx, c2, 1e-9, 'die 2 stays');
  near(e.bbox(p1.ids).cx, c1 + 6, 1e-6, 'panel 1 flipped on stone 1');
  near(e.bbox(p2.ids).cx, c2 + 6, 1e-6, 'panel 2 flipped on stone 2');
});

test('G-8 Stretching a panel rebuilds it (lines stay 0.09, lettering keeps its height); condensing text keeps the capital', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 10 });
  const res = P.buildPanel(d, [t.id], { style: 'Single Line' });
  const ring = () => P.panelParts(d, res.panelId).find((o) => o.part === 'panel-hardline');
  const box = (p, odd) => G.unionBox(p.filter((_, i) => (G.nest(p)[i].depth % 2 === 1) === odd).map((sp) => G.bbox([sp])));
  const shown = () => { const f = P.panelParts(d, res.panelId).find((o) => o.part === 'panel-fill'); return f ? G.difference(ring().path, f.path) : ring().path; }; // backing minus the face on it
  const inner0 = box(shown(), true);
  const all = res.ids; // the panel and its lettering, picked together
  const bb = d.bbox(all);
  CMD.scale(d, all, 1.5, 1, bb.cx, bb.cy);
  const inner = box(shown(), true), outer = box(shown(), false);
  near(inner.w, inner0.w * 1.5, 1e-6, 'inner width x1.5');
  near(inner.h, inner0.h, 1e-6, 'inner height unchanged');
  near((outer.w - inner.w) / 2, 0.09, 1e-6, 'hard line 0.09 at the ends'); near((outer.h - inner.h) / 2, 0.09, 1e-6, 'hard line 0.09 top and bottom');
  near(T.measureCap(d.get(t.id)), 1.5, 1e-9, 'lettering still 1.5 in');
  // condensing live text: width only, the capital stays the ordered height
  const u = L.addText(d, { text: 'SMITH', capHeight: 1, x: 0, y: 30 });
  const w0 = G.bbox(T.outline(u)).w;
  CMD.scale(d, [u.id], 0.5, 1, 0, 30);
  const v = d.get(u.id);
  assert.equal(v.type, 'text'); near(v.capHeight, 1, 1e-12, 'capital unchanged'); near(T.measureCap(v), 1, 1e-9, 'measures 1 in');
  near(G.bbox(T.outline(v)).w, w0 * 0.5, 0.001, 'half as wide');
  L.retype(d, u.id, 'SMITHS'); assert.ok(G.bbox(T.outline(d.get(u.id))).w > w0 * 0.5, 'still retypeable');
});

test('G-9 Art Library: centreline art keeps its 0.09 in blast line when fitted', () => {
  const d = new Doc();
  const target = d.add({ type: 'shape', path: G.rect(0, 0, 5, 5) });
  const shapes = [{ path: G.polyline([[0, 10], [0, 0], [10, 0]]), fill: null, stroke: { width: 0.09, color: '#000000' } }];
  const res = A.insertDesign(d, shapes, { targetId: target.id });
  const band = d.get(res.ids[0]);
  const b = G.bbox(band.path);
  const w = thicknessAt(band.path, b.cx, b.y0 + 0.045);
  near(w, 0.09, 0.002, `band ${w.toFixed(4)} in across after the fit (scale ${res.scale.toFixed(3)})`);
  // and scaling it later rebuilds the band at 0.09 too
  CMD.scale(d, res.ids, 0.5, 0.5, b.cx, b.cy);
  const b2 = G.bbox(d.get(res.ids[0]).path);
  near(thicknessAt(d.get(res.ids[0]).path, b2.cx, b2.y0 + 0.045), 0.09, 0.002, 'still 0.09 after a hand resize');
});

test('G-10 Min Line works like the shop\'s Blastable: a reference line brings filled art back to 0.09', () => {
  for (const [m, outer] of [[0.06, 5.03], [0.12, 4.97]]) {
    const d = new Doc();
    const blk = d.add({ type: 'shape', path: G.rect(0, 0, 5, 5), finish: 'Black', part: 'art-design' });
    const fro = d.add({ type: 'shape', path: G.rect(m, m, 5 - m, 5 - m), finish: 'Frost', part: 'art-design' });
    const ref = d.add({ type: 'shape', path: G.polyline([[-m, 2.5], [0, 2.5]]), stroke: { width: 0.003, color: '#000' } });
    const r = FT.blastable(d, [ref.id, blk.id, fro.id], 0.09);
    assert.equal(d.get(ref.id), null, 'reference line removed');
    const bb = G.bbox(d.get(blk.id).path), fb = G.bbox(d.get(fro.id).path);
    near(bb.w, outer, 0.001, `outer box from a ${m} band`);
    near((bb.w - fb.w) / 2, 0.09, 0.001, `band from ${m} ends at 0.09`);
    assert.equal(r.lost, 0, 'nothing vanished');
  }
  // filled art with no reference line: says how, changes nothing
  const e = new Doc();
  const s = e.add({ type: 'shape', path: G.rect(0, 0, 5, 5), finish: 'Black' });
  assert.throws(() => FT.blastable(e, [s.id]), /reference line/);
});

test('G-11 Auto Finish splits combined art and sorts by what is inside what; stone and panel left alone', () => {
  const d = new Doc();
  const one = d.add({ type: 'shape', path: [...G.rect(0, 0, 10, 10), ...G.rect(1, 1, 4, 4), ...G.rect(6, 6, 9, 9)], fill: '#000' });
  const r = FT.fillGreyscale(d, [one.id]);
  const blk = d.get(r.black), fr = d.get(r.frost);
  assert.equal(blk.finish, 'Black'); assert.equal(blk.path.length, 1, 'the outer ring is the black');
  assert.equal(fr.finish, 'Frost'); assert.equal(fr.path.length, 2, 'the two inner pieces are the frost');
  assert.equal(G.pointInPath(fr.path, 2, 2), true);
  // two emblems side by side: both outlines Black, both insides Frost
  const e = new Doc();
  const ids = [G.rect(0, 0, 4, 4), G.rect(1, 1, 3, 3), G.rect(10, 0, 14, 4), G.rect(11, 1, 13, 3)].map((p) => e.add({ type: 'shape', path: p, fill: '#888' }).id);
  const r2 = FT.fillGreyscale(e, ids);
  assert.equal(r2.blacks.length, 2); assert.equal(r2.frosts.length, 2);
  for (const id of r2.frosts) { const o = e.get(id); const c = G.bbox(o.path); assert.ok(r2.blacks.some((b) => G.pointInPath(e.get(b).path, c.cx, c.cy)), 'every frost lies inside an outline'); }
  // die selected with the art: the die keeps its Polish
  const s = new Doc();
  SB.buildStone(s, { style: 'Serp Top', includeBase: false });
  const art = [G.rect(-3, 5, 3, 11), G.rect(-2, 6, 2, 10)].map((p) => s.add({ type: 'shape', path: p, fill: '#000', part: 'art-design' }).id);
  const r3 = FT.fillGreyscale(s, [s.die('1').id, ...art]);
  assert.equal(s.die('1').finish, 'Polish', 'die kept');
  near(G.bbox(s.get(r3.black).path).w, 6, 1e-9, 'the art outline is the black');
});

test('G-12 Join Lines extends ends to meet (no corner cut off) and joins the nearest gap first', () => {
  const d = new Doc();
  const a = d.add({ type: 'shape', path: G.polyline([[0, 4], [0, 0], [3.75, 0]]), stroke: { width: 0.003, color: '#000' } });
  const b = d.add({ type: 'shape', path: G.polyline([[4, 0.25], [4, 4], [0, 4.0001]]), stroke: { width: 0.003, color: '#000' } });
  const r = prep.dxfFix(d, [a.id, b.id]);
  assert.equal(r.stillOpen, 0);
  const pts = G.flatten(d.get(r.ids[0]).path)[0].pts;
  assert.ok(pts.some(([x, y]) => Math.hypot(x - 4, y) < 0.001), 'closes through the corner (4, 0)');
  near(G.area(d.get(r.ids[0]).path), 16, 0.001, 'full 4 x 4 square, no corner cut off');
  assert.ok(r.bridges.length >= 1 && r.bridges.some((x) => x.kind === 'extend'), 'joins listed');
  // an open U (ends 0.8 apart) and a cap 0.08 from its ends: one closed shape, not a U shut on itself
  const e = new Doc();
  const u = e.add({ type: 'shape', path: G.polyline([[0, 1], [0, 0], [0.8, 0], [0.8, 1]]), stroke: { width: 0.003, color: '#000' } });
  const cap = e.add({ type: 'shape', path: G.polyline([[0.8, 1.08], [0.8, 1.5], [0, 1.5], [0, 1.08]]), stroke: { width: 0.003, color: '#000' } });
  const r2 = prep.dxfFix(e, [u.id, cap.id]);
  assert.equal(r2.stillOpen, 0);
  const closedPieces = r2.ids.map((id) => e.get(id)).filter((o) => o.finish).flatMap((o) => o.path);
  assert.equal(closedPieces.length, 1, 'one closed shape');
  near(G.area([closedPieces[0]]), 0.8 * 1.5, 0.001, '0.8 x 1.5');
});

test('G-12a Join Lines colours by nesting: each outline Black, each pocket Frost, emblems kept separate', () => {
  const d = new Doc();
  const ring = (cx) => [G.ellipse(cx, 0, 2, 2), G.ellipse(cx, 0, 1.5, 1.5)].map((p) => p.map((sp) => ({ ...sp, closed: false })));
  const ids = [...ring(0), ...ring(10)].map((p) => d.add({ type: 'shape', path: p, stroke: { width: 0.003, color: '#000' } }).id);
  const r = prep.dxfFix(d, ids);
  const objs = r.ids.map((id) => d.get(id));
  assert.equal(objs.filter((o) => o.finish === 'Black').length, 2, '2 black outlines');
  assert.equal(objs.filter((o) => o.finish === 'Frost').length, 2, '2 frost pockets');
});

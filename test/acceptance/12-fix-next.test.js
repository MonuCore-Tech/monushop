'use strict';
// Fix-next gaps: tools that quietly undo or ignore your work (gap list items 13-22), plus granite pitch
// strips (32) and a grain direction per piece (33).
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const jpeg = require('jpeg-js');
const { assert, near, core, tmpDir, smithStandIn, folders } = require('./helpers');
const { Doc, geom: G, commands: CMD, text: T } = core;
const SB = core.tools.shapeBuilder;
const CH = core.tools.chamfer;
const P = core.tools.panels;
const L = core.tools.lettering;
const FT = core.tools.finishTools;
const GR = core.proof.granite;

const partsOf = (d, res) => P.panelParts(d, res.panelId);
const one = (d, res, part) => partsOf(d, res).find((o) => o.part === part);
const outerBox = (p) => G.unionBox(p.filter((_, i) => G.nest(p)[i].depth % 2 === 0).map((sp) => G.bbox([sp])));
// what shows of a panel's hard line: a filled panel's black backing minus the frost face stacked on it
const band = (d, res) => { const hl = one(d, res, 'panel-hardline'), f = one(d, res, 'panel-fill'); return f ? G.difference(hl.path, f.path) : hl.path; };
const innerBox = (p) => G.unionBox(p.filter((_, i) => G.nest(p)[i].depth % 2 === 1).map((sp) => G.bbox([sp])));

// ---------- 13-15: Stone Builder, Corner Bevel, Frosted Connector ----------
test('G-13 Stone Builder: with stones drawn and nothing picked, OK asks (replace or new) instead of replacing quietly', () => {
  const d = new Doc();
  assert.equal(SB.openState(d, []).mode, 'new', 'empty drawing: OK builds the first stone');
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  SB.buildStone(d, { style: 'Flat Top', dieLength: 24, dieHeight: 18 }, { mode: 'new' });
  const st = SB.openState(d, []);
  assert.equal(st.mode, 'ask', 'two stones, nothing picked: ask first');
  assert.equal(st.stoneId, '2', 'the question names the newest stone');
  const picked = SB.openState(d, [d.die('1').id]);
  assert.equal(picked.mode, 'replace'); assert.equal(picked.stoneId, '1');
  assert.equal(picked.recipe.dieLength, 36, 'opens on the picked stone\'s own recipe');
});

test('G-14 Stone Builder: a die resized by hand keeps its new size when Stone Builder is re-opened', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20, baseLength: 48 });
  const die = d.die('1');
  const b = G.bbox(die.path);
  CMD.scale(d, [die.id], 42 / 36, 1, b.cx, b.y0);
  const r = SB.recipeOf(d, '1');
  near(r.dieLength, 42, 1e-6, 'recipe reads the measured width');
  assert.equal(r.handEdited, true, 'flagged as edited by hand');
  SB.buildStone(d, r, { mode: 'replace', stoneId: '1' });
  near(G.bbox(d.die('1').path).w, 42, 1e-6, 'rebuilding leaves it 42 wide');
});

test('G-15 Corner Bevel and Frosted Connector re-open on the stone\'s own settings, not the preset', () => {
  const d = new Doc();
  SB.buildStone(d, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  const die = d.die('1');
  CH.applyChamfer(d, die, { cutIn: 0.75, runTop: 5, runSide: 4 });
  CH.applyConnector(d, die, { inset: 3, depth: 1.5 });
  const preset = { cutIn: 1, runTop: 6, runSide: 6 };
  const v = CH.dialogValues(d, [die.id], 'chamfer', preset);
  assert.equal(v.cutIn, 0.75); assert.equal(v.runTop, 5); assert.equal(v.runSide, 4);
  const c = CH.dialogValues(d, [d.base('1').id], 'connector', { inset: 2, depth: 1 });
  assert.equal(c.inset, 3); assert.equal(c.depth, 1.5);
  // a stone with neither gets the preset
  SB.buildStone(d, { style: 'Flat Top', dieLength: 24, dieHeight: 18 }, { mode: 'new' });
  assert.equal(CH.dialogValues(d, [d.die('2').id], 'chamfer', preset).cutIn, 1);
});

// ---------- 16-20: Panels ----------
test('G-16 Panels: To Inside builds the lines inward from the chosen shape (polish-margin panels)', () => {
  const d = new Doc();
  const sh = d.add({ type: 'shape', path: G.rect(-6, -3, 6, 3) });
  const res = P.buildPanel(d, [sh.id], { recreate: false, style: 'Double Line', toInside: true });
  const ob = G.unionBox(partsOf(d, res).map((o) => G.bbox(o.path)));
  near(ob.w, 12, 1e-6, 'outer line on the shape (width)'); near(ob.h, 6, 1e-6, 'outer line on the shape (height)');
  const r2 = P.buildPanel(d, [sh.id], { recreate: false, style: 'Double Line', toInside: true, offset: -2 });
  const ob2 = G.unionBox(partsOf(d, r2).map((o) => G.bbox(o.path)));
  near(ob2.w, 8, 1e-6, 'offset -2 inward (width)'); near(ob2.h, 2, 1e-6, 'offset -2 inward (height)');
  // on a Stone Builder die: the outer line lies 2 in inside the die at its centre top
  const e = new Doc();
  SB.buildStone(e, { style: 'Serp Top', dieLength: 36, dieHeight: 20 });
  const die = e.die('1');
  const guide = e.add({ type: 'shape', path: die.path });
  const r3 = P.buildPanel(e, [guide.id], { recreate: false, style: 'Single Line', toInside: true, offset: -2 });
  const ring = one(e, r3, 'panel-hardline');
  near(G.topAt(ring.path, 0), G.topAt(die.path, 0) - 2, 0.002, 'outer line 2 in below the die top at the centre');
  // lettering, To Inside without a fixed width: the lines eat into the clearance, the outside stays put
  const f = new Doc();
  const s = smithStandIn(f, 0.75);
  const a = P.buildPanel(f, [s.id], { style: 'Single Line', toInside: true });
  near(a.width, 7.81, 1e-6, 'outer edge where the inner edge was (7.81)');
});

test('G-17 Panels: lettering stays its own object (Space Lines works, nudging moves one line, Letter Style leaves the lines alone)', () => {
  const d = new Doc();
  const t1 = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 12 });
  const t2 = L.addText(d, { text: '1940 - 2020', capHeight: 1, x: 0, y: 9 });
  const res = P.buildPanel(d, [t1.id, t2.id], { style: 'Single Line' });
  assert.ok(!d.get(t1.id).group, 'lettering is not grouped with its panel');
  // (a) Space Lines inside the panel
  P.spaceLines(d, [t1.id, t2.id], 1);
  near(T.letterBox(d.get(t1.id)).y0 - T.letterBox(d.get(t2.id)).y1, 1, 1e-9, 'gap = the typed value');
  // (c) nudging one line moves only that line
  const ring0 = G.bbox(one(d, res, 'panel-hardline').path);
  const t1x = d.bbox(d.get(t1.id)).cx;
  CMD.move(d, [t2.id], 1, 0);
  near(d.bbox(d.get(t1.id)).cx, t1x, 1e-12, 'the other line stayed');
  near(G.bbox(one(d, res, 'panel-hardline').path).cx, ring0.cx, 1e-12, 'the panel stayed');
  // (b) Letter Style on the panel and its lettering never restyles the panel
  L.setLetterStyle(d, res.ids, 'polish', 0.09);
  const hl = one(d, res, 'panel-hardline');
  assert.equal(hl.finish, 'Black', 'hard line still Black'); assert.ok(!hl.stroke, 'no outline stroke on the hard line');
  assert.equal(d.get(t1.id).finish, 'Polish', 'lettering restyled');
  // the panel still knows its lettering: picking the text and rebuilding replaces that panel
  const before = P.panelParts(d, res.panelId).length;
  const r2 = P.buildPanel(d, [t1.id], { style: 'Double Line' });
  assert.equal(P.panelParts(d, res.panelId).length, 0, 'old panel gone');
  assert.ok(P.panelParts(d, r2.panelId).length >= before, 'rebuilt as Double Line');
  assert.equal(d.objects.filter((o) => P.isPanelPart(o)).length, P.panelParts(d, r2.panelId).length, 'only one panel on the page');
  // the old way is still there when asked for
  const e = new Doc();
  const u = L.addText(e, { text: 'SMITH', capHeight: 1.5, x: 0, y: 12 });
  const g = P.buildPanel(e, [u.id], { style: 'Single Line', groupText: true });
  assert.ok(e.get(u.id).group && e.get(u.id).group === g.groupId, 'Group panel and text box');
});

test('G-18 Spacing: multi-line text is split and spaced; two panels restyle separately; a restyle keeps hand spacing', () => {
  // P3: a two-line text in a panel is split into lines and spaced by Text Spacing
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH\n1920 2000', capHeight: 1.5, x: 0, y: 10 });
  P.buildPanel(d, [t.id], { style: 'Single Line', textSpacing: 0.5 });
  const texts = d.objects.filter((o) => o.type === 'text').sort((a, b) => b.y - a.y);
  assert.equal(texts.length, 2, 'two text objects afterwards');
  near(T.letterBox(texts[0]).y0 - T.letterBox(texts[1]).y1, 0.5, 1e-9, 'gap 0.5');
  near(T.measureCap(texts[1]), 1.5, 1e-9, 'each line keeps its height');
  // P12: Space Lines on one three-line text
  const e = new Doc();
  const abc = L.addText(e, { text: 'A\nB\nC', capHeight: 1, x: 0, y: 10 });
  P.spaceLines(e, [abc.id], 0.75);
  const lines = e.objects.filter((o) => o.type === 'text').sort((a, b) => b.y - a.y);
  assert.equal(lines.length, 3, 'three objects');
  for (let i = 1; i < 3; i++) near(T.letterBox(lines[i - 1]).y0 - T.letterBox(lines[i]).y1, 0.75, 1e-9, `gap ${i}`);
  // P4: two companion panels restyled at once stay two panels, each name where it was
  const f = new Doc();
  const a = L.addText(f, { text: 'ETHEN A.', capHeight: 1.5, x: -10, y: 10 });
  const b = L.addText(f, { text: 'CATHY P.', capHeight: 1.5, x: 10, y: 10 });
  const pa = P.buildPanel(f, [a.id], { style: 'Single Line' });
  const pb = P.buildPanel(f, [b.id], { style: 'Single Line' });
  const ca = f.bbox(f.get(a.id)).cx, cb = f.bbox(f.get(b.id)).cx;
  const res = P.buildPanel(f, [...pa.ids, ...pb.ids], { style: 'Double Line' });
  assert.equal(res.panels.length, 2, 'two panels rebuilt');
  near(f.bbox(f.get(a.id)).cx, ca, 1e-9, 'ETHEN stays'); near(f.bbox(f.get(b.id)).cx, cb, 1e-9, 'CATHY stays');
  assert.equal(f.objects.filter((o) => o.part === 'panel-hardline-outer').length, 2, 'both Double Line');
  // P5: restyling keeps hand spacing and the inner frame
  const g = new Doc();
  const n = L.addText(g, { text: 'SMITH', capHeight: 1.5, x: 0, y: 12 });
  const dt = L.addText(g, { text: '1940 - 2020', capHeight: 1, x: 0, y: 9 });
  const p1 = P.buildPanel(g, [n.id, dt.id], { style: 'Single Line', textSpacing: 0.5 });
  CMD.move(g, [dt.id], 1, 0);
  const x0 = g.bbox(g.get(dt.id)).cx, gap0 = T.letterBox(g.get(n.id)).y0 - T.letterBox(g.get(dt.id)).y1;
  const in0 = innerBox(band(g, p1));
  const p2 = P.buildPanel(g, [...p1.ids], { style: 'Double Line', textSpacing: 0.75 });
  near(g.bbox(g.get(dt.id)).cx, x0, 1e-9, 'the date stays where it was nudged');
  near(T.letterBox(g.get(n.id)).y0 - T.letterBox(g.get(dt.id)).y1, gap0, 1e-9, 'the line gap is unchanged');
  const in1 = innerBox(band(g, p2));
  for (const k of ['x0', 'y0', 'x1', 'y1']) near(in1[k], in0[k], 1e-6, `inner frame ${k} unchanged`);
});

test('G-19 Panels: Frost Line is one filled frost box at the inner size; Filled Panel is on by default', () => {
  const d = new Doc();
  const s = smithStandIn(d, 0.75);
  const fl = P.buildPanel(d, [s.id], { style: 'Frost Line' });
  const parts = partsOf(d, fl);
  assert.equal(parts.length, 1, 'one piece');
  assert.equal(parts[0].part, 'panel-fill'); assert.equal(parts[0].finish, 'Frost');
  near(G.area(parts[0].path), 7.81 * 2.25, 1e-6, 'filled 7.81 x 2.25');
  const e = new Doc();
  const s2 = smithStandIn(e, 0.75);
  const dflt = P.buildPanel(e, [s2.id]);
  const fill = one(e, dflt, 'panel-fill'), hl = one(e, dflt, 'panel-hardline');
  assert.ok(fill, 'frost fill by default');
  const fb = G.bbox(fill.path), hb = G.bbox(hl.path);
  near(fb.w, 7.81, 1e-6); near(fb.h, 2.25, 1e-6); near(hb.w, 7.99, 1e-6); near(hb.h, 2.43, 1e-6);
  // the shop's stack: a solid black backing 0.09 larger, the frost face on top of it
  assert.ok(e.indexOf(hl.id) < e.indexOf(fill.id), 'black backing behind the frost face');
});

test('G-20 Raised Letters: a height change rebuilds the background; in a panel the background stays inside the hard line', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'SMITH', capHeight: 1.5, x: 0, y: 10 });
  L.buildEngaged(d, [t.id]);
  L.setLetterHeight(d, [t.id], 2);
  const bg = d.objects.find((o) => o.part === 'engaged-background');
  const lb = G.bbox(T.outline(d.get(t.id))), bb = G.bbox(bg.path);
  near(bb.w, lb.w + 2 * L.ENGAGED_MARGIN, 1e-6, 'background = letters + margin each side');
  near(bb.h, lb.h + 2 * L.ENGAGED_MARGIN, 1e-6);
  near(G.area(G.intersection(bg.path, T.outline(d.get(t.id)))), 0, 1e-6, 'holes match the new letters');
  // E3: a panel around engaged lettering with descenders and a comma
  const e = new Doc();
  const m = L.addText(e, { text: 'MAY 5, 1950', capHeight: 1.5, x: 0, y: 0, font: 'MonuShop Roman' });
  L.buildEngaged(e, [m.id]);
  const res = P.buildPanel(e, [m.id], { style: 'Single Line' });
  const ebg = e.objects.find((o) => o.part === 'engaged-background');
  const hl = one(e, res, 'panel-hardline');
  const ib = innerBox(band(e, res)), gb = G.bbox(ebg.path);
  assert.ok(gb.x0 >= ib.x0 - 1e-9 && gb.x1 <= ib.x1 + 1e-9 && gb.y0 >= ib.y0 - 1e-9 && gb.y1 <= ib.y1 + 1e-9, 'background inside the hard line');
  near(G.area(G.intersection(ebg.path, band(e, res))), 0, 1e-9, 'no overlap with the hard line');
  void hl;
});

// ---------- 21-22: Bold, Size by Line ----------
test('G-21 Bold: live text is turned into curves and bolded, and the count says so', () => {
  const d = new Doc();
  const t = L.addText(d, { text: 'JOHN', capHeight: 1.5, x: 0, y: 0 });
  const w0 = G.bbox(T.outline(t)).w;
  const area0 = G.area(G.unionAll([T.outline(t)]));
  const r = FT.bold(d, [t.id]);
  assert.equal(r.count, 1, 'one object bolded'); assert.equal(r.converted, 1, 'one text turned into curves');
  assert.ok(!d.objects.some((o) => o.type === 'text'), 'no live text left');
  const sh = d.objects.find((o) => o.type === 'shape');
  near(G.bbox(sh.path).w, w0 + 2 * FT.BOLD_STEP, 0.002, 'grown 0.015 each side');
  assert.ok(G.area(sh.path) > area0, 'letters are heavier');
  assert.equal(sh.finish, 'Black', 'keeps the lettering finish');
});

test('G-22 Size by Line: the reference line is found by what it is, in either pick order; the art is never deleted', () => {
  for (const order of ['line-first', 'art-first']) {
    const d = new Doc();
    const art = d.add({ type: 'shape', path: G.rect(0, 0, 4, 2), finish: 'Frost' });
    const line = d.add({ type: 'shape', path: [{ closed: false, segs: [{ t: 'M', x: 0, y: -1 }, { t: 'L', x: 4, y: -1 }] }], stroke: { width: 0.003, color: '#000' } });
    const ids = order === 'line-first' ? [line.id, art.id] : [art.id, line.id];
    const k = FT.autoSize(d, ids, 10);
    near(k, 2.5, 1e-12, `${order}: scale`);
    assert.ok(d.get(art.id), `${order}: the art still exists`);
    assert.ok(!d.get(line.id), `${order}: the line is gone`);
    near(G.bbox(d.get(art.id).path).w, 10, 1e-9, `${order}: art scaled so the line would be 10`);
  }
  // the old call (line id, objects, length) still works
  const e = new Doc();
  const a2 = e.add({ type: 'shape', path: G.rect(0, 0, 4, 2), finish: 'Frost' });
  const l2 = e.add({ type: 'shape', path: [{ closed: false, segs: [{ t: 'M', x: 0, y: -1 }, { t: 'L', x: 2, y: -1 }] }] });
  FT.autoSize(e, l2.id, [a2.id], 4);
  near(G.bbox(e.get(a2.id).path).w, 8, 1e-9);
  // no reference line at all: refuse, delete nothing
  const f = new Doc();
  const a3 = f.add({ type: 'shape', path: G.rect(0, 0, 4, 2), finish: 'Frost' });
  const a4 = f.add({ type: 'shape', path: G.rect(5, 0, 6, 2), finish: 'Frost' });
  assert.throws(() => FT.autoSize(f, [a3.id, a4.id], 10), /reference line/);
  assert.ok(f.get(a3.id) && f.get(a4.id), 'nothing deleted');
});

// ---------- 32-33: granite pitch strips and grain direction ----------
// A test granite: a banded tile (stripes run left-right) and pitch strips with a marker at one end
function stripedJpeg(file, w, h, fn) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fn(x, y); const k = 4 * (y * w + x); data[k] = data[k + 1] = data[k + 2] = v; data[k + 3] = 255; }
  fs.writeFileSync(file, jpeg.encode({ data, width: w, height: h }, 95).data);
}
function bandedGranite() {
  const dir = tmpDir('granite-banded');
  const g = path.join(dir, 'banded');
  fs.mkdirSync(g, { recursive: true });
  stripedJpeg(path.join(g, 'polish.jpg'), 64, 64, (x, y) => (Math.floor(y / 8) % 2 ? 230 : 30)); // horizontal bands, 1.5 in apart on a 12 in tile
  stripedJpeg(path.join(g, 'frost.jpg'), 16, 16, () => 200);
  stripedJpeg(path.join(g, 'rough.jpg'), 16, 16, () => 120);
  stripedJpeg(path.join(g, 'pitch-h.jpg'), 256, 32, (x) => (x < 32 ? 0 : 250)); // dark marker on the first 3 in of each 24 in strip
  stripedJpeg(path.join(g, 'pitch-v.jpg'), 32, 256, (x, y) => (y < 32 ? 0 : 250));
  fs.writeFileSync(path.join(g, 'granite.json'), JSON.stringify({
    name: 'Banded', tileInches: 12, finishes: { polish: 'polish.jpg', frost: 'frost.jpg', rough: 'rough.jpg' },
    pitching: { h: { file: 'pitch-h.jpg', inches: [24, 3] }, v: { file: 'pitch-v.jpg', inches: [3, 24] } },
  }));
  const lib = GR.loadGraniteLibrary(dir);
  assert.deepEqual(lib.errors, []);
  return lib.granites[0];
}
const pix = (img, px, py) => img.data[4 * (py * img.width + px)];
const at = (img, fr, x, y) => pix(img, Math.floor((x - fr.x0) * img.dpi), Math.floor((fr.y1 - y) * img.dpi));

test('G-32 Granite: pitch strips load from the fill spec and run along a rock-pitch base, repeated not stretched', () => {
  const gr = bandedGranite();
  assert.ok(gr.finishes.pitchH && gr.finishes.pitchV, 'pitchH and pitchV slots');
  assert.deepEqual(gr.pitch.pitchH, { w: 24, h: 3 }); assert.deepEqual(gr.pitch.pitchV, { w: 3, h: 24 });
  assert.deepEqual(GR.validateGranite(gr), []);
  // the real library's spec loads too
  // the real fill library, when this machine has it (the granite folder, or the art collection's granites)
  const real = [folders.granite, folders.assets && path.join(folders.assets, 'monuclip-art', 'granites')].find((f) => f && fs.existsSync(path.join(f, 'india-woodland')));
  if (real) {
    const lib = GR.loadGraniteLibrary(real);
    const iw = lib.granites.find((g) => g.id === 'india-woodland');
    if (iw) assert.ok(iw.finishes.pitchH && iw.pitch.pitchH.w === 24, 'india woodland has its horizontal strip');
  }
  const d = new Doc();
  d.add({ type: 'shape', path: G.rect(0, 0, 54, 6), finish: 'Rock Pitch', part: 'stone-base' });
  const svg = core.proof.svg.renderSvg(d, { view: 'granite', granite: gr });
  assert.match(svg, /<pattern[^>]*width="24"[^>]*>\s*<image[^>]*width="24" height="3"/, 'strip pattern at its true 24 x 3 size');
  // raster: the dark marker repeats every 24 in along the top edge (repeated, not stretched to 54)
  const img = core.proof.raster.rasterize(d, { view: 'granite', granite: gr, dpi: 8, margin: 1 });
  const fr = { x0: -1, y1: 7 };
  assert.ok(at(img, fr, 1.5, 5.5) < 60, 'marker at the start of the strip');
  assert.ok(at(img, fr, 25.5, 5.5) < 60, 'marker again 24 in along (repeated)');
  assert.ok(at(img, fr, 49.5, 5.5) < 60, 'and again at 48 in');
  assert.ok(at(img, fr, 12, 5.5) > 200, 'strip face between markers');
  assert.ok(Math.abs(at(img, fr, 12, 1.5) - 120) < 30, 'below the strip: the rough face');
  // PDF: the strip image placed at 24 x 3 three times
  const pdf = core.proof.pdf.exportPdf(d, { view: 'granite', granite: gr }).toString('latin1');
  assert.equal((pdf.match(/\/Subtype\s*\/Image/g) || []).length, 2, 'rough tile and strip embedded once each');
  const ops = core.proof.pdf.granitePlacements(d, { view: 'granite', granite: gr });
  const strips = ops.filter((o) => o.slot === 'pitchH');
  assert.equal(strips.length, 3, 'three strips across 54 in');
  for (const s of strips) { near(s.w, 24, 1e-9); near(s.h, 3, 1e-9); near(s.y + s.h, 6, 1e-9, 'top edge'); }
});

test('G-33 Granite: each piece keeps its own grain angle and offset, in the screen proof, the PDF and the picture', () => {
  const gr = bandedGranite();
  const d = new Doc();
  const a = d.add({ type: 'shape', path: G.rect(0, 0, 12, 12), finish: 'Polish' });
  const b = d.add({ type: 'shape', path: G.rect(20, 0, 32, 12), finish: 'Polish' });
  assert.equal(CMD.setGrain(d, [b.id], 90, [0.5, 0]), 1, 'Grain tool sets the piece');
  // saved with the object
  const back = Doc.parse(d.serialize());
  assert.equal(back.get(b.id).grainAngle, 90); assert.deepEqual(back.get(b.id).grainOffset, [0.5, 0]);
  // SVG: one pattern per (tile, angle, offset), same 12 in tile size
  const svg = core.proof.svg.renderSvg(d, { view: 'granite', granite: gr });
  const pats = svg.match(/<pattern [^>]*>/g) || [];
  assert.equal(pats.length, 2, 'two patterns for the two directions');
  assert.ok(pats.every((p) => /width="12" height="12"/.test(p)), 'true size at any angle');
  assert.ok(pats.some((p) => /patternTransform="[^"]*rotate\(-90\)/.test(p)), 'the 90 degree piece is turned');
  // raster: bands run left-right on piece a (steady along x, changing along y) and up-down on piece b
  const img = core.proof.raster.rasterize(d, { view: 'granite', granite: gr, dpi: 8, margin: 1 });
  const fr = { x0: -1, y1: 13 };
  const spread = (pts) => Math.max(...pts) - Math.min(...pts);
  const along = (x0, y0, dx, dy) => Array.from({ length: 12 }, (_, i) => at(img, fr, x0 + dx * i, y0 + dy * i));
  assert.ok(spread(along(1, 6.1, 0.8, 0)) < 40, 'piece a: same shade along x');
  assert.ok(spread(along(6.1, 1, 0, 0.8)) > 150, 'piece a: bands along y');
  assert.ok(spread(along(26.1, 1, 0, 0.8)) < 40, 'piece b: same shade along y');
  assert.ok(spread(along(21, 6.1, 0.8, 0)) > 150, 'piece b: bands along x');
  // PDF: the 90 degree piece's tiles are placed turned, the 0 degree piece's square on
  const ops = core.proof.pdf.granitePlacements(d, { view: 'granite', granite: gr });
  const forA = ops.filter((o) => o.id === a.id), forB = ops.filter((o) => o.id === b.id);
  assert.ok(forA.length && forA.every((o) => o.angle === 0 && o.w === 12));
  assert.ok(forB.length && forB.every((o) => o.angle === 90 && o.w === 12));
  // pitch strips ignore the angle
  const e = new Doc();
  e.add({ type: 'shape', path: G.rect(0, 0, 54, 6), finish: 'Rock Pitch', grainAngle: 45 });
  const so = core.proof.pdf.granitePlacements(e, { view: 'granite', granite: gr }).filter((o) => o.slot === 'pitchH');
  assert.ok(so.length && so.every((o) => o.angle === 0), 'strips follow their edge');
});

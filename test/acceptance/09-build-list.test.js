'use strict';
// Build-list items that the acceptance list doesn't spell out with numbers.
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const net = require('net');
const { assert, near, core, blocked, FIX, tmpDir } = require('./helpers');
const { Doc, geom: G, commands: CMD } = core;
const FT = core.tools.finishTools;
const LY = core.tools.layout;

test('B-1 Basics: select, move, scale, node editing, undo, layers; weld / trim / intersect / offset', () => {
  const d = new Doc();
  const a = CMD.addShape(d, 'rect', [0, 0, 4, 2]);
  const b = CMD.addShape(d, 'ellipse', [3, -1, 7, 3]);
  d.get(a.id).finish = 'Frost'; d.get(b.id).finish = 'Frost'; // filled: hit anywhere inside
  assert.deepEqual(CMD.hitTest(d, 3.5, 1), [b.id, a.id], 'frontmost first');
  d.get(a.id).finish = null; d.get(b.id).finish = null; // outline only: hit near the line
  assert.deepEqual(CMD.hitTest(d, 4.02, 1), [a.id]);
  assert.deepEqual(CMD.inMarquee(d, -1, -1, 5, 3), [a.id]);
  CMD.move(d, [a.id], 1, 1); near(d.bbox(a.id).x0, 1, 1e-12, 'moved');
  CMD.scale(d, [a.id], 2, 2, 1, 1); near(d.bbox(a.id).w, 8, 1e-12, 'scaled');
  CMD.moveNode(d, a.id, 0, 2, 1, 1); assert.equal(d.get(a.id).path[0].segs[2].x, 10, 'node moved');
  d.undo(); d.undo(); d.undo(); near(d.bbox(a.id).x0, 0, 1e-12, 'three undos'); d.redo(); near(d.bbox(a.id).x0, 1, 1e-12, 'redo');
  d.undo();
  CMD.setLayer(d, [b.id], 'Art'); assert.equal(d.get(b.id).layer, 'Art'); assert.ok(d.layer('Art'));
  // boolean math on a 4x2 rectangle and a 4x4 circle overlapping 1 in
  const area = (id) => G.area(d.get(id).path);
  const r = () => d.add({ type: 'shape', path: G.rect(0, 0, 4, 2), finish: 'Frost' });
  const c = () => d.add({ type: 'shape', path: G.rect(3, 0, 5, 2), finish: 'Frost' });
  near(area(CMD.boolean(d, [r().id, c().id], 'weld')), 10, 1e-6, 'weld');
  near(area(CMD.boolean(d, [r().id, c().id], 'intersect')), 2, 1e-6, 'intersect');
  const tr = CMD.boolean(d, [r().id, c().id], 'trim'); near(area(tr), 2, 1e-6, 'trim (target = last selected)');
  const off = CMD.offsetShape(d, [r().id], 0.5)[0]; near(d.bbox(off).w, 5, 1e-6, 'offset');
});

test('B-2 Text to outlines from installed fonts (built-in font; MixFont in L-1b)', () => {
  const d = new Doc();
  const t = core.tools.lettering.addText(d, { text: 'SMITH\n1940 - 2020', capHeight: 2, x: 0, y: 10 });
  const ids = CMD.textToCurves(d, [t.id]);
  assert.equal(d.objects.filter((o) => o.type === 'text').length, 0);
  const shape = d.get(ids[0]);
  assert.ok(G.isClosed(shape.path) && shape.path.length >= 10, 'closed letter outlines');
  near(G.bbox(shape.path).y1, 12, 1e-9, 'cap top at baseline + 2');
  assert.ok(core.fonts.listFonts().includes('MonuShop Block'));
  // a font folder that is missing is reported, not a crash
  assert.equal(core.fonts.loadFontFolder(path.join(FIX, 'no-such-folder')).missing, true);
});

test('B-3 Import SVG / DXF / AI', () => {
  const svg = core.io.svg.importSvg(fs.readFileSync(path.join(FIX, 'standin-dogwood.svg'), 'utf8'));
  const sb = G.unionBox(svg.shapes.map((s) => G.bbox(s.path)));
  assert.ok(sb.w > 3.5 && sb.w <= 4 && sb.h <= 4, `SVG at true size (${sb.w} x ${sb.h})`);
  // DXF: loose lines (vendor line work) come in open, Join Lines joins them
  const dxf = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
    ...line(0, 0, 4, 0), ...line(4, 0.002, 4, 3), ...line(4, 3, 0, 3.02), ...line(0, 3, 0, 0.003), '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const imp = core.io.dxf.importDxf(dxf);
  assert.equal(imp.shapes.length, 4);
  const d = new Doc();
  const ids = imp.shapes.map((s) => d.add({ type: 'shape', path: s.path, stroke: { width: 0.003, color: '#000' } }).id);
  const fix = core.cut.prep.dxfFix(d, ids);
  assert.equal(fix.message, '3 gap(s) joined, 1 shape(s) closed, everything is closed');
  // AI (PDF-based): a 2 x 1 in black rectangle drawn in a compressed content stream
  const ai = makePdfAi('0 g 72 72 144 72 re f');
  const aiImp = core.io.ai.importAi(ai);
  const ab = G.unionBox(aiImp.shapes.map((s) => G.bbox(s.path)));
  near(ab.w, 2, 1e-6, 'AI width'); near(ab.h, 1, 1e-6, 'AI height');
});
function line(x1, y1, x2, y2) { return ['0', 'LINE', '8', '0', '10', x1, '20', y1, '11', x2, '21', y2].map(String); }
function makePdfAi(content) {
  const stream = zlib.deflateSync(Buffer.from(content));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
  ];
  let out = '%PDF-1.5\n%AI test\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  offs.push(out.length);
  const head = Buffer.from(out + `4 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`);
  const tail = Buffer.from(`\nendstream\nendobj\ntrailer\n<< /Root 1 0 R /Size 5 >>\n%%EOF\n`);
  return Buffer.concat([head, stream, tail]);
}

test('B-4a Tools: Photo Seat (3 x 4 oval, white face, 0.09 black seat ring)', () => {
  const d = new Doc();
  const res = core.tools.art.ceramicPhoto(d, { center: [0, 10] });
  const frame = d.get(res.frameId), ring = d.get(res.ringId);
  assert.equal(frame.finish, 'White'); assert.equal(ring.finish, 'Black');
  near(G.bbox(frame.path).w, 3, 1e-9); near(G.bbox(frame.path).h, 4, 1e-9);
  near(G.bbox(ring.path).w, 3.18, 0.001); near(G.bbox(ring.path).h, 4.18, 0.001);
  assert.equal(d.groups[res.groupId].name, 'MonuShop Ceramic');
});

test('B-4b Tools: Mirror Copy, Flip Sides, Space Evenly work per stone', () => {
  const d = new Doc();
  core.tools.shapeBuilder.buildStone(d, { style: 'Serp Top' });
  core.tools.shapeBuilder.buildStone(d, { style: 'Roof Top' }, { mode: 'new' });
  const axis2 = G.bbox(d.die('2').path).cx;
  const t = core.tools.lettering.addText(d, { text: 'JOHN', capHeight: 1.5, x: axis2 - 8, y: 10, align: 'center' });
  const made = LY.mirror(d, [t.id]);
  const m = d.get(made[0]);
  near(m.x, axis2 + 8, 1e-9, 'mirrored around stone 2, not the whole layout');
  assert.equal(m.text, 'JOHN', 'live text stays readable');
  LY.reverseFacings(d, [t.id]); near(d.get(t.id).x, axis2 + 8, 1e-9, 'moved to the other side');
  const v = d.add({ type: 'shape', path: G.rect(0, 0, 2, 2) });
  LY.quickDistribute(d, [v.id], [-18, 5], [18, 5]); near(d.bbox(v).cx, 0, 1e-9, 'centred between two clicks');
});

test('B-4c Tools: Auto Finish and Show Polish', () => {
  const d = new Doc();
  const outer = d.add({ type: 'shape', path: G.rect(0, 0, 10, 10), fill: '#333333' });
  const p1 = d.add({ type: 'shape', path: G.rect(1, 1, 4, 4), fill: '#aaaaaa' });
  const p2 = d.add({ type: 'shape', path: G.rect(6, 6, 9, 9), fill: '#aaaaaa' });
  const res = FT.fillGreyscale(d, [outer.id, p1.id, p2.id]);
  assert.equal(d.get(res.black).finish, 'Black'); assert.equal(d.get(res.frost).finish, 'Frost');
  assert.equal(d.get(res.frost).path.length, 2, 'rest combined into one frost piece');
  FT.knockOut(d, 2, 2);
  assert.equal(d.get(res.frost).path.length, 1, 'piece pulled out of the frost');
  assert.equal(d.get(res.black).path.length, 2, 'and combined into the black (a hole: polish shows)');
  assert.equal(G.pointInPath(d.get(res.black).path, 2, 2), false);
});

test('B-4d Tools: Bold 0.015 per side, Hard-Line Border, Size by Line, Min Line, Outline to Shape', () => {
  const d = new Doc();
  const con = d.add({ type: 'shape', path: G.rect(0, 0, 32, 2.472), finish: 'Frost', part: 'panel-connector', name: 'Frosted connector', stoneId: '1' });
  FT.bold(d, [con.id]);
  near(d.bbox(con).w, 32.03, 1e-6, 'bold width'); near(d.bbox(con).h, 2.502, 1e-6, 'bold height');
  assert.equal(d.get(con.id).part, 'panel-connector', 'tags kept');
  const fo = FT.frostedOutline(d, [con.id])[0];
  near(d.bbox(fo).w, 32.03 + 0.18, 1e-6, 'black 0.09 band');
  const line = d.add({ type: 'shape', path: G.polyline([[0, 0], [15.421, 0]]), stroke: { width: 0.003, color: '#000' } });
  const rect = d.add({ type: 'shape', path: G.rect(0, 1, 15.421, 1 + 7.7105) });
  FT.autoSize(d, line.id, [rect.id], 10);
  near(d.bbox(rect).w, 10, 1e-9); near(d.bbox(rect).h, 5, 1e-9); assert.equal(d.get(line.id), null, 'reference line removed');
  const v = d.add({ type: 'shape', path: G.polyline([[0, 20], [5, 20]]), stroke: { width: 0.06, color: '#000' } });
  FT.blastable(d, [v.id]); assert.equal(d.get(v.id).stroke.width, 0.09);
  const made = FT.cuttable(d, [v.id]);
  assert.equal(d.get(v.id), null, 'outline-only original removed');
  const band = made[0]; near(d.bbox(band).h, 0.09, 1e-4, 'cuttable band 0.09 tall'); assert.equal(band.finish, 'Black');
});

test('B-5 Cutter profiles and Send to Cutter (bytes delivered over file / network)', async () => {
  const P = core.cut.profiles;
  assert.equal(P.PROFILES[0].id, 'usb-roll-cutter');
  for (const p of P.PROFILES) assert.deepEqual(P.validateProfile(p), [], p.name);
  const paths = [{ pts: [[0, 0], [1, 0], [1, 1], [0, 1]], closed: true }];
  const out = core.cut.hpgl.writeHpgl(paths, P.getProfile('usb-roll-cutter'));
  assert.match(out.text, /^IN;SP1;\nPU0,0;PD1016,0,1016,1016,0,1016,0,0,20,0;\nPU0,0;SP0;\n$/, '1 in square at 1016 steps/in with 0.02 overcut');
  const rot = core.cut.hpgl.writeHpgl([{ pts: [[0, 0], [2, 0], [2, 1], [0, 1]], closed: true }], { rotate: true, overcut: 0 });
  assert.match(rot.text, /PU0,2032;PD0,0,1016,0,1016,2032,0,2032;/, 'rotated 90 degrees for cutters fed the other way');
  const dir = tmpDir('send');
  const target = path.join(dir, 'cutter-port.plt');
  const r1 = await core.cut.send.sendToCutter(out.text, { kind: 'usb', target });
  assert.equal(fs.readFileSync(target, 'utf8'), out.text); assert.equal(r1.bytes, Buffer.byteLength(out.text));
  // network: a listener inside this test (loopback only) stands in for a network cutter on port 9100
  const got = await new Promise((resolve, reject) => {
    const chunks = [];
    const srv = net.createServer((s) => { s.on('data', (c) => chunks.push(c)); s.on('end', () => { srv.close(); resolve(Buffer.concat(chunks).toString()); }); });
    srv.listen(0, '127.0.0.1', () => core.cut.send.sendToCutter(out.text, { kind: 'network', host: '127.0.0.1', port: srv.address().port }).catch(reject));
  });
  assert.equal(got, out.text);
  await assert.rejects(core.cut.send.sendToCutter(out.text, { kind: 'usb', target: '' }), /No port or share name/);
});

test('B-5b Send to Cutter on a real shop cutter (USB / serial)', (t) => {
  blocked(t, 'needs the shop PC with its cutter attached (the shop checklist: test cut for scale, orientation, overcut, cut order)');
});

test('B-6 Proof: finish-map view, granite view from any library in our fill spec, PDF/JPG export', () => {
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('proof') });
  const pdf = fs.readFileSync(job.files.pdf);
  assert.equal(pdf.slice(0, 8).toString(), '%PDF-1.4'); assert.match(pdf.slice(-8).toString(), /%%EOF/);
  const jpg = fs.readFileSync(job.files.jpg);
  assert.equal(jpg[0], 0xff); assert.equal(jpg[1], 0xd8, 'JPEG');
  // a granite library in our fill spec (name, true tile size, one seamless image per finish)
  const gdir = tmpDir('granite');
  const g = path.join(gdir, 'test-gray');
  fs.mkdirSync(g);
  const jpeg = require('jpeg-js');
  const tile = (v) => jpeg.encode({ width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4, v) }, 90).data;
  for (const s of ['polish', 'frost', 'rough', 'starburst']) fs.writeFileSync(path.join(g, `${s}.jpg`), tile(s === 'polish' ? 60 : 200));
  fs.writeFileSync(path.join(g, 'granite.json'), JSON.stringify({ name: 'Test Gray', tileInches: 12, finishes: { polish: 'polish.jpg', frost: 'frost.jpg', rough: 'rough.jpg', starburst: 'starburst.jpg' } }));
  const lib = core.proof.granite.loadGraniteLibrary(gdir);
  assert.equal(lib.granites.length, 1); assert.deepEqual(lib.errors, []);
  const d = job.doc; d.setPage(0);
  const svg = core.proof.svg.renderSvg(d, { view: 'granite', granite: lib.granites[0] });
  assert.match(svg, /<pattern[^>]*width="12"/, 'granite tiles laid at true size (12 in)');
  const gpdf = core.proof.pdf.exportPdf(d, { view: 'granite', granite: lib.granites[0] });
  assert.match(gpdf.toString('latin1'), /\/DCTDecode/, 'granite photos embedded in the PDF proof');
  const fsvg = core.proof.svg.renderSvg(d, { view: 'finish' });
  assert.match(fsvg, /#e5e5e5/i); assert.match(fsvg, /#b2b2b2/i);
});

test('B-7 Cut prep: Cut Page keeps connectors and panels, drops proof shading; Specks; Remove Doubles', () => {
  const d = new Doc();
  core.tools.shapeBuilder.buildStone(d, { style: 'Roof Top', dropL: 1, dropR: 1, shoulder: 'Scotia', faces: true });
  core.tools.chamfer.applyChamfer(d, d.die('1'), {});
  core.tools.chamfer.applyConnector(d, d.die('1'), {});
  const t = core.tools.lettering.addText(d, { text: 'SMITH', capHeight: 2, x: 0, y: 10 });
  core.tools.panels.buildPanel(d, [t.id], {});
  const res = core.cut.prep.plotPage(d, null, new Date(2026, 11, 4));
  assert.equal(res.name, 'Plot', 'named "Plot", as in the shop\'s reference workflow');
  const parts = d.objects.map((o) => o.part);
  assert.ok(parts.includes('panel-connector') && parts.includes('panel-hardline'));
  assert.ok(!parts.some((p) => (p || '').startsWith('shade-')));
  assert.ok(d.objects.every((o) => o.type === 'shape' && !o.fill && o.stroke.width === 0.003), 'plain outlines');
  d.undo(); assert.equal(d.pages.length, 1, 'one undo removes the page');
});

test('B-8 Library: reads MonuClip from a source that can later be MonuClip storage; PNG laser art left out', () => {
  const src = new core.library.LocalFolderSource(path.join(FIX, 'library'));
  for (const fn of ['list', 'readArt', 'previewPath', 'exists']) assert.equal(typeof src[fn], 'function', fn);
  const idx = core.library.buildIndex(src);
  assert.equal(idx.rows, 3, 'row export (artworks) read');
  assert.ok(idx.items.every((i) => i.row), 'every SVG matched to its row');
  assert.ok(!idx.items.some((i) => i.file.endsWith('.png')));
});

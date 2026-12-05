'use strict';
// Import/export tests: XML, SVG, DXF and .ai (all fixtures built inline).
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const G = require('../../core/geom');
const { Doc } = require('../../core/doc');
const { parseXml } = require('../../core/io/xml');
const { importSvg } = require('../../core/io/svg-import');
const D = require('../../core/io/dxf');
const { importAi } = require('../../core/io/ai-import');

const near = (a, b, tol = 1e-3, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const box = (shape) => G.bbox(shape.path);
const svg = (inner, attrs = '') => `<?xml version="1.0"?><!-- made by hand --><svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;

// ---------- XML ----------
test('xml: elements, attributes, entities, CDATA, comments', () => {
  const r = parseXml('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><a k="1 &amp; 2" q=\'&lt;&#65;&#x42;&gt;\'><!-- hi --><b/>t&quot;x<![CDATA[<raw>]]></a>');
  assert.strictEqual(r.name, 'a');
  assert.strictEqual(r.attrs.k, '1 & 2');
  assert.strictEqual(r.attrs.q, '<AB>');
  assert.strictEqual(r.children.length, 1);
  assert.strictEqual(r.children[0].name, 'b');
  assert.strictEqual(r.text, 't"x<raw>');
});

// ---------- SVG ----------
test('svg: 1in x 2in rect imports as 1 x 2 inches, black fill, at origin', () => {
  const r = importSvg(svg('<rect x="10" y="10" width="96" height="192"/>', 'width="4in" height="4in" viewBox="0 0 384 384"'));
  assert.strictEqual(r.shapes.length, 1);
  const b = box(r.shapes[0]);
  near(b.w, 1); near(b.h, 2); near(b.x0, 0); near(b.y0, 0);
  assert.strictEqual(r.shapes[0].fill, '#000000');
  assert.strictEqual(r.shapes[0].stroke, null);
  assert.strictEqual(r.shapes[0].closed, true);
  near(r.width, 1); near(r.height, 2);
});

test('svg: physical units mm/cm/pt and no-size default of 96 per inch', () => {
  const mm = importSvg(svg('<rect width="25.4" height="50.8"/>', 'width="100mm" height="100mm" viewBox="0 0 100 100"'));
  near(box(mm.shapes[0]).w, 1); near(box(mm.shapes[0]).h, 2);
  const pt = importSvg(svg('<rect width="72" height="36"/>', 'width="144pt" height="144pt" viewBox="0 0 144 144"'));
  near(box(pt.shapes[0]).w, 1); near(box(pt.shapes[0]).h, 0.5);
  const none = importSvg(svg('<rect width="192" height="96"/>'));
  near(box(none.shapes[0]).w, 2); near(box(none.shapes[0]).h, 1);
  const cm = importSvg(svg('<rect width="2.54cm" height="1in"/>'));
  near(box(cm.shapes[0]).w, 1); near(box(cm.shapes[0]).h, 1);
});

test('svg: y is flipped (top of the SVG becomes the highest y)', () => {
  const r = importSvg(svg('<rect id="top" x="0" y="0" width="96" height="96"/><rect id="bottom" x="0" y="192" width="96" height="96"/>'));
  const top = r.shapes.find((s) => s.sourceId === 'top'), bot = r.shapes.find((s) => s.sourceId === 'bottom');
  assert.ok(box(top).y0 > box(bot).y1);
  near(box(bot).y0, 0); near(box(top).y1, 3);
});

test('svg: arcs become cubic curves on the true circle', () => {
  const r = importSvg(svg('<path d="M0 48 A48 48 0 0 1 96 48 Z"/>'));
  const s = r.shapes[0];
  const b = box(s);
  near(b.w, 1); near(b.h, 0.5);
  assert.ok(s.path[0].segs.some((g) => g.t === 'C'));
  // every flattened point lies on the circle centred at (0.5, 0) radius 0.5 (or on the chord)
  for (const p of G.flatten(s.path, 0.0005)[0].pts) {
    const d = Math.hypot(p[0] - 0.5, p[1]);
    assert.ok(Math.abs(d - 0.5) < 0.002 || Math.abs(p[1]) < 1e-6, `off circle ${d}`);
  }
  // large-arc + sweep flags packed without separators
  const r2 = importSvg(svg('<path d="M0,0a50,50 0 1,0 100,0a50,50 0 1,0 -100,0z"/>'));
  near(box(r2.shapes[0]).w, 100 / 96); near(box(r2.shapes[0]).h, 100 / 96);
  const r3 = importSvg(svg('<path d="M0,0a50,50 0 1010,0"/>'));
  assert.ok(r3.shapes[0].path[0].segs.length >= 2);
});

test('svg: relative commands, implicit repeats, H/V, S and T smoothing', () => {
  const r = importSvg(svg('<path d="m0,0 l96,0 0,96 h-96z"/>'));
  const b = box(r.shapes[0]);
  near(b.w, 1); near(b.h, 1);
  assert.strictEqual(r.shapes[0].path[0].closed, true);
  const s = importSvg(svg('<path d="M0 0 C 0 96 96 96 96 0 S 192 -96 192 0"/>'));
  const segs = s.shapes[0].path[0].segs;
  assert.strictEqual(segs.length, 3);
  // reflected control point of S: (2*96-96, 2*0-96) -> x1 = 1in from the left
  near(segs[2].x1 - segs[0].x, 1);
  const t = importSvg(svg('<path d="M0 0 Q 48 96 96 0 T 192 0"/>'));
  assert.strictEqual(t.shapes[0].path[0].segs.length, 3);
  const bt = box(t.shapes[0]);
  near(bt.w, 2); near(bt.h, 1); // peak +0.5 and trough -0.5
  const multiM = importSvg(svg('<path d="M0 0 96 0 96 96"/>'));
  assert.strictEqual(multiM.shapes[0].path[0].segs.length, 3);
});

test('svg: transforms (translate/scale/rotate/matrix/skewX)', () => {
  const r = importSvg(svg('<g transform="translate(96,0)"><rect id="a" width="48" height="48" transform="scale(2)"/></g>' +
    '<rect id="b" width="96" height="192" transform="rotate(90)"/>' +
    '<rect id="c" width="96" height="96" transform="matrix(1 0 0 1 480 0)"/>' +
    '<rect id="d" width="96" height="96" transform="translate(0 480) skewX(45)"/>'));
  const get = (id) => box(r.shapes.find((s) => s.sourceId === id));
  near(get('a').w, 1); near(get('a').h, 1);
  near(get('b').w, 2); near(get('b').h, 1);
  near(get('c').x0 - get('a').x0, 4);
  near(get('d').w, 2); near(get('d').h, 1);
});

test('svg: <style> class rules, style attribute, presentation attributes, inheritance', () => {
  const r = importSvg(svg(
    '<defs><style>.cls-1{fill:#ff0000}.cls-2{fill:none;stroke:#00f;stroke-width:9.6px}</style></defs>' +
    '<rect id="a" class="cls-1" width="96" height="96"/>' +
    '<rect id="b" class="cls-2" x="200" width="96" height="96"/>' +
    '<g fill="#00ff00"><rect id="c" x="400" width="96" height="96"/><rect id="d" x="600" width="96" height="96" style="fill:#123456"/></g>' +
    '<rect id="e" x="800" width="96" height="96" fill="red" class="cls-1" style="fill:white"/>'));
  const get = (id) => r.shapes.find((s) => s.sourceId === id);
  assert.strictEqual(get('a').fill, '#ff0000');
  assert.strictEqual(get('b').fill, null);
  assert.strictEqual(get('b').stroke.color, '#0000ff');
  near(get('b').stroke.width, 0.1, 1e-9);
  assert.strictEqual(get('c').fill, '#00ff00');
  assert.strictEqual(get('d').fill, '#123456');
  assert.strictEqual(get('e').fill, '#ffffff');
});

test('svg: hidden, defs, clipPath, mask skipped; <use> drawn; nested svg; fill-rule kept', () => {
  const r = importSvg(svg(
    '<defs><rect id="tpl" width="96" height="96" fill="#abcdef"/></defs>' +
    '<clipPath id="cp"><rect width="1000" height="1000"/></clipPath><mask id="m"><rect width="999" height="999"/></mask>' +
    '<rect id="hid" width="500" height="500" display="none"/><rect id="vis" width="500" height="500" style="visibility:hidden"/>' +
    '<g style="display:none"><rect width="700" height="700"/></g>' +
    '<use href="#tpl" x="96" y="0"/>' +
    '<svg x="288" y="0" width="96" height="96" viewBox="0 0 10 10"><rect id="n" width="10" height="5"/></svg>' +
    '<path id="eo" fill-rule="evenodd" d="M0 200h96v96h-96z M24 224h48v48h-48z"/>'));
  assert.strictEqual(r.shapes.length, 3);
  const use = r.shapes.find((s) => s.fill === '#abcdef');
  assert.ok(use);
  near(box(use).w, 1);
  const n = r.shapes.find((s) => s.sourceId === 'n');
  near(box(n).w, 1); near(box(n).h, 0.5);
  const eo = r.shapes.find((s) => s.sourceId === 'eo');
  assert.strictEqual(eo.fillRule, 'evenodd');
  assert.strictEqual(eo.path.length, 2);
});

test('svg: circle, ellipse, line, polyline, polygon, rounded rect', () => {
  const r = importSvg(svg('<circle id="c" cx="48" cy="48" r="48"/><ellipse id="e" cx="300" cy="48" rx="96" ry="48"/>' +
    '<line id="l" x1="0" y1="200" x2="96" y2="200" stroke="#000" stroke-width="2"/>' +
    '<polyline id="pl" points="0,300 96,300 96,396" fill="none" stroke="black"/><polygon id="pg" points="200,300 296,300 248,396"/>' +
    '<rect id="rr" x="400" y="300" width="96" height="96" rx="24"/>'));
  const get = (id) => r.shapes.find((s) => s.sourceId === id);
  near(box(get('c')).w, 1); near(box(get('e')).w, 2); near(box(get('e')).h, 1);
  assert.strictEqual(get('l').closed, false);
  assert.strictEqual(get('l').fill, null);
  near(get('l').stroke.width, 2 / 96);
  assert.strictEqual(get('pl').closed, false);
  assert.strictEqual(get('pg').closed, true);
  near(box(get('rr')).w, 1);
  near(G.area(get('rr').path), 1 - (4 - Math.PI) * 0.25 * 0.25, 0.002);
});

test('svg: not an svg gives a warning', () => {
  const r = importSvg('<html></html>');
  assert.strictEqual(r.shapes.length, 0);
  assert.ok(r.warnings.length);
});

// ---------- DXF ----------
function testDoc() {
  const d = new Doc();
  d.add({ type: 'shape', path: G.rect(-18, 0, 18, 20), part: 'stone-die', finish: 'Polish', stoneId: '1' });
  d.add({ type: 'shape', path: G.rect(-24, -6, 24, 0), part: 'stone-base', finish: 'Rock Pitch', stoneId: '1' });
  d.add({ type: 'shape', path: G.ellipse(0, 12, 8, 5), part: 'panel-frostline', finish: 'Frost' });
  d.add({ type: 'shape', path: G.rect(-2, 4, 2, 6), part: 'panel-connector', finish: 'Frost' });
  d.add({ type: 'text', text: 'SMITH', font: 'MonuShop Block', capHeight: 1.5, x: 0, y: 10, align: 'center', style: 'vcut', outline: 0 });
  d.add({ type: 'shape', path: G.ellipse(10, 15, 1, 1), fill: '#000000' }); // untagged art
  d.add({ type: 'shape', path: G.rect(5, 2, 7, 4), part: 'art-design', finish: 'Black' });
  d.add({ type: 'shape', path: G.rect(-18, 18, 18, 20), part: 'shade-chamfer', fill: '#000000', opacity: 0.3 });
  d.add({ type: 'shape', path: G.rect(-30, 0, -26, 8), part: 'stone-vase', finish: 'Polish' });
  d.add({ type: 'shape', path: G.rect(-30, 0, -26, 8), part: 'art-flowers', fill: '#00ff00' });
  d.add({ type: 'image', href: '/nowhere.jpg', x: 0, y: 0, w: 1, h: 1 });
  d.addLayer('Hidden');
  d.layer('Hidden').visible = false;
  d.add({ type: 'shape', path: G.rect(50, 50, 60, 60), part: 'art-design', finish: 'Frost' });
  return d;
}

test('dxf: export is R12 with exactly MonuDraw layers and POLYLINE entities', () => {
  const text = D.exportDxf(testDoc());
  assert.ok(/\$ACADVER\n\s*1\nAC1009/.test(text));
  assert.ok(/\$INSUNITS\n\s*70\n1\n/.test(text));
  assert.deepStrictEqual(D.parseDxfLayers(text), ['0', 'TEXT', 'PANELS', 'ART', 'DIE', 'BASE']);
  assert.deepStrictEqual([...D.dxfEntityLayers(text)].sort(), ['ART', 'BASE', 'DIE', 'PANELS', 'TEXT']);
  assert.ok(!/LWPOLYLINE/.test(text));
  assert.ok(/\nEOF\n$/.test(text));
  assert.ok(/ 10\n-18\.0000\n/.test(text));
});

test('dxf: round trip keeps coordinates within 0.001 in and layers', () => {
  const doc = testDoc();
  const r = D.importDxf(D.exportDxf(doc));
  assert.strictEqual(r.units, 'in');
  const die = r.shapes.filter((s) => s.layer === 'DIE');
  assert.strictEqual(die.length, 1);
  const b = G.bbox(die[0].path);
  near(b.x0, -18); near(b.x1, 18); near(b.y0, 0); near(b.y1, 20);
  assert.strictEqual(die[0].closed, true);
  const base = G.bbox(r.shapes.find((s) => s.layer === 'BASE').path);
  near(base.y0, -6); near(base.w, 48);
  const panels = r.shapes.filter((s) => s.layer === 'PANELS');
  assert.strictEqual(panels.length, 2);
  const oval = G.bbox(panels[0].path);
  near(oval.w, 16, 0.002); near(oval.h, 10, 0.002); near(oval.cy, 12);
  const text = r.shapes.filter((s) => s.layer === 'TEXT');
  const tb = G.unionBox(text.map((s) => G.bbox(s.path)));
  const want = doc.bbox(doc.objects.find((o) => o.type === 'text'));
  near(tb.x0, want.x0); near(tb.x1, want.x1); near(tb.y0, want.y0); near(tb.y1, want.y1);
  assert.strictEqual(r.shapes.filter((s) => s.layer === 'ART').length, 2); // untagged + art-design; hidden layer left out
  // nothing from shade, vase, flowers or the hidden layer
  assert.ok(r.shapes.every((s) => G.bbox(s.path).x0 > -29 && G.bbox(s.path).x1 < 49));
});

const dxf = (entities, units = 1, blocks = '') =>
  ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', String(units), '0', 'ENDSEC',
    ...(blocks ? ['0', 'SECTION', '2', 'BLOCKS', ...blocks, '0', 'ENDSEC'] : []),
    '0', 'SECTION', '2', 'ENTITIES', ...entities, '0', 'ENDSEC', '0', 'EOF'].join('\n');

test('dxf: LWPOLYLINE bulges make true arcs (two half-circles = circle of area pi)', () => {
  const r = D.importDxf(dxf(['0', 'LWPOLYLINE', '8', 'CUT', '90', '2', '70', '1', '10', '0', '20', '0', '42', '1', '10', '2', '20', '0', '42', '1']));
  const s = r.shapes[0];
  assert.strictEqual(s.layer, 'CUT');
  assert.strictEqual(s.closed, true);
  near(G.area(s.path), Math.PI, 0.002);
  const b = G.bbox(s.path);
  near(b.x0, 0); near(b.x1, 2); near(b.y0, -1); near(b.y1, 1);
});

test('dxf: POLYLINE/VERTEX with bulge, LINE stays open, mm units', () => {
  const r = D.importDxf(dxf(['0', 'POLYLINE', '8', 'A', '66', '1', '70', '0',
    '0', 'VERTEX', '8', 'A', '10', '0', '20', '0', '42', '-1', '0', 'VERTEX', '8', 'A', '10', '25.4', '20', '0', '0', 'SEQEND',
    '0', 'LINE', '8', 'B', '10', '0', '20', '0', '11', '50.8', '21', '0'], 4));
  assert.strictEqual(r.units, 'mm');
  const arc = r.shapes.find((s) => s.layer === 'A');
  const b = G.bbox(arc.path);
  near(b.w, 1); near(b.y1, 0.5); near(b.y0, 0); // bulge -1 (clockwise) bows upward
  const line = r.shapes.find((s) => s.layer === 'B');
  assert.strictEqual(line.closed, false);
  near(G.pathLength(line.path), 2);
});

test('dxf: CIRCLE, ARC, ELLIPSE, SPLINE and INSERT', () => {
  const blocks = ['0', 'BLOCK', '8', '0', '2', 'TICK', '10', '0', '20', '0', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '1', '21', '0', '0', 'ENDBLK'];
  const r = D.importDxf(dxf([
    '0', 'CIRCLE', '8', 'C', '10', '5', '20', '5', '40', '2',
    '0', 'ARC', '8', 'R', '10', '0', '20', '0', '40', '1', '50', '0', '51', '90',
    '0', 'ELLIPSE', '8', 'E', '10', '0', '20', '0', '11', '3', '21', '0', '40', '0.5', '41', '0', '42', '6.283185307179586',
    '0', 'SPLINE', '8', 'S', '70', '8', '71', '2', '72', '6', '73', '3', '40', '0', '40', '0', '40', '0', '40', '1', '40', '1', '40', '1',
    '10', '0', '20', '0', '10', '1', '20', '2', '10', '2', '20', '0',
    '0', 'INSERT', '8', 'I', '2', 'TICK', '10', '5', '20', '5', '41', '2', '42', '2', '50', '90',
    '0', 'TEXT', '8', 'T', '1', 'hello',
  ], 1, blocks));
  const get = (l) => r.shapes.find((s) => s.layer === l);
  const c = G.bbox(get('C').path); near(c.w, 4); near(c.cx, 5);
  near(G.area(get('C').path), Math.PI * 4, 0.01);
  const a = get('R'); assert.strictEqual(a.closed, false);
  near(G.pathLength(a.path), Math.PI / 2, 0.002);
  const e = G.bbox(get('E').path); near(e.w, 6); near(e.h, 3);
  assert.strictEqual(get('E').closed, true);
  const s = G.bbox(get('S').path); near(s.w, 2); near(s.y1, 1, 0.002); // quadratic B-spline peak
  const ins = G.bbox(get('I').path); near(ins.x0, 5); near(ins.x1, 5); near(ins.y0, 5); near(ins.y1, 7);
  assert.ok(r.warnings.some((w) => /text/i.test(w)));
});

// ---------- .ai ----------
function buildPdf(content, compress) {
  const data = compress ? zlib.deflateSync(Buffer.from(content, 'latin1')) : Buffer.from(content, 'latin1');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << >> >>',
    Buffer.concat([Buffer.from(`<< /Length 5 0 R${compress ? ' /Filter /FlateDecode' : ''} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]),
    String(data.length),
  ];
  const parts = [Buffer.from('%PDF-1.5\n%\xe2\xe3\n', 'latin1')];
  objs.forEach((o, i) => parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from('\nendobj\n')));
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n'));
  return Buffer.concat(parts);
}
const AI_CONTENT = [
  'q 1 0 0 rg 0 0 72 144 re f Q',
  'q 2 0 0 2 144 0 cm 0 0.5 0 0 k 0 0 m 36 0 l 36 36 l 0 36 l h f* Q',
  '0 G 2 w 300 0 m 300 72 l S',
  '0.5 g 400 0 m 400 72 472 72 472 0 c f',
].join('\n');

test('ai: PDF-based .ai, uncompressed and Flate-compressed content, CTM applied', () => {
  for (const compress of [false, true]) {
    const r = importAi(buildPdf(AI_CONTENT, compress));
    assert.strictEqual(r.shapes.length, 4, JSON.stringify(r.warnings));
    const [red, sq, ln, curve] = r.shapes;
    assert.strictEqual(red.fill, '#ff0000');
    near(G.bbox(red.path).w, 1); near(G.bbox(red.path).h, 2);
    near(G.bbox(red.path).x0, 0); near(G.bbox(red.path).y0, 0);
    near(G.bbox(sq.path).w, 1); near(G.bbox(sq.path).x0, 2);
    assert.strictEqual(sq.fillRule, 'evenodd');
    assert.strictEqual(sq.fill, '#ff80ff');
    assert.strictEqual(ln.fill, null);
    assert.strictEqual(ln.closed, false);
    near(ln.stroke.width, 2 / 72);
    assert.ok(curve.path[0].segs.some((s) => s.t === 'C'));
    assert.strictEqual(curve.fill, '#808080');
  }
});

test('ai: old PostScript-based .ai body after %%EndSetup', () => {
  const ps = ['%!PS-Adobe-3.0', '%%Creator: test 8.0', '%%BeginSetup', '999 999 m 1000 1000 L S', '%%EndSetup',
    'u', '0 g', '0 0 m', '72 0 L', '72 72 L', '0 72 L', 'f', '*u', '0 0 0 1 k', '144 0 m 216 0 L 216 72 L 144 72 L f',
    '160 16 m 200 16 L 200 56 L 160 56 L f', '*U', 'U', '%%Trailer', '%%EOF'].join('\r');
  const r = importAi(Buffer.from(ps, 'latin1'));
  assert.strictEqual(r.shapes.length, 2);
  near(G.bbox(r.shapes[0].path).w, 1);
  assert.strictEqual(r.shapes[0].closed, true);
  assert.strictEqual(r.shapes[1].path.length, 2); // compound path kept together
  assert.strictEqual(r.shapes[1].fill, '#000000');
  near(r.width, 3);
});

test('ai: unknown or empty files return warnings', () => {
  assert.ok(importAi(Buffer.from('hello')).warnings.length);
  const empty = importAi(buildPdf('q Q', true));
  assert.strictEqual(empty.shapes.length, 0);
  assert.ok(empty.warnings.length);
});

'use strict';
// Proof tests: granite library, SVG proof, picture (raster/JPEG) proof and PDF proof.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const jpeg = require('jpeg-js');
const G = require('../../core/geom');
const { Doc } = require('../../core/doc');
const GR = require('../../core/proof/granite');
const { renderSvg } = require('../../core/proof/render-svg');
const { rasterize, exportJpg } = require('../../core/proof/raster');
const { exportPdf, jpegInfo } = require('../../core/proof/pdf');

// ---------- fixtures ----------
function tile(r, g, b, w = 8, h = 8) {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[4 * i] = r; data[4 * i + 1] = g; data[4 * i + 2] = b; data[4 * i + 3] = 255; }
  return jpeg.encode({ data, width: w, height: h }, 95).data;
}
const LIB = fs.mkdtempSync(path.join(os.tmpdir(), 'monushop-granite-'));
const TILE_COLORS = { polish: [40, 40, 40], frost: [200, 160, 120], rough: [120, 120, 120] };
function makeLibrary() {
  const gg = path.join(LIB, 'georgia-gray');
  fs.mkdirSync(gg, { recursive: true });
  for (const [slot, c] of Object.entries(TILE_COLORS)) fs.writeFileSync(path.join(gg, `${slot}.jpg`), tile(...c, slot === 'frost' ? 16 : 8, 8));
  fs.writeFileSync(path.join(gg, 'granite.json'), JSON.stringify({ name: 'Georgia Gray', tileInches: 12, finishes: { polish: 'polish.jpg', frost: 'frost.jpg', rough: 'rough.jpg' } }));
  fs.mkdirSync(path.join(LIB, 'no-json'), { recursive: true });
  const bad = path.join(LIB, 'bad-size');
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, 'granite.json'), JSON.stringify({ name: 'Bad', finishes: { polish: 'missing.jpg' } }));
  const broken = path.join(LIB, 'broken-json');
  fs.mkdirSync(broken, { recursive: true });
  fs.writeFileSync(path.join(broken, 'granite.json'), '{ not json');
}
makeLibrary();
const library = GR.loadGraniteLibrary(LIB);
const georgia = library.granites.find((g) => g.id === 'georgia-gray');

function proofDoc() {
  const d = new Doc();
  d.add({ type: 'shape', path: G.rect(0, 0, 10, 10), part: 'stone-die', finish: 'Polish', stoneId: '1' });
  d.add({ type: 'shape', path: G.rect(2, 2, 8, 8), part: 'panel-fill', finish: 'Frost' });
  d.add({ type: 'shape', path: G.rect(3, 3, 4, 4), part: 'art-design', finish: 'Black' });
  d.add({ type: 'shape', path: G.rect(0, 9, 10, 10), part: 'shade-chamfer', fill: '#000000', opacity: 0.5 });
  d.add({ type: 'text', text: 'SMITH', font: 'MonuShop Block', capHeight: 1.5, x: 5, y: 6, align: 'center', style: 'vcut', outline: 0 });
  d.add({ type: 'shape', path: G.polyline([[0, -1], [10, -1]]), fill: null, stroke: { width: 0.2, color: '#ff0000' } });
  d.addLayer('Hidden');
  d.layer('Hidden').visible = false;
  d.add({ type: 'shape', path: G.rect(100, 100, 110, 110), finish: 'White', part: 'art-design' });
  d.activeLayer = 'Layer 1';
  return d;
}

// ---------- granite ----------
test('granite: library loads good granites and reports problems', () => {
  assert.strictEqual(library.granites.length, 1);
  assert.strictEqual(georgia.name, 'Georgia Gray');
  assert.strictEqual(georgia.tileInches, 12);
  assert.ok(path.isAbsolute(georgia.finishes.frost) && fs.existsSync(georgia.finishes.frost));
  assert.ok(library.errors.some((e) => /no-json/.test(e)));
  assert.ok(library.errors.some((e) => /bad-size.*tileInches/.test(e)));
  assert.ok(library.errors.some((e) => /broken-json/.test(e)));
  const missing = GR.loadGraniteLibrary(path.join(LIB, 'does-not-exist'));
  assert.strictEqual(missing.granites.length, 0);
  assert.ok(missing.errors.length);
});

test('granite: finish slots and Starburst fallback', () => {
  assert.strictEqual(GR.finishSlot('Frost'), 'frost');
  assert.strictEqual(GR.finishSlot('Polish'), 'polish');
  assert.strictEqual(GR.finishSlot('Rock Pitch'), 'rough');
  assert.strictEqual(GR.finishSlot('Rough Rock'), 'rough');
  assert.strictEqual(GR.finishSlot('Starburst'), 'starburst');
  assert.strictEqual(GR.finishSlot('Starburst', georgia), 'rough');
  assert.strictEqual(GR.finishSlot('Black'), null);
  assert.strictEqual(GR.finishSlot('White'), null);
  assert.strictEqual(GR.finishSlot('Nonsense'), null);
});

test('granite: validateGranite', () => {
  assert.deepStrictEqual(GR.validateGranite(georgia), []);
  const p = GR.validateGranite({ name: 'X', finishes: { polish: 'a.gif' } });
  assert.ok(p.some((s) => /tileInches/.test(s)));
  assert.ok(p.some((s) => /frost/.test(s)));
  assert.ok(p.some((s) => /gif|not \.jpg/.test(s)));
});

// ---------- SVG proof ----------
test('renderSvg: finish map view', () => {
  const s = renderSvg(proofDoc(), { title: 'Smith & Sons' });
  assert.ok(s.startsWith('<?xml'));
  assert.ok(/<svg [^>]*width="12in" height="13in"/.test(s), s.slice(0, 300));
  assert.ok(/viewBox="-1 -11 12 13"/.test(s));
  assert.ok(s.includes('fill="#b2b2b2"')); // Polish 178
  assert.ok(s.includes('fill="#e5e5e5"')); // Frost 229
  assert.ok(s.includes('fill="#000000" fill-rule="evenodd" opacity="0.5"')); // shading
  assert.ok(s.includes('stroke="#ff0000" stroke-width="0.2"'));
  assert.ok(s.includes('<title>Smith &amp; Sons</title>'));
  assert.ok(!s.includes('M100 '), 'hidden layer must not be drawn');
  assert.ok(!s.includes('<pattern'));
  const noShade = renderSvg(proofDoc(), { includeShading: false });
  assert.ok(!noShade.includes('opacity="0.5"'));
});

test('renderSvg: granite view uses true-scale patterns', () => {
  const s = renderSvg(proofDoc(), { view: 'granite', granite: georgia });
  const pats = s.match(/<pattern [^>]*>/g) || [];
  assert.strictEqual(pats.length, 2); // polish + frost
  for (const p of pats) { assert.ok(/width="12"/.test(p)); assert.ok(/height="12"/.test(p)); assert.ok(/userSpaceOnUse/.test(p)); }
  assert.ok(/href="file:\/\//.test(s));
  assert.ok(/fill="url\(#granite-polish-\d+\)"/.test(s));
  assert.ok(s.includes('fill="#000000"')); // Black stays solid
  const emb = renderSvg(proofDoc(), { view: 'granite', granite: georgia, embedImages: true });
  assert.ok(emb.includes('href="data:image/jpeg;base64,'));
  assert.throws(() => renderSvg(proofDoc(), { view: 'granite' }));
});

// ---------- picture proof ----------
const px = (img, x, y) => { const k = 4 * (y * img.width + x); return [img.data[k], img.data[k + 1], img.data[k + 2], img.data[k + 3]]; };
// pixel at drawing point (x,y) inches for a frame of x0=-1, y1=11 (margin 1) at dpi
const at = (img, x, y, dpi) => px(img, Math.floor((x + 1) * dpi), Math.floor((11 - y) * dpi));

test('rasterize: finish grays land where the shapes are', () => {
  const img = rasterize(proofDoc(), { dpi: 10 });
  assert.strictEqual(img.width, 120);
  assert.strictEqual(img.height, 130);
  assert.strictEqual(img.data.length, 120 * 130 * 4);
  assert.deepStrictEqual(at(img, 7.5, 2.5, 10), [229, 229, 229, 255]); // Frost panel
  assert.deepStrictEqual(at(img, 1, 1, 10), [178, 178, 178, 255]); // Polish die
  assert.deepStrictEqual(at(img, 3.5, 3.5, 10), [0, 0, 0, 255]); // Black art
  assert.deepStrictEqual(at(img, -0.5, 5, 10), [255, 255, 255, 255]); // margin
  assert.deepStrictEqual(at(img, 1, 9.5, 10), [89, 89, 89, 255]); // 50% black shading over Polish
  const red = at(img, 5, -1, 10); assert.ok(red[0] > 200 && red[1] < 100, `stroke ${red}`);
  // anti-aliased edge: the die's left edge at x=0 falls mid-pixel when the frame is shifted half a pixel
  const edge = rasterize(proofDoc(), { dpi: 10, margin: 1.05, supersample: 4 });
  const e = px(edge, Math.floor(1.05 * 10), Math.floor((11.05 - 1) * 10));
  assert.ok(e[0] > 178 && e[0] < 255, `edge ${e}`);
});

test('rasterize: granite tiles sampled at true scale; Black stays black', () => {
  const img = rasterize(proofDoc(), { view: 'granite', granite: georgia, dpi: 10 });
  const close = (a, b) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= 6);
  assert.ok(close(at(img, 7.5, 2.5, 10), TILE_COLORS.frost), `frost ${at(img, 7.5, 2.5, 10)}`);
  assert.ok(close(at(img, 1, 1, 10), TILE_COLORS.polish), `polish ${at(img, 1, 1, 10)}`);
  assert.deepStrictEqual(at(img, 3.5, 3.5, 10), [0, 0, 0, 255]);
});

test('rasterize: maxPixels lowers resolution; exportJpg makes a JPEG', () => {
  const img = rasterize(proofDoc(), { dpi: 100, maxPixels: 10000 });
  assert.ok(img.width * img.height <= 10100);
  assert.ok(img.warnings.length);
  const jpg = exportJpg(proofDoc(), { dpi: 10 });
  assert.strictEqual(jpg[0], 0xff); assert.strictEqual(jpg[1], 0xd8);
  const back = jpeg.decode(jpg);
  assert.strictEqual(back.width, 120);
  assert.deepStrictEqual(jpegInfo(jpg), { width: 120, height: 130, comps: 3 });
});

// ---------- PDF proof ----------
function checkXref(buf) {
  const s = buf.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.endsWith('%%EOF\n'));
  const sx = /startxref\n(\d+)\n%%EOF\n$/.exec(s);
  assert.ok(sx);
  const xrefAt = +sx[1];
  assert.strictEqual(s.slice(xrefAt, xrefAt + 4), 'xref');
  const head = /^xref\n0 (\d+)\n/.exec(s.slice(xrefAt));
  const count = +head[1];
  let p = xrefAt + head[0].length;
  assert.strictEqual(s.slice(p, p + 20), '0000000000 65535 f \n');
  for (let i = 1; i < count; i++) {
    const entry = s.slice(p + 20 * i, p + 20 * (i + 1));
    assert.ok(/^\d{10} 00000 n \n$/.test(entry), `entry ${i}: ${JSON.stringify(entry)}`);
    const off = parseInt(entry.slice(0, 10), 10);
    assert.strictEqual(s.slice(off, off + `${i} 0 obj`.length), `${i} 0 obj`);
  }
  assert.ok(new RegExp(`/Size ${count}\\b`).test(s));
  return s;
}
function contentOf(s) {
  const m = /\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/.exec(s);
  const start = m.index + m[0].length;
  return zlib.inflateSync(Buffer.from(s.slice(start, start + +m[1]), 'latin1')).toString('latin1');
}

test('exportPdf: finish map with valid xref, compressed vectors, opacity, title', () => {
  const buf = exportPdf(proofDoc(), { title: 'Smith (proof)', lines: ['Georgia Gray', 'Die 3-0 x 0-10'] });
  const s = checkXref(buf);
  assert.ok(/\/MediaBox \[0 0 864 /.test(s)); // 12in wide
  assert.ok(s.includes('/BaseFont /Helvetica'));
  assert.ok(/\/ca 0\.5/.test(s));
  const c = contentOf(s);
  assert.ok(c.includes('f*'));
  assert.ok(c.includes('0.898 0.898 0.898 rg')); // Frost 229
  assert.ok(c.includes('(Smith \\(proof\\)) Tj'));
  assert.ok(c.includes('/GS0 gs'));
  assert.ok(c.includes('1 0 0 RG 0.2 w'));
});

test('exportPdf: granite view embeds each tile JPEG once and clips', () => {
  const buf = exportPdf(proofDoc(), { view: 'granite', granite: georgia });
  const s = checkXref(buf);
  const imgs = s.match(/\/Subtype \/Image [^>]*\/Filter \/DCTDecode/g) || [];
  assert.strictEqual(imgs.length, 2); // polish + frost, each once
  assert.ok(s.includes('/Width 16 /Height 8'));
  assert.ok(s.includes('/Width 8 /Height 8'));
  const raw = fs.readFileSync(georgia.finishes.frost).toString('latin1');
  assert.ok(s.includes(raw), 'JPEG bytes passed through untouched');
  const c = contentOf(s);
  assert.ok(c.includes('W* n'));
  assert.ok(/12 0 0 12 0 0 cm \/Im\d Do/.test(c));
  assert.throws(() => exportPdf(proofDoc(), { view: 'granite' }));
});

test.after(() => { fs.rmSync(LIB, { recursive: true, force: true }); });

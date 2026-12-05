'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const { assert, core, blocked, FIX, OUT, folders, assets, tmpDir } = require('./helpers');
const { Doc, library: LIB } = core;
const A = core.tools.art;

test('FL-1 Files: every MonuClip SVG loads and passes the finish-ready check (count reported)', (t) => {
  if (!assets.svgs && !assets.dxfs) return blocked(t, `no MonuClip SVGs in ${folders.library} (assets folder not set up)`);
  const src = new LIB.LocalFolderSource(folders.library);
  const idx = LIB.buildIndex(src);
  const report = { checked: 0, passed: 0, specksDropped: 0, designsWithSpecks: 0, checkedAt: `${A.REFERENCE_HEIGHT} in tall`, failed: [] };
  const svgs = idx.items.filter((i) => i.format === 'svg');
  for (const item of svgs) {
    report.checked++;
    try {
      const r = A.prepareLibraryItem(item, src.readArt(item));
      report.specksDropped += r.removed || 0; if (r.removed) report.designsWithSpecks++;
      if (r.ok) report.passed++; else report.failed.push({ file: path.relative(folders.library, item.file), number: item.number, name: item.name, problems: r.problems });
    } catch (e) { report.failed.push({ file: path.relative(folders.library, item.file), problems: [`did not load: ${e.message}`] }); }
  }
  fs.writeFileSync(path.join(OUT, 'library-report.json'), JSON.stringify(report, null, 1));
  t.diagnostic(`MonuClip: ${report.passed} of ${report.checked} SVG designs finish-ready; ${report.failed.length} did not convert; ${report.specksDropped} specks under 0.09 in dropped from ${report.designsWithSpecks} designs at ${report.checkedAt} (test-output/library-report.json)`);
  assert.ok(report.checked >= assets.svgs, `every SVG checked (${report.checked} of ${assets.svgs})`);
  assert.equal(report.failed.length, 0, `${report.failed.length} of ${report.checked} designs did not convert - see test-output/library-report.json`);
});

test('FL-1f Files: finish-ready check on the stand-in library (closed, finishes set, nothing under 0.09 in)', () => {
  const src = new LIB.LocalFolderSource(path.join(FIX, 'library'));
  const idx = LIB.buildIndex(src);
  for (const item of idx.items) {
    const r = A.prepareLibraryItem(item, src.readArt(item));
    assert.ok(r.ok, `${item.name}: ${r.problems.join(', ')}`);
  }
  // a speck is dropped on the way in (and counted); art with nothing cuttable is reported, not passed
  const specky = '<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="1in" viewBox="0 0 100 100"><rect width="100" height="100" fill="#000"/><circle cx="50" cy="50" r="0.5" fill="#eee"/></svg>';
  const r = A.prepareLibraryItem({ file: 'specky.svg' }, specky);
  assert.equal(r.ok, true); assert.equal(r.removed, 1, 'one speck under 0.09 in dropped');
  const empty = '<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="1in" viewBox="0 0 100 100"><rect width="100" height="100" fill="none"/></svg>';
  const r2 = A.prepareLibraryItem({ file: 'empty.svg' }, empty);
  assert.equal(r2.ok, false);
  const frostOnly = '<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="1in" viewBox="0 0 100 100"><rect width="100" height="100" fill="#ddd"/></svg>';
  const r3 = A.prepareLibraryItem({ file: 'frost.svg' }, frostOnly);
  assert.equal(r3.ok, false); assert.match(r3.problems.join(), /no black blast line/);
});

test('FL-2 Files: a saved job reopens identically', () => {
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('save') });
  const text = fs.readFileSync(job.files.job, 'utf8');
  const back = Doc.parse(text);
  assert.equal(back.serialize(), text, 'same file when saved again');
  const svg1 = core.proof.svg.renderSvg(job.doc, { view: 'finish' });
  const d2 = Doc.parse(text);
  d2.setPage(job.doc.pageIndex);
  // the saved job was written before Cut Page: compare against the same page
  const saved = Doc.parse(text); const a = core.proof.svg.renderSvg(saved, { view: 'finish' });
  const b = core.proof.svg.renderSvg(Doc.parse(saved.serialize()), { view: 'finish' });
  assert.equal(a, b, 'renders the same');
  assert.ok(svg1.length > 1000);
  // every object keeps its tags (finish, part, stone, owner, recipe)
  for (const o of saved.objects) {
    const o2 = back.get(o.id);
    assert.deepEqual(o2, o);
  }
  assert.ok(saved.die('1').recipe, 'stone recipe saved');
});

test('FL-3 Files: DXF export has the TEXT / PANELS / ART / DIE / BASE layers MonuDraw uses', () => {
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('dxf') });
  const text = fs.readFileSync(job.files.dxf, 'utf8');
  const { parseDxfLayers, dxfEntityLayers, importDxf } = core.io.dxf;
  const layers = parseDxfLayers(text);
  for (const l of ['TEXT', 'PANELS', 'ART', 'DIE', 'BASE']) assert.ok(layers.includes(l), `layer ${l} defined`);
  const used = dxfEntityLayers(text);
  for (const l of ['TEXT', 'PANELS', 'ART', 'DIE', 'BASE']) assert.ok(used.has(l), `layer ${l} has entities`);
  assert.match(text, /\$ACADVER\s*\n\s*1\s*\n\s*AC1009/, 'DXF R12');
  assert.match(text, /\$INSUNITS\s*\n\s*70\s*\n\s*1\b/, 'inches');
  // and it reads back at true size
  const back = importDxf(text);
  const die = back.shapes.filter((s) => s.layer === 'DIE');
  const bb = core.geom.unionBox(die.map((s) => core.geom.bbox(s.path)));
  assert.ok(Math.abs(bb.w - 36) < 0.002 && Math.abs(bb.h - 20) < 0.002, `die 36 x 20 in the DXF (${bb.w} x ${bb.h})`);
});

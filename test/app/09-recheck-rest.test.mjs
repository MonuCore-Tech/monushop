// Re-check in the real window the rest of the shop's gap list (items 2-29 not covered in 08). Each test clicks
// the toolbar, the top bar and the dialogs the way the shop does, then checks the job.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { withApp, launch, assert, near, tmp } from './helpers.mjs';

const svgFile = (dir, name, body, size = 10) => { const f = path.join(dir, name); fs.writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" width="${size}in" height="${size}in" viewBox="0 0 ${size} ${size}">${body}</svg>`); return f; };
const parts = async (app, re) => (await app.objects()).filter((o) => re.test(o.part || ''));
const onPlot = (app, fn) => app.eval(`(() => { const MS = window.MS, d = MS.doc, P = MS.core.cut.prep, H = MS.core.cut.hpgl, G = MS.core.geom; const i = MS.cutPageIndex(d), cur = d.pageIndex; d.setPage(i); try { return (${fn})(d, P, H, G); } finally { d.setPage(cur); } })()`);

// ---------------------------------------------------------------- cut
test('G-2 Cut Page: art over the die panel\'s band merges into it; every line is cut once, none cross', async () => {
  await withApp('g2-cut-once', async (app) => {
    await app.buildStone();
    await app.clickDie(); await app.tool('DP'); await app.prompt('2');
    const face = (await parts(app, /panel-fill/))[0];
    // a black ornament across the band on the panel's left side
    await app.tool('Ellip'); await app.dragFrom(face.box.x0 - 1, face.box.cy - 1, face.box.x0 + 1, face.box.cy + 1); await app.tool('Blk');
    await app.w.keyboard.press('Escape');
    await app.tool('CT'); await app.tool('CC');
    assert.match(await app.dialog('Cut Check').innerText(), /PASS/);
    const r = await onPlot(app, (d, P, H) => { const cut = H.collectCutPaths(d); return { crossings: P.crossings(cut).length, doubled: P.doubledLength(cut), blacks: d.objects.filter((o) => o.finish === 'Black').length }; });
    assert.equal(r.crossings, 0, 'no cut lines cross'); assert.ok(r.doubled < 0.02, `nothing cut twice (${r.doubled} in)`);
    assert.equal(r.blacks, 1, 'band and ornament are one black piece');
    await app.shot('g2-cut-once');
  });
});

test('G-2a Resizing a hard-line border keeps its band at 0.09', async () => {
  await withApp('g2a-band', async (app) => {
    await app.rect(-4, 4, 4, 10);
    await app.tool('Fro'); await app.tool('HB');
    await app.marquee(-6, 2, 6, 12);
    await app.size({ w: 4 }, true);
    const objs = await app.objects();
    const face = objs.find((o) => o.finish === 'Frost'), band = objs.find((o) => o.finish === 'Black');
    near(face.box.w, 4 - 0.18, 0.01, 'resized');
    near((band.box.w - face.box.w) / 2, 0.09, 0.002, 'band still 0.09');
  });
});

test('G-3 Vase blocks and vase art never reach the plot page', async () => {
  await withApp('g3-vases-off', async (app) => {
    await app.buildStone({ 'Add vases': true });
    assert.ok((await parts(app, /stone-vase/)).length === 2, 'Stone Builder drew vase blocks');
    await app.marquee(-40, -10, 40, 30);
    await app.tool('CT');
    const plot = await app.objects();
    assert.ok(!plot.some((o) => /vase/.test(o.part || '')), 'no vases on the plot page, even with everything picked');
  });
});

test('G-4 Join Lines with nothing picked asks for a selection and changes nothing', async () => {
  await withApp('g4-join-none', async (app) => {
    await app.buildStone(); await app.addText('SMITH', 0, 12);
    await app.w.keyboard.press('Escape');
    const before = await app.eval(() => window.MS.doc.serialize());
    await app.tool('JL');
    assert.match(await app.status(), /Select/i);
    assert.equal(await app.eval(() => window.MS.doc.serialize()), before, 'nothing changed');
  });
});

test('G-5 Specks deletes only the picked specks it showed, and lettering keeps its letter holes', async () => {
  await withApp('g5-specks', async (app) => {
    const a = await app.rect(0, 0, 2, 2); await app.tool('Blk'); await app.size({ w: 0.05, h: 0.05 });
    const b = await app.rect(4, 0, 6, 2); await app.tool('Blk'); await app.size({ w: 0.05, h: 0.05 });
    await app.eval((id) => window.MS.select([id]), a);
    await app.tool('SK');
    await app.press('Specks', 'Delete them');
    const ids = (await app.objects()).map((o) => o.id);
    assert.ok(!ids.includes(a) && ids.includes(b), 'only the picked speck went');
    // small lettering, turned to curves, Shift-Specks: letter holes are never offered or filled
    await app.w.fill('#pb-cap', '0.5'); await app.w.keyboard.press('Escape');
    const t = await app.addText('ABOD 80', 0, 6);
    await app.tool('Curv');
    const holes = () => app.eval(() => { const G = window.MS.core.geom; const o = window.MS.doc.get(window.MS.sel[0]); return G.nest(o.path).filter((n) => n.depth % 2 === 1).length; });
    const h0 = await holes();
    assert.ok(h0 >= 5, `letters have holes (${h0})`);
    await app.tool('SK', ['Shift']);
    if (await app.hasDialog('Specks')) await app.press('Specks', 'Delete them');
    assert.equal(await holes(), h0, 'every hole kept');
    void t;
  });
});

test('G-6 Show Polish clicked on the die (no frost art there) leaves the die alone', async () => {
  await withApp('g6-knockout', async (app) => {
    await app.buildStone();
    const die0 = await app.eval(() => JSON.stringify(window.MS.doc.objects.find((o) => o.part === 'stone-die')));
    await app.tool('SP');
    await app.clickAt(0, 10);
    assert.match(await app.status(), /No frost piece/);
    assert.equal(await app.eval(() => JSON.stringify(window.MS.doc.objects.find((o) => o.part === 'stone-die'))), die0, 'die untouched');
  });
});

// ---------------------------------------------------------------- panels and lettering
async function lettered(app, text = 'SMITH', y = 10) { await app.buildStone(); return app.addText(text, 0, y); }
const capOf = (app, id) => app.eval((id) => window.MS.core.text.measureCap(window.MS.doc.get(id)), id);
const band = async (app) => { const p = await parts(app, /panel-(fill|hardline)$/); const f = p.find((o) => o.part === 'panel-fill'), h = p.find((o) => o.part === 'panel-hardline'); return { f, h, x: (h.box.w - f.box.w) / 2, y: (h.box.h - f.box.h) / 2 }; };

test('G-8 Stretching a panel with its lettering: the lettering keeps its height, the hard line stays 0.09', async () => {
  await withApp('g8-stretch', async (app) => {
    const id = await lettered(app);
    const cap0 = await capOf(app, id);
    await app.tool('PN'); await app.press('Panel Maker', 'Build Panel'); await app.press('Panel Maker', 'Close');
    const b0 = await band(app);
    // the panel and its lettering picked together (a drag box would start on the die and move it)
    await app.eval((ids) => window.MS.select(ids), [b0.f.id, b0.h.id, id]);
    await app.size({ w: b0.h.box.w * 1.5 });
    const b1 = await band(app);
    near(b1.h.box.w, b0.h.box.w * 1.5, 0.3, 'panel stretched');
    near(b1.x, 0.09, 0.002, 'hard line 0.09 at the ends'); near(b1.y, 0.09, 0.002, 'and top and bottom');
    near(await capOf(app, id), cap0, 1e-6, 'lettering kept its height');
  });
});

test('G-9 Art Library fits line art to a picked shape and its blast line stays 0.09', async () => {
  const lib = tmp('lib');
  svgFile(lib, 'LineArt.svg', '<polyline points="1,9 1,1 9,1" fill="none" stroke="#000" stroke-width="0.09"/>');
  await withApp('g9-fit', { settings: { libraryFolder: lib } }, async (app) => {
    await app.rect(-3, 4, 3, 10);
    await app.tool('Art');
    await app.dialog('Art Library').locator('.picker-cell').first().click();
    await app.wait(300);
    const r = await app.eval(() => { const G = window.MS.core.geom, d = window.MS.doc; const o = d.objects.find((x) => x.part === 'art-design' && x.recipe && x.recipe.centerline); const len = G.flatten(o.recipe.centerline).reduce((s, q) => s + q.pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - q.pts[i][0], p[1] - q.pts[i][1]), 0), 0); return { area: G.area(o.path), len, box: G.bbox(o.path) }; });
    assert.ok(r.box.w > 4.5 && r.box.w < 5.4, `fitted to 85% of the shape (${r.box.w})`);
    near(r.area / r.len, 0.09, 0.006, 'line width = area / length');
  });
});

test('G-10 Min Line: a reference line across a thin band brings the art back to 0.09', async () => {
  await withApp('g10-minline', async (app) => {
    await app.rect(0, 0, 5, 5); await app.tool('Blk'); await app.size({ x: 2.5, y: 2.5, w: 5, h: 5 });
    await app.rect(1, 1, 4, 4); await app.tool('Fro'); await app.size({ x: 2.5, y: 2.5, w: 4.88, h: 4.88 });
    await app.tool('Line'); await app.dragFrom(-3, 2.5, 3, 2.5); await app.tool('Pick');
    await app.size({ x: -0.03, y: 2.5, w: 0.06 });
    const line = (await app.sel())[0];
    // the reference line first, then the art (a 0.06 in band is under a pixel wide at this zoom: picked by id)
    await app.eval((id) => { const d = window.MS.doc; window.MS.select([id, ...d.objects.filter((o) => o.finish).map((o) => o.id)]); }, line);
    assert.equal((await app.sel()).length, 3);
    await app.tool('ML');
    const objs = await app.objects();
    assert.ok(!objs.some((o) => o.id === line), 'reference line removed');
    const blk = objs.find((o) => o.finish === 'Black'), fro = objs.find((o) => o.finish === 'Frost');
    near((blk.box.w - fro.box.w) / 2, 0.09, 0.002, 'band now 0.09');
  });
});

test('G-11 Auto Finish on a combined emblem: the outline Black, the pieces inside it Frost', async () => {
  const lib = tmp('lib');
  svgFile(lib, 'Emblem.svg', '<path fill="#000" fill-rule="evenodd" d="M0 0H10V10H0Z M1 1H4V4H1Z M6 6H9V9H6Z"/>');
  await withApp('g11-auto-finish', { settings: { libraryFolder: lib, insertDesign: { setFinishes: false } } }, async (app) => {
    await app.tool('Art');
    await app.dialog('Art Library').locator('.picker-cell').first().click();
    await app.wait(300);
    await app.tool('AF');
    const objs = (await app.objects()).filter((o) => o.part === 'art-design');
    const blk = objs.filter((o) => o.finish === 'Black'), fro = objs.filter((o) => o.finish === 'Frost');
    assert.equal(blk.length, 1, 'one black outline'); assert.ok(fro.length >= 1, 'frost inside');
    const inner = await app.eval((ids) => ids.reduce((n, id) => n + window.MS.doc.get(id).path.length, 0), fro.map((o) => o.id));
    assert.equal(inner, 2, 'both inner pieces are frost');
  });
});

async function joinLinesApp(name, body, fn) {
  const dir = tmp('dxf');
  const f = svgFile(dir, `${name}.svg`, body);
  await withApp(name, async (app) => {
    await app.nextFile(f);
    await app.menu('import');
    await app.wait(300);
    await app.tool('JL');
    await app.closeDialogs();
    await fn(app);
  });
}
test('G-12 Join Lines runs the ends on to meet at the corner (no corner cut off)', async () => {
  await joinLinesApp('g12-join', '<polyline points="0,6 0,10 3.75,10" fill="none" stroke="#000" stroke-width="0.003"/><polyline points="4,9.75 4,6 0,5.9999" fill="none" stroke="#000" stroke-width="0.003"/>', async (app) => {
    const closed = await app.eval(() => { const G = window.MS.core.geom; return window.MS.doc.objects.filter((o) => o.path && G.isClosed(o.path)).map((o) => G.area(o.path)); });
    assert.ok(closed.some((a) => Math.abs(a - 16) < 0.01), `a full 4 x 4 square (areas ${closed})`);
  });
});

test('G-12a Join Lines colours by nesting: outlines Black, pockets Frost, two emblems kept apart', async () => {
  const sq = (x, s) => `<polyline points="${x},${5 - s} ${x + 2 * s},${5 - s} ${x + 2 * s},${5 + s} ${x},${5 + s} ${x},${5 - s + 0.001}" fill="none" stroke="#000" stroke-width="0.003"/>`;
  await joinLinesApp('g12a-nesting', sq(0, 2) + sq(0.5, 1.5) + sq(6, 2) + sq(6.5, 1.5), async (app) => {
    const objs = await app.objects();
    assert.equal(objs.filter((o) => o.finish === 'Black').length, 2, 'two black outlines');
    assert.equal(objs.filter((o) => o.finish === 'Frost').length, 2, 'two frost pockets');
  });
});

// ---------------------------------------------------------------- stone tools
test('G-13 Stone Builder OK with stones drawn and nothing picked asks before replacing', async () => {
  await withApp('g13-ask', async (app) => {
    await app.buildStone();
    await app.w.keyboard.press('Escape');
    const before = await app.eval(() => window.MS.doc.serialize());
    await app.tool('ST'); await app.fill('Stone Builder', 'Die length', '30');
    await app.press('Stone Builder', 'OK');
    assert.ok(await app.w.locator('.dialog .buttons button:has-text("Replace stone 1")').count(), 'asks: replace or add');
    assert.equal(await app.eval(() => window.MS.doc.serialize()), before, 'nothing replaced yet');
  });
});

test('G-14 A die resized by hand keeps its size when Stone Builder is re-opened and OK\'d', async () => {
  await withApp('g14-hand-size', async (app) => {
    await app.buildStone();
    await app.clickDie(); await app.size({ w: 40 });
    await app.clickDie(); await app.tool('ST');
    assert.equal(await app.dialog('Stone Builder').locator('label:text-is("Die length") + input').inputValue(), '40');
    await app.press('Stone Builder', 'OK');
    near((await parts(app, /stone-die/))[0].box.w, 40, 0.01, 'still 40');
  });
});

test('G-15 Corner Bevel and Frosted Connector re-open on the stone\'s own settings', async () => {
  await withApp('g15-reopen', async (app) => {
    await app.buildStone();
    await app.clickDie(); await app.tool('CB'); await app.fill('Corner Bevel', 'Cut-in', '2'); await app.press('Corner Bevel', 'Apply');
    await app.clickDie(); await app.tool('CB');
    assert.equal(await app.dialog('Corner Bevel').locator('label:text-is("Cut-in") + input').inputValue(), '2');
    await app.press('Corner Bevel', 'Cancel');
    await app.clickDie(); await app.tool('FC'); await app.fill('Frosted Connector', 'Inset from sides', '3'); await app.press('Frosted Connector', 'Apply');
    await app.clickDie(); await app.tool('FC');
    assert.equal(await app.dialog('Frosted Connector').locator('label:text-is("Inset from sides") + input').inputValue(), '3');
  });
});

test('G-16 To Inside on a drawn shape: the lines run inward, the black sits on the shape', async () => {
  await withApp('g16-inside', async (app) => {
    await app.buildStone();
    const rid = await app.rect(-5, 6, 5, 12);
    const r = (await app.objects()).find((o) => o.id === rid);
    await app.tool('PN'); await app.fill('Panel Maker', 'To Inside', true); await app.press('Panel Maker', 'Build Panel');
    const b = await band(app);
    near(b.h.box.w, r.box.w, 0.002, 'black on the shape (width)'); near(b.h.box.h, r.box.h, 0.002, 'height');
    near(b.x, 0.09, 0.002, 'face 0.09 inside');
  });
});

test('G-17 Lettering in a panel: nudging one line moves just it; Letter Style leaves the panel lines Black', async () => {
  await withApp('g17-panel-lines', async (app) => {
    await app.buildStone();
    await app.tool('TB'); await app.press('Text Blocks', 'Name Block');
    await app.tool('PN'); await app.press('Panel Maker', 'Build Panel'); await app.press('Panel Maker', 'Close');
    const texts = (await app.objects()).filter((o) => o.type === 'text');
    assert.equal(texts.length, 3, 'the block was split into its lines');
    const p0 = JSON.stringify(await parts(app, /^panel-/));
    await app.eval((id) => window.MS.select([id]), texts[0].id);
    await app.w.keyboard.press('ArrowRight');
    assert.equal(JSON.stringify(await parts(app, /^panel-/)), p0, 'the panel did not move');
    near((await app.objects()).find((o) => o.id === texts[0].id).box.cx - texts[0].box.cx, 0.125, 1e-6, 'the line moved 1/8 in');
    const hl = (await parts(app, /panel-hardline/))[0];
    await app.eval(() => window.MS.select(window.MS.doc.objects.filter((o) => o.type === 'text' || /^panel-/.test(o.part || '')).map((o) => o.id)));
    await app.tool('LT');
    await app.dialog('Lettering').locator('select').first().selectOption('polish');
    void hl;
    await app.press('Lettering', 'Apply style');
    assert.equal((await parts(app, /panel-hardline/))[0].finish, 'Black', 'hard line still Black');
    assert.ok((await app.objects()).filter((o) => o.type === 'text').every((o) => o.finish === 'Polish'), 'the lettering is Polish');
  });
});

test('G-18 Panel Maker on several lines spaces them by Text Spacing; two panels restyle separately', async () => {
  await withApp('g18-spacing', async (app) => {
    await app.buildStone();
    await app.tool('TB'); await app.press('Text Blocks', 'Name Block');
    await app.tool('PN'); await app.fill('Panel Maker', 'Text spacing', '0.5'); await app.press('Panel Maker', 'Build Panel'); await app.press('Panel Maker', 'Close');
    const gaps = await app.eval(() => { const T = window.MS.core.text; const ts = window.MS.doc.objects.filter((o) => o.type === 'text').map((t) => T.letterBox(t)).sort((a, b) => b.y1 - a.y1); return ts.slice(1).map((b, i) => ts[i].y0 - b.y1); });
    gaps.forEach((g) => near(g, 0.5, 1e-6, 'gap'));
    // a second panel elsewhere, then both faces picked and restyled together: still two panels
    await app.w.keyboard.press('Escape');
    await app.addText('JONES', 0, 3);
    await app.tool('PN'); await app.press('Panel Maker', 'Build Panel');
    const faces = (await parts(app, /panel-fill/)).map((o) => o.id);
    await app.eval((ids) => window.MS.select(ids), faces);
    await app.fill('Panel Maker', 'Style', 'Double Line'); await app.press('Panel Maker', 'Build Panel');
    const keys = await app.eval(() => [...new Set(window.MS.doc.objects.filter((o) => /^panel-/.test(o.part || '')).map((o) => o.recipe.panel))].length);
    assert.equal(keys, 2, 'two panels');
  });
});

test('G-19 Panel Maker: Filled Panel is on to start; Frost Line is one filled frost box', async () => {
  await withApp('g19-frost-line', async (app) => {
    await lettered(app);
    await app.tool('PN');
    assert.equal(await app.dialog('Panel Maker').locator('label:text-is("Filled Panel") + input').isChecked(), true, 'Filled Panel on');
    await app.fill('Panel Maker', 'Style', 'Frost Line'); await app.press('Panel Maker', 'Build Panel');
    const p = await parts(app, /^panel-/);
    assert.equal(p.length, 1); assert.equal(p[0].finish, 'Frost'); assert.equal(p[0].part, 'panel-fill');
  });
});

test('G-20 Raised Letters: a new letter height rebuilds the background around the letters', async () => {
  await withApp('g20-raised', async (app) => {
    const id = await lettered(app);
    await app.tool('RL');
    await app.eval((id) => window.MS.select([id]), id);
    await app.w.fill('#pb-cap', '2'); await app.w.press('#pb-cap', 'Enter'); await app.wait(200);
    const r = await app.eval((id) => { const d = window.MS.doc, G = window.MS.core.geom, T = window.MS.core.text; const bg = d.objects.find((o) => o.part === 'engaged-background'); return { bg: G.bbox(bg.path), t: G.bbox(T.outline(d.get(id))), m: window.MS.core.tools.lettering.ENGAGED_MARGIN }; }, id);
    near(r.bg.w, r.t.w + 2 * r.m, 1e-4, 'background follows the new height (width)'); near(r.bg.h, r.t.h + 2 * r.m, 1e-4, 'height');
  });
});

test('G-21 Thicken (TK) on live lettering turns it into curves first and says so', async () => {
  await withApp('g21-bold', async (app) => {
    await lettered(app);
    await app.tool('TK');
    assert.match(await app.status(), /Bolded 1 piece.*turned into curves/);
    assert.equal((await app.objects()).filter((o) => o.type === 'text').length, 0);
  });
});

test('G-22 Size by Line with the art picked first: the art is scaled, never deleted', async () => {
  await withApp('g22-size-by-line', async (app) => {
    const art = await app.rect(-2, 4, 2, 8); await app.tool('Blk');
    await app.tool('Line'); await app.dragFrom(-2, 2, 2, 2); await app.tool('Pick');
    const line = (await app.sel())[0];
    await app.eval(([a, l]) => window.MS.select([a, l]), [art, line]);
    await app.tool('SL'); await app.prompt('8');
    const objs = await app.objects();
    const a = objs.find((o) => o.id === art);
    assert.ok(a, 'the art is still there'); near(a.box.w, 8, 0.05, 'scaled so the line measures 8');
    assert.ok(!objs.some((o) => o.id === line), 'reference line removed');
  });
});

test('G-23 Lettering: Apply height on a name block keeps the dates a quarter inch smaller', async () => {
  await withApp('g23-dates', async (app) => {
    await app.buildStone();
    await app.tool('TB'); await app.press('Text Blocks', 'Name Block');
    const id = (await app.sel())[0];
    await app.tool('LT');
    await app.dialog('Lettering').locator('input[list="mt-heights"]').fill('2');
    await app.press('Lettering', 'Apply height');
    const caps = await app.eval((id) => { const T = window.MS.core.text, t = window.MS.doc.get(id); return [0, 1, 2].map((i) => T.measureLineCap(t, i)); }, id);
    near(caps[0], 2, 0.002, 'name'); near(caps[1], 1.75, 0.003, 'dates'); near(caps[2], 1.75, 0.003, 'dates');
  });
});

test('G-25 / G-26 Rounded-corner panel (radius 1); after Build only the frost face is picked, nothing grouped', async () => {
  await withApp('g25-rounded', async (app) => {
    await lettered(app);
    await app.tool('PN'); await app.fill('Panel Maker', 'Rounded corners', true); await app.fill('Panel Maker', 'Corner radius', '1');
    await app.press('Panel Maker', 'Build Panel');
    const b = await band(app);
    assert.deepEqual(await app.sel(), [b.f.id], 'only the frost face is picked');
    assert.ok((await app.objects()).every((o) => !o.group), 'nothing grouped');
    const corner = await app.eval(([id, x, y]) => window.MS.core.geom.pointInPath(window.MS.doc.get(id).path, x, y), [b.f.id, b.f.box.x0 + 0.05, b.f.box.y1 - 0.05]);
    assert.equal(corner, false, 'the corner is rounded off');
    near(b.x, 0.09, 0.002, 'band 0.09');
    await app.shot('g25-rounded-panel');
  });
});

test('G-27 Stone Builder: Up arrow on Base length steps 6 in (48 to 54)', async () => {
  await withApp('g27-base-steps', async (app) => {
    await app.tool('ST');
    const f = app.dialog('Stone Builder').locator('label:text-is("Base length") + input');
    assert.equal(await f.inputValue(), '48');
    await f.focus(); await app.w.keyboard.press('ArrowUp');
    assert.equal(await f.inputValue(), '54');
  });
});

test('G-29 The font picked with nothing selected sticks for new lettering, also after a restart', async () => {
  const app1 = await launch();
  const userData = app1.userData;
  let other;
  try {
    other = await app1.eval(() => [...document.querySelectorAll('#pb-font option')].map((o) => o.value).find((f) => f !== window.MS.font));
    await app1.w.selectOption('#pb-font', other);
    await app1.wait(300);
  } finally { await app1.close(); }
  const app2 = await launch({ userData });
  try {
    assert.equal(await app2.eval(() => window.MS.font), other, 'remembered after a restart');
    await app2.buildStone();
    const id = await app2.addText('SMITH', 0, 10);
    assert.equal(await app2.eval((id) => window.MS.doc.get(id).font, id), other, 'new lettering uses it');
  } finally { await app2.close(); }
});

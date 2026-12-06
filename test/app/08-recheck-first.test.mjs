// Re-check in the real window the gaps the shop touches first: Cut Page (1), Die Panel (24), Mirror Copy (28),
// Revision (30), Grain (33), rock-pitch strips in the Granite view (32) and Flip Sides (7).
import { test } from 'node:test';
import path from 'node:path';
import { withApp, assert, near, makeGraniteServer, ROOT } from './helpers.mjs';

const LIB = path.join(ROOT, 'test', 'fixtures', 'library');
const pageInfo = (app) => app.eval(() => { const d = window.MS.doc; return { names: d.pages.map((p) => p.name), active: d.pageIndex, size: d.page.size, objs: d.objects.map((o) => ({ part: o.part || null, fill: o.fill || null, stroke: o.stroke ? o.stroke.width : null, type: o.type, finish: o.finish || null })) }; });

test('G-1 Cut Page with nothing picked: a "Plot" page sized to the die (36 x 20), outlines only, no base or vases', async () => {
  await withApp('g1-cut-page', async (app) => {
    await app.buildStone({ 'Base length': '54' });
    await app.addText('SMITH', 0, 12);
    await app.tool('VS');
    await app.w.keyboard.press('Escape');
    await app.tool('CT');
    const p = await pageInfo(app);
    assert.deepEqual(p.names, ['Page 1', 'Plot']);
    assert.equal(p.active, 1, 'the plot page is showing');
    near(p.size.w, 36, 0.01, 'plot width'); near(p.size.h, 20, 0.01, 'plot height');
    assert.ok(!p.objs.some((o) => /stone-base|stone-margin|art-vase|stone-vase/.test(o.part || '')), 'no base, margin or vases');
    assert.ok(p.objs.every((o) => o.type === 'shape' && !o.fill && o.stroke <= 0.003), 'plain hairline outlines');
    assert.ok(p.objs.some((o) => o.part === 'stone-die') && p.objs.length >= 2, 'the die and the lettering');
    assert.match(await app.status(), /Left off: .*base/);
    await app.fit();
    await app.shot('g1-plot-page');
  });
});

test('G-24 Die Panel (DP): one click and the inset, frost face 2 in inside the die on a black backing 0.09 larger', async () => {
  await withApp('g24-die-panel', async (app) => {
    await app.buildStone();
    await app.clickDie();
    await app.tool('DP');
    await app.prompt('2');
    const parts = (await app.objects()).filter((o) => /^panel-/.test(o.part || ''));
    const face = parts.find((o) => o.part === 'panel-fill'), back = parts.find((o) => o.part === 'panel-hardline');
    assert.ok(face && back, `face and hard line (${parts.map((o) => o.part)})`);
    near(face.box.w, 32, 0.01, 'face width'); near(face.box.h, 16, 0.01, 'face height');
    near(back.box.w, 32.18, 0.01, 'black 0.09 larger'); assert.equal(face.finish, 'Frost'); assert.equal(back.finish, 'Black');
    assert.deepEqual(await app.sel(), [face.id], 'the frost face is picked');
    await app.shot('g24-die-panel');
  });
});

test('G-28 Mirror Copy (MC): click it, click the die, the copy lands mirrored across the die; lettering stays readable', async () => {
  await withApp('g28-mirror', async (app) => {
    await app.buildStone();
    const id = await app.addText('JOHN', -9, 12);
    const before = (await app.objects()).find((o) => o.id === id);
    await app.tool('MC');
    assert.equal(await app.eval(() => window.MS.canvas.tool), 'mirrorFrom', 'waits for the object to mirror from');
    const die = (await app.objects()).find((o) => o.part === 'stone-die');
    await app.clickAt(die.box.x1 - 0.5, die.box.y0 + 0.5);
    const texts = (await app.objects()).filter((o) => o.type === 'text');
    assert.equal(texts.length, 2, 'a copy was made');
    const copy = texts.find((o) => o.id !== id);
    near(copy.box.cx - die.box.cx, die.box.cx - before.box.cx, 0.02, 'mirrored across the die');
    assert.equal(copy.text, 'JOHN', 'still reads JOHN');
    await app.shot('g28-mirror');
  });
});

test('G-30 Revision (RV): the page is copied to a new tab; editing the copy leaves the original alone', async () => {
  await withApp('g30-revision', async (app) => {
    await app.buildStone();
    await app.addText('SMITH', 0, 12);
    await app.tool('RV');
    let p = await pageInfo(app);
    assert.equal(p.names.length, 2, `two tabs (${p.names})`);
    assert.equal(p.active, 1, 'working on the copy');
    const n = p.objs.length;
    await app.clickDie(); await app.w.keyboard.press('Delete');
    assert.equal((await pageInfo(app)).objs.length, n - 1, 'the copy changed');
    await app.w.locator('#pages .tab').first().click();
    p = await pageInfo(app);
    assert.equal(p.active, 0);
    assert.equal(p.objs.length, n, 'the original is untouched');
    await app.shot('g30-revision');
  });
});

async function graniteApp(name, fn) {
  const srv = await makeGraniteServer(['banded-test']);
  try {
    await withApp(name, { env: { MONUSHOP_GRANITE_URL: srv.url } }, async (app) => {
      await app.w.waitForFunction(() => window.MS.granite, null, { timeout: 30000 }); // the first granite comes down on its own
      await fn(app);
    });
  } finally { await srv.close(); }
}

test('G-33 Grain (GR): Shift-click turns the die 90 degrees; the Granite view shows the die and base running different ways', async () => {
  await graniteApp('g33-grain', async (app) => {
    await app.buildStone();
    await app.clickDie();
    await app.tool('GR', ['Shift']);
    assert.equal(await app.eval(() => window.MS.doc.objects.find((o) => o.part === 'stone-die').grainAngle), 90);
    await app.topButton('Granite view');
    await app.wait(400);
    const pats = await app.eval(() => [...document.querySelectorAll('#granite-view svg pattern')].map((p) => p.getAttribute('patternTransform') || ''));
    assert.ok(pats.some((t) => /rotate\(-90\)/.test(t)), `a pattern turned 90 degrees (${pats})`);
    assert.ok(pats.some((t) => !/rotate/.test(t)), 'and one level (the base)');
    await app.shot('g33-grain');
  });
});

test('G-32 Rock-pitch strips: the base\'s rock-pitch face shows the long pitching strip along its top, repeated not stretched', async () => {
  await graniteApp('g32-pitch', async (app) => {
    await app.buildStone();
    const base = (await app.objects()).find((o) => o.part === 'stone-base');
    assert.equal(base.finish, 'Rock Pitch', 'Stone Builder gives the base rock pitch');
    await app.topButton('Granite view');
    await app.wait(400);
    const strips = await app.eval(() => [...document.querySelectorAll('#granite-view svg pattern')].filter((p) => /pitch-h/.test(p.querySelector('image').getAttribute('href'))).map((p) => ({ w: +p.getAttribute('width'), iw: +p.querySelector('image').getAttribute('width'), ih: +p.querySelector('image').getAttribute('height') })));
    assert.ok(strips.length >= 1, 'a pitching strip pattern');
    near(strips[0].iw, 24, 1e-6, 'strip drawn at its true 24 in length'); near(strips[0].ih, 3, 1e-6, 'and 3 in height');
    assert.ok(strips[0].w <= 24.0001, 'repeats every 24 in along the base');
    await app.shot('g32-pitch-strips');
  });
});

test('G-7 Flip Sides (FL): art is mirrored (not just moved) to the other side of its own stone; stones stay put', async () => {
  await withApp('g7-flip', { settings: { libraryFolder: LIB } }, async (app) => {
    await app.buildStone();
    await app.tool('ST'); await app.press('Stone Builder', 'Add as new stone'); await app.fit();
    const dies0 = (await app.objects()).filter((o) => o.part === 'stone-die');
    // a design from the library in stone 1's upper left
    await app.w.keyboard.press('Escape');
    await app.tool('Art');
    await app.dialog('Art Library').locator('.picker-cell').first().click();
    await app.wait(300);
    const art = await app.sel();
    await app.eval(([ids, x, y]) => { const d = window.MS.doc; const b = d.bbox(ids); window.MS.core.commands.scale(d, ids, 4 / b.h, 4 / b.h, b.cx, b.cy); const nb = d.bbox(ids); window.MS.core.commands.move(d, ids, x - nb.cx, y - nb.cy); }, [art, dies0[0].box.x0 + 5, 14]);
    const before = await app.eval((ids) => ids.map((id) => window.MS.doc.get(id).path), art);
    await app.tool('FL');
    const after = await app.eval((ids) => ids.map((id) => window.MS.doc.get(id).path), art);
    const G = await app.eval(([b, a, cx]) => { const G = window.MS.core.geom; const m = G.union(b.flatMap((p) => G.mirrorX(p, cx))); const n = G.union(a.flat()); return { diff: G.area(G.difference(m, n)) + G.area(G.difference(n, m)), area: G.area(n) }; }, [before, after, dies0[0].box.cx]);
    assert.ok(G.diff < 1e-3 * G.area, `mirrored about its own die (mismatch ${G.diff} of ${G.area})`);
    const dies1 = (await app.objects()).filter((o) => o.part === 'stone-die');
    dies0.forEach((d, i) => near(dies1[i].box.cx, d.box.cx, 1e-6, `die ${i + 1} stays put`));
    await app.shot('g7-flip-sides');
  });
});

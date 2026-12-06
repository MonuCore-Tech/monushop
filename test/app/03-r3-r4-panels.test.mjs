// R3: Panel Maker on a selected die (or any closed shape) follows its outline with the offset.
// R4: a filled panel is a solid black backing 0.09 larger with the frost face stacked on top; Cut Page still
// cuts each edge once.
import { test } from 'node:test';
import { withApp, assert, near } from './helpers.mjs';

async function panelOnDie(app, offset) {
  await app.buildStone();
  await app.clickDie();
  const picked = (await app.sel())[0];
  assert.equal((await app.objects()).find((o) => o.id === picked).part, 'stone-die', 'the die is picked');
  await app.tool('PN');
  await app.fill('Panel Maker', 'Offset', offset);
  await app.press('Panel Maker', 'Build Panel');
  await app.press('Panel Maker', 'Close');
  return (await app.objects()).filter((o) => /^panel-/.test(o.part || ''));
}

test('R3-a Panel Maker on the die, offset -2.5: the panel follows the die 2.5 in inside it (31 x 15)', async () => {
  await withApp('r3-die', async (app) => {
    const parts = await panelOnDie(app, '-2.5');
    const face = parts.find((p) => p.part === 'panel-fill');
    assert.ok(face, `a frost face (parts: ${parts.map((p) => p.part)})`);
    near(face.box.w, 31, 0.02, 'face width'); near(face.box.h, 15, 0.02, 'face height');
    const die = (await app.objects()).find((o) => o.part === 'stone-die');
    assert.ok(die, 'the die is still the die');
    near(die.box.w, 36, 0.01); near(face.box.cx, die.box.cx, 0.01, 'centred on the die');
    for (const p of parts) assert.ok(p.box.x0 >= die.box.x0 && p.box.x1 <= die.box.x1 && p.box.y0 >= die.box.y0 && p.box.y1 <= die.box.y1, `${p.part} inside the die`);
    const hint = await app.eval(() => document.body.innerText);
    await app.shot('r3-panel-on-die');
    void hint;
  });
});

test('R3-b Panel Maker on a drawn closed shape follows that shape (offset 0.5 out)', async () => {
  await withApp('r3-shape', async (app) => {
    await app.buildStone();
    await app.tool('Ellip');
    await app.dragFrom(-6, 4, 6, 12);
    const ell = (await app.sel())[0];
    const eb = (await app.objects()).find((o) => o.id === ell).box;
    await app.tool('PN');
    await app.fill('Panel Maker', 'Offset', '0.5');
    await app.press('Panel Maker', 'Build Panel');
    const face = (await app.objects()).find((o) => o.part === 'panel-fill');
    near(face.box.w, eb.w + 1, 0.02, 'face follows the ellipse 0.5 out (width)');
    near(face.box.h, eb.h + 1, 0.02, 'height');
  });
});

test('R3-c Panel Maker hint points to Die Panel for a panel that follows the die', async () => {
  await withApp('r3-hint', async (app) => {
    await app.tool('PN');
    const txt = await app.dialog('Panel Maker').innerText();
    assert.match(txt, /Die Panel \(DP\)/, 'the hint names Die Panel (DP)');
  });
});

test('R4-a Filled panel = black backing 0.09 larger with the frost face on top (2 pieces, stacked)', async () => {
  await withApp('r4-stack', async (app) => {
    await app.buildStone();
    await app.addText('SMITH', 0, 10);
    await app.tool('PN');
    await app.fill('Panel Maker', 'Style', 'Single Line');
    await app.fill('Panel Maker', 'Filled Panel', true);
    await app.press('Panel Maker', 'Build Panel');
    const parts = (await app.objects()).filter((o) => /^panel-/.test(o.part || ''));
    assert.equal(parts.length, 2, `two pieces (${parts.map((p) => p.part + ':' + p.finish)})`);
    const black = parts.find((p) => p.finish === 'Black'), frost = parts.find((p) => p.finish === 'Frost');
    assert.ok(black && frost);
    for (const k of ['x0', 'y0']) near(frost.box[k] - black.box[k], 0.09, 0.002, `black ${k} 0.09 out`);
    for (const k of ['x1', 'y1']) near(black.box[k] - frost.box[k], 0.09, 0.002, `black ${k} 0.09 out`);
    const geo = await app.eval(([b, f]) => { const G = window.MS.core.geom, d = window.MS.doc; const bp = d.get(b).path, fp = d.get(f).path; return { solid: G.area(G.union(bp)), face: G.area(G.union(fp)), outside: G.area(G.difference(fp, bp)), order: d.indexOf(b) < d.indexOf(f) }; }, [black.id, frost.id]);
    assert.ok(geo.outside < 1e-4, 'the black covers the whole frost face');
    assert.ok(geo.solid > geo.face, 'the black is a solid shape, not a ring');
    assert.ok(geo.order, 'the black is behind the frost face');
    await app.shot('r4-stacked-panel');
  });
});

test('R4-b Cut Page of a stacked panel cuts each edge once (Cut Check passes, no lines cut twice)', async () => {
  await withApp('r4-cut', async (app) => {
    await app.buildStone();
    await app.addText('SMITH', 0, 10);
    await app.tool('PN');
    await app.press('Panel Maker', 'Build Panel');
    await app.press('Panel Maker', 'Close');
    await app.w.keyboard.press('Escape');
    await app.tool('CT');
    await app.tool('CC');
    const report = await app.dialog('Cut Check').innerText();
    assert.match(report, /PASS/i, report);
    assert.doesNotMatch(report, /cut twice: [1-9]/i, report);
    const twice = await app.eval(() => { const d = window.MS.doc; const i = window.MS.cutPageIndex(d); const cur = d.pageIndex; d.setPage(i); try { return window.MS.core.cut.overlap ? window.MS.core.cut.overlap.sharedLength ? window.MS.core.cut.overlap.sharedLength(d.objects.map((o) => o.path)) : null : null; } finally { d.setPage(cur); } });
    if (twice != null) assert.ok(twice < 0.05, `shared cutting ${twice} in`);
    await app.shot('r4-cut-check');
  });
});

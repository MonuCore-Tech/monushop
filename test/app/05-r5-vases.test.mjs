// R5: Vases places a built-in tapered vase at the stone's vase size (5 x 9) on both sides at once; no file dialog.
import { test } from 'node:test';
import { withApp, assert, near } from './helpers.mjs';

test('R5-a Vases (VS): two built-in vases on the base, 5 x 9, mirrored about the die, no file dialog', async () => {
  await withApp('r5-vases', async (app) => {
    await app.buildStone({ 'Base length': '54' });
    await app.tool('VS');
    await app.wait(300);
    const objs = await app.objects();
    const vases = objs.filter((o) => o.part === 'art-vase');
    assert.deepEqual(await app.fileDialogs(), [], 'no file dialog opened');
    assert.ok(vases.length >= 2, `vases placed (${vases.length})`);
    const die = objs.find((o) => o.part === 'stone-die'), base = objs.find((o) => o.part === 'stone-base');
    const sides = [vases.filter((v) => v.box.cx < die.box.cx), vases.filter((v) => v.box.cx > die.box.cx)];
    assert.ok(sides[0].length && sides[1].length, 'one each side');
    const box = (vs) => { const x0 = Math.min(...vs.map((v) => v.box.x0)), x1 = Math.max(...vs.map((v) => v.box.x1)), y0 = Math.min(...vs.map((v) => v.box.y0)), y1 = Math.max(...vs.map((v) => v.box.y1)); return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2 }; };
    const L = box(sides[0]), R = box(sides[1]);
    near(R.w, 5, 0.01, 'vase width'); near(R.h, 9, 0.01, 'vase height');
    near(L.w, 5, 0.01); near(L.h, 9, 0.01);
    near(R.y0, base.box.y1, 0.01, 'stands on the base');
    near(die.box.cx - L.cx, R.cx - die.box.cx, 0.01, 'mirrored about the die');
    // tapered, not a block: narrower at the bottom of the body than at the rim
    const taper = await app.eval((ids) => { const G = window.MS.core.geom; const d = window.MS.doc; const p = G.union(ids.flatMap((id) => d.get(id).path)); const b = G.bbox(p); const widthAt = (y) => { const xs = []; for (let x = b.x0; x <= b.x1; x += 0.02) if (G.pointInPath(p, x, y)) xs.push(x); return xs.length ? xs[xs.length - 1] - xs[0] : 0; }; return { low: widthAt(b.y0 + b.h * 0.2), high: widthAt(b.y0 + b.h * 0.8), rect: G.area(p) / (b.w * b.h) }; }, sides[1].map((v) => v.id));
    assert.ok(taper.high > taper.low + 0.2 && taper.rect < 0.95, `a tapered vase (${JSON.stringify(taper)})`);
    assert.equal(objs.filter((o) => o.part === 'stone-vase').length, 0, 'no plain vase blocks left');
    await app.shot('r5-vases');
    await app.topButton('Undo');
    assert.equal((await app.objects()).filter((o) => o.part === 'art-vase').length, 0, 'one undo takes them out');
  });
});

test('R5-b Vases: the vase file is still there as the second choice (Shift-click VS)', async () => {
  await withApp('r5-file', async (app) => {
    await app.buildStone();
    await app.tool('VS', ['Shift']);
    const d = await app.waitDialog('Vases');
    const labels = await d.locator('.buttons button').allTextContents();
    assert.ok(labels.includes('Use a vase file...'), `buttons: ${labels}`);
    await app.press('Vases', 'Use a vase file...');
    assert.equal((await app.fileDialogs()).length, 1, 'that one asks for a file');
  });
});

// R2: with lettering selected, the font box and Letter height in the top bar restyle that lettering (one undo
// puts it back); with nothing selected they set what new lettering uses.
import { test } from 'node:test';
import { withApp, assert, near } from './helpers.mjs';

const capOf = (app, id) => app.eval((id) => window.MS.core.text.measureCap(window.MS.doc.get(id)), id);
const outline = (app, id) => app.eval((id) => JSON.stringify(window.MS.core.tools.lettering.textToShapes(window.MS.doc, window.MS.doc.get(id)).map((s) => window.MS.core.geom.toSvgD(s.path, true))).length, id);

test('R2-a Font box restyles the selected lettering: outline changes, letter height stays, one undo', async () => {
  await withApp('r2-font', async (app) => {
    await app.buildStone();
    const id = await app.addText('SMITH', 0, 12);
    assert.deepEqual(await app.sel(), [id], 'the new lettering is selected');
    const before = await app.eval((id) => ({ font: window.MS.doc.get(id).font }), id);
    const cap0 = await capOf(app, id);
    const shape0 = await outline(app, id);
    const fonts = await app.eval(() => [...document.querySelectorAll('#pb-font option')].map((o) => o.value));
    const other = fonts.find((f) => f !== before.font && /Heavy|Block|Square/.test(f)) || fonts.find((f) => f !== before.font);
    await app.w.selectOption('#pb-font', other);
    await app.wait(300);
    const after = await app.eval((id) => window.MS.doc.get(id).font, id);
    assert.equal(after, other, 'the selected lettering took the font');
    near(await capOf(app, id), cap0, 0.001, 'capital height kept');
    assert.notEqual(await outline(app, id), shape0, 'the letter shapes changed');
    await app.shot('r2-font-restyled');
    await app.topButton('Undo');
    assert.equal(await app.eval((id) => window.MS.doc.get(id).font, id), before.font, 'one undo puts the font back');
  });
});

test('R2-b Letter height box restyles the selected lettering (true capital height), one undo', async () => {
  await withApp('r2-height', async (app) => {
    await app.buildStone();
    const id = await app.addText('JONES', 0, 10);
    const cap0 = await capOf(app, id);
    await app.w.fill('#pb-cap', '2');
    await app.w.press('#pb-cap', 'Enter');
    await app.wait(300);
    near(await capOf(app, id), 2, 0.002, 'capital measures 2 in');
    await app.topButton('Undo');
    near(await capOf(app, id), cap0, 0.002, 'one undo: back to where it was');
  });
});

test('R2-c With nothing selected, the font box and Letter height set what new lettering uses', async () => {
  await withApp('r2-default', async (app) => {
    await app.buildStone();
    const a = await app.addText('ONE', 0, 14);
    await app.w.keyboard.press('Escape');
    assert.deepEqual(await app.sel(), []);
    const fonts = await app.eval(() => [...document.querySelectorAll('#pb-font option')].map((o) => o.value));
    const cur = await app.eval(() => window.MS.font);
    const other = fonts.find((f) => f !== cur);
    await app.w.selectOption('#pb-font', other);
    await app.w.fill('#pb-cap', '1.25'); await app.w.press('#pb-cap', 'Enter');
    await app.wait(200);
    assert.equal(await app.eval((id) => window.MS.doc.get(id).font, a), cur, 'existing lettering left alone');
    const b = await app.addText('TWO', 0, 6);
    assert.equal(await app.eval((id) => window.MS.doc.get(id).font, b), other, 'new lettering uses the picked font');
    near(await capOf(app, b), 1.25, 0.01, 'new lettering at the typed height');
  });
});

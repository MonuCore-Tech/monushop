// R7: Text Blocks - Single Line, Name Block, Single Block, Double Block and Date, in the shop font and heights
// (family name 2 in, first name 1.5 in, dates 0.25 in smaller), centred on the picked or newest die, editable.
import { test } from 'node:test';
import { withApp, assert, near } from './helpers.mjs';

const lines = (app, ids) => app.eval((ids) => { const T = window.MS.core.text; return ids.map((id) => { const t = window.MS.doc.get(id); const n = String(t.text).split('\n').length; return { id, text: t.text, font: t.font, caps: [...Array(n).keys()].map((i) => T.measureLineCap(t, i)), box: T.letterBox(t) }; }); }, ids);
async function block(app, name) {
  await app.tool('TB');
  await app.press('Text Blocks', name);
  return app.sel();
}

test('R7-a Text Blocks: all five drop on the die, centred, in the shop font and heights', async () => {
  await withApp('r7-blocks', async (app) => {
    await app.buildStone();
    const die = (await app.objects()).find((o) => o.part === 'stone-die');
    const font = await app.eval(() => window.MS.font);
    const want = {
      'Single Line': [[2]], 'Date': [[1.25]], 'Name Block': [[1.5, 1.25, 1.25]],
      'Single Block': [[2], [1.5, 1.25, 1.25]], 'Double Block': [[2], [1.5, 1.25, 1.25], [1.5, 1.25, 1.25]],
    };
    for (const [name, caps] of Object.entries(want)) {
      const ids = await block(app, name);
      const ls = await lines(app, ids);
      assert.equal(ls.length, caps.length, `${name}: ${ls.length} text object(s)`);
      ls.forEach((l, i) => { assert.equal(l.font, font, `${name} in the shop font`); l.caps.forEach((c, j) => near(c, caps[i][j], 0.003, `${name} text ${i} line ${j}`)); });
      const x0 = Math.min(...ls.map((l) => l.box.x0)), x1 = Math.max(...ls.map((l) => l.box.x1));
      const y0 = Math.min(...ls.map((l) => l.box.y0)), y1 = Math.max(...ls.map((l) => l.box.y1));
      near((x0 + x1) / 2, die.box.cx, 0.01, `${name} centred across the die`);
      near((y0 + y1) / 2, die.box.cy, 0.01, `${name} centred up and down`);
      if (name === 'Double Block') {
        const [fam, a, b] = ls;
        assert.ok(a.box.cx < die.box.cx && b.box.cx > die.box.cx, 'two columns');
        assert.ok(a.box.y1 < fam.box.y0 && b.box.y1 < fam.box.y0, 'family name over the columns');
        await app.shot('r7-double-block');
      }
      await app.topButton('Undo');
      for (const id of ids) assert.equal(await app.eval((id) => !!window.MS.doc.get(id), id), false, `${name}: one undo takes it out`);
    }
  });
});

test('R7-b Text Blocks go on the picked die (else the newest) and stay editable', async () => {
  await withApp('r7-target', async (app) => {
    await app.buildStone();
    await app.tool('ST'); await app.press('Stone Builder', 'Add as new stone'); await app.fit();
    const dies = (await app.objects()).filter((o) => o.part === 'stone-die');
    assert.equal(dies.length, 2);
    await app.w.keyboard.press('Escape');
    let ids = await block(app, 'Single Line');
    near((await lines(app, ids))[0].box.cx, dies[1].box.cx, 0.01, 'nothing picked: the newest die');
    await app.clickDie(0);
    ids = await block(app, 'Name Block');
    near((await lines(app, ids))[0].box.cx, dies[0].box.cx, 0.01, 'the picked die');
    // editable: the font box restyles it; Lettering retypes it
    const other = await app.eval(() => [...document.querySelectorAll('#pb-font option')].map((o) => o.value).find((f) => f !== window.MS.font));
    await app.w.selectOption('#pb-font', other);
    assert.equal((await lines(app, ids))[0].font, other, 'the font box restyles the block');
    near((await lines(app, ids))[0].caps[1], 1.25, 0.003, 'dates still a quarter inch smaller');
    await app.eval((id) => window.MS.core.tools.lettering.retype(window.MS.doc, id, 'MARY\nJAN 2, 1951\nMAR 3, 2025'), ids[0]);
    assert.match((await lines(app, ids))[0].text, /^MARY/);
    await app.shot('r7-name-block');
  });
});

test('R7-c Insert > Text Blocks in the menu bar drops the block too', async () => {
  await withApp('r7-menu', async (app) => {
    await app.buildStone();
    await app.ea.evaluate(({ Menu }) => { const ins = Menu.getApplicationMenu().items.find((i) => i.label === 'Insert'); ins.submenu.items.find((i) => i.label === 'Text Blocks').submenu.items.find((i) => i.label === 'Single Block').click(); });
    await app.wait(400);
    assert.equal((await app.objects()).filter((o) => o.type === 'text').length, 2);
  });
});

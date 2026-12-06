// The shop's own start-to-finish job, in one run of the real window: stone with a 54 in base, a 2 in die panel,
// art from the online library in a corner and mirrored, a family name and a name-and-dates block, the Granite
// view with a real fill, vases mirrored from the die, then the plot page and Cut Check. Screenshots of every
// step go to test/app/shots/walkthrough-*.png. Uses the live online art and granites when this computer can
// reach them, else small local copies (the run says which).
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { withApp, assert, near, reachable, makeGraniteServer, tmp, ROOT } from './helpers.mjs';

const ART = 'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/catalog.json';
const GRANITES = 'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/granites/index.json';

test('W-1 Walkthrough: stone, 54 in base, die panel, online art mirrored, family name and name block, granite, vases, plot and Cut Check', async (t) => {
  const liveArt = await reachable(ART), liveGranite = await reachable(GRANITES);
  const srv = liveGranite ? null : await makeGraniteServer(['local-grey']);
  const settings = {};
  if (!liveArt) settings.libraryFolder = path.join(ROOT, 'test', 'fixtures', 'library');
  t.diagnostic(`art: ${liveArt ? 'live online library' : 'local copy'}; granites: ${liveGranite ? 'live online library' : 'local copy'}`);
  try {
    await withApp('walkthrough', { settings, env: srv ? { MONUSHOP_GRANITE_URL: srv.url } : {} }, async (app) => {
      const shot = (n) => app.shot(`walkthrough-${n}`);
      const objs = () => app.objects();
      // 1. Stone Builder, then a 54 in base
      await app.buildStone();
      await app.clickDie();
      await app.tool('ST');
      await app.fill('Stone Builder', 'Base length', '54');
      await app.press('Stone Builder', 'OK');
      await app.fit();
      const die = (await objs()).find((o) => o.part === 'stone-die'), base = (await objs()).find((o) => o.part === 'stone-base');
      near(die.box.w, 36, 0.01, 'die 36'); near(base.box.w, 54, 0.01, 'base 54');
      await shot('1-stone-54-base');

      // 2. Die panel 2 in
      await app.clickDie();
      await app.tool('DP');
      await app.prompt('2');
      const face = (await objs()).find((o) => o.part === 'panel-fill');
      near(face.box.w, 32, 0.01, 'die panel face 2 in inside the die');
      await shot('2-die-panel');

      // 3. Art from the online library in a corner, then mirror it
      await app.w.keyboard.press('Escape');
      await app.tool('Art');
      const lib = await app.waitDialog('Art Library');
      if (liveArt) {
        await lib.locator('.picker-cell').first().waitFor({ timeout: 30000 });
        await lib.locator('input[type=text]').first().fill('rose');
        await lib.locator('button:text-is("Find")').click();
        await app.wait(500);
      }
      await lib.locator('.picker-cell').first().click();
      await app.w.waitForFunction(() => window.MS.doc.objects.some((o) => o.part === 'art-design'), null, { timeout: 30000 });
      await app.wait(300);
      // a 5 in design dragged into the panel's upper-left corner
      await app.size({ h: 5 }, true);
      let art = await app.sel();
      let ab = await app.eval((ids) => window.MS.doc.bbox(ids), art);
      const at = [face.box.x0 + 0.5 + ab.w / 2, face.box.y1 - 2.5 - ab.h / 2];
      await app.dragFrom(ab.cx, ab.cy, at[0], at[1]);
      ab = await app.eval((ids) => window.MS.doc.bbox(ids), art);
      assert.ok(ab.cx < die.box.cx - 8, 'the art sits in the left corner');
      await app.tool('MC');
      await app.clickAt(die.box.x1 - 0.4, die.box.y0 + 0.4); // mirror from the die
      const copy = await app.sel();
      const cb = await app.eval((ids) => window.MS.doc.bbox(ids), copy);
      near(cb.cx - die.box.cx, die.box.cx - ab.cx, 0.02, 'the copy mirrors across the die');
      await shot('3-art-mirrored');

      // 4. A family name, then a name-and-dates block
      await app.w.keyboard.press('Escape');
      const fam = await app.addText('SMITH', die.box.cx, 14.5);
      await app.w.fill('#pb-cap', '2'); await app.w.press('#pb-cap', 'Enter'); await app.wait(200);
      near(await app.eval((id) => window.MS.core.text.measureCap(window.MS.doc.get(id)), fam), 2, 0.002, 'family name 2 in');
      await app.w.keyboard.press('Escape');
      await app.tool('TB'); await app.press('Text Blocks', 'Name Block');
      const blk = (await app.sel())[0];
      const caps = await app.eval((id) => { const T = window.MS.core.text, x = window.MS.doc.get(id); return [0, 1, 2].map((i) => T.measureLineCap(x, i)); }, blk);
      near(caps[0], 1.5, 0.003, 'first name 1.5'); near(caps[1], 1.25, 0.003, 'dates 1.25');
      const fb = await app.eval((id) => window.MS.core.text.letterBox(window.MS.doc.get(id)), fam), bb = await app.eval((id) => window.MS.core.text.letterBox(window.MS.doc.get(id)), blk);
      assert.ok(bb.y1 < fb.y0, 'the name block sits under the family name');
      await app.w.keyboard.press('Escape');
      await shot('4-lettering');

      // 5. Granite view with a real fill
      await app.w.waitForFunction(() => window.MS.granite, null, { timeout: 120000 });
      await app.topButton('Granite view');
      await app.w.waitForFunction(() => document.querySelectorAll('#granite-view svg pattern image').length >= 2, null, { timeout: 60000 });
      await app.wait(1500);
      await shot('5-granite-view');
      await app.topButton('Finish map');

      // 6. Vases, then mirror from the die
      await app.tool('VS');
      let vases = (await objs()).filter((o) => o.part === 'art-vase');
      assert.ok(vases.length >= 2, 'vases placed');
      // take the left one out and bring it back with Mirror Copy from the die, as the shop does
      const right = vases.filter((v) => v.box.cx > die.box.cx).map((v) => v.id);
      await app.eval((ids) => window.MS.select(ids), vases.filter((v) => v.box.cx < die.box.cx).map((v) => v.id));
      await app.w.keyboard.press('Delete');
      await app.eval((ids) => window.MS.select(ids), right);
      await app.tool('MC');
      await app.clickAt(die.box.x1 - 0.4, die.box.y0 + 0.4);
      vases = (await objs()).filter((o) => o.part === 'art-vase');
      const L = vases.filter((v) => v.box.cx < die.box.cx), R = vases.filter((v) => v.box.cx > die.box.cx);
      assert.ok(L.length && R.length, 'a vase each side');
      const cx = (vs) => (Math.min(...vs.map((v) => v.box.x0)) + Math.max(...vs.map((v) => v.box.x1))) / 2;
      near(die.box.cx - cx(L), cx(R) - die.box.cx, 0.02, 'mirrored about the die');
      await app.w.keyboard.press('Escape');
      await shot('6-vases');

      // 7. Plot page and Cut Check
      await app.tool('CT');
      const page = await app.eval(() => ({ name: window.MS.doc.page.name, size: window.MS.doc.page.size }));
      assert.equal(page.name, 'Plot'); near(page.size.w, 36, 0.01, 'plot sized to the die'); near(page.size.h, 20, 0.01);
      assert.ok(!(await objs()).some((o) => /stone-base|art-vase/.test(o.part || '')), 'no base or vases on the plot');
      await app.fit();
      await shot('7-plot-page');
      await app.tool('CC');
      const report = await app.dialog('Cut Check').innerText();
      t.diagnostic(report.replace(/\s+/g, ' ').slice(0, 300));
      await shot('8-cut-check');
      assert.match(report, /PASS/, 'Cut Check passes');
      assert.deepEqual(app.errors.filter((e) => !/Autofill|DevTools/.test(e)), [], 'no errors in the window');
    });
  } finally { if (srv) await srv.close(); }
});
void fs; void tmp;

// Granite per piece. Picking a granite with nothing selected puts it on the whole job; with pieces selected
// it goes on those pieces only (the base in a different stone from the die, say). One undo takes it back.
import { test } from 'node:test';
import { withApp, assert, makeGraniteServer } from './helpers.mjs';

// which granite each drawn piece shows in the Granite view: object id -> granite folder in the tile's file path
const viewGranites = (app) => app.eval(() => {
  const svg = document.querySelector('#granite-view svg');
  if (!svg) return null;
  const pat = new Map([...svg.querySelectorAll('pattern')].map((p) => [p.id, (p.querySelector('image').getAttribute('href') || '').match(/granites\/([^/]+)\//)?.[1] || null]));
  const out = {};
  for (const p of svg.querySelectorAll('path[data-id]')) {
    const m = (p.getAttribute('fill') || '').match(/^url\(#(.+)\)$/);
    if (m) out[p.getAttribute('data-id')] = pat.get(m[1]);
  }
  return out;
});
const pick = async (app, id) => {
  await app.w.selectOption('#granite-pick', id);
  // a granite not on this computer yet downloads first
  await app.w.waitForFunction((g) => window.MS.granites.some((x) => x.id === g), id, { timeout: 20000 });
  await app.wait(300);
};
const stoneIds = (app) => app.eval(() => {
  const d = window.MS.doc;
  return { die: d.objects.find((o) => o.part === 'stone-die').id, base: d.objects.find((o) => o.part === 'stone-base').id };
});
const pieceGranite = (app, id) => app.eval((i) => window.MS.doc.objects.find((o) => o.id === i).granite || null, id);

test('G-1 Granite with nothing selected goes on the whole job; with the base selected it goes on the base only; undo takes it back', async () => {
  const srv = await makeGraniteServer(['test-grey', 'test-red']);
  try {
    await withApp('granite-per-piece', { env: { MONUSHOP_GRANITE_URL: srv.url } }, async (app) => {
      await app.w.waitForFunction(() => document.querySelectorAll('#granite-pick option').length >= 2, null, { timeout: 20000 });
      await app.buildStone();
      const { die, base } = await stoneIds(app);

      // nothing selected: the whole job
      await app.eval(() => window.MS.select([]));
      await pick(app, 'test-red');
      assert.match(await app.status(), /whole job|every piece|all pieces/i, 'the status says it went on the whole job');
      await app.topButton('Granite view');
      let v = await viewGranites(app);
      assert.equal(v[die], 'test-red', `die in Test Red: ${JSON.stringify(v)}`);
      assert.equal(v[base], 'test-red', `base in Test Red: ${JSON.stringify(v)}`);
      await app.topButton('Finish map');

      // the base selected: that piece only
      await app.fit();
      const bb = await app.eval((id) => window.MS.doc.bbox(window.MS.doc.objects.find((o) => o.id === id)), base);
      await app.clickAt(bb.x0 + 1, bb.y0 + 0.5);
      assert.deepEqual(await app.sel(), [base], 'the base is selected');
      await pick(app, 'test-grey');
      assert.equal(await pieceGranite(app, base), 'test-grey', 'the base carries its own granite');
      assert.equal(await pieceGranite(app, die), null, 'the die keeps the job granite');
      assert.match(await app.status(), /1 piece/i, 'the status says it went on the selected piece');
      await app.topButton('Granite view');
      v = await viewGranites(app);
      assert.equal(v[base], 'test-grey', `base now Test Grey: ${JSON.stringify(v)}`);
      assert.equal(v[die], 'test-red', `die still Test Red: ${JSON.stringify(v)}`);
      await app.shot('g1-base-in-another-granite');
      await app.topButton('Finish map');

      // one undo puts the base back on the job granite
      await app.topButton('Undo');
      assert.equal(await pieceGranite(app, base), null, 'undo removed the base\'s own granite');
      await app.topButton('Redo');
      assert.equal(await pieceGranite(app, base), 'test-grey', 'redo puts it back');

      // nothing selected again: the whole job, the base's own granite cleared
      await app.eval(() => window.MS.select([]));
      await pick(app, 'test-red');
      assert.equal(await pieceGranite(app, base), null, 'picking with nothing selected puts every piece on that granite');
      await app.topButton('Granite view');
      v = await viewGranites(app);
      assert.equal(v[base], 'test-red', `base back to Test Red: ${JSON.stringify(v)}`);
    });
  } finally { await srv.close(); }
});

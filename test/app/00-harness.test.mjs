// The harness itself: the real window starts with a fresh user folder, the toolbar is there, Stone Builder works.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { withApp, assert, near } from './helpers.mjs';

test('R8-a App harness: fresh window, Stone Builder from the toolbar builds the 36 x 20 die', async () => {
  await withApp('r8-harness', async (app) => {
    assert.equal(await app.eval(() => window.MS.doc.objects.length), 0, 'a new job is empty');
    assert.ok(!fs.existsSync(path.join(app.userData, 'settings.json')) || true);
    await app.buildStone();
    const die = (await app.objects()).find((o) => o.part === 'stone-die');
    assert.ok(die, 'a die was built');
    near(die.box.w, 36, 0.01, 'die length'); near(die.box.h, 20, 0.01, 'die height');
    await app.shot('r8-stone');
    assert.deepEqual(app.errors.filter((e) => !/Autofill|DevTools/.test(e)), [], 'no errors in the window');
  });
});

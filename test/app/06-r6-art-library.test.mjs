// R6: the Art Library is easy to find (a wide "Art Library" button and Insert > Art Library), and it opens on
// the free online art when this computer has no design folder.
import { test } from 'node:test';
import path from 'node:path';
import { withApp, assert, reachable, blocked, ROOT } from './helpers.mjs';

const CATALOG = 'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/catalog.json';
const activeTab = (app) => app.dialog('Art Library').locator('.row button.primary').first().textContent();

test('R6-a Art Library: a wide "Art Library" button opens it on the Online tab when there is no design folder', async () => {
  await withApp('r6-button', async (app) => {
    const btn = app.w.locator('#toolbar button.tool.wide[data-label="Art"]');
    assert.equal(await btn.count(), 1, 'a wide Art button');
    assert.match(await btn.innerText(), /Art Library/);
    const box = await btn.boundingBox();
    assert.ok(box.width > 100, `wide enough to read (${box.width}px)`);
    await btn.click();
    await app.waitDialog('Art Library');
    assert.match(await activeTab(app), /Online/, 'opens on the Online tab');
    await app.wait(400);
    await app.shot('r6-art-library-online');
  });
});

test('R6-b Art Library: Insert > Art Library in the menu bar opens it', async () => {
  await withApp('r6-menu', async (app) => {
    const labels = await app.ea.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
    assert.ok(labels.includes('Insert'), `menu bar: ${labels}`);
    await app.ea.evaluate(({ Menu }) => { const ins = Menu.getApplicationMenu().items.find((i) => i.label === 'Insert'); ins.submenu.items.find((i) => /Art Library/.test(i.label)).click(); });
    await app.waitDialog('Art Library');
  });
});

test('R6-c Art Library: with a design folder on this computer it opens on that folder', async () => {
  await withApp('r6-local', { settings: { libraryFolder: path.join(ROOT, 'test', 'fixtures', 'library') } }, async (app) => {
    await app.tool('Art');
    await app.waitDialog('Art Library');
    assert.match(await activeTab(app), /On this computer/);
    assert.ok(await app.dialog('Art Library').locator('.picker-cell').count() >= 1, 'local designs shown');
  });
});

test('R6-d Art Library (live): online pictures by folder; a click brings the design in, no file dialog', async (t) => {
  if (!(await reachable(CATALOG))) return blocked(t, 'the online art library cannot be reached from this computer (network)');
  await withApp('r6-live', async (app) => {
    await app.buildStone();
    await app.tool('Art');
    const d = await app.waitDialog('Art Library');
    await d.locator('.picker-cell').first().waitFor({ timeout: 30000 });
    assert.ok(await d.locator('select option').count() > 2, 'folders to browse');
    await app.wait(1500);
    await app.shot('r6-art-online-live');
    await d.locator('.picker-cell').first().click();
    await app.w.waitForFunction(() => window.MS.doc.objects.some((o) => o.part === 'art-design'), null, { timeout: 30000 });
    assert.deepEqual(await app.fileDialogs(), [], 'no file dialog');
  });
});

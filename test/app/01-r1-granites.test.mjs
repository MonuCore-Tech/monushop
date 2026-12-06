// R1: granite fills reach the app. A fresh install reads the online granite list, downloads into the user
// folder (each file checked against its SHA-256), shows progress, and the Granite view uses the real pictures.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { withApp, assert, makeGraniteServer, reachable, blocked, tmp } from './helpers.mjs';

const LIVE = 'https://cdn.jsdelivr.net/gh/MonuCore-Tech/monuclip-art@main/granites/index.json';
const graniteOptions = (app) => app.eval(() => [...document.querySelectorAll('#granite-pick option')].map((o) => o.textContent));
// the granite view shows real pictures: <image> tiles inside <pattern>s, pointing at files that exist
const viewImages = (app) => app.eval(() => [...document.querySelectorAll('#granite-view svg pattern image')].map((i) => i.getAttribute('href') || i.getAttribute('xlink:href')));

test('R1-a Granites (local copy of the library): fresh user folder lists them, Get granites downloads with progress and SHA-256, Granite view shows image fills', async () => {
  const srv = await makeGraniteServer();
  try {
    await withApp('r1-local', { env: { MONUSHOP_GRANITE_URL: srv.url } }, async (app) => {
      await app.wait(1500);
      const opts = await graniteOptions(app);
      assert.equal(opts.length, 2, `granite list: ${JSON.stringify(opts)}`);
      const btn = app.w.locator('#granite-section button:text-is("Get granites")');
      assert.equal(await btn.count(), 1, 'a "Get granites" button');
      await btn.click();
      await app.w.waitForFunction(() => /All 2 granites/.test(document.getElementById('granite-note').textContent), null, { timeout: 30000 });
      const note = await app.eval(() => document.getElementById('granite-note').textContent);
      const dir = path.join(app.userData, 'granites');
      for (const it of srv.items) {
        for (const f of ['polish.jpg', 'frost.jpg', 'rough.jpg', 'pitch-h.jpg', 'pitch-v.jpg', 'granite.json']) assert.ok(fs.existsSync(path.join(dir, it.id, f)), `${it.id}/${f} downloaded into the user folder`);
      }
      await app.buildStone();
      await app.topButton('Granite view');
      await app.wait(500);
      const imgs = await viewImages(app);
      assert.ok(imgs.length >= 2, `granite view uses image fills (${imgs.length}); note: ${note}`);
      assert.ok(imgs.every((h) => /^(file:|data:)/.test(h)), 'tiles are local pictures');
      await app.shot('r1-granite-view-local');
    });
  } finally { await srv.close(); }
});

test('R1-b Granites: a download that fails its SHA-256 check is thrown away and reported', async () => {
  const srv = await makeGraniteServer(['bad-one']);
  srv.stats.corrupt.add('granites/bad-one/polish.jpg');
  try {
    await withApp('r1-sha', { env: { MONUSHOP_GRANITE_URL: srv.url } }, async (app) => {
      await app.wait(1500);
      await app.w.locator('#granite-section button:text-is("Get granites")').click();
      await app.w.waitForFunction(() => /did not download cleanly|failed|could not/i.test(document.getElementById('granite-note').textContent), null, { timeout: 30000 });
      assert.ok(!fs.existsSync(path.join(app.userData, 'granites', 'bad-one', 'polish.jpg')), 'the bad file is not kept');
    });
  } finally { await srv.close(); }
});

test('R1-c Granites: a local granite folder in Settings wins over the download (no network needed)', async () => {
  const lib = tmp('granite-override');
  const srv = await makeGraniteServer(['shop-black']);
  // make a local granite by hand in the fill spec (granite.json + pictures)
  const g = path.join(lib, 'shop-black'); fs.mkdirSync(g, { recursive: true });
  const one = srv.items[0];
  for (const [slot, f] of Object.entries(one.finishes)) fs.writeFileSync(path.join(g, `${slot}.jpg`), Buffer.from(await (await fetch(`${srv.url.replace('granites/index.json', '')}${f.file}`)).arrayBuffer()));
  fs.writeFileSync(path.join(g, 'granite.json'), JSON.stringify({ name: 'Shop Black', tileInches: 12, finishes: { polish: 'polish.jpg', frost: 'frost.jpg', rough: 'rough.jpg' } }));
  await srv.close();
  await withApp('r1-override', { settings: { graniteFolder: lib }, env: { MONUSHOP_GRANITE_URL: 'http://127.0.0.1:9/none/index.json' } }, async (app) => {
    await app.wait(800);
    const opts = await graniteOptions(app);
    assert.deepEqual(opts.map((o) => o.replace(/\s*\(.*$/, '')), ['Shop Black'], 'only the shop\'s own folder');
    await app.buildStone();
    await app.topButton('Granite view');
    await app.wait(400);
    assert.ok((await viewImages(app)).length >= 1, 'granite view shows the local pictures');
  });
});

test('R1-d Granites (live online library): fresh user folder lists all 38; Granite view of a stone shows image fills', async (t) => {
  if (!(await reachable(LIVE))) return blocked(t, 'the online granite library cannot be reached from this computer (network)');
  await withApp('r1-live', async (app) => {
    await app.w.waitForFunction(() => document.querySelectorAll('#granite-pick option').length >= 38, null, { timeout: 30000 });
    assert.equal((await graniteOptions(app)).length, 38, 'all 38 granites listed');
    await app.buildStone();
    await app.topButton('Granite view');
    // the picked granite downloads on its own (a few MB), then the view redraws with its pictures
    await app.w.waitForFunction(() => document.querySelectorAll('#granite-view svg pattern image').length >= 2, null, { timeout: 120000 });
    await app.wait(500);
    await app.shot('r1-granite-view-live');
  });
});

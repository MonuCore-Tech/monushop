// App-driven test helpers: start the real MonuShop window with Playwright, click the toolbar and the dialog
// buttons the way a person does, read the job back and save screenshots (test/app/shots/, not kept in git).
// Every launch gets a fresh, empty user folder and an empty assets folder, so nothing on this computer leaks in.
import { _electron as electron } from 'playwright';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SHOTS = path.join(ROOT, 'test', 'app', 'shots');
export { assert };
fs.mkdirSync(SHOTS, { recursive: true });

export const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `monushop-app-${name}-`));
export const near = (actual, expected, tol, what = '') => assert.ok(Math.abs(actual - expected) <= tol, `${what} expected ${expected} ±${tol}, got ${actual}`);
// a test that needs something this machine can't reach is BLOCKED, not failed
export const blocked = (t, why) => t.skip(`BLOCKED: ${why}`);

/**
 * Start MonuShop. opts: { settings (written to the fresh user folder first), env, assets (folder; default an
 * empty one), userData (reuse a folder) }. Returns the app handle (see below). Always call app.close().
 */
export async function launch(opts = {}) {
  const userData = opts.userData || tmp('user');
  if (opts.settings) fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(opts.settings, null, 2));
  const assets = opts.assets || tmp('assets');
  const env = { ...process.env, MONUSHOP_USER_DATA: userData, MONUSHOP_ASSETS: assets, ...(opts.env || {}) };
  delete env.ELECTRON_RUN_AS_NODE;
  const ea = await electron.launch({ executablePath: require('electron'), args: [ROOT], cwd: ROOT, env, timeout: 60000 });
  const proc = ea.process();
  const w = await ea.firstWindow();
  w.setDefaultTimeout(10000);
  const errors = [];
  w.on('pageerror', (e) => errors.push(e.message));
  w.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // record native file dialogs instead of showing them (a test fails if one opens when it shouldn't)
  await ea.evaluate(({ dialog }) => {
    global.__fileDialogs = []; global.__nextOpen = [];
    dialog.showOpenDialog = async (...a) => { global.__fileDialogs.push({ kind: 'open', opts: a[a.length - 1] }); const f = global.__nextOpen.shift(); return f ? { canceled: false, filePaths: [f] } : { canceled: true, filePaths: [] }; };
    dialog.showSaveDialog = async (...a) => { global.__fileDialogs.push({ kind: 'save', opts: a[a.length - 1] }); return { canceled: true }; };
  });
  await w.waitForFunction(() => window.MS && window.MS.doc && window.MS.canvas && document.querySelectorAll('#toolbar button.tool').length > 10, null, { timeout: 30000 });
  await w.waitForTimeout(300);
  await w.setViewportSize({ width: 1400, height: 880 }).catch(() => {});
  return makeApp(ea, w, { userData, assets, errors, proc });
}

function makeApp(ea, w, info) {
  const dialogSel = (title) => `.dialog:has(> .title span:text-is("${title}"))`;
  const app = {
    ea, w, ...info,
    async close() { try { info.proc.kill('SIGKILL'); } catch (e) { /* gone */ } },
    async shot(name) { const f = path.join(SHOTS, `${name}.png`); await w.screenshot({ path: f }); return f; },
    wait: (ms) => w.waitForTimeout(ms),
    // ---- toolbar and top bar ----
    async tool(label, mods) {
      const b = w.locator(`#toolbar button.tool[data-label="${label}"]`);
      assert.equal(await b.count(), 1, `toolbar button "${label}"`);
      await b.click(mods ? { modifiers: mods } : undefined);
      await w.waitForTimeout(250);
    },
    async topButton(text) { const id = { Fit:'#pb-fit', 'Granite view':'#preview', 'Finish map':'#design' }[text]; await w.locator(id || `#propbar button:text-is("${text}")`).click(); await w.waitForTimeout(250); },
    async menu(cmd) { await w.evaluate((c) => window.MS.cmd(c), cmd); await w.waitForTimeout(250); }, // what a menu item sends
    status: () => w.locator('#status-msg').textContent(),
    // ---- dialogs ----
    dialog(title) { return w.locator(dialogSel(title)).last(); },
    async hasDialog(title) { return (await w.locator(dialogSel(title)).count()) > 0; },
    async waitDialog(title, ms = 5000) { await w.locator(dialogSel(title)).last().waitFor({ state: 'visible', timeout: ms }); return app.dialog(title); },
    async press(title, label) {
      const d = await app.waitDialog(title);
      await d.locator(`.buttons button:text-is("${label}"), .body button:text-is("${label}")`).first().click();
      await w.waitForTimeout(300);
    },
    // type into the field next to a label (grid rows: <label>Text</label><input>; or <label>Text <input></label>)
    async fill(title, label, value) {
      const d = await app.waitDialog(title);
      let f = d.locator(`label:text-is("${label}") + input, label:text-is("${label}") + select`).first();
      if (!(await f.count())) f = d.locator(`label:has-text("${label}") input, label:has-text("${label}") select`).first();
      assert.ok(await f.count(), `field "${label}" in ${title}`);
      const tag = await f.evaluate((e) => e.tagName.toLowerCase() + ':' + (e.type || ''));
      if (tag.startsWith('select')) await f.selectOption({ label: String(value) }).catch(() => f.selectOption(String(value)));
      else if (tag.endsWith('checkbox')) { if ((await f.isChecked()) !== !!value) await f.click(); }
      else { await f.fill(String(value)); await f.dispatchEvent('change'); }
      await w.waitForTimeout(80);
    },
    async prompt(value, button = 'OK') { // the small typed-answer box
      const d = w.locator('.dialog:has(.body input[type=text])').last();
      await d.waitFor({ state: 'visible', timeout: 5000 });
      if (value != null) await d.locator('.body input[type=text]').first().fill(String(value));
      await d.locator(`.buttons button:text-is("${button}")`).click();
      await w.waitForTimeout(300);
    },
    async closeDialogs() { await w.evaluate(() => window.MS.ui.closeAll()); await w.waitForTimeout(100); },
    // ---- canvas: real mouse clicks at a point in inches ----
    async screenAt(x, y) {
      return w.evaluate(([x, y]) => { const r = document.getElementById('canvas').getBoundingClientRect(); const [sx, sy] = window.MS.canvas.toScreen(x, y); return [r.left + sx, r.top + sy]; }, [x, y]);
    },
    async clickAt(x, y, mods) { const [sx, sy] = await app.screenAt(x, y); await w.mouse.click(sx, sy, mods ? { modifiers: mods } : undefined); await w.waitForTimeout(200); },
    async dragFrom(x0, y0, x1, y1) {
      const [a, b] = await app.screenAt(x0, y0); const [c, d] = await app.screenAt(x1, y1);
      await w.mouse.move(a, b); await w.mouse.down(); await w.mouse.move((a + c) / 2, (b + d) / 2); await w.mouse.move(c, d); await w.mouse.up(); await w.waitForTimeout(200);
    },
    async fit() { await app.topButton('Fit'); },
    // click the die near its lower-left corner (inside it, clear of lettering and panels)
    async clickDie(stoneIndex = -1) {
      const b = await w.evaluate((i) => { const d = window.MS.doc; const dies = d.objects.filter((o) => o.part === 'stone-die'); const die = dies[i < 0 ? dies.length + i : i]; return die ? d.bbox(die) : null; }, stoneIndex);
      assert.ok(b, 'a die on the page');
      await app.clickAt(b.x0 + 0.35, b.y0 + 0.35);
      return b;
    },
    // ---- reading the job ----
    objects: () => w.evaluate(() => window.MS.doc.objects.map((o) => { let b = null; try { b = window.MS.doc.bbox(o); } catch (e) { /* none */ } return { id: o.id, type: o.type, part: o.part || null, finish: o.finish || null, name: o.name || '', text: o.text, font: o.font, capHeight: o.capHeight, stoneId: o.stoneId, group: o.group || null, box: b && { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, w: b.w, h: b.h, cx: b.cx, cy: b.cy } }; })),
    sel: () => w.evaluate(() => window.MS.sel.slice()),
    eval: (fn, arg) => w.evaluate(fn, arg),
    fileDialogs: () => ea.evaluate(() => global.__fileDialogs.slice()),
    nextFile: (f) => ea.evaluate((x, f) => { global.__nextOpen.push(f); }, f), // the next Open dialog answers with this file
    // type into the top bar's X / Y / W / H boxes (Keep proportions off unless asked)
    async size(vals, keep = false) {
      const lock = w.locator('#pb-lock'); if ((await lock.isChecked()) !== keep) await lock.click();
      for (const [k, v] of Object.entries(vals)) { await w.fill(`#pb-${k}`, String(v)); await w.press(`#pb-${k}`, 'Enter'); await w.waitForTimeout(120); }
    },
    async marquee(x0, y0, x1, y1) { await app.tool('Pick'); await app.dragFrom(x0, y0, x1, y1); },
    async rect(x0, y0, x1, y1) { await app.tool('Rect'); await app.dragFrom(x0, y0, x1, y1); await app.tool('Pick'); return (await app.sel())[0]; },
    // ---- common steps ----
    async buildStone(fields = {}) {
      await app.tool('ST');
      for (const [k, v] of Object.entries(fields)) await app.fill('Stone Builder', k, v);
      await app.press('Stone Builder', 'OK');
      if (await app.hasDialog('Stone Builder')) { // stones already drawn: it asks
        const ask = w.locator('.dialog .buttons button:has-text("Add new stone")');
        if (await ask.count()) { await ask.click(); await w.waitForTimeout(300); }
      }
      await app.fit();
    },
    async addText(text, x, y) {
      await app.tool('Text');
      await app.clickAt(x, y);
      await app.prompt(text);
      return w.evaluate(() => window.MS.sel[0]);
    },
  };
  return app;
}

/** Run fn with a fresh app; kills it afterwards whatever happens; saves an error screenshot on failure. */
export async function withApp(name, opts, fn) {
  if (typeof opts === 'function') { fn = opts; opts = {}; }
  const app = await launch(opts);
  try { return await fn(app); } catch (e) { try { await app.shot(`${name}-error`); } catch (e2) { /* window gone */ } throw e; } finally { await app.close(); }
}

// ---------- a small local granite library served over http (index.json + images with SHA-256) ----------
export function makeGraniteServer(ids = ['test-grey', 'test-red']) {
  const jpeg = require('jpeg-js');
  const files = {};
  const img = (w, h, rgb) => { const data = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { const n = (i * 7919) % 23; data[i * 4] = Math.min(255, rgb[0] + n); data[i * 4 + 1] = Math.min(255, rgb[1] + n); data[i * 4 + 2] = Math.min(255, rgb[2] + n); data[i * 4 + 3] = 255; } return jpeg.encode({ data, width: w, height: h }, 80).data; };
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const items = ids.map((id, k) => {
    const base = k ? [150, 40, 40] : [90, 90, 95];
    const ent = (rel, buf) => { files[rel] = buf; return { file: rel, bytes: buf.length, sha256: sha(buf) }; };
    return {
      id, name: id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), folder: `granites/${id}`, tileInches: 12,
      finishes: { polish: ent(`granites/${id}/polish.jpg`, img(32, 32, base)), frost: ent(`granites/${id}/frost.jpg`, img(32, 32, base.map((v) => v + 80))), rough: ent(`granites/${id}/rough.jpg`, img(32, 32, base.map((v) => v + 40))) },
      pitching: { h: { ...ent(`granites/${id}/pitch-h.jpg`, img(64, 8, base)), inches: [24, 3] }, v: { ...ent(`granites/${id}/pitch-v.jpg`, img(8, 64, base)), inches: [3, 24] } },
    };
  });
  const stats = { requests: 0, corrupt: new Set() };
  const server = http.createServer((req, res) => {
    stats.requests++;
    const rel = decodeURIComponent(req.url.replace(/^\/+/, '').split('?')[0]);
    if (rel === 'granites/index.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ name: 'test granites', count: items.length, base: `http://127.0.0.1:${server.address().port}/`, items })); return; }
    const buf = files[rel];
    if (!buf) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-length': buf.length });
    res.end(stats.corrupt.has(rel) ? Buffer.from(buf).fill(7, 100, 140) : buf);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, items, stats, url: `http://127.0.0.1:${server.address().port}/granites/index.json`, close: () => new Promise((r) => server.close(r)) })));
}

export async function reachable(url, ms = 8000) {
  try { const r = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(ms) }); return r.ok; } catch (e) { return false; }
}

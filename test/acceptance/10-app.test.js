'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { assert, core, blocked, FIX, ROOT, OUT, folders, assets, tmpDir } = require('./helpers');

const newest = (dir) => {
  let t = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else t = Math.max(t, fs.statSync(p).mtimeMs); } };
  walk(dir); return t;
};

test('A-1 App: Windows installer builds', (t) => {
  const dist = path.join(ROOT, 'dist');
  const findExe = () => (fs.existsSync(dist) ? fs.readdirSync(dist).filter((f) => /Setup.*\.exe$/i.test(f)) : []);
  const fresh = () => findExe().some((f) => fs.statSync(path.join(dist, f)).mtimeMs >= Math.max(newest(path.join(ROOT, 'app')), newest(path.join(ROOT, 'core'))));
  if (!fresh()) {
    if (process.env.MONUSHOP_SKIP_INSTALLER) return blocked(t, 'installer build skipped (MONUSHOP_SKIP_INSTALLER set)');
    const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron-builder', '--win', 'nsis', '--x64', '--publish', 'never'], { cwd: ROOT, encoding: 'utf8', timeout: 900000 });
    fs.writeFileSync(path.join(OUT, 'installer-build.log'), `${r.stdout}\n${r.stderr}`);
    assert.equal(r.status, 0, `electron-builder failed (test-output/installer-build.log): ${(r.stderr || '').slice(-800)}`);
  }
  const exe = findExe();
  assert.ok(exe.length, 'MonuDraft Setup .exe in dist/');
  const buf = fs.readFileSync(path.join(dist, exe[0]));
  assert.equal(buf.slice(0, 2).toString(), 'MZ', 'a Windows program');
  assert.ok(buf.length > 30e6, 'carries the app');
  t.diagnostic(`installer: dist/${exe[0]} (${(buf.length / 1e6).toFixed(0)} MB) - running it needs the shop PC`);
});

test('A-1m App: Mac build (for testing on a Mac) packages and passes its own smoke check', (t) => {
  if (process.platform !== 'darwin') return blocked(t, 'Mac build needs a Mac');
  const app = path.join(ROOT, 'dist', `mac-${process.arch}`, 'MonuDraft.app');
  const bin = path.join(app, 'Contents', 'MacOS', 'MonuDraft');
  const stale = !fs.existsSync(bin) || fs.statSync(bin).mtimeMs < Math.max(newest(path.join(ROOT, 'app')), newest(path.join(ROOT, 'core')), fs.statSync(path.join(ROOT, 'package.json')).mtimeMs);
  if (stale) {
    if (process.env.MONUSHOP_SKIP_INSTALLER) return blocked(t, 'Mac build skipped (MONUSHOP_SKIP_INSTALLER set)');
    const r = spawnSync('npx', ['electron-builder', '--mac', 'dir', '--publish', 'never'], { cwd: ROOT, encoding: 'utf8', timeout: 900000 });
    fs.writeFileSync(path.join(OUT, 'mac-build.log'), `${r.stdout}\n${r.stderr}`);
    assert.equal(r.status, 0, `electron-builder --mac failed (test-output/mac-build.log): ${(r.stderr || '').slice(-800)}`);
  }
  const out = path.join(tmpDir('macsmoke'), 'smoke.json');
  const r = spawnSync(bin, ['--smoke'], { env: { ...process.env, MONUSHOP_SMOKE_OUT: out }, encoding: 'utf8', timeout: 180000 });
  assert.ok(fs.existsSync(out), `no smoke result from the packaged app (exit ${r.status})`);
  const res = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(res.errors || [], [], 'no errors in the packaged app');
  assert.equal(res.ok, true);
  t.diagnostic(`packaged app: ${path.relative(ROOT, app)}`);
});

test('A-2 App: the app starts (window opens, every dialog builds, the full job runs through the window)', () => {
  const out = path.join(tmpDir('smoke'), 'smoke.json');
  const electron = require('electron'); // path to the binary
  const r = spawnSync(electron, [ROOT, '--smoke'], { env: { ...process.env, MONUSHOP_SMOKE_OUT: out, ELECTRON_ENABLE_LOGGING: '0' }, encoding: 'utf8', timeout: 180000 });
  fs.writeFileSync(path.join(OUT, 'smoke.log'), `${r.stdout}\n${r.stderr}`);
  assert.ok(fs.existsSync(out), `no smoke result (exit ${r.status}); see test-output/smoke.log`);
  const res = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.writeFileSync(path.join(OUT, 'smoke.json'), JSON.stringify(res, null, 1));
  assert.deepEqual(res.errors || [], [], 'no errors in the window');
  assert.equal(res.ok, true);
  assert.equal(r.status, 0);
});

test('A-3 App: a full job - serp die on a base, SMITH panel, two lines of dates, a dogwood design, finishes, proof, cut file - runs start to finish with no errors', (t) => {
  let design = path.join(FIX, 'standin-dogwood.svg'), which = 'stand-in dogwood (our own test art)';
  if (assets.svgs) {
    const idx = core.library.buildIndex(new core.library.LocalFolderSource(folders.library));
    const hit = core.library.search(idx, 'dogwood')[0];
    if (hit) { design = hit.file; which = `MonuClip ${hit.number} ${hit.name}`; }
  }
  const job = core.job.runFullJob({ designFile: design, designName: 'Dogwood', outDir: tmpDir('fulljob') });
  for (const s of job.steps) t.diagnostic(`${s.ok ? 'ok  ' : 'FAIL'} ${s.step}: ${s.detail}`);
  t.diagnostic(`design: ${which}`);
  assert.deepEqual(job.errors, []);
  assert.equal(job.steps.length, 12, 'every step of the job ran');
  for (const k of ['job', 'pdf', 'jpg', 'dxf', 'plt']) assert.ok(fs.statSync(job.files[k]).size > 100, `${k} written`);
  assert.equal(job.cutCheck.pass, true);
  for (const f of ['plt', 'pdf', 'jpg', 'dxf', 'job', 'proofSvg']) fs.copyFileSync(job.files[f], path.join(OUT, `full-job${path.extname(job.files[f])}`));
});

test('A-4 App: install on the shop PC and run the full job by hand', (t) => {
  blocked(t, 'needs the shop\'s Windows PC (the shop checklist); the build machine builds the installer but cannot run it');
});

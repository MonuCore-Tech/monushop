'use strict';
// Shared helpers for the acceptance suite. Numbers come from docs/SPEC.md.
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const core = require('../../core');

const ROOT = path.join(__dirname, '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures');
const OUT = path.join(ROOT, 'test-output');
fs.mkdirSync(OUT, { recursive: true });

function near(actual, expected, tol, what = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${what} expected ${expected} ±${tol}, got ${actual}`);
}
// A test that needs something this machine doesn't have is BLOCKED, not failed
function blocked(t, why) { t.skip(`BLOCKED: ${why}`); }

const folders = core.settings.resolveFolders({});
const assets = core.settings.assetStatus(folders);

function tmpDir(name) { return fs.mkdtempSync(path.join(os.tmpdir(), `monushop-${name}-`)); }

// "SMITH" at 1.5 in, as measured in the shop's font: 4.81 x 1.5 in
// (the Single Line rectangle 7.99 = 4.81 + 2 x 1.5 end spacing + 2 x 0.09). Our block font sets SMITH
// wider, so the measured panel tests use a lettering box of the shop's exact size.
function smithStandIn(doc, cy = 0) {
  return doc.add({ type: 'shape', path: core.geom.rect(-4.81 / 2, cy - 0.75, 4.81 / 2, cy + 0.75), finish: 'Black', name: 'SMITH (1.5 in, shop font size)' });
}

module.exports = { assert, near, blocked, core, ROOT, FIX, OUT, folders, assets, tmpDir, smithStandIn };

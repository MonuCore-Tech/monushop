'use strict';
// Granite library: a granite whose pictures were updated online counts as not downloaded.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isDownloaded } = require('../../app/granite-lib');

test('isDownloaded: true when every file is there at the listed size, false after an online update', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glib-'));
  const g = path.join(dir, 'india-red');
  fs.mkdirSync(g);
  fs.writeFileSync(path.join(g, 'granite.json'), '{}');
  fs.writeFileSync(path.join(g, 'polish.jpg'), Buffer.alloc(10));
  fs.writeFileSync(path.join(g, 'pitch-h.jpg'), Buffer.alloc(4));
  const item = (polishBytes) => ({ id: 'india-red', finishes: { polish: { file: 'granites/india-red/polish.jpg', bytes: polishBytes } }, pitching: { h: { file: 'granites/india-red/pitch-h.jpg', bytes: 4 } } });
  assert.strictEqual(isDownloaded(dir, item(10)), true);
  assert.strictEqual(isDownloaded(dir, item(12)), false, 'size changed online');
  assert.strictEqual(isDownloaded(dir, item(undefined)), true, 'older lists without sizes still count');
  fs.rmSync(path.join(g, 'pitch-h.jpg'));
  assert.strictEqual(isDownloaded(dir, item(10)), false, 'missing strip');
  fs.rmSync(dir, { recursive: true, force: true });
});

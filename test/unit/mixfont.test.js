'use strict';
// MixFont client with a fake network and a fake key store: the flow works, and the key never
// lands in any file the font folder gets.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mixfont = require('../../app/mixfont');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mixfont-test-'));
const app = { getPath: () => path.join(tmp, 'user') };
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('base64')), decryptString: (b) => Buffer.from(String(b).slice(4), 'base64').toString() };
const KEY = 'test_key_not_real_123';

test('key is stored encrypted, not in plain text', () => {
  assert.equal(mixfont.hasKey(app, safeStorage), false);
  mixfont.setKey(app, safeStorage, KEY);
  assert.equal(mixfont.hasKey(app, safeStorage), true);
  const raw = fs.readFileSync(path.join(tmp, 'user', 'mixfont-key.bin'), 'utf8');
  assert.ok(!raw.includes(KEY));
});

test('generate: posts, polls, downloads the TTF, never writes the key', async () => {
  const calls = [];
  let polls = 0;
  global.fetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    const json = (o, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(o), arrayBuffer: async () => new ArrayBuffer(0) });
    if (url.endsWith('/font-generations/text')) {
      assert.equal(opts.headers['x-api-key'], KEY);
      assert.deepEqual(JSON.parse(opts.body), { prompt: 'condensed flare serif', glyph_set: 'standard' });
      return json({ id: 'g1', status: 'preparing', progress_percent: 0 }, 201);
    }
    if (url.endsWith('/font-generations/g1')) { polls++; return json(polls < 2 ? { id: 'g1', status: 'generating', progress_percent: 50 } : { id: 'g1', status: 'succeeded', progress_percent: 100, ttf_url: 'https://static.mixfont.com/uploads/generated/g1/font.ttf' }); }
    if (url.endsWith('font.ttf')) return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('TTFDATA') };
    throw new Error('unexpected ' + url);
  };
  const realSet = global.setTimeout;
  global.setTimeout = (fn) => realSet(fn, 1);
  try {
    const folder = path.join(tmp, 'fonts');
    const r = await mixfont.generate(app, safeStorage, { prompt: 'condensed flare serif', glyphSet: 'standard', name: 'Shop Flare', fontsFolder: folder }, () => {});
    assert.equal(path.basename(r.file), 'Shop Flare.ttf');
    assert.equal(fs.readFileSync(r.file, 'utf8'), 'TTFDATA');
    for (const f of fs.readdirSync(folder)) assert.ok(!fs.readFileSync(path.join(folder, f), 'utf8').includes(KEY), f + ' holds the key');
    assert.ok(calls.some((c) => c.url.endsWith('font.ttf')) && !calls.find((c) => c.url.endsWith('font.ttf')).opts.headers, 'download must not send the key');
  } finally { global.setTimeout = realSet; }
});

test('no key -> plain-English error', async () => {
  mixfont.setKey(app, safeStorage, '');
  await assert.rejects(mixfont.generate(app, safeStorage, { prompt: 'x', fontsFolder: tmp }), /No MixFont API key/);
});

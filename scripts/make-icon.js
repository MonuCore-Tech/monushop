#!/usr/bin/env node
'use strict';
// Draws MonuShop's app icon (our own: a gray serp-top die on a base) as build/icon.png, 512 x 512.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const G = require('../core/geom');
const S = require('../core/stone');

const N = 512;
const px = Buffer.alloc(N * N * 4, 0);
const geo = S.buildStoneGeometry({ style: 'Serp Top', dieLength: 36, dieHeight: 26, dropL: 4, dropR: 4, baseLength: 46, baseHeight: 8 });
const k = N / 54, ox = N / 2, oy = N - 40; // inches -> pixels (y down)
const fill = (path, rgb) => {
  const polys = G.flatten(path, 0.01).map((p) => p.pts.map(([x, y]) => [ox + x * k, oy - y * k]));
  for (let j = 0; j < N; j++) {
    const yc = j + 0.5, xs = [];
    for (const pts of polys) for (let i = 0, m = pts.length - 1; i < pts.length; m = i++) {
      const [x1, y1] = pts[m], [x2, y2] = pts[i];
      if ((y1 > yc) !== (y2 > yc)) xs.push(x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil(xs[q] - 0.5)); i < Math.min(N, xs[q + 1] - 0.5); i++) {
      const o = (j * N + i) * 4; px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = 255;
    }
  }
};
fill(geo.parts.find((p) => p.part === 'stone-base').path, [90, 90, 90]);
fill(geo.die.path, [178, 178, 178]);
fill(G.ring(G.rect(-11, 10, 11, 17), 0, 1, 'miter'), [20, 20, 20]);
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let j = 0; j < N; j++) { raw[j * (N * 4 + 1)] = 0; px.copy(raw, j * (N * 4 + 1) + 1, j * N * 4, (j + 1) * N * 4); }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), png);
console.log('build/icon.png written');

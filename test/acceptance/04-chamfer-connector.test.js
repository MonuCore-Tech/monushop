'use strict';
const { test } = require('node:test');
const { assert, near, core } = require('./helpers');
const { Doc, geom: G } = core;
const SB = core.tools.shapeBuilder;
const CH = core.tools.chamfer;

function stone(style, extra = {}) {
  const d = new Doc();
  SB.buildStone(d, { style, dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3, ...extra });
  return d;
}

test('C-1 Chamfer / connector: follow serp, roof and oval tops', () => {
  for (const style of ['Serp Top', 'Roof Top', 'Oval Top']) {
    const d = stone(style);
    const die = d.die('1');
    const faces = CH.applyChamfer(d, die, { cutIn: 1, runTop: 6, runSide: 6, corners: 'Both', light: 'Left', seeThrough: 50 });
    assert.equal(faces.length, 4, `${style}: two faces per corner`);
    for (const f of faces) {
      near(G.area(G.intersection(f.path, die.path)), G.area(f.path), 1e-3, `${style}: chamfer face inside the die`);
      assert.ok(f.fill === '#ffffff' || f.fill === '#000000', 'pure white or black shading, never mid gray');
      assert.equal(f.part, 'shade-chamfer');
    }
    // top faces touch the die's own top at the corner and vanish 6 in along it
    const leftTop = faces.find((f) => f.name === 'Chamfer shading left top');
    const lt = G.bbox(leftTop.path);
    near(lt.y1, Math.max(G.topAt(die.path, -18 + 0.02), G.topAt(die.path, -12)), 0.01, `${style}: top face runs along the die's own top`);
    near(lt.x0, -18, 0.03, `${style}: starts at the corner (oval tops meet the side nearly upright)`);
    near(lt.x1 - lt.x0, 6, 0.01, `${style}: runs 6 in along the top from the corner`);
    const con = CH.applyConnector(d, die, { inset: 2, depth: 1 });
    const cb = G.bbox(con.path);
    near(cb.x0, -16, 1e-6, `${style}: 2 in in from the left`); near(cb.x1, 16, 1e-6, `${style}: 2 in in from the right`);
    for (let x = -15.5; x <= 15.5; x += 1.55) near(G.topAt(con.path, x), G.topAt(die.path, x), 0.002, `${style}: connector top follows the die top at x=${x.toFixed(2)}`);
    near(cb.y0, Math.min(G.topAt(die.path, -16), G.topAt(die.path, 16)) - 1, 1e-4, `${style}: flat bottom 1 in below the lower shoulder point`.replace('', ''));
    assert.equal(con.finish, 'Frost');
  }
});

test('C-2 Chamfer / connector: redrawn when the stone changes (serp -> roof), with their own settings', () => {
  const d = stone('Serp Top');
  CH.applyChamfer(d, d.die('1'), { cutIn: 0.75, runTop: 5, runSide: 4, corners: 'Both', light: 'Right', seeThrough: 40 });
  CH.applyConnector(d, d.die('1'), { inset: 3, depth: 1.5 });
  SB.buildStone(d, { ...SB.recipeOf(d, '1'), style: 'Roof Top', dropL: 1, dropR: 1, dieHeight: 22 });
  const die = d.die('1');
  const faces = d.objects.filter((o) => o.part === 'shade-chamfer');
  const con = d.objects.filter((o) => o.part === 'panel-connector');
  assert.equal(faces.length, 4); assert.equal(con.length, 1);
  assert.deepEqual(faces[0].recipe, { cutIn: 0.75, runTop: 5, runSide: 4, corners: 'Both', light: 'Right', seeThrough: 40 });
  assert.deepEqual(con[0].recipe, { inset: 3, depth: 1.5 });
  const cb = G.bbox(con[0].path);
  near(cb.y1, 22, 1e-6, 'connector reaches the new roof peak');
  near(cb.y0, G.topAt(die.path, -15) - 1.5, 1e-4, 'connector bottom follows the roof');
  for (let x = -14; x <= 14; x += 3.5) near(G.topAt(con[0].path, x), G.topAt(die.path, x), 0.002, `follows the roof at ${x}`);
  const lt = G.bbox(faces.find((f) => f.name === 'Chamfer shading left top').path);
  near(lt.x0, -18, 0.01, 'chamfer redrawn at the new corner');
  near(lt.y1, G.topAt(die.path, -18 + 5), 0.01, 'chamfer runs 5 in up the new roof line');
});

test('C-3 Chamfer / connector: chamfer faces never reach the cut file (the connector does)', () => {
  const d = stone('Serp Top', { faces: true, shoulder: 'Scotia', shoulderSize: 0.75 });
  CH.applyChamfer(d, d.die('1'), {});
  CH.applyConnector(d, d.die('1'), {});
  assert.ok(d.objects.some((o) => o.part === 'shade-face'));
  core.cut.prep.plotPage(d);
  assert.equal(d.objects.filter((o) => (o.part || '').startsWith('shade-')).length, 0, 'plot page has no proof shading');
  assert.equal(d.objects.filter((o) => o.part === 'panel-connector').length, 2, 'both connector contours stay on the plot page');
  // and even straight from the design page the cut file skips them
  d.setPage(0);
  const paths = core.cut.hpgl.collectCutPaths(d);
  assert.equal(paths.filter((p) => (p.part || '').startsWith('shade-')).length, 0);
  assert.ok(paths.some((p) => p.part === 'panel-connector'));
});

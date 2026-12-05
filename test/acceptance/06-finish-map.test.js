'use strict';
const { test } = require('node:test');
const { assert, core } = require('./helpers');
const F = core.finish;

// The table in docs/SPEC.md "Finish classes - the shared map"
const TABLE = [
  ['Black', '0', 0, 100], ['White', '3', 255, 0], ['Frost', '4', 229, 10], ['Rock Pitch', '5', 204, 20],
  ['Polish', '6', 178, 30], ['Rough Rock', '7', 153, 40], ['Starburst', '8', 127, 50], ['Dark Grey', null, 51, 80],
];
// MonuDraw's grey keys (src/lib/finish-resolver.ts GREY_KEYS) - the same map MonuDraw uses
const MONUDRAW_GREY_KEYS = [{ id: '0', key: 0 }, { id: '6', key: 178 }, { id: '5', key: 204 }, { id: '4', key: 229 }, { id: '3', key: 255 }];

test('F-1 Finish map: fill IDs and gray values exactly as the spec (Frost 229, Polish 178, Rock Pitch 204...), same as MonuDraw', () => {
  for (const [name, id, gray, pct] of TABLE) {
    assert.equal(F.finishId(name), id, `${name} ID`);
    assert.equal(F.finishGray(name), gray, `${name} gray`);
    assert.equal(F.finishByName(name).pct, pct, `${name} gray %`);
    if (id !== null) assert.equal(F.finishById(id).name, name);
  }
  assert.equal(F.FINISHES.length, TABLE.length);
  for (const k of MONUDRAW_GREY_KEYS) {
    assert.equal(F.finishId(F.finishFromGray(k.key)), k.id, `MonuDraw grey key ${k.key}`);
  }
  // MonuDraw: Rough Rock and Starburst are never guessed from a gray; "E" is carried as-is (meaning unknown)
  assert.equal(F.finishFromGray(153), null); assert.equal(F.finishFromGray(127), null);
  assert.equal(F.finishById('E').id, 'E');
  // the gray on screen comes from the finish tag, not the other way round
  const d = new core.Doc();
  const s = d.add({ type: 'shape', path: core.geom.rect(0, 0, 1, 1) });
  core.tools.finishTools.applyFinish(d, [s.id], 'Polish');
  assert.equal(d.get(s.id).finishId, '6'); assert.equal(d.fillOf(d.get(s.id)), '#b2b2b2');
});

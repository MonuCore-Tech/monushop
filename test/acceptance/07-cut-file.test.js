'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
const { assert, near, core, FIX, tmpDir } = require('./helpers');
const { Doc, geom: G } = core;
const prep = core.cut.prep;
const H = core.cut.hpgl;

// A stencil job: stone, panel, lettering (incl. letter insides), a design, a connector
let cached = null;
function stencil() {
  if (cached) return cached;
  const job = core.job.runFullJob({ designFile: path.join(FIX, 'standin-dogwood.svg'), outDir: tmpDir('cut') });
  assert.deepEqual(job.errors, [], 'full job ran');
  const d = job.doc;
  const pi = d.pages.findIndex((p) => prep.isPlotPage(p));
  assert.ok(pi > 0, 'the job made a plot page');
  d.setPage(pi);
  const paths = H.collectCutPaths(d);
  const prof = core.cut.profiles.getProfile('usb-roll-cutter');
  const out = H.writeHpgl(paths, prof);
  const parsed = H.parseHpgl(out.text, prof.stepsPerInch);
  cached = { d, paths, out, parsed, prof };
  return cached;
}

test('K-1 Cut file: every shape closed or flagged', () => {
  const { d } = stencil();
  assert.equal(prep.openShapes(d).length, 0, 'the job\'s stencil is all closed shapes');
  const x = new Doc();
  x.add({ type: 'shape', path: G.rect(0, 0, 4, 4), finish: 'Black' });
  const line = x.add({ type: 'shape', path: G.polyline([[0, 6], [3, 6], [3, 8]]), stroke: { width: 0.003, color: '#000' } });
  const open = prep.openShapes(x);
  assert.equal(open.length, 1); assert.equal(open[0].id, line.id);
  assert.deepEqual(open[0].ends, [[0, 6], [3, 8]], 'open ends found (marked red in the window)');
  const chk = prep.cutCheck(x);
  assert.equal(chk.pass, false); assert.match(chk.report, /Open shapes: 1/);
});

test('K-2 Cut file: no duplicates (stacked copies found and removed)', () => {
  const { d } = stencil();
  assert.equal(prep.duplicates(d).length, 0, 'none in the job');
  const x = new Doc();
  const a = x.add({ type: 'shape', path: G.ellipse(0, 0, 2, 1), finish: 'Black' });
  x.add({ type: 'shape', path: G.ellipse(0, 0, 2, 1).map(G.reverseSub), finish: 'Black' }); // same outline, other direction
  x.add({ type: 'shape', path: G.ellipse(0, 0, 2, 1.01), finish: 'Black' }); // different
  assert.equal(prep.removeDuplicates(x), 1);
  assert.equal(x.objects.length, 2); assert.ok(x.get(a.id));
});

test('K-3 Cut file: nothing under 0.09 in', () => {
  const { d } = stencil();
  assert.equal(prep.specks(d).length, 0, 'no specks in the job');
  const x = new Doc();
  x.add({ type: 'shape', path: G.rect(0, 0, 0.08, 0.05), finish: 'Black' });
  x.add({ type: 'shape', path: G.rect(1, 1, 1.2, 1.05), finish: 'Black' }); // long enough one way
  assert.equal(prep.specks(x).length, 1);
  assert.equal(prep.deleteSmall(x), 1);
  assert.equal(prep.cutCheck(x).pass, true);
});

test('K-4 Cut file: text converted (no live text reaches the cutter)', () => {
  const { d } = stencil();
  assert.equal(d.objects.filter((o) => o.type === 'text').length, 0, 'plot page holds curves only');
  const design = d.pages[0].objects.filter((o) => o.type === 'text');
  assert.ok(design.length >= 3, 'the design page keeps live, retypeable lettering');
  const chk = prep.cutCheck(d);
  assert.equal(chk.liveText, 0); assert.equal(chk.pass, true, chk.report);
  // letters with an outline band: one Black band with letter-shaped holes plus the Frost letters, and the letter
  // edges cut once (not once for the letters and again for the band's inside edge)
  const outlined = new Set(design.filter((o) => o.outline > 0).map((o) => o.id));
  const fromIt = d.objects.filter((o) => outlined.has(o.sourceId));
  assert.ok(fromIt.some((o) => o.finish === 'Black') && fromIt.some((o) => o.finish === 'Frost'), 'letters and their outline band');
  const doubled = prep.doubledLength(H.collectCutPaths(d));
  assert.ok(doubled < 0.05, `no line cut twice (${doubled.toFixed(3)} in)`);
});

test('K-5 Cut file: the .plt parsed back and drawn matches the drawing within 0.005 in', () => {
  const { paths, out, parsed } = stencil();
  assert.equal(parsed.length, paths.length, 'one cut per path');
  const ordered = out.order.map((i) => paths[i]);
  let worst = 0;
  ordered.forEach((p, k) => {
    const run = parsed[k];
    p.pts.forEach(([x, y], i) => {
      const [u, v] = run[i];
      worst = Math.max(worst, Math.hypot(u + out.origin[0] - x, v + out.origin[1] - y));
    });
  });
  assert.ok(worst <= 0.005, `worst point error ${worst}`);
  // the true curves (not just their points): sample the serp top and find the cut within 0.005
  const die = stencil().d.pages[0].objects.find((o) => o.part === 'stone-die');
  const runs = parsed.map((r) => r.map(([u, v]) => [u + out.origin[0], v + out.origin[1]]));
  const seg = die.path[0].segs.find((s) => s.t === 'C');
  const prev = die.path[0].segs[die.path[0].segs.indexOf(seg) - 1];
  for (let t = 0; t <= 1; t += 0.05) {
    const x = G.bez(prev.x, seg.x1, seg.x2, seg.x, t), y = G.bez(prev.y, seg.y1, seg.y2, seg.y, t);
    let best = Infinity;
    for (const run of runs) for (let i = 1; i < run.length; i++) best = Math.min(best, distSeg(x, y, run[i - 1], run[i]));
    assert.ok(best <= 0.005, `serp curve point ${t.toFixed(2)} off by ${best}`);
  }
});
function distSeg(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

test('K-6 Cut file: insides cut before outsides', () => {
  const { parsed } = stencil();
  // in the file's order, any cut lying inside another cut must come before it
  let pairs = 0;
  for (let i = 0; i < parsed.length; i++) {
    for (let j = 0; j < parsed.length; j++) {
      if (i === j) continue;
      const inner = parsed[i], outer = parsed[j];
      const probe = inner.slice(0, Math.min(inner.length, 40));
      if (outer.length > 3 && probe.every((pt) => G.pointInPoly(pt, outer))) { pairs++; assert.ok(i < j, `cut ${i} lies inside cut ${j} but comes after it`); }
    }
  }
  assert.ok(pairs > 10, `nested cuts checked (${pairs})`);
});

test('K-7 Cut file: overcut present on closed paths', () => {
  const { paths, out, parsed, prof } = stencil();
  const ordered = out.order.map((i) => paths[i]);
  let n = 0;
  ordered.forEach((p, k) => {
    if (!p.closed) return;
    n++;
    // after closing back on its start point the knife runs on along the start of the path
    const run = parsed[k];
    const np = p.pts.length; // run[np] is the start point again
    near(run[np][0], run[0][0], 1e-9, 'closes on its start'); near(run[np][1], run[0][1], 1e-9, 'closes on its start');
    let tail = 0;
    for (let i = np + 1; i < run.length; i++) tail += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
    near(tail, prof.overcut, 0.002, `overcut on cut ${k}`);
  });
  assert.ok(n > 20 && prof.overcut > 0, 'closed paths checked');
  assert.match(out.text, /^IN;SP1;/, 'HP-GL starts the cutter cleanly');
  assert.match(out.text, /PU0,0;SP0;\n$/, 'parks the head at the end');
});

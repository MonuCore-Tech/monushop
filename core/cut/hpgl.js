'use strict';
// Cut File: HPGL / PLT for any sign-shop roll or flatbed cutter.
// Smallest shapes first (insides come out before outsides so the stencil doesn't shift), overcut on
// closed paths, 1016 steps per inch by default, origin at the job's lower-left corner.
const G = require('../geom');
const L = require('../tools/lettering');
const OV = require('./overlap');

const CUT_TOL = 0.001; // curves broken into straight moves within 0.001 in of the true curve

// Every cut path on the page (or the given ids). Proof shading, photos, panel guides, vase placeholders and hidden
// layers are skipped; with no ids the base and vase art are skipped too (unless they are on a plot page, where the
// shop picked them on purpose). Each line is cut once: a stretch shared by two pieces is only cut by one of them.
// opts.cutOnce = false keeps every piece's whole outline.
function collectCutPaths(doc, ids, opts = {}) {
  const prep = require('./prep');
  const picked = !!(ids && ids.length);
  const objs = (picked ? doc.expand(ids).map((id) => doc.get(id)) : doc.objects).filter(Boolean);
  const out = [];
  for (const o of objs) {
    const lay = doc.layer(o.layer);
    if (lay && (lay.visible === false || lay.printable === false)) continue;
    if (o.type === 'image' || prep.NEVER_CUT(o)) continue;
    if (!picked && !o.plot && prep.ONLY_IF_PICKED.includes(o.part)) continue;
    const paths = o.type === 'text' ? L.textToShapes(doc, o).map((s) => s.path) : [o.path];
    for (const p of paths) {
      for (const poly of G.flatten(p, CUT_TOL)) {
        if (poly.pts.length < 2) continue;
        out.push({ pts: poly.pts, closed: poly.closed, id: o.id, part: o.part || null });
      }
    }
  }
  return opts.cutOnce === false ? out : OV.cutOnce(out);
}

function polyBox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// smallest first: a path inside another always has the smaller box, so insides are cut before outsides
function orderPaths(paths) {
  return paths.map((p, i) => ({ ...p, i, box: polyBox(p.pts) }))
    .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h || a.i - b.i);
}

// run on along the start of a closed path for `overcut` inches (exactly, the last point interpolated)
function withOvercut(pts, overcut) {
  const ring = [...pts, pts[0]];
  if (!(overcut > 0)) return ring;
  const out = ring.slice();
  let left = overcut;
  for (let i = 1; i < ring.length && left > 1e-9; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    const d = Math.hypot(bx - ax, by - ay);
    if (d <= left) { out.push([bx, by]); left -= d; } else { out.push([ax + ((bx - ax) * left) / d, ay + ((by - ay) * left) / d]); left = 0; }
  }
  return out;
}

/**
 * Write HPGL. profile: { stepsPerInch=1016, overcut=0.02, init='IN;', speed, force, rotate=false, mirror=false,
 *   penUpEach=true, trailer='PU0,0;SP0;', originMargin=0 }
 * Returns { text, stats: { paths, closed, inches, width, height } }
 */
function writeHpgl(paths, profile = {}) {
  const p = { stepsPerInch: 1016, overcut: 0.02, init: 'IN;', trailer: 'PU0,0;SP0;', rotate: false, mirror: false, originMargin: 0, ...profile };
  const ordered = orderPaths(paths);
  const all = ordered.flatMap((q) => q.pts);
  const box = polyBox(all.length ? all : [[0, 0]]);
  const upi = p.stepsPerInch;
  const tf = ([x, y]) => {
    let u = x - box.x0 + p.originMargin, v = y - box.y0 + p.originMargin;
    if (p.mirror) u = box.w + 2 * p.originMargin - u;
    if (p.rotate) [u, v] = [v, box.w + 2 * p.originMargin - u]; // 90 degrees: job's width runs along the cutter's y
    return `${Math.round(u * upi)},${Math.round(v * upi)}`;
  };
  const lines = [];
  let head = p.init || '';
  if (p.speed) head += `VS${p.speed};`;
  if (p.force) head += `FS${p.force};`;
  head += 'SP1;';
  lines.push(head);
  let inches = 0, closed = 0;
  for (const q of ordered) {
    const pts = q.closed ? withOvercut(q.pts, p.overcut) : q.pts;
    if (q.closed) closed++;
    lines.push(`PU${tf(pts[0])};PD${pts.slice(1).map(tf).join(',')};`);
    for (let i = 1; i < pts.length; i++) inches += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  lines.push(p.trailer);
  return { text: lines.join('\n') + '\n', stats: { paths: ordered.length, closed, inches, width: box.w, height: box.h }, origin: [box.x0, box.y0], order: ordered.map((q) => q.i) };
}

// Read a .plt back into pen-down polylines (inches). Handles IN, SP, PU, PD, PA, PR, VS, FS and point lists.
function parseHpgl(text, stepsPerInch = 1016) {
  const polylines = [];
  let x = 0, y = 0, down = false, relative = false, cur = null;
  const cmds = text.replace(/\s+/g, '').split(';').filter(Boolean);
  for (const c of cmds) {
    const op = c.slice(0, 2).toUpperCase();
    const nums = c.slice(2).split(',').filter((s) => s !== '').map(Number);
    if (op === 'PA') relative = false;
    if (op === 'PR') relative = true;
    if (['PU', 'PD', 'PA', 'PR'].includes(op)) {
      if (op === 'PU') down = false;
      if (op === 'PD') down = true;
      for (let i = 0; i + 1 < nums.length; i += 2) {
        const nx = relative ? x + nums[i] : nums[i], ny = relative ? y + nums[i + 1] : nums[i + 1];
        if (down) {
          if (!cur) { cur = [[x / stepsPerInch, y / stepsPerInch]]; polylines.push(cur); }
          cur.push([nx / stepsPerInch, ny / stepsPerInch]);
        } else cur = null;
        x = nx; y = ny;
      }
      if (op === 'PU') cur = null;
      if (op === 'PD' && nums.length === 0 && !cur) { cur = [[x / stepsPerInch, y / stepsPerInch]]; polylines.push(cur); }
    }
  }
  return polylines.filter((p) => p.length >= 2);
}

module.exports = { CUT_TOL, collectCutPaths, orderPaths, withOvercut, writeHpgl, parseHpgl, polyBox };

'use strict';
// Editing commands the canvas uses (select/move/scale/nodes/booleans/arrange/delete/duplicate),
// each one undo step. Dependent pieces rebuild live: move or retype lettering and its engaged
// background follows.
const G = require('./geom');
const L = require('./tools/lettering');
const P = require('./tools/panels');
const FT = require('./tools/finish-tools');

function move(doc, ids, dx, dy) {
  return doc.transaction('Move', () => {
    const all = doc.expand(ids);
    doc.move(all, dx, dy);
    L.refreshEngaged(doc, all);
  });
}
// Scale keeps the shop's numbers: panels are rebuilt at the new size (lines stay at their width, lettering keeps
// its height), hard-line bands and art line work are rebuilt at 0.09, and live text condenses without shrinking.
// opts.keepLines = false scales everything plainly.
function scale(doc, ids, sx, sy, cx, cy, opts = {}) {
  return doc.transaction('Scale', () => {
    const all = doc.expand(ids);
    const handled = new Set(), bgs = new Set();
    if (opts.keepLines !== false) {
      const keys = [...new Set(all.map((id) => P.partKey(doc, doc.get(id))).filter(Boolean))];
      const picked = new Set(all);
      for (const key of keys) {
        const done = P.rescalePanel(doc, key, sx, sy, cx, cy, picked);
        if (!done) continue;
        done.ids.forEach((id) => handled.add(id));
        done.backgrounds.forEach((id) => { handled.add(id); bgs.add(id); });
      }
    }
    const rest = all.filter((id) => !handled.has(id) && doc.get(id));
    doc.scale(rest, sx, sy, cx, cy, opts);
    if (opts.keepLines !== false) FT.rebuildBands(doc, rest);
    L.refreshEngaged(doc, all.filter((id) => doc.get(id) && !bgs.has(id)));
  });
}
function moveNode(doc, id, sub, seg, dx, dy) {
  return doc.transaction('Edit Node', () => {
    const o = doc.get(id); if (!o || o.type !== 'shape') throw new Error('Pick a shape to edit its nodes.');
    o.path = G.moveNode(o.path, sub, seg, dx, dy);
  });
}
function remove(doc, ids) { return doc.transaction('Delete', () => doc.remove(doc.expand(ids))); }
function duplicate(doc, ids, dx = 0.5, dy = -0.5) {
  return doc.transaction('Duplicate', () => {
    const made = [];
    const gmap = {};
    for (const id of doc.expand(ids)) {
      const o = doc.get(id);
      const c = JSON.parse(JSON.stringify(o)); delete c.id;
      if (o.group) { gmap[o.group] = gmap[o.group] || doc.group([], doc.groups[o.group] && doc.groups[o.group].name); c.group = gmap[o.group]; }
      made.push(doc.add(c));
    }
    doc.move(made, dx, dy);
    return made.map((m) => m.id);
  });
}
function group(doc, ids, name) { return doc.transaction('Group', () => doc.group(doc.expand(ids), name)); }
function ungroup(doc, ids) {
  return doc.transaction('Ungroup', () => { for (const id of ids) { const o = doc.get(id); if (o && o.group) doc.ungroup(o.group); } });
}
function arrange(doc, ids, where) {
  return doc.transaction('Arrange', () => {
    const list = doc.expand(ids);
    if (where === 'front') for (const id of list) doc.toFront(id);
    else for (const id of [...list].reverse()) doc.toBack(id);
  });
}
function setLayer(doc, ids, layer) {
  return doc.transaction('Move to Layer', () => { doc.addLayer(layer); for (const id of doc.expand(ids)) doc.get(id).layer = layer; });
}

// Boolean shape math. The result keeps the first (or target) shape's tags.
function boolean(doc, ids, op) {
  return doc.transaction(op[0].toUpperCase() + op.slice(1), () => {
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && (o.type === 'shape' || o.type === 'text'));
    if (objs.length < 2) throw new Error('Select two or more shapes.');
    const geo = (o) => doc.geometry(o);
    let target = objs[objs.length - 1]; // the last selected shape is the target
    let path;
    if (op === 'weld') path = G.unionAll(objs.map(geo));
    else if (op === 'intersect') path = objs.slice(1).reduce((acc, o) => G.intersection(acc, geo(o)), geo(objs[0]));
    else if (op === 'trim') path = G.difference(geo(target), G.unionAll(objs.slice(0, -1).map(geo)));
    else if (op === 'combine') path = objs.flatMap((o) => geo(o));
    else throw new Error(`Unknown shape operation "${op}"`);
    const keep = { ...target, type: 'shape', path };
    delete keep.id; delete keep.text;
    const res = doc.add(keep, { front: target.id });
    doc.remove(op === 'trim' || op === 'intersect' ? [target.id].concat(op === 'intersect' ? objs.map((o) => o.id) : []) : objs.map((o) => o.id));
    return res.id;
  });
}
function offsetShape(doc, ids, d) {
  return doc.transaction('Offset', () => doc.expand(ids).map((id) => doc.get(id)).filter((o) => o.type === 'shape').map((o) => doc.add({ ...o, id: undefined, path: G.offset(o.path, d, 'miter', 10), name: (o.name || 'Shape') + ' offset' }, { front: o.id }).id));
}
function textToCurves(doc, ids) {
  return doc.transaction('Convert to Curves', () => {
    const made = [];
    for (const id of doc.expand(ids)) {
      const o = doc.get(id);
      if (!o || o.type !== 'text') continue;
      for (const s of L.textToShapes(doc, o)) made.push(doc.add({ ...s, group: o.group }, { front: o.id }).id);
      doc.remove([o.id]);
    }
    return made;
  });
}
function addShape(doc, kind, box) {
  return doc.transaction('Draw', () => {
    const [x0, y0, x1, y1] = box;
    const path = kind === 'ellipse' ? G.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2)
      : kind === 'line' ? G.polyline([[x0, y0], [x1, y1]]) : G.rect(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
    return doc.add({ type: 'shape', path, finish: null, stroke: { width: 0.003, color: '#000000' } });
  });
}
// objects whose box is hit by a point, frontmost first
function hitTest(doc, x, y, tol = 0.05) {
  const hits = [];
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const o = doc.objects[i];
    const lay = doc.layer(o.layer);
    if (lay && (lay.visible === false || lay.locked)) continue;
    const b = doc.bbox(o); if (!b) continue;
    if (x < b.x0 - tol || x > b.x1 + tol || y < b.y0 - tol || y > b.y1 + tol) continue;
    if (o.type === 'shape' && (o.finish || o.fill)) { if (G.pointInPath(o.path, x, y)) { hits.push(o.id); continue; } }
    if (o.type === 'text' || o.type === 'image') { hits.push(o.id); continue; }
    // outline-only shapes: near the line
    const near = G.flatten(o.path, 0.01).some((p) => { const pts = p.closed ? [...p.pts, p.pts[0]] : p.pts; for (let k = 1; k < pts.length; k++) { const [ax, ay] = pts[k - 1], [bx, by] = pts[k]; const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= tol) return true; } return false; });
    if (near) hits.push(o.id);
  }
  return hits;
}
function inMarquee(doc, x0, y0, x1, y1) {
  const [a, b, c, d] = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  return doc.objects.filter((o) => { const bb = doc.bbox(o); const lay = doc.layer(o.layer); return bb && !(lay && (lay.visible === false || lay.locked)) && bb.x0 >= a && bb.x1 <= c && bb.y0 >= b && bb.y1 <= d; }).map((o) => o.id);
}

// Grain: which way the granite pattern runs on each picked piece (degrees, 0 = as the tile is drawn) and
// where the pattern starts (inches). Saved with the piece; used by the screen proof, the PDF and the picture.
function setGrain(doc, ids, angle, offset) {
  if (!Number.isFinite(angle)) throw new Error('Type a grain angle in degrees.');
  return doc.transaction('Grain', () => {
    const objs = doc.expand(ids).map((id) => doc.get(id)).filter((o) => o && (o.type === 'shape' || o.type === 'text'));
    for (const o of objs) {
      o.grainAngle = ((angle % 360) + 360) % 360;
      if (offset) o.grainOffset = [+offset[0] || 0, +offset[1] || 0];
    }
    return objs.length;
  });
}

module.exports = { setGrain, move, scale, moveNode, remove, duplicate, group, ungroup, arrange, setLayer, boolean, offsetShape, textToCurves, addShape, hitTest, inMarquee };

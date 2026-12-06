'use strict';
// Mirror Copy, Flip Sides, Space Evenly — each works per stone (a drawing can hold several).
const G = require('../geom');
const { transformRecipe, remapLinks } = require('../doc');

// The stone a selection sits on: its Stone Builder die (or the die of the base it sits on), else the largest
// filled shape behind it (a hand-drawn stone, not a panel on it), else the biggest shape on the page
function stoneAxis(doc, ids) {
  const sel = new Set(doc.expand(ids));
  const sb = doc.bbox([...sel]);
  if (!sb) return 0;
  const inside = (b) => sb.cx >= b.x0 && sb.cx <= b.x1 && sb.cy >= b.y0 && sb.cy <= b.y1;
  for (const d of doc.objects.filter((o) => o.part === 'stone-die')) { const b = G.bbox(d.path); if (inside(b)) return b.cx; }
  for (const base of doc.objects.filter((o) => o.part === 'stone-base' && o.stoneId != null)) {
    const die = doc.die(base.stoneId);
    if (die && inside(G.bbox(base.path))) return G.bbox(die.path).cx;
  }
  let best = null, bestA = -1, biggest = null, bigA = -1;
  for (const o of doc.objects) {
    if (sel.has(o.id) || o.type !== 'shape') continue;
    const b = G.bbox(o.path); if (!b) continue;
    const a = b.w * b.h;
    if (a > bigA) { bigA = a; biggest = b; }
    const filled = !!(o.finish || o.fill);
    if (filled && b.x0 <= sb.x0 && b.x1 >= sb.x1 && b.y0 <= sb.y0 && b.y1 >= sb.y1 && a > bestA) { best = b; bestA = a; }
  }
  return (best || biggest || sb).cx;
}

function mirrorObj(o, axis) {
  if (o.type === 'shape') {
    o.path = G.mirrorX(o.path, axis).map(G.reverseSub);
    transformRecipe(o, [-1, 0, 0, 1, 2 * axis, 0]);
  }
  else if (o.type === 'text') {
    // live text stays readable: it moves to the mirrored spot, the letters aren't flipped
    // the letters as they show (not the anchor point) land mirrored, so a name and its copy sit evenly
    const T = require('../text');
    const b0 = G.bbox(T.outline(o));
    if (o.align === 'left') o.align = 'right'; else if (o.align === 'right') o.align = 'left';
    o.x = 2 * axis - o.x;
    const b1 = G.bbox(T.outline(o));
    if (b0 && b1) o.x += 2 * axis - b0.cx - b1.cx;
  } else if (o.type === 'image') o.x = 2 * axis - o.x - o.w;
}

// Copy to the other side of the object the shop picks to mirror from (opts.fromId: the die, a panel...), or
// around opts.axisX / a number, or else across the stone the selection sits on.
function mirror(doc, ids, opts) {
  const o0 = typeof opts === 'number' ? { axisX: opts } : opts || {};
  return doc.transaction('Mirror Copy', () => {
    const src = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
    if (!src.length) throw new Error('Select what to mirror first.');
    const sb = doc.bbox(src.map((o) => o.id));
    let axis;
    if (o0.fromId != null) {
      const from = doc.get(o0.fromId);
      if (!from) throw new Error('Click the object to mirror from (the die, a panel...).');
      if (src.some((o) => o.id === from.id)) throw new Error('Pick another object to mirror from - not one of the pieces being mirrored.');
      axis = doc.bbox(from).cx;
    } else axis = o0.axisX != null ? o0.axisX : stoneAxis(doc, ids);
    const groupMap = {};
    const made = [];
    const idMap = new Map();
    for (const o of src) {
      const c = JSON.parse(JSON.stringify(o));
      delete c.id;
      if (o.group) { groupMap[o.group] = groupMap[o.group] || doc.group([], doc.groups[o.group] ? doc.groups[o.group].name : 'Group'); c.group = groupMap[o.group]; }
      // flip around the selection's centre, then put it on the far side of the axis
      mirrorObj(c, sb.cx);
      if (c.type === 'shape') { c.path = G.translate(c.path, 2 * axis - 2 * sb.cx, 0); transformRecipe(c, [1, 0, 0, 1, 2 * axis - 2 * sb.cx, 0]); } else c.x += 2 * axis - 2 * sb.cx;
      const m = doc.add(c); made.push(m); idMap.set(o.id, m.id);
    }
    remapLinks(doc, made, idMap); // a copied raised-letter background follows the copied lettering
    return made.map((m) => m.id);
  });
}

// Flip Sides: each selected piece (a group counts as one) is mirrored to the other side of the stone it sits on.
// Shapes are mirrored, lettering moves but stays readable. The stones themselves, their proof shading and
// connectors are never moved (they are drawn from the stone), so two stones never trade places.
function reverseFacings(doc, ids) {
  const L = require('./lettering');
  const fixed = (o) => /^(stone-|shade-)/.test(o.part || '') || o.part === 'panel-connector';
  return doc.transaction('Flip Sides', () => {
    const moved = [];
    // a group, or a panel with its lettering, flips as one piece about the stone it sits on
    for (const u of require('./panels').unitsOf(doc, ids, { allPanels: true })) {
      const unit = u.ids.map((i) => doc.get(i)).filter((x) => x && !fixed(x) && !moved.includes(x.id));
      if (!unit.length) continue;
      const axis = stoneAxis(doc, unit.map((x) => x.id));
      for (const x of unit) { mirrorObj(x, axis); moved.push(x.id); }
    }
    // raised-letter backgrounds are rebuilt around their (readable) lettering
    const texts = moved.filter((i) => doc.get(i).type === 'text');
    const bgs = doc.objects.filter((b) => b.part === 'engaged-background' && b.recipe && (b.recipe.texts || []).some((t) => texts.includes(t)));
    if (bgs.length) L.refreshEngaged(doc, texts);
    return moved.length;
  });
}

// Two points: one object = centred between them; several = equal gaps (left/right = across, top/bottom = up)
function quickDistribute(doc, ids, p1, p2) {
  return doc.transaction('Space Evenly', () => {
    let [x1, y1] = p1, [x2, y2] = p2;
    const horiz = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
    if (horiz && x2 < x1) [x1, x2, y1, y2] = [x2, x1, y2, y1];
    if (!horiz && y2 > y1) [x1, x2, y1, y2] = [x2, x1, y2, y1];
    // a group, or a panel with its lettering, is spaced as one piece
    const units = require('./panels').unitsOf(doc, ids, { allPanels: true }).map((u) => u.ids);
    units.sort((a, b) => (horiz ? doc.bbox(a).cx - doc.bbox(b).cx : doc.bbox(b).cy - doc.bbox(a).cy));
    const total = units.reduce((s, u) => s + (horiz ? doc.bbox(u).w : doc.bbox(u).h), 0);
    const gap = ((horiz ? x2 - x1 : y1 - y2) - total) / (units.length + 1);
    let pos = horiz ? x1 + gap : y1 - gap;
    for (const u of units) {
      const b = doc.bbox(u);
      if (horiz) { doc.move(u, pos - b.x0, 0); pos += b.w + gap; } else { doc.move(u, 0, pos - b.y1); pos -= b.h + gap; }
    }
    return gap;
  });
}

module.exports = { stoneAxis, mirror, reverseFacings, quickDistribute };

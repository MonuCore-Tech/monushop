'use strict';
// Stone Builder in a document: build a stone, replace one (it keeps its spot, its place in the stack,
// its chamfer and connector, and the lettering/panels/art on it move proportionally), or add a new stone
// 6 in right of the rightmost one. Everything is one undo step. Port of MonuShop's SB_Build and friends.
const G = require('../geom');
const S = require('../stone');
const F = require('../finish');
const CH = require('./chamfer');

function isStonePart(o) { return o.part && o.part.startsWith('stone-'); }
function heldBy(o, sid) {
  return o.stoneId != null && String(o.stoneId) === String(sid) &&
    (isStonePart(o) || (o.part || '').startsWith('shade-') || o.part === 'panel-connector');
}

// which stone a re-run replaces: the one with a selected part, else the newest
function targetStone(doc, selectedIds = []) {
  for (const id of doc.expand(selectedIds)) {
    const o = doc.get(id);
    if (o && o.stoneId != null && (isStonePart(o) || (o.part || '').startsWith('shade-') || o.part === 'panel-connector')) return String(o.stoneId);
  }
  const ids = doc.stoneIds();
  return ids.length ? ids[ids.length - 1] : null;
}
function nextStoneId(doc) {
  const ids = doc.stoneIds().map(Number);
  return String(ids.length ? Math.max(...ids) + 1 : 1);
}

const HAND_TOL = 0.001; // in: a die more than this off its recipe was resized by hand

// What OK does when Stone Builder opens (the dialog shows `recipe`):
//   'replace' a stone part is picked: that stone, on its own recipe
//   'new'     nothing is drawn yet: the first stone
//   'ask'     stones are drawn but none is picked: ask "replace stone N, or add a new one?" before building
function openState(doc, selectedIds = [], defaults = null) {
  const picked = doc.expand(selectedIds).map((id) => doc.get(id)).find((o) => o && o.stoneId != null && (isStonePart(o) || (o.part || '').startsWith('shade-') || o.part === 'panel-connector'));
  if (picked && doc.die(picked.stoneId)) { const sid = String(picked.stoneId); return { mode: 'replace', stoneId: sid, recipe: recipeOf(doc, sid) }; }
  const ids = doc.stoneIds();
  const recipe = { ...S.DEFAULT_RECIPE, ...(defaults || {}) };
  if (!ids.length) return { mode: 'new', stoneId: null, recipe };
  return { mode: 'ask', stoneId: ids[ids.length - 1], recipe };
}

// The stone's own recipe (re-open Stone Builder on it). Older stones without one get die/base measured.
function recipeOf(doc, stoneId) {
  const die = doc.die(stoneId);
  if (!die) return null;
  const b = G.bbox(die.path);
  if (die.recipe) {
    // a die stretched or node-edited by hand: the measured size wins over the stored one, and it says so
    const r = { ...S.DEFAULT_RECIPE, ...die.recipe };
    if (Math.abs(b.w - r.dieLength) > HAND_TOL || Math.abs(b.h - r.dieHeight) > HAND_TOL) {
      r.dieLength = +b.w.toFixed(4); r.dieHeight = +b.h.toFixed(4); r.handEdited = true;
    }
    return r;
  }
  const base = doc.base(stoneId);
  const r = { ...S.DEFAULT_RECIPE, dieLength: b.w, dieHeight: b.h };
  if (base) { const bb = G.bbox(base.path); r.baseLength = bb.w; r.baseHeight = bb.h; r.includeBase = true; } else r.includeBase = false;
  return r;
}

function dress(piece, applyFills) {
  const o = { type: 'shape', path: piece.path, part: piece.part, name: piece.name, side: piece.side };
  if (applyFills) { o.finish = piece.finish; o.finishId = F.finishId(piece.finish); o.stroke = null; }
  else { o.finish = null; o.stroke = { width: 0.003, color: '#000000' }; }
  return o;
}

// top-level units on the page: each group as one piece, each panel with its lettering as one piece, each
// other object on its own
function units(doc, skip) {
  const P = require('./panels');
  return P.unitsOf(doc, doc.objects.filter((o) => !skip.has(o.id)).map((o) => o.id), { allPanels: true })
    .map((u) => { const ids = u.ids.filter((id) => !skip.has(id)); return { ids, objs: ids.map((id) => doc.get(id)) }; })
    .filter((u) => u.ids.length);
}

/**
 * Build a stone. opts: { mode: 'replace' | 'new', stoneId, selectedIds }
 * Returns { stoneId, dieId, ids, warnings }
 */
function buildStone(doc, recipe, opts = {}) {
  const err = S.problem(recipe);
  if (err) throw new Error(err);
  return doc.transaction('Stone Builder', () => {
    const geo = S.buildStoneGeometry(recipe);
    const r = geo.recipe;
    let sid;
    if (opts.mode === 'new') sid = nextStoneId(doc);
    else sid = opts.stoneId != null ? String(opts.stoneId) : targetStone(doc, opts.selectedIds);
    if (!sid) sid = '1';
    const replacing = !!doc.die(sid);

    // hold the old stone: remember its die box, its stacking spot and its chamfer/connector recipes
    let oldDie = null, oldIndex = -1, vcRecipe = null, fcRecipe = null;
    const dpPart = replacing ? doc.objects.find((o) => o.recipe && o.recipe.dieInset != null && o.owner === `stone ${sid}`) : null;
    const dpRecipe = dpPart ? { ...dpPart.recipe, inset: dpPart.recipe.dieInset } : null;
    const held = replacing ? doc.objects.filter((o) => heldBy(o, sid)) : [];
    for (const o of held) {
      if (o.part === 'stone-die') { oldDie = { ...o, box: G.bbox(o.path) }; oldIndex = doc.indexOf(o.id); }
      if (o.part === 'shade-chamfer' && o.recipe) vcRecipe = o.recipe;
      if (o.part === 'panel-connector' && o.recipe) fcRecipe = o.recipe;
    }
    const maxRight = (() => {
      const xs = doc.objects.filter(isStonePart).map((o) => G.bbox(o.path).x1);
      return xs.length ? Math.max(...xs) : null;
    })();

    // new pieces, placed: a replacement keeps the old die's centre, a new stone goes 6 in right of the rest
    let pieces = geo.parts.map((p) => dress(p, r.applyFills));
    let dx = 0;
    const dieBox = G.bbox(geo.die.path);
    if (replacing && oldDie) dx = oldDie.box.cx - dieBox.cx;
    else if (opts.mode === 'new' && maxRight != null) {
      const left = Math.min(...pieces.map((p) => G.bbox(p.path).x0));
      dx = maxRight + 6 - left;
    }
    for (const p of pieces) { p.path = G.translate(p.path, dx, 0); p.stoneId = sid; }
    const faces = geo.faces.map((f) => ({
      type: 'shape', path: G.translate(f.path, dx, 0), part: 'shade-face', finish: null, fill: '#000000',
      opacity: 1 - (f.fade[0] + f.fade[1]) / 200, fade: f.fade, stoneId: sid, name: `Shoulder face ${f.name}`,
    }));

    // stone art already on this stone (Vases): the placeholders aren't redrawn
    const vaseArt = doc.objects.filter((o) => o.part === 'art-vase' && String(o.stoneId) === sid);
    if (vaseArt.length) pieces = pieces.filter((p) => p.part !== 'stone-vase');

    // swap: remove the old stone, insert the new one at its stacking spot (or at the very back)
    const heldIds = new Set(held.map((o) => o.id));
    const anchorId = replacing && oldIndex >= 0 ? doc.objects[oldIndex].id : null;
    // stacking back -> front: base, vases, margin, die (same as MonuShop's OrderToBack sequence)
    const orderRank = { 'stone-base': 0, 'stone-vase': 1, 'stone-margin': 2, 'stone-die': 3 };
    pieces.sort((a, b) => orderRank[a.part] - orderRank[b.part]);
    const added = [];
    if (anchorId != null) {
      for (const p of pieces) added.push(doc.add(p, { behind: anchorId }));
    } else {
      for (const p of [...pieces].reverse()) added.push(doc.add(p, { back: true }));
    }
    doc.remove([...heldIds]);
    const newDie = added.find((o) => o.part === 'stone-die');
    newDie.recipe = { ...r };
    for (const f of faces) added.push(doc.add(f, { front: newDie.id }));

    const skip = new Set(added.map((o) => o.id));
    // lettering, panels and art on the die keep their proportional place on it (moved, never resized)
    if (replacing && oldDie) {
      const o = oldDie.box, n = G.bbox(newDie.path);
      const changed = Math.abs(o.x0 - n.x0) > 0.0005 || Math.abs(o.y0 - n.y0) > 0.0005 || Math.abs(o.w - n.w) > 0.0005 || Math.abs(o.h - n.h) > 0.0005;
      if (changed && o.w > 0 && o.h > 0) {
        for (const u of units(doc, skip)) {
          if (u.objs.some((x) => isStonePart(x) || (x.part || '').startsWith('shade-') || ['panel-connector', 'art-vase', 'art-flowers'].includes(x.part))) continue;
          const bb = doc.bbox(u.ids);
          if (!bb) continue;
          if (bb.cx >= o.x0 && bb.cx <= o.x1 && bb.cy >= o.y0 && bb.cy <= o.y1) {
            const nx = n.x0 + ((bb.cx - o.x0) * n.w) / o.w, ny = n.y0 + ((bb.cy - o.y0) * n.h) / o.h;
            doc.move(u.ids, nx - bb.cx, ny - bb.cy);
          }
        }
      }
      // vase art follows the base: back on the base top, centred in the base beside the die on its side
      const newBase = added.find((x) => x.part === 'stone-base');
      if (newBase && vaseArt.length) {
        const nd = G.bbox(newDie.path), nb = G.bbox(newBase.path);
        const shift = { 1: null, 2: null };
        const vaseUnits = groupUnits(doc, vaseArt);
        for (const u of vaseUnits) {
          const bb = doc.bbox(u.ids);
          const right = bb.cx >= nd.cx;
          const tx = right ? nd.x1 + (nb.x1 - nd.x1) / 2 : nd.x0 - (nd.x0 - nb.x0) / 2;
          const d = [tx - bb.cx, nb.y1 - bb.y0];
          shift[right ? 2 : 1] = d;
          doc.move(u.ids, d[0], d[1]);
        }
        for (const u of groupUnits(doc, doc.objects.filter((x) => x.part === 'art-flowers' && String(x.stoneId) === sid))) {
          const bb = doc.bbox(u.ids);
          const d = shift[bb.cx >= nd.cx ? 2 : 1];
          if (d) doc.move(u.ids, d[0], d[1]);
        }
      }
      // the stone's chamfer and connector are redrawn on the new outline with their own settings
      if (vcRecipe) { try { CH.applyChamfer(doc, newDie, vcRecipe); } catch (e) { /* too small for it now */ } }
      if (fcRecipe) { try { CH.applyConnector(doc, newDie, fcRecipe); } catch (e) { /* too small for it now */ } }
      if (dpRecipe) { try { require('./panels').diePanel(doc, [newDie.id], dpRecipe); } catch (e) { /* too small for it now */ } }
    }
    return { stoneId: sid, dieId: newDie.id, ids: doc.objects.filter((x) => String(x.stoneId) === sid).map((x) => x.id), replaced: replacing };
  });
}

function groupUnits(doc, objs) {
  const out = [], seen = new Set();
  for (const o of objs) {
    if (o.group) { if (seen.has(o.group)) continue; seen.add(o.group); out.push({ ids: doc.members(o.group).map((m) => m.id) }); }
    else out.push({ ids: [o.id] });
  }
  return out;
}

module.exports = { buildStone, recipeOf, openState, targetStone, nextStoneId };

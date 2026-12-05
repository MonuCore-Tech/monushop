'use strict';
// Panel Maker (the shop's panel fields and line styles; true rings,
// even-width scallops, panel right behind the lettering, every piece tagged).
const G = require('../geom');
const T = require('../text');
const PS = require('../panel-shapes');

const STYLES = ['Frost Line', 'Single Line', 'Single Line with Frost', 'Double Line'];
const PANEL_DEFAULTS = {
  style: 'Single Line', shape: 'Rectangle',
  offset: 0, hardLine: 0.09, frostLine: 0.125, barLine: 0.25, radius: 0.75, scallop: false,
  textSpacing: 0.375, panelSpacing: 'auto', endSpacing: 'auto', fixedWidth: 0, toInside: false,
  filled: false, recreate: true, openBottom: false,
};
const MITER_LIMIT = 10; // contours keep sharp mitred corners (star/pyramid tips measured that way)

function isPanelPart(o) { return !!o.part && o.part.startsWith('panel-') && o.part !== 'panel-connector' && o.part !== 'panel-guide'; }

// top of the capitals and the baseline (descenders and commas don't count); anything else uses its box
function letterBox(doc, o) {
  if (o.type === 'text') return T.letterBox(o);
  return doc.bbox(o);
}
function letterHeight(doc, o) {
  if (o.type === 'text') return T.measureCap(o);
  const b = doc.bbox(o); return b ? b.h : 0;
}
function moveUnit(doc, o, dx, dy) { doc.move([o.id], dx, dy); }

// lower's capital tops sit gap below upper's baseline
function placeBelow(doc, lower, upper, gap) {
  const u = letterBox(doc, upper), l = letterBox(doc, lower);
  moveUnit(doc, lower, 0, u.y0 - gap - l.y1);
}

function stackLines(doc, content, gap) {
  const arr = [...content].sort((a, b) => doc.bbox(b).y1 - doc.bbox(a).y1);
  const cx = doc.bbox(arr[0]).cx;
  for (let i = 1; i < arr.length; i++) {
    moveUnit(doc, arr[i], cx - doc.bbox(arr[i]).cx, 0);
    placeBelow(doc, arr[i], arr[i - 1], gap);
  }
}

function ringParts(base, st, o, rectBox, r) {
  // rings outward from the inner outline, innermost first
  const hl = o.hardLine, fl = o.frostLine, bl = o.barLine;
  const mk = (dIn, dOut) => rectBox
    ? PS.rectRing(rectBox[0], rectBox[1], rectBox[2], rectBox[3], dIn, dOut, r)
    : G.ring(base, dIn, dOut, 'miter', MITER_LIMIT);
  switch (st) {
    case 'Frost Line': return [{ path: mk(0, fl), finish: 'Frost', part: 'panel-frostline' }];
    case 'Single Line': return [{ path: mk(0, hl), finish: 'Black', part: 'panel-hardline' }];
    case 'Single Line with Frost': return [
      { path: mk(0, hl), finish: 'Black', part: 'panel-hardline' },
      { path: mk(hl, hl + fl), finish: 'Frost', part: 'panel-frostline' }];
    default: return [
      { path: mk(0, hl), finish: 'Black', part: 'panel-hardline' },
      { path: mk(hl + bl, hl + bl + hl), finish: 'Black', part: 'panel-hardline-outer' }];
  }
}

/**
 * Build (or rebuild) a panel around the selected lettering, or on a selected closed shape (recreate off).
 * Returns { groupId, width, height, message }.
 */
function buildPanel(doc, ids, options = {}) {
  const o = { ...PANEL_DEFAULTS, ...options };
  if (!STYLES.includes(o.style)) throw new Error(`Unknown panel style "${o.style}"`);
  if (!PS.PANEL_SHAPES.includes(o.shape)) throw new Error(`Unknown panel shape "${o.shape}"`);
  if (o.style !== 'Frost Line' && !(o.hardLine > 0)) throw new Error('Hard line must be more than 0.');
  const ring = o.style === 'Frost Line' ? o.frostLine : o.style === 'Single Line' ? o.hardLine
    : o.style === 'Single Line with Frost' ? o.hardLine + o.frostLine : o.hardLine + o.barLine + o.hardLine;
  const ps = o.panelSpacing === 'auto' || o.panelSpacing == null ? o.textSpacing : o.panelSpacing;
  let note = '';
  return doc.transaction('Panel', () => {
    const sel = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
    if (!sel.length) throw new Error('Select the lettering first.');
    const oldParts = sel.filter(isPanelPart);
    const extras = sel.filter((x) => x.part === 'engaged-background');
    const content = sel.filter((x) => !isPanelPart(x) && x.part !== 'engaged-background' && x.part !== 'panel-guide');
    const guideOld = sel.find((x) => x.part === 'panel-guide');
    for (const x of sel) if (x.group && doc.groups[x.group] && doc.groups[x.group].name === 'MonuShop Panel') doc.ungroup(x.group);
    doc.remove(oldParts.map((x) => x.id));
    if (!o.recreate && guideOld) content.push(guideOld);
    if (!content.length) throw new Error('Nothing left to put a panel around.');
    const parts = [];
    let guide = null;

    if (!o.recreate) {
      if (content.length !== 1 || content[0].type !== 'shape' || !G.isClosed(content[0].path)) {
        throw new Error('With ReCreate off, select one closed shape to build the panel on.');
      }
      guide = content[0];
      const base = Math.abs(o.offset) > 0.0001 ? G.offset(guide.path, o.offset, 'miter', MITER_LIMIT) : guide.path;
      parts.push(...ringParts(base, o.style, o, null, 0));
      if (o.filled) parts.push({ path: base, finish: 'Frost', part: 'panel-fill' });
      guide.part = 'panel-guide'; guide.finish = null; guide.fill = null; guide.stroke = null; guide.name = 'Panel guide';
    } else {
      // several lines: centred on the first, stacked with Text Spacing; engaged backgrounds ride along
      const before = new Map(content.map((t) => [t.id, doc.bbox(t)]));
      if (content.length > 1) stackLines(doc, content, o.textSpacing);
      for (const g of extras) {
        const t = content.find((c) => g.owner === `text ${c.id}`);
        if (t) { const a = before.get(t.id), b = doc.bbox(t); doc.move([g.id], b.cx - a.cx, b.cy - a.cy); }
      }
      const outline = doc.bbox(content.map((c) => c.id));
      let x0 = outline.x0, x1 = outline.x1;
      let y0 = Infinity, y1 = -Infinity, tall = 0;
      for (const c of content) {
        const lb = letterBox(doc, c);
        y1 = Math.max(y1, lb.y1); y0 = Math.min(y0, lb.y0);
        tall = Math.max(tall, letterHeight(doc, c));
      }
      const es = o.endSpacing === 'auto' || o.endSpacing == null ? tall : o.endSpacing;
      const cx = (x0 + x1) / 2;
      if (o.fixedWidth > 0) {
        const fw = o.toInside ? o.fixedWidth - 2 * ring : o.fixedWidth;
        if (fw < x1 - x0) throw new Error(`Fixed width is narrower than the lettering (${(x1 - x0).toFixed(3)} in${o.toInside ? ' plus the lines' : ''}).`);
        x0 = cx - fw / 2; x1 = cx + fw / 2;
      } else { x0 -= es; x1 += es; }
      y0 -= ps; y1 += ps;
      let openB = o.openBottom;
      if (openB && !PS.OPEN_BOTTOM_SHAPES.includes(o.shape)) {
        openB = false;
        note = ' Open Bottom left off - it works on Rectangle, Oval, Circle, Hexagon and Octagon.';
      }
      let cutY = y0;
      if (openB) {
        for (const d of doc.objects.filter((x) => x.part === 'stone-die')) cutY = Math.min(cutY, G.bbox(d.path).y0);
        if (o.shape === 'Rectangle') y0 = cutY - (ring + (o.scallop ? o.radius : 0) + 1);
      }
      if (o.shape === 'Rectangle') {
        const r = o.scallop ? o.radius : 0;
        parts.push(...ringParts(null, o.style, o, [x0, y0, x1, y1], r));
        if (o.filled) parts.push({ path: PS.rectCurve(x0, y0, x1, y1, r), finish: 'Frost', part: 'panel-fill' });
      } else {
        let base = PS.shapeAround(o.shape, x0, y0, x1, y1);
        if (openB) {
          // keep the top half, carry the sides straight down past the cut line
          const bb = G.bbox(base);
          const legBottom = cutY - (ring + 1);
          base = G.union(G.rect(bb.x0, legBottom, bb.x1, bb.cy), base);
          y0 = legBottom;
        }
        parts.push(...ringParts(base, o.style, o, null, 0));
        if (o.filled) parts.push({ path: base, finish: 'Frost', part: 'panel-fill' });
      }
      if (openB) {
        // cut every piece off at the die bottom: no bottom line, it runs off the stone
        const keep = G.rect(x0 - ring - 50, cutY, x1 + ring + 50, y1 + ring + 50);
        for (const p of parts) p.path = G.intersection(p.path, keep);
      }
    }

    // panel pieces go directly behind the lettering: fill lowest, rings above it
    const contentObjs = guide ? [guide] : content;
    const back = contentObjs.reduce((a, b) => (doc.indexOf(b.id) > doc.indexOf(a.id) ? b : a));
    const backmost = contentObjs.reduce((a, b) => (doc.indexOf(b.id) < doc.indexOf(a.id) ? b : a));
    const made = [];
    const fills = parts.filter((p) => p.part === 'panel-fill');
    const rings = parts.filter((p) => p.part !== 'panel-fill');
    for (const p of [...fills, ...rings]) {
      made.push(doc.add({ type: 'shape', path: p.path, part: p.part, finish: p.finish, name: 'Panel ' + p.part.replace('panel-', '') }, { behind: (guide ? back : backmost).id }));
    }
    void back;
    for (const g of extras) {
      const t = content.find((c) => g.owner === `text ${c.id}`);
      if (t) doc.orderBehind(g.id, t.id);
    }
    const all = [...made, ...extras, ...content];
    const gid = doc.group(all.map((x) => x.id), 'MonuShop Panel');
    const bb = doc.bbox(made.map((m) => m.id).concat(extras.map((e) => e.id)).concat(content.map((c) => c.id)));
    const pb = G.unionBox(made.map((m) => G.bbox(m.path)));
    return {
      groupId: gid, ids: all.map((x) => x.id), width: pb ? pb.w : bb.w, height: pb ? pb.h : bb.h,
      message: `${o.style} panel built: ${(pb || bb).w.toFixed(3)} x ${(pb || bb).h.toFixed(3)} in overall.${note}`,
    };
  });
}

// Space Lines: stack the selected lines top to bottom with an exact gap (capital tops to baselines)
function spaceLines(doc, ids, gap = 0.5) {
  return doc.transaction('Space Lines', () => {
    const objs = topUnits(doc, ids);
    const arr = objs.sort((a, b) => doc.bbox(b.ids).y1 - doc.bbox(a.ids).y1);
    for (let i = 1; i < arr.length; i++) {
      const u = unitBox(doc, arr[i - 1]), l = unitBox(doc, arr[i]);
      doc.move(arr[i].ids, 0, u.y0 - gap - l.y1);
    }
    return arr.length;
  });
}
// Space Across: line them up left to right with an exact side gap; the leftmost stays put
function spaceAcross(doc, ids, gap = 0.25) {
  return doc.transaction('Space Across', () => {
    const arr = topUnits(doc, ids).sort((a, b) => doc.bbox(a.ids).x0 - doc.bbox(b.ids).x0);
    let x = doc.bbox(arr[0].ids).x1;
    for (let i = 1; i < arr.length; i++) {
      const b = doc.bbox(arr[i].ids);
      doc.move(arr[i].ids, x + gap - b.x0, 0);
      x = x + gap + b.w;
    }
    return arr.length;
  });
}
function topUnits(doc, ids) {
  const out = [], seen = new Set();
  for (const id of ids) {
    const o = doc.get(id); if (!o) continue;
    if (o.group) { if (seen.has(o.group)) continue; seen.add(o.group); out.push({ ids: doc.members(o.group).map((m) => m.id) }); }
    else out.push({ ids: [o.id] });
  }
  return out;
}
function unitBox(doc, u) {
  if (u.ids.length === 1) { const o = doc.get(u.ids[0]); if (o.type === 'text') return T.letterBox(o); }
  return doc.bbox(u.ids);
}

module.exports = { STYLES, PANEL_DEFAULTS, buildPanel, spaceLines, spaceAcross, isPanelPart };

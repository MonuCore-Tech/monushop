'use strict';
// Corner Bevel and Frosted Connector. Both are built from the die's own outline by probing it,
// so they follow serp, roof and oval tops and tapered sides. Each keeps its recipe so Stone Builder
// can redraw it when the stone changes. Port of MonuShop's VC_Apply / VC_Corner / FC_Apply.
const G = require('../geom');

const CHAMFER_DEFAULT = { cutIn: 1, runTop: 6, runSide: 6, corners: 'Both', light: 'Left', seeThrough: 50 };
const CONNECTOR_DEFAULT = { inset: 2, drop: 3, thickness: 0.75, hardLine: 0.09 };

function ownerKey(die) { return die.stoneId != null ? `stone ${die.stoneId}` : `shape ${die.id}`; }

// the die a selection points at: a Stone Builder die (also found from its base, vase, chamfer...), else the first closed shape
function findDie(doc, ids) {
  const objs = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
  for (const o of objs) if (o.part === 'stone-die') return o;
  for (const o of objs) {
    if (o.stoneId != null && o.part && (o.part.startsWith('stone-') || o.part.startsWith('shade-') || o.part === 'panel-connector')) {
      const d = doc.die(o.stoneId); if (d) return d;
    }
  }
  return objs.find((o) => o.type === 'shape' && !(o.part || '').startsWith('shade-') && o.part !== 'panel-connector' && G.isClosed(o.path)) || null;
}

function validateChamfer(die, r) {
  const b = G.bbox(die.path);
  if (r.runTop >= b.w / 2) return `The run along the top (${r.runTop} in) must be less than half the die width (${(b.w / 2).toFixed(3)} in).`;
  if (r.runSide >= b.h) return `The run down the side (${r.runSide} in) must be less than the die height.`;
  if (r.cutIn >= r.runTop || r.cutIn >= r.runSide) return `The cut-in (${r.cutIn} in) must be smaller than both runs, or the chamfer can't taper.`;
  return null;
}

function corner(die, side, r, lit) {
  const path = die.path;
  const b = G.bbox(path);
  const inw = -side;
  const big = b.w + b.h;
  const edgeX = side < 0 ? b.x0 : b.x1;
  const cy = G.topAt(path, edgeX + inw * 0.02);
  if (cy == null) return [];
  const cx = G.sideAt(path, cy - 0.02, side);
  if (cx == null) return [];
  const ax = cx + inw * r.runTop, ay = G.topAt(path, ax);
  const by = cy - r.runSide, bx = G.sideAt(path, by, side);
  if (ay == null || bx == null) return [];
  const px = cx + inw * r.cutIn, py = cy - r.cutIn;
  const fx = cx - inw * big, fy = cy + big;
  const quads = [
    { k: 'top', q: [[ax, ay], [px, py], [fx, fy], [ax, ay + big]] },
    { k: 'side', q: [[px, py], [bx, by], [bx - inw * big, by], [fx, fy]] },
  ];
  const out = [];
  for (const { k, q } of quads) {
    const f = G.intersection(G.polygon(q), path);
    if (!f.length) continue;
    out.push({
      type: 'shape', path: f, part: 'shade-chamfer', finish: null,
      fill: lit ? '#ffffff' : '#000000', opacity: 1 - r.seeThrough / 100,
      stoneId: die.stoneId, owner: ownerKey(die), recipe: { ...r },
      name: `Chamfer shading ${side < 0 ? 'left' : 'right'} ${k}`,
    });
  }
  return out;
}

// Builds (or rebuilds) a die's chamfer. Returns the new face objects.
function applyChamfer(doc, die, recipe) {
  const r = { ...CHAMFER_DEFAULT, ...(recipe || {}) };
  const err = validateChamfer(die, r);
  if (err) throw new Error(err);
  return doc.transaction('Corner Bevel', () => chamferInner(doc, doc.get(die.id) || die, r));
}
function chamferInner(doc, die, r) {
  const key = ownerKey(die);
  doc.remove(doc.find((o) => o.part === 'shade-chamfer' && o.owner === key).map((o) => o.id));
  const faces = [];
  if (r.corners !== 'Right') faces.push(...corner(die, -1, r, r.light === 'Left'));
  if (r.corners !== 'Left') faces.push(...corner(die, 1, r, r.light === 'Right'));
  const made = [];
  for (const f of faces) made.push(doc.add(f, { front: die.id }));
  return made;
}

function applyConnector(doc, die, recipe) {
  return doc.transaction('Frosted Connector', () => connectorInner(doc, doc.get(die.id) || die, recipe));
}
function connectorInner(doc, die, recipe) {
  // Preserve pre-0.4.2 cap geometry on automatic rebuilds of saved jobs.
  if (recipe?.depth != null && recipe.drop == null) return legacyCap(doc,die,recipe);
  const r = { ...CONNECTOR_DEFAULT, ...recipe };
  const {inset,drop,thickness,hardLine} = r;
  if (![inset,drop,thickness,hardLine].every(Number.isFinite) ||
      inset < hardLine || drop < hardLine || thickness <= 0 || hardLine <= 0)
    throw new Error('Use positive dimensions and leave room for the hard line at the top and sides.');
  const b = G.bbox(die.path), left=b.x0+inset, right=b.x1-inset;
  if (right-left < 1) throw new Error('Reduce the side inset to leave at least one inch of frost.');
  // Use every break in the flattened outline so the crown, shoulders and peaks match exactly.
  const xs = new Set([left,right]);
  for (const poly of G.flatten(die.path)) for (const [x] of poly.pts)
    if (x>left && x<right) xs.add(x);
  const top = [...xs].sort((a,b)=>a-b).map(x=>{
    const y=G.topAt(die.path,x);
    if (y==null) throw new Error('The connector must fit on one continuous die face.');
    return [x,y-drop];
  });
  const band=G.polygon([...top,...top.slice().reverse().map(([x,y])=>[x,y-thickness])]);
  const outer=G.offset(band,hardLine);
  if (outer.length!==1 || G.area(G.difference(outer,die.path))>.00001)
    throw new Error('The connector extends outside the die. Adjust its drop, inset or thickness.');
  const key=ownerKey(die);
  doc.remove(doc.find(o=>o.part==='panel-connector' && o.owner===key).map(o=>o.id));
  const common={type:'shape',part:'panel-connector',stoneId:die.stoneId,owner:key};
  // Two nested closed cuts. The frost covers the center of the black silhouette.
  const line=doc.add({...common,path:outer,finish:'Black',finishId:'0',name:'Connector hard line'}, {front:die.id});
  const frost=doc.add({...common,path:band,finish:'Frost',finishId:'4',recipe:r,name:'Frosted connector'}, {front:line.id});
  doc.group([line.id,frost.id],'Frosted connector');
  return frost;
}
function legacyCap(doc, die, recipe) {
  const r = { inset:2, depth:1, ...recipe };
  const b = G.bbox(die.path);
  if (b.w - 2 * r.inset < 1) throw new Error(`The die is too narrow for a connector ${r.inset} in in from each side.`);
  const key = ownerKey(die);
  doc.remove(doc.find((o) => o.part === 'panel-connector' && o.owner === key).map((o) => o.id));
  const aL = G.topAt(die.path, b.x0 + r.inset), aR = G.topAt(die.path, b.x1 - r.inset);
  if (aL == null || aR == null) throw new Error("Couldn't find the top of the die.");
  const bot = Math.min(aL, aR) - r.depth;
  const band = G.intersection(G.rect(b.x0 + r.inset, bot, b.x1 - r.inset, b.y1 + 1), die.path);
  if (!band.length) throw new Error('The band missed the die.');
  return doc.add({
    type: 'shape', path: band, part: 'panel-connector', finish: 'Frost', finishId: '4',
    stoneId: die.stoneId, owner: key, recipe: { ...r }, name: 'Frosted connector',
  }, { front: die.id });
}

// Starting values for the Corner Bevel / Frosted Connector dialogs: the picked stone's own settings when it
// already has a chamfer (or connector), otherwise the preset. kind: 'chamfer' | 'connector'.
function dialogValues(doc, ids, kind, preset = {}) {
  const base = kind === 'connector' ? { ...CONNECTOR_DEFAULT, ...preset } : { ...CHAMFER_DEFAULT, ...preset };
  const die = findDie(doc, ids || []);
  if (!die) return base;
  const key = ownerKey(die);
  const part = kind === 'connector' ? 'panel-connector' : 'shade-chamfer';
  const own = doc.objects.find((o) => o.part === part && o.owner === key && o.recipe);
  if (!own) return base;
  const out = { ...base };
  for (const k of Object.keys(base)) if (own.recipe[k] != null) out[k] = own.recipe[k];
  return out;
}

module.exports = { dialogValues, CHAMFER_DEFAULT, CONNECTOR_DEFAULT, ownerKey, findDie, applyChamfer, applyConnector, validateChamfer };

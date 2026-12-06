'use strict';
// Text Blocks: ready-made lettering layouts dropped onto the die in the shop font and the shop heights, every
// line live and retypeable. Family name 2 in, first name 1.5 in, dates a quarter inch smaller than the name
// (presets familyHeight, letterHeight, datesSmaller). Centred on the picked die, else the newest die.
const G = require('../geom');
const T = require('../text');
const L = require('./lettering');

const BLOCKS = ['Single Line', 'Name Block', 'Single Block', 'Double Block', 'Date'];
const SHOP = { familyHeight: 2, letterHeight: 1.5, datesSmaller: 0.25, blockGap: 0.75 };
// GUESS: the place-holder words, the 0.75 in gap under the family name and the column centres (a quarter of
// the die in from each side) - all easy to change here; the heights come from the shop presets.
const WORDS = {
  family: 'SMITH', first: 'JOHN', first2: 'MARY', born: 'MAY 5, 1950', died: 'JUNE 1, 2024', date: 'MAY 5, 1950',
};
const DESCRIBE = {
  'Single Line': 'One line of lettering at the family-name height.',
  'Name Block': 'First name over two dates; the dates a quarter inch smaller.',
  'Single Block': 'Family name, then a first name with its dates under it.',
  'Double Block': 'Family name over two columns, each a first name with its dates.',
  Date: 'One date line at the date height.',
};

// the die the block goes on: a picked die (or a piece of a picked stone), else the newest die on the page
function targetDie(doc, ids = []) {
  const dies = doc.objects.filter((o) => o.part === 'stone-die');
  const picked = doc.expand(ids).map((id) => doc.get(id)).filter(Boolean);
  for (const o of picked) {
    if (o.part === 'stone-die') return o;
    if (o.stoneId != null) { const d = dies.find((x) => String(x.stoneId) === String(o.stoneId)); if (d) return d; }
  }
  return dies[dies.length - 1] || null;
}

function moveTo(doc, t, cx, top) { const b = T.letterBox(t); doc.move([t.id], cx - b.cx, top - b.y1); }

/**
 * Drop a text block. opts: { font, familyHeight, letterHeight, datesSmaller, blockGap, center:[x,y] (no die),
 * words }. Returns { ids, dieId, box }. One undo step.
 */
function addBlock(doc, name, ids = [], opts = {}) {
  if (!BLOCKS.includes(name)) throw new Error(`Unknown text block "${name}".`);
  const o = { ...SHOP, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v != null && v !== '')) };
  const W = { ...WORDS, ...(opts.words || {}) };
  const famH = o.familyHeight, nameH = o.letterHeight, dateH = nameH - o.datesSmaller;
  if (!(famH > 0 && nameH > 0 && dateH > 0)) throw new Error('The block heights must be more than 0 (check the dates step).');
  return doc.transaction(`Text Block: ${name}`, () => {
    const die = targetDie(doc, ids);
    const db = die ? G.bbox(die.path) : null;
    const [cx, cy] = db ? [db.cx, db.cy] : opts.center || [0, 0];
    const base = { font: opts.font || undefined, align: 'center', layer: opts.layer };
    const text = (txt, h) => L.addTrueText(doc, { ...base, text: txt, capHeight: h, x: cx, y: cy });
    // a name block: first name with its dates under it, one live text, dates smaller
    const nameBlock = (first) => {
      const t = text(`${first}\n${W.born}\n${W.died}`, nameH);
      if (o.datesSmaller > 0) L.setLetterHeight(doc, [t.id], nameH, 'H', { smallerBelow: o.datesSmaller });
      return t;
    };
    const made = [];
    if (name === 'Single Line') made.push(text(W.family, famH));
    else if (name === 'Date') made.push(text(W.date, dateH));
    else if (name === 'Name Block') made.push(nameBlock(W.first));
    else {
      const fam = text(W.family, famH);
      made.push(fam);
      if (name === 'Single Block') made.push(nameBlock(W.first));
      else {
        const off = db ? db.w / 4 : 9;
        const a = nameBlock(W.first), b = nameBlock(W.first2);
        moveTo(doc, a, cx - off, 0); moveTo(doc, b, cx + off, 0);
        made.push(a, b);
      }
      // stack: family name on top, the block(s) blockGap under its baseline
      const fb = T.letterBox(fam);
      for (const t of made.slice(1)) { const b = T.letterBox(t); doc.move([t.id], 0, fb.y0 - o.blockGap - b.y1); }
    }
    // centre the whole block on the die (or the point)
    const box = G.unionBox(made.map((t) => T.letterBox(t)));
    doc.move(made.map((t) => t.id), cx - box.cx, cy - box.cy);
    return { ids: made.map((t) => t.id), dieId: die ? die.id : null, box: G.unionBox(made.map((t) => T.letterBox(t))) };
  });
}

module.exports = { BLOCKS, SHOP, DESCRIBE, WORDS, targetDie, addBlock };

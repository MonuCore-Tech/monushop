'use strict';
// The finish map — one spec shared by MonuDraw and this program.
// Fill IDs are the finish hotkey numbers MonuDraw's finish resolver also uses.
// Gray values are only a display mapping ; the finish name/ID on the shape is the truth.

const FINISHES = [
  { name: 'Black', id: '0', pct: 100, note: 'blast / hard line' },
  { name: 'White', id: '3', pct: 0, note: 'painted / lithochrome' },
  { name: 'Frost', id: '4', pct: 10, granite: 'frost' },
  { name: 'Rock Pitch', id: '5', pct: 20, granite: 'rough' },
  { name: 'Polish', id: '6', pct: 30, granite: 'polish' },
  { name: 'Rough Rock', id: '7', pct: 40, granite: 'rough', explicitOnly: true },
  { name: 'Starburst', id: '8', pct: 50, granite: 'starburst', explicitOnly: true },
  { name: 'Dark Grey', id: null, pct: 80, note: 'older palette only; no ID' },
];

// MonuShop's rounding: Int(255 * (100 - pct) / 100) -> Frost 229, Rock Pitch 204, Polish 178 (MonuDraw's grey keys)
function grayFromPct(pct) { return Math.floor((255 * (100 - pct)) / 100 + 0.000001); }
for (const f of FINISHES) f.gray = grayFromPct(f.pct);

const BY_NAME = new Map(FINISHES.map((f) => [f.name.toLowerCase(), f]));
const BY_ID = new Map(FINISHES.filter((f) => f.id !== null).map((f) => [f.id, f]));

// MonuDraw uses an ID "E" whose meaning is unknown (open item). It is carried through untouched.
const UNKNOWN_E = { name: 'E (unknown)', id: 'E', pct: null, gray: null, explicitOnly: true };

function finishByName(name) {
  if (!name) return null;
  return BY_NAME.get(String(name).toLowerCase()) || null;
}
function finishById(id) {
  if (id === 'E') return UNKNOWN_E;
  return BY_ID.get(String(id)) || null;
}
function finishGray(name) {
  const f = finishByName(name);
  return f ? f.gray : null;
}
function finishId(name) {
  const f = finishByName(name);
  return f ? f.id : null;
}
function grayHex(g) {
  const h = Math.max(0, Math.min(255, Math.round(g))).toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}
function finishColor(name) {
  const g = finishGray(name);
  return g === null ? null : grayHex(g);
}

// MonuDraw resolver rule: only Black, White, Frost, Rock Pitch and Polish are inferred from a gray.
// Rough Rock, Starburst and E must be set explicitly.
const GREY_KEYS = [
  { name: 'Black', key: 0 }, { name: 'Polish', key: 178 }, { name: 'Rock Pitch', key: 204 },
  { name: 'Frost', key: 229 }, { name: 'White', key: 255 },
];
function finishFromGray(level, tolerance = 2) {
  for (const k of GREY_KEYS) if (Math.abs(level - k.key) <= tolerance) return k.name;
  return null;
}

// Library art rule (Art Library "Set finishes"): average RGB under 64 = Black (blast line), else Frost.
function isDarkColor(rgb) {
  if (!rgb) return false;
  return (rgb.r + rgb.g + rgb.b) / 3 < 64;
}

function parseColor(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return null;
  const named = { black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', red: '#ff0000', green: '#008000', blue: '#0000ff', silver: '#c0c0c0' };
  const v = named[s] || s;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16) };
  m = /^#([0-9a-f]{6})/.exec(v);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16) };
  m = /^rgba?\(([^)]*)\)/.exec(v);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? (parseFloat(x) * 255) / 100 : parseFloat(x)));
    return { r: p[0], g: p[1], b: p[2] };
  }
  return null;
}

module.exports = {
  FINISHES, UNKNOWN_E, GREY_KEYS, grayFromPct, finishByName, finishById, finishGray, finishId, finishColor, grayHex,
  finishFromGray, isDarkColor, parseColor,
};

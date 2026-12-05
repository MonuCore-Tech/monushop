'use strict';
// The job document. Finish is data on each shape (the finish tag, made primary);
// the gray or granite you see is derived from it.
//
// Object fields (all kinds): id, type ('shape' | 'text' | 'image'), name, layer, group (group id or null),
//   part (stone-die, stone-base, stone-margin, stone-vase, panel-hardline, panel-hardline-outer,
//         panel-frostline, panel-fill, panel-connector, shade-chamfer, shade-face, engaged-background,
//         ceramic-ring, ceramic-frame, art-vase, art-flowers, art-design ...),
//   finish (finish name), stoneId, owner (link to what it depends on), recipe (object)
// shape: path (see geom.js), stroke {width,color} or null, fill (raw color for untagged art) or null, opacity
// text: text, font, capHeight, x, y, align, lineGap, letterSpacing, style, outline (band width or 0)
// image: href, x, y, w, h
const G = require('./geom');
const T = require('./text');
const F = require('./finish');

const FORMAT = 'monushop-job';
const VERSION = 1;

class Doc {
  constructor() {
    this.pages = [{ name: 'Page 1', objects: [] }];
    this.pageIndex = 0;
    this.layers = [{ name: 'Layer 1', visible: true, printable: true, locked: false }];
    this.activeLayer = 'Layer 1';
    this.groups = {};
    this.nextId = 1;
    this.meta = { title: 'Untitled', created: null };
    this.undoStack = [];
    this.redoStack = [];
    this.depth = 0;
    this.listeners = [];
  }

  // ---------- pages ----------
  get page() { return this.pages[this.pageIndex]; }
  get objects() { return this.page.objects; }
  set objects(v) { this.page.objects = v; }
  addPage(name) { this.pages.push({ name, objects: [] }); this.pageIndex = this.pages.length - 1; return this.page; }
  setPage(i) { this.pageIndex = Math.max(0, Math.min(this.pages.length - 1, i)); this.emit(); }

  // ---------- objects ----------
  newId() { return this.nextId++; }
  add(obj, opts = {}) {
    const o = { layer: this.activeLayer, group: null, name: '', ...obj, id: this.newId() };
    if (o.type === 'shape' && o.finish === undefined) o.finish = null;
    if (opts.behind != null) {
      const i = this.indexOf(opts.behind);
      this.objects.splice(i < 0 ? 0 : i, 0, o);
    } else if (opts.front != null) {
      const i = this.indexOf(opts.front);
      this.objects.splice(i < 0 ? this.objects.length : i + 1, 0, o);
    } else if (opts.back) {
      this.objects.unshift(o);
    } else {
      this.objects.push(o);
    }
    return o;
  }
  get(id) { return this.objects.find((o) => o.id === id) || null; }
  indexOf(id) { return this.objects.findIndex((o) => o.id === id); }
  remove(ids) {
    const set = new Set([].concat(ids));
    this.objects = this.objects.filter((o) => !set.has(o.id));
  }
  find(pred) { return this.objects.filter(pred); }
  byPart(part, stoneId) { return this.objects.filter((o) => o.part === part && (stoneId == null || String(o.stoneId) === String(stoneId))); }
  allPages() { return this.pages.flatMap((p) => p.objects); }

  orderBehind(id, refId) {
    const i = this.indexOf(id); if (i < 0) return;
    const [o] = this.objects.splice(i, 1);
    const j = this.indexOf(refId);
    this.objects.splice(j < 0 ? 0 : j, 0, o);
  }
  orderFront(id, refId) {
    const i = this.indexOf(id); if (i < 0) return;
    const [o] = this.objects.splice(i, 1);
    const j = this.indexOf(refId);
    this.objects.splice(j < 0 ? this.objects.length : j + 1, 0, o);
  }
  toBack(id) { const i = this.indexOf(id); if (i < 0) return; const [o] = this.objects.splice(i, 1); this.objects.unshift(o); }
  toFront(id) { const i = this.indexOf(id); if (i < 0) return; const [o] = this.objects.splice(i, 1); this.objects.push(o); }

  // ---------- groups ----------
  group(ids, name) {
    const gid = 'g' + this.newId();
    this.groups[gid] = { name: name || 'Group' };
    for (const id of ids) { const o = this.get(id); if (o) o.group = gid; }
    return gid;
  }
  ungroup(gid) {
    for (const o of this.allPages()) if (o.group === gid) o.group = null;
    delete this.groups[gid];
  }
  members(gid) { return this.objects.filter((o) => o.group === gid); }
  // expand ids so a group member brings its whole group
  expand(ids) {
    const out = new Set();
    for (const id of ids) {
      const o = this.get(id); if (!o) continue;
      if (o.group) for (const m of this.members(o.group)) out.add(m.id); else out.add(id);
    }
    return [...out];
  }

  // ---------- geometry ----------
  // Outline of any object as a path (text = letter outlines; image = its box)
  geometry(o) {
    if (!o) return [];
    if (o.type === 'shape') return o.path;
    if (o.type === 'text') return T.outline(o);
    if (o.type === 'image') return G.rect(o.x, o.y, o.x + o.w, o.y + o.h);
    return [];
  }
  bbox(o) {
    if (Array.isArray(o)) return G.unionBox(o.map((x) => this.bbox(typeof x === 'object' ? x : this.get(x))));
    if (typeof o === 'number') o = this.get(o);
    if (!o) return null;
    if (o.type === 'text') { const b = G.bbox(T.outline(o)); return b || { ...T.letterBox(o) }; }
    return G.bbox(this.geometry(o));
  }
  move(ids, dx, dy) {
    for (const id of [].concat(ids)) {
      const o = typeof id === 'object' ? id : this.get(id);
      if (!o) continue;
      if (o.type === 'shape') o.path = G.translate(o.path, dx, dy);
      else { o.x += dx; o.y += dy; }
    }
  }
  scale(ids, sx, sy, cx, cy) {
    for (const id of [].concat(ids)) {
      const o = typeof id === 'object' ? id : this.get(id);
      if (!o) continue;
      if (o.type === 'shape') {
        o.path = G.scaleAbout(o.path, sx, sy, cx, cy);
        if (o.stroke && o.stroke.scaleWithShape !== false) o.stroke = { ...o.stroke, width: o.stroke.width * Math.sqrt(Math.abs(sx * sy)) };
      } else if (o.type === 'text') {
        // live lettering scales by its capital height (uniform), anchored on its reference point
        const s = Math.sqrt(Math.abs(sx * sy));
        o.x = cx + (o.x - cx) * sx; o.y = cy + (o.y - cy) * sy;
        o.capHeight *= s;
        if (o.lineGap != null) o.lineGap *= s;
      } else if (o.type === 'image') {
        const x0 = cx + (o.x - cx) * sx, y0 = cy + (o.y - cy) * sy;
        const x1 = cx + (o.x + o.w - cx) * sx, y1 = cy + (o.y + o.h - cy) * sy;
        o.x = Math.min(x0, x1); o.y = Math.min(y0, y1); o.w = Math.abs(x1 - x0); o.h = Math.abs(y1 - y0);
      }
    }
  }

  // display fill: finish gray, else raw art color, else none
  fillOf(o) {
    if (o.finish) { const c = F.finishColor(o.finish); if (c) return c; }
    return o.fill || null;
  }
  setFinish(o, finish) {
    o.finish = finish;
    o.finishId = F.finishId(finish);
    o.fill = null;
  }

  // ---------- stones ----------
  stoneIds() {
    const ids = new Set();
    for (const o of this.objects) if (o.part && o.part.startsWith('stone-') && o.stoneId != null) ids.add(String(o.stoneId));
    return [...ids].sort((a, b) => Number(a) - Number(b));
  }
  die(stoneId) { return this.objects.find((o) => o.part === 'stone-die' && String(o.stoneId) === String(stoneId)) || null; }
  base(stoneId) { return this.objects.find((o) => o.part === 'stone-base' && String(o.stoneId) === String(stoneId)) || null; }

  // ---------- undo ----------
  snapshot() {
    return JSON.stringify({ pages: this.pages, pageIndex: this.pageIndex, layers: this.layers, groups: this.groups, nextId: this.nextId, activeLayer: this.activeLayer });
  }
  restore(s) {
    const d = JSON.parse(s);
    this.pages = d.pages; this.pageIndex = d.pageIndex; this.layers = d.layers; this.groups = d.groups; this.nextId = d.nextId; this.activeLayer = d.activeLayer;
  }
  // Everything done inside fn is one undo step. If fn throws, the document is put back.
  transaction(label, fn) {
    if (this.depth > 0) return fn();
    const before = this.snapshot();
    this.depth++;
    let result;
    try {
      result = fn();
    } catch (e) {
      this.restore(before);
      throw e;
    } finally {
      this.depth--;
    }
    if (this.snapshot() !== before) {
      this.undoStack.push({ label, state: before });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.emit();
    return result;
  }
  canUndo() { return this.undoStack.length > 0; }
  undo() {
    const step = this.undoStack.pop(); if (!step) return null;
    this.redoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state); this.emit();
    return step.label;
  }
  redo() {
    const step = this.redoStack.pop(); if (!step) return null;
    this.undoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state); this.emit();
    return step.label;
  }
  onChange(fn) { this.listeners.push(fn); }
  emit() { for (const fn of this.listeners) { try { fn(this); } catch (e) { /* ignore */ } } }

  // ---------- layers ----------
  addLayer(name) {
    if (!this.layers.find((l) => l.name === name)) this.layers.push({ name, visible: true, printable: true, locked: false });
    this.activeLayer = name;
  }
  layer(name) { return this.layers.find((l) => l.name === name) || null; }

  // ---------- save / open ----------
  toJSON() {
    return {
      format: FORMAT, version: VERSION, meta: this.meta,
      pages: this.pages, pageIndex: this.pageIndex, layers: this.layers, activeLayer: this.activeLayer,
      groups: this.groups, nextId: this.nextId,
    };
  }
  serialize() { return JSON.stringify(this.toJSON(), null, 1); }
  static parse(text) {
    const d = typeof text === 'string' ? JSON.parse(text) : text;
    if (d.format !== FORMAT) throw new Error('Not a MonuShop job file');
    if (d.version > VERSION) throw new Error(`This job was saved by a newer MonuShop (format ${d.version})`);
    const doc = new Doc();
    doc.meta = d.meta || doc.meta;
    doc.pages = d.pages; doc.pageIndex = d.pageIndex || 0; doc.layers = d.layers; doc.activeLayer = d.activeLayer || d.layers[0].name;
    doc.groups = d.groups || {}; doc.nextId = d.nextId;
    return doc;
  }
}

module.exports = { Doc, FORMAT, VERSION };

'use strict';
// Shared state for the MonuDraft window: the core, the open job, the selection, settings and status line.
// Every renderer file hangs its pieces on window.MS (each file is wrapped so their names don't clash).
(function () {
  const path = require('path');
  const fs = require('fs');
  const os = require('os');
  const { ipcRenderer } = require('electron');
  // __dirname here is the html's folder (app/renderer)
  const appRoot = path.resolve(__dirname, '..', '..');
  const core = require(path.join(appRoot, 'core'));

  const listeners = {};
  const MS = {
    path, fs, os, ipc: ipcRenderer, appRoot, core,
    doc: null,
    sel: [], // selected ids, in the order they were picked (Size by Line uses the first as the reference line)
    file: null, // path of the open .monushop job
    dirty: false, // changed since the last save / open
    userData: null,
    settings: null,
    settingsFile: null,
    view: 'finish', // 'finish' | 'granite'
    granites: [],
    granite: null,
    font: 'MonuShop Block',
    capHeight: 1.5,
    lastError: null,
    smoke: false,

    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    emit(ev, ...a) { for (const fn of listeners[ev] || []) { try { fn(...a); } catch (e) { console.error(e); MS.reportError(e); } } },

    // ---------- plain helpers ----------
    fmt(v, d = 3) { if (v == null || !Number.isFinite(v)) return ''; const r = Math.round(v * 10 ** d) / 10 ** d; return String(Object.is(r, -0) ? 0 : r); },
    parseIn(text) { const v = core.stone.parseInches(text); return Number.isFinite(v) ? v : NaN; },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },

    status(msg, isError) {
      const el = document.getElementById('status-msg');
      if (el) { el.textContent = msg || ''; el.style.color = isError ? '#ff9a9a' : ''; }
      if (isError) MS.lastError = msg;
    },
    reportError(e) { MS.status(e && e.message ? e.message : String(e), true); },
    // run a tool; plain-English result in the status bar, errors shown (never thrown at the user)
    run(label, fn) {
      try {
        const r = fn();
        if (r && typeof r.then === 'function') return r.catch((e) => { MS.status(`${label}: ${e.message || e}`, true); });
        return r;
      } catch (e) {
        MS.status(`${label}: ${e.message || e}`, true);
        return undefined;
      }
    },

    // optional core parts (core/io and core/proof are written separately; tolerate them missing)
    io() { try { return core.io; } catch (e) { throw new Error('The import/export module is not available: ' + e.message); } },
    proof() { try { return core.proof; } catch (e) { throw new Error('The proof module is not available: ' + e.message); } },

    // ---------- document ----------
    setDoc(doc, file) {
      MS.doc = doc;
      MS.file = file || null;
      MS.dirty = false;
      MS.sel = [];
      doc.onChange(() => { MS.dirty = true; MS.changed(); });
      MS.healIds();
      MS.emit('doc');
      MS.changed();
    },
    // Some core tools add objects with id undefined (see report); give them real ids so they can be picked.
    healIds() {
      const d = MS.doc; if (!d) return;
      for (const p of d.pages) for (const o of p.objects) if (o.id == null) o.id = d.newId();
    },
    changed() {
      MS.healIds();
      const d = MS.doc;
      MS.sel = MS.sel.filter((id) => d.get(id));
      MS.emit('change');
      MS.emit('selection');
      const t = `${MS.dirty ? '* ' : ''}${MS.file ? path.basename(MS.file) : (d.meta && d.meta.title) || 'Untitled'} - MonuDraft`;
      if (document.title !== t) { document.title = t; ipcRenderer.send('title', t); }
    },
    select(ids, add) {
      const d = MS.doc;
      const want = d.expand([].concat(ids).filter((id) => id != null));
      if (add) { for (const id of want) if (!MS.sel.includes(id)) MS.sel.push(id); } else MS.sel = want;
      MS.emit('selection');
    },
    deselect(ids) {
      const drop = new Set(MS.doc.expand([].concat(ids)));
      MS.sel = MS.sel.filter((id) => !drop.has(id));
      MS.emit('selection');
    },
    clearSelection() { MS.sel = []; MS.emit('selection'); },
    selBox() { return MS.sel.length ? MS.doc.bbox(MS.sel) : null; },

    // ---------- settings ----------
    async loadSettings() {
      try { MS.settingsFile = await ipcRenderer.invoke('settings:path'); } catch (e) { MS.settingsFile = path.join(os.tmpdir(), 'monushop-settings.json'); }
      MS.settings = core.settings.load(MS.settingsFile);
      return MS.settings;
    },
    // "Always use the last font": the font picked becomes the shop default for new lettering
    rememberFont(font) {
      const pz = MS.settings && MS.settings.presets;
      if (!pz) return;
      core.tools.lettering.setDefaults({ font, capHeight: MS.capHeight });
      if (pz.rememberFont !== false && pz.letterFont !== font) { pz.letterFont = font; MS.saveSettings(); }
    },
    saveSettings() {
      if (MS.smoke) return; // the start-up check never writes the user's settings
      try { core.settings.save(MS.settingsFile, MS.settings); } catch (e) { MS.status('Could not save settings: ' + e.message, true); }
    },
    folders() { return core.settings.resolveFolders(MS.settings || {}); },
    applyLook() {
      const w = document.getElementById('canvas-wrap');
      if (w) w.setAttribute('data-bg', (MS.settings && MS.settings.canvasColor) || 'blue');
    },
    presets() { return (MS.settings && MS.settings.presets) || core.settings.DEFAULTS.presets; },

    // ---------- file dialogs (native, via main) ----------
    async openDialog(opts) { return ipcRenderer.invoke('dialog:open', opts); },
    async saveDialog(opts) { return ipcRenderer.invoke('dialog:save', opts); },
  };
  window.MS = MS;
})();

'use strict';
// Start-up, the property bar, keyboard, the native menu's commands, open/save/import/export,
// and the --smoke start-up check (drives the same functions the buttons call).
(function () {
  const MS = window.MS;
  const { core, path, fs, os, ipc } = MS;
  const { serializeDesign } = require('../thumbnail');
  const C = core.commands;
  const G = core.geom;

  // ---------- property bar ----------
  const pb = { x: document.getElementById('pb-x'), y: document.getElementById('pb-y'), w: document.getElementById('pb-w'), h: document.getElementById('pb-h') };
  const lock = document.getElementById('pb-lock');
  const fontSel = document.getElementById('pb-font');
  const capIn = document.getElementById('pb-cap');
  function fillPropbar() {
    const b = MS.selBox();
    for (const [k, inp] of Object.entries(pb)) {
      if (document.activeElement === inp) continue;
      inp.value = b ? MS.fmt(k === 'x' ? b.cx : k === 'y' ? b.cy : k === 'w' ? b.w : b.h) : '';
      inp.disabled = !b;
    }
  }
  function applyPropbar(k) {
    const b = MS.selBox(); if (!b) return;
    const v = MS.parseIn(pb[k].value);
    if (!Number.isFinite(v)) { MS.status('Type a number of inches (fractions like 1 1/2 are fine).', true); fillPropbar(); return; }
    MS.run('Size', () => {
      if (k === 'x') C.move(MS.doc, MS.sel, v - b.cx, 0);
      else if (k === 'y') C.move(MS.doc, MS.sel, 0, v - b.cy);
      else {
        if (!(v > 0)) throw new Error('Width and height must be more than 0.');
        let sx = k === 'w' ? v / (b.w || 1) : 1, sy = k === 'h' ? v / (b.h || 1) : 1;
        if (lock.checked) { if (k === 'w') sy = sx; else sx = sy; }
        C.scale(MS.doc, MS.sel, sx, sy, b.cx, b.cy);
      }
      const nb = MS.selBox();
      MS.status(`Selection now ${MS.fmt(nb.w)} x ${MS.fmt(nb.h)} in at X ${MS.fmt(nb.cx)}, Y ${MS.fmt(nb.cy)}.`);
    });
    fillPropbar();
  }
  for (const k of Object.keys(pb)) {
    pb[k].addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPropbar(k); pb[k].blur(); } if (e.key === 'Escape') { pb[k].blur(); fillPropbar(); } });
    pb[k].addEventListener('change', () => applyPropbar(k));
  }
  function fillFonts() {
    fontSel.innerHTML = '';
    for (const f of core.fonts.listFonts()) fontSel.append(MS.ui.el('option', { value: f, selected: f === MS.font }, f));
  }
  // Font and Letter height: with lettering picked they restyle it (one undo each, like any drawing program);
  // with nothing picked they set what new lettering uses
  const selTexts = () => (MS.doc ? MS.doc.expand(MS.sel).map((id) => MS.doc.get(id)).filter((o) => o && o.type === 'text') : []);
  fontSel.addEventListener('change', () => {
    const ts = selTexts();
    if (ts.length) {
      MS.run('Font', () => { const n = core.tools.lettering.setFont(MS.doc, ts.map((t) => t.id), fontSel.value); MS.status(`${fontSel.value} on ${n} line(s) of lettering; capital height kept. Undo puts it back.`); });
      return;
    }
    MS.font = fontSel.value; MS.rememberFont(MS.font); MS.status(`New lettering uses ${MS.font}.`);
  });
  function applyCap() {
    const v = MS.parseIn(capIn.value);
    if (!(v > 0)) { fillLettering(); MS.status('Letter height must be more than 0.', true); return; }
    const ts = selTexts();
    if (ts.length) {
      MS.run('Letter Height', () => { const r = core.tools.lettering.setLetterHeight(MS.doc, ts.map((t) => t.id), v); MS.status(`Letter height: ${r.count} line(s), capitals now ${MS.fmt(r.measured)} in. Undo puts it back.`); });
      return;
    }
    MS.capHeight = v; core.tools.lettering.setDefaults({ font: MS.font, capHeight: v }); MS.status(`New lettering: ${MS.fmt(v)} in capitals.`);
  }
  capIn.addEventListener('change', applyCap);
  capIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); capIn.blur(); } });
  // the boxes show the picked lettering's font and height, else the settings for new lettering
  function fillLettering() {
    const t = selTexts()[0];
    if (document.activeElement !== fontSel) fontSel.value = t && t.font ? t.font : MS.font;
    if (document.activeElement !== capIn) capIn.value = MS.fmt(t ? core.text.measureCap(t) : MS.capHeight);
    fontSel.title = t ? 'Font of the picked lettering (pick another to change it)' : 'Font for new lettering';
    capIn.title = t ? 'Capital height of the picked lettering, inches (type a new one and press Enter)' : 'Capital height for new lettering, inches';
  }
  MS.on('selection', fillPropbar);
  MS.on('selection', fillLettering);
  MS.on('change', fillLettering);
  MS.on('fonts', fillFonts);
  MS.on('doc', fillFonts);

  document.getElementById('pb-undo').addEventListener('click', () => cmd('undo'));
  document.getElementById('pb-importfont').addEventListener('click', () => cmd('importMonuFont'));
  document.getElementById('pb-fontlibrary').addEventListener('click', () => cmd('monufontLibrary'));
  document.getElementById('pb-newfont').addEventListener('click', () => cmd('monufontStudio'));
  ipc.on('monufont:installed', (_event,digest) => {
    MS.run('MonuFont install', () => {
      if(!MS.userData||typeof digest!=='string'||!(/^[a-f0-9]{64}$/).test(digest))throw Error('Invalid MonuFont revision.');
      const f=core.fonts.loadFontFile(path.join(MS.userData,'monufonts',digest+'.mnfnt'));
      if(!selTexts().length){MS.font=f.name;MS.rememberFont(f.name);core.tools.lettering.setDefaults({font:f.name,capHeight:MS.capHeight});}
      MS.emit('fonts');fillLettering();MS.status('Installed '+f.project.family+' · '+f.coverage+'. Select it in Font. Draft only.');
    });
  });
  document.getElementById('pb-redo').addEventListener('click', () => cmd('redo'));
  document.getElementById('pb-zoomin').addEventListener('click', () => cmd('zoomIn'));
  document.getElementById('pb-zoomout').addEventListener('click', () => cmd('zoomOut'));
  document.getElementById('pb-fit').addEventListener('click', () => cmd('zoomFit'));

  // ---------- files ----------
  // ---------- unsaved work, recent files, autosave ----------
  // Ask before throwing away unsaved changes. Returns true when it's fine to carry on.
  async function confirmDiscard(what) {
    if (!MS.dirty || MS.smoke) return true;
    const name = MS.file ? path.basename(MS.file) : 'this job';
    const choice = await ipc.invoke('dialog:unsaved', { name, what });
    if (choice === 2) return false; // Cancel
    if (choice === 0) { await saveJob(false); return !MS.dirty; } // Save (false if the save was cancelled)
    return true; // Don't save
  }
  function addRecent(file) {
    if (!file || MS.smoke) return;
    const list = (MS.settings.recentFiles || []).filter((f) => f !== file);
    list.unshift(file);
    MS.settings.recentFiles = list.slice(0, 8);
    MS.saveSettings();
    sendRecent();
  }
  function sendRecent() { try { ipc.send('recent', (MS.settings.recentFiles || []).filter((f) => fs.existsSync(f))); } catch (e) { /* ignore */ } }
  const autosaveFile = () => (MS.userData ? path.join(MS.userData, 'autosave', 'autosave.monushop') : null);
  function clearAutosave() { const f = autosaveFile(); try { if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch (e) { /* ignore */ } }
  function autosave() {
    const f = autosaveFile();
    if (!f || !MS.dirty || MS.smoke) return;
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, MS.doc.serialize());
      fs.writeFileSync(f + '.json', JSON.stringify({ file: MS.file, savedAt: new Date().toISOString() }));
    } catch (e) { MS.status('Autosave failed: ' + e.message, true); }
  }
  let autosaveTimer = null;
  function startAutosave() {
    if (autosaveTimer) clearInterval(autosaveTimer);
    const min = Number(MS.settings.autosaveMinutes);
    if (min > 0 && !MS.smoke) autosaveTimer = setInterval(autosave, min * 60000);
  }
  async function offerRecovery() {
    const f = autosaveFile();
    if (!f || MS.smoke || !fs.existsSync(f)) return;
    let info = {};
    try { info = JSON.parse(fs.readFileSync(f + '.json', 'utf8')); } catch (e) { /* no info */ }
    const when = info.savedAt ? new Date(info.savedAt).toLocaleString() : 'the last session';
    const yes = await MS.ui.confirm('Recover unsaved work?', `MonuDraft closed without saving. There is autosaved work from ${when}${info.file ? ` (${path.basename(info.file)})` : ''}. Open it?`, 'Recover it', 'Throw it away');
    if (yes) {
      try {
        MS.setDoc(core.Doc.parse(fs.readFileSync(f, 'utf8')), info.file || null);
        MS.dirty = true; MS.changed();
        MS.canvas.fit();
        MS.status('Recovered the autosaved work. Save it to keep it.');
        return;
      } catch (e) { MS.status('Could not read the autosaved work: ' + e.message, true); }
    }
    clearAutosave();
  }

  async function openJob(file) {
    if (!(await confirmDiscard('opening another job'))) return;
    if (!file) {
      const f = await MS.openDialog({ title: 'Open a MonuDraft job', properties: ['openFile'], filters: [{ name: 'MonuDraft job', extensions: ['mdft', 'monudraft', 'monushop'] }] });
      if (!f.length) return;
      file = f[0];
    }
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
    const doc = core.Doc.parse(fs.readFileSync(file, 'utf8'));
    MS.setDoc(doc, file);
    MS.canvas.fit();
    addRecent(file);
    clearAutosave();
    MS.status(`Opened ${path.basename(file)}.`);
  }
  function updateFinderIcon(file) {
    if (process.platform !== 'darwin' || !/\.mdft$/i.test(file)) return;
    // An unsupported volume must never prevent saving a project.
    const helper = path.join(process.resourcesPath, 'MonuIcon');
    if (fs.existsSync(helper)) {
      const r = require('child_process').spawnSync(helper, [file], { timeout: 4000 });
      if (r.status !== 0) console.warn('Finder icon unavailable for this file.');
    }
  }
  async function saveJob(as) {
    let file = MS.file;
    if (as || !file) {
      file = await MS.saveDialog({ title: 'Save the job', defaultPath: `${(MS.doc.meta.title || 'Untitled').replace(/[^\w -]+/g, '')}.mdft`, filters: [{ name: 'MonuDraft job', extensions: ['mdft'] }] });
      if (!file) return;
    }
    if (!MS.doc.meta.created) MS.doc.meta.created = new Date().toISOString();
    MS.doc.meta.saved = new Date().toISOString();
    // write to a temp file first, then swap it in, so a crash mid-save never leaves a half-written job
    const tmp = file + '.saving';
    fs.writeFileSync(tmp, serializeDesign(MS, file));
    if (fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* backup is best-effort */ } }
    fs.renameSync(tmp, file);
    updateFinderIcon(file);
    MS.file = file;
    MS.dirty = false;
    MS.changed();
    addRecent(file);
    clearAutosave();
    MS.status(`Saved ${file}.`);
  }
  async function saveCopy() {
    const base = MS.file ? path.parse(MS.file).name : (MS.doc.meta.title || 'Untitled').replace(/[^\w -]+/g, '');
    const file = await MS.saveDialog({ title: 'Save a copy', defaultPath: `${base} copy.mdft`, filters: [{ name: 'MonuDraft job', extensions: ['mdft'] }] });
    if (!file) return;
    fs.writeFileSync(file, serializeDesign(MS, file));
    updateFinderIcon(file);
    MS.status(`Copy saved to ${file}. You are still working in ${MS.file ? path.basename(MS.file) : 'the unsaved job'}.`);
  }
  async function revert() {
    if (!MS.file || !fs.existsSync(MS.file)) throw new Error('This job has not been saved yet - nothing to go back to.');
    if (MS.dirty && !(await MS.ui.confirm('Revert to saved', `Throw away every change since ${path.basename(MS.file)} was last saved?`, 'Revert', 'Keep working'))) return;
    MS.setDoc(core.Doc.parse(fs.readFileSync(MS.file, 'utf8')), MS.file);
    MS.canvas.fit();
    clearAutosave();
    MS.status(`Reverted to the saved ${path.basename(MS.file)}.`);
  }
  async function newJob() {
    if (!(await confirmDiscard('starting a new job'))) return;
    MS.setDoc(new core.Doc()); MS.canvas.fit(); clearAutosave(); MS.status('New job.');
  }
  async function closeRequest() {
    if (await confirmDiscard('closing MonuDraft')) { clearAutosave(); ipc.send('app:close'); }
  }
  function importShapes(file) {
    const io = MS.io();
    let imp;
    if (/\.svg$/i.test(file)) imp = io.svg.importSvg(fs.readFileSync(file, 'utf8'));
    else if (/\.dxf$/i.test(file)) {
      const r = io.dxf.importDxf(fs.readFileSync(file, 'utf8'));
      imp = { shapes: r.shapes.map((s) => ({ path: s.path, fill: null, stroke: { width: 0.003, color: '#000000' }, closed: s.closed })), warnings: r.warnings || [] };
    } else if (/\.ai$/i.test(file)) imp = io.ai.importAi(fs.readFileSync(file));
    else throw new Error('Import takes SVG, DXF or AI files.');
    if (!imp.shapes.length) throw new Error(`Nothing drawable in ${path.basename(file)}. ${(imp.warnings || []).join(' ')}`);
    const box = G.unionBox(imp.shapes.map((s) => G.bbox(s.path)));
    const [cx, cy] = MS.canvas.viewCenter();
    const name = path.basename(file).replace(/\.[^.]+$/, '');
    const ids = MS.doc.transaction('Import', () => {
      const made = imp.shapes.map((s, i) => MS.doc.add({
        type: 'shape', path: G.translate(s.path, cx - box.cx, cy - box.cy), finish: null,
        fill: s.fill || null, stroke: s.stroke || null, opacity: s.opacity != null && s.opacity < 1 ? s.opacity : undefined, name: `${name} ${i + 1}`,
      }));
      MS.doc.group(made.map((o) => o.id), name);
      return made.map((o) => o.id);
    });
    MS.select(ids);
    const dxf = /\.dxf$/i.test(file);
    MS.status(`Imported ${ids.length} shape(s) from ${path.basename(file)} (${MS.fmt(box.w)} x ${MS.fmt(box.h)} in). ${dxf ? 'Run Join Lines to join and fill the line work.' : 'Run Auto Finish or the finish buttons to set finishes.'}${imp.warnings && imp.warnings.length ? ' Note: ' + imp.warnings.join(' ') : ''}`);
    return ids;
  }
  async function importFile() {
    const f = await MS.openDialog({ title: 'Import art', properties: ['openFile'], filters: [{ name: 'Art', extensions: ['svg', 'dxf', 'ai'] }] });
    if (f.length) importShapes(f[0]);
  }
  async function importMonuFont(file) {
    if (!file) {
      const picked = await MS.openDialog({ title: 'Import a MonuFont draft', properties: ['openFile'],
        filters: [{ name: 'MonuFont Studio project', extensions: ['mnfnt'] }] });
      if (!picked.length) return;
      file = picked[0];
    }
    if (!/\.mnfnt$/i.test(file)) throw new Error('Select a .mnfnt file.');
    if (!MS.userData) throw new Error('The local MonuDraft profile is unavailable.');
    const f = core.fonts.installMonuFont(file, path.join(MS.userData, 'monufonts'));
    MS.emit('fonts');
    fillLettering();
    MS.status('Imported ' + f.project.family + '. Select it in Font. Draft: ' + f.coverage + '; not for cutting.');
    return f.name;
  }
  async function exportFile(kind) {
    const title = (MS.doc.meta.title || 'Untitled').replace(/[^\w -]+/g, '');
    const ext = { dxf: 'dxf', pdf: 'pdf', jpg: 'jpg', svg: 'svg' }[kind];
    const file = await MS.saveDialog({ title: `Export ${kind.toUpperCase()}`, defaultPath: `${title}${kind === 'pdf' || kind === 'jpg' ? ' proof' : ''}.${ext}`, filters: [{ name: kind.toUpperCase(), extensions: [ext] }] });
    if (!file) return;
    const granite = MS.view === 'granite' && MS.granite ? { view: 'granite', granite: MS.granite, graniteFor: MS.graniteFor } : { view: 'finish' };
    let data;
    if (kind === 'dxf') data = MS.io().dxf.exportDxf(MS.doc);
    else if (kind === 'pdf') data = MS.proof().pdf.exportPdf(MS.doc, { ...granite, title: MS.doc.meta.title });
    else if (kind === 'jpg') data = MS.proof().raster.exportJpg(MS.doc, { ...granite, dpi: 100 });
    else data = MS.proof().svg.renderSvg(MS.doc, { ...granite, rockPitchSides: document.getElementById('pitch-sides').checked, title: MS.doc.meta.title, embedImages: true });
    fs.writeFileSync(file, data);
    MS.status(`Exported ${file}.`);
  }
  MS.files = { openJob, saveJob, saveCopy, revert, newJob, importShapes, importMonuFont, exportFile, confirmDiscard };

  // ---------- commands (menu, keys, buttons) ----------
  function cmd(name, arg) {
    const d = MS.doc;
    const r = (label, fn) => MS.run(label, fn);
    switch (name) {
      case 'new': r('New', () => newJob()); break;
      case 'open': r('Open', () => openJob()); break;
      case 'openRecent': r('Open', () => openJob(arg)); break;
      case 'saveCopy': r('Save a Copy', () => saveCopy()); break;
      case 'revert': r('Revert', () => revert()); break;
      case 'closeRequest': r('Close', () => closeRequest()); break;
      case 'toggleEdges': MS.settings.showEdges = MS.settings.showEdges === false; MS.saveSettings(); MS.canvas.render(); MS.status(`Piece edges ${MS.settings.showEdges ? 'on' : 'off'} (screen only - never in proofs or cut files).`); break;
      case 'save': r('Save', () => saveJob(false)); break;
      case 'saveAs': r('Save As', () => saveJob(true)); break;
      case 'import': r('Import', () => importFile()); break;
      case 'monufontLibrary': r('MonuFont Library', () => ipc.invoke('monufont:open','catalog')); break;
      case 'monufontStudio': r('MonuFont Studio', () => ipc.invoke('monufont:open','studio')); break;
      case 'importMonuFont': r('Import MonuFont', () => importMonuFont()); break;
      case 'exportDxf': r('Export DXF', () => exportFile('dxf')); break;
      case 'exportPdf': r('Export PDF', () => exportFile('pdf')); break;
      case 'exportJpg': r('Export JPG', () => exportFile('jpg')); break;
      case 'exportSvg': r('Export SVG', () => exportFile('svg')); break;
      case 'settings': r('Settings', () => MS.dialogs.open('settings')); break;
      case 'mixfont': r('MixFont', () => MS.dialogs.open('mixfont')); break;
      case 'about': MS.dialogs.open('about'); break;
      case 'undo': { const l = d.undo(); MS.status(l ? `Undid ${l}.` : 'Nothing to undo.'); break; }
      case 'redo': { const l = d.redo(); MS.status(l ? `Redid ${l}.` : 'Nothing to redo.'); break; }
      case 'delete': r('Delete', () => { if (!MS.sel.length) return; const n = MS.sel.length; C.remove(d, MS.sel); MS.sel = []; MS.changed(); MS.status(`${n} object(s) deleted.`); }); break;
      case 'duplicate': r('Duplicate', () => { if (!MS.sel.length) return; const ids = C.duplicate(d, MS.sel); MS.select(ids); MS.status(`Duplicated ${ids.length} object(s).`); }); break;
      case 'group': r('Group', () => { if (MS.sel.length < 2) throw new Error('Select two or more objects to group.'); C.group(d, MS.sel); MS.status('Grouped.'); }); break;
      case 'ungroup': r('Ungroup', () => { C.ungroup(d, MS.sel); MS.status('Ungrouped.'); }); break;
      case 'zoomIn': MS.canvas.zoomAt(1.25); break;
      case 'zoomOut': MS.canvas.zoomAt(0.8); break;
      case 'zoomFit': MS.canvas.fit(); break;
      case 'viewFinish': MS.setView('finish'); break;
      case 'viewGranite': MS.setView('granite'); break;
      case 'artLibrary': r('Art Library', () => MS.dialogs.open('insertDesign')); break;
      case 'textBlock': MS.tools.textBlock(arg); break;
      case 'vases': MS.tools.vases(); break;
      case 'diePanel': MS.tools.diePanel(); break;
      default: console.warn('unknown command', name);
    }
  }
  MS.cmd = cmd;
  ipc.on('menu', (e, name, arg) => cmd(name, arg));
  ipc.on('status', (e, msg) => MS.status(msg));

  // ---------- keyboard ----------
  const FINISH_KEYS = { 0: 'Black', 3: 'White', 4: 'Frost', 5: 'Rock Pitch', 6: 'Polish', 7: 'Rough Rock', 8: 'Starburst' };
  window.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (!MS.doc) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === ' ') { MS.canvas.spaceDown = true; document.getElementById('canvas').classList.add('pan'); e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'z') { cmd(e.shiftKey ? 'redo' : 'undo'); e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'y') { cmd('redo'); e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'd') { cmd('duplicate'); e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { cmd('delete'); e.preventDefault(); return; }
    if (e.key === 'Escape') {
      if (MS.ui.open.size) return;
      MS.canvas.marks = []; MS.canvas.setTool('select'); MS.clearSelection(); MS.status('Ready.');
      return;
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && MS.sel.length) {
      const step = e.shiftKey ? 1 : 0.125;
      MS.run('Nudge', () => C.move(MS.doc, MS.sel, arrows[e.key][0] * step, arrows[e.key][1] * step));
      e.preventDefault();
      return;
    }
    if (!mod && FINISH_KEYS[e.key] && MS.sel.length) { MS.tools.applyFinish(FINISH_KEYS[e.key]); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') { MS.canvas.spaceDown = false; document.getElementById('canvas').classList.remove('pan'); } });

  // ---------- smoke check ----------
  // Toolbar tools and a real mouse drag on the loaded job; each change is undone again afterwards.
  async function smokeTools(errors) {
    const d = MS.doc;
    const out = {};
    const start = d.serialize();
    const firstOf = (pred) => { const o = d.objects.find(pred); return o ? o.id : null; };
    const tryTool = async (name, pick, fn, expectChange = true) => {
      const before = d.serialize();
      MS.lastError = null;
      try {
        const ids = typeof pick === 'function' ? pick() : pick;
        MS.sel = []; if (ids) MS.select(ids); else MS.emit('selection');
        await fn();
        await new Promise((r) => setTimeout(r, 0));
        const changed = d.serialize() !== before;
        if (MS.lastError) { out[name] = 'error: ' + MS.lastError; errors.push(`tool ${name}: ${MS.lastError}`); }
        else if (expectChange && !changed) { out[name] = 'no change'; errors.push(`tool ${name} changed nothing`); }
        else out[name] = 'ok';
      } catch (e) { out[name] = 'error: ' + e.message; errors.push(`tool ${name}: ${e.message}`); }
      while (d.serialize() !== before && d.canUndo()) d.undo();
      if (d.serialize() !== before) errors.push(`tool ${name}: undo did not put the job back`);
      MS.ui.closeAll();
    };
    const die = () => [firstOf((o) => o.part === 'stone-die')];
    const art = () => d.objects.filter((o) => o.part === 'art-design').map((o) => o.id);
    const text = () => [firstOf((o) => o.type === 'text' && !o.group)];
    // a drawn rectangle to work on
    const rect = () => { const o = C.addShape(d, 'rect', [20, 2, 26, 6]); return [o.id]; };
    const two = () => { const a = C.addShape(d, 'rect', [20, 2, 26, 6]); const b = C.addShape(d, 'ellipse', [24, 3, 30, 8]); return [a.id, b.id]; };
    const T = MS.tools;
    await tryTool('finish Frost', die, () => T.applyFinish('Frost'));
    // Mirror Copy asks for the object to mirror from: click the die's lower-left corner in the window
    await tryTool('mirror', text, () => {
      T.mirror();
      if (MS.canvas.tool !== 'mirrorFrom') throw new Error('Mirror Copy did not ask for the object to mirror from');
      const svgEl = document.getElementById('canvas');
      const r = svgEl.getBoundingClientRect();
      const db = d.bbox(die());
      const [sx, sy] = MS.canvas.toScreen(db.x0 + 0.5, db.y0 + 0.5);
      svgEl.dispatchEvent(new MouseEvent('mousedown', { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
      if (MS.canvas.tool !== 'select') throw new Error('Mirror Copy stayed waiting for a click');
    });
    await tryTool('mirror (Shift: across the stone)', text, () => T.mirror({ shiftKey: true }));
    await tryTool('revision', null, () => { const n = d.pages.length; T.revision(); if (d.pages.length !== n + 1) throw new Error('no new page'); d.setPage(0); });
    await tryTool('engaged', text, () => T.engaged());
    await tryTool('bold', art, () => T.bold({}));
    await tryTool('frostedOutline', rect, () => T.frostedOutline());
    await tryTool('fillGreyscale', art, () => T.fillGreyscale({}));
    await tryTool('cuttable', rect, () => T.cuttable());
    await tryTool('weld', two, () => T.boolean('weld'));
    await tryTool('trim', two, () => T.boolean('trim'));
    await tryTool('toCurves', text, () => T.toCurves());
    await tryTool('plotPage', null, () => T.plotPage());
    await tryTool('cutCheck (plot page)', null, () => { const cur = d.pageIndex; d.setPage(MS.cutPageIndex(d)); try { T.cutCheck(); } finally { d.setPage(cur); } }, false);
    await tryTool('findOpen', null, () => T.findOpen(), false);
    await tryTool('removeDuplicates', null, () => T.removeDuplicates(), false);
    await tryTool('chamfer', die, () => { const dl = MS.dialogs.open('chamfer'); dl.root.querySelector('.buttons button.primary').click(); });
    await tryTool('ceramicPhoto', null, async () => { const dl = MS.dialogs.open('ceramicPhoto'); dl.root.querySelector('.buttons button.primary').click(); await new Promise((r) => setTimeout(r, 30)); });
    await tryTool('shapeBuilder OK (roof)', die, () => { const dl = MS.dialogs.open('shapeBuilder'); dl.root.querySelector('input[value="Roof Top"]').click(); dl.root.querySelector('.buttons button.primary').click(); });
    await tryTool('panels build', text, () => { const dl = MS.dialogs.open('panels'); dl.root.querySelector('.buttons button.primary').click(); });
    await tryTool('letter height 3', text, async () => { const dl = MS.dialogs.open('monumentText'); dl.root.querySelector('input.num').value = '3'; dl.root.querySelector('.buttons button.primary').click(); await new Promise((r) => setTimeout(r, 0)); });
    await tryTool('import svg', null, () => { const f = path.join(MS.appRoot, 'test', 'fixtures', 'standin-vase.svg'); if (fs.existsSync(f)) importShapes(f); });
    await tryTool('property bar W', die, () => { pb.w.value = '40'; applyPropbar('w'); });
    // a real drag with the mouse: move the die 2 in to the right
    await tryTool('mouse drag move', die, () => {
      const svgEl = document.getElementById('canvas');
      const r = svgEl.getBoundingClientRect();
      const b = d.bbox(MS.sel);
      const [sx, sy] = MS.canvas.toScreen(b.cx, b.y0 + 1);
      const ev = (type, x, y, tgt) => (tgt || window).dispatchEvent(new MouseEvent(type, { clientX: r.left + x, clientY: r.top + y, button: 0, bubbles: true }));
      ev('mousedown', sx, sy, svgEl);
      ev('mousemove', sx + 2 * MS.canvas.V.z, sy);
      ev('mouseup', sx + 2 * MS.canvas.V.z, sy);
      const nb = d.bbox(MS.sel);
      if (!nb || Math.abs(nb.cx - b.cx - 2) > 1.5 / MS.canvas.V.z) throw new Error(`drag moved the die ${nb ? MS.fmt(nb.cx - b.cx) : '?'} in, wanted 2`);
    });
    if (d.serialize() !== start) errors.push('tool checks left the job changed');
    MS.sel = []; MS.emit('selection');
    return out;
  }

  async function smoke(info) {
    const errors = [];
    window.addEventListener('error', (e) => errors.push(`window error: ${e.message}${e.filename ? ` (${path.basename(e.filename)}:${e.lineno})` : ''}`));
    window.addEventListener('unhandledrejection', (e) => errors.push(`unhandled rejection: ${e.reason && e.reason.message ? e.reason.message : e.reason}`));
    const result = { ok: false, steps: [], errors, files: {}, renderedPaths: 0, expectedPaths: 0, dialogs: {}, toolbarButtons: MS.toolbarCount };
    try {
      const fixture = path.join(MS.appRoot, 'test', 'fixtures', 'standin-dogwood.svg');
      const designFile = process.env.MONUSHOP_SMOKE_DESIGN || (fs.existsSync(fixture) ? fixture : undefined);
      const outDir = path.join(os.tmpdir(), `monushop-smoke-${info.pid || process.pid}`);
      const job = core.job.runFullJob({ designFile, designName: 'Dogwood', outDir });
      result.steps = job.steps.map((s) => ({ step: s.step, ok: s.ok, detail: s.detail }));
      result.files = job.files;
      for (const s of job.steps) if (!s.ok) errors.push(`job step "${s.step}": ${s.detail}`);
      // the job ends on the design page; load it into the editor and draw it
      MS.setDoc(job.doc, job.files.job || null);
      MS.canvas.fit();
      MS.canvas.render();
      const page = MS.doc.objects.filter((o) => { const l = MS.doc.layer(o.layer); return !(l && l.visible === false); });
      result.expectedPaths = page.length;
      result.renderedPaths = MS.canvas.renderedPaths;
      result.pageObjects = page.length;
      result.activePage = MS.doc.page.name;
      const missing = page.filter((o) => !document.querySelector(`#world [data-id="${o.id}"]`) || (document.querySelector(`#world [data-id="${o.id}"]`).tagName !== 'path' && !document.querySelector(`#world [data-id="${o.id}"] path`)));
      if (result.renderedPaths < page.length) errors.push(`canvas drew ${result.renderedPaths} path(s) for ${page.length} object(s)`);
      if (missing.length) errors.push(`${missing.length} object(s) have no path on the canvas (ids ${missing.slice(0, 5).map((o) => o.id).join(', ')})`);
      // every dialog opens and closes cleanly
      for (const name of ['shapeBuilder', 'panels', 'monumentText', 'insertDesign', 'cutFile']) {
        try {
          if (name === 'shapeBuilder' || name === 'monumentText') MS.select(MS.doc.objects.filter((o) => (name === 'shapeBuilder' ? o.part === 'stone-die' : o.type === 'text')).slice(0, 1).map((o) => o.id));
          const dlg = MS.dialogs.open(name);
          await new Promise((r) => setTimeout(r, 50));
          const okBuilt = dlg && dlg.root && dlg.root.isConnected && dlg.root.querySelectorAll('input,select,button').length > 0;
          const extra = name === 'shapeBuilder' ? { previewPaths: (MS.canvas.preview || []).length } : name === 'insertDesign' ? { pictures: dlg.root.querySelectorAll('.picker-cell').length } : {};
          dlg.close();
          const gone = !dlg.root.isConnected && (name !== 'shapeBuilder' || MS.canvas.preview == null);
          result.dialogs[name] = { opened: !!okBuilt, closed: gone, ...extra };
          if (!okBuilt || !gone) errors.push(`dialog ${name} did not open/close cleanly`);
        } catch (e) {
          result.dialogs[name] = { opened: false, error: e.message };
          errors.push(`dialog ${name}: ${e.message}`);
        }
      }
      MS.clearSelection();
      result.tools = await smokeTools(errors);
      // undo stack sanity: the doc we loaded is editable (one undo/redo round trip leaves it unchanged)
      const before = MS.doc.serialize();
      if (MS.doc.canUndo()) { MS.doc.undo(); MS.doc.redo(); }
      if (MS.doc.serialize() !== before) errors.push('undo/redo round trip changed the job');
      result.undoRedo = 'ok';
    } catch (e) {
      errors.push(`smoke: ${e.stack || e.message}`);
    }
    await new Promise((r) => setTimeout(r, 100));
    result.ok = errors.length === 0;
    ipc.send('smoke:result', JSON.parse(JSON.stringify(result)));
  }

  // ---------- start-up ----------
  async function start() {
    let info = { smoke: /[?&]smoke=1/.test(location.search) };
    try { info = { ...info, ...(await ipc.invoke('app:info')) }; } catch (e) { /* main not answering: carry on */ }
    MS.smoke = !!info.smoke;
    MS.userData = info.userData || null;
    await MS.loadSettings();
    MS.applyLook();
    // fonts from the fonts folder (MixFont); the built-in block font is always there
    // the MonuShop fonts that ship with the program, then the shop's own fonts folder (MixFont etc.)
    try { const b = core.fonts.loadFontFolder(path.join(MS.appRoot, 'fonts')); if (b.loaded.includes('MonuShop Roman')) MS.font = 'MonuShop Roman'; } catch (e) { console.warn('bundled fonts', e); }
    try { core.fonts.loadFontFolder(MS.folders().fonts); } catch (e) { console.warn('fonts', e); }
    try { if (MS.userData) core.fonts.loadFontFolder(path.join(MS.userData, 'monufonts')); } catch (e) { console.warn('MonuFont drafts', e); }
    // the shop's default lettering font and height (Settings), when that font is on this computer
    const pz = (MS.settings && MS.settings.presets) || {};
    if (pz.letterFont && core.fonts.listFonts().includes(pz.letterFont)) MS.font = pz.letterFont;
    if (pz.letterHeight > 0) MS.capHeight = pz.letterHeight;
    core.tools.lettering.setDefaults({ font: MS.font, capHeight: MS.capHeight });
    fillFonts();
    MS.panels.renderLegend();
    MS.panels.loadGranites();
    MS.setDoc(new core.Doc());
    MS.canvas.setTool('select');
    MS.canvas.fit();
    MS.status('Ready. Start with Stone Builder (ST) to build the stone.');
    sendRecent();
    startAutosave();
    MS.on('settings', () => { MS.applyLook(); startAutosave(); MS.canvas.render(); });
    if (MS.smoke) smoke(info);
    else {
      await offerRecovery();
      ipc.send('projects:ready');
    }
  }
  start().catch((e) => { console.error(e); MS.reportError(e); if (MS.smoke) ipc.send('smoke:result', { ok: false, errors: ['start-up: ' + (e.stack || e.message)] }); });
})();


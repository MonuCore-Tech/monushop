'use strict';
// Right side: Pages tabs, Layers, Finish map legend, granite picker; and the Finish map / Granite view switch.
(function () {
  const MS = window.MS;
  const { core } = MS;
  const { el } = MS.ui;

  const pagesEl = document.getElementById('pages');
  const layersEl = document.getElementById('layers');
  const legendEl = document.getElementById('legend');
  const granitePick = document.getElementById('granite-pick');
  const graniteNote = document.getElementById('granite-note');
  const graniteView = document.getElementById('granite-view');
  const canvas = document.getElementById('canvas');
  const viewBtn = document.getElementById('pb-view');

  function renderPages() {
    const d = MS.doc; if (!d) return;
    pagesEl.innerHTML = '';
    d.pages.forEach((p, i) => pagesEl.append(el('span', {
      class: 'tab' + (i === d.pageIndex ? ' active' : ''), title: `${p.objects.length} object(s)`,
      onclick: () => { MS.sel = []; d.setPage(i); MS.canvas.marks = []; MS.status(`Page "${p.name}".`); },
    }, p.name)));
  }

  function layerTx(label, fn) { MS.run(label, () => MS.doc.transaction(label, fn)); }
  function renderLayers() {
    const d = MS.doc; if (!d) return;
    layersEl.innerHTML = '';
    for (const l of d.layers) {
      const cb = (key, title) => el('label', { title }, el('input', { type: 'checkbox', checked: l[key] !== false && (key !== 'locked' || l.locked), onchange: (e) => layerTx('Layer', () => { l[key] = e.target.checked; }) }), key === 'visible' ? 'See' : key === 'printable' ? 'Print' : 'Lock');
      layersEl.append(el('div', { class: 'layer' + (d.activeLayer === l.name ? ' active' : '') },
        el('span', { class: 'name', title: 'Click to make this the active layer (new objects go here); double-click to rename', onclick: () => { d.activeLayer = l.name; renderLayers(); MS.status(`Active layer: ${l.name}.`); }, ondblclick: async () => {
          const n = await MS.ui.prompt('Rename layer', 'New name for the layer:', l.name);
          if (!n || n === l.name) return;
          if (d.layer(n)) { MS.status('There is already a layer with that name.', true); return; }
          layerTx('Rename Layer', () => { for (const p of d.pages) for (const o of p.objects) if (o.layer === l.name) o.layer = n; if (d.activeLayer === l.name) d.activeLayer = n; l.name = n; });
        } }, l.name),
        cb('visible', 'Show or hide this layer'), cb('printable', 'Include this layer in proofs and cut files'), cb('locked', 'Lock: objects on this layer cannot be picked')));
    }
  }
  document.getElementById('layer-add').addEventListener('click', async () => {
    const d = MS.doc;
    const n = await MS.ui.prompt('Add layer', 'Name of the new layer:', `Layer ${d.layers.length + 1}`);
    if (!n) return;
    layerTx('Add Layer', () => d.addLayer(n));
  });
  document.getElementById('layer-move').addEventListener('click', () => {
    if (!MS.sel.length) { MS.status('Select something to move to the active layer.', true); return; }
    MS.run('Move to Layer', () => { core.commands.setLayer(MS.doc, MS.sel, MS.doc.activeLayer); MS.status(`Moved to layer ${MS.doc.activeLayer}.`); });
  });

  function renderLegend() {
    legendEl.innerHTML = '';
    for (const f of core.finish.FINISHES) {
      legendEl.append(el('div', { title: f.id != null ? `Click to set the selection to ${f.name} (key ${f.id})` : f.note || '', onclick: () => { if (f.id != null) MS.tools.applyFinish(f.name); } },
        el('span', { class: 'swatch', style: `background:${core.finish.grayHex(f.gray)}` }), `${f.name}\n${f.id != null ? 'ID ' + f.id : '(no ID)'} · ${f.gray}`));
    }
  }

  // ---------- granite ----------
  // The shop's own granite folder (Settings, or granites/ in the assets folder) wins. Otherwise the free online
  // library: the list is read at start-up, a granite's pictures download the first time it is picked (the first
  // one on its own), and "Get granites" downloads them all, with progress. Downloads go to <user folder>/granites.
  const getBtn = document.getElementById('granite-get');
  const bar = document.getElementById('granite-bar');
  const barBox = document.getElementById('granite-progress');
  const ipcErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const DEFAULT_GRANITE = 'georgia-grey'; // GUESS: the first granite shown on a new install
  let online = null; // { items, dir, fromCache }
  let busy = null; // what is downloading
  const fs = MS.fs, path = MS.path;
  function ownFolder() {
    const f = MS.folders().granite;
    if (MS.settings && MS.settings.graniteFolder) return f;
    if (f && fs.existsSync(f) && MS.proof().granite.loadGraniteLibrary(f).granites.length) return f;
    return null;
  }
  const downloadDir = () => path.join(MS.userData || MS.os.tmpdir(), 'granites');
  function progress(frac) { getBtn.disabled = Boolean(busy); barBox.classList.toggle('hidden', frac == null); bar.style.width = `${Math.round((frac || 0) * 100)}%`; }
  function readLocal() {
    const own = ownFolder();
    const folder = own || downloadDir();
    let lib = { granites: [] };
    try { if (fs.existsSync(folder)) lib = MS.proof().granite.loadGraniteLibrary(folder); } catch (e) { graniteNote.textContent = 'Granite library not available: ' + e.message; }
    MS.graniteMode = own ? 'own' : 'online';
    MS.granites = lib.granites;
    return { own, folder, lib };
  }
  function fillPick() {
    const want = (MS.granite && MS.granite.id) || (MS.settings && MS.settings.granite) || '';
    granitePick.innerHTML = '';
    const have = new Set(MS.granites.map((g) => g.id));
    for (const g of MS.granites) granitePick.append(el('option', { value: g.id }, `${g.name} (${g.tileInches} in tile)`));
    if (MS.graniteMode === 'online' && online) {
      for (const it of online.items) if (!have.has(it.id)) granitePick.append(el('option', { value: it.id }, `${it.name} (download ${Math.max(1, Math.round(it.bytes / 1e6))} MB)`));
      // keep the online list's order
      const order = new Map(online.items.map((it, i) => [it.id, i]));
      [...granitePick.options].sort((a, b) => (order.get(a.value) ?? 1e9) - (order.get(b.value) ?? 1e9)).forEach((o) => granitePick.append(o));
    }
    MS.granite = MS.granites.find((g) => g.id === want) || MS.granites[0] || null;
    granitePick.value = MS.granite ? MS.granite.id : want;
  }
  function noteText() {
    if (MS.graniteMode === 'own') return `${MS.granites.length} granite(s) from your own folder ${ownFolder()} (Settings). Clear it in Settings to use the online library.`;
    if (!online) return MS.granites.length ? `${MS.granites.length} granite(s) on this computer.` : 'Reading the online granite list...';
    const n = online.items.filter((it) => MS.granites.some((g) => g.id === it.id)).length;
    return `${online.items.length} granites in the free online library, ${n} on this computer${online.fromCache ? ' (offline: last list)' : ''}. Pick one to download it, or Get granites for all of them.`;
  }
  function loadGranites() {
    readLocal();
    fillPick();
    graniteNote.textContent = noteText();
    if (MS.graniteMode === 'online' && !MS.smoke) refreshOnline();
  }
  async function refreshOnline() {
    try {
      online = await MS.ipc.invoke('granites:index');
    } catch (e) {
      graniteNote.textContent = `${ipcErr(e)} ${MS.granites.length ? '' : 'Proofs use the finish map grays until then. '}Press Get granites to try again.`;
      return;
    }
    readLocal(); fillPick(); graniteNote.textContent = noteText();
    // a new install: bring in the first granite on its own so the Granite view works straight away
    if (!MS.granites.length && online.items.length && !busy) {
      const want = (MS.settings && MS.settings.granite) || DEFAULT_GRANITE;
      const it = online.items.find((x) => x.id === want) || online.items[0];
      pickGranite(it.id).catch(() => {});
    }
  }
  // Bring a granite onto this computer if it isn't yet; returns it (or null).
  async function ensureGranite(id) {
    let g = MS.granites.find((x) => x.id === id);
    if (g) return g;
    const it = online && online.items.find((x) => x.id === id);
    if (!it) return null;
    busy = it.name;
    graniteNote.textContent = `Downloading ${it.name} (${Math.max(1, Math.round(it.bytes / 1e6))} MB, each picture checked)...`;
    progress(0);
    try { await MS.ipc.invoke('granites:get', id); } catch (e) { busy = null; progress(null); graniteNote.textContent = ipcErr(e); throw e; }
    busy = null; progress(null);
    readLocal(); fillPick();
    graniteNote.textContent = noteText();
    g = MS.granites.find((x) => x.id === id) || null;
    return g;
  }
  MS.graniteFor = (id) => MS.granites.find((x) => x.id === id) || null;
  const graniteName = (id) => { const g = MS.graniteFor(id) || (online && online.items.find((x) => x.id === id)); return g ? g.name : id; };
  // The Granite list, picked by hand: with pieces selected (in the finish map), those pieces get that granite;
  // with nothing selected, the whole job goes on it (every piece's own granite is cleared). One undo step.
  async function applyGranite(id) {
    const ids = MS.view === 'granite' ? [] : MS.sel.slice();
    const g = await ensureGranite(id);
    if (!g) return;
    if (ids.length) {
      const r = MS.core.commands.setGranite(MS.doc, ids, g.id);
      const job = MS.granite ? MS.granite.name : 'the job granite';
      MS.status(`${g.name} on ${r.count} piece${r.count === 1 ? '' : 's'}; the rest stay ${job}. Press Granite view to see it. (Nothing selected = the whole job.)`);
    } else {
      MS.granite = g;
      if (MS.settings) { MS.settings.granite = g.id; MS.saveSettings(); }
      MS.doc.meta.granite = g.id;
      const r = MS.core.commands.setGranite(MS.doc, [], g.id);
      MS.status(`${g.name} on the whole job${r.cleared ? ` (${r.cleared} piece${r.cleared === 1 ? '' : 's'} with their own granite now ${g.name} too)` : ''}. Select a piece first to give it a different granite.`);
    }
    granitePick.value = g.id;
    if (MS.view === 'granite') renderGranite();
  }
  // the list shows the selected piece's granite (or the job's)
  function showPickFor() {
    const o = MS.sel.length ? MS.doc.get(MS.sel[0]) : null;
    const id = (o && o.granite) || (MS.granite && MS.granite.id);
    if (id && [...granitePick.options].some((op) => op.value === id)) granitePick.value = id;
  }
  MS.on('selection', showPickFor);
  async function pickGranite(id) {
    const g = MS.granites.find((x) => x.id === id);
    if (g) { MS.granite = g; } else {
      const it = online && online.items.find((x) => x.id === id);
      if (!it) return;
      busy = it.name;
      graniteNote.textContent = `Downloading ${it.name} (${Math.max(1, Math.round(it.bytes / 1e6))} MB, each picture checked)...`;
      progress(0);
      if (MS.view === 'granite') renderGranite();
      try { await MS.ipc.invoke('granites:get', id); } catch (e) { busy = null; progress(null); graniteNote.textContent = ipcErr(e); if (MS.view === 'granite') renderGranite(); throw e; }
      busy = null; progress(null);
      readLocal();
      MS.granite = MS.granites.find((x) => x.id === id) || MS.granite;
      fillPick();
      graniteNote.textContent = noteText();
    }
    if (MS.settings && MS.granite) { MS.settings.granite = MS.granite.id; MS.saveSettings(); }
    granitePick.value = MS.granite ? MS.granite.id : id;
    if (MS.view === 'granite') renderGranite();
  }
  MS.ipc.on('granites:progress', (e, p) => {
    if (!busy) return; // A late progress event must not overwrite the completion notice.
    if (p.files) { progress(p.done / p.total); return; }
    progress(p.total ? p.done / p.total : 0);
    graniteNote.textContent = `Downloading granites: ${p.done} of ${p.total}${p.name ? ` (${p.name})` : ''}...${p.failed ? ` ${p.failed} failed.` : ''}`;
  });
  getBtn.addEventListener('click', async () => {
    if (busy) { MS.status(`Still downloading ${busy}.`); return; }
    busy = 'the granites';
    getBtn.disabled = true;
    try {
      if (!online) { graniteNote.textContent = 'Reading the online granite list...'; online = await MS.ipc.invoke('granites:index'); }
      progress(0);
      const r = await MS.ipc.invoke('granites:getAll');
      const bad = r.failed.length;
      graniteNote.textContent = bad ? `${r.total - bad} of ${r.total} granites on this computer; ${bad} could not be downloaded: ${r.failed[0]}` : `All ${r.total} granites downloaded and checked (${downloadDir()}).`;
      if (MS.graniteMode === 'own') graniteNote.textContent += ' Your own granite folder (Settings) is still the one in use.';
      MS.status(bad ? `Get granites: ${bad} failed (see the Granite panel).` : `Get granites: all ${r.total} granites ready.`, bad > 0);
    } catch (e) {
      graniteNote.textContent = `${ipcErr(e)} Press Get granites to try again.`;
    } finally {
      busy = null; getBtn.disabled = false; progress(null);
      if (MS.graniteMode === 'online') { const note = graniteNote.textContent; readLocal(); fillPick(); graniteNote.textContent = note; if (MS.view === 'granite') renderGranite(); }
    }
  });
  granitePick.addEventListener('change', () => { applyGranite(granitePick.value).catch(() => { if (MS.view === 'granite') renderGranite(); }); });

  const pitchSides = document.getElementById('pitch-sides');
  pitchSides.addEventListener('change', () => {
    MS.setView('granite');
  });
  MS.on('doc', () => { pitchSides.checked = !!MS.doc?.meta?.rockPitchSides; });
  function renderGranite() {
    graniteView.innerHTML = '';
    if (!MS.granite) {
      graniteView.append(el('div', { class: 'msg' }, busy ? `Downloading ${busy} - the granite view draws as soon as the pictures are here.`
        : 'No granite on this computer yet. Press "Get granites" in the Granite panel (free online library), or pick your own granite folder in Settings. Switch back with "Finish map".'));
      return;
    }
    try {
      const missing = [...new Set(MS.doc.objects.map((o) => o.granite).filter((id) => id && !MS.graniteFor(id)))];
      if (missing.length && online && !busy) {
        (async () => { for (const id of missing) { try { await ensureGranite(id); } catch (e) { /* noted in the panel */ } } if (MS.view === 'granite') renderGranite(); })();
      }
      const svgText = MS.proof().svg.renderSvg(MS.doc, { rockPitchSides: pitchSides.checked, view: 'granite', granite: MS.granite, graniteFor: MS.graniteFor, title: MS.doc.meta.title });
      const holder = document.createElement('div');
      holder.innerHTML = svgText.replace(/^<\?xml[^>]*>\s*/, '');
      const s = holder.querySelector('svg');
      if (s) { s.removeAttribute('width'); s.removeAttribute('height'); s.style.width = '96%'; s.style.height = '96%'; graniteView.append(s); }
    } catch (e) {
      graniteView.append(el('div', { class: 'msg' }, 'Could not draw the granite view: ' + e.message));
    }
  }
  MS.setView = (v) => {
    MS.view = v;
    const g = v === 'granite';
    graniteView.classList.toggle('hidden', !g);
    canvas.classList.toggle('hidden', g);
    viewBtn.textContent = g ? 'Finish map' : 'Granite view';
    if (g) { renderGranite(); MS.status('Granite view (read-only proof). Switch back with "Finish map" to edit.'); } else { MS.canvas.render(); MS.status('Finish map view.'); }
  };
  viewBtn.addEventListener('click', () => MS.setView(MS.view === 'granite' ? 'finish' : 'granite'));

  MS.on('change', () => { renderPages(); renderLayers(); if (MS.view === 'granite') renderGranite(); });
  MS.on('doc', () => { renderPages(); renderLayers(); });
  MS.on('settings', () => loadGranites());
  MS.panels = { renderPages, renderLayers, renderLegend, loadGranites, renderGranite };
})();

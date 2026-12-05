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
        el('span', { class: 'swatch', style: `background:${core.finish.grayHex(f.gray)}` }), `${f.name}  ${f.id != null ? 'ID ' + f.id : '(no ID)'}  gray ${f.gray}`));
    }
  }

  // ---------- granite ----------
  function loadGranites() {
    MS.granites = [];
    granitePick.innerHTML = '';
    const folder = MS.folders().granite;
    try {
      const lib = MS.proof().granite.loadGraniteLibrary(folder);
      MS.granites = lib.granites;
      graniteNote.textContent = lib.granites.length ? `${lib.granites.length} granite(s) from ${folder}` : `No granites found (${folder || 'no folder set'}). Proofs use the finish map grays.`;
    } catch (e) {
      graniteNote.textContent = 'Granite library not available: ' + e.message;
    }
    for (const g of MS.granites) granitePick.append(el('option', { value: g.id }, `${g.name} (${g.tileInches} in tile)`));
    MS.granite = MS.granites[0] || null;
  }
  granitePick.addEventListener('change', () => { MS.granite = MS.granites.find((g) => g.id === granitePick.value) || null; if (MS.view === 'granite') renderGranite(); });

  function renderGranite() {
    graniteView.innerHTML = '';
    if (!MS.granite) {
      graniteView.append(el('div', { class: 'msg' }, 'No granite library found. Pick a granite folder in Settings (each granite: a folder with granite.json and one seamless image per finish). Showing nothing until then - switch back with "Finish map".'));
      return;
    }
    try {
      const svgText = MS.proof().svg.renderSvg(MS.doc, { view: 'granite', granite: MS.granite, title: MS.doc.meta.title });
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

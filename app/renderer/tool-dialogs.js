'use strict';
// The tool dialogs: Stone Builder, Panel Maker, Lettering, Art Library, Vases,
// Photo Seat, Corner Bevel, Frosted Connector, Cut File / Send to Cutter, Settings, About.
(function () {
  const MS = window.MS;
  const { core, path, fs } = MS;
  const { el, modal, num, check, select, grid } = MS.ui;
  const G = core.geom;
  const S = core.stone;
  const T = core.tools;
  const reg = MS.dialogs.register;

  const fileUrl = (p) => require('url').pathToFileURL(p).href;
  const selectedShape = () => {
    // the biggest closed shape in the selection (a panel group gives its outer ring)
    let best = null, bestA = -1;
    for (const id of MS.sel) {
      const o = MS.doc.get(id);
      if (!o || o.type !== 'shape' || !G.isClosed(o.path)) continue;
      const b = G.bbox(o.path); const a = b ? b.w * b.h : 0;
      if (a > bestA) { best = o; bestA = a; }
    }
    return best;
  };
  function readArtFile(file) {
    const buf = fs.readFileSync(file);
    const text = /\.ai$/i.test(file) ? buf : buf.toString('utf8');
    return T.art.loadArt(file, text);
  }

  // ===================== Stone Builder =====================
  reg('shapeBuilder', () => {
    const doc = MS.doc;
    // what OK does: replace the picked stone, build the first one, or (stones drawn, none picked) ask first
    const open = T.shapeBuilder.openState(doc, MS.sel, MS.settings.shapeBuilder || {});
    const target = open.stoneId;
    const pickedStone = open.mode === 'replace';
    let r = { ...open.recipe };
    const f = {};
    const styleRadios = S.STYLES.map((s) => {
      const rb = el('input', { type: 'radio', name: 'sb-style', value: s, checked: r.style === s });
      rb.addEventListener('change', () => {
        if (!rb.checked) return;
        const cur = read();
        const nr = S.pickStyle(cur, s);
        f.dropL.set(nr.dropL); f.dropR.set(nr.dropR); f.dropLock.checked = nr.dropLock;
        update();
      });
      return el('label', { style: 'margin-right:10px' }, rb, ' ', s.replace(' Top', ''));
    });
    for (const k of ['dieLength', 'dieHeight', 'dropL', 'dropR', 'taperL', 'taperR', 'topOffset', 'shoulderSize', 'baseLength', 'baseHeight', 'baseMargin', 'vaseLength', 'vaseHeight']) f[k] = num(r[k]);
    f.dropLock = check(r.dropLock !== false, { title: 'Keep left and right drops the same' });
    f.taperLock = check(r.taperLock !== false && r.taperL === r.taperR, { title: 'Keep left and right tapers the same' });
    f.shoulder = select(S.SHOULDERS, r.shoulder);
    f.faces = check(r.faces);
    f.includeBase = check(r.includeBase);
    f.addVases = check(r.addVases);
    f.applyFills = check(r.applyFills !== false);
    // base lengths go in 6 in steps: Up / Down on Base length steps 6 in
    f.baseLength.title = 'Up / Down arrows step 6 in (the shop\'s base lengths)';
    f.baseLength.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const v = f.baseLength.get(); const st = S.BASE_STEP;
      const nv = e.key === 'ArrowUp' ? Math.floor((Number.isFinite(v) ? v : 0) / st + 1e-9) * st + st : Math.max(st, Math.ceil((Number.isFinite(v) ? v : 0) / st - 1e-9) * st - st);
      f.baseLength.set(nv); update();
    });
    const summary = el('div', { class: 'msgline' });

    function read() {
      const out = { ...r };
      out.style = (styleRadios.map((l) => l.querySelector('input')).find((i) => i.checked) || {}).value || 'Serp Top';
      for (const k of ['dieLength', 'dieHeight', 'dropL', 'dropR', 'taperL', 'taperR', 'topOffset', 'shoulderSize', 'baseLength', 'baseHeight', 'baseMargin', 'vaseLength', 'vaseHeight']) {
        const v = f[k].get();
        out[k] = Number.isFinite(v) ? v : (['topOffset', 'taperL', 'taperR', 'baseMargin'].includes(k) && f[k].value.trim() === '' ? 0 : NaN);
      }
      out.dropLock = f.dropLock.checked; out.taperLock = f.taperLock.checked;
      out.shoulder = f.shoulder.value; out.faces = f.faces.checked; out.includeBase = f.includeBase.checked;
      out.addVases = f.addVases.checked; out.applyFills = f.applyFills.checked;
      return out;
    }
    function update() {
      const rec = read();
      const bad = Object.entries(rec).find(([, v]) => typeof v === 'number' && !Number.isFinite(v));
      if (bad) { summary.textContent = `"${bad[0]}" needs a number in inches (fractions like 1 1/2 are fine).`; summary.classList.add('err'); MS.canvas.preview = null; MS.canvas.drawOverlay(); return null; }
      let prob = null;
      try { prob = S.problem(rec); } catch (e) { prob = e.message; }
      if (prob) { summary.textContent = prob; summary.classList.add('err'); MS.canvas.preview = null; MS.canvas.drawOverlay(); return null; }
      summary.classList.remove('err');
      const sug = S.suggestBaseLength(rec);
      summary.textContent = S.summary(rec) + (rec.includeBase !== false && sug > rec.baseLength ? ` The vases are crowded: a ${MS.fmt(sug)} in base gives them room.` : '');
      try {
        const geo = S.buildStoneGeometry(rec);
        let dx = 0;
        const old = target ? doc.die(target) : null;
        if (old) dx = G.bbox(old.path).cx - G.bbox(geo.die.path).cx;
        MS.canvas.preview = [...geo.parts, ...geo.faces].map((p) => G.translate(p.path, dx, 0));
      } catch (e) { MS.canvas.preview = null; summary.textContent = e.message; summary.classList.add('err'); }
      MS.canvas.drawOverlay();
      return rec;
    }
    // locks
    f.dropL.addEventListener('input', () => { if (f.dropLock.checked) f.dropR.value = f.dropL.value; });
    f.dropR.addEventListener('input', () => { if (f.dropLock.checked) f.dropL.value = f.dropR.value; });
    f.taperL.addEventListener('input', () => { if (f.taperLock.checked) f.taperR.value = f.taperL.value; });
    f.taperR.addEventListener('input', () => { if (f.taperLock.checked) f.taperL.value = f.taperR.value; });

    const body = el('div', {},
      el('fieldset', {}, el('legend', {}, 'Top style'), styleRadios),
      el('fieldset', {}, el('legend', {}, 'Die (inches; fractions like 1 1/2 are fine)'), grid([
        ['Die length', f.dieLength, 'Die height', f.dieHeight],
        ['Top drop L', f.dropL, 'Top drop R', f.dropR],
        ['Lock drops', f.dropLock, 'Top offset', f.topOffset],
        ['Side taper L', f.taperL, 'Side taper R', f.taperR],
        ['Lock tapers', f.taperLock, null, null],
      ])),
      el('fieldset', {}, el('legend', {}, 'Shoulders'), grid([
        ['Shoulders', f.shoulder, 'Size', f.shoulderSize],
        ['Shoulder faces', f.faces, null, null],
      ])),
      el('fieldset', {}, el('legend', {}, 'Base and vases'), grid([
        ['Include base', f.includeBase, 'Base margin', f.baseMargin],
        ['Base length', f.baseLength, 'Base height', f.baseHeight],
        ['Add vases', f.addVases, null, null],
        ['Vase length', f.vaseLength, 'Vase height', f.vaseHeight],
        ['Apply fills', f.applyFills, null, null],
      ])),
      el('div', { class: 'note' }, target && pickedStone ? `Editing stone ${target}${r.handEdited ? ' (resized by hand: the measured die size is shown)' : ''}. OK replaces it; "Add as new stone" keeps it and builds another.` : target ? `No stone is picked: OK will ask whether to replace stone ${target} or add a new stone.` : 'OK builds the first stone (die bottom at 0, centred).'),
      summary);
    body.addEventListener('input', () => update());
    body.addEventListener('change', () => update());

    const build = (mode) => {
      const rec = update();
      if (!rec) throw new Error(summary.textContent);
      const res = T.shapeBuilder.buildStone(doc, rec, mode === 'new' ? { mode: 'new' } : { mode: 'replace', stoneId: target, selectedIds: MS.sel });
      MS.select([res.dieId]);
      MS.status(`Stone Builder: stone ${res.stoneId} built. ${S.summary(rec)}${res.warnings && res.warnings.length ? ' ' + res.warnings.join(' ') : ''}`);
    };
    const dlg = modal({
      title: 'Stone Builder', name: 'shapeBuilder', width: 560,
      body,
      buttons: [
        { label: 'Save Settings', title: 'Remember these numbers, style, shoulders and checkboxes for next time', close: false, onClick: (d) => { const rec = read(); MS.settings.shapeBuilder = rec; MS.saveSettings(); d.msg('Settings saved.'); } },
        { label: 'Cancel', title: 'Close without changing anything' },
        { label: 'Add as new stone', title: 'Keep the stones already drawn and build another one 6 in to the right', onClick: () => build('new') },
        { label: 'OK', primary: true, onClick: () => {
          if (open.mode !== 'ask') { build(open.mode === 'new' ? 'new' : 'replace'); return; }
          // stones are drawn but none is picked: never write over one without asking
          if (!update()) throw new Error(summary.textContent);
          modal({ title: 'Stone Builder', name: 'sbAsk', body: el('div', { class: 'note' }, `No stone is picked. Replace stone ${target} with these settings, or add a new stone?`),
            buttons: [{ label: 'Cancel' }, { label: 'Add new stone', onClick: () => { build('new'); dlg.close && dlg.close(); } }, { label: `Replace stone ${target}`, primary: true, onClick: () => { build('replace'); dlg.close && dlg.close(); } }] });
          return false;
        } },
      ],
      onClose: () => { MS.canvas.preview = null; MS.canvas.drawOverlay(); },
    });
    update();
    return dlg;
  });

  // ===================== Panel Maker (docker) =====================
  reg('panels', () => {
    const P = T.panels;
    const pr = MS.presets();
    const D = { ...P.PANEL_DEFAULTS, hardLine: pr.hardLine, frostLine: pr.frostLine, barLine: pr.barLine, radius: pr.scallopRadius, textSpacing: pr.textSpacing, ...(MS.settings.panels || {}) };
    const f = {
      style: select(P.STYLES, D.style), shape: select(core.panelShapes.PANEL_SHAPES, D.shape),
      offset: num(D.offset), hardLine: num(D.hardLine), frostLine: num(D.frostLine), barLine: num(D.barLine),
      radius: num(D.radius), scallop: check(D.scallop), textSpacing: num(D.textSpacing),
      rounded: check(D.rounded, { title: 'Rounded (outward) corners on a Rectangle panel' }), roundRadius: num(D.roundRadius != null ? D.roundRadius : (pr.roundRadius || 1)),
      panelSpacing: el('input', { type: 'text', class: 'num', value: D.panelSpacing === 'auto' ? 'auto' : MS.fmt(D.panelSpacing, 4), title: '"auto" = the text spacing' }),
      endSpacing: el('input', { type: 'text', class: 'num', value: D.endSpacing === 'auto' ? 'auto' : MS.fmt(D.endSpacing, 4), title: '"auto" = the letter height' }),
      fixedWidth: num(D.fixedWidth, { title: '0 = off' }), toInside: check(D.toInside),
      filled: check(D.filled), recreate: check(D.recreate !== false), openBottom: check(D.openBottom),
      groupText: check(D.groupText, { title: 'Off: the lettering stays its own object (pick, nudge and space lines on their own). On: panel and lettering move as one group.' }),
      lineGap: num(pr.spaceVertical), sideGap: num(pr.spaceHorizontal),
    };
    const auto = (inp) => { const t = inp.value.trim().toLowerCase(); if (!t || t === 'auto') return 'auto'; const v = MS.parseIn(t); if (!Number.isFinite(v)) throw new Error('Spacing must be a number or "auto".'); return v; };
    const need = (inp, name) => { const v = inp.get(); if (!Number.isFinite(v)) throw new Error(`${name} needs a number in inches.`); return v; };
    const read = () => ({
      style: f.style.value, shape: f.shape.value, offset: need(f.offset, 'Offset'), hardLine: need(f.hardLine, 'Hard line'),
      frostLine: need(f.frostLine, 'Frost line'), barLine: need(f.barLine, 'Bar line'), radius: need(f.radius, 'Scallop radius'),
      scallop: f.scallop.checked, textSpacing: need(f.textSpacing, 'Text spacing'), panelSpacing: auto(f.panelSpacing), endSpacing: auto(f.endSpacing),
      fixedWidth: need(f.fixedWidth, 'Fixed width'), toInside: f.toInside.checked, filled: f.filled.checked, recreate: f.recreate.checked, openBottom: f.openBottom.checked, groupText: f.groupText.checked, rounded: f.rounded.checked, roundRadius: need(f.roundRadius, 'Corner radius'),
    });
    const body = el('div', {},
      grid([
        ['Style', f.style, null, null], ['Shape', f.shape, null, null],
        ['Offset', f.offset, 'Hard line', f.hardLine], ['Frost line', f.frostLine, 'Bar line', f.barLine],
        ['Scallop radius', f.radius, 'Scallop Corners', f.scallop],
        ['Text spacing', f.textSpacing, 'Panel spacing', f.panelSpacing], ['End spacing', f.endSpacing, null, null],
        ['Fixed width', f.fixedWidth, 'To Inside', f.toInside],
        ['Filled Panel', f.filled, 'ReCreate Panel', f.recreate], ['Open Bottom', f.openBottom, 'Group panel and text', f.groupText], ['Rounded corners', f.rounded, 'Corner radius', f.roundRadius],
      ]),
      el('div', { class: 'note', style: 'margin-top:6px' }, 'Select the lettering (or a panel to rebuild it), then Build Panel. With a die or any closed shape picked, the panel follows its outline (Offset: negative = inside). For the shop die panel in one step, use Die Panel (DP).'),
      el('fieldset', {}, el('legend', {}, 'Spacing'), grid([['Line gap', f.lineGap, 'Side gap', f.sideGap]])));
    const dlg = modal({
      title: 'Panel Maker', name: 'panels', docker: true, body,
      buttons: [
        { label: 'Build Panel', primary: true, close: false, onClick: (d) => { const o = read(); const res = T.panels.buildPanel(MS.doc, MS.sel, o); MS.select(res.panels.flatMap((p) => p.selectIds)); MS.settings.panels = o; d.msg(res.message); MS.status(res.message); } },
        { label: 'Space Lines', title: 'Stack the selected lines top to bottom with the line gap', close: false, onClick: (d) => { const g = need(f.lineGap, 'Line gap'); const n = T.panels.spaceLines(MS.doc, MS.sel, g); const m = `Space Lines: ${n} line(s) stacked ${MS.fmt(g)} in apart.`; d.msg(m); MS.status(m); } },
        { label: 'Space Across', title: 'Line the selection up left to right with the side gap; the leftmost stays put', close: false, onClick: (d) => { const g = need(f.sideGap, 'Side gap'); const n = T.panels.spaceAcross(MS.doc, MS.sel, g); const m = `Space Across: ${n} piece(s), ${MS.fmt(g)} in gaps.`; d.msg(m); MS.status(m); } },
        { label: 'Close' },
      ],
    });
    return dlg;
  });

  // ===================== Lettering (docker) =====================
  reg('monumentText', () => {
    const L = T.lettering;
    const fonts = core.fonts.listFonts();
    const height = el('input', { type: 'text', class: 'num', value: MS.fmt(MS.capHeight), list: 'mt-heights' });
    const heights = el('datalist', { id: 'mt-heights' }, ['1', '1.25', '1.5', '2', '2.5', '3'].map((h) => el('option', { value: h })));
    const ref = el('input', { type: 'text', class: 'num', value: 'H', title: 'The capital that must measure exactly the letter height' });
    const style = select([['vcut', 'V-Cut'], ['frost', 'Frost'], ['polish', 'Polish']], 'vcut');
    const outline = check(false);
    const width = num(MS.presets().outlineBand || L.OUTLINE_BAND);
    const font = select(fonts, MS.font);
    const datesStep = MS.presets().datesSmaller != null ? MS.presets().datesSmaller : 0.25;
    const smaller = check(datesStep > 0, { title: 'In a block of several lines, lines 2 on (the dates) are this much smaller than line 1 (the name)' });
    const smallerBy = num(datesStep > 0 ? datesStep : 0.25);
    const edit = el('textarea', { rows: 2, style: 'width:100%', placeholder: 'Select a line of lettering to retype it' });
    const list = el('div', { class: 'qe-list' });
    let editId = null;
    const texts = () => MS.sel.map((id) => MS.doc.get(id)).filter((o) => o && o.type === 'text');
    function refresh() {
      if (dlg && dlg.closed) return;
      const items = L.quickEditList(MS.doc);
      list.innerHTML = '';
      for (const it of items) {
        list.append(el('div', { class: MS.sel.includes(it.id) ? 'sel' : '', title: `${it.font}, ${MS.fmt(it.capHeight)} in, ${it.style}`, onclick: () => { MS.select([it.id]); } }, `${it.text}  (${MS.fmt(it.capHeight, 2)} in)`));
      }
      if (!items.length) list.append(el('div', { class: 'note' }, 'No lettering on this page yet. Use the Text tool (T) and click on the stone.'));
      const t = texts()[0];
      if (t && t.id !== editId) { editId = t.id; edit.value = t.text; if (t.font && fonts.includes(t.font)) font.value = t.font; style.value = (t.style || 'vcut').replace('-outline', '').replace('engaged', 'polish'); outline.checked = t.outline > 0; if (t.outline > 0) width.set(t.outline); }
      if (!t) editId = null;
    }
    const body = el('div', {},
      el('fieldset', {}, el('legend', {}, 'Letter height (true capital height)'),
        el('div', { class: 'row' }, 'Height', height, heights, 'Reference letter', ref),
        el('div', { class: 'row' }, el('label', {}, smaller, ' Lines after the first smaller by'), smallerBy, 'in')),
      el('fieldset', {}, el('legend', {}, 'Letter style'),
        el('div', { class: 'row' }, style, el('label', {}, outline, ' Outline'), 'width', width)),
      el('fieldset', {}, el('legend', {}, 'Font'), font),
      el('fieldset', {}, el('legend', {}, 'Selected lettering'), edit,
        el('div', { class: 'row' }, el('button', { onclick: () => MS.run('Retype', () => { if (editId == null) throw new Error('Select a line of lettering first.'); L.retype(MS.doc, editId, edit.value); MS.status('Lettering retyped.'); }) }, 'Retype'))),
      el('fieldset', {}, el('legend', {}, 'Quick Edit - every text on the page'), list));
    let dlg = null;
    dlg = modal({
      title: 'Lettering', name: 'monumentText', docker: true, body,
      buttons: [
        { label: 'Apply height', primary: true, close: false, onClick: (d) => { const h = MS.parseIn(height.value); if (!(h > 0)) throw new Error('Type a letter height in inches.'); MS.capHeight = h; const ids = texts().map((t) => t.id); if (!ids.length) { d.msg(`New lettering will be ${MS.fmt(h)} in.`); return; } const sb = smaller.checked ? smallerBy.get() : 0; const r = L.setLetterHeight(MS.doc, ids, h, (ref.value || 'H').trim()[0] || 'H', sb > 0 ? { smallerBelow: sb } : {}); const multi = texts().some((t) => String(t.text).includes('\n')); const m = `Letter height: ${r.count} line(s), "${ref.value || 'H'}" measures ${MS.fmt(r.measured)} in${sb > 0 && multi ? `; lines after the first ${MS.fmt(h - sb)} in` : ''}.`; d.msg(m); MS.status(m); } },
        { label: 'Apply style', close: false, onClick: (d) => { const w = outline.checked ? width.get() : 0; if (outline.checked && !(w > 0)) throw new Error('Type the outline width.'); const n = L.setLetterStyle(MS.doc, MS.sel, style.value, w); const m = `Letter style ${style.selectedOptions[0].textContent}${w ? ` with ${MS.fmt(w)} in outline` : ''} on ${n} piece(s).`; d.msg(m); MS.status(m); } },
        { label: 'Apply font', close: false, onClick: (d) => { MS.font = font.value; MS.rememberFont && MS.rememberFont(font.value); const ts = texts(); if (!ts.length) { d.msg(`New lettering will use ${font.value}.`); return; } L.setFont(MS.doc, ts.map((t) => t.id), font.value); d.msg(`Font ${font.value} on ${ts.length} line(s); capital height kept.`); } },
        { label: 'Close' },
      ],
    });
    MS.on('selection', refresh);
    MS.on('change', refresh);
    refresh();
    return dlg;
  });

  // ===================== Art Library =====================
  let libCache = null;
  function libraryIndex(force) {
    const folder = MS.folders().library;
    if (!force && libCache && libCache.folder === folder) return libCache.index;
    const index = core.library.buildIndex(new core.library.LocalFolderSource(folder));
    libCache = { folder, index };
    return index;
  }
  function artThumb(file) {
    try {
      const imp = readArtFile(file);
      const b = G.unionBox(imp.shapes.map((s) => G.bbox(s.path)));
      if (!b) return null;
      const d = imp.shapes.map((s) => `<path d="${G.toSvgD(s.path, true)}" fill="${MS.esc(s.fill || 'none')}" fill-rule="evenodd" stroke="${s.fill ? 'none' : '#000'}" stroke-width="${Math.max(b.w, b.h) / 150}"/>`).join('');
      const w = document.createElement('div');
      w.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0} ${-b.y1} ${b.w} ${b.h}" width="130" height="120">${d}</svg>`;
      return w.firstChild;
    } catch (e) { return null; }
  }
  function insertFromFile(file, name, setFinishes) {
    const imp = readArtFile(file);
    if (!imp.shapes || !imp.shapes.length) throw new Error(`Nothing drawable in ${path.basename(file)}. ${(imp.warnings || []).join(' ')}`);
    const target = selectedShape();
    const res = T.art.insertDesign(MS.doc, imp.shapes, {
      targetId: target ? target.id : undefined, setFinishes, name: name || path.basename(file).replace(/\.[^.]+$/, ''), file,
      center: target ? undefined : MS.canvas.viewCenter(),
    });
    MS.select(res.ids);
    const msg = `Design "${name || path.basename(file)}" inserted: ${res.ids.length} piece(s)${target ? `, sized to 85% of the selected shape (scale ${MS.fmt(res.scale)})` : ' at full size'}${setFinishes ? ', finishes set (black = blast line, rest Frost)' : ''}.${imp.warnings && imp.warnings.length ? ' Note: ' + imp.warnings.join(' ') : ''}`;
    MS.status(msg);
    return msg;
  }
  MS.insertFromFile = insertFromFile;

  reg('insertDesign', () => {
    const idS = MS.settings.insertDesign || { setFinishes: true, lastSearch: '' };
    const q = el('input', { type: 'text', value: idS.lastSearch || '', placeholder: 'Design number, name or subject (e.g. 6525, rose, dogwood)', style: 'width:340px' });
    const setF = check(idS.setFinishes !== false);
    const gridEl = el('div', { class: 'picker-grid' });
    const info = el('div', { class: 'note' });
    const pager = el('span', {});
    let results = [], pageNo = 1;
    let dlg = null;
    // ---- online (free MonuClip collection): catalog read once per opening, designs fetched one at a time
    let mode = 'local';
    let online = null; // { items, fromCache, updated }
    let newIds = new Set();
    const tabLocal = el('button', { class: 'primary', onclick: () => setMode('local') }, 'On this computer');
    const tabOnline = el('button', { onclick: () => setMode('online') }, 'Online (free MonuClip art)');
    const newOnly = el('label', { class: 'note hidden' }, el('input', { type: 'checkbox', onchange: () => find() }), ' only new art');
    // browse by folder (subject) as well as by search words
    const folderSel = el('select', { title: 'Show one folder (subject) of the collection', onchange: () => find() });
    const fillFolders = (items) => {
      const cur = folderSel.value;
      folderSel.innerHTML = '';
      folderSel.append(el('option', { value: '' }, `All folders (${items.length})`));
      for (const f of core.library.folders(items)) folderSel.append(el('option', { value: f.name, selected: f.name === cur }, `${f.name} (${f.count})`));
    };
    function downloadFolder() {
      const lib = MS.folders().library;
      if (lib && fs.existsSync(lib)) return lib;
      return path.join(MS.os.homedir(), 'MonuShop Assets', 'monuclip-svg');
    }
    async function setMode(m) {
      if (mode !== m) folderSel.value = '';
      mode = m;
      tabLocal.className = m === 'local' ? 'primary' : '';
      tabOnline.className = m === 'online' ? 'primary' : '';
      newOnly.classList.toggle('hidden', m !== 'online');
      if (m === 'online' && !online) {
        info.textContent = 'Reading the online art list...'; gridEl.innerHTML = '';
        try {
          const r = await MS.ipc.invoke('art:catalog');
          online = { items: (r.catalog && r.catalog.items) || [], fromCache: r.fromCache, updated: r.catalog && r.catalog.updated };
          const seen = new Set(MS.settings.onlineArtSeen || []);
          newIds = new Set(seen.size ? online.items.filter((it) => !seen.has(it.id)).map((it) => it.id) : []);
          MS.settings.onlineArtSeen = online.items.map((it) => it.id); MS.saveSettings();
        } catch (e) { info.textContent = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); return; }
      }
      find();
    }
    function showOnline() {
      gridEl.innerHTML = '';
      const pg = core.library.page(results, pageNo, 12);
      pageNo = pg.page;
      const lib = downloadFolder();
      info.textContent = `${results.length} of ${online.items.length} free designs${newIds.size ? ` (${newIds.size} new since your last look)` : ''}${online.fromCache ? ' - offline, showing the last list' : ''}. Click one to download just that design and bring it in. Free to use (CC0).`;
      pager.textContent = ` Page ${pg.page} of ${pg.pages} `;
      for (const it of pg.items) {
        const img = el('img', { alt: it.name, style: 'max-width:136px;max-height:128px' });
        MS.ipc.invoke('art:thumb', it).then((f) => { if (f) img.src = fileUrl(f); }).catch(() => { img.replaceWith(el('div', { style: 'font-size:14px' }, it.name)); });
        const have = fs.existsSync(path.join(lib, 'online', String(it.folder || it.category).replace(/[^\w -]+/g, '').trim() || 'Other', `${it.id}.svg`));
        gridEl.append(el('div', {
          class: 'picker-cell', title: `${it.category} / ${it.name}${have ? ' (already on this computer)' : ''}`,
          onclick: async () => {
            try {
              dlg.msg(`Downloading ${it.id}...`);
              const file = await MS.ipc.invoke('art:get', lib, it);
              if (!MS.settings.libraryFolder && !(MS.folders().library && fs.existsSync(MS.folders().library))) { MS.settings.libraryFolder = lib; }
              libraryIndex(true);
              const m = insertFromFile(file, it.name, setF.checked);
              MS.settings.insertDesign = { setFinishes: setF.checked, lastSearch: q.value }; MS.saveSettings();
              dlg.msg(m); dlg.close();
            } catch (e) { dlg.msg(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); }
          },
        }, img, el('div', {}, `${newIds.has(it.id) ? 'NEW ' : ''}${have ? '✓ ' : ''}${it.id} ${it.name}`)));
      }
    }
    function show() {
      if (mode === 'online') { if (online) showOnline(); return; }
      gridEl.innerHTML = '';
      const index = libraryIndex();
      const folder = MS.folders().library;
      if (index.missing || !index.items.length) {
        info.textContent = index.missing ? `The design library folder was not found (${folder || 'none set'}). Pick the folder that holds the MonuClip SVGs with "Library folder...".`
          : `The library folder (${folder}) has no SVG or DXF designs in it. Pick another with "Library folder...".`;
        pager.textContent = '';
        return;
      }
      const pg = core.library.page(results, pageNo, 12);
      pageNo = pg.page;
      info.textContent = `${results.length} design(s) found in ${index.items.length}. Click a picture to bring it in${selectedShape() ? ' (fitted to 85% of the selected shape)' : ''}.`;
      pager.textContent = ` Page ${pg.page} of ${pg.pages} `;
      for (const it of pg.items) {
        let pic = null;
        if (it.preview && fs.existsSync(it.preview)) pic = el('img', { src: fileUrl(it.preview), alt: it.name, loading: 'lazy' });
        else pic = artThumb(it.file) || el('div', { style: 'font-size:14px' }, it.name);
        gridEl.append(el('div', {
          class: 'picker-cell', title: `${it.subject ? it.subject + ' / ' : ''}${it.name} (${it.format})`,
          onclick: () => { try { const m = insertFromFile(it.file, it.name, setF.checked); MS.settings.insertDesign = { setFinishes: setF.checked, lastSearch: q.value }; MS.saveSettings(); dlg.msg(m); dlg.close(); } catch (e) { dlg.msg(e.message, true); } },
        }, pic, el('div', {}, `${it.number ? it.number + ' ' : ''}${it.name}`)));
      }
    }
    function find() {
      if (mode === 'online') {
        if (!online) return;
        const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
        const onlyNew = newOnly.querySelector('input').checked;
        if (folderSel.dataset.mode !== 'online') { fillFolders(online.items); folderSel.dataset.mode = 'online'; }
        results = core.library.inFolder(online.items, folderSel.value).filter((it) => (!onlyNew || newIds.has(it.id)) && words.every((w) => `${it.id} ${it.name} ${it.category} ${(it.tags || []).join(' ')}`.toLowerCase().includes(w)));
        pageNo = 1; show(); return;
      }
      const index = libraryIndex();
      if (folderSel.dataset.mode !== 'local') { fillFolders(index.items || []); folderSel.dataset.mode = 'local'; }
      results = core.library.inFolder(core.library.search(index, q.value), folderSel.value); pageNo = 1; show();
    }
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    const body = el('div', {},
      el('div', { class: 'row' }, tabLocal, tabOnline, folderSel, newOnly),
      el('div', { class: 'row' }, q, el('button', { class: 'primary', onclick: find }, 'Find'),
        el('button', { onclick: () => { pageNo--; show(); } }, 'Prev'), pager, el('button', { onclick: () => { pageNo++; show(); } }, 'Next')),
      el('div', { class: 'row' }, el('label', {}, setF, ' Set finishes (black = blast line, rest Frost)')),
      info, gridEl);
    dlg = modal({
      title: 'Art Library', name: 'insertDesign', body,
      buttons: [
        { label: 'Browse file...', title: 'Bring in a single SVG, DXF or AI file', close: false, onClick: async (d) => {
          const files = await MS.openDialog({ title: 'Insert a design', properties: ['openFile'], filters: [{ name: 'Designs', extensions: ['svg', 'dxf', 'ai'] }] });
          if (!files.length) return false;
          d.msg(insertFromFile(files[0], null, setF.checked)); d.close(); return false;
        } },
        { label: 'Library folder...', title: 'Choose the folder that holds the design library (saved in settings)', close: false, onClick: async () => {
          const dirs = await MS.openDialog({ title: 'Design library folder', properties: ['openDirectory'] });
          if (!dirs.length) return false;
          MS.settings.libraryFolder = dirs[0]; MS.saveSettings(); libraryIndex(true); find(); return false;
        } },
        { label: 'Close' },
      ],
    });
    // no design folder on this computer: open on the free online art
    let startOnline = false;
    try { const ix = libraryIndex(); startOnline = !!(ix.missing || !ix.items.length); } catch (e) { startOnline = true; }
    if (startOnline) setMode('online').catch((e) => dlg.msg(e.message, true));
    else { try { find(); } catch (e) { dlg.msg(e.message, true); } }
    return dlg;
  });

  // ===================== Text Blocks =====================
  reg('textBlocks', () => {
    const TB = T.textBlocks;
    const pz = MS.presets();
    const die = TB.targetDie(MS.doc, MS.sel);
    const fam = pz.familyHeight || TB.SHOP.familyHeight, nm = pz.letterHeight || MS.capHeight, dt = nm - (pz.datesSmaller != null ? pz.datesSmaller : TB.SHOP.datesSmaller);
    let dlg = null;
    const rows = TB.BLOCKS.map((b) => el('div', { class: 'row' },
      el('button', { class: 'primary', style: 'width:120px', onclick: () => { MS.tools.textBlock(b); dlg.close(); } }, b),
      el('span', { class: 'note' }, TB.DESCRIBE[b])));
    dlg = modal({
      title: 'Text Blocks', name: 'textBlocks', width: 520,
      body: el('div', {},
        el('div', { class: 'note' }, `${MS.font}: family name ${MS.fmt(fam)} in, first name ${MS.fmt(nm)} in, dates ${MS.fmt(dt)} in (Settings > shop presets). ${die ? `Goes on the ${MS.sel.length ? 'picked' : 'newest'} die, centred.` : 'No die yet: goes in the middle of the view.'}`),
        rows),
      buttons: [{ label: 'Close' }],
    });
    return dlg;
  });

  // ===================== Vases =====================
  reg('addVase', () => {
    const setF = check(true);
    const stone = () => T.art.vaseStone(MS.doc, MS.sel); // the stone the selection sits on, else the newest
    const sid = stone();
    return modal({
      title: 'Vases', name: 'addVase',
      body: el('div', {},
        el('div', {}, sid ? `Vases go on stone ${sid}'s base, beside the die, with a mirrored copy on the other side. They replace the plain vase blocks. Use the built-in tapered vase, or a vase file of your own.` : 'There is no stone with a base yet. Build one with Stone Builder first.'),
        el('div', { class: 'row' }, el('label', {}, setF, ' Set finishes (black = blast line, rest Frost)'))),
      buttons: [
        { label: 'Cancel' },
        { label: 'Use a vase file...', close: false, onClick: async (d) => {
          const s = stone();
          if (!s) throw new Error('Build a stone with a base first (Stone Builder).');
          const vasesDir = path.join(MS.folders().library || '', 'Vases');
          const files = await MS.openDialog({ title: 'Pick a vase (SVG, DXF or AI)', defaultPath: fs.existsSync(vasesDir) ? vasesDir : MS.folders().library || undefined, properties: ['openFile'], filters: [{ name: 'Vase art', extensions: ['svg', 'dxf', 'ai'] }] });
          if (!files.length) return false;
          const imp = readArtFile(files[0]);
          const res = T.art.addVase(MS.doc, s, imp.shapes, { setFinishes: setF.checked });
          MS.select(res.ids);
          MS.status(res.warning || `Vase added to stone ${s}, both sides.`, !!res.warning);
          d.close();
          if (res.warning) MS.ui.message('Vases', res.warning);
          return false;
        } },
        { label: 'Place built-in vases', primary: true, onClick: () => { MS.tools.vases(); } },
      ],
    });
  });

  // ===================== Photo Seat =====================
  reg('ceramicPhoto', () => {
    const pr = MS.presets();
    const C0 = T.art.CERAMIC;
    const w = num(pr.ceramicW || C0.w), h = num(pr.ceramicH || C0.h), ring = num(pr.ceramicRing || C0.ring);
    const photo = el('input', { type: 'text', style: 'width:300px', placeholder: '(optional) photo file' });
    const frame = selectedShape();
    return modal({
      title: 'Photo Seat', name: 'ceramicPhoto',
      body: el('div', {},
        el('div', { class: 'note' }, frame ? 'The selected shape becomes the photo frame.' : 'An oval frame is drawn at the centre of the view (or of the selection).'),
        grid([['Width', w, 'Height', h], ['Seat ring', ring, null, null]]),
        el('div', { class: 'row' }, 'Photo', photo, el('button', { onclick: async () => { const f = await MS.openDialog({ title: 'Photo for the ceramic', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] }); if (f.length) photo.value = f[0]; } }, 'Browse...'))),
      buttons: [
        { label: 'Cancel' },
        { label: 'OK', primary: true, onClick: async () => {
          const W = w.get(), H = h.get(), R = ring.get();
          if (!(W > 0 && H > 0 && R > 0)) throw new Error('Width, height and ring must be more than 0.');
          const sb = MS.selBox();
          const center = frame ? null : sb ? [sb.cx, sb.cy] : MS.canvas.viewCenter();
          let size = null;
          if (photo.value) {
            if (!fs.existsSync(photo.value)) throw new Error('That photo file was not found.');
            size = await new Promise((res) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res(null); im.src = fileUrl(photo.value); });
          }
          const res = MS.doc.transaction('Photo Seat', () => {
            let photoId;
            if (photo.value) {
              const fw = frame ? G.bbox(frame.path).w : W, fh = frame ? G.bbox(frame.path).h : H;
              const asp = size ? size[0] / size[1] : fw / fh;
              const pw = asp > fw / fh ? fh * asp : fw, ph = asp > fw / fh ? fh : fw / asp;
              photoId = MS.doc.add({ type: 'image', href: photo.value, x: 0, y: 0, w: pw, h: ph, name: 'Ceramic photo' }).id;
            }
            return T.art.ceramicPhoto(MS.doc, { w: W, h: H, ring: R, frameId: frame ? frame.id : undefined, center, photoId });
          });
          MS.select([res.frameId]);
          MS.status(`Ceramic photo frame ${MS.fmt(W)} x ${MS.fmt(H)} in with a ${MS.fmt(R)} in seat ring.`);
        } },
      ],
    });
  });

  // ===================== Corner Bevel / Frosted Connector =====================
  reg('chamfer', () => {
    const CH = T.chamfer;
    const D = CH.dialogValues(MS.doc, MS.sel, 'chamfer', MS.presets().chamfer || {}); // the stone's own chamfer, else the preset
    const f = { cutIn: num(D.cutIn), runTop: num(D.runTop), runSide: num(D.runSide), corners: select(['Both', 'Left', 'Right'], D.corners), light: select(['Left', 'Right'], D.light), seeThrough: num(D.seeThrough) };
    const read = () => { const r = { cutIn: f.cutIn.get(), runTop: f.runTop.get(), runSide: f.runSide.get(), corners: f.corners.value, light: f.light.value, seeThrough: f.seeThrough.get() }; for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${k} needs a number.`); return r; };
    return modal({
      title: 'Corner Bevel', name: 'chamfer',
      body: el('div', {}, el('div', { class: 'note' }, 'Select the die (or any part of a Stone Builder stone). The bevel is widest at each shoulder corner and tapers to nothing. Proof shading only - it never reaches the cut file.'),
        grid([['Cut-in', f.cutIn, 'Corners', f.corners], ['Run along top', f.runTop, 'Light from', f.light], ['Run down side', f.runSide, 'See-through %', f.seeThrough]])),
      buttons: [
        { label: 'Save as preset', close: false, onClick: (d) => { MS.settings.presets.chamfer = read(); MS.saveSettings(); d.msg('Saved as the preset for the next chamfer.'); } },
        { label: 'Cancel' },
        { label: 'Apply', primary: true, onClick: () => { const r = read(); const die = CH.findDie(MS.doc, MS.sel); if (!die) throw new Error('Select the die first.'); const made = MS.doc.transaction('Corner Bevel', () => CH.applyChamfer(MS.doc, die, r)); MS.status(`Vanishing chamfer built: ${made.length} face(s) on ${die.name || 'the die'}.`); } },
      ],
    });
  });
  reg('connector', () => {
    const CH = T.chamfer;
    const D = CH.dialogValues(MS.doc, MS.sel, 'connector', MS.presets().connector || {}); // the stone's own connector, else the preset
    const inset=num(D.inset), drop=num(D.drop), thickness=num(D.thickness), hardLine=num(D.hardLine);
    const read = () => {
      const r={inset:inset.get(),drop:drop.get(),thickness:thickness.get(),hardLine:hardLine.get()};
      if (!Object.values(r).every(x=>Number.isFinite(x)&&x>0)) throw new Error('Enter positive dimensions in inches.');
      return r;
    };
    return modal({
      title: 'Frosted Connector', name: 'connector',
      body: el('div', {}, el('div', { class: 'note' }, 'Both edges follow the die top. Measure to the frost. The hard line cuts around the outside.'),
        grid([['Side inset', inset, 'Drop from top', drop], ['Frost thickness', thickness, 'Hard line', hardLine]])),
      buttons: [
        { label: 'Save as preset', close: false, onClick: (d) => { MS.settings.presets.connector = read(); MS.saveSettings(); d.msg('Saved as the preset.'); } },
        { label: 'Cancel' },
        { label: 'Apply', primary: true, onClick: () => { const r = read(); const die = CH.findDie(MS.doc, MS.sel); if (!die) throw new Error('Select the die first.'); const o = MS.doc.transaction('Frosted Connector', () => CH.applyConnector(MS.doc, die, r)); MS.select([o.id]); const b = MS.doc.bbox(o); MS.status(`Connector: ${MS.fmt(b.w)} in wide, ${MS.fmt(r.thickness)} in frost, ${MS.fmt(r.hardLine)} in hard line.`); } },
      ],
    });
  });

  // ===================== Cut File / Send to Cutter =====================
  function cutPageIndex(doc) {
    for (let i = doc.pages.length - 1; i >= 0; i--) if (core.cut.prep.isPlotPage(doc.pages[i])) return i;
    return doc.pageIndex;
  }
  function onPage(doc, i, fn) { const cur = doc.pageIndex; doc.pageIndex = i; try { return fn(); } finally { doc.pageIndex = cur; } }
  MS.cutPageIndex = cutPageIndex;
  MS.onPage = onPage;

  reg('cutFile', () => {
    const CP = core.cut.profiles;
    const all = () => [...(MS.settings.customProfiles || []), ...CP.PROFILES.filter((p) => !(MS.settings.customProfiles || []).some((c) => c.id === p.id))];
    const pick = select(all().map((p) => [p.id, p.name]), MS.settings.cutterProfile || 'usb-roll-cutter');
    const f = {
      name: el('input', { type: 'text', style: 'width:220px' }), stepsPerInch: num(1016), overcut: num(0.02), speed: el('input', { type: 'text', class: 'num', placeholder: 'cutter' }), force: el('input', { type: 'text', class: 'num', placeholder: 'cutter' }),
      rotate: check(false), mirror: check(false), kind: select(['usb', 'serial', 'network', 'file'], 'usb'),
      target: el('input', { type: 'text', style: 'width:260px', placeholder: '\\\\localhost\\ShareName, COM3, /dev/tty.usbserial or a file' }),
      host: el('input', { type: 'text', style: 'width:140px' }), port: el('input', { type: 'text', class: 'num' }), baud: el('input', { type: 'text', class: 'num' }),
    };
    const notes = el('div', { class: 'note' });
    let base = null;
    function load() {
      base = CP.getProfile(pick.value, MS.settings.customProfiles || []);
      f.name.value = base.name; f.stepsPerInch.set(base.stepsPerInch); f.overcut.set(base.overcut);
      f.speed.value = base.speed || ''; f.force.value = base.force || ''; f.rotate.checked = !!base.rotate; f.mirror.checked = !!base.mirror;
      const p = base.port || {}; f.kind.value = p.kind || 'file'; f.target.value = p.target || ''; f.host.value = p.host || ''; f.port.value = p.port || ''; f.baud.value = p.baud || '';
      notes.textContent = base.notes || '';
    }
    function read() {
      const n = (v) => (String(v).trim() === '' ? null : Number(v));
      const p = { ...base, name: f.name.value.trim() || base.name, stepsPerInch: f.stepsPerInch.get(), overcut: f.overcut.get(), speed: n(f.speed.value), force: n(f.force.value), rotate: f.rotate.checked, mirror: f.mirror.checked,
        port: { kind: f.kind.value, target: f.target.value.trim(), host: f.host.value.trim(), port: n(f.port.value) || undefined, baud: n(f.baud.value) || undefined } };
      const probs = CP.validateProfile(p);
      if (probs.length) throw new Error('Cutter profile: ' + probs.join('; ') + '.');
      return p;
    }
    pick.addEventListener('change', load);
    load();
    const doc = MS.doc;
    const ci = cutPageIndex(doc);
    const pageNote = el('div', { class: 'note' }, core.cut.prep.isPlotPage(doc.pages[ci]) ? `Cuts the plot page "${doc.pages[ci].name}".` : `No plot page yet - cuts the page "${doc.pages[ci].name}" as it is. Run Cut Page first for a clean stencil.`);
    function makeCut(d) {
      const prof = read();
      const check = onPage(doc, ci, () => core.cut.prep.cutCheck(doc));
      const paths = onPage(doc, ci, () => core.cut.hpgl.collectCutPaths(doc));
      if (!paths.length) throw new Error('Nothing to cut on that page.');
      const out = core.cut.hpgl.writeHpgl(paths, prof);
      d.msg(`${check.pass ? 'Cut Check: PASS.' : 'Warning - Cut Check found problems:\n' + check.report}\n${out.stats.paths} path(s), ${out.stats.closed} closed, ${MS.fmt(out.stats.inches, 1)} in of cutting, job ${MS.fmt(out.stats.width, 2)} x ${MS.fmt(out.stats.height, 2)} in.`, !check.pass);
      return { prof, out, check };
    }
    const dlg = modal({
      title: 'Cut File / Send to Cutter', name: 'cutFile', width: 620,
      body: el('div', {}, pageNote,
        el('div', { class: 'row' }, 'Cutter profile', pick),
        grid([
          ['Name', f.name, null, null],
          ['Steps per inch', f.stepsPerInch, 'Overcut (in)', f.overcut],
          ['Speed', f.speed, 'Force', f.force],
          ['Rotate 90', f.rotate, 'Mirror', f.mirror],
          ['Port kind', f.kind, 'Baud', f.baud],
          ['Port / share / file', f.target, null, null],
          ['Network host', f.host, 'TCP port', f.port],
        ]), notes),
      buttons: [
        { label: 'Save profile', close: false, onClick: (d) => { const p = read(); const list = (MS.settings.customProfiles || []).filter((c) => c.id !== p.id); list.unshift(p); MS.settings.customProfiles = list; MS.settings.cutterProfile = p.id; MS.saveSettings(); d.msg(`Profile "${p.name}" saved on this computer.`); } },
        { label: 'Write .plt', close: false, onClick: async (d) => {
          const { out } = makeCut(d);
          const dir = MS.folders().cut;
          const def = path.join(dir, `${(MS.doc.meta.title || 'job').replace(/[^\w -]+/g, '')}.plt`);
          const file = await MS.saveDialog({ title: 'Save the cut file', defaultPath: def, filters: [{ name: 'HPGL cut file', extensions: ['plt'] }] });
          if (!file) return false;
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, out.text);
          MS.status(`Cut file written: ${file} (${out.stats.paths} paths).`);
          d.msg(`Cut file written: ${file}`);
          return false;
        } },
        { label: 'Send to Cutter', primary: true, close: false, onClick: async (d) => {
          const { prof, out, check } = makeCut(d);
          if (!check.pass && !(await MS.ui.confirm('Send to Cutter', 'Cut Check found problems:\n\n' + check.report + '\n\nSend it anyway?', 'Send anyway', 'Stop'))) return false;
          d.msg('Sending to the cutter...');
          try {
            const r = await core.cut.send.sendToCutter(out.text, prof.port);
            const m = `Sent ${r.bytes} bytes to ${r.target}.`;
            d.msg(m); MS.status(m);
          } catch (e) {
            const m = `Could not send to the cutter: ${e.message}. Check the cutter is on and the port or share name is right.`;
            d.msg(m, true); MS.status(m, true);
          }
          return false;
        } },
        { label: 'Close' },
      ],
    });
    return dlg;
  });

  // ===================== Settings =====================
  reg('settings', () => {
    const s = MS.settings;
    const fo = MS.folders();
    const folderRow = (key, label, cur) => {
      const inp = el('input', { type: 'text', style: 'width:330px', value: s[key] || '', placeholder: cur || '' });
      const row = el('div', { class: 'row' }, el('span', { style: 'width:110px' }, label), inp, el('button', { onclick: async () => { const d = await MS.openDialog({ title: label, properties: ['openDirectory', 'createDirectory'] }); if (d.length) inp.value = d[0]; } }, 'Browse...'));
      row.inp = inp; row.key = key;
      return row;
    };
    const rows = [folderRow('assetsFolder', 'Assets folder', fo.assets), folderRow('libraryFolder', 'Library folder', fo.library), folderRow('fontsFolder', 'Fonts folder', fo.fonts), folderRow('graniteFolder', 'Granite folder', fo.granite), folderRow('cutFolder', 'Cut files folder', fo.cut)];
    const presetInputs = {};
    const pr = s.presets;
    const presetRows = [];
    const keys = Object.keys(pr).filter((k) => typeof pr[k] === 'number');
    for (let i = 0; i < keys.length; i += 2) {
      const a = keys[i], b = keys[i + 1];
      presetInputs[a] = num(pr[a]); if (b) presetInputs[b] = num(pr[b]);
      presetRows.push([a, presetInputs[a], b || null, b ? presetInputs[b] : null]);
    }
    const bgPick = el('select', {}, ...[['blue', 'Blue'], ['green', 'Green'], ['tan', 'Tan'], ['dark', 'Graphite (default)'], ['gray', 'Gray (old look)']].map(([v, t]) => el('option', { value: v, selected: (s.canvasColor || 'dark') === v }, t)));
    bgPick.addEventListener('change', () => { const w = document.getElementById('canvas-wrap'); if (w) w.setAttribute('data-bg', bgPick.value); });
    const edgesBox = el('input', { type: 'checkbox', checked: s.showEdges !== false });
    const autoMin = el('input', { type: 'text', class: 'num', value: String(s.autosaveMinutes == null ? 2 : s.autosaveMinutes) });
    const updBox = el('input', { type: 'checkbox', checked: s.checkForUpdates !== false });
    const keyInp = el('input', { type: 'password', style: 'width:330px', placeholder: 'paste the key from mixfont.com/console/keys', autocomplete: 'off' });
    const keyState = el('span', { class: 'note' }, '');
    MS.ipc.invoke('mixfont:hasKey').then((has) => { keyState.textContent = has ? 'Saved on this computer (encrypted). Leave blank to keep it.' : 'No key saved.'; });
    const clearKey = el('label', { class: 'note' }, el('input', { type: 'checkbox' }), ' remove the saved key');
    const keyRows = el('div', {},
      el('div', { class: 'row' }, el('span', { style: 'width:110px' }, 'MixFont API key'), keyInp),
      el('div', { class: 'row' }, el('span', { style: 'width:110px' }, ''), keyState, clearKey),
      el('div', { class: 'note' }, 'Kept only on this computer, encrypted by Windows. Never in a job file, the program or the shared code.'));
    // shop default lettering font (used for new lettering), and whether the last font picked becomes the default
    const fontList = core.fonts.listFonts();
    const fontPick = el('select', {}, el('option', { value: '' }, '(MonuShop Roman, or Block)'), ...fontList.map((f) => el('option', { value: f, selected: s.presets.letterFont === f }, f)));
    const rememberBox = el('input', { type: 'checkbox', checked: s.presets.rememberFont !== false });
    const letterRows = el('div', {},
      el('div', { class: 'row' }, el('span', { style: 'width:110px' }, 'Default font'), fontPick),
      el('div', { class: 'row' }, el('label', {}, rememberBox, ' Always use the last font picked')));
    const lookRows = el('div', {},
      el('div', { class: 'row' }, el('span', { style: 'width:110px' }, 'Work area colour'), bgPick, el('span', { class: 'note' }, 'kept off the grays so every finish shows')),
      el('div', { class: 'row' }, el('label', {}, edgesBox, ' Show a thin edge around every piece on screen (never in proofs or cut files)')),
      el('div', { class: 'row' }, el('span', { style: 'width:110px' }, 'Autosave every'), autoMin, el('span', {}, 'minutes (0 = off). Unsaved work is offered back after a crash.')),
      el('div', { class: 'row' }, el('label', {}, updBox, ' Check for a new version when MonuDraft starts (reads the public Releases page; nothing about you or your jobs is sent)')));
    return modal({
      title: 'Settings', name: 'settings', width: 640,
      body: el('div', {},
        el('fieldset', {}, el('legend', {}, 'Look and safety'), lookRows),
        el('fieldset', {}, el('legend', {}, 'MixFont (AI fonts)'), keyRows),
        el('fieldset', {}, el('legend', {}, 'Folders (blank = the default shown in grey)'), rows),
        el('fieldset', {}, el('legend', {}, 'Lettering'), letterRows),
        el('fieldset', {}, el('legend', {}, 'Shop presets (inches)'), grid(presetRows)),
        el('div', { class: 'note' }, `Settings file: ${MS.settingsFile}`)),
      buttons: [
        { label: 'Load fonts', title: 'Load every OTF/TTF in the fonts folder', close: false, onClick: (d) => {
          const folder = (rows[2].inp.value.trim()) || MS.folders().fonts;
          const r = core.fonts.loadFontFolder(folder);
          MS.emit('fonts');
          d.msg(r.missing ? `Fonts folder not found: ${folder || '(none)'}` : `${r.loaded.length} font(s) loaded${r.failed.length ? `, ${r.failed.length} could not be read` : ''} from ${folder}.`, r.missing || r.failed.length > 0);
        } },
        { label: 'Cancel', onClick: () => MS.applyLook() },
        { label: 'Save', primary: true, onClick: async () => {
          if (clearKey.querySelector('input').checked) await MS.ipc.invoke('mixfont:setKey', '');
          else if (keyInp.value.trim()) await MS.ipc.invoke('mixfont:setKey', keyInp.value.trim());
          keyInp.value = '';
          s.canvasColor = bgPick.value;
          s.showEdges = edgesBox.checked;
          s.checkForUpdates = updBox.checked;
          { const m = Number(autoMin.value); s.autosaveMinutes = Number.isFinite(m) && m >= 0 ? m : 2; }
          for (const r of rows) s[r.key] = r.inp.value.trim();
          for (const [k, inp] of Object.entries(presetInputs)) { const v = inp.get(); if (Number.isFinite(v)) s.presets[k] = v; }
          s.presets.letterFont = fontPick.value; s.presets.rememberFont = rememberBox.checked;
          if (fontPick.value) MS.font = fontPick.value;
          if (s.presets.letterHeight > 0) MS.capHeight = s.presets.letterHeight;
          core.tools.lettering.setDefaults({ font: MS.font, capHeight: MS.capHeight });
          MS.saveSettings();
          MS.emit('settings');
          MS.status('Settings saved.');
        } },
      ],
    });
  });

  // ---------- MixFont: make a new font from a description ----------
  // The key never comes into this window: the main process holds it (encrypted) and makes the calls.
  const MIX_STARTERS = [
    ['', '(start from a monument style...)'],
    ['Condensed monument lettering with small flared serifs, tall capitals, even stroke weight, strong clean shapes that sandblast well in granite, no thin hairlines', 'Condensed flare serif'],
    ['Classic Roman monument capitals, chiselled V-cut look, moderate serifs, wide stately proportions, sturdy strokes suitable for stone carving', 'Roman V-cut'],
    ['Plain heavy block sans-serif for memorial lettering, uniform thick strokes, rounded inside corners, very legible at 1 inch tall on granite', 'Heavy block'],
    ['Elegant flowing script for memorial names, connected letters, thick and thin strokes but no stroke thinner than a sandblast line, generous loops', 'Memorial script'],
    ['Old English blackletter for headstones, bold and readable, simplified detail that still sandblasts cleanly', 'Old English'],
  ];
  function mixfontFolder() {
    const f = MS.folders().fonts;
    if (f) return f;
    return path.join(MS.folders().assets || path.join(MS.os.homedir(), 'MonuShop Assets'), 'mixfont');
  }
  reg('mixfont', () => {
    const starter = el('select', {}, ...MIX_STARTERS.map(([v, t]) => el('option', { value: v }, t)));
    const prompt = el('textarea', { rows: 4, style: 'width:100%', placeholder: 'Describe the lettering: style, weight, proportions. Keep strokes thick enough to blast.' });
    const name = el('input', { type: 'text', style: 'width:260px', placeholder: 'Name for the font (e.g. Shop Flare)' });
    const glyph = el('select', {}, el('option', { value: 'standard' }, 'Standard - A-Z, numbers, punctuation (20 credits)'), el('option', { value: 'extended' }, 'Extended - adds accented letters and symbols (50 credits)'));
    const keyNote = el('div', { class: 'note' }, 'Checking the MixFont key...');
    starter.addEventListener('change', () => { if (starter.value) { prompt.value = starter.value; if (!name.value) name.value = starter.selectedOptions[0].textContent; } });
    MS.ipc.invoke('mixfont:hasKey').then((has) => { keyNote.textContent = has ? `Key saved on this computer. The new font goes to ${mixfontFolder()}.` : 'No MixFont key yet - add it in File > Settings first.'; keyNote.style.color = has ? '' : '#b00000'; });
    let busy = false;
    const onProg = (e, status, pct) => { if (dlgRef) dlgRef.msg(`MixFont: ${status} ${pct ? pct + '%' : ''}`); };
    let dlgRef = null;
    MS.ipc.on('mixfont:progress', onProg);
    const dlg = modal({
      title: 'Make a Font with MixFont', name: 'mixfont', width: 560,
      onClose: () => MS.ipc.removeListener('mixfont:progress', onProg),
      body: el('div', {},
        el('div', { class: 'row' }, el('span', { style: 'width:90px' }, 'Start from'), starter),
        el('div', { style: 'margin:4px 0' }, 'Describe the font'), prompt,
        el('div', { class: 'row' }, el('span', { style: 'width:90px' }, 'Name'), name),
        el('div', { class: 'row' }, el('span', { style: 'width:90px' }, 'Letters'), glyph),
        keyNote,
        el('div', { class: 'note' }, 'MixFont makes a unique font licensed for commercial use. It takes a minute or two. Check the capitals and the thinnest strokes before cutting (Lettering measures the true capital height).')),
      buttons: [
        { label: 'Close' },
        { label: 'Make the font', primary: true, close: false, onClick: async (d) => {
          if (busy) return false;
          const p = prompt.value.trim();
          if (p.length < 8) throw new Error('Describe the font first (a sentence is enough).');
          busy = true; dlgRef = d; d.msg('Sending to MixFont...');
          try {
            const r = await MS.ipc.invoke('mixfont:generate', { prompt: p, glyphSet: glyph.value, name: name.value.trim(), fontsFolder: mixfontFolder() });
            const f = core.fonts.loadFontFile(r.file);
            MS.font = f.name;
            MS.emit('fonts');
            d.msg(`Done: "${f.name}" saved to ${r.file} and picked for new lettering.`);
            MS.status(`New font "${f.name}" made with MixFont and ready to use.`);
          } catch (e) {
            d.msg(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
          } finally { busy = false; }
          return false;
        } },
      ],
    });
    return dlg;
  });

  reg('about', () => MS.ui.message('About MonuDraft', `MonuDraft ${require(path.join(MS.appRoot, 'package.json')).version}\nMonuDraft.com\nFree monument designer: build the stone, letter it, bring in art, set finishes, proof it and cut the stencil.\n\nUnits are inches. The die bottom sits at 0.\nKeys: Delete, Ctrl+Z / Shift+Ctrl+Z, Ctrl+D duplicate, arrows nudge 1/8 in (Shift = 1 in), Esc clears, Space-drag pans, Ctrl+wheel zooms, finish keys 0 3 4 5 6 7 8.`));
})();

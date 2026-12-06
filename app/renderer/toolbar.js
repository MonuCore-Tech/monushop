'use strict';
// Left toolbar: one button per tool (icon from icons/ where there is one, else a short label).
// Each button calls the same core function the smoke check and the acceptance tests use.
(function () {
  const MS = window.MS;
  const { core, path, fs } = MS;
  const { el } = MS.ui;
  const T = core.tools;
  const FT = T.finishTools;
  const prep = core.cut.prep;
  const iconDir = path.join(MS.appRoot, 'icons');

  const need = (n = 1, what = 'something') => { if (MS.sel.length < n) throw new Error(`Select ${what} first.`); return MS.sel; };
  const pr = () => MS.presets();

  async function askNumber(title, label, def) {
    const t = await MS.ui.prompt(title, label, def == null ? '' : String(def));
    if (t == null) return null;
    const v = MS.parseIn(t);
    if (!Number.isFinite(v)) throw new Error('That is not a number of inches.');
    return v;
  }

  const tools = {
    applyFinish(name) {
      MS.run(`Finish ${name}`, () => { need(1, 'the shapes to finish'); const n = FT.applyFinish(MS.doc, MS.sel, name); MS.status(`${name} (ID ${core.finish.finishId(name)}) set on ${n} piece(s).`); });
    },
    engaged() { MS.run('Raised Letters', () => { need(1, 'the lettering'); const bg = T.lettering.buildEngaged(MS.doc, MS.sel, { margin: pr().engagedMargin }); MS.status(`Engaged background built (Frost) with letter-shaped holes; letters set to Polish.`); void bg; }); },
    // Mirror Copy asks which object to mirror from (click the die, a panel...); Shift-click mirrors across the stone
    mirror(e) {
      MS.run('Mirror', () => {
        need(1, 'what to mirror');
        if (e && e.shiftKey) { const ids = T.layout.mirror(MS.doc, MS.sel); MS.select(ids); MS.status(`Mirrored copy made across the stone it sits on (${ids.length} piece(s)).`); return; }
        MS.mirrorSel = MS.sel.slice();
        MS.canvas.setTool('mirrorFrom');
        MS.status('Mirror Copy: click the object to mirror from (the die, a panel...). Esc to cancel.');
      });
    },
    async diePanel() {
      await MS.run('Die Panel', async () => {
        need(1, 'the die');
        const v = await askNumber('Die Panel', 'How far in from the die edge does the panel go (inches)?', pr().dieInset || 2);
        if (v == null) return;
        const r = T.panels.diePanel(MS.doc, MS.sel, { inset: v, hardLine: pr().hardLine || 0.09 });
        MS.select([r.faceId]);
        const b = MS.doc.bbox(MS.doc.get(r.faceId));
        MS.status(`Die panel: frost face ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in, ${v} in in from the die, with its hard line. Stone Builder re-runs rebuild it.`);
      });
    },
    // Vases: the built-in tapered vase at the stone's vase size, both sides, in one click (Shift = the Vases
    // window, to use a vase file instead)
    vases(e) {
      if (e && e.shiftKey) { tools.dialog('addVase'); return; }
      MS.run('Vases', () => {
        const s = T.art.vaseStone(MS.doc, MS.sel);
        if (!s) throw new Error('Build a stone with a base first (Stone Builder).');
        const old = MS.doc.objects.filter((o) => o.part === 'art-vase' && String(o.stoneId) === String(s)).map((o) => o.id);
        const res = MS.doc.transaction('Vases', () => { if (old.length) MS.doc.remove(old); return T.art.addVase(MS.doc, s, null, { builtIn: true }); });
        MS.select(res.ids);
        const b = MS.doc.bbox(res.ids.slice(0, res.ids.length / 2));
        MS.status(res.warning || `Vases: ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in on stone ${s}, both sides. Shift-click Vases to use a vase file instead.`, !!res.warning);
      });
    },
    // Text Blocks: drop a ready-made block on the picked (else newest) die, shop font and heights
    textBlock(name) {
      MS.run('Text Blocks', () => {
        const pz = pr();
        const r = T.textBlocks.addBlock(MS.doc, name, MS.sel, { font: MS.font, familyHeight: pz.familyHeight, letterHeight: pz.letterHeight || MS.capHeight, datesSmaller: pz.datesSmaller, center: MS.canvas.viewCenter(), layer: MS.doc.activeLayer });
        MS.select(r.ids);
        MS.status(`${name}: ${r.ids.length} piece(s) of lettering ${MS.fmt(r.box.w)} x ${MS.fmt(r.box.h)} in${r.dieId ? ' centred on the die' : ''}. Double-click to retype; the font box and Letter height restyle it.`);
      });
    },
    revision() {
      MS.run('Revision', () => { const r = core.commands.revision(MS.doc); MS.select([]); MS.status(`Revision: page copied to "${r.name}" (${r.count} objects). The original page is untouched.`); });
    },
    reverse() { MS.run('Flip Sides', () => { need(1, 'what to move'); T.layout.reverseFacings(MS.doc, MS.sel); MS.status('Mirrored to the other side of the stone (stones, bevels and connectors stay put).'); }); },
    distribute() { if (!MS.sel.length) { MS.status('Space Evenly: select what to distribute first.', true); return; } MS.canvas.setTool('distribute'); MS.status('Space Evenly: click the first point.'); },
    fillGreyscale(e) {
      MS.run('Auto Finish', () => {
        need(1, 'the art');
        if (e && e.shiftKey) { FT.removeFills(MS.doc, MS.sel); MS.status('Fills removed (hairline outlines).'); return; }
        const r = FT.fillGreyscale(MS.doc, MS.sel);
        if (!r) { MS.status('Auto Finish: no art in the selection (stone and panel pieces are left alone).', true); return; }
        MS.select([...r.blacks, ...r.frosts]);
        MS.status(`Auto Finish: ${r.blacks.length} outline(s) Black, what lies inside each one Frost${r.skipped ? `; ${r.skipped} stone/panel piece(s) left alone` : ''}.`);
      });
    },
    knockOut() { MS.canvas.setTool('knockout'); MS.status('Show Polish: click a frost piece to knock it out (polish shows). Esc to stop.'); },
    bold(e) { MS.run('Bold', () => { need(1, 'the shapes'); const st = pr().boldStep || FT.BOLD_STEP; const sel = MS.sel.slice(); const had = new Set(MS.doc.objects.map((o) => o.id)); const r = FT.bold(MS.doc, sel, st, !!(e && e.shiftKey)); MS.select(MS.doc.objects.filter((o) => sel.includes(o.id) || !had.has(o.id)).map((o) => o.id)); if (!r.count) throw new Error('Nothing to bold: select shapes or lettering.'); MS.status(`${e && e.shiftKey ? 'Thinned' : 'Bolded'} ${r.count} piece(s) ${MS.fmt(st)} in per side.${r.converted ? ` ${r.converted} line(s) of lettering turned into curves first (no longer retypeable).` : ''}`); }); },
    frostedOutline() { MS.run('Hard-Line Border', () => { need(1, 'the shape'); const m = FT.frostedOutline(MS.doc, MS.sel, pr().outlineBand || FT.BLAST_LINE); MS.status(`Frosted outline: ${m.length} black band(s), faces Frost.`); }); },
    async grain(e) {
      await MS.run('Grain', async () => {
        need(1, 'the pieces');
        const first = MS.doc.get(MS.sel[0]);
        const cur = (first && first.grainAngle) || 0;
        // quick turn: Shift-click turns the grain 90 degrees; a plain click asks for any angle (0 = level, 90 = upright)
        const v = e && e.shiftKey ? (cur + 90) % 180 : await askNumber('Grain direction', 'Granite grain angle in degrees for the selected pieces (0 = as the tile runs, 90 = turned upright):', cur);
        if (v == null) return;
        const n = core.commands.setGrain(MS.doc, MS.sel, v);
        MS.status(`Grain set to ${MS.fmt(v, 1)} degrees on ${n} piece(s). Shows in the granite proof, PDF and picture.`);
      });
    },
    async autoSize() {
      await MS.run('Size by Line', async () => {
        if (MS.sel.length < 2) throw new Error('Select the reference line and the object (either order).');
        const sel = MS.sel.slice();
        const v = await askNumber('Size by Line', 'What should the reference line measure (inches)? 0 = just remove the line.', '');
        if (v == null) return;
        const k = FT.autoSize(MS.doc, sel, v);
        MS.select(sel.filter((id) => MS.doc.get(id)));
        const b = MS.selBox();
        MS.status(`Size by Line: scaled x${MS.fmt(k, 4)}${b ? `, now ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in` : ''}; reference line removed.`);
      });
    },
    blastable() {
      MS.run('Min Line', () => {
        need(1, 'the reference line and the art');
        const w = pr().blastLine || pr().hardLine || FT.BLAST_LINE;
        const r = FT.blastable(MS.doc, MS.sel, w);
        MS.select(MS.sel.filter((id) => MS.doc.get(id)));
        if (r.mode === 'line') MS.status(`Line Width: ${r.count} outline(s) set to ${MS.fmt(w)} in.`);
        else MS.status(`Min Line: v-lines measured ${MS.fmt(r.measured, 4)} in, now ${MS.fmt(w)} in; reference line removed.${r.lost ? ` ${r.lost} piece(s) vanished - check the art.` : ''}`, r.lost > 0);
      });
    },
    lineWidthBlast() { MS.run('Line Width', () => { need(1, 'the outlines'); const w = pr().blastLine || pr().hardLine || FT.BLAST_LINE; FT.lineWidth(MS.doc, MS.sel, w); MS.status(`Line width set to ${MS.fmt(w)} in (an outline; Outline to Shape makes it cuttable).`); }); },
    cuttable() { MS.run('Outline to Shape', () => { need(1, 'the outlines'); const m = FT.cuttable(MS.doc, MS.sel); MS.select(m.map((o) => o.id)); MS.status(`Outline to Shape: ${m.length} filled shape(s) made from outlines.`); }); },
    lineWidth() { MS.run('Hairline', () => { need(1, 'the outlines'); const w = pr().lineWidth || FT.HAIRLINE; FT.lineWidth(MS.doc, MS.sel, w); MS.status(`Line width set to ${MS.fmt(w, 4)} in${w <= 0.003 ? ' (hairline)' : ''}.`); }); },
    boolean(op) { MS.run(op, () => { need(2, 'two or more shapes'); const id = core.commands.boolean(MS.doc, MS.sel, op); MS.select([id]); MS.status(`${op[0].toUpperCase() + op.slice(1)} done.`); }); },
    async offset() {
      await MS.run('Offset', async () => {
        need(1, 'the shape');
        const v = await askNumber('Offset', 'Offset distance in inches (negative = inside):', 0.125);
        if (v == null) return;
        const before = new Set(MS.doc.objects.map((o) => o.id));
        const ids = core.commands.offsetShape(MS.doc, MS.sel, v);
        MS.healIds(); // offsetShape's new shapes come back without ids (core bug) - find them by difference
        MS.select(MS.doc.objects.filter((o) => !before.has(o.id)).map((o) => o.id));
        MS.status(`Offset ${MS.fmt(v)} in: ${ids.length} new shape(s).`);
      });
    },
    toCurves() { MS.run('Convert to Curves', () => { need(1, 'the lettering'); const ids = core.commands.textToCurves(MS.doc, MS.sel); MS.select(ids); MS.status(`Converted to curves: ${ids.length} shape(s).`); }); },
    plotPage() {
      MS.run('Cut Page', () => {
        const r = prep.plotPage(MS.doc, MS.sel.length ? MS.sel : undefined, { speck: pr().speck });
        MS.sel = []; MS.changed();
        const size = r.size ? `, ${MS.fmt(r.size.w)} x ${MS.fmt(r.size.h)} in` : '';
        MS.status(`Plot page "${r.name}"${size}: ${r.count} piece(s), shared lines cut once.${r.leftOff.length ? ` Left off: ${r.leftOff.join(', ')} (select them to cut them).` : ''}${r.crumbsMerged ? ` ${r.crumbsMerged} crumb(s) under ${MS.fmt(pr().speck || prep.SPECK)} in merged into the piece around them.` : ''}`);
      });
    },
    cutCheck() {
      MS.run('Cut Check', () => {
        // checks the newest plot page when there is one (that is what gets cut)
        const cur = MS.doc.pageIndex, ci = MS.cutPageIndex(MS.doc);
        if (ci !== cur) MS.doc.setPage(ci);
        let r;
        try { r = prep.cutCheck(MS.doc, undefined, { speck: pr().speck }); } finally { if (ci !== cur) MS.doc.setPage(cur); }
        MS.ui.message('Cut Check', `Page "${MS.doc.pages[ci].name}"\n\n${r.report}`, true);
        MS.status(r.pass ? `Cut Check (${MS.doc.pages[ci].name}): PASS - ready to cut.` : `Cut Check (${MS.doc.pages[ci].name}): fix before cutting (see the report).`, !r.pass);
      });
    },
    findOpen() {
      MS.run('Open Ends', () => {
        const r = prep.openShapes(MS.doc, MS.sel.length ? MS.sel : undefined);
        MS.canvas.marks = r.flatMap((s) => s.ends);
        MS.canvas.drawOverlay();
        if (r.length) MS.select([...new Set(r.map((s) => s.id))]);
        MS.status(`${r.length} open shape(s) found${r.length ? ' - the red dots mark the loose ends' : ''}.`, r.length > 0);
      });
    },
    removeDuplicates() { MS.run('Remove Doubles', () => { const n = prep.removeDuplicates(MS.doc, MS.sel.length ? MS.sel : undefined); MS.status(`${n} stacked duplicate(s) removed.`); }); },
    async selectSmall(e) {
      await MS.run('Specks', async () => {
        const size = pr().speck || prep.SPECK;
        const ids = MS.sel.length ? MS.sel.slice() : undefined;
        // whole objects first; if none, the separate pieces inside objects (never a letter's hole)
        let opts = { pieces: !!(e && e.shiftKey) };
        let sp = prep.specks(MS.doc, ids, size, opts);
        if (!sp.length && !opts.pieces) { opts = { pieces: true }; sp = prep.specks(MS.doc, ids, size, opts); }
        if (!sp.length) { MS.status(`No pieces under ${MS.fmt(size)} in.`); return; }
        MS.select([...new Set(sp.map((s) => s.id))]);
        if (await MS.ui.confirm('Specks', `${sp.length} ${opts.pieces ? 'piece(s) inside objects' : 'object(s)'} smaller than ${MS.fmt(size)} in both ways (selected now; letter holes are never counted). Delete them?`, 'Delete them', 'Keep them')) {
          const n = prep.selectSmall(MS.doc, ids, size, opts);
          MS.status(`${n} small piece(s) deleted.`);
        } else MS.status(`${sp.length} small piece(s) selected, not deleted.`);
      });
    },
    dxfFix() { MS.run('Join Lines', () => { need(1, 'the imported art (Join Lines works on the line work you pick)'); const r = prep.dxfFix(MS.doc, MS.sel, pr().dxfFixPasses || prep.DXF_PASSES); if (r && r.ids) MS.select(r.ids); MS.status(r.message || 'Join Lines done.'); MS.ui.message('Join Lines', r.message || 'Done.'); }); },
    dialog(name) { MS.run(name, () => MS.dialogs.open(name)); },
  };
  MS.tools = tools;

  // [icon file or null, short label, tooltip, onClick(e), tool mode id]
  const B = (icon, label, tip, fn, mode, extra) => ({ icon, label, tip, fn, mode, ...(extra || {}) });
  const layout = [
    ['Draw'],
    B(null, 'Pick', 'Pick tool: click to select, Shift-click adds, drag a box, drag to move, corners scale (Shift keeps proportions)', () => MS.canvas.setTool('select'), 'select'),
    B(null, 'Node', 'Node edit: shows the nodes of the selected shape; drag one to move it', () => MS.canvas.setTool('node'), 'node'),
    B(null, 'Rect', 'Rectangle: drag on the canvas', () => MS.canvas.setTool('rect'), 'rect'),
    B(null, 'Ellip', 'Ellipse: drag on the canvas', () => MS.canvas.setTool('ellipse'), 'ellipse'),
    B(null, 'Line', 'Line: drag on the canvas', () => MS.canvas.setTool('line'), 'line'),
    B(null, 'Text', 'Text: click where the lettering goes (uses the font and letter height in the top bar)', () => MS.canvas.setTool('text'), 'text'),
    ['Design'],
    B('ShapeBuilder', 'ST', 'Stone Builder: build or change the stone (die, top, shoulders, base, vases)', () => tools.dialog('shapeBuilder')),
    B('VanishingChamfer', 'CB', 'Corner Bevel: bevel at the shoulder corners (proof shading)', () => tools.dialog('chamfer')),
    B('FrostedConnector', 'FC', 'Frosted Connector: Frost band across the top of the die', () => tools.dialog('connector')),
    B('PanelsAndSpacing', 'PN', 'Panel Maker: build a panel around the selected lettering; space lines', () => tools.dialog('panels')),
    B('MonumentText', 'LT', 'Lettering: true letter height, V-Cut / Frost / Polish, outline, quick edit', () => tools.dialog('monumentText')),
    B('EngagedLettering', 'RL', 'Raised Letters: blasted background around the selected lettering, letters stay live', () => tools.engaged()),
    B('InsertDesign', 'Art', 'Art Library: browse the free online art by folder, or your own design folder; click a picture to bring it in', () => tools.dialog('insertDesign'), null, { wide: 'Art Library', iconKey: 'AL' }),
    B(null, 'TB', 'Text Blocks: a name, a name with dates, a family block or a double block, dropped on the die in the shop font and heights', () => tools.dialog('textBlocks'), null, { wide: 'Text Blocks', iconKey: 'LT' }),
    B('AddVase', 'VS', 'Vases: a tapered vase at the stone\'s vase size (5 x 9) on the base, both sides (Shift-click = use a vase file)', (e) => tools.vases(e)),
    B('CeramicPhoto', 'PH', 'Photo Seat: white face with a 0.09 in black seat ring, optional photo', () => tools.dialog('ceramicPhoto')),
    B('MirrorObjects', 'MC', 'Mirror Copy: click it, then click the object to mirror from (Shift = across the stone)', (e) => tools.mirror(e)),
    B('DiePanel', 'DP', 'Die Panel: frost face inset from the die with its hard line, in one step', () => tools.diePanel()),
    B('Revision', 'RV', 'Revision: copy this page to a new tab and work on the copy', () => tools.revision()),
    B('ReverseFacings', 'FL', 'Flip Sides: mirror to the opposite side of the stone each piece sits on (lettering stays readable)', () => tools.reverse()),
    B('QuickDistribute', 'SE', 'Space Evenly: then click two points; one object is centred, several get equal gaps', () => tools.distribute(), 'distribute'),
    ['Finishes'],
    B('FinishBlack', 'Blk', 'Black (key 0): blast / hard line', () => tools.applyFinish('Black')),
    B('FinishWhite', 'Wht', 'White (key 3): painted / lithochrome', () => tools.applyFinish('White')),
    B('FinishFrost', 'Fro', 'Frost (key 4)', () => tools.applyFinish('Frost')),
    B('FinishRockPitch', 'RP', 'Rock Pitch (key 5)', () => tools.applyFinish('Rock Pitch')),
    B('FinishPolish', 'Pol', 'Polish (key 6)', () => tools.applyFinish('Polish')),
    B('FinishRoughRock', 'RR', 'Rough Rock (key 7)', () => tools.applyFinish('Rough Rock')),
    B('FinishStarburst', 'SBu', 'Starburst (key 8)', () => tools.applyFinish('Starburst')),
    B('FillGreyscale', 'AF', 'Auto Finish: each outline Black, what lies inside it Frost; stone and panel left alone (Shift = remove fills)', (e) => tools.fillGreyscale(e)),
    B('KnockOut', 'SP', 'Show Polish: click frost pieces to knock them out, until Esc', () => tools.knockOut(), 'knockout'),
    B('BoldObject', 'TK', 'Thicken: 0.015 in per side per click (Shift = thinner)', (e) => tools.bold(e)),
    B('FrostedOutline', 'HB', 'Hard-Line Border: black 0.09 in band around the shape, face Frost', () => tools.frostedOutline()),
    B('Grain', 'GR', 'Grain: which way the granite runs on the selected pieces (Shift = turn 90 degrees)', (e) => tools.grain(e)),
    B('AutoSize', 'SL', 'Size by Line: select the reference line and the object (either order), type what the line should measure', () => tools.autoSize()),
    B('Min Line', 'ML', 'Min Line: draw a reference line across a typical v-line, select it, Shift-select the art: every v-line to 0.09 in', () => tools.blastable()),
    B(null, 'LW', 'Line Width: selected outlines to the hard-line width (0.09 in)', () => tools.lineWidthBlast()),
    B('Outline to Shape', 'OS', 'Outline to Shape: outlines become filled cuttable shapes', () => tools.cuttable()),
    B('LineWidth', 'HL', 'Hairline: selected outlines to the preset (hairline)', () => tools.lineWidth()),
    ['Shapes'],
    B(null, 'Weld', 'Weld: join the selected shapes into one', () => tools.boolean('weld')),
    B(null, 'Trim', 'Trim: cut the last-picked shape with the others', () => tools.boolean('trim')),
    B(null, 'Inter', 'Intersect: keep only where the shapes overlap', () => tools.boolean('intersect')),
    B(null, 'Comb', 'Combine: one shape with holes (even-odd)', () => tools.boolean('combine')),
    B(null, 'Offs', 'Offset: a new shape a set distance outside (or inside) the selected one', () => tools.offset()),
    B(null, 'Curv', 'Convert to Curves: live lettering becomes shapes', () => tools.toCurves()),
    ['Cut prep'],
    B('PlotPage', 'CT', 'Cut Page: copy the selection (or the die and what is on it) to a new "Plot" page as plain outlines, each line cut once', () => tools.plotPage()),
    B('CutCheck', 'CC', 'Cut Check (newest plot page): open shapes, duplicates, lines cut twice, crossings, specks, live text, photos', () => tools.cutCheck()),
    B('FindOpenShapes', 'OE', 'Open Ends: red dots on loose ends', () => tools.findOpen()),
    B('RemoveDuplicates', 'DB', 'Remove Doubles: removes stacked copies', () => tools.removeDuplicates()),
    B('SelectSmall', 'SK', 'Specks: objects under 0.09 in, in the selection only; asks before deleting (Shift = pieces inside objects, never letter holes)', (e) => tools.selectSmall(e)),
    B('DxfFix', 'JL', 'Join Lines: on the selected imported line work, join and close it (ends run on to meet), then colour outlines Black and pockets Frost', () => tools.dxfFix()),
    B('CutFile', 'CF', 'Cut File: write the HPGL .plt for the stencil cutter', () => tools.dialog('cutFile')),
    B(null, 'Send', 'Send to Cutter: cutter profile, port, send the job', () => tools.dialog('cutFile')),
  ];

  const bar = document.getElementById('toolbar');
  const modeButtons = {};
  for (const item of layout) {
    if (Array.isArray(item)) { bar.append(el('div', { class: 'sep' }, item[0])); continue; }
    const iconFile = item.icon ? path.join(iconDir, item.icon + '.ico') : null;
    const btn = el('button', { class: 'tool' + (item.wide ? ' wide' : ''), title: item.tip, 'data-label': item.label, onclick: (e) => { try { item.fn(e); } catch (err) { MS.reportError(err); } } });
    const svgIcon = MS.icons && MS.icons[item.iconKey || item.label];
    if (item.wide) { // the tools the shop looks for first: a wide button with the full name
      const ic = el('span', { class: 'ic' }); if (svgIcon) ic.innerHTML = svgIcon;
      btn.append(ic, el('span', { class: 'wn' }, item.wide));
      bar.append(btn);
      continue;
    }
    if (svgIcon) {
      const ic = el('span', { class: 'ic' });
      ic.innerHTML = svgIcon;
      btn.append(ic, el('span', { class: 'nm' }, item.label));
    } else if (iconFile && fs.existsSync(iconFile)) {
      const img = el('img', { src: require('url').pathToFileURL(iconFile).href, alt: item.label });
      img.addEventListener('error', () => { img.replaceWith(el('span', { class: 'lbl' }, item.label)); });
      btn.append(img, el('span', {}, item.label));
    } else btn.append(el('span', { class: 'lbl' }, item.label));
    if (item.mode) modeButtons[item.mode] = btn;
    bar.append(btn);
  }
  MS.on('tool', (t) => { for (const [m, b] of Object.entries(modeButtons)) b.classList.toggle('active', m === t); });
  MS.toolbarCount = layout.filter((x) => !Array.isArray(x)).length;
})();

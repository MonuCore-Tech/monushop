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
    mirror() { MS.run('Mirror', () => { need(1, 'what to mirror'); const ids = T.layout.mirror(MS.doc, MS.sel); MS.select(ids); MS.status(`Mirrored copy made across the stone it sits on (${ids.length} piece(s)).`); }); },
    reverse() { MS.run('Flip Sides', () => { need(1, 'what to move'); T.layout.reverseFacings(MS.doc, MS.sel); MS.status('Moved to the other side of the stone.'); }); },
    distribute() { if (!MS.sel.length) { MS.status('Space Evenly: select what to distribute first.', true); return; } MS.canvas.setTool('distribute'); MS.status('Space Evenly: click the first point.'); },
    fillGreyscale(e) {
      MS.run('Auto Finish', () => {
        need(1, 'the art');
        if (e && e.shiftKey) { FT.removeFills(MS.doc, MS.sel); MS.status('Fills removed (hairline outlines).'); return; }
        const r = FT.fillGreyscale(MS.doc, MS.sel);
        if (r) MS.select([r.black, r.frost].filter((x) => x != null));
        MS.status('Auto Finish: largest shape Black, the rest combined as Frost.');
      });
    },
    knockOut() { MS.canvas.setTool('knockout'); MS.status('Show Polish: click a frost piece to knock it out (polish shows). Esc to stop.'); },
    bold(e) { MS.run('Bold', () => { need(1, 'the shapes'); const st = pr().boldStep || FT.BOLD_STEP; FT.bold(MS.doc, MS.sel, st, !!(e && e.shiftKey)); MS.status(`${e && e.shiftKey ? 'Thinned' : 'Bolded'} ${MS.fmt(st)} in per side. Re-apply the letter height after bolding lettering.`); }); },
    frostedOutline() { MS.run('Hard-Line Border', () => { need(1, 'the shape'); const m = FT.frostedOutline(MS.doc, MS.sel, pr().outlineBand || FT.BLAST_LINE); MS.status(`Frosted outline: ${m.length} black band(s), faces Frost.`); }); },
    async autoSize() {
      await MS.run('Size by Line', async () => {
        if (MS.sel.length < 2) throw new Error('Select the reference line first, then Shift-click the object.');
        const lineId = MS.sel[0];
        const objs = MS.sel.filter((id) => id !== lineId);
        const v = await askNumber('Size by Line', 'What should the reference line measure (inches)? 0 = just remove the line.', '');
        if (v == null) return;
        const k = FT.autoSize(MS.doc, lineId, objs, v);
        MS.select(objs.filter((id) => MS.doc.get(id)));
        const b = MS.selBox();
        MS.status(`Size by Line: scaled x${MS.fmt(k, 4)}${b ? `, now ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in` : ''}; reference line removed.`);
      });
    },
    blastable() { MS.run('Min Line', () => { need(1, 'the lines'); const n = FT.blastable(MS.doc, MS.sel, pr().hardLine || FT.BLAST_LINE); MS.status(`Min Line: ${n} line(s) set to ${MS.fmt(pr().hardLine || FT.BLAST_LINE)} in.`); }); },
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
    plotPage() { MS.run('Cut Page', () => { const r = prep.plotPage(MS.doc, MS.sel.length ? MS.sel : undefined); MS.sel = []; MS.changed(); MS.status(`Plot page "${r.name}" made with ${r.count} outline(s). Shading left off; lettering converted.`); }); },
    cutCheck() { MS.run('Cut Check', () => { const r = prep.cutCheck(MS.doc); MS.ui.message('Cut Check', r.report, true); MS.status(r.pass ? 'Cut Check: PASS - ready to cut.' : 'Cut Check: fix before cutting (see the report).', !r.pass); }); },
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
    async selectSmall() {
      await MS.run('Specks', async () => {
        const size = pr().speck || prep.SPECK;
        const sp = prep.specks(MS.doc, MS.sel.length ? MS.sel : undefined, size);
        if (!sp.length) { MS.status(`No pieces under ${MS.fmt(size)} in.`); return; }
        MS.select([...new Set(sp.map((s) => s.id))]);
        if (await MS.ui.confirm('Specks', `${sp.length} piece(s) are smaller than ${MS.fmt(size)} in both ways (selected now). Delete them?`, 'Delete them', 'Keep them')) {
          const n = prep.deleteSmall(MS.doc, undefined, size);
          MS.status(`${n} small piece(s) deleted.`);
        } else MS.status(`${sp.length} small piece(s) selected, not deleted.`);
      });
    },
    dxfFix() { MS.run('Join Lines', () => { const r = prep.dxfFix(MS.doc, MS.sel.length ? MS.sel : undefined, pr().dxfFixPasses); if (r && r.ids) MS.select(r.ids); MS.status(r.message || 'Join Lines done.'); MS.ui.message('Join Lines', r.message || 'Done.'); }); },
    dialog(name) { MS.run(name, () => MS.dialogs.open(name)); },
  };
  MS.tools = tools;

  // [icon file or null, short label, tooltip, onClick(e), tool mode id]
  const B = (icon, label, tip, fn, mode) => ({ icon, label, tip, fn, mode });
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
    B('InsertDesign', 'AL', 'Art Library: search the design library by number, name or subject', () => tools.dialog('insertDesign')),
    B('AddVase', 'VS', 'Vases: put vase art on the base beside the die, both sides', () => tools.dialog('addVase')),
    B('CeramicPhoto', 'PH', 'Photo Seat: white face with a 0.09 in black seat ring, optional photo', () => tools.dialog('ceramicPhoto')),
    B('MirrorObjects', 'MC', 'Mirror Copy: copy to the other side of the stone', () => tools.mirror()),
    B('ReverseFacings', 'FL', 'Flip Sides: move to the opposite side of the stone', () => tools.reverse()),
    B('QuickDistribute', 'SE', 'Space Evenly: then click two points; one object is centred, several get equal gaps', () => tools.distribute(), 'distribute'),
    ['Finishes'],
    B('FinishBlack', 'Blk', 'Black (key 0): blast / hard line', () => tools.applyFinish('Black')),
    B('FinishWhite', 'Wht', 'White (key 3): painted / lithochrome', () => tools.applyFinish('White')),
    B('FinishFrost', 'Fro', 'Frost (key 4)', () => tools.applyFinish('Frost')),
    B('FinishRockPitch', 'RP', 'Rock Pitch (key 5)', () => tools.applyFinish('Rock Pitch')),
    B('FinishPolish', 'Pol', 'Polish (key 6)', () => tools.applyFinish('Polish')),
    B('FinishRoughRock', 'RR', 'Rough Rock (key 7)', () => tools.applyFinish('Rough Rock')),
    B('FinishStarburst', 'SBu', 'Starburst (key 8)', () => tools.applyFinish('Starburst')),
    B('FillGreyscale', 'AF', 'Auto Finish: largest shape Black, rest Frost (Shift = remove fills)', (e) => tools.fillGreyscale(e)),
    B('KnockOut', 'SP', 'Show Polish: click frost pieces to knock them out, until Esc', () => tools.knockOut(), 'knockout'),
    B('BoldObject', 'TK', 'Thicken: 0.015 in per side per click (Shift = thinner)', (e) => tools.bold(e)),
    B('FrostedOutline', 'HB', 'Hard-Line Border: black 0.09 in band around the shape, face Frost', () => tools.frostedOutline()),
    B('AutoSize', 'SL', 'Size by Line: pick the reference line, Shift-pick the object, type what the line should measure', () => tools.autoSize()),
    B('Min Line', 'ML', 'Min Line: every selected line to the hard-line width (0.09 in)', () => tools.blastable()),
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
    B('PlotPage', 'CT', 'Cut Page: copy everything to a new PLOT page as plain outlines (shading left off)', () => tools.plotPage()),
    B('CutCheck', 'CC', 'Cut Check: open shapes, duplicates, specks, live text, photos - pass or fail', () => tools.cutCheck()),
    B('FindOpenShapes', 'OE', 'Open Ends: red dots on loose ends', () => tools.findOpen()),
    B('RemoveDuplicates', 'DB', 'Remove Doubles: removes stacked copies', () => tools.removeDuplicates()),
    B('SelectSmall', 'SK', 'Specks: pieces under 0.09 in; asks before deleting', () => tools.selectSmall()),
    B('DxfFix', 'JL', 'Join Lines: join and close imported line work, then Auto Finish', () => tools.dxfFix()),
    B('CutFile', 'CF', 'Cut File: write the HPGL .plt for the stencil cutter', () => tools.dialog('cutFile')),
    B(null, 'Send', 'Send to Cutter: cutter profile, port, send the job', () => tools.dialog('cutFile')),
  ];

  const bar = document.getElementById('toolbar');
  const modeButtons = {};
  for (const item of layout) {
    if (Array.isArray(item)) { bar.append(el('div', { class: 'sep' }, item[0])); continue; }
    const iconFile = item.icon ? path.join(iconDir, item.icon + '.ico') : null;
    const btn = el('button', { class: 'tool', title: item.tip, 'data-label': item.label, onclick: (e) => { try { item.fn(e); } catch (err) { MS.reportError(err); } } });
    const svgIcon = MS.icons && MS.icons[item.label];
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

'use strict';
// The full job from the brief, start to finish with no clicks: serp die on a base, SMITH panel, two
// lines of dates, a dogwood design, finishes, proof, cut file. Used by the acceptance suite and by the
// app's --smoke start-up check (which drives the same steps through the app window).
const fs = require('fs');
const path = require('path');
const { Doc } = require('./doc');
const G = require('./geom');
const SB = require('./tools/shape-builder');
const P = require('./tools/panels');
const L = require('./tools/lettering');
const A = require('./tools/art');
const FT = require('./tools/finish-tools');
const CH = require('./tools/chamfer');
const prep = require('./cut/prep');
const hpgl = require('./cut/hpgl');
const profiles = require('./cut/profiles');

/**
 * opts: { designFile (svg/dxf; MonuClip dogwood when the library is there), designName, outDir, profileId, font, log(fn) }
 * Returns { doc, steps:[{step, ok, detail}], files, cutCheck, hpglStats, errors }
 */
function runFullJob(opts = {}) {
  const outDir = opts.outDir || fs.mkdtempSync(path.join(require('os').tmpdir(), 'monushop-job-'));
  fs.mkdirSync(outDir, { recursive: true });
  const log = opts.log || (() => {});
  const steps = [];
  const errors = [];
  const files = {};
  const doc = new Doc();
  doc.meta.title = 'SMITH full job';
  const font = opts.font || 'MonuShop Block';
  const step = (name, fn) => {
    try { const detail = fn(); steps.push({ step: name, ok: true, detail: detail == null ? '' : String(detail) }); log(`ok   ${name} ${detail || ''}`); }
    catch (e) { steps.push({ step: name, ok: false, detail: e.message }); errors.push(`${name}: ${e.message}`); log(`FAIL ${name}: ${e.message}`); }
  };
  let panelGroup = null, dates = [], name = null, design = null;

  step('Stone Builder: serp die on a base', () => {
    const r = SB.buildStone(doc, { style: 'Serp Top', dieLength: 36, dieHeight: 20, dropL: 3, dropR: 3, baseLength: 48, baseHeight: 6, addVases: true });
    const b = G.bbox(doc.die(r.stoneId).path);
    return `stone ${r.stoneId}, die ${b.w} x ${b.h} in`;
  });
  step('Frosted Connector', () => { CH.applyConnector(doc, doc.die('1'), { inset: 2, depth: 1 }); return 'built'; });
  step('Lettering: SMITH', () => {
    name = L.addText(doc, { text: 'SMITH', font, capHeight: 2, x: 0, y: 12.6 });
    L.setLetterHeight(doc, [name.id], 2);
    L.setLetterStyle(doc, [name.id], 'vcut');
    return `cap ${require('./text').measureCap(name).toFixed(3)} in`;
  });
  step('Panels: Single Line around SMITH', () => {
    const res = P.buildPanel(doc, [name.id], { style: 'Single Line with Frost', shape: 'Rectangle', filled: false });
    panelGroup = res.groupId;
    return res.message;
  });
  step('Two lines of dates', () => {
    const a = L.addText(doc, { text: 'MAY 2, 1940 - JAN 5, 2020', font, capHeight: 1.25, x: 0, y: 9.4 });
    const b = L.addText(doc, { text: 'JUNE 9, 1942 - MAR 3, 2024', font, capHeight: 1.25, x: 0, y: 7 });
    dates = [a, b];
    L.setLetterStyle(doc, [a.id, b.id], 'frost', 0.09);
    P.spaceLines(doc, [a.id, b.id], 0.5);
    return 'spaced 0.5 in';
  });
  step('Art Library: dogwood', () => {
    if (!opts.designFile || !fs.existsSync(opts.designFile)) throw new Error('no design file');
    const text = fs.readFileSync(opts.designFile, 'utf8');
    const imp = A.loadArt(opts.designFile, text);
    // a 7 x 4.5 in spot under the dates (a guide box, removed after)
    const spot = doc.add({ type: 'shape', path: G.rect(-3.5, 1.2, 3.5, 5.7), stroke: { width: 0.003, color: '#000' }, name: 'design spot' });
    design = A.insertDesign(doc, imp.shapes, { targetId: spot.id, setFinishes: true, name: opts.designName || 'Dogwood', file: opts.designFile });
    doc.transaction('remove spot', () => doc.remove([spot.id]));
    return `${design.ids.length} pieces, scale ${design.scale.toFixed(3)}`;
  });
  step('Finishes', () => {
    const blk = doc.objects.filter((o) => o.finish === 'Black').length;
    const fro = doc.objects.filter((o) => o.finish === 'Frost').length;
    if (!blk || !fro) throw new Error('finishes missing');
    return `${blk} black, ${fro} frost pieces`;
  });
  step('Save job', () => {
    files.job = path.join(outDir, 'SMITH.monushop');
    fs.writeFileSync(files.job, doc.serialize());
    const back = Doc.parse(fs.readFileSync(files.job, 'utf8'));
    if (back.serialize() !== doc.serialize()) throw new Error('reopened job differs');
    return files.job;
  });
  step('Proof: PDF and JPG', () => {
    const pdf = require('./proof/pdf'), raster = require('./proof/raster'), rsvg = require('./proof/render-svg');
    files.proofSvg = path.join(outDir, 'SMITH proof.svg');
    fs.writeFileSync(files.proofSvg, rsvg.renderSvg(doc, { view: 'finish', title: 'SMITH' }));
    files.pdf = path.join(outDir, 'SMITH proof.pdf');
    fs.writeFileSync(files.pdf, pdf.exportPdf(doc, { view: 'finish', title: 'SMITH', lines: ['Serp top 36 x 20 on 48 x 6 base'] }));
    files.jpg = path.join(outDir, 'SMITH proof.jpg');
    fs.writeFileSync(files.jpg, raster.exportJpg(doc, { view: 'finish', dpi: 20 }));
    return 'written';
  });
  step('DXF export', () => {
    const dxf = require('./io/dxf');
    files.dxf = path.join(outDir, 'SMITH.dxf');
    fs.writeFileSync(files.dxf, dxf.exportDxf(doc));
    return 'written';
  });
  let check = null, stats = null;
  step('Cut Page + Cut Check', () => {
    const designPage = doc.pageIndex;
    prep.plotPage(doc);
    check = prep.cutCheck(doc);
    if (!check.pass) throw new Error(check.report.replace(/\n/g, '; '));
    doc.setPage(designPage);
    return 'PASS';
  });
  step('Cut File (HPGL)', () => {
    const plotIdx = doc.pages.findIndex((p) => p.name.startsWith('PLOT'));
    const cur = doc.pageIndex;
    doc.setPage(plotIdx);
    const paths = hpgl.collectCutPaths(doc);
    const prof = profiles.getProfile(opts.profileId || 'usb-roll-cutter');
    const out = hpgl.writeHpgl(paths, prof);
    doc.setPage(cur);
    files.plt = path.join(outDir, 'SMITH.plt');
    fs.writeFileSync(files.plt, out.text);
    stats = out.stats;
    return `${out.stats.paths} paths, ${out.stats.inches.toFixed(1)} in of cutting`;
  });
  void FT; void dates; void panelGroup;
  return { doc, steps, files, cutCheck: check, hpglStats: stats, errors, outDir };
}

module.exports = { runFullJob };

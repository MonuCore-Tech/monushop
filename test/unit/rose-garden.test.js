'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('path');
const {Doc,cut}=require('../../core');
test('Rose Garden editable proof survives a plot round trip without double cuts or slivers',()=>{
  require('../../core/fonts').loadFontFolder(path.join(__dirname,'../../fonts'));
  const doc=Doc.parse(require('fs').readFileSync(path.join(__dirname,'../fixtures/Rose-Garden.monushop'),'utf8'));
  assert.equal(doc.objects.length,321);
  cut.prep.plotPage(doc);
  const check=cut.prep.cutCheck(doc);
  assert.ok(check.pass,check.report);
  const out=cut.hpgl.writeHpgl(cut.hpgl.collectCutPaths(doc),cut.profiles.getProfile('usb-roll-cutter'));
  assert.ok(out.stats.paths>100);
});

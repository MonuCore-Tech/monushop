'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../../core');
const {fonts, Doc, geom:G, text:T} = core;
const native = require('../../core/monufont');
const L = core.tools.lettering;
const sample = () => ({format:'monufont',version:1,family:'MonuFont Prototype',unitsPerEm:1000,capHeight:1000,baseline:0,
 glyphs:{A:{advance:1000, contours:[[[100,0],[420,1000],[580,1000],[900,0],[720,0],[645,250],[355,250],[280,0]],[[408,390],[592,390],[500,705]]]}},provenance:'Original prototype geometry',readiness:'draft'});
test('import a Studio v1 file idempotently, keep separate revised geometry, and discover installed draft after restart', () => {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mnfnt-test-'));
 try {
  const src=path.join(root,'letter.mnfnt'), folder=path.join(root,'installed');
  fs.writeFileSync(src,JSON.stringify(sample()));
  const f=fonts.installMonuFont(src,folder);
  assert.equal(f.name,fonts.installMonuFont(src,folder).name);
  assert.equal(fs.readdirSync(folder).length,1);
  const edited=sample(); edited.glyphs.A.contours[0][2][0]=590;
  fs.writeFileSync(src,JSON.stringify(edited)); const g=fonts.installMonuFont(src,folder);
  assert.notEqual(f.name,g.name);
  fonts.registry.delete(f.name); fonts.registry.delete(g.name);
  assert.deepEqual(new Set(fonts.loadFontFolder(folder).loaded),new Set([f.name,g.name]));
  assert.notDeepEqual(fonts.getFont(f.name).layoutLine('A').path,fonts.getFont(g.name).layoutLine('A').path);
  assert.throws(()=>fonts.getFont(f.name).layoutLine('AB'),/Missing/);
  assert.equal(fonts.getFont(f.name).layoutLine('A A').advance,2.5);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});
test('live outline at exact cap height, counter preserved, saved job portable, missing glyph fails atomically', () => {
 const f=fonts.registerMonuFont(sample()), doc=new Doc();
 const t=L.addTrueText(doc,{text:'A A',font:f.name,x:0,y:0,align:'left',capHeight:2});
 const p=T.outline(t);
 assert.equal(G.bbox(p).h,2);
 assert.equal(T.measureCap(t),2);
 assert.equal(G.pointInPath(p,1,1),false); // hole in first A
 assert.equal(G.pointInPath(p,0.4,0.2),true);
 assert.throws(()=>L.retype(doc,t.id,'AB'),/Missing/);
 assert.equal(doc.get(t.id).text,'A A');
 assert.throws(()=>L.addTrueText(doc,{text:'BA',font:f.name}),/Missing/);
 assert.equal(doc.objects.length,1);
 const saved=doc.serialize(), data=JSON.parse(saved);
 assert.equal(data.version,2); assert.deepEqual(data.monuFonts[f.name],sample());
 fonts.registry.delete(f.name);
 assert.throws(()=>fonts.getFont(f.name),/Missing embedded/);
 const fresh=Doc.parse(saved);
 assert.deepEqual(T.outline(fresh.objects[0]),p);
 assert.equal(fresh.serialize(),saved);
 const changed=JSON.parse(saved); changed.monuFonts[f.name].glyphs.A.advance=999;
 assert.throws(()=>Doc.parse(changed),/identity/);
 delete changed.monuFonts; assert.throws(()=>Doc.parse(changed),/Missing embedded/);
 assert.throws(()=>L.textToShapes(fresh,fresh.objects[0]),/draft-only/);
 assert.throws(()=>core.io.dxf.exportDxf(fresh),/draft-only/);
 const ordinary=new Doc(); L.addTrueText(ordinary,{text:'SMITH'}); assert.equal(ordinary.toJSON().version,1);
});
test('reject oversized, malformed, foreign versions, nonfinite values and invalid contours',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mnfnt-invalid-'));
 try {
  const src=path.join(root,'bad.mnfnt');
  fs.writeFileSync(src,' '.repeat(native.MAX_BYTES+1));
  assert.throws(()=>fonts.loadFontFile(src),/4 MB/);
  for (const modify of [
    p=>p.version=2,p=>p.glyphs.B=p.glyphs.A,p=>p.glyphs.A.advance=Infinity,
    p=>p.glyphs.A.contours[0][0][0]=1001,p=>p.readiness='production',
    p=>p.glyphs.A.contours[0].pop()
  ]) {const p=sample(); modify(p); assert.throws(()=>native.wrap(p),/invalid/i);}
  assert.throws(()=>native.parse('{broken'),/Invalid/);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});

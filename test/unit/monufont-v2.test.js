'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), zlib=require('node:zlib');
const core=require('../../core'), native=require('../../core/monufont'), F=require('../../core/mnfnt-format');
const {fonts,Doc,text:T,geom:G}=core, L=core.tools.lettering;
function fixture(name){return native.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'../fixtures/monufont',name+'.mnfnt.gz'))).toString());}
test('actual Studio v2 exports: full alphabet, digits, punctuation, outlines and all-caps alias kerning',()=>{
 const mixed=fixture('Studio-Mixed'), caps=fixture('Studio-AllCaps');
 for(const p of [mixed,caps]){
  assert.equal(p.version,2);
  for(const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,!?-–éÉ')assert.ok(F.resolve(p,ch),ch);
  assert.ok(Object.keys(p.glyphs).length>200);
  assert.ok(Object.values(p.glyphs).some(g=>g.contours.some(c=>c.segments.some(s=>s.type==='Q'||s.type==='C'))));
 }
 const a=native.wrap(mixed), b=native.wrap(caps);
 assert.equal(a.caseMode,'mixed'); assert.equal(b.caseMode,'uppercase');
 assert.notDeepEqual(a.layoutLine('Smith 1941 – 2024').path,a.layoutLine('SMITH 1941 – 2024').path);
 assert.deepEqual(b.layoutLine('Smith 1941 – 2024'),b.layoutLine('SMITH 1941 – 2024'));
 assert.deepEqual(b.layoutLine('av'),b.layoutLine('AV'));
 const laid=F.layoutLine(caps,'av',0); assert.ok(Math.abs(laid.advance/caps.capHeight-b.layoutLine('AV').advance)<1e-10);
 assert.throws(()=>b.layoutLine('☃'),/Missing glyphs/);
});
test('v2 design embeds exact revisions, renders curves at physical cap height, reopens on fresh registry; draft-only manufacturing gates',()=>{
 const mixed=fonts.registerMonuFont(fixture('Studio-Mixed')), caps=fonts.registerMonuFont(fixture('Studio-AllCaps'));
 const doc=new Doc(), opts={text:'Smith 1941 – 2024',x:0,y:0,align:'left',capHeight:2};
 const a=L.addTrueText(doc,{...opts,font:mixed.name}), b=L.addTrueText(doc,{...opts,font:caps.name});
 assert.ok(Math.abs(T.measureCap(a)-2)<1e-8);
 assert.ok(Math.abs(T.measureCap(b)-2)<1e-8);
 const outlines=[T.outline(a),T.outline(b)];
 assert.notDeepEqual(outlines[0],outlines[1]);
 const saved=doc.serialize(), data=JSON.parse(saved);
 assert.equal(data.version,3); assert.equal(data.monuFonts[caps.name].caseMode,'uppercase');
 fonts.registry.delete(mixed.name); fonts.registry.delete(caps.name);
 const reopened=Doc.parse(saved);
 assert.deepEqual(reopened.objects.map(o=>T.outline(o)),outlines);
 assert.equal(reopened.serialize(),saved);
 assert.throws(()=>L.textToShapes(reopened,reopened.objects[0]),/draft-only/);
 assert.throws(()=>core.io.dxf.exportDxf(reopened),/draft-only/);
 data.version=2; assert.throws(()=>Doc.parse(JSON.stringify(data)));
 const bad=fixture('Studio-AllCaps'); bad.caseMode='bogus'; assert.throws(()=>native.wrap(bad),/case mode/i);
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Doc}=require('../../core/doc'), G=require('../../core/geom');
const CH=require('../../core/tools/chamfer'), SB=require('../../core/tools/shape-builder');
const HP=require('../../core/cut/hpgl');
for (const style of ['Serp Top','Roof Top','Oval Top','Flat Top']) test('Curved connector '+style,()=>{
 const d=new Doc();
 SB.buildStone(d,{style,dieLength:36,dieHeight:20,dropL:1.5,dropR:1.5});
 const die=d.die('1'), frost=CH.applyConnector(d,die,{});
 const line=d.objects.find(o=>o.part==='panel-connector'&&o.finish==='Black');
 assert.ok(line && line.group===frost.group);
 assert.ok(Math.abs(G.bbox(line.path).w-32.18)<.002);
 for(let x=-16;x<=16;x+=.5) {
   const y=G.topAt(die.path,x)-3;
   assert.ok(Math.abs(G.topAt(frost.path,x)-y)<.002);
   assert.ok(Math.abs(G.topAt(G.scaleAbout(frost.path,1,-1,0,0),x)+y-.75)<.002);
 }
 assert.equal(HP.collectCutPaths(d,[frost.id]).length,2);
 CH.applyConnector(d,die,{inset:3,drop:2,thickness:1,hardLine:.12});
 assert.equal(d.objects.filter(o=>o.part==='panel-connector').length,2);
 assert.throws(()=>CH.applyConnector(d,die,{drop:25}));
});
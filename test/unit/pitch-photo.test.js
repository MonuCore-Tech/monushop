'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Doc}=require('../../core/doc');
const G=require('../../core/geom');
const {renderSvg,drawItems,tileUV}=require('../../core/proof/render-svg');
test('Pitch photos stay visible on the base and only the outer edges of a polished die',()=>{
 const d=new Doc();
 d.add({type:'shape',part:'stone-die',finish:'Polish',path:G.rect(-18,0,18,20)});
 d.add({type:'shape',part:'stone-base',finish:'Rock Pitch',path:G.rect(-24,-6,24,0)});
 const opts={view:'granite',rockPitchSides:true,granite:{tileInches:12,
   finishes:{pitchH:'h.jpg',pitchV:'v.jpg',polish:'p.jpg',rough:'r.jpg'},
   pitch:{pitchH:{w:24,h:3},pitchV:{w:3,h:24}}}};
 const svg=renderSvg(d,opts);
 assert.match(svg,/granite-pitchH/);
 assert.match(svg,/granite-pitchV/);
 assert.doesNotMatch(svg,/quarry/);
 const sides=drawItems(d,opts).items.filter(i=>i.slot==='pitchV').map(tileUV);
 assert.equal(sides.length,2);
 for(const x of [-17.7,17.7])assert.equal(sides.filter(f=>f(x,10)).length,1);
 for(const f of sides)assert.equal(f(0,10),null);
 assert.doesNotMatch(renderSvg(d,{...opts,rockPitchSides:false}),/granite-pitchV/);
 assert.doesNotMatch(renderSvg(d),/granite-pitch/);
});

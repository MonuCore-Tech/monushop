(function(){
'use strict';
const F=MNFNT, $=id=>document.getElementById(id), NS='http://www.w3.org/2000/svg', copy=o=>structuredClone(o);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v)), round=n=>Math.round(n);
const el=(tag,attrs={})=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e};
const html=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
const blank=()=>({format:'monufont',version:2,family:'MonuFont Custom',caseMode:'mixed',fillRule:'evenodd',unitsPerEm:1000,baseline:0,capHeight:700,xHeight:500,ascender:900,descender:-250,tracking:0,glyphs:{' ':{advance:300,contours:[]}},kerning:[],license:{kind:'original',notice:'Original user-created outlines.',source:''},provenance:'Created in MonuFont Studio.',readiness:'draft'});
let project=blank(), selected='A', focus=null, drawing=null, dragging=null, zoom=1, history=[], future=[], extra=new Set(), importedRights=null, busy=false, dirty=false;
const svg=$('glyph'), guides=$('guides'), outline=$('outline'), handles=$('handles');
const actual=()=>F.glyphKey(project,selected);
const glyph=()=>project.glyphs[actual()];
function notify(msg,error=false){$('studioStatus').textContent=msg;$('studioStatus').classList.toggle('error',error)}
function safe(fn){try{fn()}catch(e){notify(e.message||String(e),true)}}
function remember(){history.push(copy(project));if(history.length>15)history.shift();future=[];dirty=true;}
function change(fn){remember();try{fn();redraw()}catch(e){project=history.pop();redraw();throw e}}
function pointList(g){if(!g)return [];return g.contours.flatMap(c=>[c.start,...c.segments.flatMap(s=>s.type==='C'?[s.c1,s.c2,s.to]:s.type==='Q'?[s.control,s.to]:[s.to])])}
function bounds(g){const p=pointList(g);if(!p.length)return {minX:0,maxX:0,minY:0,maxY:0};return {minX:Math.min(...p.map(x=>x[0])),maxX:Math.max(...p.map(x=>x[0])),minY:Math.min(...p.map(x=>x[1])),maxY:Math.max(...p.map(x=>x[1]))}}
function movePoints(g,dx,dy){for(const p of pointList(g)){p[0]=clamp(p[0]+dx,-8000,8000);p[1]=clamp(p[1]+dy,-8000,8000)}}
function view(){
 const b=bounds(glyph()), margin=170, minX=Math.min(0,b.minX)-margin,maxX=Math.max(glyph()?.advance||project.capHeight,b.maxX)+margin;
 const top=Math.max(project.ascender,b.maxY,project.capHeight)+margin,bottom=Math.min(project.descender,b.minY)-margin;
 const w=Math.max(500,maxX-minX),h=Math.max(600,top-bottom),cx=(minX+maxX)/2,cy=-(top+bottom)/2;
 svg.setAttribute('viewBox',[cx-w/(2*zoom),cy-h/(2*zoom),w/zoom,h/zoom].join(' '));
}
function updateGrid(){
 const chars=$('glyphSet').value==='defined'?Object.keys(project.glyphs).sort((a,b)=>a.codePointAt(0)-b.codePointAt(0)):
 $('glyphSet').value==='latin'?F.REPERTOIRE:[...F.BASIC];
 const list=[...new Set([...chars,...extra,selected])];const frag=document.createDocumentFragment();
 for(const ch of list){const r=F.resolve(project,ch),b=html('button');b.type='button';b.className='glyph-tile'+(!r?' empty':'')+(r&&r.key!==ch?' alias':'');b.title=(ch===' '?'Space':ch)+' · U+'+ch.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')+(r&&r.key!==ch?' → '+r.key:'');b.setAttribute('aria-label',ch===' '?'Space':ch);b.setAttribute('data-char',ch);b.setAttribute('aria-pressed',String(ch===selected));
   if(r?.glyph.contours.length){const g=r.glyph, box=bounds(g),w=Math.max(1,box.maxX-box.minX),h=Math.max(1,box.maxY-box.minY),thumbnail=el('svg',{viewBox:[box.minX-w*.08,-box.maxY-h*.08,w*1.16,h*1.16].join(' '),'aria-hidden':'true'});thumbnail.append(el('path',{d:F.svgPath(g.contours),fill:'#263a2c','fill-rule':project.fillRule}));b.append(thumbnail)}else{const sp=html('span',ch===' '?'␣':ch);sp.className='glyph-placeholder';b.append(sp);}
   b.append(html('small',ch===' '?'space':ch));b.onclick=()=>{if(drawing){notify('Close or cancel the current contour before changing glyphs.',true);return}selected=ch;focus=null;zoom=1;$('qcStatus').textContent='';redraw()};frag.append(b);
 }
 $('glyphGrid').replaceChildren(frag);
}
function pointOf(f=focus){if(!f)return null;const g=glyph(),c=g?.contours[f.c];return f.s===-1?c?.start:c?.segments[f.s]?.[f.key]}
function controls(){
 const g=glyph(),b=bounds(g),p=pointOf();
 $('glyphTitle').textContent=selected===' '?'Space':selected;
 $('glyphAlias').textContent=actual()!==selected?'→ '+actual()+' (all-caps alias)':('U+'+selected.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'));
 $('advance').value=g?.advance??project.capHeight;$('leftBearing').value=b.minX;$('rightBearing').value=(g?.advance??project.capHeight)-b.maxX;
 $('leftBearing').disabled=!g?.contours.length;$('rightBearing').disabled=!g?.contours.length;
 $('nodeX').value=p?p[0]:'';$('nodeY').value=p?p[1]:'';$('nodeX').disabled=$('nodeY').disabled=!p;
 $('undo').disabled=!history.length||!!drawing;$('redo').disabled=!future.length||!!drawing;$('closeContour').disabled=!drawing||drawing.segments.length<2;$('cancelContour').disabled=!drawing;
 $('newContour').disabled=!!drawing;$('splitNode').disabled=!focus||focus.s<0||!!drawing;$('convertNode').disabled=!focus||focus.s<0||!!drawing;$('deleteNode').disabled=!focus||focus.s<0||!!drawing;$('deleteContour').disabled=!focus||!!drawing;
 $('toolHint').textContent=drawing?(drawing.start?'Click to add '+$('segmentType').selectedOptions[0].textContent.toLowerCase()+' segments, then Close contour.':'Click the canvas to start a contour.'):'Drag orange anchors and blue Bézier controls; select a node for numeric editing, splitting or conversion.';
 $('fontname').value=project.family;$('caseMode').value=project.caseMode;$('fillRule').value=project.fillRule;$('reverseContour').disabled=!focus||!!drawing;
 for(const id of ['capHeight','xHeight','ascender','descender','tracking'])$(id).value=project[id];
 $('sourceLabel').textContent=project.provenance;
 $('coverageLabel').textContent=Object.keys(project.glyphs).length+' drawn · '+(project.caseMode==='uppercase'?'all caps':'mixed case');
 $('kernCount').textContent=project.kerning.length+' kerning pairs';
}
function drawCanvas(keepView=false){
 if(!keepView)view();
 const g=glyph(),vb=svg.viewBox.baseVal,x=vb.x,w=vb.width;const px=Math.max(2,vb.width/Math.max(svg.clientWidth,300)),r=Math.max(3,4.5*px);
 guides.replaceChildren();outline.replaceChildren();handles.replaceChildren();
 for(const [y,label,color,dash] of [[0,'BASELINE','#516a59',''],[project.capHeight,'CAP HEIGHT','#b7602e','6 5'],[project.xHeight,'X-HEIGHT','#8fa1a6','4 4'],[project.ascender,'ASCENDER','#c3c9c1','3 4'],[project.descender,'DESCENDER','#c3c9c1','3 4']]){
  const line=el('line',{x1:x,y1:-y,x2:x+w,y2:-y,stroke:color,'stroke-dasharray':dash,'vector-effect':'non-scaling-stroke','stroke-width':1});
  const labelEl=el('text',{x:x+7*px,y:-y-5*px,style:'font-size:'+Math.max(11,9*px)+'px'});labelEl.textContent=label;guides.append(line,labelEl)
 }
 for(const [a,label] of [[0,'LEFT'],[g?.advance??project.capHeight,'ADVANCE']]){
  guides.append(el('line',{x1:a,y1:vb.y,x2:a,y2:vb.y+vb.height,stroke:'#94a299','stroke-dasharray':'4 4','vector-effect':'non-scaling-stroke'}));const t=el('text',{x:a+5*px,y:vb.y+15*px,style:'font-size:'+Math.max(11,9*px)+'px'});t.textContent=label;guides.append(t)
 }
 if(g?.contours.length)outline.append(el('path',{d:F.svgPath(g.contours),fill:'#35493b','fill-rule':project.fillRule,stroke:'#203d2f','stroke-width':1,'vector-effect':'non-scaling-stroke',opacity:.92}));
 if(drawing?.start){const d='M'+drawing.start[0]+' '+-drawing.start[1]+drawing.segments.map(s=>s.type+(s.type==='Q'?s.control[0]+' '+-s.control[1]+' ':s.type==='C'?s.c1[0]+' '+-s.c1[1]+' '+s.c2[0]+' '+-s.c2[1]+' ':'')+s.to[0]+' '+-s.to[1]).join('');outline.append(el('path',{d,fill:'none',stroke:'#b7602e','stroke-width':2,'vector-effect':'non-scaling-stroke'}));for(const p of [drawing.start,...drawing.segments.map(s=>s.to)])outline.append(el('circle',{cx:p[0],cy:-p[1],r,fill:'#b7602e'}))}
 if(!g||drawing)return;
 function handle(p,c,s,key,control=false){
  const isSelected=focus&&focus.c===c&&focus.s===s&&focus.key===key;
  const node=el('circle',{cx:p[0],cy:-p[1],r:control?r*.75:r,class:(control?'control':'anchor')+(isSelected?' selected-node':''),'data-contour':c,'data-segment':s,'data-point':key});
  node.addEventListener('pointerdown',ev=>{ev.stopPropagation();ev.preventDefault();focus={c,s,key};remember();dragging={...focus,pointer:ev.pointerId};svg.setPointerCapture(ev.pointerId);controls();drawCanvas(true)});handles.append(node);
 }
 g.contours.forEach((c,ci)=>{
  handle(c.start,ci,-1,'start');let prev=c.start;
  c.segments.forEach((s,i)=>{
   if(s.type==='Q'){handles.append(el('path',{d:'M'+prev[0]+' '+-prev[1]+'L'+s.control[0]+' '+-s.control[1]+'L'+s.to[0]+' '+-s.to[1],fill:'none',stroke:'#277e9f','stroke-dasharray':'3 3','vector-effect':'non-scaling-stroke'}));handle(s.control,ci,i,'control',true)}
   if(s.type==='C'){handles.append(el('path',{d:'M'+prev[0]+' '+-prev[1]+'L'+s.c1[0]+' '+-s.c1[1]+'M'+s.to[0]+' '+-s.to[1]+'L'+s.c2[0]+' '+-s.c2[1],fill:'none',stroke:'#277e9f','stroke-dasharray':'3 3','vector-effect':'non-scaling-stroke'}));handle(s.c1,ci,i,'c1',true);handle(s.c2,ci,i,'c2',true)}
   handle(s.to,ci,i,'to');prev=s.to;
  })
 });
}
function canvasPoint(ev){const m=svg.getScreenCTM();if(!m)throw Error('Canvas unavailable.');const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(m.inverse());return [clamp(round(p.x),-8000,8000),clamp(round(-p.y),-8000,8000)]}
const lerp=(a,b,t)=>a.map((v,i)=>round(v+(b[i]-v)*t));
function segment(type,from,to){if(type==='L')return {type,to};if(type==='Q')return {type,control:lerp(from,to,.5),to};return {type,c1:lerp(from,to,1/3),c2:lerp(from,to,2/3),to}}
svg.addEventListener('pointerdown',ev=>safe(()=>{if(!drawing){focus=null;controls();drawCanvas(true);return}const p=canvasPoint(ev);if(!drawing.start)drawing.start=p;else drawing.segments.push(segment($('segmentType').value,drawing.segments.at(-1)?.to||drawing.start,p));controls();drawCanvas(true)}));
svg.addEventListener('pointermove',ev=>{if(!dragging)return;const p=pointOf(dragging);if(!p)return;const q=canvasPoint(ev);p[0]=q[0];p[1]=q[1];drawCanvas(true);$('nodeX').value=p[0];$('nodeY').value=p[1]});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(ev,()=>{if(dragging){dragging=null;redraw()}});
function preview(){
 const text=$('studioSample').value.slice(0,240),missing=F.missing(project,text),target=$('letterProof');target.replaceChildren();
 $('previewStatus').textContent=missing.length?'Missing glyphs: '+missing.map(ch=>JSON.stringify(ch)).join(', '):'Native outline proof · '+(project.caseMode==='uppercase'?'lowercase maps to uppercase':'mixed case');
 if(missing.length){target.setAttribute('viewBox','0 0 800 180');let t=el('text',{x:400,y:90,'text-anchor':'middle','font-size':20,fill:'#ddd'});t.textContent='Draw or import the missing characters to preview.';target.append(t);return}
 const lines=text.split('\n'), actualLines=lines.map(t=>F.layoutLine(project,t));
 const lineHeight=Math.max(project.ascender-project.descender,project.capHeight*1.4),maxWidth=Math.max(1,...actualLines.map(l=>l.advance));
 const xpad=Math.max(project.capHeight*.15,60),h=project.ascender-project.descender+(lines.length-1)*lineHeight;
 target.setAttribute('viewBox',[-xpad,-project.ascender-xpad,maxWidth+2*xpad,h+2*xpad].join(' '));
 actualLines.forEach((l,i)=>l.placements.forEach(p=>target.append(el('path',{d:F.svgPath(p.glyph.contours,p.x+(maxWidth-l.advance)/2,i*lineHeight),fill:'#eeeddf','fill-rule':project.fillRule}))));
}
function redraw(){controls();updateGrid();drawCanvas();preview()}
function newP(p){project=F.validate(p);history=[];future=[];extra=new Set();focus=null;drawing=null;selected='A';zoom=1;dirty=false;redraw()}
function confirmReplace(){return !dirty||window.confirm('Discard unsaved Studio edits and open a different font?')}
$('undo').onclick=()=>{if(!history.length)return;future.push(copy(project));project=history.pop();focus=null;redraw();notify('Undid edit.')};
$('redo').onclick=()=>{if(!future.length)return;history.push(copy(project));project=future.pop();focus=null;redraw();notify('Redid edit.')};
$('zoomIn').onclick=()=>{zoom=clamp(zoom*1.25,.5,5);drawCanvas()};$('zoomOut').onclick=()=>{zoom=clamp(zoom/1.25,.5,5);drawCanvas()};$('fit').onclick=()=>{zoom=1;drawCanvas()};
$('glyphSet').onchange=updateGrid;
$('addChar').onclick=()=>safe(()=>{const ch=$('customChar').value;if(!F.isChar(ch))throw Error('Enter exactly one printable Unicode character.');if(drawing)throw Error('Close the current contour first.');extra.add(ch);selected=ch;focus=null;zoom=1;redraw();notify('Selected '+ch+'. Draw or copy its outline.')});
$('newContour').onclick=()=>{drawing={start:null,segments:[]};focus=null;controls();drawCanvas(true)};
$('closeContour').onclick=()=>safe(()=>{if(!drawing?.start||drawing.segments.length<2)throw Error('Draw at least two segments before closing.');const c=copy(drawing);drawing=null;change(()=>{const key=actual();const g=project.glyphs[key]||{advance:project.capHeight,contours:[]};g.contours.push(c);project.glyphs[key]=g;focus={c:g.contours.length-1,s:-1,key:'start'}});notify('Closed contour added.')});
$('cancelContour').onclick=()=>{drawing=null;focus=null;redraw()};
$('splitNode').onclick=()=>safe(()=>{const f=focus;if(!f||f.s<0)return;change(()=>{const c=glyph().contours[f.c],s=c.segments[f.s],a=f.s?c.segments[f.s-1].to:c.start,b=s.to;let s1,s2;
 if(s.type==='L'){const mid=lerp(a,b,.5);s1={type:'L',to:mid};s2={type:'L',to:b}}
 else if(s.type==='Q'){const ab=lerp(a,s.control,.5),bc=lerp(s.control,b,.5),mid=lerp(ab,bc,.5);s1={type:'Q',control:ab,to:mid};s2={type:'Q',control:bc,to:b}}
 else {const ab=lerp(a,s.c1,.5),bc=lerp(s.c1,s.c2,.5),cd=lerp(s.c2,b,.5),abc=lerp(ab,bc,.5),bcd=lerp(bc,cd,.5),mid=lerp(abc,bcd,.5);s1={type:'C',c1:ab,c2:abc,to:mid};s2={type:'C',c1:bcd,c2:cd,to:b}}
 c.segments.splice(f.s,1,s1,s2);focus={c:f.c,s:f.s,key:'to'}});
});
$('convertNode').onclick=()=>safe(()=>{const f=focus;if(!f||f.s<0)return;change(()=>{const c=glyph().contours[f.c],s=c.segments[f.s],a=f.s?c.segments[f.s-1].to:c.start;c.segments[f.s]=segment($('segmentType').value,a,s.to);focus={c:f.c,s:f.s,key:'to'}})});
$('deleteNode').onclick=()=>safe(()=>{const f=focus;if(!f||f.s<0)return;change(()=>{const c=glyph().contours[f.c];if(c.segments.length<=2)throw Error('Delete the contour instead of leaving an incomplete outline.');c.segments.splice(f.s,1);focus=null})});
$('deleteContour').onclick=()=>safe(()=>{const f=focus;if(!f)return;change(()=>{const g=glyph();g.contours.splice(f.c,1);if(!g.contours.length&&!/^\p{Zs}$/u.test(actual())){delete project.glyphs[actual()];project.kerning=project.kerning.filter(k=>k.left!==actual()&&k.right!==actual())}focus=null})});
$('fillRule').onchange=()=>safe(()=>{const value=$('fillRule').value;change(()=>project.fillRule=value);notify('Fill behavior updated. Reverse a contour to change its winding if needed.')});
$('reverseContour').onclick=()=>safe(()=>{if(!focus)return;const f=focus;change(()=>{const c=glyph().contours[f.c],segs=c.segments;const pts=[c.start,...segs.map(s=>s.to)],last=pts.at(-1);c.start=last;c.segments=segs.map((s,i)=>s.type==='L'?{type:'L',to:pts[i]}:s.type==='Q'?{type:'Q',control:s.control,to:pts[i]}:{type:'C',c1:s.c2,c2:s.c1,to:pts[i]}).reverse();focus=null})});
$('clearGlyph').onclick=()=>safe(()=>{if(!glyph())return;change(()=>{delete project.glyphs[actual()];project.kerning=project.kerning.filter(k=>k.left!==actual()&&k.right!==actual());focus=null});notify('Glyph cleared. Undo restores it.')});
$('copyGlyph').onclick=()=>safe(()=>{const r=F.resolve(project,$('copyFrom').value);if(!r)throw Error('Source glyph is missing.');change(()=>{project.glyphs[actual()]=copy(r.glyph);focus=null});notify('Copied '+r.key+' to '+actual()+'.')});
function number(id,min,max){const raw=$(id).value,n=Number(raw);if(raw.trim()===''||!Number.isInteger(n)||n<min||n>max)throw Error('Enter a whole number from '+min+' to '+max+'.');return n}
$('advance').onchange=()=>safe(()=>{const n=number('advance',0,8000);if(!glyph())throw Error('Draw or copy this glyph before changing its advance.');change(()=>glyph().advance=n)});
$('leftBearing').onchange=()=>safe(()=>{const n=number('leftBearing',-8000,8000),g=glyph();if(!g)return;const dx=n-bounds(g).minX;change(()=>movePoints(g,dx,0))});
$('rightBearing').onchange=()=>safe(()=>{const n=number('rightBearing',-8000,8000),g=glyph();if(!g)return;const adv=n+bounds(g).maxX;if(adv<0||adv>8000)throw Error('Resulting advance must be 0–8000.');change(()=>g.advance=adv)});
for(const [id,index] of [['nodeX',0],['nodeY',1]])$(id).onchange=()=>safe(()=>{const p=pointOf(),n=number(id,-8000,8000);if(p)change(()=>p[index]=n)});
svg.addEventListener('keydown',ev=>{if(!focus||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key))return;ev.preventDefault();safe(()=>{const p=pointOf();if(!p)return;const d=ev.shiftKey?10:1;change(()=>{p[0]=clamp(p[0]+(ev.key==='ArrowLeft'?-d:ev.key==='ArrowRight'?d:0),-8000,8000);p[1]=clamp(p[1]+(ev.key==='ArrowDown'?-d:ev.key==='ArrowUp'?d:0),-8000,8000)})})});
$('fontname').onchange=()=>safe(()=>{const value=$('fontname').value.trim();if(!value||value.length>80)throw Error('Enter a family name.');change(()=>project.family=value)});
$('caseMode').onchange=()=>safe(()=>{const value=$('caseMode').value;change(()=>{project.caseMode=value;focus=null});notify(value==='uppercase'?'All caps enabled: lowercase maps to its uppercase glyph; original lowercase outlines are retained.':'Mixed case enabled: each character uses its own outline.')});
for(const [id,min,max] of [['capHeight',100,4000],['xHeight',50,4000],['ascender',100,8000],['descender',-8000,0],['tracking',-1000,4000]])$(id).onchange=()=>safe(()=>{const n=number(id,min,max);if(id==='ascender'&&n<project.capHeight)throw Error('Ascender must be at least the cap height.');change(()=>{project[id]=n;if(id==='capHeight'&&project.ascender<n)project.ascender=n})});
$('studioSample').oninput=preview;
function chosenPair(){const a=$('kernLeft').value,b=$('kernRight').value;if(!F.isChar(a)||!F.isChar(b))throw Error('Enter one character per kerning field.');const l=F.glyphKey(project,a),r=F.glyphKey(project,b);if(!project.glyphs[l]||!project.glyphs[r])throw Error('Both glyphs must exist.');return [l,r]}
function refreshPair(){try{const [l,r]=chosenPair();$('kernValue').value=project.kerning.find(k=>k.left===l&&k.right===r)?.value||0}catch(_){$('kernValue').value=0}}
$('kernLeft').onchange=$('kernRight').onchange=refreshPair;
$('saveKern').onclick=()=>safe(()=>{const [left,right]=chosenPair(),value=number('kernValue',-4000,4000);change(()=>{project.kerning=project.kerning.filter(k=>k.left!==left||k.right!==right);if(value)project.kerning.push({left,right,value})});notify('Kerning '+left+right+' set to '+value+'.')});
$('removeKern').onclick=()=>safe(()=>{const [left,right]=chosenPair();change(()=>project.kerning=project.kerning.filter(k=>k.left!==left||k.right!==right));refreshPair();notify('Kerning pair removed.')});
function exportProject(){if(busy)throw Error('Wait for the current font to finish loading.');if(drawing)throw Error('Close or cancel the current contour first.');const p=F.validate(project),raw=JSON.stringify(p,null,2);if(new TextEncoder().encode(raw).length>F.MAX_BYTES)throw Error('Project is over 4 MB.');return {p,raw}}
$('save').onclick=()=>safe(()=>{const {p,raw}=exportProject();const url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=html('a');a.href=url;a.download=p.family.replace(/[^\p{L}\p{N}_-]+/gu,'-')+'.mnfnt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);dirty=false;notify('Saved '+Object.keys(p.glyphs).length+' glyphs · '+p.caseMode+' · .mnfnt v2. Draft only.')});
$('newProject').onclick=()=>{if(confirmReplace()){newP(blank());notify('Blank family created. Draw outlines or copy an existing glyph.')}};
$('open').onclick=()=>{if(confirmReplace())$('file').click()};
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>F.MAX_BYTES)throw Error('Project is over 4 MB.');const raw=JSON.parse(await file.text());newP(raw.version===1?F.upgradeV1(raw):raw);notify(raw.version===1?'Opened legacy v1; save converts it to v2.':'Opened .mnfnt v2 successfully.')}catch(e){notify(e.message,true)}finally{$('file').value=''}};
// OpenType parsing is local. Only the selected Unicode repertoire is imported; absent glyphs remain absent.
function fromOpenType(bytes,rights,sourceName,family){
 if(bytes.byteLength>16*1024*1024)throw Error('Font files must be at most 16 MB.');
 const font=opentype.parse(bytes),upm=font.unitsPerEm;if(!Number.isFinite(upm)||upm<16)throw Error('Invalid font units.');
 const factor=1000/upm,n=v=>clamp(round(v*factor),-8000,8000),pos=(x,y)=>[n(x),n(y)];
 const p=blank();p.family=family;p.fillRule='nonzero';p.license=rights;p.provenance='Derived from '+sourceName+'; imported Latin and common inscription characters.';
 const H=font.charToGlyph('H').getBoundingBox();const X=font.charToGlyph('x').getBoundingBox();
 p.capHeight=clamp(n(H.y2-H.y1)||n(font.tables.os2?.sCapHeight)||700,100,4000);
 p.xHeight=clamp(n(X.y2-X.y1)||n(font.tables.os2?.sxHeight)||500,50,4000);
 p.ascender=clamp(n(font.ascender)||900,p.capHeight,8000);p.descender=clamp(n(font.descender)||-250,-8000,0);
 p.glyphs={};const imported=new Map();
 const chars=[...new Set([...F.REPERTOIRE,...Array.from({length:128},(_,i)=>String.fromCodePoint(0x100+i))])];
 for(const ch of chars){
  if(!F.isChar(ch)||!font.charToGlyphIndex(ch))continue;const g=font.charToGlyph(ch),contours=[];let c=null;
  const finish=()=>{if(c?.segments.length)contours.push(c);c=null};
  for(const cmd of g.path.commands){
   if(cmd.type==='M'){finish();c={start:pos(cmd.x,cmd.y),segments:[]}}
   else if(cmd.type==='Z')finish();
   else if(c){const to=pos(cmd.x,cmd.y);if(cmd.type==='L')c.segments.push({type:'L',to});else if(cmd.type==='Q')c.segments.push({type:'Q',control:pos(cmd.x1,cmd.y1),to});else if(cmd.type==='C')c.segments.push({type:'C',c1:pos(cmd.x1,cmd.y1),c2:pos(cmd.x2,cmd.y2),to})}
  }finish();
  if(!contours.length&&!/^\p{Zs}$/u.test(ch))continue;
  const advance=clamp(n(g.advanceWidth||0),0,8000);if(!contours.length&&!advance)continue;
  p.glyphs[ch]={advance,contours};imported.set(ch,g);
 }
 if(!p.glyphs[' '])p.glyphs[' ']={advance:300,contours:[]};
 for(const [l,a] of imported)for(const [r,b] of imported){const value=clamp(n(font.getKerningValue(a,b)||0),-4000,4000);if(value&&p.kerning.length<F.MAX_KERN)p.kerning.push({left:l,right:r,value})}
 return F.validate(p)
}
const starters=FONT_CATALOG;for(const f of starters){const o=html('option',f.name+' · '+f.style);o.value=f.id;$('starter').append(o)}
$('starter').value='montserrat';
async function loadStarter(first=false,id=null){if(busy)return false;if(!first&&!confirmReplace())return false;if(id)$('starter').value=id;busy=true;$('loadStarter').disabled=true;try{const f=starters.find(x=>x.id===$('starter').value)||starters[0];notify('Loading licensed starter '+f.name+'…');const resp=await fetch(f.font);if(!resp.ok)throw Error('Starter could not be loaded.');const bytes=await resp.arrayBuffer();newP(fromOpenType(bytes,{kind:'ofl',notice:f.license,source:f.source},f.name,'MonuFont Custom '+String(starters.indexOf(f)+1).padStart(2,'0')+' Draft')); notify('Starter loaded. Edit any glyph, metrics or kerning; save as .mnfnt.');return true}
 catch(e){notify(e.message,true);return false}finally{busy=false;$('loadStarter').disabled=false}}
$('loadStarter').onclick=()=>loadStarter();
$('importFont').onclick=()=>{if(confirmReplace()){$('rightsConfirm').checked=false;$('rightsNotice').value='';$('rightsSource').value='';$('rightsDialog').showModal()}};
$('cancelRights').onclick=()=>$('rightsDialog').close();
$('pickFont').onclick=()=>safe(()=>{if(!$('rightsConfirm').checked||!$('rightsNotice').value.trim())throw Error('Rights declaration and notice are required.');importedRights={kind:$('rightsKind').value,notice:$('rightsNotice').value,source:$('rightsSource').value};$('rightsDialog').close();$('fontFile').click()});
$('fontFile').onchange=async()=>{const file=$('fontFile').files[0];if(!file)return;try{if(!importedRights)throw Error('Declare modification rights first.');if(file.size>16*1024*1024)throw Error('Font files must be at most 16 MB.');newP(fromOpenType(await file.arrayBuffer(),importedRights,file.name,'MonuFont Custom Imported'));notify('Imported '+Object.keys(project.glyphs).length+' characters. Review the license and rename the derivative before distribution.')}catch(e){notify(e.message,true)}finally{$('fontFile').value='';importedRights=null}};
$('licenseInfo').onclick=()=>{$('projectSource').textContent=project.provenance+' · '+project.license.kind+' · '+project.license.source;$('projectNotice').textContent=project.license.notice;$('projectLicense').showModal()};
$('closeLicense').onclick=()=>$('projectLicense').close();
// Directional ray sampling estimates small filled strokes and interior gaps; never a fabrication certificate.
function flatten(c){const result=[c.start];let a=c.start;for(const s of c.segments){if(s.type==='L')result.push(s.to);else for(let j=1;j<=16;j++){const t=j/16,u=1-t;result.push(s.type==='Q'?a.map((v,i)=>u*u*v+2*u*t*s.control[i]+t*t*s.to[i]):a.map((v,i)=>u*u*u*v+3*u*u*t*s.c1[i]+3*u*t*t*s.c2[i]+t*t*t*s.to[i]))}a=s.to}result.push(c.start);return result}
$('screenGlyph').onclick=()=>safe(()=>{const g=glyph(),height=Number($('physicalCap').value);if(!g?.contours.length||!Number.isFinite(height)||height<=0||height>30)throw Error('Select a drawn glyph and a valid physical cap height.');const b=bounds(g),lines=g.contours.map(flatten);let min=Infinity;
 for(const axis of [0,1]){const lo=axis?b.minY:b.minX,hi=axis?b.maxY:b.maxX;for(let j=1;j<48;j++){const q=lo+(hi-lo)*(j+.5)/49,inter=[];for(const line of lines)for(let i=1;i<line.length;i++){const a=line[i-1],z=line[i];if((a[axis]<=q&&z[axis]>q)||(z[axis]<=q&&a[axis]>q))inter.push(a[1-axis]+(q-a[axis])/(z[axis]-a[axis])*(z[1-axis]-a[1-axis]))}inter.sort((a,b)=>a-b);for(let i=1;i<inter.length;i++){const n=(inter[i]-inter[i-1])*height/project.capHeight;if(n>1e-6)min=Math.min(min,n)}}}
 const risky=min<.09;$('qcStatus').classList.toggle('qc-warning',risky);$('qcStatus').textContent=Number.isFinite(min)?'Smallest sampled stroke/gap: '+min.toFixed(3)+'″ at '+height+'″ caps. '+(risky?'Potential detail below 0.09″.':'No sub-0.09″ feature found by these scans.')+' Approximate screening only; physical test required.':'No usable cross sections. Review the outline.';
});
// Optional host transport. The editor, catalog, project validation and export are identical on web and desktop.
window.MonuFontStudio=Object.freeze({async editStarter(id){
 if(!starters.some(f=>f.id===id))return false;
 const loaded=await loadStarter(false,id);
 if(loaded)$('studio').scrollIntoView({block:'start'});
 return loaded;
}});
const host=window.monufontDesktop;
if(host){
 const actions=$('save').parentElement;
 const install=html('button','Use in MonuDraft');install.id='installDesktop';install.className='primary';
 const select=html('select');select.id='installedDesktop';select.setAttribute('aria-label','Installed MonuFont projects');
 const edit=html('button','Edit installed font');edit.id='editInstalledDesktop';
 actions.append(install,select,edit);
 async function refreshInstalled(){
  const fonts=await host.list();
  select.replaceChildren(html('option','Installed fonts…'));select.firstChild.value='';
  for(const f of fonts){const o=html('option',f.family+' · '+f.caseMode+' · '+f.digest.slice(0,8));o.value=f.digest;select.append(o)}
  edit.disabled=!fonts.length;
 }
 install.onclick=async()=>{
  install.disabled=true;
  try{
   const {p,raw}=exportProject();const result=await host.install(raw);
   dirty=false;notify('Installed '+p.family+' · '+p.caseMode+' in MonuDraft. Draft only; use it from the Font selector.');
   await refreshInstalled();select.value=result.digest;
  }catch(e){notify(e.message||String(e),true)}finally{install.disabled=false}
 };
 edit.onclick=async()=>{
  if(!select.value||busy||!confirmReplace())return;
  try{const raw=JSON.parse(await host.open(select.value));newP(raw.version===1?F.upgradeV1(raw):raw);notify('Opened installed revision. Editing creates a new revision; previous designs retain their font.')}
  catch(e){notify(e.message||String(e),true)}
 };
 refreshInstalled().catch(e=>notify(e.message||String(e),true));
 // Electron asks before allowing a dirty editor window to close, including on app exit.
 window.addEventListener('beforeunload',e=>{if(dirty||drawing){e.preventDefault();e.returnValue=false}});
}
redraw();loadStarter(true);
})();

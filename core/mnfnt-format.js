/* MonuFont native interchange v2. Shared verbatim with MonuDraft; no DOM, FS or dependencies. */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MNFNT = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const MAX_BYTES = 4 * 1024 * 1024, MAX_GLYPHS = 512, MAX_COMMANDS = 80000, MAX_GLYPH_COMMANDS = 1024, MAX_KERN = 8192;
  const BASIC = Array.from({length:95},(_,i)=>String.fromCodePoint(32+i)).join('');
  const LATIN = Array.from({length:96},(_,i)=>String.fromCodePoint(160+i)).filter(c=>c!=='\u00ad').join('');
  const SPECIAL = '–—‘’“”‚„…†‡•™€ŁłŒœŠšŽžŸ';
  const REPERTOIRE = [...new Set([...BASIC,...LATIN,...SPECIAL])];
  const isObject = v=>v!==null && typeof v==='object' && !Array.isArray(v);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  function fail(msg) { throw new Error('Invalid MonuFont: '+msg); }
  function integer(n,min,max,what) { if(!Number.isInteger(n)||n<min||n>max)fail(what);return n; }
  function str(s,max,what,allowEmpty=false) { if(typeof s!=='string'||s.length>max||(!allowEmpty&&!s.trim())||/\x00/.test(s))fail(what);return s; }
  const isChar = ch=>typeof ch==='string' && [...ch].length===1 && !/[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch);
  const coord=(n)=>integer(n,-8000,8000,'outline coordinate');
  const pair=(a)=>{if(!Array.isArray(a)||a.length!==2)fail('outline point');return a.map(coord);};
  function canonicalContour(c) {
    if(!isObject(c)||!Array.isArray(c.segments)||!c.segments.length)fail('closed contour');
    const start=pair(c.start), segments=c.segments.map(s=>{
      if(!isObject(s)||!['L','Q','C'].includes(s.type))fail('segment type');
      const to=pair(s.to);
      if(s.type==='L')return {type:'L',to};
      if(s.type==='Q')return {type:'Q',control:pair(s.control),to};
      return {type:'C',c1:pair(s.c1),c2:pair(s.c2),to};
    });
    return {start,segments};
  }
  function validate(raw) {
    if(!isObject(raw)||raw.format!=='monufont'||raw.version!==2)fail('expected .mnfnt version 2');
    const family=str(raw.family,80,'family').trim();
    if(/[\p{Cc}\p{Cf}]/u.test(family))fail('family contains control characters');
    if(!['mixed','uppercase'].includes(raw.caseMode))fail('case mode');
    const fillRule=raw.fillRule===undefined?'evenodd':raw.fillRule;
    if(!['evenodd','nonzero'].includes(fillRule))fail('fill rule');
    if(raw.unitsPerEm!==1000||raw.baseline!==0)fail('coordinate system');
    const capHeight=integer(raw.capHeight,100,4000,'cap height');
    const xHeight=integer(raw.xHeight,50,4000,'x height');
    const ascender=integer(raw.ascender,capHeight,8000,'ascender');
    const descender=integer(raw.descender,-8000,0,'descender');
    const tracking=integer(raw.tracking,-1000,4000,'tracking');
    if(!isObject(raw.glyphs)||Object.keys(raw.glyphs).length>MAX_GLYPHS)fail('glyph collection');
    const glyphs={}; let total=0;
    for(const ch of Object.keys(raw.glyphs).sort((a,b)=>a.codePointAt(0)-b.codePointAt(0))){
      const g=raw.glyphs[ch];
      if(!isChar(ch)||!isObject(g)||!Array.isArray(g.contours)||g.contours.length>128)fail('glyph '+ch);
      const advance=integer(g.advance,0,8000,'advance for '+ch);
      const contours=g.contours.map(canonicalContour);
      const n=contours.reduce((v,c)=>v+1+c.segments.length,0);
      if(n>MAX_GLYPH_COMMANDS||(total+=n)>MAX_COMMANDS)fail('outline complexity limit');
      // Blank glyphs use positive advance and no paths. They are only valid for whitespace.
      if(!contours.length && !/^\p{Zs}$/u.test(ch))fail('non-space glyph '+ch+' is empty');
      if(!contours.length && advance<=0)fail('space glyph needs positive advance');
      glyphs[ch]={advance,contours};
    }
    if(!Array.isArray(raw.kerning)||raw.kerning.length>MAX_KERN)fail('kerning collection');
    const seen=new Set(),kerning=raw.kerning.map(k=>{
      if(!isObject(k)||!isChar(k.left)||!isChar(k.right)||!own(glyphs,k.left)||!own(glyphs,k.right))fail('kerning pair');
      const value=integer(k.value,-4000,4000,'kerning value'), key=JSON.stringify([k.left,k.right]);
      if(seen.has(key))fail('duplicate kerning pair');
      seen.add(key);return {left:k.left,right:k.right,value};
    }).sort((a,b)=>a.left.codePointAt(0)-b.left.codePointAt(0)||a.right.codePointAt(0)-b.right.codePointAt(0));
    if(raw.readiness!=='draft')fail('only draft readiness is supported');
    if(!isObject(raw.license)||!['original','ofl','authorized'].includes(raw.license.kind))fail('rights declaration');
    const license={kind:raw.license.kind,notice:str(raw.license.notice,64000,'license / rights notice'),source:str(raw.license.source,2000,'license source',true)};
    const provenance=str(raw.provenance,4000,'provenance');
    return {format:'monufont',version:2,family,caseMode:raw.caseMode,fillRule,unitsPerEm:1000,capHeight,xHeight,ascender,descender,baseline:0,tracking,glyphs,kerning,license,provenance,readiness:'draft'};
  }
  // Uppercase mode means lower case input is an alias, never a second outline.
  // Unicode expansions (e.g. ß -> SS) are explicitly not automatic; designer may include ß as an independent glyph.
  function glyphKey(project,ch) {
    if(project.caseMode==='uppercase') {
      const upper=ch.toUpperCase();
      if([...upper].length===1&&upper!==ch)return upper;
    }
    return ch;
  }
  function resolve(project,ch) {
    const k=glyphKey(project,ch);
    return own(project.glyphs,k)?{key:k,glyph:project.glyphs[k]}:null;
  }
  function missing(project,text) {
    return [...new Set([...String(text||'')].filter(c=>c!=='\n'&&!resolve(project,c)))];
  }
  function kernMap(p) { return new Map(p.kerning.map(k=>[JSON.stringify([k.left,k.right]),k.value])); }
  // Layout Y up, in raw font units. Shared with the Studio specimen and CAD importer.
  function layoutLine(p,text,spacing=0,map=kernMap(p)) {
    const chars=[...String(text||'')], glyphs=chars.map(ch=>resolve(p,ch));
    const absent=chars.filter((ch,i)=>!glyphs[i]);
    if(absent.length)throw new Error('Missing glyphs: '+[...new Set(absent)].map(ch=>JSON.stringify(ch)).join(', '));
    let x=0;const placements=[];
    glyphs.forEach((g,i)=>{
      placements.push({key:g.key,glyph:g.glyph,x});
      x+=g.glyph.advance;
      if(i+1<glyphs.length)x+=p.tracking+spacing+(map.get(JSON.stringify([g.key,glyphs[i+1].key]))||0);
    });
    return {placements,advance:x};
  }
  function svgPath(contours,ox=0,oy=0,scale=1,flipY=true) {
    const pt=p=>[ox+p[0]*scale,oy+(flipY?-1:1)*p[1]*scale].map(n=>Number(n.toFixed(5))).join(' ');
    return contours.map(c=>'M'+pt(c.start)+c.segments.map(s=>s.type+(s.type==='Q'?pt(s.control)+' ':s.type==='C'?pt(s.c1)+' '+pt(s.c2)+' ':'')+pt(s.to)).join('')+'Z').join('');
  }
  function upgradeV1(p) {
    if(!isObject(p)||p.format!=='monufont'||p.version!==1||typeof p.family!=='string'||!isObject(p.glyphs)||Object.keys(p.glyphs).length!==1||!own(p.glyphs,'A')||p.unitsPerEm!==1000||p.capHeight!==1000||p.baseline!==0)fail('legacy project');
    const a=p.glyphs.A;
    if(!isObject(a)||!Number.isInteger(a.advance)||a.advance<100||a.advance>2000||!Array.isArray(a.contours)||a.contours.length!==2||!a.contours.every((c,i)=>Array.isArray(c)&&c.length===[8,3][i]&&c.every(pt=>Array.isArray(pt)&&pt.length===2&&pt.every(v=>Number.isInteger(v)&&v>=0&&v<=1000))))fail('legacy A');
    return validate({format:'monufont',version:2,family:p.family,caseMode:'mixed',unitsPerEm:1000,capHeight:1000,xHeight:650,ascender:1000,descender:-250,baseline:0,tracking:0,glyphs:{A:{advance:a.advance,contours:a.contours.map(c=>({start:c[0],segments:c.slice(1).map(to=>({type:'L',to}))}))},' ':{advance:Math.round(a.advance/2),contours:[]}},kerning:[],license:{kind:'original',notice:'Original MonuFont prototype geometry.',source:''},provenance:p.provenance||'MonuFont Studio v1 prototype migrated to v2.',readiness:'draft'});
  }
  return {MAX_BYTES,MAX_GLYPHS,MAX_COMMANDS,MAX_GLYPH_COMMANDS,MAX_KERN,BASIC,LATIN,SPECIAL,REPERTOIRE,isChar,validate,upgradeV1,glyphKey,resolve,missing,kernMap,layoutLine,svgPath};
});

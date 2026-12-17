'use strict';
// Portable browser / CommonJS proof helpers. No access to customer data or the filesystem.
// Scale math from MonuDraw src/utils/editor/granite-texture-scale.ts (issue 160).
(function(root) {
const positive = n => Number.isFinite(n) && n > 0;
function graniteTexturePatternTransform(src = {}) {
  src = src || {};
  const {textureWidthIn:w, textureHeightIn:h} = src;
  const px = Number(src.sourceWidthPx), py = Number(src.sourceHeightPx), ppi = Number(src.pixelsPerInch);
  const fromInches = [w,h,px,py,ppi].every(positive);
  if (!fromInches && !positive(Number(src.legacyDensity))) return null;
  const densityX = fromInches ? w*ppi/px : Number(src.legacyDensity);
  const densityY = fromInches ? h*ppi/py : Number(src.legacyDensity);
  return {fromInches,densityX,densityY,
    a:densityX/(Math.abs(Number(src.scaleX))||1), d:densityY/(Math.abs(Number(src.scaleY))||1),
    tileWidthIn:positive(px)?densityX*px/(positive(ppi)?ppi:1):0,
    tileHeightIn:positive(py)?densityY*py/(positive(ppi)?ppi:1):0};
}
// MonuDraw src/lib/finish-resolver.ts. Production black/white must stay solid in Draft.
const files = Object.freeze({polish:'polish',frost:'frost',rough:'rough',roughrock:'rough',
  rockpitch:'rough',starburst:'starburst',black:'polish',white:'frost'});
function slot(name, finishes, solidInk=false) {
  const key=String(name).toLowerCase().replace(/[ _-]/g,'');
  if (solidInk && (key==='black'||key==='white')) return null;
  if (key==='starburst' && finishes && !finishes.starburst) return 'rough';
  return Object.hasOwn(files,key)?files[key]:null;
}
function physicalTile(g) {
  const measured=positive(g.textureWidthIn)&&positive(g.textureHeightIn);
  // Work in inches; normalized source coordinates are one unit per tile.
  const scale=graniteTexturePatternTransform({textureWidthIn:measured?g.textureWidthIn:g.tileInches,
    textureHeightIn:measured?g.textureHeightIn:g.tileInches,sourceWidthPx:1,sourceHeightPx:1,pixelsPerInch:1});
  return scale ? {tw:scale.tileWidthIn,th:scale.tileHeightIn} : null;
}
function vaseLighting(){
  return '<linearGradient id="turned-stone"><stop stop-color="#000" stop-opacity=".68"/><stop offset=".26" stop-color="#fff" stop-opacity=".15"/><stop offset=".56" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".8"/></linearGradient>'+
    '<radialGradient id="rim-glint" cx=".3" cy=".215" r=".115" gradientTransform="translate(0 .1075) scale(1 .5)"><stop stop-color="#fff" stop-opacity=".82"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>';
}
const api={graniteTexturePatternTransform,slot,physicalTile,vaseLighting};
if(typeof module==='object' && module.exports) module.exports=api;
else root.MonuRender=api;
})(globalThis);

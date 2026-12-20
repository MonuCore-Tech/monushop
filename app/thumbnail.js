'use strict';
// Keep the thumbnail at the front so Explorer never parses the project or reads external files.
function serializeDesign(MS, file) {
  const doc = MS.doc;
  if (!/\.mdft$/i.test(file) || !doc.objects.length) return doc.serialize();
  try {
    const granite = MS.graniteFor(doc.meta.granite) || MS.granite;
    const opts = granite ? {view:'granite', granite, graniteFor:MS.graniteFor} : {view:'finish'};
    const {svg,raster} = MS.proof();
    const {w,h} = svg.frame(svg.drawItems(doc,opts).box, 0.7);
    const dpi = 640 / Math.max(w,h);
    if (!Number.isFinite(dpi) || dpi <= 0) return doc.serialize();
    const bytes = raster.exportJpg(doc,{...opts, dpi, margin:0.7, supersample:2, quality:87, maxPixels:640*640});
    if (bytes.length <= 384*1024) return '{"thumbnailJpeg":"' + bytes.toString('base64') + '",' + doc.serialize().slice(1);
  } catch (err) { console.warn('Saved design without thumbnail:',err.message); }
  return doc.serialize();
}
module.exports = {serializeDesign};

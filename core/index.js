'use strict';
// One door into the MonuShop core (used by the app window and the tests).
const lazy = (p) => { let m; return () => (m || (m = require(p))); };

const api = {
  geom: require('./geom'),
  finish: require('./finish'),
  fonts: require('./fonts'),
  text: require('./text'),
  stone: require('./stone'),
  panelShapes: require('./panel-shapes'),
  Doc: require('./doc').Doc,
  docFormat: require('./doc'),
  commands: require('./commands'),
  settings: require('./settings'),
  library: require('./library'),
  tools: {
    shapeBuilder: require('./tools/shape-builder'),
    chamfer: require('./tools/chamfer'),
    panels: require('./tools/panels'),
    lettering: require('./tools/lettering'),
    finishTools: require('./tools/finish-tools'),
    layout: require('./tools/layout'),
    art: require('./tools/art'),
    textBlocks: require('./tools/text-blocks'),
  },
  cut: {
    prep: require('./cut/prep'),
    hpgl: require('./cut/hpgl'),
    profiles: require('./cut/profiles'),
    send: require('./cut/send'),
  },
};
Object.defineProperty(api, 'io', { enumerable: true, get: () => ({ svg: lazy('./io/svg-import')(), dxf: lazy('./io/dxf')(), ai: lazy('./io/ai-import')() }) });
Object.defineProperty(api, 'proof', { enumerable: true, get: () => ({ svg: lazy('./proof/render-svg')(), pdf: lazy('./proof/pdf')(), raster: lazy('./proof/raster')(), granite: lazy('./proof/granite')() }) });
Object.defineProperty(api, 'job', { enumerable: true, get: lazy('./job') });

module.exports = api;

'use strict';
// Settings live on the user's own machine (a JSON file in the app's user-data folder). Nothing
// shop-specific is baked in: shop numbers are editable presets, folders are chosen by the shop.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULTS = {
  assetsFolder: '', // the folder holding monuclip-svg/ and the MixFont fonts
  libraryFolder: '', // MonuClip SVGs (defaults to <assets>/monuclip-svg)
  fontsFolder: '', // MixFont OTF/TTF (defaults to <assets>/mixfont or <assets>/fonts)
  graniteFolder: '', // the shop's own granite folder in our fill spec (optional; wins over the online library)
  granite: '', // the granite last picked (its id)
  graniteUrl: '', // online granite list ('' = the free MonuClip granite library)
  cutFolder: '', // where cut files are written (defaults to Documents/MonuShop Cut Files)
  cutterProfile: 'usb-roll-cutter',
  customProfiles: [],
  presets: {
    hardLine: 0.09, frostLine: 0.125, barLine: 0.25, scallopRadius: 0.75, textSpacing: 0.375,
    spaceVertical: 0.5, spaceHorizontal: 0.25, outlineBand: 0.09, engagedMargin: 0.375,
    boldStep: 0.015, speck: 0.09, lineWidth: 0.003, ceramicW: 3, ceramicH: 4, ceramicRing: 0.09,
    chamfer: { cutIn: 1, runTop: 6, runSide: 6, corners: 'Both', light: 'Left', seeThrough: 50 },
    connector: { inset: 2, drop: 3, thickness: 0.75, hardLine: 0.09 },
    blastLine: 0.09, // Min Line / Line Width target (its own preset, apart from the panel hard line)
    dxfFixPasses: [0.001, 0.1, 1], // Join Lines passes; still to be confirmed by the shop
    letterFont: '', // shop default lettering font ('' = MonuShop Roman when it ships with the app, else MonuShop Block)
    letterHeight: 1.5, // shop default letter height for new lettering (Text Blocks: the first name)
    familyHeight: 2, // Text Blocks: the family name
    rememberFont: true, // the last font picked becomes the default
    datesSmaller: 0.25, // Letter Height: lines after the first (dates) this much smaller than the name; 0 = off
    roundRadius: 1, // Panel Maker: rounded corner radius
  },
  shapeBuilder: null, // last saved Stone Builder settings
  insertDesign: { setFinishes: true, lastSearch: '' },
  canvasColor: 'dark', // work-area colour: blue | green | dark | tan | gray
  showEdges: true, // thin dark edge around every piece on screen (never in proofs or cut files)
  autosaveMinutes: 2, // 0 = off
  checkForUpdates: true, // quiet check of the public Releases page shortly after start-up
  recentFiles: [],
};

function firstExisting(list) { for (const p of list) if (p && fs.existsSync(p)) return p; return list.find(Boolean) || ''; }

// Where the assets are: settings, then MONUSHOP_ASSETS, then ~/Projects/monushop-assets, then ~/MonuShop Assets
function resolveFolders(s = {}) {
  const assets = s.assetsFolder || process.env.MONUSHOP_ASSETS ||
    firstExisting([path.join(os.homedir(), 'Projects', 'monushop-assets'), path.join(os.homedir(), 'MonuShop Assets')]);
  const library = s.libraryFolder || firstExisting([path.join(assets, 'monuclip-svg'), assets]);
  const fonts = s.fontsFolder || firstExisting([path.join(assets, 'mixfont'), path.join(assets, 'MixFont'), path.join(assets, 'fonts'), path.join(assets, 'mixfont-fonts')]);
  const granite = s.graniteFolder || firstExisting([path.join(assets, 'granites'), path.join(assets, 'granite-fills')]);
  const cut = s.cutFolder || path.join(os.homedir(), 'Documents', 'MonuShop Cut Files');
  return { assets, library, fonts, granite, cut };
}

function load(file) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
  return { ...DEFAULTS, ...saved, presets: { ...DEFAULTS.presets, ...(saved.presets || {}) } };
}
function save(file, s) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s, null, 2));
}

// Is there anything in the assets folder? (MonuClip SVGs, fonts)
function assetStatus(folders) {
  const count = (dir, re) => {
    let n = 0;
    const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (re.test(e.name)) n++; } };
    if (dir && fs.existsSync(dir)) walk(dir);
    return n;
  };
  return { svgs: count(folders.library, /\.svg$/i), dxfs: count(folders.library, /\.dxf$/i), previews: count(folders.library, /\.webp$/i), fonts: count(folders.fonts, /\.(otf|ttf)$/i) };
}

module.exports = { DEFAULTS, resolveFolders, load, save, assetStatus };

'use strict';
// MonuDraft desktop window (Electron main process).
// The window shows app/renderer/index.html (local files only). The native menu sends commands to the
// renderer over IPC; file dialogs and the settings file are handled here.
// Smoke mode (--smoke): hidden window, the renderer runs the full job and reports back; we write the
// result to MONUSHOP_SMOKE_OUT and exit 0 (ok) / 1 (failed) / 2 (timed out).
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, BrowserWindow, Menu, ipcMain, dialog, shell, safeStorage } = require('electron');
const mixfont = require('./mixfont');
const onlineArt = require('./online-art');
const graniteLib = require('./granite-lib');
const monufont = require('./monufont-window');

// ---------- updates (GitHub Releases of MonuCore-Tech/monushop) ----------
// Nothing is downloaded or installed without the user saying yes.
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { autoUpdater = null; }
let pendingInstall = false;
let manualCheck = false;
function setupUpdater() {
  if (process.platform === 'darwin' || PREVIEW || !autoUpdater || SMOKE || !app.isPackaged) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('update-available', async (info) => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Download it', 'Not now'], defaultId: 0, cancelId: 1, noLink: true,
      title: 'Update available', message: `MonuDraft ${info.version} is available (you have ${app.getVersion()}).`,
      detail: 'It downloads in the background while you keep working. You choose when to restart.',
    });
    if (r.response === 0) { send('status', `Downloading MonuDraft ${info.version}...`); autoUpdater.downloadUpdate().catch((err) => send('status', 'Update download failed: ' + err.message)); }
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: 'No updates', message: `You have the newest MonuDraft (${app.getVersion()}).`, noLink: true });
    manualCheck = false;
  });
  autoUpdater.on('download-progress', (p) => send('status', `Downloading the update... ${Math.round(p.percent || 0)}%`));
  autoUpdater.on('update-downloaded', async (info) => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart and update', 'Later'], defaultId: 0, cancelId: 1, noLink: true,
      title: 'Update ready', message: `MonuDraft ${info.version} is ready to install.`,
      detail: 'MonuDraft will close (asking about unsaved work first), update, and start again.',
    });
    if (r.response === 0) { pendingInstall = true; send('closeRequest'); }
    else send('status', `MonuDraft ${info.version} is downloaded; it installs next time you choose Help > Check for Updates.`);
  });
  autoUpdater.on('error', (err) => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'warning', title: 'Update check failed', message: 'Could not check for updates.', detail: String(err && err.message || err).slice(0, 400), noLink: true });
    manualCheck = false;
  });
}
function checkForUpdates(manual) {
  if (process.platform === 'darwin' || PREVIEW || !autoUpdater || !app.isPackaged) {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: 'Updates', message: process.platform === 'darwin' ? 'Download Mac updates from monudraft.com. Save your work and quit before replacing the app.' : 'Updates work in the installed program (not when run from source).', noLink: true });
    return;
  }
  manualCheck = !!manual;
  autoUpdater.checkForUpdates().catch(() => {});
}

const appRoot = path.join(__dirname, '..');
const core = require(path.join(appRoot, 'core'));
const PREVIEW = app.getName() === 'MonuDraftPreview' || app.getVersion().includes('-preview.');
const SMOKE = process.argv.includes('--smoke');

let win = null;
// Wait for the editor and autosave recovery before opening a shell document.
const isProject = file => typeof file === 'string' && path.isAbsolute(file) && /\.(mdft|monudraft|monushop)$/i.test(file);
let pendingProject = !SMOKE && process.argv.slice(1).find(isProject);
let editorReady = false;
app.on('open-file', (event, file) => {
  if (SMOKE || !isProject(file)) return;
  event.preventDefault();
  if (editorReady && win && !win.isDestroyed()) send('openRecent', file);
  else {
    pendingProject = file;
    if (app.isReady() && !win) createWindow();
  }
});
ipcMain.on('projects:ready', (event) => {
  if (!win || event.sender !== win.webContents) return;
  editorReady = true;
  if (pendingProject) {
    send('openRecent', pendingProject);
    pendingProject = null;
  }
});
let allowClose = false;
let recent = [];

// A separate user folder (settings, downloads) for a test run: MONUSHOP_USER_DATA=<folder>
// Electron derives userData from productName. Reuse pre-rename profiles in place.
const profileOverride = process.env.MONUDRAFT_USER_DATA || process.env.MONUSHOP_USER_DATA;
const oldProfile = path.join(app.getPath('appData'), 'MonuShop');
if (profileOverride) app.setPath('userData', profileOverride);
else if (!PREVIEW && !SMOKE && fs.existsSync(oldProfile)) app.setPath('userData', oldProfile);

if (SMOKE) {
  app.disableHardwareAcceleration();
  // keep the smoke run away from the user's real settings
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'monushop-smoke-user-')));
}

function settingsFile() { return path.join(app.getPath('userData'), 'settings.json'); }

function send(cmd, arg) { if (win && !win.isDestroyed()) win.webContents.send('menu', cmd, arg); }

function buildMenu() {
  const mac = process.platform === 'darwin';
  const item = (label, cmd, accelerator, extra = {}) => ({ label, accelerator, click: () => send(cmd), ...extra });
  const template = [
    ...(mac ? [{ label: 'MonuDraft', submenu: [{ label: 'About MonuDraft', click: () => send('about') }, { type: 'separator' }, { role: 'quit' }] }] : []),
    {
      label: 'File',
      submenu: [
        item('New', 'new', 'CmdOrCtrl+N'),
        item('Open MonuDraft job...', 'open', 'CmdOrCtrl+O'),
        { label: 'Open Recent', submenu: recent.length ? recent.map((f) => ({ label: f, click: () => send('openRecent', f) })) : [{ label: '(none yet)', enabled: false }] },
        { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'),
        item('Save As...', 'saveAs', 'Shift+CmdOrCtrl+S'),
        item('Save a Copy...', 'saveCopy'),
        item('Revert to Saved', 'revert'),
        { type: 'separator' },
        item('Import SVG / DXF / AI...', 'import', 'CmdOrCtrl+I'),
        { type: 'separator' },
        item('Export DXF...', 'exportDxf'),
        item('Export PDF proof...', 'exportPdf'),
        item('Export JPG proof...', 'exportJpg'),
        item('Export SVG...', 'exportSvg'),
        { type: 'separator' },
        item('MonuFont Library...', 'monufontLibrary'),
        item('MonuFont Studio...', 'monufontStudio'),
        item('Make a Font with MixFont...', 'mixfont'),
        item('Settings...', 'settings', 'CmdOrCtrl+,'),
        ...(mac ? [] : [{ type: 'separator' }, { role: 'quit' }]),
      ],
    },
    {
      label: 'Edit',
      // Undo/Redo/Delete/Duplicate are handled by the window's own keys (so typing in a field still works);
      // the menu items here are for mouse users.
      submenu: [
        item('Undo', 'undo'),
        item('Redo', 'redo'),
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' },
        item('Delete', 'delete'),
        item('Duplicate', 'duplicate'),
        item('Group', 'group', 'CmdOrCtrl+G'),
        item('Ungroup', 'ungroup', 'CmdOrCtrl+U'),
      ],
    },
    {
      label: 'Insert',
      submenu: [
        item('Art Library...', 'artLibrary', 'CmdOrCtrl+Shift+A'),
        { label: 'Text Blocks', submenu: ['Single Line', 'Name Block', 'Single Block', 'Double Block', 'Date'].map((b) => ({ label: b, click: () => send('textBlock', b) })) },
        item('Vases', 'vases'),
        item('Die Panel...', 'diePanel'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Zoom In', 'zoomIn', 'CmdOrCtrl+='),
        item('Zoom Out', 'zoomOut', 'CmdOrCtrl+-'),
        item('Zoom to Fit', 'zoomFit', 'CmdOrCtrl+0'),
        { type: 'separator' },
        item('Finish map', 'viewFinish'),
        item('Granite view', 'viewGranite'),
        item('Show / hide piece edges', 'toggleEdges', 'CmdOrCtrl+E'),
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    { label: 'Help', submenu: [{ label: 'Check for Updates...', click: () => checkForUpdates(true) }, { type: 'separator' }, item('About MonuDraft', 'about')] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  allowClose = false;
  win = new BrowserWindow({
    width: 1400, height: 900, title: 'MonuDraft', show: !SMOKE,
    icon: path.join(appRoot, 'build', 'icon.png'),
    backgroundColor: '#f2f2f2',
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false },
  });
  // local files only: no remote pages, no pop-ups
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: SMOKE ? { smoke: '1' } : {} });
  // ask the window about unsaved work before closing (it answers with app:close)
  win.on('close', (e) => { if (!allowClose && !SMOKE) { e.preventDefault(); send('closeRequest'); } });
  win.on('closed', () => { editorReady = false; win = null; });
}

// ---------- IPC ----------
ipcMain.handle('monufont:open', (event, section) => {
  if (!win || event.sender !== win.webContents) throw Error('MonuFont window request rejected.');
  monufont.open(win,section);
});
ipcMain.handle('dialog:open', async (e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, opts);
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('dialog:save', async (e, opts = {}) => {
  const r = await dialog.showSaveDialog(win, opts);
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('settings:path', () => settingsFile());
ipcMain.handle('settings:load', () => core.settings.load(settingsFile()));
ipcMain.handle('settings:save', (e, s) => { core.settings.save(settingsFile(), s); return true; });
ipcMain.handle('app:info', () => ({ smoke: SMOKE, version: app.getVersion(), appRoot, pid: process.pid, userData: app.getPath('userData') }));
ipcMain.handle('shell:showItem', (e, p) => { shell.showItemInFolder(p); return true; });
ipcMain.on('title', (e, t) => { if (win) win.setTitle(t); });
// MixFont: the key stays in the main process, encrypted on this computer; the window only learns yes/no
ipcMain.handle('mixfont:hasKey', () => (SMOKE ? false : mixfont.hasKey(app, safeStorage)));
ipcMain.handle('mixfont:setKey', (e, key) => mixfont.setKey(app, safeStorage, key));
ipcMain.handle('mixfont:generate', async (e, o) => {
  const r = await mixfont.generate(app, safeStorage, o, (status, pct) => { if (win && !win.isDestroyed()) win.webContents.send('mixfont:progress', status, pct); });
  return r;
});
// online art (free MonuClip collection): catalog, previews and single designs, only on request
const artCache = () => path.join(app.getPath('userData'), 'online-art');
ipcMain.handle('art:catalog', () => onlineArt.catalog(artCache()));
ipcMain.handle('art:thumb', (e, item) => onlineArt.thumb(artCache(), item));
ipcMain.handle('art:get', (e, folder, item) => onlineArt.getDesign(folder, item));
// granite fills (free online library): the list, one granite, or all of them, into <user folder>/granites
const graniteDir = () => path.join(app.getPath('userData'), 'granites');
let graniteIdx = null;
const graniteIndex = async (fresh) => {
  if (!graniteIdx || fresh) graniteIdx = await graniteLib.readIndex(graniteDir(), graniteLib.indexUrl(core.settings.load(settingsFile())));
  return graniteIdx;
};
const graniteProgress = (p) => { if (win && !win.isDestroyed()) win.webContents.send('granites:progress', p); };
ipcMain.handle('granites:index', async () => {
  const idx = await graniteIndex(true);
  return { dir: graniteDir(), fromCache: !!idx.fromCache, error: idx.error || null, items: idx.items.map((it) => ({ id: it.id, name: it.name, tileInches: it.tileInches, downloaded: graniteLib.isDownloaded(graniteDir(), it), bytes: graniteLib.filesOf(it).reduce((a, f) => a + (f.bytes || 0), 0) })) };
});
ipcMain.handle('granites:get', async (e, id) => {
  const idx = await graniteIndex(false);
  const it = idx.items.find((x) => x.id === id);
  if (!it) throw new Error(`No granite "${id}" in the online list.`);
  return graniteLib.getGranite(graniteDir(), idx, it, (done, total) => graniteProgress({ name: it.name, done, total, files: true }));
});
ipcMain.handle('granites:getAll', async () => {
  const idx = await graniteIndex(false);
  return graniteLib.getAll(graniteDir(), idx, (p) => graniteProgress({ ...p, failed: p.failed.length, lastError: p.failed[p.failed.length - 1] || null }));
});
ipcMain.on('app:close', () => {
  allowClose = true;
  if (pendingInstall && autoUpdater) { setImmediate(() => autoUpdater.quitAndInstall(false, true)); return; }
  if (win) win.close();
});
ipcMain.on('recent', (e, list) => { recent = Array.isArray(list) ? list.slice(0, 8) : []; buildMenu(); });
ipcMain.handle('dialog:unsaved', async (e, { name, what } = {}) => {
  const r = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    title: 'Unsaved changes', message: `Save the changes to ${name || 'this job'}?`,
    detail: `You have changes that aren't saved${what ? ` - ${what} would lose them` : ''}.`,
  });
  return r.response;
});

ipcMain.on('smoke:result', async (e, result) => {
  // optional picture of the window (MONUSHOP_SMOKE_SHOT=/path/to.png) for a quick look at the layout
  if (process.env.MONUSHOP_SMOKE_SHOT && win) {
    try { const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.MONUSHOP_SMOKE_SHOT, img.toPNG()); } catch (err) { console.error('screenshot failed:', err.message); }
  }
  const out = process.env.MONUSHOP_SMOKE_OUT;
  if (out) { try { fs.writeFileSync(out, JSON.stringify(result, null, 2)); } catch (err) { console.error('Could not write smoke result:', err.message); } }
  console.log(`MonuDraft smoke: ${result && result.ok ? 'OK' : 'FAILED'}`);
  if (result && !result.ok) console.log(JSON.stringify({ errors: result.errors }, null, 2));
  app.exit(result && result.ok ? 0 : 1);
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  setupUpdater();
  // a quiet check shortly after start-up; it only speaks up when there is something new
  if (!SMOKE && core.settings.load(settingsFile()).checkForUpdates !== false) setTimeout(() => checkForUpdates(false), 15000).unref();
  if (SMOKE) {
    setTimeout(() => {
      const out = process.env.MONUSHOP_SMOKE_OUT;
      if (out) { try { fs.writeFileSync(out, JSON.stringify({ ok: false, errors: ['timed out after 120 s'] })); } catch (e) { /* ignore */ } }
      console.log('MonuDraft smoke: timed out');
      app.exit(2);
    }, 120000).unref();
    win.webContents.on('render-process-gone', (e, d) => {
      const out = process.env.MONUSHOP_SMOKE_OUT;
      if (out) { try { fs.writeFileSync(out, JSON.stringify({ ok: false, errors: ['renderer crashed: ' + d.reason] })); } catch (err) { /* ignore */ } }
      app.exit(1);
    });
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || SMOKE) app.quit(); });


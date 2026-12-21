'use strict';
const fs = require('fs');
const path = require('path');
const { BrowserWindow, protocol, session, ipcMain, dialog, shell, app } = require('electron');
const native = require('../core/monufont');
const fonts = require('../core/fonts');
const lock = require('./monufont-lock.json');
const {createHash} = require('crypto');

const scheme = 'monufont';
const origin = 'monufont://studio';
const local = file => path.join(__dirname, 'monufont', ...file.split('/'));
const folder = () => path.join(app.getPath('userData'), 'monufonts');
const validDigest = d => typeof d === 'string' && /^[a-f0-9]{64}$/.test(d);
const mime = { '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.zip':'application/zip', '.txt':'text/plain; charset=utf-8' };
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Register before Electron ready. No bypassCSP, no filesystem access from the renderer.
protocol.registerSchemesAsPrivileged([{ scheme, privileges:{ standard:true, secure:true, supportFetchAPI:true } }]);
let studio = null;
let studioSession = null;
let owner = null;
function installedPath(digest) {
  if (!validDigest(digest)) throw Error('Invalid MonuFont revision.');
  return path.join(folder(),digest+'.mnfnt');
}
function readInstalled(digest) {
  const f = native.wrap(native.read(installedPath(digest)));
  if (f.digest !== digest) throw Error('Installed revision failed its identity check.');
  return f;
}
function isTrustedSender(event) {
  const frame = event.senderFrame;
  return studio && !studio.isDestroyed() && event.sender===studio.webContents &&
    frame && frame === studio.webContents.mainFrame && frame.url.split('#')[0] === origin+'/index.html';
}
function checkSender(event) { if(!isTrustedSender(event)) throw Error('MonuFont host request rejected.'); }
function listInstalled() {
  if(!fs.existsSync(folder())) return [];
  const entries=fs.readdirSync(folder(),{withFileTypes:true}).filter(e=>e.isFile()&&validDigest(e.name.slice(0,-6))&&e.name.endsWith('.mnfnt'));
  const result=[];
  for(const entry of entries.slice(0,256)){
    try{const f=readInstalled(entry.name.slice(0,-6));result.push({digest:f.digest,family:f.project.family,caseMode:f.caseMode||'mixed'});}catch(e){console.warn('MonuFont installed font skipped:',e.message);}
  }
  return result.sort((a,b)=>a.family.localeCompare(b.family)||a.digest.localeCompare(b.digest));
}
function handleAsset(request) {
  const url=new URL(request.url);
  const file=url.pathname.slice(1)||'index.html';
  if(url.protocol!==scheme+':'||url.hostname!=='studio'||url.port||url.username||url.password||
      !['GET','HEAD'].includes(request.method)||!Object.hasOwn(lock.files,file)) return new Response('Not found',{status:404});
  const bytes=fs.readFileSync(local(file)),expected=lock.files[file];
  if(bytes.length!==expected.size||createHash('sha256').update(bytes).digest('hex')!==expected.sha256) return new Response('Bundled font asset failed integrity verification',{status:500});
  return new Response(request.method==='HEAD'?null:new Uint8Array(bytes),{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff'}});
}
// Only explicit hyperlinks in the official bundled page may launch a normal external browser.
const permittedExternal = new Set(['https://monuclip.com/','https://monudraft.com/','https://monusuite.com/','https://www.monucore.com/terms','https://www.monucore.com/privacy','https://monufont.com/']);
function external(url) {
  try{
    const u=new URL(url);
    // Catalog sources are GitHub and Google Fonts only (never local files or custom schemes).
    if(permittedExternal.has(u.href)||(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['github.com','fonts.google.com'].includes(u.hostname))) shell.openExternal(u.href).catch(()=>{});
  }catch(_){}
}
function open(parent,section='catalog'){
  if(studio&&!studio.isDestroyed()){studio.focus();return;}
  owner=parent;
  if(!studioSession){
    studioSession=session.fromPartition('monufont-bundled');
    studioSession.protocol.handle(scheme,handleAsset);
    studioSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    studioSession.setPermissionCheckHandler(()=>false);
    // An isolated offline session: block all network navigation/subresources.
    studioSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith(origin+'/')&&!d.url.startsWith('blob:'+origin+'/')&&!d.url.startsWith('data:')}));
  }
  studio=new BrowserWindow({parent,modal:true,width:1250,height:900,minWidth:780,minHeight:620,title:'MonuFont — Library & Studio',autoHideMenuBar:true,
    webPreferences:{session:studioSession,preload:path.join(__dirname,'monufont-preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  if(process.platform!=='darwin')studio.setMenu(null);
  studio.webContents.setWindowOpenHandler(({url})=>{external(url);return {action:'deny'};});
  studio.webContents.on('will-navigate',(e,url)=>{if(url.split('#')[0]!==origin+'/index.html'){e.preventDefault();external(url);}});
  studio.webContents.on('will-redirect',(e)=>e.preventDefault());
  studio.webContents.on('will-prevent-unload',e=>{
    const choice=dialog.showMessageBoxSync(studio,{type:'warning',buttons:['Keep editing','Discard unsaved edits'],defaultId:0,cancelId:0,message:'Close MonuFont Studio without saving the font?'});
    if(choice===1)e.preventDefault();
  });
  studio.on('closed',()=>{studio=null;owner=null;});
  studio.loadURL(origin+'/index.html#'+(section==='studio'?'studio':'catalog')).catch(err=>{if(studio&&!studio.isDestroyed())dialog.showErrorBox('MonuFont could not open',err.message);});
}
ipcMain.handle('monufont:install',(event,raw)=>{
  checkSender(event);
  const project=native.parse(raw);
  if(project.version!==2)throw Error('Studio must install a v2 project.');
  const f=fonts.installMonuFontProject(project,folder());
  if(owner&&!owner.isDestroyed())owner.webContents.send('monufont:installed',f.digest);
  return {digest:f.digest,name:f.name};
});
ipcMain.handle('monufont:list',event=>{checkSender(event);return listInstalled();});
ipcMain.handle('monufont:read',(event,digest)=>{checkSender(event);return JSON.stringify(readInstalled(digest).project);});
module.exports={open};

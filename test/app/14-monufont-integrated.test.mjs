// End-to-end integration of the actual OFFLINE canonical editor in native packaged MonuDraft.
// No mocked font renderer or installer transport. Existing standalone import regression remains a separate gate.
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {launch,assert,tmp,near} from './helpers.mjs';

async function stop(app){
 if(process.platform==='darwin'){
  const p=app.proc;if(p.exitCode!==null||p.signalCode!==null)return;
  let timer;const exited=new Promise((resolve,reject)=>{p.once('exit',resolve);timer=setTimeout(()=>reject(Error('Mac Electron did not exit')),15000)});
  try{void app.ea.evaluate(({app})=>{setImmediate(()=>app.exit(0));return true}).catch(()=>{});await exited;assert.equal(p.exitCode,0)}
  finally{clearTimeout(timer);if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL')}
 }else await app.ea.close();
}
async function open(app,button){
 const pending=app.ea.waitForEvent('window',{timeout:30000});
 await app.w.locator(button).click();
 const s=await pending;
 await s.waitForFunction(()=>document.getElementById('studioStatus')?.textContent.includes('Starter loaded'),null,{timeout:60000});
 return s;
}
async function install(s){
 await s.locator('#installDesktop').click();
 await s.waitForFunction(()=>document.getElementById('studioStatus').textContent.startsWith('Installed '),null,{timeout:30000});
}
async function closeStudio(s){
 await s.close();
}
test('embedded offline catalog & full studio install distinct revisions, apply and reopen a portable design',async()=>{
 const dir=tmp('monufont-integration'),profile=path.join(dir,'profile'),job=path.join(dir,'Integrated.mdft');
 fs.mkdirSync(profile);let app,expected;
 try{
  app=await launch({userData:profile,settings:{checkForUpdates:false}});
  const s=await open(app,'#pb-fontlibrary'),exceptions=[];s.on('pageerror',e=>exceptions.push(e.message));
  assert.equal(new URL(s.url()).protocol,'monufont:');
  assert.equal(await s.locator('.card').count(),6);
  assert.equal(await s.evaluate(()=>typeof require),'undefined');
  assert.equal(await s.evaluate(()=>typeof window.monufontDesktop.install),'function');
  // Every licensed starter must load as real outlines using the bundled font bytes.
  for(const id of ['cormorant','lora','merriweather','oswald','montserrat','caveat']){
   await s.locator('#starter').selectOption(id);
   await s.locator('#loadStarter').click();
   await s.waitForFunction(()=>document.getElementById('studioStatus').textContent.startsWith('Starter loaded'),null,{timeout:45000});
   assert.ok(await s.locator('#glyphGrid [data-char="A"]').count());
   assert.ok(await s.locator('#glyphGrid [data-char="a"]').count());
  }
  // Browse the catalog and open a chosen family in the exact shared editor.
  await s.locator('#search').fill('Montserrat');assert.equal(await s.locator('.card').count(),1);
  await s.locator('.card button:text-is("Edit in Studio")').click();
  await s.waitForFunction(()=>document.getElementById('studioStatus').textContent.startsWith('Starter loaded'));
  assert.equal(await s.locator('#starter').inputValue(),'montserrat');
  await s.locator('#fontname').fill('Embedded Studio Test');await s.locator('#fontname').press('Tab');
  // Real .mnfnt save as a native downloadable project in the packaged editor.
  const exported=path.join(dir,'embedded-export.mnfnt');
  await app.ea.evaluate(({BrowserWindow},file)=>{
    const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('monufont://studio/'));
    global.__studioDownload=new Promise((resolve,reject)=>w.webContents.session.once('will-download',(_e,item)=>{
      item.setSavePath(file);item.once('done',(_e,state)=>state==='completed'?resolve(true):reject(Error('Download '+state)));
    }));
  },exported);
  await s.locator('#save').click();
  assert.equal(await app.ea.evaluate(()=>global.__studioDownload),true);
  const saved=JSON.parse(fs.readFileSync(exported,'utf8'));assert.equal(saved.version,2);assert.equal(Object.keys(saved.glyphs).length,332);
  await s.locator('#file').setInputFiles(exported);
  await s.waitForFunction(()=>document.getElementById('studioStatus').textContent.startsWith('Opened .mnfnt v2'));
  await install(s);
  await s.locator('#caseMode').selectOption('uppercase');
  await s.locator('#glyphGrid [data-char="a"]').click();assert.match(await s.locator('#glyphAlias').innerText(),/→ A/);
  await s.locator('#studioSample').fill('Smith 1941 – 2024');const lower=await s.locator('#letterProof').innerHTML();
  await s.locator('#studioSample').fill('SMITH 1941 – 2024');assert.equal(await s.locator('#letterProof').innerHTML(),lower);
  await s.locator('#tracking').fill('25');await s.locator('#tracking').press('Tab');
  await install(s);
  const records=await s.evaluate(()=>window.monufontDesktop.list());
  assert.equal(records.length,2);assert.equal(new Set(records.map(f=>f.digest)).size,2);
  const original=records.find(f=>f.caseMode==='mixed'),caps=records.find(f=>f.caseMode==='uppercase');
  assert.ok(original&&caps);
  // Reject invalid transport and untrusted arbitrary path input without changing registry.
  assert.equal(await s.evaluate(async()=>{try{await window.monufontDesktop.install('{"version":999}');return false}catch{return true}}),true);
  assert.equal(await s.evaluate(async()=>{try{await window.monufontDesktop.open('../../settings.json');return false}catch{return true}}),true);
  assert.equal((await s.evaluate(()=>window.monufontDesktop.list())).length,2);
  await s.locator('#installedDesktop').selectOption(original.digest);await s.locator('#editInstalledDesktop').click();
  await s.waitForFunction(()=>document.getElementById('studioStatus').textContent.startsWith('Opened installed revision'));
  assert.equal(await s.locator('#caseMode').inputValue(),'mixed');
  await s.locator('#glyphGrid [data-char="A"]').click();
  await s.locator('#handles circle[data-segment="0"][data-point="to"]').first().click();
  const old=Number(await s.locator('#nodeX').inputValue());
  await s.locator('#nodeX').fill(String(old+10));await s.locator('#nodeX').press('Tab');
  await s.locator('#segmentType').selectOption('C');await s.locator('#convertNode').click();
  await s.locator('#splitNode').click();await s.locator('#undo').click();await s.locator('#redo').click();
  await install(s);
  const all=await s.evaluate(()=>window.monufontDesktop.list());assert.equal(all.length,3);
  // Exact revision, 332-character source, all-caps aliases, editing and persistent registry.
  assert.deepEqual(await s.evaluate(async digest=>JSON.parse(await window.monufontDesktop.open(digest)),original.digest),saved);
  assert.equal(Object.keys(await s.evaluate(async digest=>JSON.parse(await window.monufontDesktop.open(digest)).glyphs,original.digest)).length,332);
  assert.deepEqual(exceptions,[]);
  await s.screenshot({path:path.join(dir,'integrated-studio.png')});
  await closeStudio(s);
  // Each installed revision appears immediately in the design tool. The current selection is not silently restyled.
  await app.w.waitForFunction(()=>[...document.querySelectorAll('#pb-font option')].filter(o=>o.value.startsWith('MonuFont draft: ')).length===3);
  const fonts=await app.eval(()=>window.MS.core.fonts.listFonts().filter(n=>n.startsWith('MonuFont draft: ')).map(name=>({name,digest:window.MS.core.fonts.getFont(name).digest})));
  const m=fonts.find(f=>f.digest===original.digest).name,c=fonts.find(f=>f.digest===caps.digest).name;
  async function place(font,text,y){
   await app.eval(()=>window.MS.clearSelection());await app.w.selectOption('#pb-font',font);
   await app.w.fill('#pb-cap','2');await app.w.press('#pb-cap','Enter');
   const id=await app.addText(text,0,y);return app.eval(id=>{const ms=window.MS,t=ms.doc.get(id);return{path:ms.core.text.outline(t),shape:ms.core.fonts.getFont(t.font).layoutLine(t.text).path,cap:ms.core.text.measureCap(t),drawn:!!document.querySelector('#world [data-id="'+id+'"]')};},id);
  }
  const a=await place(m,'Smith 1941 – 2024',0),b=await place(c,'Smith 1941 – 2024',3),d=await place(c,'SMITH 1941 – 2024',6);
  for(const r of [a,b,d]){assert.ok(r.drawn);near(r.cap,2,.001);assert.ok(r.path.length)}
  assert.notDeepEqual(a.shape,b.shape);assert.deepEqual(b.shape,d.shape);
  expected=[a.path,b.path,d.path];
  await app.eval(async file=>{const ms=window.MS;ms.saveDialog=async()=>file;await ms.files.saveJob(true)},job);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(job,'utf8')).monuFonts).length,2);
  // Opening from the second entry point reuses the editor and installed projects.
  const reopened=await open(app,'#pb-newfont');assert.equal((await reopened.evaluate(()=>window.monufontDesktop.list())).length,3);await closeStudio(reopened);
  await stop(app);app=null;
  fs.rmSync(profile,{recursive:true,force:true});
  app=await launch({settings:{checkForUpdates:false}});
  assert.equal(await app.eval(()=>window.MS.core.fonts.listFonts().some(n=>n.startsWith('MonuFont draft: '))),false);
  const paths=await app.eval(async file=>{const ms=window.MS;await ms.files.openJob(file);return ms.doc.objects.filter(o=>o.type==='text').map(t=>ms.core.text.outline(t))},job);
  assert.deepEqual(paths,expected);
  await app.shot('monufont-integrated-reopened');
 }finally{
  if(app){try{await app.eval(()=>window.MS.dirty=false)}catch{}await stop(app)}
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

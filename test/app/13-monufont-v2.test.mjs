// Real Studio exports, actual Electron UI, isolated profiles, no production release.
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {launch,assert,tmp,near,ROOT} from './helpers.mjs';

async function withDesktop(name,run){
 console.log(name+': launch isolated packaged profile');
 const app=await launch();
 try{
  const result=await run(app);
  console.log(name+': assertions and screenshot passed');
  return result;
 }catch(err){try{await app.shot(name+'-error');}catch(_){}throw err;}
 finally{
  try{await app.eval(()=>{window.MS.dirty=false;});}catch(_){}
  if(process.platform==='darwin'){
   // Closing the last window does not quit the Mac app (window-all-closed is intentionally
   // platform-specific). Match check-mdft.cjs: exit the Electron main process, then prove
   // it is gone before starting the separate clean-profile reopening test.
   const proc=app.proc;
   const exited=()=>proc.exitCode!==null||proc.signalCode!==null;
   if(!exited()){
    let timer;
    const done=new Promise((resolve,reject)=>{
     proc.once('exit',resolve);
     timer=setTimeout(()=>reject(new Error(name+': packaged Mac app did not exit within 15 seconds')),15000);
    });
    try{
     void app.ea.evaluate(({app})=>{setImmediate(()=>app.exit(0));return true;}).catch(()=>{});
     await done;
     assert.equal(proc.exitCode,0,name+': packaged Mac app must exit cleanly');
    }finally{
     clearTimeout(timer);
     if(!exited())proc.kill('SIGKILL');
    }
   }
  }else await app.ea.close();
  console.log(name+': packaged process closed');
 }
}
test('actual full Studio mixed and all-caps fonts import, letter, save and reopen in clean MonuDraft',async()=>{
 const root=tmp('mnfnt-v2'), job=path.join(root,'Studio-v2.mdft');
 const names=['Studio-Mixed','Studio-AllCaps'];
 const files=names.map(name=>{
  const f=path.join(root,name+'.mnfnt');
  fs.writeFileSync(f,zlib.gunzipSync(fs.readFileSync(path.join(ROOT,'test','fixtures','monufont',name+'.mnfnt.gz'))));
  return f;
 });
 let original;
 try{
  await withDesktop('monufont-v2-import',async app=>{
   for(const file of files){
    await app.nextFile(file); await app.w.locator('#pb-importfont').click();
    await app.w.waitForFunction(n=>[...document.querySelectorAll('#pb-font option')].filter(o=>o.value.startsWith('MonuFont draft: ')).length===n,files.indexOf(file)+1);
   }
   const fonts=await app.eval(()=>window.MS.core.fonts.listFonts().filter(f=>f.startsWith('MonuFont draft: ')).map(name=>({name,mode:window.MS.core.fonts.getFont(name).caseMode})));
   assert.equal(fonts.length,2);
   const mixed=fonts.find(f=>f.mode==='mixed').name, caps=fonts.find(f=>f.mode==='uppercase').name;
   async function place(font,txt,y){
    await app.eval(()=>window.MS.clearSelection());
    await app.w.selectOption('#pb-font',font);
    await app.w.fill('#pb-cap','2'); await app.w.press('#pb-cap','Enter');
    const id=await app.addText(txt,0,y);
    assert.ok(id);
    return app.eval(id=>{const m=window.MS,t=m.doc.get(id);return {font:t.font,text:t.text,cap:m.core.text.measureCap(t),drawn:!!document.querySelector('#world [data-id="'+id+'"]'),shape:m.core.fonts.getFont(t.font).layoutLine(t.text),path:m.core.text.outline(t)};},id);
   }
   const a=await place(mixed,'Smith 1941 – 2024',0);
   const b=await place(caps,'Smith 1941 – 2024',3);
   const c=await place(caps,'SMITH 1941 – 2024',6);
   for(const r of [a,b,c]){assert.ok(r.drawn);near(r.cap,2,.001);assert.ok(r.path.length);}
   assert.equal(a.font,mixed); assert.equal(b.font,caps);assert.equal(c.font,caps);
   assert.notDeepEqual(a.shape.path,b.shape.path);assert.deepEqual(b.shape,c.shape);
   original=[a,b,c].map(r=>r.path);
   await app.eval(async file=>{const m=window.MS;m.saveDialog=async()=>file;await m.files.saveJob(true);},job);
   const d=JSON.parse(fs.readFileSync(job,'utf8'));assert.equal(d.version,3);
   assert.equal(Object.keys(d.monuFonts).length,2);
   await app.shot('monufont-v2-saved');
  });
  for(const file of files)fs.unlinkSync(file);
  await withDesktop('monufont-v2-reopen',async app=>{
   assert.equal(await app.eval(()=>window.MS.core.fonts.listFonts().some(n=>n.startsWith('MonuFont draft: '))),false);
   const result=await app.eval(async file=>{const m=window.MS;await m.files.openJob(file);return m.doc.objects.filter(o=>o.type==='text').map(t=>({path:m.core.text.outline(t),drawn:!!document.querySelector('#world [data-id="'+t.id+'"]'),available:[...document.querySelectorAll('#pb-font option')].some(o=>o.value===t.font)}));},job);
   assert.equal(result.length,3);assert.ok(result.every(r=>r.drawn&&r.available));assert.deepEqual(result.map(r=>r.path),original);
   await app.shot('monufont-v2-reopened');
  });
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

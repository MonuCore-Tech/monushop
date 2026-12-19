import {test} from 'node:test';
import {withApp,assert} from './helpers.mjs';
test('Mac: new Dock window honors unsaved changes after original closes',{skip:process.platform!=='darwin'},async()=>{
 await withApp('reopen',async({ea,w})=>{
  await ea.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());
  if (!w.isClosed()) await w.waitForEvent('close',{timeout:15000});
  assert.equal(await ea.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),0);
  const ready=ea.waitForEvent('window',{timeout:15000});
  await ea.evaluate(({app,dialog})=>{global.prompts=[];dialog.showMessageBox=async(win,opts)=>{global.prompts.push(opts.title);return {response:2}};app.emit('activate')});
  const win=await ready;
  await win.waitForFunction(()=>window.MS?.doc && window.MS.canvas);
  await win.evaluate(()=>{window.MS.dirty=true});
  await ea.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());
  await win.waitForTimeout(700);
  assert.ok((await ea.evaluate(()=>global.prompts)).includes('Unsaved changes'));
  assert.ok(!win.isClosed());
 });
});
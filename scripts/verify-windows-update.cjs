const { _electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const [from,to] = process.argv.slice(2);
assert(process.env.GITHUB_ACTIONS && process.platform==='win32');
const dir = path.join(process.env.RUNNER_TEMP,'DraftTest');
const exe = path.join(dir,'MonuDraft.exe');
const profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'DraftProfile'));
fs.writeFileSync(path.join(profile,'settings.json'), JSON.stringify({checkForUpdates:false}));
async function digest(version){
  const r = await fetch('https://github.com/MonuCore-Tech/monushop/releases/download/v'+version+'/SHA256SUMS.txt');
  assert(r.ok);
  return (await r.text()).split(/\r?\n/).find(l=>l.endsWith('  MonuDraft-Setup-'+version+'.exe')).slice(0,64);
}
async function install(f,v) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),await digest(v));
  console.log('Verified checksum for',v);
  execFileSync(f,['/S','/currentuser','/D='+dir],{timeout:120000});
  assert(fs.existsSync(exe));
}
async function check(version,expected) {
  const app = await _electron.launch({executablePath:exe,env:{...process.env,MONUDRAFT_USER_DATA:profile}});
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(()=>window.MS?.doc);
    assert.equal(await app.evaluate(({app})=>app.getVersion()),version);
    const message = await app.evaluate(({Menu,dialog})=>new Promise(resolve=>{
      const timer=setTimeout(()=>resolve({title:'Timed out'}),105000);
      dialog.showMessageBox=async (...args)=>{
        const {title,message,detail}=args.at(-1);
        console.log(title,message);
        if(title==='Update available' && message.includes(' '+process.env.TARGET+' '))return {response:0};
        clearTimeout(timer); resolve({title,message,detail});return {response:1};
      };
      Menu.getApplicationMenu().items.find(i=>i.label==='Help').submenu.items.find(i=>i.label.startsWith('Check for Updates')).click();
    }));
    console.log(version, message.title, message.message);
    assert.equal(message.title,expected);
    assert(message.message.includes(to));
  } finally {await app.close();}
}
(async()=>{
  await install(path.resolve('MonuDraft-Setup-'+from+'.exe'),from);
  await check(from,'Update ready');
  const cache=path.join(process.env.LOCALAPPDATA,'monushop-updater','pending');
  const file=fs.readdirSync(cache).find(s=>s.endsWith('.exe'));
  await install(path.join(cache,file),to);
  await check(to,'No updates');
})().catch(e=>{console.error(e);process.exitCode=1});

const { _electron } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
(async () => {
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'MD file test '));
  const file = path.join(root, 'Rose-Garden.mdft');
  const response = await fetch('https://monudraft.com/Rose-Garden.mdft');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /Rose-Garden\.mdft/);
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(data).digest('hex'), '74699ba27024505391d0f856bdeccd1ca0480042bfd513ea3c9123d5f0051d59');
  fs.writeFileSync(file, data);
  const app = await _electron.launch({executablePath:process.env.MAC_EXE || path.resolve('dist/win-unpacked/MonuDraft.exe'),args:[file],env:{...process.env,MONUDRAFT_USER_DATA:root}});
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.MS?.file && window.MS.canvas.renderedPaths > 0);
    const counts = await page.evaluate(() => {
      const m = window.MS;
      const objects = m.doc.objects;
      return [objects.length, objects.filter(o => document.querySelector('#world [data-id="'+o.id+'"]')).length];
    });
    console.log('Loaded objects and drawn objects', counts);
    assert.deepEqual(counts,[321,321]);
    assert.ok(await page.evaluate(() => window.MS.canvas.renderedPaths >= 321));
    await page.screenshot({path:'Bennett.png'});
    const result = await page.evaluate(async () => {
      const m = window.MS, original = m.file, dir = m.path.dirname(original), names = [];
      m.saveDialog = async o => { names.push(o.defaultPath); return m.path.join(dir,o.defaultPath); };
      await m.files.saveCopy();
      await m.files.saveJob(true);
      const saved = m.file, before = m.doc.serialize();
      await m.files.newJob();
      await m.files.openJob(saved);
      const same = before === m.doc.serialize();
      const legacy = [];
      for(const ext of ['monushop','monudraft']){
        const f = m.path.join(dir,'legacy.'+ext);
        m.fs.copyFileSync(original,f);
        await m.files.openJob(f);
        legacy.push(m.doc.objects.length);
      }
      await m.files.openJob(original);
      await m.files.newJob();
      await m.files.saveJob(false);
      return {names,same,legacy};
    });
    console.log(result);
    assert.equal(result.same,true);
    assert.deepEqual(result.legacy,[321,321]);
    assert.equal(result.names.length,3);
    for(const name of result.names) { assert.match(name,/\.mdft$/); assert.ok(fs.existsSync(path.join(root,name))); }
    assert.deepEqual(fs.readFileSync(file), data);
    fs.mkdirSync('explorer-test',{recursive:true});
    fs.copyFileSync(file,'explorer-test/Bennett.mdft');
    for (const name of result.names.slice(0,2)) {
      const bytes=fs.readFileSync(path.join(root,name));
      assert.ok(JSON.parse(bytes).thumbnailJpeg.length>1000);
      if (process.platform === 'darwin') {
        const resource = require('child_process').execFileSync('xattr',['-p','com.apple.ResourceFork',path.join(root,name)],{maxBuffer:4e6});
        require('child_process').execFileSync('./check-icon',[path.join(root,name)],{stdio:'inherit'});
        console.log('Finder resource bytes',resource.length);
      }
      fs.writeFileSync('explorer-test/'+name,bytes);
    }
  } finally { if (process.platform === 'darwin') await app.evaluate(({app})=>setImmediate(()=>app.exit(0)) && true).catch(()=>{}); else await app.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});


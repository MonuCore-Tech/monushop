'use strict';
// Usage: node scripts/sync-monufont.cjs /path/to/clean/monufont-checkout
// Canonical source is MonuCore-Tech/monufont. Never edit the vendored bundle in this repository.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),assert=require('node:assert/strict');
const src=process.argv[2];if(!src)throw Error('Provide the canonical MonuFont Git checkout.');
const git=(...args)=>cp.execFileSync('git',['-C',src,...args],{encoding:'utf8'}).trim();
const commit=git('rev-parse','HEAD');assert.match(commit,/^[a-f0-9]{40}$/);
assert.equal(git('status','--porcelain'),'','Use a clean committed MonuFont checkout.');
const names=git('ls-files').split('\n').filter(p=>p.startsWith('assets/')||['index.html','app.js','catalog.js','studio.js','studio.css','mnfnt-format.js'].includes(p)).sort();
for(const required of ['index.html','app.js','catalog.js','studio.js','studio.css','mnfnt-format.js','assets/opentype-LICENSE.txt'])assert.ok(names.includes(required),required);
const dir=path.join(__dirname,'../app/monufont'),tmp=fs.mkdtempSync(path.join(__dirname,'../app/monufont-stage-'));
const lock={repository:'MonuCore-Tech/monufont',commit,files:{}};
try{
 for(const file of names){const bytes=cp.execFileSync('git',['-C',src,'show',commit+':'+file],{maxBuffer:32*1024*1024});const dst=path.join(tmp,file);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,bytes);lock.files[file]={sha256:crypto.createHash('sha256').update(bytes).digest('hex'),size:bytes.length};}
 fs.rmSync(dir,{recursive:true,force:true});fs.renameSync(tmp,dir);
 fs.writeFileSync(path.join(__dirname,'../app/monufont-lock.json'),JSON.stringify(lock,null,2)+'\n');
}catch(e){fs.rmSync(tmp,{recursive:true,force:true});throw e}
require('./check-monufont-bundle.cjs');

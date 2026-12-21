'use strict';
// A release must carry exactly the pinned canonical MonuFont web bundle, including OFL notices.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('node:assert/strict');
const base=path.join(__dirname,'../app/monufont');
const lock=require('../app/monufont-lock.json');
assert.match(lock.commit,/^[a-f0-9]{40}$/);
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);}
assert.deepEqual(walk(base).map(p=>path.relative(base,p).split(path.sep).join('/')).sort(),Object.keys(lock.files).sort());
for(const [file,meta] of Object.entries(lock.files)){
 const bytes=fs.readFileSync(path.join(base,file));assert.equal(bytes.length,meta.size,file);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),meta.sha256,file);
}
assert.equal(require('../core/mnfnt-format'),require('../app/monufont/mnfnt-format'));
console.log('MonuFont: '+Object.keys(lock.files).length+' pinned web assets verified, including one shared native schema; canonical '+lock.commit);

import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {hash} from '../lib/files.mjs';
import {example} from '../lib/example.mjs';
import {recover} from '../lib/recover.mjs';
import {compare,seal,verify} from '../lib/verify.mjs';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-verify-'));
after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:5}));
const opts={libs:[],libraryDirs:[],encoding:'auto',system:false,resources:true};
function build(name,kind,zip) {
  const dir=path.join(temp,name);
  fs.mkdirSync(dir);
  recover(example(kind),dir,opts);
  seal(dir,zip);
  return dir;
}
const good=build('good','native',false), zipped=build('zipped','native',true);
let n=0;
function copy(from=good) {
  const dir=path.join(temp,'copy-'+(++n));
  fs.cpSync(from,dir,{recursive:true});
  return dir;
}
const rejects=(dir,message,code='VERIFY')=>assert.throws(()=>verify(dir),err=>{
  assert.equal(err.code,code,err.message);
  assert.match(err.message,message);
  return true;
});
const sums=dir=>path.join(dir,'SHA256SUMS');
function reseal(dir) {
  fs.rmSync(sums(dir),{force:true});
  seal(dir);
}
function rewrite(dir,file,change) {
  const at=path.join(dir,file), data=JSON.parse(fs.readFileSync(at,'utf8'));
  change(data);
  fs.writeFileSync(at,JSON.stringify(data,null,2)+'\n');
}

test('one changed byte in any kind of file is found and the file is named',()=>{
  assert.equal(verify(good).ok,true);
  for (const file of ['review-utf8/Calculator.cls','raw-utf8/Calculator.cls','vb6-cp949/Project.vbp','evidence/lines.csv',
    'evidence/issues.csv','inventory.json','run.json','viewer/Calculator.cls.html','index.html','.gitignore']) {
    const dir=copy(), at=path.join(dir,file), data=fs.readFileSync(at);
    data[data.length>>1]^=1;
    fs.writeFileSync(at,data);
    rejects(dir,new RegExp('Changed \\(1\\): '+file.replaceAll('.','\\.')+'\\.$'));
  }
  const zip=copy(zipped), at=path.join(zip,'recovery.zip'), data=fs.readFileSync(at);
  data[data.length>>1]^=1;
  fs.writeFileSync(at,data);
  rejects(zip,/recovery\.zip differs/);
});

test('a deleted ZIP is reported as missing, and a result without one is complete',()=>{
  assert.equal(verify(zipped).zip,true);
  assert.equal(verify(good).zip,false);
  const dir=copy(zipped);
  fs.unlinkSync(path.join(dir,'recovery.zip'));
  rejects(dir,/^Missing: recovery\.zip\. This result was made with a ZIP\./);
  // Earlier versions did not record it.
  rewrite(dir,'run.json',r=>{delete r.zip;});
  reseal(dir);
  assert.equal(verify(dir).zip,false);
});

// Holds a file so that nobody else can open it. Only Windows knows such a lock.
const exclusive=fs.constants.O_RDWR|0x10000000;
const hold=(file,time)=>new Promise((done,fail)=>{
  const w=new Worker("const fs=require('node:fs'),{workerData:d,parentPort:p}=require('node:worker_threads');"+
    'const fd=fs.openSync(d.file,d.flags);p.postMessage(1);setTimeout(()=>fs.closeSync(fd),d.time);',
  {eval:true,workerData:{file,time,flags:exclusive}});
  // In an object: a bare promise would make the caller wait for the release.
  w.once('message',()=>done({released:new Promise(end=>w.once('exit',end))}));
  w.once('error',fail);
});
test('a file that another program holds for a moment is waited for, then named',{skip:process.platform!=='win32'},async()=>{
  // The first two files that verify reads.
  for (const file of ['SHA256SUMS','.gitignore']) {
    const {released}=await hold(path.join(zipped,file),250);
    assert.equal(verify(zipped).zip,true,file);
    await released;
  }
  for (const file of ['recovery.zip','run.json','evidence/lines.csv','vb6-cp949/Calculator.cls']) {
    const fd=fs.openSync(path.join(zipped,file),exclusive);
    try {assert.throws(()=>verify(zipped,[10,10]),{code:'EBUSY',message:'Another program is using the file. ('+file+')'});}
    finally {fs.closeSync(fd);}
  }
  assert.equal(verify(zipped,[]).ok,true);
});
test('sealing waits too, and a failed archive leaves no half ZIP',{skip:process.platform!=='win32'},async()=>{
  const dir=copy();
  fs.unlinkSync(sums(dir));
  const {released}=await hold(path.join(dir,'.gitignore'),250);
  seal(dir,true);
  await released;
  assert.equal(verify(dir).zip,true);
  // The checksums are done when the archive reads a file that is gone.
  const other=copy(), real=fs.readSync;
  fs.unlinkSync(sums(other));
  let reads=0;
  fs.readSync=(...args)=>{if (fs.existsSync(path.join(other,'recovery.zip')) && ++reads>2) throw Object.assign(new Error('EIO'),{code:'EIO'});return real(...args);};
  try {assert.throws(()=>seal(other,true),{code:'EIO'});}
  finally {fs.readSync=real;}
  assert.equal(fs.existsSync(path.join(other,'recovery.zip')),false);
  rejects(other,/^Missing: recovery\.zip/);
});

test('a damaged, reordered or incomplete SHA256SUMS is rejected',()=>{
  const edit=(change,message)=>{
    const dir=copy(), text=fs.readFileSync(sums(dir),'utf8');
    fs.writeFileSync(sums(dir),change(text));
    rejects(dir,message);
  };
  edit(t=>(t[0]==='0'?'1':'0')+t.slice(1),/Changed \(1\): \.gitignore/);
  edit(t=>'x'+t.slice(1),/line 1 is unreadable/);
  edit(t=>t.slice(0,-1),/cut off/);
  edit(t=>{const rows=t.trimEnd().split('\n');[rows[3],rows[4]]=[rows[4],rows[3]];return rows.join('\n')+'\n';},/different order/);
  edit(t=>t.split('\n')[0]+'\n'+t,/line 2 is unreadable or repeated/);
  edit(t=>t.slice(t.indexOf('\n')+1),/Added \(1\): \.gitignore/);
  const none=copy();
  fs.unlinkSync(sums(none));
  rejects(none,/Missing: SHA256SUMS/);
});

test('missing and added files are listed, at most five by name',()=>{
  const dir=copy();
  fs.unlinkSync(path.join(dir,'evidence','lines.csv'));
  fs.writeFileSync(path.join(dir,'viewer','extra.html'),'');
  rejects(dir,/Missing \(1\): evidence\/lines\.csv\. Added \(1\): viewer\/extra\.html\.$/);
  const many=copy();
  for (let i=0;i<7;i++) fs.writeFileSync(path.join(many,'new-'+i),'');
  rejects(many,/Added \(7\): new-0, new-1, new-2, new-3, new-4 and 2 more\.$/);
});

test('a missing folder is not reported as a changed one',()=>{
  rejects(path.join(temp,'absent'),/not found/,'ENOENT');
  assert.throws(()=>compare(good,path.join(temp,'absent')),err=>err.code==='ENOENT'&&/Second folder/.test(err.message));
  rejects(path.join(good,'run.json'),/Expected a local recovery directory/);
});

test('counts that disagree are found even when every hash matches',()=>{
  const cases=[
    ['run.json',r=>{r.flagged=0;},/Issue totals/],
    ['run.json',r=>{r.noted+=1;},/Issue totals/],
    ['run.json',r=>{r.flagLevels['empty-body']=1;},/Issue totals/],
    ['run.json',r=>{r.unknownArguments+=1;},/Issue totals/],
    ['run.json',r=>{r.procedures=2;},/Procedure or object totals/],
    ['run.json',r=>{r.objects=2;},/Procedure or object totals/],
    ['run.json',r=>{r.failed=1;},/Inventory and evidence counts/],
    ['run.json',r=>{r.instructions+=1;},/Inventory and evidence counts/],
    ['run.json',r=>{r.tables.blocks+=1;},/Evidence row count mismatch: blocks/],
    ['run.json',r=>{r.tables.none=0;},/Incomplete evidence tables/],
    ['run.json',r=>{r.candidatesByRound[0]+=1;},/Review counts/],
    ['run.json',r=>{r.findings['empty-body']=2;},/Issue or form error totals/],
    ['run.json',r=>{r.formErrors=1;},/Issue or form error totals/],
    ['run.json',r=>{r.executed=true;},/Invalid run metadata/],
    ['run.json',r=>{delete r.findings;},/expected form \(TypeError at lib\/verify\.mjs:\d+\)/],
    ['inventory.json',v=>{v.procedures[0].issues=[];},/Review counts|Issue totals/],
    ['inventory.json',v=>{v.procedures[0].hash=hash('x');},/digest or address mismatch: 0x/],
    ['inventory.json',v=>{v.objects[0].count=2;},/Procedure count mismatch in Calculator\.cls/],
  ];
  for (const [file,change,message] of cases) {
    const dir=copy();
    rewrite(dir,file,change);
    reseal(dir);
    rejects(dir,message);
  }
  // Both copies of the text, so that only the comment with the address is wrong.
  const text=(change,...folders)=>{
    const dir=copy();
    for (const folder of folders) {
      const at=path.join(dir,folder,'Calculator.cls');
      fs.writeFileSync(at,change(fs.readFileSync(at,'latin1')),'latin1');
    }
    reseal(dir);
    return dir;
  };
  const moved=t=>t.replace("' 0x00400980","' 0x00400984");
  rejects(text(moved,'review-utf8','vb6-cp949'),/digest or address mismatch: 0x00400980/);
  rejects(text(moved,'raw-utf8'),/digest or address mismatch: 0x00400980/);
  rejects(text(t=>t+"' x",'vb6-cp949'),/Legacy encoding does not match UTF-8: Calculator\.cls/);
  const dir=copy();
  fs.writeFileSync(path.join(dir,'run.json'),'{');
  reseal(dir);
  rejects(dir,/run\.json is not valid JSON/);
});

test('results of v0.1.0 are accepted and compared with the same levels',()=>{
  // That version wrote run/1 with 28 views and neither levels nor notes.
  const old=copy();
  rewrite(old,'run.json',r=>{delete r.flagLevels;delete r.noted;r.version='0.1.0';});
  reseal(old);
  assert.equal(verify(old).ok,true);
  const same=compare(old,good);
  assert.deepEqual([same.flags,same.changed,same.flaggedDelta],[{up:0,down:0,same:1},[],0]);

  // Without levels every flag counts, a note included. compare applies today's levels.
  const swap=(dir,kind)=>{
    const csv=path.join(dir,'evidence','issues.csv');
    fs.writeFileSync(csv,fs.readFileSync(csv,'utf8').replace(/empty-body\r\n$/,kind+'\r\n'));
    rewrite(dir,'run.json',r=>{r.findings={[kind]:1};});
    rewrite(dir,'inventory.json',v=>{v.procedures[0].issues=[kind];});
    // The view for empty bodies loses its only candidate.
    rewrite(dir,'run.json',r=>{r.candidatesByRound=r.candidatesByRound.map((c,i)=>i===8?0:c);});
    rewrite(dir,'inventory.json',v=>{v.procedures[0].rounds=v.procedures[0].rounds.filter(k=>k!==9);});
    reseal(dir);
  };
  const note=copy();
  rewrite(note,'run.json',r=>{delete r.flagLevels;delete r.noted;});
  swap(note,'cleanup-range');
  assert.equal(verify(note).report.flagged,1);
  const less=compare(good,note), more=compare(note,good);
  assert.deepEqual([less.flags,less.flaggedDelta,less.changed[0].reviewRowsDelta],[{up:0,down:1,same:0},-1,-1]);
  assert.deepEqual([more.flags,more.flaggedDelta],[{up:1,down:0,same:0},1]);
});

test('results of two different files are not compared',()=>{
  const other=build('other','pcode',false);
  assert.equal(verify(other).ok,true);
  assert.throws(()=>compare(good,other),{code:'VERIFY',message:'Only compare passes over the same input hash.'});
});

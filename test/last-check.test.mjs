import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {droppedPaths,hash,localPath,Output,readLimited} from '../lib/files.mjs';
import {example} from '../lib/example.mjs';
import {recover} from '../lib/recover.mjs';
import {compare,seal,verify} from '../lib/verify.mjs';
import {root,run} from './support/cli.mjs';
import {workspace} from './support/run.mjs';

const temp=workspace('vb6-last-');
const at=(...s)=>path.join(temp,...s);
const opts={libs:[],libraryDirs:[],encoding:'auto',system:false,resources:true};
const settle=(done,ms=20000)=>new Promise((resolve,reject)=>{
  const end=Date.now()+ms;
  const timer=setInterval(()=>{
    const value=done();
    if (value || Date.now()>end) {clearInterval(timer);value?resolve(value):reject(new Error('Nothing happened in time'));}
  },1);
});
function build(name,kind,extra) {
  fs.mkdirSync(at(name));
  recover(example(kind),at(name),{...opts,...extra});
  seal(at(name));
  return at(name);
}
const good=build('good','native');
let n=0;
// A copy whose list of hashes is made again, so only the records can tell.
function altered(change) {
  const dir=at('copy-'+(++n));
  fs.cpSync(good,dir,{recursive:true});
  const edit=(file,put)=>fs.writeFileSync(path.join(dir,file),put(fs.readFileSync(path.join(dir,file),'utf8')));
  change(edit,(file,put)=>edit(file,text=>{const data=JSON.parse(text);put(data);return JSON.stringify(data,null,2)+'\n';}));
  fs.rmSync(path.join(dir,'SHA256SUMS'));
  seal(dir);
  return dir;
}
const refused=(dir,message)=>assert.throws(()=>verify(dir),err=>{
  assert.equal(err.code,'VERIFY',err.message);
  assert.match(err.message,message);
  return true;
});

test('a result damaged before the last check is not published',async()=>{
  // A table that the run does not know appears in the unfinished folder.
  const work=run(['demo','--json','--out','damaged/out'],{cwd:temp});
  const stage=await settle(()=>fs.existsSync(at('damaged')) && fs.readdirSync(at('damaged')).find(f=>f.startsWith('.vb6-')));
  fs.mkdirSync(at('damaged',stage,'evidence'),{recursive:true});
  fs.writeFileSync(at('damaged',stage,'evidence','extra.csv'),'a\r\n1\r\n');
  const r=await work;
  assert.equal(r.status,3,r.stdout+r.stderr);
  assert.deepEqual(JSON.parse(r.stderr),{ok:false,code:'VERIFY',error:'The files differ from SHA256SUMS. Added (1): evidence/extra.csv.'});
  assert.equal(fs.existsSync(at('damaged')),false);
});

test('one wrong record is found even when every hash matches',()=>{
  const id='0x00400980', first=change=>v=>change(v.procedures[0]);
  for (const [file,change,message] of [
    ['run.json',r=>{r.schema='vb6-recovery/run/3';},/Invalid run metadata/],
    ['run.json',r=>{r.input='x';},/Invalid run metadata/],
    ['run.json',r=>{r.codepage='cp999';},/Invalid run metadata/],
    ['run.json',r=>{r.compiled=true;},/Invalid run metadata/],
    ['run.json',r=>{r.originalSourceCompared=true;},/Invalid run metadata/],
    ['run.json',r=>{r.behaviorTested=true;},/Invalid run metadata/],
    ['run.json',r=>{r.actions.BeginTrans=1;},/Transaction totals/],
    ['run.json',r=>{r.actions.CommitTrans=1;},/Transaction totals/],
    ['run.json',r=>{Object.assign(r.actions,{BeginTrans:1,CommitTrans:-1});},/Transaction totals/],
    ['run.json',r=>{r.candidatesByRound.pop();},/Review counts/],
    ['inventory.json',v=>{v.objects.push({...v.objects[0],count:0,file:'Other.cls'});},/Procedure or object totals/],
    ['inventory.json',first(p=>{p.tx=1;}),/Inventory and evidence counts/],
    ['inventory.json',first(p=>{p.blocks+=1;}),/Inventory and evidence counts/],
    ['inventory.json',first(p=>{p.calls=1;}),/Inventory and evidence counts/],
    ['inventory.json',first(p=>{p.alternatives=1;}),/Inventory and evidence counts/],
    ['inventory.json',first(p=>{p.issues=['decompile-failed'];}),/Inventory and evidence counts/],
    ['inventory.json',first(p=>{p.rounds=[];}),/Review counts/],
    ['inventory.json',v=>{v.objects[0].formErrors=1;},/Issue or form error totals/],
    ['inventory.json',first(p=>{p.id='0x980';}),/Duplicate or invalid procedure address/],
    ['inventory.json',v=>{v.objects[0].file='../Calculator.cls';},/Duplicate or unsafe project file/],
    ['inventory.json',first(p=>{p.start=0;}),/Invalid procedure line range: 0x00400980/],
    ['inventory.json',first(p=>{p.end=1e6;}),/Invalid procedure line range/],
    ['inventory.json',first(p=>{p.rawStart=0;}),/Invalid procedure line range/],
    ['inventory.json',first(p=>{p.rawEnd=1e6;}),/Invalid procedure line range/],
    ['inventory.json',first(p=>{p.rawHash=hash('x');}),/digest or address mismatch: 0x00400980/],
    ['inventory.json',first(p=>{p.unknown=1;}),/Issue totals/],
  ]) refused(altered((edit,record)=>record(file,change)),message);

  const start=JSON.parse(fs.readFileSync(path.join(good,'inventory.json'),'utf8')).procedures[0].start;
  // The text before the corrections has a hash of its own.
  refused(altered(edit=>edit('raw-utf8/Calculator.cls',t=>t.replace('End Sub','End  Sub'))),new RegExp('digest or address mismatch: '+id));
  refused(altered(edit=>edit('viewer/Calculator.cls.html',t=>t.replace('id="L'+start+'"','id="M'+start+'"'))),
    new RegExp('Missing viewer line anchor: '+id));
  refused(altered(edit=>['review-utf8','vb6-cp949'].forEach(d=>edit(d+'/Project.vbp',t=>t.replace('Calculator.cls','Calculator.bas')))),
    /Project entry not found/);
  refused(altered((edit,record)=>{
    edit('evidence/encoding.csv',t=>t+t.trimEnd().replace(/^\ufeff/,'').split(',').map(()=>'1').join(',')+'\r\n');
    record('run.json',r=>{r.tables.encoding=1;});
  }),/Project coverage or encoding counts/);
});

test('a comparison counts from the first folder to the second',()=>{
  const base=build('before','pcode'), run=JSON.parse(fs.readFileSync(path.join(base,'run.json'),'utf8'));
  const [procedure,,,,line,va,,,before]=fs.readFileSync(path.join(base,'evidence','lines.csv'),'utf8').split('\r\n')[1].split(',');
  fs.writeFileSync(at('edits.json'),JSON.stringify({schema:'vb6-recovery/edits/1',input:run.input,engine:run.engine.sha256,
    edits:[{procedure,line:+line,va,before,text:'var_14 = ?'}]}));
  const edited=build('after','pcode',{edits:at('edits.json')});
  // One question mark and two flags more: unknown-argument and recovered-edit.
  const row=k=>({id:procedure,unknownDelta:k,flagsDelta:2*k,reviewRowsDelta:2*k});
  const more=compare(base,edited), less=compare(edited,base);
  assert.deepEqual([more.changed,more.unknownDelta,more.flaggedDelta,more.added,more.removed],[[row(1)],1,1,[],[]]);
  assert.deepEqual([less.changed,less.unknownDelta,less.flaggedDelta,less.added,less.removed],[[row(-1)],-1,-1,[],[]]);
});

test('links inside a verified folder are refused by name',()=>{
  const dir=at('linked');
  fs.cpSync(good,dir,{recursive:true});
  fs.mkdirSync(at('elsewhere'));
  // A junction needs no privilege on Windows. Elsewhere the last argument has no effect.
  const link=path.join(dir,'evidence','more');
  fs.symlinkSync(at('elsewhere'),link,'junction');
  try {refused(dir,/Unexpected link or file name: evidence\/more$/);} finally {fs.unlinkSync(link);}
  assert.equal(verify(dir).ok,true);
});

test('an engine file changed by one byte is refused',()=>{
  const app=at('app');
  for (const name of ['bin','lib','vendor','package.json']) fs.cpSync(path.join(root,name),path.join(app,name),{recursive:true});
  const doctor=()=>{
    const r=spawnSync(process.execPath,[path.join(app,'bin','vb6-recovery.mjs'),'doctor','--json'],{windowsHide:true,encoding:'utf8'});
    return [r.status,JSON.parse(r.stdout||r.stderr)];
  };
  assert.equal(doctor()[0],0);
  // One letter of a comment and of a note, so the program would still work.
  for (const [file,find,put] of [['vblens.cjs','\n// src/','\n// Src/'],['pcode-opcodes.json','"source": "v','"source": "V']]) {
    const target=path.join(app,'vendor',file), text=fs.readFileSync(target,'utf8');
    assert.ok(text.includes(find),file);
    fs.writeFileSync(target,text.replace(find,put));
    const [status,error]=doctor();
    assert.deepEqual([status,error.code],[1,'ENGINE'],JSON.stringify(error));
    assert.ok(error.error.includes(file) && /Reinstall/.test(error.error));
    fs.writeFileSync(target,text);
  }
});

test('a file that changes while it is read is refused',async()=>{
  const file=at('moving.bin');
  fs.writeFileSync(file,'');
  fs.truncateSync(file,96*1024*1024);
  // Another thread gives the file a new time again and again until told to stop.
  const stop=new Int32Array(new SharedArrayBuffer(4));
  const other=new Worker(`const fs=require('node:fs'),{workerData:{file,stop},parentPort}=require('node:worker_threads');
    for (let i=1;!Atomics.load(stop,0);i++) {fs.utimesSync(file,i,i);if (i===1) parentPort.postMessage(i);}`,{eval:true,workerData:{file,stop}});
  const ended=new Promise(done=>other.once('exit',done));
  await new Promise((done,fail)=>{other.once('message',done);other.once('error',fail);});
  try {assert.throws(()=>readLimited(file),{code:'INPUT',message:/changed during read/});}
  finally {Atomics.store(stop,0,1);await ended;}
  assert.equal(readLimited(file).length,96*1024*1024);
});

test('one gigabyte of output is the limit for all files together',t=>{
  const written=[];
  t.mock.method(fs,'writeFileSync',file=>{written.push(path.basename(file));});
  const out=new Output(at('large')), quarter=Buffer.alloc(256*1024*1024);
  for (const name of ['a','b','c','d']) out.put(name,quarter);
  assert.throws(()=>out.put('e','x'),{code:'LIMIT',message:/1 GiB/});
  assert.deepEqual(written,['a','b','c','d']);
});

test('an empty input and a cut-off drop are refused before the analysis',async()=>{
  fs.writeFileSync(at('empty.exe'),'');
  const empty=await run(['empty.exe','--json'],{cwd:temp});
  assert.equal(empty.status,1);
  assert.deepEqual(JSON.parse(empty.stderr),{ok:false,code:'INPUT',error:'Expected a non-empty regular file within the size limit.'});
  // The second name has no closing quote, so where the first one ends is not certain.
  const line=String.raw`C:\WINDOWS\system32\cmd.exe /c ""C:\tools\Recover.cmd" C:\a.exe "C:\open"`.slice(0,-1)+' x"';
  assert.deepEqual(droppedPaths(String.raw`cmd.exe /c ""C:\tools\Recover.cmd" C:\a.exe "C:\open"`),[]);
  assert.deepEqual(droppedPaths(line),[]);
});

test('a name relative to a network folder is refused',{skip:process.platform!=='win32'},t=>{
  t.mock.method(process,'cwd',()=>'\\\\server\\share\\programs');
  assert.throws(()=>localPath('a.dll'),{code:'PATH',message:/Copy the file to a folder on this computer/});
  assert.throws(()=>localPath('..\\a.dll'),{code:'PATH'});
});

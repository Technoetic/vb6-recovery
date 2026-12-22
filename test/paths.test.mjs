import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {begin,csvCell,fault,inputStat,localPath,patience,root} from '../lib/files.mjs';
import {lostBranches,nativeGraph,receiverAt,switchCases} from '../lib/native-flow.mjs';
import {pathRows} from '../lib/flow.mjs';
import {loose} from './support/samples.mjs';

const r=name=>({t:'r',r:name,sz:4}), imm=v=>({t:'i',v}), j=v=>({t:'j',v});
const mem=(base,disp=0,sz=4,idx)=>({t:'m',base,disp,sz,idx,sc:idx?4:undefined});
const i=(va,mn,...ops)=>({va,mn,ops,len:1});
const block=(start,insns,...succ)=>({start,insns,succ});
const data={characteristics:0x80000000};
const img={
  isMapped:n=>n>=200 && n<340,offsetOf:n=>n-100,
  u8:n=>({200:1,201:0,202:1,8:0xc3,14:0xc2})[n]||0,
  u32:n=>({300:10,304:12,308:14})[n]||0,
  sectionOf:n=>n>=400 && n<500?data:undefined,
};
const starts=new Set([1,3,10,12,14]);
const guard=block(1,[i(1,'cmp',r('eax'),imm(2)),i(2,'ja',j(14))],14,3);
const jump=(va,reg='eax')=>i(va,'jmp',mem(null,300,4,reg));

test('Select Case with an unsigned bound recovers validated targets and byte remapping',()=>{
  const simple=block(3,[jump(3)]);
  assert.deepEqual(switchCases(img,starts,simple,[guard]).map(x=>x.target),[10,12,14]);
  const indexed=block(3,[i(3,'xor',r('ecx'),r('ecx')),i(4,'mov',r('cl'),mem('eax',200,1)),jump(5,'ecx')]);
  assert.deepEqual(switchCases(img,starts,indexed,[guard]).map(x=>x.target),[12,10,12]);
  const targets=[10,12,14].map(k=>block(k,[i(k,'ret')]));
  const graph=nativeGraph(img,[guard,indexed,...targets]);
  assert.equal(graph.switches.length,3);
  assert.deepEqual(indexed.succ,[12,10]);
  assert.equal(indexed.tail,'switch');
});

test('table bounds, index equivalence and all destinations must be established together',()=>{
  const simple=block(3,[jump(3)]);
  assert.deepEqual(switchCases(img,starts,simple,[guard,guard]),[]);
  assert.deepEqual(switchCases(img,new Set([1,3,10,14]),simple,[guard]),[]);
  assert.deepEqual(switchCases(img,starts,block(3,[jump(3,'ecx')]),[guard]),[]);
  assert.deepEqual(switchCases(img,starts,simple,[block(1,[i(1,'cmp',r('eax'),imm(1024)),i(2,'ja',j(14))],14,3)]),[]);
  const pre=block(0,[i(-1,'mov',r('eax'),mem('ebp',-32)),i(0,'dec',r('eax')),...guard.insns],14,3);
  const lookup=off=>block(3,[i(3,'mov',r('ecx'),mem('ebp',off)),i(4,'lea',r('eax'),mem('ecx',-1)),jump(5)]);
  assert.equal(switchCases(img,starts,lookup(-32),[pre]).length,3);
  assert.equal(switchCases(img,starts,lookup(-36),[pre]).length,0);
  // The bounds check was made on the value less one, the table is read with the value itself.
  assert.deepEqual(switchCases(img,starts,block(3,[i(3,'mov',r('ecx'),mem('ebp',-32)),jump(4,'ecx')]),[pre]),[]);
});

test('both the object pushed and the vtable must derive from the same storage location',()=>{
  const frame=[
    i(1,'mov',r('esi'),mem(null,400)),i(2,'mov',r('edx'),mem('esi')),
    i(3,'push',r('esi')),i(4,'call',mem('edx',68)),
  ];
  const direct=receiverAt(img,block(1,frame),4,[]);
  assert.equal(direct.storage,400);
  assert.equal(direct.mode,'direct');
  const mismatch=frame.slice();
  mismatch[2]=i(3,'push',r('ecx'));
  assert.equal(receiverAt(img,block(1,mismatch),4,[]),undefined);
  // An instruction that is not followed may have changed any register.
  const changed=[...frame.slice(0,3),i(3.5,'add',r('edx'),imm(4)),frame[3]];
  assert.equal(receiverAt(img,block(1,changed),4,[]),undefined);
  const pre=(n,cell)=>block(n,[i(n,'mov',mem('ebp',-40),imm(cell))],5);
  const indirect=block(5,[
    i(5,'mov',r('eax'),mem('ebp',-40)),i(6,'mov',r('ecx'),mem('eax')),
    i(7,'mov',mem('ebp',-44),r('ecx')),i(8,'mov',r('edx'),mem('ebp',-44)),
    i(9,'mov',r('eax'),mem('edx')),i(10,'mov',r('ecx'),mem('ebp',-44)),
    i(11,'push',r('ecx')),i(12,'call',mem('eax',76)),
  ]);
  assert.equal(receiverAt(img,indirect,12,[pre(1,400),pre(3,400)]).mode,'indirect');
  assert.equal(receiverAt(img,indirect,12,[pre(1,400),pre(3,404)]),undefined);
});

test('a call in the first block of a procedure keeps the storage of its object',()=>{
  const entry=[i(1,'push',r('ebp')),i(2,'mov',r('ebp'),r('esp')),i(3,'mov',r('eax'),{...mem(null,0),seg:'fs'}),
    i(4,'push',r('eax')),i(5,'mov',{...mem(null,0),seg:'fs'},r('esp')),i(6,'mov',r('eax'),mem(null,400)),
    i(7,'mov',r('edx'),mem('eax')),i(8,'push',r('eax')),i(9,'call',mem('edx',68))];
  assert.equal(receiverAt(img,block(1,entry),9,[]).storage,400);
  // A slot of the caller's frame says nothing about the new one.
  const stale=[i(1,'mov',mem('ebp',-40),imm(400)),i(2,'mov',r('ebp'),r('esp')),i(3,'mov',r('eax'),mem('ebp',-40)),
    i(4,'mov',r('ecx'),mem('eax')),i(5,'mov',r('edx'),mem('ecx')),i(6,'push',r('ecx')),i(7,'call',mem('edx',68))];
  assert.equal(receiverAt(img,block(1,stale),7,[]),undefined);
  const other=entry.toSpliced(6,0,i(6.5,'mov',mem('ecx',4),r('eax')));
  assert.equal(receiverAt(img,block(1,other),9,[]),undefined);
});

const event=(va,action,receiver,storage)=>({va,action,receiver,storage,line:va});
const graph=blocks=>({blocks,byVA:new Map(blocks.flatMap(b=>b.insns.map(o=>[o.va,b.start]))),calls:new Map()});
test('path traversal matches a receiver across textual aliases but distinguishes equal names on different cells',()=>{
  const blocks=[block(1,[i(1,'call')],2),block(2,[i(2,'call')],3),block(3,[i(3,'call')])];
  const events=[event(1,'BeginTrans','alpha',400),event(2,'CommitTrans','alpha',404),event(3,'RollbackTrans','beta',400)];
  const path=pathRows(graph(blocks),events)[0];
  assert.deepEqual(path.outcomes,['rollback']);
  assert.deepEqual(path.witnesses[0].route,[1,2,3]);
});

test('GoSub visits the callee before reaching its saved continuation',()=>{
  const start=block(1,[i(1,'call'),i(2,'push',imm(14)),i(3,'jmp',j(8))],8,14);
  const end=block(14,[i(14,'ret')]), sub=block(8,[i(8,'ret')]);
  const blocks=[start,sub,end];
  nativeGraph(img,blocks);
  assert.equal(start.tail,'gosub');
  const events=[event(1,'BeginTrans','A')];
  const path=pathRows(graph(blocks),events)[0];
  assert.deepEqual(path.witnesses,[{kind:'return',at:14,route:[1,8,14]}]);
  const action=pathRows(graph(blocks),[...events,event(8,'CommitTrans','A'),event(14,'RollbackTrans','A')]);
  assert.deepEqual(action[0].outcomes,['commit']);
});

test('a call of the cleanup code is no GoSub, a call of anything else is',()=>{
  // push 14; jmp 8 looks the same in both cases.
  const blocks=[{...block(1,[i(2,'push',imm(14)),i(3,'jmp',j(8))],8,14),tail:'gosub'},block(8,[i(8,'lea',r('ecx'),mem('ebp',-24)),i(9,'ret')]),block(14,[i(14,'ret')])];
  const lost=(unwind,...text)=>lostBranches({blocks,switches:[],unwind},text);
  assert.deepEqual(lost(undefined),[3]);
  assert.deepEqual(lost(undefined,'GoSub Label_8'),[]);
  for (const field of ['exit','locals','temps']) assert.deepEqual(lost({[field]:8}),[],field);
  assert.deepEqual(lost({exit:14}),[3]);
});

test('a jump table that no Select Case or On ... GoTo shows is reported',()=>{
  const lost=(...text)=>lostBranches({blocks:[],switches:[{jump:7}]},text);
  assert.deepEqual(lost('x = 1'),[7]);
  for (const shown of ['Select Case x','On x GoTo One, Two','On x GoSub One']) assert.deepEqual(lost(shown),[],shown);
});

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-paths-'));
after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:5}));
const windows={skip:process.platform!=='win32'};
const stages=dir=>fs.readdirSync(dir).filter(f=>f.startsWith('.vb6-'));
function staged(target) {
  const b=begin(target);
  fs.mkdirSync(path.join(b.stage,'evidence'));
  fs.writeFileSync(path.join(b.stage,'evidence','a.csv'),'x');
  return b;
}
test('a finished folder appears under its final name in one step',async()=>{
  const b=staged(path.join(temp,'new','deep','out'));
  assert.equal(fs.existsSync(b.target),false);
  await b.publish();
  b.cleanup();
  assert.equal(fs.readFileSync(path.join(b.target,'evidence','a.csv'),'utf8'),'x');
  assert.deepEqual(fs.readdirSync(path.join(temp,'new','deep')),['out']);
});
test('unfinished work and the folders created for it are removed, other folders stay',()=>{
  const b=staged(path.join(temp,'made','for','this'));
  b.cleanup();
  assert.equal(fs.existsSync(path.join(temp,'made')),false);
  fs.mkdirSync(path.join(temp,'mine'));
  staged(path.join(temp,'mine','sub','out')).cleanup();
  assert.deepEqual(fs.readdirSync(path.join(temp,'mine')),[]);
});
test('a file held open delays publishing and never costs the result',windows,async()=>{
  const b=staged(path.join(temp,'held')), hold=()=>fs.openSync(path.join(b.stage,'evidence','a.csv'),'r');
  let fd=hold();
  setTimeout(()=>fs.closeSync(fd),150);
  await b.publish([50,100,200,400,800]);
  assert.equal(fs.existsSync(path.join(b.target,'evidence','a.csv')),true);

  const c=staged(path.join(temp,'stuck'));
  fd=fs.openSync(path.join(c.stage,'evidence','a.csv'),'r');
  try {
    await assert.rejects(c.publish([10,20]),err=>{
      assert.equal(err.code,'PUBLISH');
      assert.equal(err.kept,c.stage);
      assert.ok(err.message.includes(c.stage));
      return true;
    });
    c.cleanup();
  } finally {fs.closeSync(fd);}
  assert.equal(fs.existsSync(c.target),false);
  assert.equal(fs.readFileSync(path.join(c.stage,'evidence','a.csv'),'utf8'),'x');
});
test('stopping during the wait ends it and keeps the result',windows,async()=>{
  const b=staged(path.join(temp,'stopped')), fd=fs.openSync(path.join(b.stage,'evidence','a.csv'),'r');
  const control=new AbortController(), started=Date.now();
  setTimeout(()=>control.abort(),100);
  try {await assert.rejects(b.publish([60000,60000],control.signal),err=>err.code==='PUBLISH'&&err.kept===b.stage);}
  finally {fs.closeSync(fd);}
  b.cleanup();
  assert.ok(Date.now()-started<20000);
  assert.equal(fs.existsSync(path.join(b.stage,'evidence','a.csv')),true);
});
test('all operations share one waiting time, and only a file in use is waited for',()=>{
  const fail=code=>()=>{calls++;throw Object.assign(new Error(code),{code});};
  let calls=0;
  const wait=patience([1,1,1]), used=process.platform==='win32';
  let left=2;
  if (used) assert.equal(wait(()=>{if (left--) fail('EBUSY')();return 'read';}),'read');
  assert.equal(calls,used?2:0);
  calls=0;
  assert.throws(()=>wait(fail('EPERM')),{code:'EPERM'});
  assert.equal(calls,used?2:1);
  calls=0;
  assert.throws(()=>patience([1,1,1])(fail('ENOENT')),{code:'ENOENT'});
  assert.equal(calls,1);
});
test('a path too long for a temporary folder leaves nothing behind and says so in both languages',windows,()=>{
  const deep=(from,length)=>{
    let at=from;
    while (at.length<length) at=path.join(at,'d'.repeat(60));
    return at;
  };
  const own=path.join(temp,'long');
  fs.mkdirSync(own);
  const refused={code:'OUTPUT',message:/^출력 경로가 너무 깁니다\..+The output path is too long\. Choose a shorter folder with --out\.$/};
  assert.throws(()=>begin(path.join(deep(own,300),'out')),refused);
  assert.deepEqual(fs.readdirSync(own),[]);
  // Folders that were there before stay.
  const there=deep(own,300);
  fs.mkdirSync(there,{recursive:true});
  assert.throws(()=>begin(path.join(there,'new','out')),refused);
  assert.deepEqual(fs.readdirSync(there),[]);
});
test('a name taken during the analysis is left alone and the result is kept',async()=>{
  for (const [name,take] of [
    ['empty',t=>fs.mkdirSync(t)],
    ['full',t=>{fs.mkdirSync(t);fs.writeFileSync(path.join(t,'user'),'mine');}],
    ['file',t=>fs.writeFileSync(t,'mine')],
  ]) {
    const b=staged(path.join(temp,'race-'+name));
    take(b.target);
    await assert.rejects(b.publish([10,10]),err=>err.code==='PUBLISH'&&/name was taken/.test(err.message));
    b.cleanup();
    const st=fs.lstatSync(b.target);
    if (name==='file') assert.equal(fs.readFileSync(b.target,'utf8'),'mine');
    else assert.deepEqual([st.isDirectory(),fs.readdirSync(b.target)],[true,name==='full'?['user']:[]]);
    assert.equal(fs.existsSync(path.join(b.stage,'evidence','a.csv')),true);
  }
  assert.throws(()=>begin(path.join(temp,'race-empty')),{code:'EXISTS'});
});
test('refused paths say what to do instead',()=>{
  const before=stages(temp);
  for (const name of ['\\\\server\\share\\a.dll','//server/share/a.dll','\\\\?\\C:\\a.dll','\\\\.\\PhysicalDrive0']) {
    assert.throws(()=>localPath(name),err=>err.code==='PATH'&&/Copy the file to a folder on this computer/.test(err.message));
  }
  // 76 Hangul letters are 228 bytes, so the default output name just fits.
  assert.equal(path.basename(localPath(path.join(temp,'가'.repeat(76)+'.recovered'))).length,86);
  assert.throws(()=>begin(path.join(temp,'가'.repeat(77)+'.recovered')),/too long: 241 bytes in UTF-8, limit 238.*\.recovered/);
  assert.throws(()=>inputStat(path.join(temp,'absent.dll')),{code:'ENOENT'});
  assert.deepEqual(stages(temp),before);
});
test('a fault names our own file and line and nothing from the message or private folders',()=>{
  const err=new TypeError('secret\n    at x ('+path.join(root,'lib','secret.mjs')+':1:1)');
  assert.doesNotMatch(fault(err),/secret/);
  assert.equal(fault(err),'TypeError');
  let real;
  try {addressOf();} catch (e) {real=e;}
  function addressOf() {return csvCell({toString(){throw new RangeError('private text');}});}
  assert.match(fault(real),/^RangeError at lib\/files\.mjs:\d+$/);
  assert.equal(fault('text'),'Error');
  // A foreign folder whose path is as long as ours.
  const far='/'+'x'.repeat(root.length-2)+'/lib/other.mjs';
  assert.equal(fault({name:'TypeError',message:'m',stack:'TypeError: m\n    at f ('+far+':3:1)'}),'TypeError');
  err.name='<b> C:\\x';
  assert.equal(fault(err),'Error');
});
test('the worker tells each step once and hands over a checked result with its archive',async()=>{
  // Twelve files, so two of them fall into the same tenth of the way.
  const input=path.join(temp,'twelve.bin'), stage=path.join(temp,'stage');
  fs.writeFileSync(input,loose(11).bytes);
  fs.mkdirSync(stage);
  const {value,steps}=await new Promise((resolve,reject)=>{
    const steps=[], opts={action:'recover',inputs:[input],libs:[],libraryDirs:[],system:false,resources:true,encoding:'auto',zip:true};
    const w=new Worker(new URL('../lib/worker.mjs',import.meta.url),{workerData:{opts,stage}});
    w.on('message',m=>{if (m.step) steps.push(m.step+(m.pct===undefined?'':' '+m.pct));else resolve({...m,steps});});
    w.once('error',reject);
  });
  assert.deepEqual([value.ok,value.procedures,value.verified,value.zip],[true,12,true,true]);
  assert.ok(fs.existsSync(path.join(stage,'recovery.zip')));
  assert.deepEqual(steps,['parse','types',...[0,10,20,30,40,50,60,70,80,90,100].map(n=>'export '+n),'checksums','verify']);
});
test('the worker reports phase, exception and place, and the stack only on request',async()=>{
  const ask=debug=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL('../lib/worker.mjs',import.meta.url),{workerData:{opts:{action:'demo',demo:'broken',debug},stage:temp}});
    w.once('message',resolve);w.once('error',reject);
  });
  const {error}=await ask(false);
  assert.equal(error.code,'ANALYSIS');
  assert.match(error.message,/: Error at lib\/example\.mjs:\d+ in phase "read"\./);
  assert.doesNotMatch(error.message,/variant/);
  assert.equal(error.stack,undefined);
  assert.match((await ask(true)).error.stack,/Invalid example variant/);
});

// What a run says and leaves behind when the folder for the result, a part of
// its path or a file inside it stands in the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {begin,filesIn} from '../lib/files.mjs';
import {charsets,encodeReview} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {recover} from '../lib/recover.mjs';
import {seal,verify} from '../lib/verify.mjs';
import {run} from './support/cli.mjs';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';

const temp=workspace('vb6-files-');
const at=(...s)=>path.join(temp,...s);
const cli=async(args,options)=>{
  const r=await run([...args,'--json'],{cwd:temp,...options});
  return [r.status,JSON.parse(r.stdout||r.stderr)];
};
const stages=dir=>fs.readdirSync(dir).filter(f=>f.startsWith('.vb6-'));
const closed='Nothing can be written in the folder for the result. Choose another folder with --out.';
const fails=code=>()=>{throw Object.assign(new Error(code+': '+temp),{code});};

test('a folder where nothing can be written is named as the reason, without its path',t=>{
  for (const code of ['EPERM','EACCES','EROFS']) for (const step of ['mkdtempSync','mkdirSync']) {
    const {mock}=t.mock.method(fs,step,fails(code));
    try {assert.throws(()=>begin(at('made','out')),{code:'OUTPUT',message:closed},code+' '+step);}
    finally {mock.restore();}
    assert.equal(fs.existsSync(at('made')),false);
  }
  const {mock}=t.mock.method(fs,'mkdtempSync',fails('ENOSPC'));
  try {assert.throws(()=>begin(at('out')),{code:'ENOSPC'});} finally {mock.restore();}
});

test('a drive that is not there is a problem of the result, not of the program that was given',async t=>{
  const lost='The folder for the result cannot be made. Check the drive and the path given to --out.';
  const {mock}=t.mock.method(fs,'mkdirSync',fails('ENOENT'));
  try {assert.throws(()=>begin(at('made','out')),{code:'OUTPUT',message:lost});} finally {mock.restore();}
  if (process.platform!=='win32') return;
  const free=[...'QXYVUTRPONMLKJIHG'].find(d=>!fs.existsSync(d+':/'));
  fs.writeFileSync(at('b.bin'),example());
  if (free) assert.deepEqual(await cli(['b.bin','--no-system-libs','-o',free+':/x/y']),[1,{ok:false,code:'OUTPUT',error:lost}]);
});

test('a program in a folder without the right to write',{skip:process.getuid?.()===0},async()=>{
  const folder=at('closed'), everyone='*S-1-1-0', windows=process.platform==='win32';
  fs.mkdirSync(folder);
  fs.writeFileSync(at('closed','a.bin'),example());
  if (windows) execFileSync('icacls',[folder,'/deny',everyone+':(WD,AD)'],{stdio:'ignore',windowsHide:true});
  else fs.chmodSync(folder,0o555);
  try {
    assert.deepEqual(await cli(['closed/a.bin','--no-system-libs']),[1,{ok:false,code:'OUTPUT',error:closed}]);
    assert.equal((await cli(['closed/a.bin','--no-system-libs','-o','elsewhere']))[0],0);
  } finally {
    if (windows) execFileSync('icacls',[folder,'/remove:d',everyone],{stdio:'ignore',windowsHide:true});
    else fs.chmodSync(folder,0o755);
  }
  assert.deepEqual(fs.readdirSync(folder),['a.bin']);
});

test('a folder that is there is not made again, because Windows refuses that for the root of a drive',t=>{
  t.mock.method(fs,'mkdirSync',fails('EPERM'));
  const b=begin(at('direct'));
  assert.deepEqual(stages(temp),[path.basename(b.stage)]);
  b.cleanup();
  assert.deepEqual(stages(temp),[]);
});

test('a path that leads through a file is told as such',async()=>{
  fs.writeFileSync(at('a.bin'),'mine');
  for (const name of ['a.bin/x','a.bin/y/x','a.bin/y/z/x']) assert.throws(()=>begin(at(...name.split('/'))),{code:'ENOTDIR'},name);
  assert.deepEqual(await cli(['demo','-o','a.bin/x']),[1,{ok:false,code:'ENOTDIR',error:'A part of the path is not a folder.'}]);
  assert.equal(fs.readFileSync(at('a.bin'),'utf8'),'mine');
});

test('half a surrogate pair becomes U+FFFD in every copy, and its line is marked',()=>{
  const program=text=>{
    const b=new ImageBuilder({title:'Text',lcid:1033});
    b.object({name:'Main',kind:'Class',methods:[{name:'Go',body:c=>c.enter().push(b.text(text)).runtime('rtcKillFiles').leave(4)}]});
    return b.build();
  };
  for (const cp of charsets) for (const [name,text,shown] of [['high','\ud800a','\ufffda'],['low','a\udc00b','a\ufffdb'],['swapped','\udc00\ud800','\ufffd\ufffd']]) {
    // recoverImage checks the finished folder, too.
    const r=recoverImage(temp,cp+'-'+name,program(text),{encoding:cp});
    for (const kind of ['raw','review']) assert.deepEqual(r.body('Go',kind),['Kill "'+shown+'"'],cp);
    assert.ok(r.flags('Go').includes('embedded-control'),cp);
    assert.ok(encodeReview(text,cp).bytes.equals(encodeReview(shown,cp).bytes),cp);
  }
  const whole=recoverImage(temp,'whole',program('\u{1f600}'));
  assert.deepEqual(whole.body('Go'),['Kill "\u{1f600}"']);
  assert.equal(whole.flags('Go').includes('embedded-control'),false);
});

const opts={libs:[],libraryDirs:[],encoding:'auto',system:false,resources:true};
function made(name) {
  fs.mkdirSync(at(name));
  return recover(example('native'),at(name),opts);
}
test('the list of hashes comes from what was written, so no file has to be read for it',t=>{
  const {sums}=made('sums'), list=at('sums','SHA256SUMS'), open=fs.openSync;
  const {mock}=t.mock.method(fs,'openSync',(file,flags,...rest)=>flags==='wx'?open(file,flags,...rest):fails('EBUSY')());
  try {seal(at('sums'),false,sums);} finally {mock.restore();}
  const written=fs.readFileSync(list,'utf8');
  assert.equal(verify(at('sums')).files,sums.size);
  fs.rmSync(list);
  seal(at('sums'));
  assert.equal(fs.readFileSync(list,'utf8'),written);
  assert.equal('sums' in JSON.parse(fs.readFileSync(at('sums','run.json'),'utf8')),false);
});
test('a file changed between the analysis and the list is found',()=>{
  for (const file of ['review-utf8/Calculator.cls','evidence/lines.csv']) {
    const name='late-'+path.basename(file), {sums}=made(name);
    fs.appendFileSync(at(name,file)," ");
    seal(at(name),false,sums);
    assert.throws(()=>verify(at(name)),{code:'VERIFY',message:'The files differ from SHA256SUMS. Changed (1): '+file+'.'});
  }
});

test('a ZIP that was made and is gone is missed',async()=>{
  assert.equal((await cli(['demo','--zip','-o','packed']))[1].zip,true);
  fs.rmSync(at('packed','recovery.zip'));
  const [status,error]=await cli(['verify','packed']);
  assert.equal(status,3);
  assert.match(error.error,/^Missing: recovery\.zip\./);
});

test('an empty folder that was added is reported by name',()=>{
  const {sums}=made('hollow');
  seal(at('hollow'),false,sums);
  assert.equal(verify(at('hollow')).ok,true);
  fs.mkdirSync(at('hollow','viewer','deep','er'),{recursive:true});
  fs.mkdirSync(at('hollow','new'));
  fs.writeFileSync(at('hollow','x'),'');
  assert.throws(()=>verify(at('hollow')),{code:'VERIFY',message:'The files differ from SHA256SUMS. Added (3): x, new/, viewer/deep/er/.'});
  // A folder without anything is no result at all.
  const none=[];
  fs.mkdirSync(at('bare'));
  assert.deepEqual([filesIn(at('bare'),none),none],[[],[]]);
});

// Holds the first file of a run, so that nobody else can open it.
async function locked(folder,...args) {
  let fd, stage;
  const poll=setInterval(()=>{
    try {
      [stage]=stages(at(folder));
      fd=fs.openSync(at(folder,stage,'.gitignore'),fs.constants.O_RDWR|0x10000000);
      clearInterval(poll);
    } catch {}
  },1);
  const [status,error]=await cli(['demo','--timeout','10',...args,'-o',folder+'/out']);
  clearInterval(poll);
  if (fd!==undefined) fs.closeSync(fd);
  assert.deepEqual([status,error.code,error.kept],[1,'TIMEOUT',at(folder,stage)]);
  const [checked,answer]=await cli(['verify',error.kept]);
  return [error.error.replace(error.kept,'STAGE'),checked,answer];
}
test('the advice for a locked file fits what verify says about the folder',{skip:process.platform!=='win32'},async()=>{
  const [plain,zip]=await Promise.all([locked('plain'),locked('zip','--zip')]);
  assert.deepEqual([plain[0],plain[1],plain[2].ok],['The analysis is complete, but the last check of its files did not finish. Analysis exceeded the requested time limit.'
    +' The result is kept in "STAGE". Close programs that use it and run verify on that folder. If it passes, rename the folder to "out".',0,true]);
  assert.deepEqual([zip[0],zip[1],zip[2].code],['The analysis is complete, but its ZIP could not be finished. Analysis exceeded the requested time limit.'
    +' The result is kept in "STAGE". It cannot be verified. Close programs that use it, delete it and run the recovery again.',3,'VERIFY']);
});

test('the folder of a killed run is told to the next one, a finished or a working one is not',async()=>{
  // The program kills itself as soon as its analysis has begun.
  fs.writeFileSync(at('kill.mjs'),`import fs from 'node:fs';
import {isMainThread} from 'node:worker_threads';
if (isMainThread) fs.writeFileSync('number',String(process.pid));
if (isMainThread) setInterval(()=>{if (process.listenerCount('SIGINT')) process.kill(process.pid,'SIGKILL');},1).unref();`);
  fs.mkdirSync(at('again'));
  const killed=await run(['demo','-o','again/out'],{cwd:temp,env:{NODE_OPTIONS:'--import='+pathToFileURL(at('kill.mjs')).href}});
  assert.notEqual(killed.status,0);
  const [folder]=stages(at('again')), left='.vb6-999999998-killed', sentence=what=>'An earlier run was interrupted and left '+what
    +' in the folder for the result. This is no finished result and may be deleted.\n';
  assert.match(folder,/^\.vb6-\d+-\w{6}$/);
  assert.equal(folder.split('-')[1],fs.readFileSync(at('number'),'utf8'),'the number is that of the killed run');
  // The system may have given the number of the killed run to another program by now.
  fs.renameSync(at('again',folder),at('again',left));
  // One that still works, a complete one, a file and a folder of the user.
  fs.mkdirSync(at('again','.vb6-'+process.pid+'-abcdef'));
  fs.mkdirSync(at('again','.vb6-999999999-kept00'));
  fs.writeFileSync(at('again','.vb6-999999999-kept00','run.json'),'{}');
  fs.writeFileSync(at('again','.vb6-999999999-afile0'),'');
  fs.mkdirSync(at('again','.vb6-mine'));
  const next=await run(['demo','-o','again/out'],{cwd:temp});
  assert.deepEqual([next.status,next.stderr],[0,sentence(left)]);
  assert.equal(fs.existsSync(at('again',left)),true);
  // Nothing but JSON for a program that reads the answer.
  const machine=await run(['demo','--json','-o','again/json'],{cwd:temp});
  assert.deepEqual([JSON.parse(machine.stdout).interrupted,machine.stderr],[[left],'']);
  fs.mkdirSync(at('again','.vb6-999999999-second'));
  assert.equal((await run(['demo','-o','again/two'],{cwd:temp})).stderr,sentence(left+' and 1 more'));
  assert.equal('interrupted' in (await cli(['demo','-o','quiet/out']))[1],false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {example} from '../lib/example.mjs';
import {root,run} from './support/cli.mjs';
import {ImageBuilder} from './support/image.mjs';
import {workspace} from './support/run.mjs';

// Each exit code of docs/format.md from the smallest case that gives it.
const temp=workspace('vb6-exit-');
const at=(...s)=>path.join(temp,...s);
const cli=async(args,options)=>{
  const r=await run([...args,'--json'],{cwd:temp,...options}), text=r.stdout||r.stderr;
  assert.ok(text,'no answer, exit status '+r.status+', signal '+r.signal+', stderr '+JSON.stringify(r.stderr));
  return [r.status,JSON.parse(text)];
};
const put=(name,bytes)=>{fs.writeFileSync(at(name),bytes);return name;};
const record=(dir,file)=>JSON.parse(fs.readFileSync(at(dir,file),'utf8'));
const quiet=c=>c.enter().push(c.image.text('a')).runtime('rtcKillFiles').leave(4);

test('0: a finished result',async()=>{
  const [status,result]=await cli(['demo','-o','zero']);
  assert.deepEqual([status,result.ok,result.procedures,result.flagged],[0,true,1,0]);
  assert.equal(fs.existsSync(result.report),true);
});

test('1: a problem with the input is told before anything about the output',async()=>{
  fs.mkdirSync(at('taken'));
  // Both are wrong here. The output is looked at only when there is an input.
  const [status,error]=await cli(['absent.exe','-o','taken']);
  assert.deepEqual([status,error.ok,error.code],[1,false,'ENOENT']);
  assert.deepEqual((await cli(['demo','-o','taken'])).map(v=>v.code||v),[1,'EXISTS']);
  // The option of a missing or unfit file is named, and no folder is left behind.
  put('nothing.txt','');fs.closeSync(fs.openSync(at('huge.txt'),'w'));fs.truncateSync(at('huge.txt'),64*1024*1024+1);
  for (const option of ['--edits','--type-lib']) {
    assert.deepEqual(await cli(['demo','-o','none',option,'nope']),[1,{ok:false,code:'ENOENT',error:'The file given to '+option+' was not found.'}]);
    for (const unfit of ['.','nothing.txt','huge.txt']) assert.deepEqual(await cli(['demo','-o','none',option,unfit]),
      [1,{ok:false,code:'INPUT',error:'The path given to '+option+' is a folder or a link, or the file is empty or larger than '+(option==='--edits'?16:64)+' MB.'}]);
  }
  assert.equal(fs.existsSync(at('none')),false);
});

test('2: a wrong option, and a dropped path that cannot be read',async()=>{
  for (const args of [['--wrong'],['demo','extra'],['doctor','--zip']]) assert.deepEqual((await cli(args)).map(v=>v.code||v),[2,'OPTION']);
  const line=String.raw`cmd.exe /c ""C:\tools\Recover.cmd" C:\a.exe "C:\open"`;
  const r=await run(['--dropped'],{cwd:temp,env:{VB6_LINE:line}});
  assert.equal(r.status,2,r.stderr);
  assert.match(r.stderr,/Could not read the dropped path/);
});

test('3: a folder that is no recovery',async()=>{
  fs.mkdirSync(at('bare'));
  assert.deepEqual(await cli(['verify','bare']),[3,{ok:false,code:'VERIFY',error:'Missing: SHA256SUMS'}]);
});

test('4: a program without a procedure',async()=>{
  const b=new ImageBuilder({title:'Bare'});
  b.object({name:'Nothing',kind:'Class'});
  const [status,result]=await cli([put('bare.bin',b.build()),'--no-system-libs']);
  assert.deepEqual([status,result.ok,result.procedures,result.failed],[4,false,0,0]);
  assert.equal(record('bare.bin.recovered','run.json').procedures,0);
});

test('4: a body that could not be read, although the rest is complete',()=>{
  // A copy of the program whose reader gives up. No known input does that.
  for (const name of ['bin','lib','vendor','package.json']) fs.cpSync(path.join(root,name),at('app',name),{recursive:true});
  put('app/lib/decompile.mjs',"export function decompile() {throw new RangeError('private text');}\n");
  const r=spawnSync(process.execPath,[at('app','bin','vb6-recovery.mjs'),'demo','--json','-o','unread'],{cwd:temp,windowsHide:true,encoding:'utf8'});
  assert.equal(r.status,4,r.stderr);
  const result=JSON.parse(r.stdout);
  assert.deepEqual([result.ok,result.verified,result.procedures,result.failed],[false,true,1,1]);
  assert.doesNotMatch(fs.readFileSync(at('unread','evidence','diagnostics.csv'),'utf8'),/private/);
});

// A form whose data does not start with its name, listed as often as wanted.
function form(entries) {
  const b=new ImageBuilder({title:'Form'});
  b.object({name:'Entry',kind:'Form',methods:[{name:'Show',body:quiet}]});
  const table=b.reserve(80*entries), data=b.reserve(64), bytes=b.build(), header=bytes.indexOf('VB5!');
  bytes.writeUInt16LE(entries,header+0x44);
  bytes.writeUInt32LE(table,header+0x4c);
  for (let i=0;i<entries;i++) {
    b.number(table+80*i,80);
    b.number(table+80*i+64,64);
    b.number(table+80*i+72,data);
  }
  return bytes;
}
test('4 under --strict: a form that was not read',async()=>{
  for (const [name,entries,warnings] of [['form.bin',1,0],['twice.bin',2,1]]) {
    put(name,form(entries));
    const [status,result]=await cli([name,'--no-system-libs']);
    assert.deepEqual([status,result.ok,result.flagged,result.encodingLosses,result.formErrors,result.parserWarnings],[0,true,0,0,1,warnings]);
    const [strict,same]=await cli([name,'--no-system-libs','--strict','-o',name+'.strict']);
    assert.deepEqual([strict,same.ok,same.verified],[4,false,true]);
  }
});

test('4 under --strict: a doubtful line above the first procedure, although no procedure has a flag',async()=>{
  const b=new ImageBuilder({title:'Named'});
  b.object({name:'1End',kind:'Class',methods:[{name:'Show',body:quiet}]});
  put('named.bin',b.build());
  for (const [out,more,code] of [['named',[],0],['named-strict',['--strict'],4]]) {
    const [status,result]=await cli(['named.bin','--no-system-libs','-o',out,...more]);
    assert.deepEqual([status,result.ok,result.flagged,result.flaggedDeclarations],[code,!code,0,1]);
    assert.deepEqual([result.encodingLosses,result.parserWarnings,result.formErrors,result.partialControls],[0,0,0,0]);
  }
});

test('130: stopped by the user, and nothing is left',async()=>{
  // Ctrl+C reaches the program as SIGINT. Windows has no way to send one from outside.
  const stop=put('stop.mjs',`import {isMainThread} from 'node:worker_threads';
const timer=isMainThread && setInterval(()=>{
  if (!process.listenerCount('SIGINT')) return;
  clearInterval(timer);
  if (process.platform==='win32') process.emit('SIGINT');
  else process.kill(process.pid,'SIGINT');
},1);`);
  const [status,error]=await cli(['demo','-o','stopped/out'],{env:{NODE_OPTIONS:'--import='+pathToFileURL(at(stop)).href}});
  assert.deepEqual([status,error.code],[130,'CANCELLED']);
  assert.equal(fs.existsSync(at('stopped')),false);
});

test('--no-resources is on record in the result',async()=>{
  for (const [args,kept] of [[[],true],[['--no-resources'],false]]) {
    const [status]=await cli(['demo',...args,'-o','pictures-'+kept]);
    assert.deepEqual([status,record('pictures-'+kept,'run.json').resources],[0,kept]);
  }
});

test('--no-system-libs keeps the libraries of Windows out of the result',{skip:process.platform!=='win32'},async()=>{
  // The place where Windows keeps the ADO library, with a file that is none.
  fs.mkdirSync(at('common','System','ado'),{recursive:true});
  put('common/System/ado/msado15.dll','no library');
  const env={'CommonProgramFiles(x86)':at('common'),CommonProgramFiles:at('common')};
  put('plain.bin',example());
  const seen=async(...args)=>{
    const [status]=await cli(['plain.bin',...args],{env});
    assert.equal(status,0);
    return record(args.at(-1),'run.json').libraries.map(l=>[l.source,l.status]);
  };
  assert.deepEqual(await seen('-o','with'),[['windows-ado','unreadable']]);
  assert.deepEqual(await seen('--no-system-libs','-o','without'),[]);
});

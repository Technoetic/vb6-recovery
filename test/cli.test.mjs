import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {hash,root,version} from '../lib/files.mjs';
import {engine} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// macOS gives a link as the temporary folder, and the program reports the real path.
const base=fs.realpathSync(os.tmpdir());
const temp=fs.mkdtempSync(path.join(base,'vb6-test-'));
after(()=>{
  assert.equal(path.dirname(temp),base);
  assert.ok(path.basename(temp).startsWith('vb6-test-'));
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
});
const script=path.join(root,'bin','vb6-recovery.mjs');
const run=(...args)=>spawnSync(process.execPath,[script,...args],{cwd:temp,windowsHide:true,timeout:30000,encoding:'utf8'});
function cli(rc,...args) {
  const r=run(...args,'--json');
  assert.equal(r.status,rc,r.stderr||r.error?.message);
  return JSON.parse(r.stdout||r.stderr);
}
const out=(...s)=>path.join(temp,...s);
const bytes=(...s)=>fs.readFileSync(out(...s));
const read=(...s)=>bytes(...s).toString('utf8');
const json=(...s)=>JSON.parse(read(...s));
const exampleFile='검토 ! & example.ocx';
fs.writeFileSync(out(exampleFile),example());
const sample='one.recovered';
const exampleArgs=[exampleFile,'--no-system-libs','--zip'];
const first=cli(0,...exampleArgs,'--out',sample);
test('CLI works from another directory without installation',()=>{
  assert.equal(run('--version').stdout.trim(),'VB6 Recovery v'+version);
  assert.match(run('--help').stdout,/--no-system-libs/);
  const result=cli(0,'doctor');
  assert.equal(result.native,true);
  assert.equal(result.pcode,true);
  assert.equal(first.verified,true);
  assert.equal(first.ok,true);
  assert.equal(first.mode,'pcode');
  assert.equal(first.output,out(sample));
  assert.equal(first.project,'vb6-cp949/Project.vbp');
  assert.deepEqual([first.procedures,first.failed,first.flagged,first.encodingLosses],[1,0,0,0]);
  assert.equal(hash(bytes(exampleFile)),hash(example()));
  assert.deepEqual([first.executed,first.compiled,first.originalSourceCompared,first.behaviorTested],[false,false,false,false]);
  assert.match(read(sample,'review-utf8/Calculator.bas'),/Public Sub Quantity\(\)\r\n    Dim var_14 As Integer\r\n    var_14 = 42/);
  assert.equal(read(sample,'raw-utf8/Calculator.bas'),read(sample,'review-utf8/Calculator.bas'));
  assert.match(read(sample,'review-utf8/Project.vbp'),/Module=Calculator; Calculator.bas/);
  assert.equal(read(sample,'.gitignore'),'*'+'\n');
  assert.equal(cli(0,'verify',sample).zip,true);
  assert.equal(json(sample,'run.json').tables.rounds,28);
  assert.equal(json(sample,'inventory.json').procedures[0].rounds.at(-1),28);
  const evidence=read(sample,'evidence/rounds.csv').trim().split('\r\n');
  for (const row of evidence.slice(1)) for (const name of row.split(',').at(-1).split('|')) {
    assert.equal(fs.existsSync(out(sample,'evidence',name+'.csv')),true);
  }
});

test('report links to real source lines and permits only the generated script by digest',()=>{
  const html=read(sample,'index.html');
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const csp=createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes("script-src 'sha256-"+csp+"'"));
  assert.ok(html.includes("default-src 'none'"));
  assert.doesNotMatch(html,/(?:href|src)="https?:/);
  const data=JSON.parse(html.match(/id="data">(.+?)<\/script>/)[1]);
  assert.equal(data.schedule.length,28);
  const row=data.rows[0];
  assert.match(read(sample,'viewer/'+row.file+'.html'),new RegExp('id="L'+row.start+'"'));
  assert.equal(row.id,'0x00400979');
});

test('ZIP entries exactly reproduce the verified output and are deterministic',()=>{
  const zip=bytes(sample,'recovery.zip');
  const entries=engine().unzipSync(zip);
  const manifest=read(sample,'SHA256SUMS').trim().split('\n');
  assert.deepEqual(Object.keys(entries).sort(),['SHA256SUMS',...manifest.map(l=>l.slice(66))].sort());
  for (const [k,v] of Object.entries(entries)) {
    assert.ok(Buffer.from(v).equals(bytes(sample,k)));
    if (k!=='SHA256SUMS') assert.ok(manifest.includes(hash(v)+'  '+k));
  }
  cli(0,...exampleArgs,'-o','two.recovered');
  assert.equal(hash(bytes('two.recovered','recovery.zip')),hash(zip));
  assert.deepEqual(cli(0,'compare',sample,'two.recovered').changed,[]);
});

test('edits can be reviewed, replayed, compared and rejected when stale',()=>{
  const base=json(sample,'run.json');
  const [procedure,file,,,line,va,,,before]=read(sample,'evidence/lines.csv').split('\r\n')[1].split(',');
  const text='var_14 = "한글 </script><img src=x>"';
  const entry={procedure,line:Number(line),va,before,text};
  const doc={schema:'vb6-recovery/edits/1',input:base.input,engine:base.engine.sha256,edits:[entry]};
  const edited='edit.recovered';
  const write=data=>fs.writeFileSync(out('edits.json'),JSON.stringify(data));
  write(doc);
  const r=cli(4,'demo','--edits','edits.json','--out',edited,'--encoding','cp1252','--strict');
  assert.equal(r.ok,false);
  assert.equal(r.verified,true);
  assert.equal(r.encodingLosses,1);
  assert.ok(read(edited,'review-utf8',file).includes(text));
  assert.doesNotMatch(read(edited,'viewer',file+'.html'),/<img src=x>/);
  assert.ok(read(edited,'viewer',file+'.html').includes('&lt;img src=x&gt;'));
  assert.equal(read(edited,'raw-utf8',file),read(sample,'raw-utf8',file));
  assert.match(read(edited,'evidence/issues.csv'),/recovered-edit/);
  assert.equal(cli(0,'compare',sample,edited).changed[0].id,procedure);
  write({...doc,edits:[{...entry,before:hash('stale')}]});
  assert.equal(cli(1,'demo','--edits','edits.json','-o','stale').code,'EDIT');
  assert.equal(fs.existsSync(out('stale')),false);
});

test('never overwrite files, even an empty directory or a previous recovery',()=>{
  fs.mkdirSync(out('occupied'));
  assert.equal(cli(1,'demo','--out','occupied').code,'EXISTS');
  assert.deepEqual(fs.readdirSync(out('occupied')),[]);
  assert.equal(cli(1,'demo','--out',sample).code,'EXISTS');
  assert.equal(cli(1,'demo','--out',exampleFile).code,'EXISTS');
  assert.ok(bytes(exampleFile).equals(example()));
  assert.equal(cli(0,'verify',sample).procedures,1);
});

test('invalid inputs, options and type libraries fail closed with no half-built project',()=>{
  fs.writeFileSync(out('invalid.dll'),'invalid private marker');
  const error=cli(1,'invalid.dll','-o','failed');
  assert.equal(error.code,'FORMAT');
  assert.ok(!JSON.stringify(error).includes('private marker'));
  assert.equal(cli(1,'demo','--type-lib','invalid.dll','-o','failed').code,'LIBRARY');
  for (const args of [['demo','--encoding','anything'],['verify'],['demo','--out','a','-o','b'],
    ['demo','--timeout','0'],['--native',exampleFile],['doctor','--zip']]) assert.equal(cli(2,...args).code,'OPTION');
  assert.equal(fs.existsSync(out('failed')),false);
  const absent=cli(1,'absent.dll','-o','not-made/out');
  assert.equal(absent.code,'ENOENT');
  assert.equal(cli(1,'invalid.dll','-o','not-made/out').code,'FORMAT');
  assert.equal(fs.existsSync(out('not-made')),false);
  assert.match(cli(1,'\\\\server\\share\\a.dll').error,/Copy the file to a folder on this computer/);
  assert.equal(fs.readdirSync(temp).some(f=>f.startsWith('.vb6-')),false);
});

test('a result that cannot get its name is kept and its folder is reported',{skip:process.platform!=='win32'},async()=>{
  // Hold a file of the finished stage open until the CLI has given up.
  const child=spawn(process.execPath,[script,'demo','--json','-o','held/out'],{cwd:temp,windowsHide:true});
  let text='', fd;
  child.stderr.on('data',b=>{text+=b;});
  const poll=setInterval(()=>{
    try {
      const [stage]=fs.readdirSync(out('held')).filter(f=>f.startsWith('.vb6-'));
      fd=fs.openSync(out('held',stage,'.gitignore'),'r');
      clearInterval(poll);
    } catch {}
  },1);
  const status=await new Promise(done=>child.once('close',done));
  clearInterval(poll);
  if (fd!==undefined) fs.closeSync(fd);
  const error=JSON.parse(text);
  assert.deepEqual([status,error.code],[1,'PUBLISH']);
  assert.equal(path.dirname(error.kept),out('held'));
  assert.equal(cli(0,'verify',error.kept).procedures,1);
});

// Takes the first file of a run for itself, so that nobody else can open it.
async function locked(folder,...args) {
  const child=spawn(process.execPath,[script,...args,'--json','-o',folder+'/out'],{cwd:temp,windowsHide:true});
  let text='', fd, stage;
  child.stderr.on('data',b=>{text+=b;});
  const poll=setInterval(()=>{
    try {
      [stage]=fs.readdirSync(out(folder)).filter(f=>f.startsWith('.vb6-'));
      fd=fs.openSync(out(folder,stage,'.gitignore'),fs.constants.O_RDWR|0x10000000);
      clearInterval(poll);
    } catch {}
  },1);
  const status=await new Promise(done=>child.once('close',done));
  clearInterval(poll);
  if (fd!==undefined) fs.closeSync(fd);
  return {status,error:JSON.parse(text),stage:out(folder,stage)};
}
test('a finished analysis is kept when its files stay locked during the last check',{skip:process.platform!=='win32'},async()=>{
  const {status,error,stage}=await locked('busy','demo','--timeout','10');
  assert.deepEqual([status,error.code,error.kept,error.unfinished],[1,'TIMEOUT',stage,undefined]);
  assert.match(error.error,/^The analysis is complete, but the last check of its files did not finish\..+rename the folder to "out"\.$/);
  assert.equal(json(path.relative(temp,stage),'run.json').procedures,1);
});
test('an unfinished folder that cannot be removed is named in the JSON answer',{skip:process.platform!=='win32'},async()=>{
  const base=json(sample,'run.json');
  const [procedure,,,,line,va,,,before]=read(sample,'evidence/lines.csv').split('\r\n')[1].split(',');
  fs.writeFileSync(out('stale.json'),JSON.stringify({schema:'vb6-recovery/edits/1',input:base.input,engine:base.engine.sha256,
    edits:[{procedure,line:Number(line),va,before,text:'x = 1'},{procedure:'0x00400000',line:1,va,before,text:'x = 1'}]}));
  const {status,error,stage}=await locked('left','demo','--edits','stale.json');
  assert.deepEqual([status,error.code,error.kept,error.unfinished],[1,'EDIT',undefined,stage]);
  assert.equal(fs.existsSync(stage),true);
});

test('notes are shown apart from flags',()=>{
  const r=run('demo','--strict','--out','notes.recovered');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/Flagged 0 \| Notes 0 \| Body failures 0/);
});

test('native empty body remains flagged, different inputs are not comparable',()=>{
  const result=cli(4,'demo','--native','--strict','-o','native.recovered');
  assert.equal(result.mode,'native');
  assert.equal(result.flagged,1);
  assert.match(read('native.recovered','evidence/issues.csv'),/empty-body/);
  assert.equal(cli(3,'compare','native.recovered',sample).code,'VERIFY');
});

test('checksum verification detects changed, missing or added files and a damaged archive',()=>{
  const b='two.recovered';
  const bad=()=>assert.equal(cli(3,'verify',b).code,'VERIFY');
  const file=out(b,'review-utf8','Calculator.bas');
  const original=fs.readFileSync(file);
  fs.appendFileSync(file,"' changed");
  bad();
  fs.unlinkSync(file);
  bad();
  fs.writeFileSync(file,original);
  fs.writeFileSync(out(b,'extra'),'');
  bad();
  fs.unlinkSync(out(b,'extra'));
  fs.appendFileSync(out(b,'recovery.zip'),Buffer.alloc(1));
  bad();
});

test('explicit Windows launcher handles spaces, Korean and shell metacharacters',{skip:process.platform!=='win32'},()=>{
  const file='드롭 ! & sample.dll';
  fs.writeFileSync(out(file),example());
  const cmd=path.join(process.env.SystemRoot,'System32','cmd.exe');
  const launcher=path.join(root,'Recover.cmd');
  const text=execFileSync(cmd,['/d','/v:off','/s','/c','""'+launcher+'" "'+out(file)+'""'],{
    windowsVerbatimArguments:true,cwd:temp,env:{...process.env,VB6_NO_PAUSE:'1'},windowsHide:true,timeout:60000,
  }).toString();
  assert.match(text,/Verified/);
  assert.equal(cli(0,'verify',file+'.recovered').procedures,1);
});

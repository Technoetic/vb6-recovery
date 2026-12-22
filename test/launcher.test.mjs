import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {droppedPaths,root} from '../lib/files.mjs';
import {example} from '../lib/example.mjs';

const windows={skip:process.platform!=='win32'};
const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'vb6-launch-')));
after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:5}));
const inTemp=(...s)=>path.join(temp,...s);
function put(rel,data='x') {
  const file=inTemp(rel);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data);
  return file;
}
const shell=()=>path.join(process.env.SystemRoot,'System32','cmd.exe');
const env=(extra={})=>{
  // With NoDefaultCurrentDirectoryInExePath set, cmd.exe would not find next.cmd at all.
  // Windows names ignore case, so a replaced variable must go first.
  const drop=['NoDefaultCurrentDirectoryInExePath',...Object.keys(extra)].map(k=>k.toUpperCase());
  const vars=Object.entries(process.env).filter(([k])=>!drop.includes(k.toUpperCase()));
  return {...Object.fromEntries(vars),VB6_NO_PAUSE:'1',...extra};
};
// Explorer quotes the script always and a dropped path only when it has a space.
const word=file=>file.includes(' ')?'"'+file+'"':file;
const explorer=(script,files,extra)=>spawnSync(shell(),['/c','""'+script+'" '+files.map(word).join(' ')+'"'],{
  windowsVerbatimArguments:true,windowsHide:true,encoding:'utf8',timeout:30000,env:env(extra),
  cwd:files.length?path.dirname(files[0]):temp,
});

// The real launcher beside a stand-in CLI that records what reached it.
const box='tool R&D !x! (1)';
const seen=inTemp('seen.json');
const launcher=inTemp(box,'Recover.cmd');
if (!windows.skip) {
  put(box+'/Recover.cmd',fs.readFileSync(path.join(root,'Recover.cmd')));
  put(box+'/bin/vb6-recovery.mjs',"import fs from 'node:fs';\n"
    +'import {droppedPaths} from '+JSON.stringify(pathToFileURL(path.join(root,'lib','files.mjs')).href)+';\n'
    +'const args=process.argv.slice(2);\n'
    +"const paths=args[0]==='--dropped'?droppedPaths(process.env.VB6_LINE):args.slice(2);\n"
    +'fs.writeFileSync('+JSON.stringify(seen)+',JSON.stringify(paths));\nprocess.exitCode=7;\n');
}
const received=()=>{
  if (!fs.existsSync(seen)) return null;
  const value=JSON.parse(fs.readFileSync(seen,'utf8'));
  fs.unlinkSync(seen);
  return value;
};

test('dropped paths are read from the raw command line',()=>{
  const line=rest=>String.raw`C:\WINDOWS\system32\cmd.exe /c ""C:\my tools\Recover.cmd" `+rest+'"';
  assert.deepEqual(droppedPaths(line(String.raw`C:\dir\x&next.cmd`)),[String.raw`C:\dir\x&next.cmd`]);
  assert.deepEqual(droppedPaths(line(String.raw`"C:\R & D\a (1).dll" C:\a,b;c=d^e%PATH%!f!.exe`)),
    [String.raw`C:\R & D\a (1).dll`,String.raw`C:\a,b;c=d^e%PATH%!f!.exe`]);
  assert.deepEqual(droppedPaths(line('')),[]);
  assert.deepEqual(droppedPaths(line('C:\\a\u3000b.exe')),['C:\\a\u3000b.exe']);
  for (const bad of [undefined,'','cmd.exe',line('"C:\\open'),'cmd.exe /c x']) assert.deepEqual(droppedPaths(bad),[]);
});

test('Explorer names reach the CLI unchanged and never run as commands',windows,()=>{
  for (const dir of ['plain','R&D','sp ace']) put(dir+'/next.cmd','@echo ran>"'+inTemp('marker')+'"\r\n');
  const names=['plain/x&next.cmd','plain/x&&next.cmd','R&D/a.bin','plain/a,b;c=d^e%PATH%!f!(1).bin','sp ace/검토 & 한글 !.bin',
    'plain/한글.bin','plain/100%.bin','plain/a^&next.cmd'].map(n=>put(n));
  // The same line with a launcher that only returns does run the second command.
  const naive=put('naive.cmd','@exit /b 0\r\n');
  explorer(naive,[names[0]]);
  assert.equal(fs.existsSync(inTemp('marker')),true,'the attack must be reproducible here');
  fs.unlinkSync(inTemp('marker'));
  for (const file of names) {
    const r=explorer(launcher,[file]);
    assert.deepEqual(received(),[file],r.stdout+r.stderr);
    assert.equal(r.status,7);
    assert.equal(fs.existsSync(inTemp('marker')),false,file);
  }
});

test('a start without a file opens the picker instead of the CLI',windows,()=>{
  // A SystemRoot without PowerShell keeps the dialog from opening in a test.
  const r=explorer(launcher,[],{SystemRoot:inTemp('none')});
  assert.notEqual(r.status,7);
  assert.notEqual(r.status,0);
  assert.equal(received(),null);
});

test('the text after an ampersand never runs when Node is missing or the drop is refused',windows,()=>{
  const file=inTemp('plain','x&next.cmd');
  const r=explorer(launcher,[file],{PATH:''});
  assert.match(r.stdout,/Node\.js 22\.16 or newer is required/);
  assert.equal(r.status,1);
  assert.equal(received(),null);
  const real=path.join(root,'Recover.cmd');
  const many=explorer(real,[file,inTemp('plain','한글.bin')]);
  assert.equal(many.status,2);
  assert.match(many.stdout+many.stderr,/Drop a single file at a time\./);
  assert.equal(fs.existsSync(inTemp('marker')),false);
});

test('the real launcher recovers a file whose name looks like a command',windows,()=>{
  const file=inTemp('plain','x&next.cmd');
  fs.writeFileSync(file,example());
  const r=explorer(path.join(root,'Recover.cmd'),[file]);
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout,/Verified/);
  assert.equal(fs.existsSync(file+'.recovered/run.json'),true);
  assert.equal(fs.existsSync(inTemp('marker')),false);
});

test('from a prompt the launcher returns to the caller',windows,()=>{
  const file=inTemp('R&D','a.bin');
  const outer=put('outer.cmd','@call "'+launcher.replaceAll('%','%%')+'" "'+file+'"\r\n@echo back %errorlevel%\r\n'
    +'@call "'+launcher+'" "'+file+'" "'+file+'"\r\n@echo back %errorlevel%\r\n');
  const r=spawnSync(shell(),['/d','/c',outer],{windowsHide:true,encoding:'utf8',timeout:30000,env:env(),cwd:temp});
  assert.deepEqual(received(),[file],r.stdout+r.stderr);
  assert.match(r.stdout,/back 7[\s\S]*Drop a single file at a time\.[\s\S]*back 2/);
});

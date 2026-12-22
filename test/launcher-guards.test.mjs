import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {root} from './support/cli.mjs';
import {workspace} from './support/run.mjs';

const windows={skip:process.platform!=='win32'};
const temp=fs.realpathSync.native(workspace('vb6-guard-'));
const at=(...s)=>path.join(temp,...s);
const put=(name,data)=>{fs.mkdirSync(path.dirname(at(name)),{recursive:true});fs.writeFileSync(at(name),data);return at(name);};
const text=file=>JSON.stringify(file);

// The real launcher beside a stand-in for the program that writes down what it
// was given, which Node runs it, and whether a planted module can be loaded.
const seen=at('seen.json'), marker=at('marker'), launcher=at('tool','Recover.cmd');
put('tool/Recover.cmd',fs.readFileSync(path.join(root,'Recover.cmd')));
put('tool/bin/vb6-recovery.mjs',`import fs from 'node:fs';
import {createRequire} from 'node:module';
import {droppedPaths} from ${text(pathToFileURL(path.join(root,'lib','files.mjs')).href)};
const args=process.argv.slice(2);
try {createRequire(import.meta.url)('vb6-planted');} catch {}
fs.writeFileSync(${text(seen)},JSON.stringify({node:process.execPath,files:args[0]==='--dropped'?droppedPaths(process.env.VB6_LINE):args.slice(2)}));
process.exitCode=7;
`);
put('planted/vb6-planted/package.json','{"main":"index.cjs"}');
const planted=put('planted/vb6-planted/index.cjs',`require('node:fs').writeFileSync(${text(marker)},'ran');\n`);
const input=put('input/a.bin','x'), other=put('input/other.bin','x'), named=put('input/x&next.cmd','x');
put('input/next.cmd','@echo ran>"'+marker+'"\r\n');

const shell=path.join(process.env.SystemRoot||'','System32','cmd.exe');
function start(line,extra={}) {
  // Windows names ignore case, so a replaced variable must go first.
  const drop=['NoDefaultCurrentDirectoryInExePath','NODE_OPTIONS','NODE_PATH',...Object.keys(extra)].map(k=>k.toUpperCase());
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!drop.includes(k.toUpperCase()))),VB6_NO_PAUSE:'1',...extra};
  for (const file of [seen,marker]) fs.rmSync(file,{force:true});
  const r=spawnSync(shell,['/d','/c',line],{windowsVerbatimArguments:true,windowsHide:true,encoding:'utf8',timeout:30000,cwd:at('input'),env});
  return {status:r.status,ran:fs.existsSync(marker),...fs.existsSync(seen)?JSON.parse(fs.readFileSync(seen,'utf8')):{},said:r.stdout+r.stderr};
}
const prompt='""'+launcher+'" "'+input+'""', dropped=file=>'""'+launcher+'" '+(file.includes(' ')?'"'+file+'"':file)+'"';
const same=(r,file)=>assert.deepEqual([r.status,r.ran,r.files],[7,false,[file]],r.said);

test('NODE_OPTIONS and NODE_PATH of the caller load nothing into the program',windows,()=>{
  const options='--require="'+planted.replaceAll('\\','/')+'"';
  for (const line of [prompt,dropped(input)]) {
    same(start(line),input);
    same(start(line,{NODE_OPTIONS:options}),input);
    same(start(line,{NODE_PATH:at('planted')}),input);
  }
  // The same values do work on a program that is started without the launcher.
  const plain=spawnSync(process.execPath,['-e',"require('vb6-planted')"],{windowsHide:true,env:{...process.env,NODE_PATH:at('planted')}});
  assert.deepEqual([plain.status,fs.existsSync(marker)],[0,true]);
});

test('a variable named cmdcmdline does not stand in for the command line',windows,()=>{
  // It names another file the way Explorer would.
  same(start(prompt,{cmdcmdline:'cmd.exe /c ""'+launcher+'" '+other+'"'}),input);
  // Without the real line the name after the ampersand would run as a command.
  same(start(dropped(named),{cmdcmdline:'cmd.exe'}),named);
});

test('the Node in the folder runtime is the one that is used',windows,()=>{
  const own=at('tool','runtime','node.exe');
  fs.mkdirSync(path.dirname(own));
  fs.copyFileSync(process.execPath,own);
  try {
    for (const extra of [{},{PATH:''}]) {
      const r=start(prompt,extra);
      same(r,input);
      assert.equal(r.node.toLowerCase(),own.toLowerCase());
    }
  } finally {fs.rmSync(path.dirname(own),{recursive:true,force:true,maxRetries:10,retryDelay:100});}
  assert.notEqual(start(prompt).node.toLowerCase(),own.toLowerCase());
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {root} from './support/cli.mjs';
import {workspace} from './support/run.mjs';

// The launcher beside a stand-in for the program. Only the call of PowerShell is
// exchanged for a word on the screen, so that no window opens.
const windows={skip:process.platform!=='win32'};
const temp=fs.realpathSync.native(workspace('vb6-quote-')), launcher=path.join(temp,'Recover.cmd');
const parts=fs.readFileSync(path.join(root,'Recover.cmd'),'latin1').split('"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"');
assert.equal(parts.length,2);
fs.writeFileSync(launcher,parts.join('echo ASKS'),'latin1');
fs.mkdirSync(path.join(temp,'bin'));
fs.writeFileSync(path.join(temp,'bin','vb6-recovery.mjs'),"console.log('RUNS '+process.argv.slice(2).join(' '));\n");
const start=line=>{
  const r=spawnSync(path.join(process.env.SystemRoot||'','System32','cmd.exe'),['/d','/c',line],
    {windowsVerbatimArguments:true,windowsHide:true,encoding:'utf8',timeout:20000,cwd:temp,env:{...process.env,VB6_NO_PAUSE:'1'}});
  return /^ASKS|RUNS.*/m.exec(r.stdout)?.[0].trim();
};

test('a launcher that is started in the form of Explorer without a file asks for one',windows,()=>{
  for (const rest of ['','  ']) assert.equal(start('""'+launcher+'"'+rest+'"'),'ASKS',JSON.stringify(rest));
  assert.equal(start('""'+launcher+'" x"'),'RUNS --dropped');
});

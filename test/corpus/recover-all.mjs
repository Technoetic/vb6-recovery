// node test/corpus/recover-all.mjs <samples> <out>
// Runs in CI only. Checks every sample against the pinned blob ids, then runs
// the CLI on it. The samples are read as bytes and never started.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {root} from '../../lib/files.mjs';

const [from,to]=process.argv.slice(2);
if (!to) throw Error('usage: recover-all.mjs <samples> <out>');
const {programs}=JSON.parse(fs.readFileSync(new URL('./programs.json',import.meta.url)));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const expect=(file,id)=>{ if (blob(fs.readFileSync(file))!==id) throw Error('Unexpected content: '+path.relative(from,file)); };
for (const p of programs) {
  expect(path.join(from,p.name,p.binary),p.blob);
  for (const s of p.sources) expect(path.join(from,p.name,s.file),s.blob);
}
console.log(programs.length+' samples match their blob ids');
fs.mkdirSync(to,{recursive:true});
let failed=0;
for (const p of programs) {
  const out=path.join(to,p.name);
  const r=spawnSync(process.execPath,[path.join(root,'bin/vb6-recovery.mjs'),'recover','--no-system-libs','--json','--out',out,'--',path.join(from,p.name,p.binary)],{encoding:'utf8'});
  const ok=r.status===0 && fs.existsSync(path.join(out,'run.json'));
  console.log(p.name.padEnd(14),ok?'ok':'failed '+r.status+' '+(r.stderr||r.stdout||String(r.error)).slice(0,400));
  if (!ok) failed++;
}
if (failed) process.exitCode=1;

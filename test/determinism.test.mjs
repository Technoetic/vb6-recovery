import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {example} from '../lib/example.mjs';
import {hash} from '../lib/files.mjs';
import {run} from './support/cli.mjs';
import {workspace} from './support/run.mjs';
import {conflicting,pcode,repairs,transactions} from './support/samples.mjs';

const folder=workspace('vb6-same-');

// Every file the program wrote, with its hash.
async function tree(input,name,{cwd=folder,env}={}) {
  const out=path.join(folder,name);
  const {status,stderr}=await run([input,'--no-system-libs','--zip','--json','--out',out],{cwd,env});
  assert.equal(status,0,stderr);
  const files={};
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      const full=path.join(dir,entry.name);
      if (entry.isDirectory()) walk(full);
      else files[path.relative(out,full).split(path.sep).join('/')]=hash(fs.readFileSync(full));
    }
  })(out);
  return files;
}

const inputs={
  'native example':()=>example('native'), 'P-Code example':()=>example('pcode'),
  'error handlers':()=>repairs().bytes, transactions:()=>transactions().bytes,
  'conflicting branches':()=>conflicting().bytes, 'P-Code calls':()=>pcode({direct:false}).bytes,
};
Object.entries(inputs).forEach(([label,make],n)=>{
  test('The same input gives the same bytes everywhere: '+label,async()=>{
    const input=path.join(folder,'input-'+n+'.bin'), elsewhere=path.join(folder,'elsewhere-'+n);
    fs.writeFileSync(input,make());
    fs.mkdirSync(elsewhere);
    const plain={TZ:'UTC',LANG:'C',LC_ALL:'C'};
    // Kiritimati is 14 hours ahead of UTC, so the date differs too.
    const abroad={TZ:'Pacific/Kiritimati',LANG:'tr_TR.UTF-8',LC_ALL:'tr_TR.UTF-8'};
    const [first,again,moved,far]=await Promise.all([
      tree(input,'first-'+n,{env:plain}),tree(input,'again-'+n,{env:plain}),
      tree(input,'moved-'+n,{env:plain,cwd:elsewhere}),tree(input,'far-'+n,{env:abroad})]);
    assert.ok(Object.keys(first).length>10,'too few files to compare');
    assert.ok(first['recovery.zip'],'the archive is part of the comparison');
    assert.deepEqual(again,first,'second run');
    assert.deepEqual(moved,first,'other working directory');
    assert.deepEqual(far,first,'other time zone and language');
  });
});

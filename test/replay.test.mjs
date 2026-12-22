// Every line that the 30 sample programs give today, and every table next to them. A change of the output is
// not always wrong: node test/corpus/replay.mjs --update writes the new text, and the difference shows what changed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {programs} from './support/replay.mjs';
import {difference,expected,recovered} from './corpus/replay.mjs';

const want=expected(), base=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-replay-test-'));
process.on('exit',()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:50}));

test('the exports of 27 P-Code and 3 native programs are complete',()=>{
  assert.deepEqual(Object.keys(want.tables),programs);
  assert.equal(programs.length,30);
});
for (const name of programs) test('the recovered text of '+name+' is the one that was read and accepted',async ()=>{
  const dir=path.join(base,name);
  fs.mkdirSync(dir);
  assert.equal(difference(name,await recovered(name,dir),{text:want.text[name],tables:want.tables[name]}),'');
});

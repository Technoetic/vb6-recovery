import assert from 'node:assert/strict';
import test from 'node:test';
import {classifyGap,tableAddresses} from '../lib/gaps.mjs';
import {hash} from '../lib/files.mjs';
import {example} from '../lib/example.mjs';
import {openProject} from '../lib/engine.mjs';

test('separate alignment patterns and known switch data from additional linear candidates',()=>{
  const {s}=openProject(example('native'));
  const start=0x400980, budget={remaining:20};
  const probe=(a,n,table=new Set())=>classifyGap(s,{start:a,end:a+n},table,budget);
  const candidate=probe(start,1);
  assert.equal(candidate.kind,'linear-candidate');
  assert.equal(candidate.decoded.length,1);
  assert.equal(candidate.covered,1);
  assert.equal(candidate.sha256,hash(s.img.bytes.subarray(0x980,0x981)));
  assert.equal(probe(start+1,4).kind,'fill-pattern');
  const table=tableAddresses([{map:start+4,index:0,pointer:start}]);
  const data=probe(start,6,table);
  assert.equal(data.tableBytes,5);
  assert.equal(data.kind,'table-and-fill');
  assert.equal(data.decoded.length,0);
  assert.equal(probe(1,4).kind,'unavailable');
  budget.remaining=0;
  assert.equal(probe(start,1).kind,'limit');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {pool,run} from './support/cli.mjs';

test('the time limit is a whole number of seconds from 10 to 7200',async()=>{
  const told={};
  await pool(['0','9','10','10.5','7200','7201','x'],async n=>{
    const {status,stdout,stderr}=await run(['doctor','--timeout',n,'--json']);
    told[n]=[status,JSON.parse(stdout||stderr).code];
  },4);
  const refused=[2,'OPTION'], taken=[0,undefined];
  assert.deepEqual(told,{0:refused,9:refused,10:taken,'10.5':refused,7200:taken,7201:refused,x:refused});
});

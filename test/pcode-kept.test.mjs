import test from 'node:test';
import assert from 'node:assert/strict';
import {read} from './support/pcode.mjs';

// Statements and marks that must not get lost on the way to the text.
test('a statement after Stop stays, padding after the exit does not become one',()=>{
  const plain=r=>r.text.filter(l=>!/^'/.test(l));
  assert.deepEqual(plain(read([['Stop'],['End'],['ExitProc']])),['Stop','End']);
  assert.deepEqual(plain(read([['LitI4',5],['Error'],['End'],['ExitProc']])).at(-1),'End');
  // The last three bytes are a place a jump goes to, not padding.
  assert.ok(plain(read([['ILdRf',-0x88],['LitI4',1],['EqI4'],['BranchF','end'],['ExitProc'],'end',['End'],['ExitProc']])).some(l=>/^\s*End$/.test(l)));
});

test('a variable used as a record and as an array of records is still read',()=>{
  const r=read([['FMemLdR4',-0x88,4],['FStR4',-0x8C],['LitI4',1],['ILdRf',-0x88],['Ary1LdPr'],['MemLdR4',4],['FStR4',-0x90],['ExitProc']]);
  assert.equal(r.text.length,2);
  assert.match(r.text[0],/^var_8C = var_88\b/);
  assert.match(r.text[1],/^var_90 = var_88\(1\)/);
});

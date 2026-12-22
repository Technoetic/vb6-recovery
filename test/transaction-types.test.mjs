import test from 'node:test';
import assert from 'node:assert/strict';
import {receiverTypes,transactionType} from '../lib/flow.mjs';

test('a declared type gives transaction offsets only when library and name fit',()=>{
  for (const [name,type] of [['ADODB.Connection','Connection'],['Connection','Connection'],['DAO.Workspace','Workspace'],['DAO.Database','Database'],
    ['DAO.Connection',undefined],['ADODB.Workspace',undefined],['rdoConnection',undefined],['',undefined]]) assert.equal(transactionType(name),type,name);
});
test('a name that is declared with two types has none',()=>{
  const types=(...list)=>receiverTypes(list.map(type=>({text:'Dim db As '+type}))).get('DB');
  assert.equal(types('ADODB.Connection','ADODB.Connection'),'Connection');
  assert.equal(types('ADODB.Connection','DAO.Workspace'),'');
  assert.equal(types('Long','ADODB.Connection'),'');
});

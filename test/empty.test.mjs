import test from 'node:test';
import assert from 'node:assert/strict';
import {engine} from '../lib/engine.mjs';
import {provenEmpty} from '../lib/unwind.mjs';

const at=0x401000, freeStr=0x40110c, other=0x401200;
const an={iatNames:new Map([[freeStr,'__vbaFreeStr'],[other,'rtcBeep']]),thunks:new Map()};
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const flow=hex=>{
  const bytes=Buffer.from(hex.replace(/\s+/g,''),'hex'), insns=[];
  for (let k=0;k<bytes.length;) {const i=engine().decode(bytes,k,at+k);assert.ok(i.len && !i.bad);insns.push(i);k+=i.len;}
  return {blocks:[{start:at,insns}],count:insns.length,unwind:{source:at+3}};
};
// push ebp; mov ebp,esp; mov [ebp-8],record; xor esi,esi; mov [ebp-4],esi; AddRef on the object
const enter='55 8bec c745f8'+le(0x401158)+'33f6 8975fc 8b4508 50 8b08 ff5104';
// Release on the object; mov ecx,[ebp+0Ch]; mov eax,[ebp-18h]; mov [ecx],eax; pop ebp; ret 8
const leave='8b4508 50 8b10 ff5208 8b4d0c 8b45e8 8901 8be5 5d c20800';
const zero='8975e8';
const empty=hex=>provenEmpty(flow(enter+hex+leave),an);

test('a member that only keeps its frame and returns zero is empty',()=>{
  assert.equal(empty(zero),true);
  assert.equal(empty(zero+'8d4de8 ff15'+le(freeStr)),true,'cleanup of a temporary');
});
test('any effect or value of its own means that a statement was lost',()=>{
  assert.equal(empty('c745e8'+le(5)),false,'a constant result');
  assert.equal(empty(zero+'ff15'+le(other)),false,'a call');
  assert.equal(empty('8b4510 8945e8'),false,'an argument copied to the result');
  assert.equal(empty(zero+'8b4510 c70000000000 8b4510 8908'),false,'a store through an argument');
  assert.equal(empty(zero+'a3'+le(0x404000)),false,'a store to module data');
  assert.equal(empty(zero+'d94510 d95de8'),false,'a floating-point value');
  assert.equal(empty(zero+'837d1000 7400'),false,'a test');
});
test('P-Code is empty when nothing but the exit was read',()=>{
  assert.equal(provenEmpty({isPCode:true,count:1,blocks:[]},an),true);
  assert.equal(provenEmpty({isPCode:true,count:4,blocks:[]},an),false);
});

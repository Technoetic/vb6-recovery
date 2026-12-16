import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeGraph,receiverAt,switchCases} from '../lib/native-flow.mjs';
import {pathRows} from '../lib/flow.mjs';

const r=name=>({t:'r',r:name,sz:4}), imm=v=>({t:'i',v}), j=v=>({t:'j',v});
const mem=(base,disp=0,sz=4,idx)=>({t:'m',base,disp,sz,idx,sc:idx?4:undefined});
const i=(va,mn,...ops)=>({va,mn,ops,len:1});
const block=(start,insns,...succ)=>({start,insns,succ});
const data={characteristics:0x80000000};
const img={
  isMapped:n=>n>=200 && n<340,offsetOf:n=>n-100,
  u8:n=>({200:1,201:0,202:1,8:0xc3,14:0xc2})[n]||0,
  u32:n=>({300:10,304:12,308:14})[n]||0,
  sectionOf:n=>n>=400 && n<500?data:undefined,
};
const starts=new Set([1,3,10,12,14]);
const guard=block(1,[i(1,'cmp',r('eax'),imm(2)),i(2,'ja',j(14))],14,3);
const jump=(va,reg='eax')=>i(va,'jmp',mem(null,300,4,reg));

test('Select Case with an unsigned bound recovers validated targets and byte remapping',()=>{
  const simple=block(3,[jump(3)]);
  assert.deepEqual(switchCases(img,starts,simple,[guard]).map(x=>x.target),[10,12,14]);
  const indexed=block(3,[i(3,'xor',r('ecx'),r('ecx')),i(4,'mov',r('cl'),mem('eax',200,1)),jump(5,'ecx')]);
  assert.deepEqual(switchCases(img,starts,indexed,[guard]).map(x=>x.target),[12,10,12]);
  const targets=[10,12,14].map(k=>block(k,[i(k,'ret')]));
  const graph=nativeGraph(img,[guard,indexed,...targets]);
  assert.equal(graph.switches.length,3);
  assert.deepEqual(indexed.succ,[12,10]);
  assert.equal(indexed.tail,'switch');
});

test('table bounds, index equivalence and all destinations must be established together',()=>{
  const simple=block(3,[jump(3)]);
  assert.deepEqual(switchCases(img,starts,simple,[guard,guard]),[]);
  assert.deepEqual(switchCases(img,new Set([1,3,10,14]),simple,[guard]),[]);
  assert.deepEqual(switchCases(img,starts,block(3,[jump(3,'ecx')]),[guard]),[]);
  assert.deepEqual(switchCases(img,starts,simple,[block(1,[i(1,'cmp',r('eax'),imm(1024)),i(2,'ja',j(14))],14,3)]),[]);
  const pre=block(0,[i(-1,'mov',r('eax'),mem('ebp',-32)),i(0,'dec',r('eax')),...guard.insns],14,3);
  const lookup=off=>block(3,[i(3,'mov',r('ecx'),mem('ebp',off)),i(4,'lea',r('eax'),mem('ecx',-1)),jump(5)]);
  assert.equal(switchCases(img,starts,lookup(-32),[pre]).length,3);
  assert.equal(switchCases(img,starts,lookup(-36),[pre]).length,0);
});

test('both the object pushed and the vtable must derive from the same storage location',()=>{
  const frame=[
    i(1,'mov',r('esi'),mem(null,400)),i(2,'mov',r('edx'),mem('esi')),
    i(3,'push',r('esi')),i(4,'call',mem('edx',68)),
  ];
  const direct=receiverAt(img,block(1,frame),4,[]);
  assert.equal(direct.storage,400);
  assert.equal(direct.mode,'direct');
  const mismatch=frame.slice();
  mismatch[2]=i(3,'push',r('ecx'));
  assert.equal(receiverAt(img,block(1,mismatch),4,[]),undefined);
  const pre=(n,cell)=>block(n,[i(n,'mov',mem('ebp',-40),imm(cell))],5);
  const indirect=block(5,[
    i(5,'mov',r('eax'),mem('ebp',-40)),i(6,'mov',r('ecx'),mem('eax')),
    i(7,'mov',mem('ebp',-44),r('ecx')),i(8,'mov',r('edx'),mem('ebp',-44)),
    i(9,'mov',r('eax'),mem('edx')),i(10,'mov',r('ecx'),mem('ebp',-44)),
    i(11,'push',r('ecx')),i(12,'call',mem('eax',76)),
  ]);
  assert.equal(receiverAt(img,indirect,12,[pre(1,400),pre(3,400)]).mode,'indirect');
  assert.equal(receiverAt(img,indirect,12,[pre(1,400),pre(3,404)]),undefined);
});

const event=(va,action,receiver,storage)=>({va,action,receiver,storage,line:va});
const graph=blocks=>({blocks,byVA:new Map(blocks.flatMap(b=>b.insns.map(o=>[o.va,b.start]))),calls:new Map()});
test('path traversal matches a receiver across textual aliases but distinguishes equal names on different cells',()=>{
  const blocks=[block(1,[i(1,'call')],2),block(2,[i(2,'call')],3),block(3,[i(3,'call')])];
  const events=[event(1,'BeginTrans','alpha',400),event(2,'CommitTrans','alpha',404),event(3,'RollbackTrans','beta',400)];
  const path=pathRows(graph(blocks),events)[0];
  assert.deepEqual(path.outcomes,['rollback']);
  assert.deepEqual(path.witnesses[0].route,[1,2,3]);
});

test('GoSub visits the callee before reaching its saved continuation',()=>{
  const start=block(1,[i(1,'call'),i(2,'push',imm(14)),i(3,'jmp',j(8))],8,14);
  const end=block(14,[i(14,'ret')]), sub=block(8,[i(8,'ret')]);
  const blocks=[start,sub,end];
  nativeGraph(img,blocks);
  assert.equal(start.tail,'gosub');
  const events=[event(1,'BeginTrans','A')];
  const path=pathRows(graph(blocks),events)[0];
  assert.deepEqual(path.witnesses,[{kind:'return',at:14,route:[1,8,14]}]);
  const action=pathRows(graph(blocks),[...events,event(8,'CommitTrans','A'),event(14,'RollbackTrans','A')]);
  assert.deepEqual(action[0].outcomes,['commit']);
});

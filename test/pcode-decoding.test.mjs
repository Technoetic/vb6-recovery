// P-Code bytes to instructions, byte by byte: each kind of operand, each length
// and each way in which the bytes can end too early.
import test from 'node:test';
import assert from 'node:assert/strict';
import {decode,opcode,operandText,slotName} from '../lib/pcode-decode.mjs';

const base=0x401000, bytes=(...b)=>Uint8Array.from(b), exit=0x14;
const one=(...b)=>{ const r=decode(bytes(...b,exit),base);assert.deepEqual(r.errors,[]);assert.equal(r.insns.length,2);return r.insns[0]; };

test('every operand is read with its own width and sign',()=>{
  const rows=[
    [[0xF4,0xFF],'LitI2_Byte',[{k:'1',v:255}],'255'],
    [[0x06,0xFE,0xFF],'MemLdRfVar',[{k:'2',v:-2}],'-2'],
    [[0xF5,0xFE,0xFF,0xFF,0xFF],'LitI4',[{k:'4',v:-2}],'-2'],
    [[0x04,0x78,0xFF],'FLdRfVar',[{k:'a',v:-136}],'var_88'],
    [[0x04,0x0C,0x00],'FLdRfVar',[{k:'a',v:12}],'arg_C'],
    [[0x1B,0xFE,0xFF],'LitStr',[{k:'s',v:0xFFFE}],'pool[65534]'],
    [[0x05,0x03,0x00],'ImpAdLdRf',[{k:'c',v:3}],'pool[3]'],
    [[0x1E,0x10,0x02],'Branch',[{k:'l',v:0x210,target:0x401210}],'0x401210'],
    [[0x4B,0xFF,0xFF],'OnErrorGoto',[{k:'l',v:0xFFFF,target:-1}],'0xFFFF'],
    [[0x4B,0xFE,0xFF],'OnErrorGoto',[{k:'l',v:0xFFFE,target:-1}],'0xFFFE'],
    [[0x4B,0xFD,0xFF],'OnErrorGoto',[{k:'l',v:0xFFFD,target:0x410FFD}],'0x410FFD'],
    [[0x0D,0x54,0x80,0x02,0x00],'VCallHresult',[{k:'v',v:0x8054,v2:2}],'0x8054 2'],
    [[0x0B,0x02,0x00,0xFC,0xFF],'ImpAdCallI2',[{k:'x',v:2,v2:0xFFFC}],'0x2 65532'],
    [[0x3A,0x68,0xFF,0x04,0x00],'LitVarStr',[{k:'a',v:-152},{k:'s',v:4}],'var_98, pool[4]'],
    [[0xF6,1,0,0,0,0,0,0,0x80],'LitCy',[{k:'4',v:1},{k:'4',v:-0x80000000}],'1, -2147483648'],
    // Lists begin with their own length in bytes.
    [[0x32,4,0,0x78,0xFF,0x0C,0x00],'FFreeStr',[{k:'F',list:[-136,12]}],'var_88 arg_C'],
    [[0xFE,0x96,4,0,0x08,0x00,0x10,0x01],'OnGoto',[{k:'L',list:[0x401008,0x401110]}],'0x401008 0x401110'],
    [[0xFE,0xA6,8,0,1,0,2,0,0xFF,0xFF,3,0],'LateMemNamedCall',[{k:'s',v:1},{k:'2',v:2},{k:'N',list:[0xFFFF,3]}],'pool[1], 2, 0xFFFF 0x3'],
    [[0xFE,0xAA,14,0,1,0,0,0x80,2,0,0xFF,0xFF,0xFF,0xFF,5,0,0,0],'LateIdNamedCall',[{k:'4',v:-0x7FFFFFFF},{k:'2',v:2},{k:'D',list:[-1,5]}],'-2147483647, 2, 0xFFFFFFFF 0x5'],
  ];
  for (const [list,mn,ops,text] of rows) {
    const i=one(...list);
    assert.deepEqual([i.mn,i.ops,operandText(i.ops),i.off,i.va,i.len],[mn,ops,text,0,base,list.length],mn);
  }
});

test('every instruction has a name, a length and a place behind its lead byte',()=>{
  for (const [lead,op,mn,size] of [[0,0x1E,'Branch',3],[0,0x14,'ExitProc',1],[4,0x96,'OnGoto',-1],[4,0x95,'OnGosub',-1],[2,0x69,'VCallHresult',5]]) assert.deepEqual([opcode(lead,op).mn,opcode(lead,op).size],[mn,size]);
  assert.deepEqual([opcode(6,0),opcode(0,256),opcode(9,9)],[null,null,null]);
  // FBh to FFh lead to the tables one to five.
  for (const [lead,byte] of [[1,0xFB],[2,0xFC],[3,0xFD],[4,0xFE],[5,0xFF]]) for (let op=0;op<256;op++) {
    const info=opcode(lead,op);
    if (info?.size!==1 || /^(?:InvalidExcode|Unknown|Unimplemented|Lead\d)$/.test(info.mn)) continue;
    const r=decode(bytes(byte,op),base);
    assert.deepEqual([r.insns[0].mn,r.insns[0].len,r.errors],[info.mn,2,[]]);
  }
});

test('the instructions follow each other without a gap',()=>{
  const r=decode(bytes(0xF5,1,0,0,0, 0xF4,2, 0x1E,7,0, exit),base);
  assert.deepEqual(r.insns.map(i=>[i.va-base,i.off,i.len]),[[0,0,5],[5,5,2],[7,7,3],[10,10,1]]);
  assert.deepEqual([r.errors,r.padding],[[],0]);
  assert.deepEqual(decode(bytes(),base),{insns:[],errors:[],padding:0});
});

test('up to three bytes behind the last exit are padding',()=>{
  for (const n of [0,1,2,3]) { const r=decode(bytes(exit,...Array(n).fill(0xFB)),base);assert.deepEqual([r.insns.length,r.padding,r.errors],[1,n,[]],String(n)); }
  // Four bytes are code, and so are bytes that a jump leads to or that follow no exit.
  assert.deepEqual([decode(bytes(exit,exit,exit,exit,exit),base).insns.length,decode(bytes(exit,exit,exit,exit,exit),base).padding],[2,3]);
  assert.deepEqual(decode(bytes(0x1E,4,0,exit,exit),base).insns.map(i=>i.mn),['Branch','ExitProc','ExitProc']);
  assert.deepEqual([decode(bytes(0x1E,3,0,exit,exit),base).insns.length,decode(bytes(0x1E,3,0,exit,exit),base).padding],[2,1]);
  assert.deepEqual(decode(bytes(0xFE,0x96,2,0,7,0,exit,exit),base).insns.length,3);
  // On Error Resume Next and On Error GoTo 0 name no place in the code.
  for (const code of [0xFE,0xFF]) assert.equal(decode(bytes(0x4B,code,0xFF,exit,exit),base).padding,1);
  assert.equal(decode(bytes(0xF4,1,0xF4,2),base).insns.length,2);
});

test('bytes that are no instruction end the reading',()=>{
  const lead=[0,1,2,3,4,5].flatMap(l=>Array.from({length:256},(_,op)=>[l,op])).find(([l,op])=>l && !opcode(l,op));
  const [first,...rest]=lead?[[0xFA+lead[0],lead[1]]]:[[0xFF]];
  assert.deepEqual(rest,[]);
  if (lead) {
    const name=first.map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase(), r=decode(bytes(0xF4,1,...first,1,2,3),base);
    assert.deepEqual(r.errors,[`Unknown instruction ${name} at offset 0x2.`]);
    assert.deepEqual(r.insns.map(i=>[i.mn,i.off,i.len]),[['LitI2_Byte',0,2],['Op_'+name,2,2],['Undecoded',4,3]]);
    assert.deepEqual(decode(bytes(...first),base).insns.map(i=>i.mn),['Op_'+name]);
  }
  // A lead byte with nothing behind it.
  assert.deepEqual(decode(bytes(0xF4,1,0xFF),base).errors,['Unknown instruction FF00 at offset 0x2.']);
});

test('an instruction that runs past the end is reported with its name',()=>{
  for (const list of [[0xF5,1,0,0],[0x32],[0x32,4],[0x32,4,0,0x78,0xFF]]) {
    const r=decode(bytes(0xF4,1,...list),base), mn=list[0]===0xF5?'LitI4':'FFreeStr';
    assert.deepEqual(r.errors,[`${mn} at offset 0x2 runs past the end of the procedure.`],list.join());
    assert.deepEqual(r.insns.map(i=>[i.mn,i.off,i.len,i.info===null]),[['LitI2_Byte',0,2,false],[mn,2,list.length,true]]);
  }
  assert.deepEqual(decode(bytes(0xF5,1,0,0,0),base).errors,[]);
});

test('operands that do not fill their instruction are reported, and the reading goes on',()=>{
  for (const list of [[0x32,3,0,0x78,0xFF,0],[0xFE,0xA6,3,0,1,0,2],[0xFE,0xAA,7,0,1,0,0,0,2,0,9]]) {
    const r=decode(bytes(...list,exit),base);
    assert.equal(r.errors.length,1,list.join());
    assert.match(r.errors[0],/^\w+ at offset 0x0 has operands of another length\.$/);
    assert.equal(r.insns.at(-1).mn,'ExitProc');
  }
  assert.deepEqual(decode(bytes(0x32,0,0,exit),base).errors,[]);
});

test('a slot is named after its distance from the frame pointer',()=>{
  assert.deepEqual([-0x88,-1,0,8,0x1C].map(slotName),['var_88','var_1','arg_0','arg_8','arg_1C']);
});

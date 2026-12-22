// Where a value is kept and who receives a call: module data, members of the
// class, ByRef parameters, records, elements, and objects known only at run time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, N=-0x92, D=-0x98, V=-0xB0, W=-0xC0, X=-0xD0, Y=-0xE0;
const strings=[{va:0x403004},{va:0x403010},'Add','Item','b','Key',runtime('rtcDoEvents',0x402720)];
const lines=(list,options={})=>{ const r=read([...list,['ExitProc']],{strings,...options});assert.deepEqual(r.doc.errors,[]);return r; };
const text=(list,options)=>{ const r=lines(list,options);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[],r.text.join('|'));return r.text; };
const variant=(slot,n)=>[['LitVarI2',slot,n],['PopAdLdVar']], object=[['ILdRf',B],['CVarAd',V],['PopAdLdVar']];

test('module data, members of the class and ByRef parameters',()=>{
  assert.deepEqual(text([['LitI4',5],['ImpAdStR4',0],['LitI2',6],['ImpAdStI2',1],['ImpAdLdI4',0],['FStR4',B],['ILdRf',A],['ImpAdStAd',0],['LitStr',4],['ImpAdStStrCopy',1],['ImpAdLdRf',0],['Erase']]),
    ['global_403004 = 5','global_403010 = 6','var_8C = global_403004','Set global_403004 = var_88','global_403010 = "b"','Erase global_403004']);
  assert.deepEqual(text([['LitI4',5],['FMemStI4',8,0x34],['FMemLdR4',8,0x34],['FStR4',B],['FLdPrThis'],['LitI2',6],['MemStI2',0x38],['LitStr',4],['FMemStStrCopy',8,0x3C],['ILdRf',A],['FMemStAd',8,0x40]],{kind:'Class'}),
    ['m_34 = 5','var_8C = m_34','m_38 = 6','m_3C = "b"','Set m_40 = var_88']);
  assert.deepEqual(text([['LitI4',5],['IStI4',0xC],['ILdI4',0xC],['FStR4',B],['LitStr',4],['IStStrCopy',0x14],['ILdRf',A],['IStAd',0x18]],{argBytes:0x18}),['arg_C = 5','var_8C = arg_C','arg_14 = "b"','Set arg_18 = var_88']);
});

test('fields of an object and of an array element',()=>{
  assert.deepEqual(text([['LitI2',5],['FLdPr',A],['MemStI2',4],['FLdPr',A],['MemLdFPR8',8],['FStFPR8',D],['LitStr',4],['FLdPr',A],['MemStStrCopy',0x10],['ILdRf',B],['FLdPr',A],['MemStAd',0x14]]),
    ['var_88.m_4 = 5','var_98 = var_88.m_8','var_88.m_10 = "b"','Set var_88.m_14 = var_8C']);
  // With a second field the first one, at offset 0, is a field as well. Alone it is the element.
  const read0=[['LitI4',2],['ILdRf',A],['Ary1LdPr'],['MemLdI2',0],['FStI2',N]];
  assert.deepEqual(text([['LitI2',5],['LitI4',2],['ILdRf',A],['Ary1LdPr'],['MemStI2',4],...read0]),['var_88(2).m_4 = 5','var_92 = var_88(2).m_0']);
  assert.deepEqual(text(read0),['var_92 = var_88(2)']);
});

test('a late bound member: read, called, assigned and set',()=>{
  const on=[['FLdPr',A]], rows=[
    [[...on,['LateMemLdVar',W,3],['FStVar',X]],'var_D0 = var_88.Item'],
    [[...variant(V,1),...variant(V,2),...on,['LateMemCallLdVar',W,3,2],['FStVar',X]],'var_D0 = var_88.Item(1, 2)'],
    [[...variant(V,1),...variant(V,2),...on,['LateMemCall',2,2]],'var_88.Add 1, 2'],
    [[...variant(V,5),...on,['LateMemSt',2]],'var_88.Add = 5'],
    [[...variant(V,1),...variant(V,5),...on,['LateMemCallSt',3,1]],'var_88.Item(1) = 5'],
    [[...object,...on,['LateMemStAd',2,0]],'Set var_88.Add = var_8C'],
    [[...variant(V,1),...object,...on,['LateMemStAd',3,1]],'Set var_88.Item(1) = var_8C'],
    [[...variant(V,1),...variant(V,2),...on,['LateMemNamedCallLdVar',W,3,2,[5]],['FStVar',X]],'var_D0 = var_88.Item(1, Key:=2)'],
    [[...variant(V,1),...variant(V,2),...variant(V,3),...on,['LateMemNamedCallSt',3,2,[5]]],'var_88.Item(1, Key:=2) = 3'],
    [[...variant(V,1),...variant(V,2),...object,...on,['LateMemNamedStAd',3,2,[5]]],'Set var_88.Item(1, Key:=2) = var_8C']];
  for (const [list,line] of rows) { assert.deepEqual(text(list),[line]);assert.ok(lines(list).decl.includes('Dim var_88 As Object'),line); }
  // The result of one call can receive the next.
  assert.deepEqual(text([...on,['LateMemLdVar',W,3],['LdPrVar'],['LateMemCall',2,0]]),['var_88.Item.Add']);
});

test('a member that is known by its number only',()=>{
  const on=[['FLdPr',A]];
  // Number 0 is the default member, which has no name in the source.
  assert.deepEqual(text([...on,['LateIdLdVar',W,0],['FStVar',X]]),['var_D0 = var_88']);
  assert.deepEqual(text([...variant(V,5),...on,['LateIdCallLdVar',W,0,1],['FStVar',X]]),['var_D0 = var_88(5)']);
  assert.deepEqual(text([...variant(V,5),...on,['LateIdSt',0]]),['var_88.Value = 5']);
  assert.deepEqual(lines([...variant(V,5),...on,['LateIdCall',7,1],...variant(V,5),...on,['LateIdSt',7],...object,...on,['LateIdStAd',7,0]]).text,['var_88.DispID_7 5','var_88.DispID_7 = 5','Set var_88.DispID_7 = var_8C']);
});

test('a late bound member of a Variant',()=>{
  const on=[['FLdRfVar',W]], rows=[
    [[...on,['VarLateMemLdVar',X,3],['FStVar',Y]],'var_E0 = var_C0.Item'],
    [[...variant(V,1),...on,['VarLateMemCallLdVar',X,3,1],['FStVar',Y]],'var_E0 = var_C0.Item(1)'],
    [[...variant(V,1),...on,['VarLateMemCallLdRfVar',X,3,1],['FStVar',Y]],'var_E0 = var_C0.Item(1)'],
    [[...variant(V,1),...on,['VarLateMemSt',2]],'var_C0.Add = 1'],
    [[...variant(V,1),...variant(V,2),...on,['VarLateMemCallSt',3,1]],'var_C0.Item(1) = 2'],
    [[...object,...on,['VarLateMemStAd',2,0]],'Set var_C0.Add = var_8C']];
  for (const [list,line] of rows) assert.deepEqual(text(list),[line]);
});

test('an object goes into a Variant with Set, a value without',()=>{
  for (const [convert,store] of [['CVarAd','FStVarAd'],['CVarAd','FStVarAdFunc'],['CVarUnk','FStVarUnk'],['CVarUnk','FStVarUnkFunc']]) {
    const r=lines([['ILdRf',B],[convert,V],[store,W]]);
    assert.deepEqual(r.text,['Set var_C0 = var_8C'],store);assert.ok(r.decl.includes('Dim var_C0 As Variant'),store);
  }
  for (const store of ['FStVar','FStVarCopy','FStVarCopyObj']) assert.deepEqual(text([['LitVarI2',V,3],[store,W]]),['var_C0 = 3'],store);
  assert.deepEqual(text([['LitVarI2',V,3],['IStDarg',0xC],['ILdRfDarg',0xC,V],['FStVar',W],['ILdRf',B],['CVarAd',V],['IStDargAd',0xC]]),['arg_C = 3','var_C0 = arg_C','Set arg_C = var_8C']);
  assert.deepEqual(text([['FLdRfVar',W],['CAdVar'],['LitNothing'],['ObjIs'],['FStI2',N]]),['var_92 = var_C0 Is Nothing']);
});

test('constants that are converted for a Variant',()=>{
  const rows=[[['LitI4',7],'CVarI4','7&'],[['LitI2',7],'CVarI2','7'],[['LitCy',15000,0],'CVarCy','1.5@'],[['LitI2FP',2],'CVarR8','2#'],[['LitI2FP',2],'CVarDate','#1/1/1900#'],[['LitI2',-1],'CVarBoolI2','True'],[['LitI2',0],'CVarBoolI2','False'],[['LitStr',4],'CVarStr','"b"']];
  for (const [put,convert,shown] of rows) assert.deepEqual(text([put,[convert,V],['FStVar',W]]),['var_C0 = '+shown],convert);
});

test('a two-byte value beside a comparison is a Boolean',()=>{
  const r=lines([['ILdRf',A],['LitI4',1],['EqI4'],['FLdI2',N],['OrI2'],['FStI2',N]]);
  assert.deepEqual(r.text,['var_92 = var_88 = 1 Or var_92']);assert.ok(r.decl.includes('Dim var_92 As Boolean'),r.decl.join());
  assert.deepEqual(text([['FLdI2',N],['BranchT','end'],['LitI4',1],['FStR4',B],'end']),['If Not var_92 Then','  var_8C = 1','End If']);
});

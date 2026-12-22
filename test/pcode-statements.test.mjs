// The order and the words of a statement. Two operands that change places, or
// one keyword for another, still give a line that reads well.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, E=-0x9C, V=-0xB0, W=-0xC0, X=-0xD0;
const text=(list,options)=>{ const r=read([...list,['ExitProc']],options);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);assert.deepEqual(r.doc.errors,[]);return r.text; };
const variants=(...values)=>values.flatMap(n=>[['LitVarI2',V,n],['PopAdLdVar']]);

test('Is keeps the object on the left on the left',()=>{
  assert.deepEqual(text([['ILdRf',A],['LitNothing'],['ObjIs'],['BranchF','end'],['LitI4',1],['FStR4',E],'end']),['If var_88 Is Nothing Then','  var_9C = 1','End If']);
  assert.equal(text([['ILdRf',A],['ILdRf',B],['ObjIs'],['BranchF','end'],['LitI4',1],['FStR4',E],'end'])[0],'If var_88 Is var_8C Then');
});

test('LBound and UBound name a dimension other than the first',()=>{
  const bound=(mn,n,to)=>[['FLdRfVar',A],['LitI4',n],[mn],['FStR4',to]];
  assert.deepEqual(text([...bound('FnUBound',2,B),...bound('FnLBound',3,C),...bound('FnUBound',1,E)]),['var_8C = UBound(var_88, 2)','var_90 = LBound(var_88, 3)','var_9C = UBound(var_88)']);
});

test('Stop is not End',()=>{
  assert.deepEqual(text([['Stop'],['LitI4',1],['FStR4',B],['End']]),['Stop','var_8C = 1','End']);
});

test('RaiseEvent passes its arguments from left to right',()=>{
  assert.deepEqual(read([...variants(1,2,3),['RaiseEvent',1,3],['ExitProc']]).text,['RaiseEvent Event_1(1, 2, 3)']);
});

test('every named argument keeps its own value',()=>{
  // The names belong to the last values, in the same order.
  assert.deepEqual(text([...variants(1,2,3),['FLdPr',A],['LateMemNamedCall',0,3,[1,2]]],{strings:['Add','Key','Before']}),['var_88.Add 1, Key:=2, Before:=3']);
});

test('Open names the access and the lock',()=>{
  const open=flags=>text([['LitStr',0],['LitI2_Byte',1],['LitI2_Byte',255],['OpenFile',flags]],{strings:['a.dat']})[0];
  for (const [flags,words] of [[0x20,''],[0x120,' Access Read'],[0x220,' Access Write'],[0x320,' Access Read Write'],
    [0x1020,' Lock Read Write'],[0x2020,' Lock Write'],[0x3020,' Lock Read'],[0x4020,' Shared'],[0x3120,' Access Read Lock Read']])
    assert.equal(open(flags),'Open "a.dat" For Binary'+words+' As #1');
});

test('Get and Put name channel, record and variable in this order',()=>{
  const at=mn=>[['LitI2_Byte',1],['LitI4',5],['FLdRfVar',A],['LitI4',4],[mn]], next=mn=>[['LitI2_Byte',1],['FLdRfVar',A],['LitI4',4],[mn]];
  // the variable has no type here, so each line keeps its mark
  const r=read([...at('PutRec4'),...at('GetRec4'),...next('PutRec3'),...next('GetRec3'),['ExitProc']]);
  assert.deepEqual(r.text,['Put #1, 5, var_88','Get #1, 5, var_88','Put #1, , var_88','Get #1, , var_88']);
  assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),Array(4).fill('unproven-line'));
});

test('Line Input names the channel first',()=>{
  assert.deepEqual(text([['LitI2_Byte',1],['FLdRfVar',A],['LineInputStr'],['LitI2_Byte',2],['FLdRfVar',V],['LineInputVar']]),['Line Input #1, var_88','Line Input #2, var_B0']);
});

test('Print item by item keeps commas, semicolons and the end of the line',()=>{
  const item=(n,end)=>[['LitI4',n],['PrintItem'+end]];
  assert.deepEqual(text([['LitI2_Byte',1],['PrintChan'],...item(7,'Comma'),...item(8,'Semi'),...item(9,'NL')]),['Print #1, 7, 8; 9']);
  assert.deepEqual(text([['LitI2_Byte',1],['PrintChan'],...item(7,'Semi'),['PrintEos']]),['Print #1, 7;']);
});

test('Spc and Tab in a Print list',()=>{
  // 20h is Spc, 21h is Tab; 40h is the semicolon behind an item.
  const items={va:0x402700,bytes:[4,0, 0x60,0x43,0x61,0x83]};
  assert.deepEqual(text([['LitI4',9],['LitI2_Byte',5],['LitI4',8],['LitI2_Byte',3],['LitI2_Byte',1],['PrintFile',0,24]],{strings:[items]}),['Print #1, Spc(3); 8; Tab(5); 9']);
});

test('MsgBox leaves out what the source left out',()=>{
  const box=buttons=>[['LitVar_Missing',X],['LitVar_Missing',W],['LitVar_Missing',V],['LitI4',buttons],['LitVarStr',-0xE0,0],['ImpAdCallI4',1,20],['PopAd']];
  assert.deepEqual(text([...box(0),...box(16)],{strings:['a',runtime('rtcMsgBox')]}),['MsgBox "a"','MsgBox "a", 16']);
});

test('a Boolean parameter receives True or False',()=>{
  // Sub Work(ByVal arg_C As Boolean), which calls itself.
  const signature={kind:'Sub',scope:'Public',params:[{name:'arg_C',type:'Boolean',byRef:false,offset:0xC}],returns:'',basis:'type-record'};
  const own={va:0x402780,bytes:[0xBA,0,0x40,0x40,0]}, call=n=>[['LitI2_Byte',n],['ImpAdCallHresult',0,4]];
  assert.deepEqual(text([...call(255),...call(0)],{strings:[own],argBytes:8,signature}),['Work True','Work False']);
});

// What the file does not prove may be printed, but never without a mark. One
// short sequence per mark: the line itself has to carry it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {engine} from '../lib/engine.mjs';
import {readPCode} from '../lib/pcode.mjs';
import {read,runtime,session} from './support/pcode.mjs';
import {beside,slotOf} from './support/objects.mjs';

const A=-0x88, B=-0x8C, C=-0x90, D=-0x98, E=-0x9C, T=-0xA0, V=-0xB0, W=-0xC0, X=-0xD0;
const marked=doc=>doc.lines.filter(l=>l.kind!=='decl').map(l=>[l.text,...l.issues||[]]);
const marks=(list,options)=>marked(read([...list,['ExitProc']],options).doc);
// The same, with an identifier at the address of the first pool entry.
const typed=(guid,list,entry={va:0x402700})=>{
  const {s,f}=session([...list,['ExitProc']],{strings:[entry]}), other=s.img.guid;
  s.img.guid=va=>va===entry.va ? guid : other(va);
  return marked(readPCode({s,cp:'cp1252'},f).doc);
};
const variants=(...values)=>values.flatMap(n=>[['LitVarI2',V,n],['PopAdLdVar']]);
// Bytes that are no text, no code entry and no import.
const unknown={va:0x402700,bytes:[0x55,0x8B,1,0]};

test('a type without a name leaves a marked gap',()=>{
  assert.deepEqual(marks([['ILdRf',A],['CheckType',0],['BranchF','end'],['LitI4',1],['FStR4',E],'end'],{strings:['x']})[0],['If TypeOf var_88 Is ? Then','unresolved-expression']);
});

test('an event without a recorded name is marked',()=>{
  assert.deepEqual(marks([['RaiseEvent',1,0]]),[['RaiseEvent Event_1','generated-event']]);
  assert.deepEqual(marks([['RaiseEvent',2,0]],{kind:'Class'}),[['RaiseEvent Event_2','generated-event']]);
});

test('made-up names of late calls are marked',()=>{
  // The number of a named argument means nothing without the type.
  assert.deepEqual(marks([...variants(1,2),['FLdPr',A],['LateIdNamedCall',9,2,[1]]]),[['var_88.DispID_9 1, Arg_1:=2','dispatch']]);
  assert.deepEqual(marks([...variants(1,2),['FLdPr',A],['LateIdNamedCallLdVar',W,0,2,[1]],['FStVar',X]]),[['var_D0 = var_88(1, Arg_1:=2)','dispatch']]);
  assert.deepEqual(marks([['FLdPr',A],['LateMemCall',0,0]],{strings:[unknown]}),[['var_88.Name_0','dispatch']]);
});

test('a member that no type names is marked wherever it is shown',()=>{
  const call=[['FLdRfVar',T],['FLdPr',A],['VCallHresult',0x20,0]];
  assert.deepEqual(marks([['FLdPr',A],['VCallHresult',0x20,0]]),[['var_88.Method_20','dispatch']]);
  assert.deepEqual(marks([...call,['ILdRf',T],['FStR4',B]]),[['var_8C = var_88.Method_20','dispatch']]);
});

test('a value left over by a call of unknown length is marked as well',()=>{
  // Whether the 5 was an argument of the call is not recorded.
  assert.deepEqual(marks([['LitI4',5],['FLdRfVar',T],['FLdPr',A],['VCallHresult',0x20,0],['FFree1Str',T],['FStR4',B],['LitI4',6],['FStR4',C]]),
    [['var_88.Method_20','dispatch'],['var_8C = 5','dispatch'],['var_90 = 6']]);
});

test('a call into unknown code is marked',()=>{
  assert.deepEqual(typed('{00018B55-0000-0000-0000-000000000000}',[['LitI4',1],['ImpAdCallHresult',0,4]],unknown),[['sub_402700 1','engine-helper']]);
});

test('Lock with a range is marked, because no sample proves its flag',()=>{
  const lock=flags=>[['LitI2_Byte',2],['LitI4',1],['LitI4',5],['LockFile',flags]];
  assert.deepEqual(marks([...lock(2),...lock(3),...lock(4)]),[['Lock #2, 1 To 5','unresolved-expression'],['Unlock #2, 1 To 5','unresolved-expression'],['Lock #2, 1']]);
});

test('a value of another width than its store is marked',()=>{
  assert.deepEqual(marks([['LitI4',1],['FStR8',D]]),[['var_98 = 1','unresolved-expression']]);
  assert.deepEqual(marks([['LitCy',15000,0],['FStR8',D]]),[['var_98 = 1.5@']]);
});

test('a value that is wider than its store is marked as well',()=>{
  assert.deepEqual(marks([['LitCy',15000,0],['FStR4',B]]),[['var_8C = 1.5@','unresolved-expression']]);
});

test('a statement printed before a call that ran earlier is marked',()=>{
  // The result of Trim waits in a temporary while 5 is stored.
  assert.deepEqual(marks([['LitStr',0],['ImpAdCallI2',1,4],['FStStr',T],['LitI4',5],['FStR4',C],['ILdRf',T],['FStStrCopy',B],['FFree1Str',T]],{strings:['a',runtime('rtcTrimBstr')]}),
    [['var_90 = 5','unproven-line'],['var_8C = Trim$("a")']]);
});

test('a call that takes more than there is on the stack is marked',()=>{
  const strings=[runtime('rtcDoEvents')];
  assert.deepEqual(marks([['LitI4',1],['ImpAdCallFPR4',0,8]],{strings}),[['DoEvents 1','unresolved-expression']]);
  assert.deepEqual(marks([['ImpAdCallFPR4',0,0]],{strings}),[['DoEvents']]);
});

test('With an unknown object is marked at the With line',()=>{
  assert.deepEqual(marks([['LdStkRf',0],['FStAdFunc',W],['LitI4',5],['FMemStI4',W,0x10],['LitNothing'],['FStAdFunc',W]]).find(([text])=>/^With /.test(text)),['With ?','unresolved-expression']);
});

test('a property that is read for nothing is printed with a mark',()=>{
  // Property Get Cell(ByVal Row As Long) As String. No statement only reads.
  const {text,marks}=beside([['FLdRfVar',T],['LitI4',3],['FLdPr',A],['VCallHresult',slotOf(0),0],['FFree1Str',T]],[{name:'Cell',kind:1,result:true,types:[8,0x10],argBytes:12}]).read();
  assert.deepEqual(text,['Debug.Print var_88.Cell(3)']);
  assert.deepEqual(marks[0].slice(1),['unproven-line']);
});

test('Line has its own syntax for one flag value, any other is marked',()=>{
  // Color, y2, x2, y1, x1, flags: from right to left.
  const line=flags=>typed(engine().INTERFACES_BY_NAME._Form.guid,
    [['LitI4',255],['ILdRf',E],['ILdRf',C],['ILdRf',B],['ILdRf',A],['LitI2',flags],['FLdPr',T],['VCallHresult',0x2C8,0]]);
  assert.deepEqual(line(38),[['var_A0.Line (var_88, var_8C)-(var_90, var_9C), 255, BF']]);
  assert.deepEqual(line(7),[['var_A0.Line 7, var_88, var_8C, var_90, var_9C, 255','dispatch']]);
});

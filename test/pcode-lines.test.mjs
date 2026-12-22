// One wrong operand, sign or branch still prints a plausible line. Each test
// writes the instructions by hand and expects the exact text.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, D=-0x98, E=-0x9C, N=-0x92, V=-0xB0, W=-0xC0;
// Slots that are only stored have an inferred type, which their Dim line says.
const text=(list,options)=>{ const r=read([...list,['ExitProc']],options);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);return r.text; };
const binary=op=>[['ILdRf',A],['ILdRf',B],[op],['FStR4',C]];
const double=x=>{ const b=Buffer.alloc(8);b.writeDoubleLE(x);return [b.readInt32LE(0),b.readInt32LE(4)]; };

test('operands keep their side and their parentheses',()=>{
  assert.deepEqual(text([...binary('SubI4'),...binary('IDvI4'),...binary('ModI4')]),
    ['var_90 = var_88 - var_8C','var_90 = var_88 \\ var_8C','var_90 = var_88 Mod var_8C']);
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['ILdRf',C],['SubI4'],['SubI4'],['FStR4',E]]),['var_9C = var_88 - (var_8C - var_90)']);
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['AddI4'],['UMiI4'],['FStR4',E]]),['var_9C = -(var_88 + var_8C)']);
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['AndI4'],['NotI4'],['FStR4',C]]),['var_90 = Not (var_88 And var_8C)']);
});

test('conditions keep their direction and their grouping',()=>{
  const body=[['LitI4',1],['FStR4',E],'end'];
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['EqI4'],['ILdRf',B],['ILdRf',C],['LtI4'],['OrI4'],['ILdRf',A],['ILdRf',C],['GtI4'],['AndI4'],['BranchF','end'],...body]),
    ['If (var_88 = var_8C Or var_8C < var_90) And var_88 > var_90 Then','  var_9C = 1','End If']);
  // A jump that skips the body when the test holds prints the opposite test.
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['LtI4'],['BranchT','end'],...body]),['If var_88 >= var_8C Then','  var_9C = 1','End If']);
  assert.deepEqual(text([['ILdRf',A],['LitI4',3],['LitI4',7],['BetweenI4'],['BranchF','end'],...body]),['If var_88 >= 3 And var_88 <= 7 Then','  var_9C = 1','End If']);
});

// A four-byte slot cannot be a Boolean, which takes two bytes in VB.
test('a Long that is only stored and tested stays a Long',()=>{
  const r=read([['LitI4',7],['FStR4',A],['ILdRf',A],['BranchT','end'],['LitI4',1],['FStR4',E],'end',['ExitProc']]);
  assert.ok(r.decl.includes('Dim var_88 As Long'),r.decl.join());
  assert.deepEqual(r.text,['var_88 = 7','If var_88 = 0 Then','  var_9C = 1','End If']);
});
// With one more use the type is known and the test compares with zero.
test('the opposite of a number is a comparison with zero',()=>{
  assert.deepEqual(text([['ILdRf',A],['LitI4',1],['AddI4'],['FStR4',A],['ILdRf',A],['BranchT','end'],['LitI4',1],['FStR4',E],'end']),
    ['var_88 = var_88 + 1','If var_88 = 0 Then','  var_9C = 1','End If']);
});

test('numbers keep their sign',()=>{
  assert.deepEqual(text([['LitI2',-5],['FStI2',N],['LitI2_Byte',0xFF],['FStI2',N],['LitI4',-1],['FStR4',B]]),['var_92 = -5','var_92 = -1','var_8C = -1']);
  assert.deepEqual(text([['LitVarCy',V,-12345,-1],['FStVar',W],['LitVarCy',V,0x80000000,0],['FStVar',W]]),['var_C0 = -1.2345@','var_C0 = 214748.3648@']);
  assert.deepEqual(text([['LitVar_Null',V],['FStVar',W],['LitVar_TRUE',V],['FStVar',W],['LitVar_FALSE',V],['FStVar',W]]),['var_C0 = Null','var_C0 = True','var_C0 = False']);
});

test('dates at noon, after midnight and before day zero',()=>{
  // The part after the point counts forward from midnight even for negative days.
  assert.deepEqual(text([36526.5,36526+1/48,1.75,-1.25].flatMap(x=>[['LitVarDate',V,...double(x)],['FStVar',W]])),
    ['var_C0 = #1/1/2000 12:00:00 PM#','var_C0 = #1/1/2000 12:30:00 AM#','var_C0 = #12/31/1899 6:00:00 PM#','var_C0 = #12/29/1899 6:00:00 AM#']);
});

test('a loop keeps its start, end and step',()=>{
  assert.deepEqual(text([['LitI4',10],['FLdRfVar',A],['LitI4',1],['LitI4',-1],['ForStepI4',D,'end'],'top',['ILdRf',A],['FStR4',B],['FLdRfVar',A],['NextStepI4',D,'top'],'end']),
    ['For var_88 = 10 To 1 Step -1','  var_8C = var_88','Next var_88']);
});

test('statements with several operands keep their order',()=>{
  assert.deepEqual(text([['LitI2',1],['LitI4',5],['SeekFile'],['LitStr',0],['LitStr',1],['NameFile']],{strings:['old.txt','new.txt']}),
    ['Seek #1, 5','Name "old.txt" As "new.txt"']);
  assert.deepEqual(text([['FLdRfVar',A],['LitI4',2],['LitI4',3],['LitStr',0],['MidStr',0]],{strings:['abc']}),['Mid(var_88, 2, 3) = "abc"']);
  assert.deepEqual(text([['LitI4',1],['LitStr',0],['LitStr',1],['LitI4',1],['FnInStr4'],['FStR4',B],['LitStr',0],['LitStr',1],['LitI4',1],['FnStrComp3'],['FStR4',B]],{strings:['hay','needle']}),
    ['var_8C = InStr(1, "hay", "needle", 1)','var_8C = StrComp("hay", "needle", 1)']);
});

test('On GoSub returns to the next statement, a call without a use stays',()=>{
  assert.deepEqual(read([['ILdRf',A],['OnGosub',['p','q']],['ExitProc'],'p',['LitI4',1],['FStR4',B],['Return'],'q',['LitI4',2],['FStR4',B],['Return']]).text,
    ['On var_88 GoSub Label_40100C, Label_401016','Exit Sub','Label_40100C:','var_8C = 1','Return','Label_401016:','var_8C = 2','Return']);
  assert.deepEqual(text([['ImpAdCallI2',0,0],['FFree1Str',-0xA0]],{strings:[runtime('rtcDoEvents')]}),['DoEvents']);
});

test('the exit instruction decides the result type',()=>{
  const r=read([['LitI2',1],['FStI2',-0x86],['ExitProcI2']]);
  assert.equal(r.doc.header,'Public Function Work() As Integer');
  assert.deepEqual(r.text,['Work = 1']);
});

test('an instruction cut off by the end of the procedure is reported',()=>{
  const r=read([['LitI4',1],['FStR4',A],[[0xF5,1,0]]]);
  assert.deepEqual(r.text,['var_88 = 1',"' LitI4 3 bytes"]);
  assert.deepEqual(r.issues,['untranslated-instruction']);
  assert.match(r.doc.errors.join(),/runs past the end/);
});

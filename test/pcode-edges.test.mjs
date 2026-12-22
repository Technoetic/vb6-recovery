// Places where two readings of the same instructions differ by one slot, one
// order or one word. Each test writes the instructions by hand and expects the
// VB text they mean; the comment names the source or the rule behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readPCode} from '../lib/pcode.mjs';
import {decode,operandText} from '../lib/pcode-decode.mjs';
import {assemble,code,pool,read,rtmi,runtime,session} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, N=-0x92, E=-0x9C, T=-0xA0, V=-0xB0;
const quiet=r=>{ assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);assert.deepEqual(r.doc.errors,[]);return r; };
const text=(list,options)=>quiet(read([...list,['ExitProc']],options)).text;
const sub=(params,more={})=>({kind:'Sub',scope:'Public',params,returns:'',basis:'type-record',...more});

// --- procedures ----------------------------------------------------------

test('each exit instruction has its own place for the result',()=>{
  // A two-byte result ends where a four-byte one ends, so it starts at ebp-86h.
  const integer=quiet(read([['LitI2',7],['FStI2',-0x86],['ExitProcCbHresult',0xC,2]],{kind:'Class'}));
  assert.equal(integer.doc.header,'Public Function Work() As Integer');
  assert.deepEqual(integer.text,['Work = 7']);
  // Eight bytes start at ebp-8Ch.
  const currency=quiet(read([['LitCy',15000,0],['FStR8',-0x8C],['ExitProcCy']]));
  assert.equal(currency.doc.header,'Public Function Work() As Currency');
  assert.deepEqual(currency.text,['Work = 1.5@']);
});

test('the copy of a ByVal argument is the parameter itself',()=>{
  const copy=(from,to)=>[['ILdRf',from],['FStStrCopy',to]];
  // t = s
  assert.deepEqual(text([...copy(0xC,B),...copy(B,C)]),['var_90 = arg_C']);
  // s = s & "x": t = s. The second line reads the new value.
  assert.deepEqual(text([...copy(0xC,B),['ILdRf',B],['LitStr',0],['ConcatStr'],['FStStr',B],...copy(B,C)],{strings:['x']}),['arg_C = arg_C & "x"','var_90 = arg_C']);
  assert.deepEqual(text([...copy(0xC,B),...copy(0x10,B)]),['arg_C = arg_10']);
});

test('an argument that is stored elsewhere is an assignment, not a copy',()=>{
  // The argument is read again, so the first store does not replace it.
  assert.deepEqual(text([['ILdRf',0xC],['FStStrCopy',B],['ILdRf',0xC],['FStStrCopy',C]]),['var_8C = arg_C','var_90 = arg_C']);
  // Work = s
  assert.deepEqual(quiet(read([['ILdRf',0xC],['FStStrCopy',-0x88],['ExitProcStr']])).text,['Work = arg_C']);
});

// The compiler parks a value in a slot of its own while another call runs, and
// reads it once. A slot that is used in any other way is a variable.
test('a call result that is read never or twice is a variable',()=>{
  const strings=['a','b',runtime('rtcTrimBstr'),runtime('rtcDoEvents',0x402720),runtime('rtcGetErl',0x402740)];
  const trim=k=>[['LitStr',k],['ImpAdCallI2',2,4],['FStStr',E]], wait=[['ImpAdCallFPR4',3,0]];
  // x = Trim$("a"): DoEvents
  assert.deepEqual(text([...trim(0),...wait],{strings}),['var_9C = Trim$("a")','DoEvents']);
  // x = Trim$("a"): DoEvents: x = Trim$("b"): DoEvents: y = x
  assert.deepEqual(text([...trim(0),...wait,...trim(1),...wait,['ILdRf',E],['FStStrCopy',B]],{strings}),
    ['var_9C = Trim$("a")','DoEvents','var_9C = Trim$("b")','DoEvents','var_8C = var_9C']);
  // n = Erl: DoEvents: m = n + n
  assert.deepEqual(text([['ImpAdCallI4',4,0],['FStR4',E],...wait,['ILdRf',E],['ILdRf',E],['AddI4'],['FStR4',C]],{strings}),
    ['var_9C = Erl','DoEvents','var_90 = var_9C + var_9C']);
});

test('the heading says ByVal, and Function when there is a result',()=>{
  const params=[{name:'arg_C',type:'Long',byRef:false,offset:0xC},{name:'arg_10',type:'Long',byRef:true,offset:0x10}];
  assert.equal(read([['ExitProc']],{signature:sub(params)}).doc.header,'Public Sub Work(ByVal arg_C As Long, arg_10 As Long)');
  // Without a record the frame alone suggests a Sub; the exit instruction knows better.
  const r=quiet(read([['LitI2',1],['FStI2',-0x86],['FLdI2',N],['BranchF','more'],['ExitProcI2'],'more',['LitI2',2],['FStI2',-0x86],['ExitProcI2']],{signature:sub([],{basis:'frame'})}));
  assert.equal(r.doc.header,'Public Function Work() As Integer');
  assert.equal(r.doc.footer,'End Function');
  assert.deepEqual(r.text,['Work = 1','If var_92 Then','  Exit Function','End If','Work = 2']);
});

// --- instructions --------------------------------------------------------

test('the codes for Next and 0 are no jump targets',()=>{
  // On Error Resume Next and On Error GoTo 0 go on in the same block.
  const {flow}=read([['OnErrorGoto',0xFFFF],['LitI4',1],['FStR4',B],['OnErrorGoto',0xFFFE],['ExitProc']]);
  assert.deepEqual(flow.blocks.map(b=>b.insns.length),[5]);
  const {insns}=decode(assemble([['OnErrorGoto',0xFFFF],['OnErrorGoto',0xFFFE],'here',['OnErrorGoto','here']]),code);
  assert.deepEqual(insns.map(i=>i.ops[0].target),[-1,-1,code+6]);
  assert.deepEqual(insns.map(i=>operandText(i.ops)),['0xFFFF','0xFFFE','0x401006']);
});

test('an operand list that ends inside an entry is reported',()=>{
  // FFreeStr with three bytes: one slot and half of the next.
  const r=read([[[0x32,3,0,0x78,0xFF,0]],['ExitProc']]);
  assert.deepEqual(r.doc.errors,['decode-warning: FFreeStr at offset 0x0 has operands of another length.']);
});

test('Resume and Resume Next',()=>{
  assert.deepEqual(text([['Resume',0xFFFE],['Resume',0xFFFF]]),['Resume','Resume Next']);
});

// --- the descriptor of a procedure ---------------------------------------

test('cleanup records give locals their type and bounds',()=>{
  // Dim a As String, b(1 To 10, 3) As Integer, c As String
  const fill=({u8,u16,u32})=>{
    const t=rtmi+0x18, entries=t+12;
    u16(rtmi+10,0x200);u16(rtmi+0x200,12);
    u16(t,12+8+52+4);u16(t+6,3);
    // a needs its cleanup only in a range of the code, which takes four more bytes.
    u16(entries,B);u8(entries+2,1,0x20);u16(entries+4,0,0x40);
    // b: two dimensions, two-byte elements, the last dimension first, vartype 2.
    u16(entries+8,V);u8(entries+10,5,0);
    u16(entries+24,2,0x92,2);u32(entries+40,4,0,10,1);u32(entries+56,2);
    u16(entries+60,C);u8(entries+62,1,0);
  };
  const r=quiet(read([['LitI2',7],['LitI4',10],['LitI4',3],['FLdRfVar',V],['AryLdPr',2],['MemStI2',0],['ILdRf',B],['FStStrCopy',C],['ExitProc']],{fill}));
  assert.deepEqual(r.decl,['Dim var_8C As String','Dim var_90 As String','Dim var_B0(1 To 10, 3) As Integer']);
  // With Option Base 1 a bound that is left out would be 1.
  const one=read([['LitI2',7],['LitI4',10],['LitI4',3],['FLdRfVar',V],['AryLdPr',2],['MemStI2',0],['ArrayRebase1Var',T,T],['ExitProc']],{fill});
  assert.deepEqual(one.decl,['Dim var_B0(1 To 10, 0 To 3) As Integer']);
  assert.deepEqual(r.text,['var_B0(10, 3) = 7','var_90 = var_8C']);
});

test('line numbers stand in front of their statements',()=>{
  // The table holds pairs of code offset and line number.
  const fill=({u16})=>{ u16(rtmi+14,0x100);u16(rtmi+0x100,2, 0,10, 8,20); };
  assert.deepEqual(text([['LitI4',1],['FStR4',B],['LitI4',2],['FStR4',B]],{fill}),['10 var_8C = 1','20 var_8C = 2']);
});

test('a declared type counts more than the width of a move',()=>{
  // Sub Work(ByVal b As Boolean): If b = True Then
  const signature=sub([{name:'arg_C',type:'Boolean',byRef:false,offset:0xC}]);
  assert.deepEqual(text([['FLdI2',0xC],['LitI2',-1],['EqI2'],['BranchF','end'],['LitI4',1],['FStR4',E],'end'],{signature}),['If arg_C = True Then','  var_9C = 1','End If']);
});

// --- expressions ---------------------------------------------------------

test('the opposite of Not is the operand only for a Boolean',()=>{
  const body=[['LitI4',1],['FStR4',E],'end'];
  // Not is bitwise: Not 5 is -6, so both 5 and Not 5 count as true.
  assert.deepEqual(text([['ILdRf',A],['NotI4'],['BranchT','end'],...body]),['If (Not var_88) = 0 Then','  var_9C = 1','End If']);
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['EqI4'],['NotI4'],['BranchT','end'],...body]),['If var_88 = var_8C Then','  var_9C = 1','End If']);
});

test('a conversion that can lose digits is written out',()=>{
  // i = CInt(l) + i adds two Integers; l + i would add two Longs.
  assert.deepEqual(text([['ILdRf',A],['CI2I4'],['FLdI2',N],['AddI2'],['FStI2',N]]),['var_92 = CInt(var_88) + var_92']);
});

test('several indexes keep their order',()=>{
  // The address of the array comes last, behind its indexes from left to right.
  assert.deepEqual(text([['LitI4',7],['LitI4',1],['LitI4',2],['FLdRfVar',A],['AryLdPr',2],['MemStI4',0]]),['var_88(1, 2) = 7']);
});

test('ParamArray values go to the element the instruction names',()=>{
  // The temporary array -FCh is in the second cleanup list of the procedure.
  const fill=({u8,u16})=>{ const t=rtmi+0x200;u16(rtmi+10,0x200);u16(t,22);u16(t+6,1);u16(t+12,-0xFC);u8(t+14,5,1);u8(t+20,2); };
  const condition=(n,slot,index)=>[['ILdRf',A],['LitI4',n],['EqI4'],['CVarBoolI2',slot],['ParmAry1St',-0xFC,index]];
  const value=(slot,string,index)=>[['LitVarStr',slot,string],['LitI4',index],['ILdRf',-0xFC],['Ary1StVarCopy']];
  assert.deepEqual(text([['LitI4',0],['LitI4',3],['FLdRfVar',-0xFC],['Redim',1,0,16,0x880],
    ...condition(1,-0xA8,0),...value(-0xB8,0,1),...condition(2,-0xD8,2),...value(-0x10C,1,3),
    ['FLdRfVar',-0xFC],['FLdRfVar',-0xC8],['ImpAdCallFPR4',2,8],['FLdRfVar',-0xFC],['Erase'],['FLdRfVar',-0xC8],['FStVar',-0x98],['FFree1Var',-0xC8]],
  {strings:['a','b',runtime('rtcSwitch')],fill}),['var_98 = Switch(var_88 = 1, "a", var_88 = 2, "b")']);
});

// --- statements ----------------------------------------------------------

test('a call whose result is read twice runs once',()=>{
  // The call is not repeated in the text, because it is not repeated in the code.
  assert.deepEqual(text([['LitStr',0],['ImpAdCallI2',1,4],['FStStr',T],['ILdRf',T],['ILdRf',T],['ConcatStr'],['FStStr',B],['FFree1Str',T]],{strings:['a',runtime('rtcTrimBstr')]}),
    ['var_A0 = Trim$("a")','var_8C = var_A0 & var_A0']);
});

test('assigning an object needs Set, assigning a value must not have it',()=>{
  // Set x.Owner = y: x.Size = 5
  assert.deepEqual(text([['ILdRf',B],['CVarAd',V],['PopAdLdVar'],['FLdPr',A],['LateMemStAd',0,0],['FFree1Var',V],
    ['LitVarI2',V,5],['PopAdLdVar'],['FLdPr',A],['LateMemSt',1]],{strings:['Owner','Size']}),['Set var_88.Owner = var_8C','var_88.Size = 5']);
});

test('Lock and Unlock differ in the lowest bit',()=>{
  const lock=flags=>[['LitI2_Byte',2],['LitI4',1],['LitI4',0],['LockFile',flags]];
  assert.deepEqual(text([...lock(4),...lock(5)]),['Lock #2, 1','Unlock #2, 1']);
});

test('RSet aligns to the right, an assignment to the left',()=>{
  const store=mn=>[['LitStr',0],['FLdRfVar',V],[mn,8]];
  const r=quiet(read([...store('StFixedStrR'),...store('StFixedStr'),['ExitProc']],{strings:['ab']}));
  assert.deepEqual(r.text,['RSet var_B0 = "ab"','var_B0 = "ab"']);
  assert.deepEqual(r.decl,['Dim var_B0 As String * 8']);
});

test('Print keeps a comma and a semicolon apart',()=>{
  // Bits 6 and 7 of an item: 0 a comma, 1 a semicolon, 2 the end of the line.
  const items={va:0x402700,bytes:[3,0, 0x03,0x43,0x83]};
  assert.deepEqual(text([['LitI4',3],['LitI4',2],['LitI4',1],['LitI2_Byte',4],['PrintFile',0,20]],{strings:[items]}),['Print #4, 1, 2; 3']);
});

test('an instruction without a meaning here stays as a marked comment',()=>{
  const r=read([['LitI4',1],['FStR4',B],['ImpAdCallCbFrame',T,0,0,4],['ExitProc']],{strings:['a']});
  assert.deepEqual(r.text,['var_8C = 1',"' ImpAdCallCbFrame var_A0, 0x0 0, 4"]);
  assert.deepEqual(r.issues,['untranslated-instruction']);
});

test('a jump back inside an If is a GoTo, not a loop',()=>{
  // Exit Do compiles to a jump of its own, so an If that skips the jump back
  // directly has the GoTo in its body.
  assert.deepEqual(text(['again',['ILdRf',B],['LitI4',1],['AddI4'],['FStR4',B],['ILdRf',A],['ILdRf',B],['GtI4'],['BranchF','out'],
    ['LitI4',1],['FStR4',C],['Branch','again'],'out',['LitI4',2],['FStR4',C]]),
  ['Label_401000:','var_8C = var_8C + 1','If var_88 > var_8C Then','  var_90 = 1','  GoTo Label_401000','End If','var_90 = 2']);
});

// --- calls ---------------------------------------------------------------

test('an argument is left out only when it equals the default',()=>{
  // Sub Work(Optional ByVal n As Long = 1), which calls itself.
  const own={va:0x402780,bytes:[0xBA,0,0x40,0x40,0]}, signature=sub([{name:'arg_C',type:'Long',byRef:false,offset:0xC,optional:true,default:'1'}]);
  assert.deepEqual(text([['LitI4',5],['ImpAdCallHresult',0,4],['LitI4',1],['ImpAdCallHresult',0,4]],{strings:[own],argBytes:8,signature}),['Work 5','Work']);
});

// A class Table with three members, each as [name, kind, has a result, types,
// argument bytes]. Types: 8 Long, 0Fh Variant, 10h String; the result is last.
//   Property Get Cell(ByVal Row As Long) As String
//   Property Let Cell(ByVal Row As Long, ByVal Text As String)
//   Function Find(ByVal What As Variant, ByVal Start As Long) As Long
const members=[['Cell',1,1,[8,0x10],12],['Cell',2,0,[8,0x10],12],['Find',0,1,[0xF,8,8],28]];
function table(list, strings=[]) {
  const info=0x406000, optional=0x406040, own=0x406100, prototypes=0x406200, vtable=0x406300;
  const stub=k=>0x406400+0x10*k, descriptor=k=>0x406500+0x20*k, prototype=k=>0x406600+0x30*k, body=k=>0x406700+0x10*k;
  const fill=({u8,u16,u32})=>{
    u32(info+0xC,own);u32(own+0x18,prototypes);u16(optional+0x28,members.length);u32(optional+0x30,vtable);
    members.forEach(([,kind,result,types],k)=>{
      u32(vtable+4*k,stub(k));u8(stub(k),0xBA);u32(stub(k)+1,descriptor(k));u8(body(k),0x13);
      u32(prototypes+4*k,prototype(k));u8(prototype(k),types.length<<2|kind,result);u16(prototype(k)+2,0x1C+4*k);
      u32(prototype(k)+0xC,k+1);u8(prototype(k)+0x20,0x1E,...types);
    });
  };
  const {s,f}=session([...list,['ExitProc']],{strings:[{va:info},...strings],fill});
  s.project.objects.push({...s.project.objects[0],index:1,name:'Table',kind:'Class',infoVA:info,optInfoVA:optional,modulePublicVA:0,publicBytesVA:0,pcodeMethodCount:members.length,pcodeMethodsVA:vtable});
  members.forEach(([name,,,,argBytes],k)=>{
    s.pcode.set(body(k),{va:body(k),size:1,rtmi:descriptor(k),argBytes,constPool:pool,obj:1,name,kind:'method'});
    s.an.funcByVA.set(body(k),{va:body(k),name});
  });
  const {doc}=readPCode({s,cp:'cp1252'},f);
  quiet({doc,issues:doc.lines.flatMap(l=>l.issues||[])});
  return doc.lines.filter(l=>l.kind!=='decl').map(l=>l.text);
}
// Arguments are pushed from right to left, the address for the result first.
const find=[['FLdRfVar',E],['LitI4',2],['LitVarI2',V,5],['PopAdLdVar'],['FLdPr',A],['VCallHresult',0x24,0]];

test('a property with an index takes the new value last',()=>{
  assert.deepEqual(table([['FLdRfVar',T],['LitI4',3],['FLdPr',A],['VCallHresult',0x1C,0],['ILdRf',T],['FStStrCopy',B],['FFree1Str',T],
    ['LitStr',1],['LitI4',3],['FLdPr',A],['VCallHresult',0x20,0]],['x']),['var_8C = var_88.Cell(3)','var_88.Cell(3) = "x"']);
});

test('a ByVal Variant fills four slots, and the last type of a prototype is the result',()=>{
  assert.deepEqual(table([...find,['ILdRf',E],['FStR4',C]]),['var_90 = var_88.Find(5, 2)']);
});

test('a method result is printed once, whether it is read twice or never',()=>{
  assert.deepEqual(table(find),['var_88.Find 5, 2']);
  assert.deepEqual(table([...find,['ILdRf',E],['ILdRf',E],['AddI4'],['FStR4',C]]),['var_9C = var_88.Find(5, 2)','var_90 = var_9C + var_9C']);
});

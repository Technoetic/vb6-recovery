// What a declaration says beyond the type: WithEvents, Optional, the parameters
// that fill several slots, and the records behind events and fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import {declarationFor} from '../lib/prototypes.mjs';
import {readPCode,sharedDeclarations} from '../lib/pcode.mjs';
import {decodeNames,engine} from '../lib/engine.mjs';
import {read,rtmi,runtime,session} from './support/pcode.mjs';
import {beside,slotOf} from './support/objects.mjs';

const A=-0x88, B=-0x8C, C=-0x90, D=-0x98, T=-0xA0, V=-0xB0;
const clean=r=>{ assert.deepEqual(r.doc.lines.flatMap(l=>l.issues||[]).filter(k=>k!=='inferred-declaration'),[]);return r; };
const eventId='{11111111-2222-4333-8444-666666666666}';
// Without a record of its parameters a procedure shows only how it uses them.
const heading=(list,offsets,options)=>{
  const signature={kind:'Sub',scope:'Public',params:offsets.map(offset=>({name:'',type:'',byRef:true,optional:false,offset})),returns:'',basis:'frame'};
  const {s,f}=session([...list,['ExitProc']],{...options,signature});
  readPCode({s,cp:'cp1252'},f);
  return declarationFor(f).header.replace(/ '.*/,'');
};

test('a result of eight bytes on the x87 stack starts at ebp-8Ch',()=>{
  const r=clean(read([['LitR8FP',0,0x3FF80000],['FStFPR8',-0x8C],['ExitProcR8']]));
  assert.deepEqual([r.doc.header,...r.text],['Public Function Work() As Double','Work = 1.5']);
});

test('a parameter used through its address is ByRef, any other is ByVal',()=>{
  assert.equal(heading([['ILdI4',0xC],['FStR4',B],['ILdRf',0x10],['FStR4',C]],[0xC,0x10]),'Public Sub Work(arg_C As Long, ByVal arg_10 As Long)');
});

test('everything behind a parameter that may be missing is Optional',()=>{
  // VB accepts no required parameter behind an optional one.
  const list=[['ILdI4',0xC],['FStR4',B],['ILdRfDarg',0x10,T],['ImpAdCallI2',0,4],['BranchF','end'],['LitI4',1],['FStR4',B],'end',['ILdI4',0x14],['FStR4',B]];
  assert.equal(heading(list,[0xC,0x10,0x14],{strings:[runtime('rtcIsMissing')]}),'Public Sub Work(arg_C As Long, Optional arg_10 As Variant, Optional arg_14 As Long)');
});

test('a ByVal Double fills two slots and is one parameter',()=>{
  assert.equal(heading([['FLdFPR8',0xC],['FStFPR8',D],['ILdRf',0x14],['FStR4',B]],[0xC,0x10,0x14]),'Public Sub Work(ByVal arg_C As Double, ByVal arg_14 As Long)');
  // The second slot is used by itself, so it belongs to another parameter.
  assert.equal(heading([['FLdFPR8',0xC],['FStFPR8',D],['ILdRf',0x10],['FStR4',B]],[0xC,0x10]),'Public Sub Work(ByVal arg_C As Double, ByVal arg_10 As Long)');
});

test('module data without any hint of a type says so',()=>{
  const {s,f}=session([['FMemLdRf',8,0x10],['FStR4',A],['ExitProc']]);
  readPCode({s,cp:'cp1252'},f);
  assert.deepEqual(sharedDeclarations(s,0),["Public global_403010 ' type not recorded"]);
});

test('records of one size whose fields disagree get a Type each',()=>{
  // Two records of 16 bytes: the first starts with a Long, the second with text.
  const fill=w=>{
    w.u16(rtmi+0x18,12+2*24);w.u16(rtmi+0x18+6,2);w.u16(0x405202,16);
    [D,D-0x10].forEach((off,k)=>{ const e=rtmi+0x24+24*k;w.u16(e,off&0xFFFF);w.u8(e+2,9,0);w.u32(e+4,0x405200); });
  };
  const locals=second=>{
    const {s,f}=session([['LitI4',7],['FStR4',D],...second,['ExitProc']],{strings:['a'],fill}), {doc}=readPCode({s,cp:'cp1252'},f);
    return [doc.lines.slice(0,2).map(l=>l.text.replace(/ '.*/,'')),sharedDeclarations(s,0).filter(l=>/^ /.test(l))];
  };
  assert.deepEqual(locals([['LitStr',0],['FStStrCopy',D-0x10]]),[['Dim var_98 As Record_1','Dim var_A8 As Record_2'],['    m_0 As Long','    m_0 As String']]);
  assert.deepEqual(locals([['LitI4',8],['FStR4',D-0x10]]),[['Dim var_98 As Record_1','Dim var_A8 As Record_1'],['    m_0 As Long']]);
});

test('a ByRef parameter is one address, whatever its type',()=>{
  // Function Find(What As Variant, ByVal Start As Long) As Long; 20h is ByRef.
  // The 7 waits below the arguments; a call that takes too many slots eats it.
  const find=what=>[['LitI4',7],['FLdRfVar',T],['LitI4',2],...what,['FLdPr',A],['VCallHresult',slotOf(0),0],['ILdRf',T],['AddI4'],['FStR4',B]];
  assert.deepEqual(clean(beside(find([['FLdRfVar',V]]),[{name:'Find',result:true,types:[0x2F,8,8],argBytes:16}]).read()).text,['var_8C = 7 + var_88.Find(var_B0, 2)']);
  assert.deepEqual(clean(beside(find([['LitVarI2',V,5],['PopAdLdVar']]),[{name:'Find',result:true,types:[0xF,8,8],argBytes:28}]).read()).text,['var_8C = 7 + var_88.Find(5, 2)']);
});

test('a member without a prototype shows its result by its last instruction',()=>{
  // Friend Function Total() As Long. FFreeStr has a length of its own in front.
  const code=[['FFreeStr',[-0xA0,-0xA4]],['ExitProcCbHresult',0xC,4]];
  assert.deepEqual(clean(beside([['FLdRfVar',T],['FLdPr',A],['VCallHresult',slotOf(0),0],['ILdRf',T],['FStR4',B]],[{name:'Total',argBytes:8,code}]).read()).text,['var_8C = var_88.Total']);
});

// A UserControl that raises its first event. The form behind it handles
// Dial1_GotFocus in slot 0 and the event of the given name in slot 9.
const raised=(name,cp)=>{
  const table=0x407000, events=0x407100, more=w=>{
    w.u32(0x405000+0xC,events);w.u16(events+0x12,1);w.u32(events+0x24,events+0x80);w.u32(events+0x80,events+0x90);
    w.u16(events+0x92,0xFFFF);w.u32(events+0x9C,1);
    w.u32(0x405600+0x14,events+0x40);w.u32(0x405600+0x18,1);w.u32(events+0x40,events+0x50);
    w.u32(table+0x28,0x406400);w.u32(table+0x28+4*9,0x406410);
  };
  const names=['Dial1_GotFocus','Dial1_'+name], own=beside([['RaiseEvent',1,0]],names.map(name=>({name,types:[],argBytes:4})),{kind:'Form',more}), {project,img}=own.s;
  Object.assign(project.objects[0],{kind:'UserControl',optInfoVA:0x405600,modulePublicVA:0});
  project.objects[1].controls=[{name:'Dial1',eventGuid:eventId,eventTableVA:table,eventCount:10,fieldOffset:0}];
  const other=img.guid;
  img.guid=va=>va===events+0x50 ? eventId : other(va);
  if (cp) decodeNames(own.s,cp);
  return own.read().marks;
};
test('the events of a UserControl follow the nine of its container',()=>{
  assert.deepEqual(raised('Turned'),[['RaiseEvent Turned']]);
});

test('an event name taken from its handler is read in the code page of the file',()=>{
  assert.deepEqual(raised(engine().codec.encode('회전','cp949').toString('latin1'),'cp949'),[['RaiseEvent 회전']]);
});

for (const inherited of [0,0x1B7]) test('a variable that receives events is declared WithEvents behind '+inherited+' inherited members',()=>{
  // Its accessor adds the place of the variable to Me and jumps to GetMemEvent.
  const accessor=0x407000, more=w=>{ w.u32(0x406304,accessor);w.u32(accessor,0x04244481,0x38);w.u8(accessor+8,0xB9);w.u32(accessor+9,accessor+0x20);w.u16(accessor+0x20,0x25FF);w.u32(accessor+0x22,accessor+0x40);
    w.u16(0x406068,2,inherited);w.u32(0x406054,accessor+0x60);w.u32(0x406058,1);w.u32(accessor+0x60,accessor+0x70); };
  const own=beside([],[{name:'Run',types:[],argBytes:4}],{more}), {project,img}=own.s, table=project.objects[1];
  img.importsByIat.set(accessor+0x40,{dll:'MSVBVM60.DLL',name:'GetMemEvent'});
  const other=img.guid;
  img.guid=va=>va===accessor+0x70 ? eventId : other(va);
  table.controls=[{name:'m_Source',eventGuid:eventId,fieldOffset:0x3C,events:[]}];
  assert.deepEqual(sharedDeclarations(own.s,1),['Private WithEvents m_Source As Table']);
});

test('the default instance of a form may lie right behind the data of a module',()=>{
  // The data of the module takes 40h bytes; the cell of the form comes next.
  const own=beside([['ImpAdLdPr',1],['VCallHresult',slotOf(0),9]],[{name:'Reload',types:[],argBytes:4}],{kind:'Form',strings:[{va:0x403040}],more:w=>w.u32(0x40601C,0x403038)});
  assert.deepEqual(own.read().text,['global_403040.Reload']);
});

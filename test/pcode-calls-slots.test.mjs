// Which slot of a call is what: hidden arguments, the address of the result, the
// object, copies in parentheses, values of eight bytes. Then the marks of a call
// and the choice between Let and Set.
import test from 'node:test';
import assert from 'node:assert/strict';
import {callsFor} from '../lib/pcode-calls.mjs';
import {engine} from '../lib/engine.mjs';
import {readPCode} from '../lib/pcode.mjs';
import {assemble,data,pool,read,rtmi,runtime,session} from './support/pcode.mjs';
import {beside,slotOf} from './support/objects.mjs';

const A=-0x88, B=-0x8C, C=-0x90, D=-0x98, E=-0x9C, T=-0xA0, V=-0xB0, W=-0xC0, X=-0xD0, Y=-0xE0;
const clean=r=>{ assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);assert.deepEqual(r.doc.errors,[]);return r.text; };
const text=(list,options)=>clean(read([...list,['ExitProc']],options));
const marks=doc=>doc.lines.filter(l=>l.kind!=='decl').map(l=>[l.text,...l.issues||[]]);
// A second procedure in the same module or in a class, called through its entry stub.
const other=0x402900, stub={va:0x402780,bytes:[0xBA,0,0x48,0x40,0]};
function calling(list, code, {kind='Module',signature,argBytes=4,strings=[]}={}) {
  const bytes=assemble(code), {s,f}=session([...list,['ExitProc']],{strings:[{...stub},...strings],fill:w=>w.u8(other,...bytes)});
  const obj=kind==='Module' ? 0 : s.project.objects.push({...s.project.objects[0],index:1,name:'Thing',kind,infoVA:0x405200,modulePublicVA:0,publicBytesVA:0})-1;
  s.pcode.set(other,{va:other,size:bytes.length,rtmi:0x404800,argBytes,constPool:pool,obj,name:'Other',kind:'method'});
  s.an.funcByVA.set(other,{va:other,name:'Other',kind:'method',obj,signature});
  const {doc}=readPCode({s,cp:'cp1252'},f);
  return {doc,marks:marks(doc),text:doc.lines.filter(l=>l.kind!=='decl').map(l=>l.text),decl:doc.lines.filter(l=>l.kind==='decl').map(l=>l.text)};
}
const given=(params,more={})=>({kind:'Function',scope:'Public',params,returns:'',basis:'type-record',...more});
const byRef=(name,offset,type='Long')=>({name,type,byRef:true,offset}), byVal=(name,offset,type='Long')=>({name,type,byRef:false,offset});

test('the address of a Variant result comes in front of the arguments',()=>{
  // ExitProcCb: the caller passes the address as a hidden first argument.
  const r=calling([['LitI4',7],['FLdRfVar',V],['ImpAdCallFPR4',0,8],['FLdRfVar',V],['FStVar',X],['FFree1Var',V]],[['LitVarI2',W,1],['FStVar',-0x94],['ExitProcCb',16]],{signature:given([byVal('n',0x10)],{returns:'Variant'})});
  assert.deepEqual(r.text,['var_D0 = Other(7)']);
});

test('the address of the result of a class member comes behind the arguments',()=>{
  // ExitProcCbHresult: the object first, the address last.
  const code=[['LitI4',1],['FStR4',A],['ExitProcCbHresult',0x10,4]];
  const r=calling([['FLdRfVar',T],['LitI4',7],['ILdRf',A],['ImpAdCallHresult',0,12],['ILdRf',T],['FStR4',B]],code,{kind:'Class',signature:given([byVal('n',0xC)],{returns:'Long'}),argBytes:12});
  assert.deepEqual(r.text,['var_8C = var_88.Other(7)']);
});

test('a copy whose address goes to a procedure stands in parentheses',()=>{
  const code=[['ExitProc']], sub=given([byRef('n',8)],{kind:'Sub'}), copy=[['ILdRf',A],['PopTmpLdAdStr',T],['ImpAdCallHresult',0,4]];
  assert.deepEqual(calling(copy,code,{signature:sub}).text,['Other (var_88)']);
  assert.deepEqual(calling([['FLdRfVar',A],['ImpAdCallHresult',0,4]],code,{signature:sub}).text,['Other var_88']);
  // An expression is a copy anyway.
  assert.deepEqual(calling([['ILdRf',A],['LitI4',1],['AddI4'],['PopTmpLdAdStr',T],['ImpAdCallHresult',0,4]],code,{signature:sub}).text,['Other var_88 + 1']);
});

test('a missing optional argument leaves no comma behind',()=>{
  const params=[byVal('n',8),{name:'more',type:'Variant',byRef:true,optional:true,offset:0xC}];
  const call=last=>calling([last,['LitI4',5],['ImpAdCallHresult',0,8]],[['ExitProc']],{signature:given(params,{kind:'Sub'})}).text;
  assert.deepEqual(call(['LitVar_Missing',V]),['Other 5']);
  assert.deepEqual(call(['LitVarI2',V,3]),['Other 5, 3']);
});

test('a Variant argument is only left out when type and value are the default',()=>{
  const params=[byVal('n',8),{name:'more',type:'Variant',byRef:true,optional:true,offset:0xC,default:'7'}];
  const call=last=>calling([last,['LitI4',5],['ImpAdCallHresult',0,8]],[['ExitProc']],{signature:given(params,{kind:'Sub'})}).text;
  assert.deepEqual(call(['LitVarI2',V,7]),['Other 5']);
  assert.deepEqual(call(['LitVarI4',V,7]),['Other 5, 7&']);
  assert.deepEqual(call(['LitVarI2',V,8]),['Other 5, 8']);
});

test('Set stores a reference in a Variant, in an element and in a property',()=>{
  assert.deepEqual(text([['ILdRf',A],['FLdRfVar',V],['SetVarVar']]),['Set var_B0 = var_88']);
  // base, value and indexes: the address of the array comes off first
  const at=mn=>text([['LitVarI2',X,2],['PopAdLdVar'],['FLdRfVar',W],['PopAdLdVar'],['FLdRfVar',V],[mn,1]]);
  assert.deepEqual(at('VarIndexStAd'),['Set var_B0(2) = var_C0']);
  assert.deepEqual(at('VarIndexSt'),['var_B0(2) = var_C0']);
});

test('Debug.Assert keeps its verb',()=>{
  assert.deepEqual(text([['ILdRf',A],['LitI4',1],['EqI4'],['Assert']]),['Debug.Assert var_88 = 1']);
});

test('a property that takes an object is assigned with Set',()=>{
  // Property Set Link(ByVal o As Object) beside Property Let Link(ByVal n As Long).
  const members=[{name:'Link',kind:3,types:[0x1b],argBytes:8},{name:'Link',kind:2,types:[8],argBytes:8}];
  const {text}=beside([['ILdRf',B],['FLdPr',A],['VCallHresult',slotOf(0),0],['LitI4',4],['FLdPr',A],['VCallHresult',slotOf(1),0]],members).read();
  assert.deepEqual(text,['Set var_88.Link = var_8C','var_88.Link = 4']);
});

test('a result that nobody reads stands where its call was, also when its place is used again',()=>{
  // The address of the place goes to the second call, so the later read belongs to that one.
  const total=[['FLdRfVar',T],['FLdPr',A],['VCallHresult',slotOf(0),0]], y=[['LitI4',1],['FStR4',C]], code=[['ExitProcCbHresult',0xC,4]];
  const {text}=beside([...total,...y,...total,['ILdRf',T],['FStR4',B]],[{name:'Total',argBytes:8,code}]).read();
  assert.deepEqual(text,['var_88.Total','var_90 = 1','var_8C = var_88.Total']);
});

test('what a call without a record gave stays marked in the variable',()=>{
  const r=read([['FLdRfVar',T],['FLdPr',A],['VCallHresult',0x20,0],['ILdRf',T],['FStR4',B],['ILdRf',B],['FStR4',C],['ExitProc']]);
  assert.deepEqual(marks(r.doc),[['var_8C = var_88.Method_20','dispatch'],['var_90 = var_8C','dispatch']]);
});

test('a Long that a Declare returns is compared with zero',()=>{
  const {s,f}=session([['ImpAdCallI4',0,0],['BranchF','end'],['LitI4',1],['FStR4',B],'end',['ImpAdCallI4',0,0],['BranchT','more'],['LitI4',2],['FStR4',B],'more',['ExitProc']],{strings:[{va:0x402700}]});
  s.an.declareStubs.set(0x402700,{func:'Ready',lib:'kernel32'});
  assert.match(marks(readPCode({s,cp:'cp1252'},f).doc)[3][0],/^If Ready(?:\(\))? = 0 Then$/);
});

test('a Byte, a Double and a negative constant keep their value',()=>{
  // Only the low byte of the operand belongs to the Byte.
  assert.deepEqual(text([['LitVarUI1',V,0xFFC8],['FStVar',W],['LitVarR8',V,0,0x401C0000],['CI4Var'],['FStR4',B]]),['var_C0 = CByte(200)','var_8C = 7#']);
  const from=list=>text([['LitI4',0],['LitI4',-1],...list,['LitStr',1],['LitStr',1],['LitStr',1],['ImpAdCallI4',0,24],['FStStr',B]],{strings:[runtime('rtcReplace'),'a']});
  assert.deepEqual([...from([['LitI4',1],['UMiI4']]),...from([['LitI4',1]])],['var_8C = Replace("a", "a", "a", -1)','var_8C = Replace("a", "a", "a")']);
});

test('Mid without a length has the largest one',()=>{
  const mid=n=>text([['FLdRfVar',B],['LitI4',2],['LitI4',n],['LitStr',0],['MidStr',0]],{strings:['x']});
  assert.deepEqual([...mid(0x7FFFFFFF),...mid(3)],['Mid(var_8C, 2) = "x"','Mid(var_8C, 2, 3) = "x"']);
});

test('Print shows a date and a Boolean as such',()=>{
  const print=(kind,bytes,...push)=>text([...push,['LitI2_Byte',1],['PrintFile',0,bytes]],{strings:[{va:0x402700,bytes:[1,0,0x80|kind]}]});
  assert.deepEqual([...print(7,16,['LitCy',0,0x40E1D600]),...print(5,16,['LitCy',0,0x40E1D600]),...print(11,12,['LitI2',-1]),...print(11,12,['LitI2',0]),...print(2,12,['LitI2',-1])],
    ['Print #1, #1/3/2000#','Print #1, 36528','Print #1, True','Print #1, False','Print #1, -1']);
});

test('every number of a type stands for one type and its slots',()=>{
  const at=0x405000, types={3:['Boolean',1],5:['Byte',1],6:['Integer',1],8:['Long',1],0xa:['Single',1],0xb:['Double',2],0xc:['Date',2],0xd:['Currency',2],0xe:['Decimal',4],0xf:['Variant',4],0x10:['String',1],0x1a:['Long',1],0x1b:['Object',1]};
  for (const [code,[name,slots]] of Object.entries(types)) {
    // 20h by reference, 80h optional: the address takes one slot.
    const {s}=session([['ExitProc']],{fill:w=>w.u8(at,+code,+code|0x20,+code|0x80)}), c=callsFor(s,'cp1252'), t=k=>{ const {name,slots,byRef,optional}=c.typeAt(at+k);return [name,slots,byRef,optional]; };
    assert.deepEqual([t(0),t(1),t(2)],[[name,slots,false,false],[name,1,true,false],[name,slots,false,true]],code);
  }
});

test('an interface slot that Let and Set share stands for Set',()=>{
  // The Picture property of a picture box and the pointer of a label.
  const {s}=session([['ExitProc']]), c=callsFor(s,'cp1252'), by=engine().INTERFACES_BY_NAME;
  assert.deepEqual([[by._PictureBox,0x64],[by._Label,0x164]].map(([i,at])=>{ const m=c.member({kind:'interface',guid:i.guid,name:i.name},at);return [m.name,m.kind]; }),[['Picture','set'],['MouseIcon','set']]);
});

test('a public variable of eight bytes takes two slots',()=>{
  // The accessor adds the offset of the variable and jumps to the runtime.
  const at=0x405400, more=w=>{ w.u32(0x406300,at);w.u32(at,0x04244481,0x34);w.u8(at+8,0xB9);w.u32(at+9,0x402700); };
  const {marks}=beside([['LitCy',15000,0],['FLdPr',A],['VCallHresult',slotOf(0),0],['LitI4',7],['FStR4',B]],[{name:'Total',argBytes:4}],{strings:[runtime('PutMem8')],more}).read();
  assert.deepEqual(marks,[['var_88.field_34 = 1.5@'],['var_8C = 7']]);
});

test('a record that disagrees with the size of the arguments is reported',()=>{
  const of=argBytes=>{ const {s}=beside([],[{name:'Cell',types:[8],argBytes}]), c=callsFor(s,'cp1252');c.member({kind:'object',index:1},slotOf(0));return c.warnings; };
  assert.deepEqual(of(8),[]);
  assert.deepEqual(of(16),[{va:0x406800,reason:'argument-size',declared:1,recorded:3}]);
});

test('static variables of a module are told apart from its public ones',()=>{
  const {s}=session([['ExitProc']],{strings:[{va:data+8},{va:data+0x104}],fill:w=>w.u16(0x405202,0x20)});
  Object.assign(s.project.objects[0],{moduleStaticVA:data+0x100,staticBytesVA:0x405200});
  const c=callsFor(s,'cp1252'), at=k=>c.pool({constPool:pool},k);
  assert.deepEqual([at(0),at(1)],[{kind:'global',va:data+8,module:0},{kind:'global',va:data+0x104,module:0,static:true}]);
});

test('an entry behind another instruction than xor eax,eax is no entry',()=>{
  const kind=first=>{ const {s}=session([['ExitProc']],{strings:[{va:0x402700,bytes:[...first,0xBA,0,0x40,0x40,0]}]});return callsFor(s,'cp1252').pool({constPool:pool},0).kind; };
  assert.equal(rtmi,0x404000);
  assert.equal(kind([0x33,0xC0]),'procedure');
  // mov eax,0; cmp ax,..; xor eax,eax: the longer entry checks an address first.
  assert.equal(kind([0xB8,0,0,0,0,0x66,0x3D,0x33,0xC0]),'procedure');
  assert.notEqual(kind([0xB9,0,0,0,0,0x66,0x3D,0x33,0xC0]),'procedure');
  assert.notEqual(kind([0xB8,0,0,0,0,0x66,0x3D,0x33,0xC9]),'procedure');
  assert.notEqual(kind([0x55,0x8B]),'procedure');
});

test('the record of a control names it, and the form data only what has no record',()=>{
  const {s}=session([['ExitProc']],{fill:w=>w.u16(0x40602A,0x1B7)}), box=(name,cId)=>({name,className:'VB.TextBox',cId});
  s.project.objects.push({...s.project.objects[0],index:1,name:'Panel',kind:'Form',infoVA:0x405200,optInfoVA:0x406000,modulePublicVA:0,publicBytesVA:0,
    controls:[{name:'Command1',ctlIndex:1,className:'CommandButton'}]});
  s.forms.set(1,{controls:[{name:'Panel',className:'VB.Form'},box('Text1',1),box('Text2',2)]});
  const c=callsFor(s,'cp1252'), first=0x1C+4*0x1B7-0x400;
  assert.deepEqual([4,8].map(k=>{ const m=c.member({kind:'object',index:1},first+k);return [m.name,m.returns.className]; }),[['Command1','VB.CommandButton'],['Text2','VB.TextBox']]);
});

test('a default in front of a missing argument was left out as well',()=>{
  const params=[byVal('n',8),{...byVal('size',0xC),optional:true,default:'3'},{name:'more',type:'Variant',byRef:true,optional:true,offset:0x10}];
  const call=size=>calling([['LitVar_Missing',V],['LitI4',size],['LitI4',5],['ImpAdCallHresult',0,12]],[['ExitProc']],{signature:given(params,{kind:'Sub'})}).text;
  assert.deepEqual([...call(3),...call(4)],['Other 5','Other 5, 4']);
});

test('what a guessed signature returns is no proof for the variable',()=>{
  // Two bytes hold an Integer or a Boolean.
  const type=basis=>calling([['ImpAdCallI2',0,0],['FStI2',B]],[['LitI2',5],['FStI2',-0x86],['ExitProcI2']],{signature:given([],{returns:'Integer',basis})}).decl;
  assert.deepEqual([type('type-record'),type('frame')],[['Dim var_8C As Integer'],["Dim var_8C As Integer ' or Boolean"]]);
});

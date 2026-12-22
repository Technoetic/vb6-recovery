// What the operands of a call refer to: entries of the constant pool, the
// accessors of public variables, prototypes, controls and published interfaces.
// Each table holds the bytes the compiler writes and what they stand for.
import test from 'node:test';
import assert from 'node:assert/strict';
import {callsFor} from '../lib/pcode-calls.mjs';
import {engine} from '../lib/engine.mjs';
import {builtins} from '../lib/pcode-names.mjs';
import {data,pool,session} from './support/pcode.mjs';
import {beside,slotOf} from './support/objects.mjs';

const hex=(v,n)=>v.toString(16).toUpperCase().padStart(n,'0'), at=0x402700, proc={constPool:pool};
// The memory of the test keeps identifiers as the file does.
const identifiers=s=>{ const {img}=s;img.guid=va=>{ const b=img.bytes(va+8,8), t=[...b].map(x=>hex(x,2)).join('');return `{${hex(img.u32(va),8)}-${hex(img.u16(va+4),4)}-${hex(img.u16(va+6),4)}-${t.slice(0,4)}-${t.slice(4)}}`; };return s; };
const guid=(w,va,g)=>{ const [a,b,c,d,e]=g.slice(1,-1).split('-');w.u32(va,parseInt(a,16));w.u16(va+4,parseInt(b,16),parseInt(c,16));w.u8(va+8,...(d+e).match(/../g).map(x=>parseInt(x,16))); };
const entry=(bytes,role,change)=>{ const {s}=session([['ExitProc']],{strings:[{va:at,bytes}]});change?.(s);return callsFor(identifiers(s),'cp1252').pool(proc,0,role); };

test('a name is only read as text when it has no control characters, and a sign in it becomes _',()=>{
  const name=(...c)=>entry([...c.flatMap(x=>[x,0]),0,0],'name');
  assert.deepEqual(name(65,66),{kind:'string',text:'AB'});
  assert.deepEqual(name(32,65),{kind:'string',text:'n_A'});
  assert.deepEqual(name(95,65),{kind:'string',text:'[_A]'});
  assert.deepEqual(name(65,31).kind,'unknown');
  assert.deepEqual(name(),{kind:'string',text:''});
});

test('sixteen bytes are an identifier when version and variant say so',()=>{
  const of=(version,variant)=>entry([1,0x10,0,0x80,0x34,0x12,0x78,version<<4|2,variant<<5|1,2,3,4,5,6,7,8]).kind;
  for (const version of [1,2,3,4,5]) for (const variant of [4,5]) assert.equal(of(version,variant),'guid',version+' '+variant);
  for (const [version,variant] of [[0,4],[6,4],[4,3],[4,6]]) assert.notEqual(of(version,variant),'guid',version+' '+variant);
});

test('the stub of a Declare is found by its three instructions',()=>{
  // mov eax,[..]; or eax,eax; jz; push the record; the record names library and function.
  const stub=[0xA1,0,0,0,0,0x0B,0xC0,0x74,2,0xFF,0xE0,0x68,0,0x60,0x40,0], known=s=>s.project.declares.push({entryVA:0x406000,func:'Beep',lib:'kernel32'});
  assert.deepEqual(entry(stub,undefined,known),{kind:'declare',name:'Beep',lib:'kernel32'});
  for (const k of [0,5,11]) { const other=[...stub];other[k]^=1;assert.notEqual(entry(other,undefined,known).kind,'declare',String(k)); }
  assert.notEqual(entry(stub,undefined,s=>s.project.declares.push({entryVA:0x406004,func:'Beep',lib:'kernel32'})).kind,'declare');
});

test('an address in the data of a module is a variable up to the end of that data',()=>{
  const {s}=session([['ExitProc']],{strings:[data,data+0x3F,data+0x40,data+0x100,data+0x10F,data+0x110].map(va=>({va})),fill:w=>w.u16(0x405202,0x10)});
  Object.assign(s.project.objects[0],{moduleStaticVA:data+0x100,staticBytesVA:0x405200});
  const c=callsFor(s,'cp1252');
  assert.deepEqual([0,1,2,3,4,5].map(k=>{ const g=c.pool(proc,k);return [g.kind,g.module,g.static]; }),[['global',0,undefined],['global',0,undefined],['global',undefined,undefined],['global',0,true],['global',0,true],['global',undefined,undefined]]);
  assert.deepEqual(c.pool(proc,6),{kind:'unknown',va:0});
  assert.equal(c.pool(null,0).kind,'unknown');
});

test('New names a class of the project or of a library',()=>{
  const collection='{A4C4671C-499F-101B-BB78-00AA00383CBB}', face='{A4C46780-499F-101B-BB78-00AA00383CBB}';
  const of=flags=>{ const {s}=session([['ExitProc']],{strings:[{va:at}],fill:w=>{ w.u32(at,flags,at+0x20,at+0x40);guid(w,at+0x20,collection);guid(w,at+0x40,face); }});return callsFor(identifiers(s),'cp1252').pool(proc,0); };
  for (const flags of [0,2]) assert.deepEqual([of(flags).kind,of(flags).type.name],['class','Collection'],String(flags));
  for (const flags of [1,3,4]) assert.notEqual(of(flags).kind,'class',String(flags));
});

// The accessors of one public variable. Two forms add its place to Me and jump
// to the runtime function, which says what is moved and how wide it is.
const accessor=(name,form=0)=>{
  const own=beside([],[{name:'Total',argBytes:4}],{strings:[{va:0x402700,runtime:name}],more:w=>{
    const stub=0x405400;w.u32(0x406300,stub);
    if (!form) { w.u32(stub,0x04244481,0x34);w.u8(stub+8,0xB9);w.u32(stub+9,0x402700); }
    else { w.u32(stub,0x24048158,0x34);w.u8(stub+18,0x50,form===1?0xB9:0xB8);w.u32(stub+20,0x402700); }
  }});
  return callsFor(own.s,'cp1252').member({kind:'object',index:1},slotOf(0));
};
test('the runtime function behind an accessor says kind, type and width',()=>{
  for (const [suffix,type,slots] of [['1','Byte',1],['2','',1],['4','',1],['8','',2],['Str','String',1],['Var','Variant',1],['Obj','Object',1],['NewObj','Object',1],['Event','Object',1]]) {
    const get=accessor('GetMem'+suffix), put=accessor('PutMem'+suffix), set=accessor('SetMem'+suffix);
    assert.deepEqual([get.kind,get.returnType,get.hasResult,get.slots,get.params],['get',type,true,1,[]],suffix);
    assert.deepEqual([put.kind,put.returnType,put.hasResult,put.slots,put.params],['let','',false,slots,[{name:'Value',type,byRef:false,optional:false,slots}]],suffix);
    assert.equal(set.kind,'set');
    assert.deepEqual([get.events,get.asNew,get.variable,get.public,get.field,get.name],[suffix==='Event',suffix==='NewObj',true,false,0x34,'field_34'],suffix);
  }
  // The longer form pushes the address back before it loads the function.
  assert.deepEqual([accessor('GetMem4',1).name,accessor('GetMem4',2)],['field_34',null]);
  assert.equal(accessor('rtcBeep'),null);
});

test('a prototype gives kind, parameters, result and slots',()=>{
  const face=(types,kind,result,argBytes)=>{ const own=beside([],[{name:'Cell',types,kind,result,argBytes}]), c=callsFor(own.s,'cp1252');return {c,m:c.member({kind:'object',index:1},slotOf(0))}; };
  for (const [k,kind] of ['method','get','let','set'].entries()) assert.equal(face([8],k,false,8).m.kind,kind);
  const {c,m}=face([0x28,0xB,0x90,0xF],0,true,24);
  assert.deepEqual(m.params.map(p=>[p.type,p.byRef,p.optional,p.slots]),[['Long',true,false,1],['Double',false,false,2],['String',false,true,1]]);
  assert.deepEqual([m.returnType,m.returns,m.hasResult,m.slots,m.memid,m.name],['Variant',null,true,5,1,'Cell']);
  assert.deepEqual(c.warnings,[]);
  assert.deepEqual([face([],0,false,4).m.slots,face([],0,false,4).m.hasResult,face([],0,false,4).m.returnType],[0,false,'']);
  assert.equal(c.member({kind:'object',index:1},slotOf(1)),null);
});

test('a member without a prototype is read from its exit instruction',()=>{
  const of=(argBytes,...code)=>{ const own=beside([],[{name:'Cell',argBytes,code}]), m=callsFor(own.s,'cp1252').member({kind:'object',index:1},slotOf(0));return [m.kind,m.params,m.hasResult,m.resultBytes,m.slots]; };
  assert.deepEqual(of(4,['ExitProcHresult']),['method',null,false,0,0]);
  for (const size of [1,2,4,8,16]) assert.deepEqual(of(12,['LitI4',1],['FStR4',-0x88],['ExitProcCbHresult',0xC,size]),['method',null,true,size,2]);
  assert.deepEqual(of(8,['ExitProcI2']),['method',null,true,0,1]);
  assert.deepEqual(of(8,['ExitProc']),['method',null,false,0,1]);
  // The last exit counts, behind an instruction with a length of its own.
  assert.deepEqual(of(8,['ExitProcHresult'],['FFreeStr',[-0xA0,-0xA4]],['ExitProcCbHresult',8,4]),['method',null,true,4,1]);
});

test('an array or a class in a type list has a pointer behind it',()=>{
  const type=(codes,more)=>{ const {s}=session([['ExitProc']],{fill:w=>{ w.u8(0x405400,...codes);more?.(w); }});return callsFor(identifiers(s),'cp1252').typeAt(0x405400); };
  assert.deepEqual([type([8]).next-0x405400,type([0x48]).next-0x405400,type([0x5D]).next-0x405400,type([0x1D]).next-0x405400],[1,4,8,8]);
  assert.deepEqual([type([0x48]).name,type([0x48]).array,type([0x48]).slots,type([0x6F]).byRef],['Long()',true,1,true]);
  // 13h: a class of the project by its record; 1Dh: an interface by its identifier.
  assert.deepEqual([type([0x13,0,0,0,0,0x50,0x40,0]).name,type([0x13,0,0,0,0,0x50,0x40,0]).type],['Main',{kind:'object',index:0}]);
  assert.deepEqual([type([0x13,0,0,0,4,0x50,0x40,0]).name,type([0x13,0,0,0,4,0x50,0x40,0]).type],['Object',null]);
  const face=type([0x1D,0,0,0,0,0x56,0x40,0],w=>{ w.u32(0x405604,0x405620);guid(w,0x405620,'{A4C46780-499F-101B-BB78-00AA00383CBB}'); });
  assert.equal(face.name,'Collection');
  assert.deepEqual([[0x14,true,''],[0x11,true,''],[0x1C,false,'Object'],[8,false,'Long']].map(([code])=>{ const t=type([code]);return [code,t.record,t.name]; }),[[0x14,true,''],[0x11,true,''],[0x1C,false,'Object'],[8,false,'Long']]);
});

const panel=(controls,form,inherited=0x1B7)=>{
  const {s}=session([['ExitProc']],{fill:w=>w.u16(0x40602A,inherited)});
  s.project.objects.push({...s.project.objects[0],index:1,name:'Panel',kind:'Form',infoVA:0x405200,optInfoVA:0x406000,modulePublicVA:0,publicBytesVA:0,controls});
  s.forms.set(1,{controls:[{name:'Panel',className:'VB.Form',cId:9},...form]});
  const c=callsFor(s,'cp1252'), get=id=>c.member({kind:'object',index:1},0x1C+4*inherited-0x400+4*id);
  return {c,get,name:id=>get(id)?.name};
};
test('controls have the numbers 1 to 255 behind the members of the form',()=>{
  const box=(name,ctlIndex,more)=>({name,ctlIndex,className:'TextBox',...more}), {name,get,c}=panel([box('Zero',0),box('First',1),box('Last',255),box('Big',256),box('Self',0xFFFF)],[{name:'Later',className:'VB.Label',cId:2},{name:'Later',className:'VB.Label',cId:3},{name:'Many',className:'VB.Label',cId:4,index:0}]);
  assert.deepEqual([0,1,255,256].map(name),[undefined,'First','Last',undefined]);
  assert.deepEqual([name(2),name(3),name(4),name(9)],['Later','Later','Many',undefined]);
  // Two parts of one name or an index make an array.
  assert.deepEqual([1,2,4].map(id=>!!get(id).returns.array),[false,true,true]);
  assert.deepEqual([c.typeName(get(1).returns),c.typeName(get(2).returns)],['TextBox','Object']);
  assert.deepEqual([get(1).direct,get(1).slots,get(1).kind,get(1).hasResult],[true,0,'get',true]);
  // The smallest form has seven members and 256 places for controls.
  assert.equal(panel([box('First',1)],[],263).name(1),'First');
  assert.equal(panel([box('First',1)],[],262).name(1),undefined);
});

test('an element of an array whose parts have different classes has no class',()=>{
  const item=[...builtins.ControlArray.vtable].find(([,m])=>m.name==='Item')[0], alignment=0xE8;
  const of=(...classes)=>{
    const {c,get}=panel([{name:'Box',ctlIndex:1,className:'TextBox'}],classes.map((className,index)=>({name:'Box',className,cId:1,index}))), one=c.member(get(1).returns,item);
    return [one.returnType,c.member(one.returns,alignment)?.name];
  };
  assert.deepEqual(of('VB.Label','VB.Label'),['Label','Alignment']);
  assert.deepEqual(of('VB.Label','VB.TextBox'),['Object',undefined]);
});

test('an object that is given to a published member is passed by value, a pointer to a value by reference',()=>{
  const e=engine(), {s}=session([['ExitProc']]), c=callsFor(s,'cp1252');
  const params=(name,member)=>{ const i=e.INTERFACES_BY_NAME[name];for (const [offset,list] of i.byOffset) if (list.some(m=>m.name===member)) return c.member({kind:'interface',guid:i.guid,name:i.name},offset).params.map(p=>[p.name,p.byRef]); };
  assert.deepEqual(params('DBGridEvents','UnboundReadData'),[['RowBuf',false],['StartLocation',true],['ReadPriorRows',false]]);
});

test('published interfaces give a member by its place, with and without a library',()=>{
  const e=engine(), {s}=session([['ExitProc']]), c=callsFor(s,'cp1252'), face=name=>e.INTERFACES_BY_NAME[name], of=(name,member)=>{
    const i=face(name);for (const [offset,list] of i.byOffset) if (list.some(m=>m.name===member)) return c.member({kind:'interface',guid:i.guid,name:i.name},offset); };
  const left=of('_TextBox','Left');
  assert.deepEqual([left.returnType,left.returns],['Single',null]);
  assert.equal(of('_PictureBox','Picture').returns.guid,'{7BF80981-BF32-101A-8BBB-00AA00300CAB}');
  assert.equal(c.typeName({kind:'control',className:'VB.TextBox'}),'TextBox');
  assert.equal(c.typeName({kind:'control',className:'VB.TextBox',array:true}),'Object');
  assert.deepEqual([c.typeName({kind:'builtin',name:'ControlArray'}),c.typeName({kind:'builtin',name:'VBGlobal'}),c.typeName({kind:'builtin',name:'App'}),c.typeName(null),c.typeName({kind:'module',index:0})],['Object','','App','','']);
  assert.equal(c.typeName({kind:'interface',guid:'{0}',name:'_Gauge'}),'Gauge');
  assert.equal(c.typeName({kind:'interface',guid:'{0}',name:'_gauge'}),'_gauge');
});

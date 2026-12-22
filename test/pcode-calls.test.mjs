import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {callsFor} from '../lib/pcode-calls.mjs';
import {runtimeFunction} from '../lib/pcode-names.mjs';

const base=0x400000;
const dataSection=0x408000;
const hex=(v,n)=>v.toString(16).toUpperCase().padStart(n,'0');

// A small session: memory that the test fills in, and only the fields callsFor reads.
function session() {
  const mem=Buffer.alloc(0x10000), at=va=>va-base, imports=new Map();
  const img={
    imageBase:base,sizeOfImage:mem.length,importsByIat:imports,
    sections:[{va:base,vsize:0x8000,characteristics:0x60000020},{va:dataSection,vsize:0x8000,characteristics:0xc0000040}],
    isMapped:va=>va>=base && va<base+mem.length,
    u8:va=>mem.readUInt8(at(va)),u16:va=>mem.readUInt16LE(at(va)),u32:va=>mem.readUInt32LE(at(va)),
    guid:va=>{ const o=at(va), tail=mem.subarray(o+8,o+16).toString('hex').toUpperCase();
      return `{${hex(mem.readUInt32LE(o),8)}-${hex(mem.readUInt16LE(o+4),4)}-${hex(mem.readUInt16LE(o+6),4)}-${tail.slice(0,4)}-${tail.slice(4)}}`; },
    cstr:(va,n=260)=>{ const o=at(va), end=mem.indexOf(0,o); return end<0||end-o>n?null:mem.toString('latin1',o,end); },
    cwstr:va=>{ let t=''; for (let o=at(va);mem.readUInt16LE(o);o+=2) t+=String.fromCharCode(mem.readUInt16LE(o)); return t; },
    bytes:(va,n)=>mem.subarray(at(va),at(va)+n),
  };
  img.slice=img.bytes;
  const put={
    u8:(va,...v)=>v.forEach((x,k)=>mem.writeUInt8(x,at(va)+k)),
    u16:(va,v)=>mem.writeUInt16LE(v,at(va)),
    u32:(va,...v)=>v.forEach((x,k)=>mem.writeUInt32LE(x>>>0,at(va)+4*k)),
    text:(va,t)=>mem.write(t+'\0',at(va),'latin1'),
    bstr:(va,t)=>{ mem.writeUInt32LE(2*t.length,at(va)-4); mem.write(t+'\0',at(va),'utf16le'); },
    guid:(va,g)=>{ const [a,b,c,d,f]=g.slice(1,-1).split('-'); put.u32(va,parseInt(a,16)); put.u16(va+4,parseInt(b,16)); put.u16(va+6,parseInt(c,16));
      Buffer.from(d+f,'hex').copy(mem,at(va)+8); },
  };
  const s={img,project:{projectName:'Demo',objects:[],components:[],declares:[]},forms:new Map(),pcode:new Map(),
    an:{funcByVA:new Map(),declareStubs:new Map()}};
  return {s,put,imports};
}

const classId='{11111111-2222-4333-8444-555555555555}';
const eventId='{11111111-2222-4333-8444-666666666666}';

// Object 0 is a module. Object 1 is a class with Property Get/Let Rate, a private
// procedure, the public variable Total and one event. Object 2 is a form.
function project() {
  const {s,put,imports}=session();
  const object=(index,name,kind,infoVA,optInfoVA)=>({index,name,kind,infoVA,optInfoVA,controls:[],methodNames:[],pcodeMethodCount:0,pcodeMethodsVA:0,modulePublicVA:0,formDataVA:0});
  const main=object(0,'Main','Module',0x401000,0), thing=object(1,'Thing','Class',0x401100,0x401200), form=object(2,'Panel','Form',0x401300,0x401400);
  s.project.objects.push(main,thing,form);
  Object.assign(main,{modulePublicVA:0x409000,publicBytesVA:0x401080});
  put.u16(0x401082,0x20);

  const proc=(va,rtmi,obj,name,argBytes)=>{ const p={va,rtmi,obj,name,argBytes,size:1,constPool:0x402000}; s.pcode.set(va,p); s.an.funcByVA.set(va,{name}); return p; };
  const run=proc(0x403000,0x403020,0,'Run',4);
  const get=proc(0x403100,0x403120,1,'Rate',8), set=proc(0x403200,0x403220,1,'Rate',12), hidden=proc(0x403300,0x403320,1,'Hidden',4);
  const entry=(va,p)=>{ put.u8(va,0xba); put.u32(va+1,p.rtmi); };
  [[0x404000,run],[0x404010,get],[0x404020,set],[0x404030,hidden]].forEach(([va,p])=>entry(va,p));

  Object.assign(thing,{pcodeMethodCount:3,pcodeMethodsVA:0x401500,methodNames:['Rate','Rate','Hidden']});
  put.u32(0x401500,0x404010,0x404020,0x404030);
  put.u32(0x401210,1); put.u32(0x40121c,0x401290); put.u32(0x401290,0x4012a0); put.guid(0x4012a0,classId);
  put.u32(0x401214,0x401294); put.u32(0x401218,1); put.u32(0x401294,0x4012b0); put.guid(0x4012b0,eventId);
  put.u16(0x401228,5); put.u32(0x401230,0x401520);
  put.u32(0x401520,0x404010,0x404020,0x404030,0x404040,0x404060);

  // Private descriptor: prototypes, members, events.
  put.u32(0x40110c,0x401600); put.u32(0x40111c,0x40a000);
  put.u16(0x401610,1); put.u16(0x401612,1);
  put.u32(0x401618,0x401640); put.u32(0x401620,0x401650); put.u32(0x401624,0x401658);
  put.u32(0x401640,0x401700,0x401740,0); put.u32(0x401650,0x401780); put.u32(0x401658,0x4017c0);
  const prototype=(va,count,flags,kind,id,names,types)=>{ put.u8(va,count<<2,flags); put.u16(va+2,0x1c|kind); put.u32(va+0xc,id,names); put.u8(va+0x21,...types); };
  put.u8(0x401700,1<<2|1,1); put.u32(0x40170c,0x60030001); put.u8(0x401721,0xb);
  put.u8(0x401740,1<<2|2,0); put.u32(0x40174c,0x60030001,0x401770); put.u32(0x401770,0x401774); put.text(0x401774,'NewRate'); put.u8(0x401761,0xb);
  prototype(0x4017c0,2,0,0,1,0x401800,[0x28,0x90]);
  put.u32(0x401800,0x401808,0x401810); put.text(0x401808,'Done'); put.text(0x401810,'Note');
  put.u32(0x401780,0x4017b0); put.text(0x4017b0,'Total'); put.u32(0x40178c,0x40030002); put.u32(0x401794,0x34); put.u8(0x401798,8);

  // The accessors of Total jump to the runtime through a thunk.
  const accessor=(va,thunk)=>{ put.u32(va,0x04244481,0x34); put.u8(va+8,0xb9); put.u32(va+9,thunk); put.u8(va+13,0xff,0xe1); };
  const thunk=(va,iat,name,dll='MSVBVM60.DLL')=>{ put.u16(va,0x25ff); put.u32(va+2,iat); imports.set(iat,{name,dll}); };
  accessor(0x404040,0x404100); accessor(0x404060,0x404110);
  thunk(0x404100,0x40b000,'GetMem4'); thunk(0x404110,0x40b004,'PutMem4'); thunk(0x404120,0x40b008,'rtcMsgBox'); thunk(0x404130,0x40b00c,'Beep','kernel32.dll');

  // The form: two control records, and a third control that only the form data names.
  put.u16(0x40142a,0x1b7); put.u32(0x40131c,0x40a100);
  form.controls=[{name:'Panel',ctlIndex:0xffff,className:'Form'},{name:'Command1',ctlIndex:1,className:'CommandButton'},{name:'Key',ctlIndex:2,className:'CommandButton',isArray:true}];
  s.forms.set(2,{controls:[{name:'Panel',className:'VB.Form'},{name:'Command1',className:'VB.CommandButton',cId:1},
    {name:'Key',className:'VB.CommandButton',cId:2,index:0},{name:'Key',className:'VB.CommandButton',cId:2,index:1},{name:'Text1',className:'VB.TextBox',cId:3}]});

  const wide='{FCFB3D22-A0FA-1068-A738-08002B3371B5}';
  put.guid(0x405000,classId); put.guid(0x405010,wide); put.guid(0x405020,'{5D1E7A10-6C2B-4E1A-9B7F-3A2C1D0E0F02}');
  put.bstr(0x405044,'hello'); put.bstr(0x405064,'Late');
  put.u32(0x402000,0x404000,0x404120,0x404130,0x405044,0x401100,0x409010,0x40a108,0x405000,0x405010,0,0x405064,0x401000);
  return {s,c:callsFor(s),run,get,hidden};
}

test('constant-pool entries are told apart by what they point to',()=>{
  const {s,c,run}=project(), at=(k,role)=>c.pool(run,k,role);
  assert.equal(callsFor(s),c);
  assert.deepEqual(at(0),{kind:'procedure',va:0x403000});
  assert.deepEqual(at(1),{kind:'runtime',name:'rtcMsgBox'});
  assert.deepEqual(at(2),{kind:'declare',name:'Beep',lib:'kernel32.dll'});
  assert.deepEqual(at(3),{kind:'string',text:'hello'});
  assert.deepEqual(at(4),{kind:'class',type:{kind:'object',index:1}});
  assert.deepEqual(at(5),{kind:'global',va:0x409010,module:0});
  assert.deepEqual(at(6),{kind:'global',va:0x40a108,type:{kind:'object',index:2},predeclared:true});
  assert.deepEqual(at(7),{kind:'guid',guid:classId,type:{kind:'object',index:1}});
  assert.equal(at(8).type.name,'VBGlobal');
  assert.equal(at(9).kind,'unknown');
  assert.deepEqual(at(10,'name'),{kind:'string',text:'Late'});
  assert.deepEqual(at(11),{kind:'class',type:{kind:'module',index:0}});
});

test('class members come from the vtable, with prototypes when the file has them',()=>{
  const {c,run,get}=project(), type=c.me(get);
  assert.deepEqual(type,{kind:'object',index:1});
  assert.deepEqual(c.me(run),{kind:'module',index:0});
  const read=c.member(type,0x1c), write=c.member(type,0x20), hidden=c.member(type,0x24);
  assert.deepEqual([read.name,read.kind,read.returnType,read.slots],['Rate','get','Double',1]);
  assert.deepEqual([write.name,write.kind,write.params[0].name,write.params[0].type,write.slots],['Rate','let','NewRate','Double',2]);
  assert.deepEqual([hidden.name,hidden.params,hidden.slots],['Hidden',null,0]);
  assert.equal(c.member(type,0x40),null);
  assert.deepEqual(c.warnings,[]);
});

test('public variables are read and written through their accessors',()=>{
  const {c}=project(), type={kind:'object',index:1};
  const read=c.member(type,0x28), write=c.member(type,0x2c);
  assert.deepEqual([read.name,read.kind,read.returnType,read.field,read.variable],['Total','get','Long',0x34,true]);
  assert.deepEqual([write.name,write.kind,write.params[0].type],['Total','let','Long']);
});

test('a private WithEvents variable is named by its event record',()=>{
  const {s}=project(), img=s.img, mem=img.bytes(base,0x10000), thing=s.project.objects[1];
  // add dword [esp+4],38h; mov ecx,thunk; jmp ecx
  mem.writeUInt32LE(0x04244481,0x4080); mem.writeUInt32LE(0x38,0x4084);
  mem.writeUInt8(0xb9,0x4088); mem.writeUInt32LE(0x404140,0x4089);
  mem.writeUInt16LE(0x25ff,0x4140); mem.writeUInt32LE(0x40b010,0x4142);
  img.importsByIat.set(0x40b010,{name:'GetMemEvent',dll:'MSVBVM60.DLL'});
  mem.writeUInt16LE(6,0x1228); mem.writeUInt32LE(0x404080,0x1534);
  thing.controls=[{name:'m_Source',fieldOffset:0x3c,eventGuid:eventId,ctlIndex:0xffff,className:'{x}'}];
  const read=callsFor({...s}).member({kind:'object',index:1},0x30);
  assert.deepEqual([read.name,read.kind,read.returns,read.returnType],['m_Source','get',{kind:'object',index:1},'Thing']);
});

test('a dispatch id shared by property procedures is narrowed by kind',()=>{
  const {c}=project(), type={kind:'object',index:1};
  assert.equal(c.dispatch(type,0x60030001).kind,'get');
  assert.equal(c.dispatch(type,0x60030001,'let').kind,'let');
  assert.equal(c.dispatch(type,0x40030002,'let').name,'Total');
  assert.equal(c.dispatch(type,0x12345678),null);
});

test('form control getters name the control, its class and control arrays',()=>{
  const {c}=project(), form={kind:'object',index:2}, first=0x1c+4*0x1b7-0x400;
  const one=c.member(form,first+4), many=c.member(form,first+8), silent=c.member(form,first+12);
  assert.deepEqual([one.name,one.returns.className,one.direct,one.slots],['Command1','VB.CommandButton',true,0]);
  assert.equal(c.typeName(one.returns),'CommandButton');
  assert.equal(many.returns.array,true);
  const item=c.member(many.returns,0x40);
  assert.deepEqual([item.name,item.returns.className,item.returns.array],['Item','VB.CommandButton',undefined]);
  assert.deepEqual([silent.name,c.typeName(silent.returns)],['Text1','TextBox']);
  assert.equal(c.member(form,first+16),null);
});

test('global objects and external interfaces use published tables only',()=>{
  const {c}=project(), global=c.typeOfGuid('{FCFB3D22-A0FA-1068-A738-08002B3371B5}');
  const app=c.member(global,0x14);
  assert.deepEqual([app.name,app.kind,c.typeName(app.returns)],['App','get','App']);
  const collection=c.typeOfGuid('{A4C46780-499F-101B-BB78-00AA00383CBB}');
  assert.deepEqual([0x1c,0x20,0x24,0x28].map(o=>c.member(collection,o).name),['Item','Add','Count','Remove']);
  const unknown=c.typeOfGuid('{5D1E7A10-6C2B-4E1A-9B7F-3A2C1D0E0F02}');
  assert.equal(unknown.name,'');
  assert.equal(c.member(unknown,0x1c),null);
  assert.equal(c.member(null,0x1c),null);
});

test('an event without a handler in the project keeps a neutral name',()=>{
  const {c,get,run}=project(), e=c.event(get,1);
  assert.deepEqual([e.name,e.named,e.declared],['Event_1',false,true]);
  assert.deepEqual(e.params.map(p=>[p.name,p.type,p.byRef,p.optional]),[['Done','Long',true,false],['Note','String',false,true]]);
  assert.equal(c.event(run,1),null);
});

test('an event takes its name from the handler that receives it',()=>{
  const {s,get}=project(), form=s.project.objects[2], img=s.img;
  const mem=img.bytes(base,0x10000);
  mem.writeUInt32LE(0x406100,0x6000); mem.writeUInt32LE(0x406100,0x6050+0x28);
  mem.writeUInt8(0xba,0x6100); mem.writeUInt32LE(0x406220,0x6101);
  s.pcode.set(0x406200,{va:0x406200,rtmi:0x406220,obj:2,name:'Source_Ready',argBytes:4,size:1,constPool:0});
  Object.assign(form,{pcodeMethodCount:1,pcodeMethodsVA:0x406000,methodNames:['Source_Ready']});
  form.controls.push({name:'Source',ctlIndex:0xffff,className:'{x}',eventGuid:eventId,eventTableVA:0x406050,eventCount:1});
  assert.deepEqual([callsFor({...s}).event(get,1).name,callsFor({...s}).event(get,1).named],['Ready',true]);
});

test('runtime functions carry source order, result and omitted defaults',()=>{
  const box=runtimeFunction('rtcMsgBox',20);
  assert.deepEqual([box.vb,box.params,box.out,box.returns],['MsgBox',['Variant','Long','Variant','Variant','Variant'],false,'Long']);
  assert.deepEqual([box.defaults[1],box.optional[2]],[0,true]);
  const left=runtimeFunction('rtcLeftCharVar',12);
  assert.deepEqual([left.vb,left.params,left.out,left.returns],['Left',['Variant','Long'],true,'Variant']);
  assert.equal(runtimeFunction('rtcLeftCharVar',16),null);
  assert.equal(runtimeFunction('rtcAnsiValueBstr').returns,'Integer');
  assert.deepEqual([runtimeFunction('__vbaStrCat').vb,runtimeFunction('__vbaStrCat').operator],['&',true]);
  assert.equal(runtimeFunction('__vbaFreeStr').helper,true);
});

test('unknown and unproven runtime functions are not guessed',()=>{
  for (const name of ['rtcNoSuchExport','__vbaNoSuchHelper','toString','constructor']) assert.equal(runtimeFunction(name),null,name);
  assert.equal(runtimeFunction('rtcFormatNumber'),null);
  assert.equal(runtimeFunction('rtcFormatNumber',20).returns,'String');
  assert.equal(runtimeFunction('rtcFormatNumber',24).out,true);
  // A name described twice would hide one of its descriptions.
  const source=readFileSync(new URL('../lib/pcode-names.mjs',import.meta.url),'utf8');
  const names=[...source.matchAll(/^((?:rtc|__vba)\w+) \S+ \S+ \S+$/gm),
    ...source.match(/const operators=\{([^}]*)\}/)[1].matchAll(/(__vba\w+):/g)].map(m=>m[1]);
  assert.ok(names.length>150,String(names.length));
  assert.deepEqual(names.filter((n,i)=>names.indexOf(n)!==i),[]);
  const {c}=project();
  assert.deepEqual(c.runtime('rtcErrObj',0).type.name,'ErrObject');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {bindEvents,decodeName,decodeNames,engine,openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {recover} from '../lib/recover.mjs';
import {applyPrototypes,declarationFor,eventDeclarations,eventNames,parameterNames,readRecord} from '../lib/prototypes.mjs';
import {session as interpreted} from './support/pcode.mjs';

const base=0x400000;
// Memory with a bounds check and an allocator. Values are little-endian.
function memory(size=0x4000) {
  const b=Buffer.alloc(size);
  let next=0x100;
  const inside=a=>a>=base && a<base+size;
  const m={b,
    isMapped:inside, inImage:inside,
    u8:a=>b[a-base], u16:a=>b.readUInt16LE(a-base), i16:a=>b.readInt16LE(a-base),
    u32:a=>b.readUInt32LE(a-base), i32:a=>b.readInt32LE(a-base),
    cstr:(a,max)=>{ let s=''; while (s.length<max && b[a-base+s.length]) s+=String.fromCharCode(b[a-base+s.length]); return s; },
    guid:a=>'{'+b.subarray(a-base,a-base+16).toString('hex')+'}',
    put(...bytes) { next=(next+3)&~3; const at=next; Buffer.from(bytes.flat()).copy(b,at); next+=Math.max(4,bytes.flat().length); return base+at; },
    words:(...n)=>m.put(...n.map(v=>[v&255,v>>>8&255,v>>>16&255,v>>>24])),
    text:s=>m.put([...Buffer.from(s+'\0','latin1')]),
    set:(a,v)=>b.writeUInt32LE(v>>>0,a-base),
  };
  return m;
}
const le=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
// kind: low bits, ret: has a result, types: raw type list after "this".
function record(m,{kind=0,ret=false,slot=0x1c,target=0xffff,memid,names=[],types=[],count=names.length+ret,defaults=0,variants=0,flags}) {
  const list=m.words(...names.map(n=>n ? m.text(n) : 0),0);
  const event=memid!==undefined && memid<0x10000;
  return m.put([count<<2|kind,flags??(variants<<2|+ret)],
    event?[255,255]:[slot|(target===0xffff?1:0),slot>>8],[target&255,target>>8,0,0],le(defaults),
    le(memid??((kind?0x68030000:0x60030000)>>>0)),le(list),Array(12).fill(0),[event?0:0x1e],types);
}
const session=(img,objects=[])=>({img,project:{objects,components:[]},forms:new Map(),pcode:new Map(),an:{funcs:[],funcByVA:new Map()}});
const show=(s,va,name='P',scope='Public')=>{
  const q=readRecord(s,va);
  return q && declarationFor({name,signature:{...q,scope}}).header;
};

test('type records give kind, passing, defaults and hidden widths',()=>{
  const m=memory(), s=session(m);
  assert.equal(show(s,record(m,{ret:true,names:['a','b'],types:[8,8,0x28]}),'Divide'),
    'Public Function Divide(ByVal a As Long, ByVal b As Long) As Long');
  assert.equal(show(s,record(m,{kind:1,ret:true,types:[0x30]}),'Title'),'Public Property Get Title() As String');
  assert.equal(show(s,record(m,{kind:2,names:[''],types:[0x10]}),'Title'),'Public Property Let Title(ByVal RHS As String)');
  assert.equal(show(s,record(m,{kind:3,names:['o'],types:[0x1b]}),'Owner'),'Public Property Set Owner(ByVal o As Object)');
  assert.equal(show(s,record(m,{ret:true,names:['values'],types:[0x6f,0,0,0x28],flags:0xfd}),'Total'),
    'Public Function Total(ParamArray values() As Variant) As Long');
  const wide=readRecord(s,record(m,{ret:true,names:['v','d','t'],types:[0x0f,0x0b,0x30,0x2f]}));
  assert.deepEqual(wide.params.map(p=>p.offset),[0xc,0x1c,0x24]);
  assert.equal(wide.bytes,4+16+8+4+4);
  // Long 5, String "d", Double 1.5, Boolean True and a Variant without a default.
  const values=m.put([3,0,5,0,0,0],[8,0,1,0,100,0],[5,0,0,0,0,0,0,0,0xf8,0x3f],[11,0,255,255]);
  const head=m.words(26,values);
  assert.equal(show(s,record(m,{ret:true,names:['a','st','db','bo','va'],types:[0x88,0x90,0x8b,0x83,0xaf,0x28],defaults:head,variants:1}),'Opts'),
    'Public Function Opts(Optional ByVal a As Long = 5, Optional ByVal st As String = "d", Optional ByVal db As Double = 1.5, '+
    'Optional ByVal bo As Boolean = True, Optional va As Variant) As Long');
});

test('each type code has its own name',()=>{
  const m=memory(), s=session(m);
  const names={3:'Boolean',5:'Byte',6:'Integer',8:'Long',0xa:'Single',0xb:'Double',0xc:'Date',0xd:'Currency',0xf:'Variant',0x10:'String',0x1b:'Object'};
  for (const [code,type] of Object.entries(names)) {
    assert.equal(show(s,record(m,{ret:true,names:['a'],types:[+code,0x20|code]})),`Public Function P(ByVal a As ${type}) As ${type}`);
  }
});

test('a Currency default keeps its sign, and a default of another type is not guessed',()=>{
  const m=memory(), s=session(m);
  const currency=(low,high)=>show(s,record(m,{names:['c'],types:[0x8d],defaults:m.words(10,m.put([6,0],le(low),le(high)))}));
  assert.equal(currency(25000,0),'Public Sub P(Optional ByVal c As Currency = 2.5@)');
  assert.equal(currency(-25000>>>0,-1>>>0),'Public Sub P(Optional ByVal c As Currency = -2.5@)');
  // The stored value is a Long, the parameter a String.
  const odd=record(m,{names:['t'],types:[0x90],defaults:m.words(6,m.put([3,0],le(5)))});
  assert.equal(show(s,odd),"Public Sub P(Optional ByVal t As String) ' a default value was not read");
});

test('the exit instruction names the result type of a procedure without a record',()=>{
  for (const [exit,type] of [['ExitProcUI1','Byte'],['ExitProcR4','Single'],['ExitProcCy','Currency'],['ExitProcStr','String']]) {
    const {s,f}=interpreted([[exit]]);
    applyPrototypes(s,[],'cp1252');
    assert.equal(declarationFor(f).header,"Public Function Work() As "+type+" ' types inferred from the code");
  }
  const {s,f}=interpreted([['ExitProcR8']]);
  applyPrototypes(s,[],'cp1252');
  assert.equal(declarationFor(f).header,"Public Function Work() ' result is Double or Date");
});

test('a record that does not fit is refused',()=>{
  const m=memory(), s=session(m), good={ret:true,names:['a'],types:[8,0x28]};
  assert.ok(readRecord(s,record(m,good)));
  for (const change of [{types:[0x1f,0x28]},{types:[8,0x08]},{flags:3},{memid:0x12340000},{memid:0x68030000},{kind:2},
    {names:['a b']},{types:[0x13,0,0,1,0,0,0,0x28]},{slot:0x1e},{defaults:base+0x3ffe}]) {
    assert.equal(readRecord(s,record(m,{...good,...change})),null,JSON.stringify(change));
  }
  const far=record(m,good);
  m.set(far+0x10,0x500000);
  assert.equal(readRecord(s,far),null);
  assert.equal(readRecord(s,base+0x3ff8),null);
  assert.equal(readRecord(s,0),null);
});

// One class with a private descriptor. methods: [name, record or 0, target].
function classObject(m,index,name,methods,events=[],table=methods.length) {
  const info=m.words(...Array(32).fill(0));
  const list=(...v)=>m.words(...v,0);
  const desc=m.words(0,info,-1,0,events.length<<16,0,list(...methods.map(x=>x[1])),0,0,list(...events),0,0,0,0,0,0x104);
  m.set(info+0xc,desc);
  return {index,name,kind:'Class',infoVA:info,methodCount:methods.length,methodNames:methods.map(x=>x[0]),methodTableCount:table,
    vtableBase:0x1c,controls:[],methods:[],accessors:[],pcodeMethodCount:0,pcodeMethodsVA:0};
}
const method=(va,o,name,argBytes,more={})=>({va,obj:o.index,name,fullName:o.name+'.'+name,kind:'method',argBytes,aliases:[],...more});

test('native names follow the vtable offset, not the position in the name table',()=>{
  const m=memory(), run=record(m,{ret:true,slot:0x1c,names:['steps'],types:[8,0x28]});
  const o=classObject(m,0,'Source',[[null,0],['Run',run]]), s=session(m,[o]);
  // The table starts with the public method. The private one comes second.
  o.methods=[{index:0,name:null,tableIndex:0,targetVA:1,vtableOffset:0x1c},{index:1,name:'Run',tableIndex:1,targetVA:2,vtableOffset:0x20}];
  const first=method(1,o,'Proc_0_0_1',12,{methodIndex:0}), second=method(2,o,'Run',4,{methodIndex:1});
  s.an.funcs=[first,second];
  s.an.funcByVA=new Map(s.an.funcs.map(f=>[f.va,f]));
  const rows=applyPrototypes(s,[],'cp1252');
  assert.equal(declarationFor(first).header,'Public Function Run(ByVal steps As Long) As Long');
  assert.equal(declarationFor(first).footer,'End Function');
  assert.deepEqual([...parameterNames(first)],[['arg_C','steps']]);
  assert.equal(second.name,'Proc_0_1_2');
  assert.equal(second.signature,undefined);
  assert.equal(declarationFor(second),null);
  assert.deepEqual(o.methods.map(x=>x.name),['Run',null]);
  assert.deepEqual(rows.map(r=>r.slice(0,6)),[['0x00000001','Function','Public','Run','ByVal steps As Long','Long']]);
});

test('a stack size that disagrees with the record leaves the procedure without a signature',()=>{
  const m=memory(), o=classObject(m,0,'A',[['Run',record(m,{names:['n'],types:[8]})]]), s=session(m,[o]);
  o.methods=[{index:0,name:'Run',tableIndex:0,targetVA:1,vtableOffset:0x1c}];
  const f=method(1,o,'Run',16);
  s.an.funcs=[f];s.an.funcByVA=new Map([[1,f]]);
  applyPrototypes(s,[],'cp1252');
  assert.equal(f.signature,undefined);
});

test('an implemented member and a WithEvents handler take the recorded name',()=>{
  const m=memory();
  const event=record(m,{memid:1,names:['n'],types:[8]});
  const source=classObject(m,0,'Clock',[['Area',record(m,{ret:true,types:[0x28]})]],[event]);
  const id=m.put(Array(16).fill(7));
  m.set(source.infoVA+0x48,1);m.set(source.infoVA+0x4c,m.words(id));
  const user=classObject(m,1,'Square',[['Clock_Area',record(m,{ret:true,slot:0x28,target:0x1c,types:[0x28]})],
    ['c_Tick',record(m,{slot:0x2c,target:0x1c,names:['n'],types:[8]})]],[],5);
  user.controls=[{name:'Clock',className:'Clock',libName:'',eventGuid:'{1}',events:[{slot:4,name:'Event4'}]},
    {name:'c',className:m.guid(id),libName:'',eventGuid:m.guid(id),events:[]}];
  user.methods=[{index:0,name:'x',tableIndex:3,targetVA:1,vtableOffset:0x28},{index:1,name:'y',tableIndex:4,targetVA:2,vtableOffset:0x2c}];
  const s=session(m,[source,user]);
  const area=method(1,user,'Clock_Event4',8,{kind:'event',ctl:'Clock',event:'Event4'}), tick=method(2,user,'c_Tick',8);
  s.an.funcs=[area,tick];s.an.funcByVA=new Map([[1,area],[2,tick]]);
  applyPrototypes(s,[],'cp1252');
  assert.equal(declarationFor(area).header,'Private Function Clock_Area() As Long');
  assert.equal(area.kind,'method');
  assert.equal(user.controls[0].events[0].name,'Area');
  assert.equal(declarationFor(tick).header,'Private Sub c_Tick(ByVal n As Long)');
  assert.equal(eventNames(s).get(0).get(1).name,'Tick');
  assert.deepEqual(eventDeclarations(s,0),['Public Event Tick(ByVal n As Long)']);
});

test('a handler with other parameters does not name the event',()=>{
  const m=memory(), id=m.put(Array(16).fill(7));
  const source=classObject(m,0,'Clock',[],[record(m,{memid:1,names:['n'],types:[8]})]);
  m.set(source.infoVA+0x48,1);m.set(source.infoVA+0x4c,m.words(id));
  const user=classObject(m,1,'Square',[['c_Tick',record(m,{target:0x1c,names:['n'],types:[0x10]})]]);
  user.controls=[{name:'c',className:m.guid(id),libName:'',eventGuid:m.guid(id),events:[]}];
  assert.deepEqual(eventDeclarations(session(m,[source,user]),0),["Public Event Event_1(ByVal n As Long) ' name not recorded"]);
});

test('an event that two handlers call by different names has none',()=>{
  const m=memory(), id=m.put(Array(16).fill(7)), handler=slot=>record(m,{slot,target:0x1c,names:['n'],types:[8]});
  const source=classObject(m,0,'Clock',[],[record(m,{memid:1,names:['n'],types:[8]})]);
  m.set(source.infoVA+0x48,1);m.set(source.infoVA+0x4c,m.words(id));
  const said=(...names)=>{
    const user=classObject(m,1,'Square',names.map((n,i)=>[n,handler(0x1c+4*i)]));
    user.controls=['c','d','f'].map(name=>({name,className:m.guid(id),libName:'',eventGuid:m.guid(id),events:[]}));
    return eventDeclarations(session(m,[source,user]),0);
  };
  assert.deepEqual(said('c_Tick','d_Tock'),["Public Event Event_1(ByVal n As Long) ' name not recorded"]);
  assert.deepEqual(said('c_Tick','d_TICK'),['Public Event Tick(ByVal n As Long)']);
  // A third name does not settle what two others left open.
  assert.deepEqual(said('c_Tick','d_Tock','f_Tack'),["Public Event Event_1(ByVal n As Long) ' name not recorded"]);
});

test('the handler of an event of a UserControl has to take as many bytes as the event gives',()=>{
  const m=memory(), dial=classObject(m,0,'Dial',[],[record(m,{memid:1,names:['n'],types:[8]})]);
  dial.kind='UserControl';
  const form={index:1,name:'Main',kind:'Form',infoVA:0,methodNames:[],methodCount:0,controls:[{name:'Dial1',className:'Dial',libName:'',eventGuid:'',events:[{slot:9,name:'Event9'}]}]};
  const header=argBytes=>{
    const s=session(m,[dial,form]), f={va:1,obj:1,kind:'event',ctl:'Dial1',event:'Event9',name:'Dial1_Event9',argBytes};
    s.an.funcs=[f];
    applyPrototypes(s,[],'cp1252');
    return declarationFor(f)?.header;
  };
  assert.deepEqual([4,8,12].map(header),[undefined,'Private Sub Dial1_Event9(ByVal n As Long)',undefined]);
});

test('a handler does not take the name of another procedure of its module',()=>{
  const names=(obj,name)=>{
    const page=index=>({index,name:'Page'+index,kind:'Form',infoVA:0,methodNames:[],methodCount:0,controls:[{name:'Page',className:'UserDocument',libName:'VB',eventGuid:'',events:[{slot:23,name:'Event23'}]}]});
    const s=session(memory(),[page(0),page(1)]);
    s.an.funcs=[{va:1,obj:0,kind:'event',ctl:'Page',event:'Event23',name:'Page_Event23',argBytes:4},{va:2,obj,kind:'method',name,argBytes:4}];
    applyPrototypes(s,[],'cp1252');
    return s.an.funcs.map(f=>f.name);
  };
  assert.deepEqual(names(0,'userdocument_initialize'),['Page_Event23','userdocument_initialize']);
  assert.deepEqual(names(1,'UserDocument_Initialize'),['UserDocument_Initialize','UserDocument_Initialize']);
});

test('control events use the class table, the array index and the designer slots',()=>{
  const m=memory(), s=session(m,[{index:0,name:'Main',kind:'Form',infoVA:0,methodNames:[],methodCount:0,controls:[
    {name:'cmdOK',className:'CommandButton',libName:'VB',isArray:true,eventGuid:'',events:[{slot:0,name:'Click'}]},
    {name:'Form',className:'Form',libName:'VB',isArray:false,eventGuid:'',events:[{slot:8,name:'Unload'}]},
    {name:'Page',className:'UserDocument',libName:'VB',isArray:false,eventGuid:'',events:[{slot:23,name:'ReadProperties'}]},
  ]}]);
  const make=(va,ctl,event,argBytes,name=ctl+'_'+event)=>({va,obj:0,kind:'event',ctl,event,name,argBytes});
  const click=make(1,'cmdOK','Click',8), unload=make(2,'Form','Unload',8), page=make(3,'Page','ReadProperties',4,'UserDocument_ReadProperties');
  const wrong=make(4,'Form','Unload',4,'Form_Unload2');
  s.an.funcs=[click,unload,page,wrong];
  applyPrototypes(s,[],'cp1252');
  assert.equal(declarationFor(click).header,'Private Sub cmdOK_Click(Index As Integer)');
  assert.equal(declarationFor(unload).header,'Private Sub Form_Unload(Cancel As Integer)');
  assert.equal(declarationFor(page).header,'Private Sub UserDocument_Initialize()');
  assert.equal(wrong.signature,undefined);
});

test('reserved, repeated and self-named parameters keep the frame name',()=>{
  const p=(name,offset)=>({name,offset,type:'Long',byRef:false});
  const f={name:'Area',signature:{kind:'Sub',scope:'Public',params:[p('Next',12),p('x',16),p('X',20),p('Area',24),p('ok',28)],returns:''}};
  assert.deepEqual([...parameterNames(f)],[['arg_1C','ok']]);
  assert.match(declarationFor(f).header,/\(ByVal arg_C As Long, ByVal arg_10 As Long, ByVal arg_14 As Long, ByVal arg_18 As Long, ByVal ok As Long\)$/);
  assert.equal(declarationFor({name:'x'}),null);
});

test('eight-byte event arguments count as two slots',()=>{
  const event={targetVA:1,slot:9}, id='{20000000-1234-0000-0000-000000000000}', cls='{10000000-1234-0000-0000-000000000000}';
  const ctl={name:'Dial',className:'Dial',eventCount:10,eventGuid:id,events:[event]};
  const f={va:1,ctl:'Dial',kind:'event',event:'Event9',name:'Dial_Event9',obj:0,argBytes:4+4+8};
  const s={project:{objects:[{name:'A',index:0,controls:[ctl]}],components:[{guid:cls,name:'Dial',raw:[id]}]},
    forms:new Map([[0,{controls:[{name:'Dial',className:'Lib.Dial'}]}]]),pcode:new Map([[1,{}]]),an:{funcs:[f],funcByVA:new Map([[1,f]])}};
  // P-Code records no native target, so the slot in the generated name finds the handler.
  event.targetVA=0;
  const rows=bindEvents(s,[{clsid:cls,name:'Dial',events:['Turned'],eventParams:[['Position As Long','Delta As Double']]}]);
  assert.equal(rows[0].at(-1),'bound');
  assert.equal(f.name,'Dial_Turned');
  assert.equal(s.pcode.get(1).name,'Dial_Turned');
});

test('a Korean name is the same in the header, the CP949 copy and the table',()=>{
  const {codec}=engine();
  for (const mode of ['pcode','native']) {
    const data=example(mode);
    const put=(at,s)=>Buffer.concat([codec.encode(s,'cp949'),Buffer.alloc(1)]).copy(data,at);
    put(0x800,'계산기');
    put(0x820,'수량확인');
    const {s,cp}=openProject(data);
    assert.equal(cp,'cp949');
    assert.equal(s.an.funcs[0].fullName,'계산기.수량확인');
    decodeNames(s,cp);
    assert.equal(s.an.funcs[0].name,'수량확인');
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-names-'));
    try {
      recover(data,dir,{libs:[],libraryDirs:[],system:false,resources:false,encoding:'auto'});
      const file='계산기.cls'.replace('.cls',path.extname(fs.readdirSync(path.join(dir,'review-utf8')).find(n=>n.startsWith('계산기'))));
      const review=fs.readFileSync(path.join(dir,'review-utf8',file),'utf8');
      assert.match(review,/(?:Sub|Function) 수량확인\(/);
      assert.equal(codec.decode(fs.readFileSync(path.join(dir,'vb6-cp949',file)),'cp949'),review);
      assert.match(fs.readFileSync(path.join(dir,'evidence/procedures.csv'),'utf8'),/,수량확인,/);
      assert.doesNotMatch(fs.readFileSync(path.join(dir,'evidence/issues.csv'),'utf8'),/encoding-loss/);
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  }
  // 0xA8 is "Ø" in cp1257, and byte 0xD8 is another letter. A second pass must not touch it.
  const once=decodeName('\xa8','cp1257');
  assert.equal(once,'Ø');
  assert.equal(decodeName(once,'cp1257'),'Ø');
});

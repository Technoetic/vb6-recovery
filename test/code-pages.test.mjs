// Tables whose single values nothing else in the program can check: the code
// page of a language, the event slots of a designer and the first vtable slots.
import test from 'node:test';
import assert from 'node:assert/strict';
import {engine,decodeName,decodeNames} from '../lib/engine.mjs';
import {applyPrototypes,declarationFor} from '../lib/prototypes.mjs';
import {hash,names} from '../lib/files.mjs';
import {ImageBuilder,word} from './support/image.mjs';
import {session as interpreted} from './support/pcode.mjs';
import {recoverImage,workspace} from './support/run.mjs';

const temp=workspace('vb6-pages-');
let runs=0;
const run=(bytes,prepare,options)=>recoverImage(temp,'run-'+(++runs),bytes,options,prepare);
const {codec}=engine();
const stored=(text,cp)=>codec.encode(text,cp).toString('latin1');
const nothing=c=>c.leave(4);

test('the language of the file selects the code page of its names and of the VB6 copy',()=>{
  for (const [lcid,cp,name] of [[1042,'cp949','계산기'],[1041,'cp932','計算器'],[2052,'cp936','计算器'],[4100,'cp936','计算器'],
    [1028,'cp950','計算機'],[3076,'cp950','計算機'],[1049,'cp1251','Счёт'],[1058,'cp1251','Їжак'],[1045,'cp1250','Żółw'],[1029,'cp1250','Účet'],
    [1032,'cp1253','Χώρος'],[1055,'cp1254','Işık'],[1037,'cp1255','חשבון'],[1025,'cp1256','حساب'],[1061,'cp1257','Šķirne'],[1066,'cp1258','Đơn'],
    [1054,'cp874','งาน'],[1033,'cp1252','Größe'],[1031,'cp1252','Größe']]) {
    const b=new ImageBuilder({title:'Names',lcid});
    b.object({name:stored(name,cp),kind:'Class',methods:[{name:stored(name,cp)+'1',body:nothing}]});
    const r=run(b.build()), file=name+'.cls';
    assert.equal(r.report.codepage,cp,String(lcid));
    assert.match(r.read('review-utf8/Project.vbp'),new RegExp('^Class='+name+'; '+name+'\\.cls\\r$','m'));
    assert.ok(r.read('review-utf8/'+file).includes(`Sub ${name}1()`),cp);
    assert.equal(r.table('encoding').length,0,cp);
  }
});

test('every name of an object is shown in the code page of the file, and a missing one stays missing',()=>{
  const name=text=>stored(text,'cp949');
  const o={name:name('계산기'),methodNames:[name('합계'),null,'Work'],methods:[{name:name('합계')}],controls:[{name:name('단추'),className:'CommandButton',libName:'VB'}]};
  decodeNames({project:{objects:[o]},an:{funcs:[]},pcode:new Map(),forms:new Map()},'cp949');
  assert.deepEqual([o.name,o.methodNames,o.methods[0].name,o.controls[0].name],['계산기',['합계',null,'Work'],'합계','단추']);
});

test('a letter with two codes is read from either of them, and damaged text keeps its stored form',()=>{
  // Shift-JIS has two codes for this sign, and Big5 for the numeral ten.
  for (const stored of ['\x81\xe0','\x87\x90']) assert.equal(decodeName(stored,'cp932'),'≒');
  for (const stored of ['\xa4\x51','\xa2\xcc']) assert.equal(decodeName(stored,'cp950'),'十');
  assert.equal(decodeName('A\x81','cp932'),'A\x81');
  // A letter of the user has no way back from its private code.
  assert.equal(decodeName('\xf0\x40','cp932'),'\xf0\x40');
});

test('a vowel sign that stands on its letter stays in a file name, but does not start one',()=>{
  const name=names();
  assert.equal(name('บัญชี','x'),'บัญชี');
  assert.equal(name('\u0e31a','x'),'_\u0e31a');
});

test('a font name in a form is shown in the code page of the file, and the change is listed',()=>{
  const b=new ImageBuilder({title:'Fonts'});
  b.object({name:'Entry',kind:'Form',methods:[{name:'Work',body:nothing}]});
  const line='      Name            =   "'+stored('굴림','cp949')+'"', shown='      Name            =   "굴림"';
  const r=run(b.build(),s=>s.forms.set(0,{controls:[{name:'Entry',className:'VB.Form',cId:0,typeCode:13,props:[],pictures:[],children:[]}],errors:[],
    frm:['VERSION 5.00','Begin VB.Form Entry','   BeginProperty Font',line,'   EndProperty','End',''].join('\r\n')}));
  assert.equal(r.line('Entry.frm',4),shown);
  assert.equal(r.read('raw-utf8/Entry.frm').split('\r\n')[3],line);
  assert.deepEqual(r.table('changes').map(c=>[c.file,c.reviewLine,c.rule,c.before,c.after]),[['Entry.frm','4','form-codepage',hash(line),hash(shown)]]);
});

test('a form whose data spells its name in other letter cases is read on a second try',()=>{
  const b=new ImageBuilder({title:'Forms'}), name=Buffer.from('ENTRY');
  // The record of a form without properties: length, flags, id, name, type 13 and the end mark.
  const record=[name.length+11,0,0,0,0,name.length,0,...name,0,13,0xff,4], data=[...Array(60).fill(0),...record,...Array(16).fill(0)];
  const at=b.put(b.reserve(data.length),data), gui=b.reserve(80);
  b.number(gui,80);b.number(gui+64,data.length);b.number(gui+72,at);
  b.object({name:'Entry',kind:'Form',methods:[{name:'Work',body:nothing}]});
  const bytes=b.build(), header=bytes.indexOf('VB5!');
  bytes.writeUInt16LE(1,header+0x44);bytes.writeUInt32LE(gui,header+0x4c);
  const r=run(bytes), row=r.table('forms');
  assert.deepEqual(row.map(f=>[f.file,f.variant,f.controlsBefore,f.controlsAfter,f.errorsBefore,f.errorsAfter]),[['Entry.frm','1','0','1','1','0']]);
  assert.deepEqual([r.report.originalFormErrors,r.report.formErrors],[1,0]);
  assert.match(r.read('review-utf8/Entry.frm'),/^Begin VB\.Form ENTRY\r$/m);
});

const events=(list,argBytes=4)=>{
  // list: [control name, class, slot, library, is array]
  const s={img:{isMapped:()=>false},project:{objects:[{index:0,name:'Dial',kind:'UserControl',infoVA:0,methodNames:[],methodCount:0,controls:[]},
    {index:1,name:'Main',kind:'Form',infoVA:0,methodNames:[],methodCount:0,controls:[]}],components:[]},forms:new Map(),pcode:new Map(),an:{funcs:[],funcByVA:new Map()}};
  list.forEach(([name,className,slot,libName='VB',event='Event'+slot,bytes=argBytes,isArray=false],i)=>{
    const own=className==='Dial'?s.project.objects[1]:{index:s.project.objects.length,name:'Page'+i,kind:'Form',infoVA:0,methodNames:[],methodCount:0,controls:[]};
    if (!s.project.objects.includes(own)) s.project.objects.push(own);
    let c=own.controls.find(q=>q.name===name);
    if (!c) own.controls.push(c={name,className,libName,isArray,eventGuid:'',events:[]});
    c.events.push({slot,name:event});
    s.an.funcs.push({va:i+1,obj:own.index,kind:'event',ctl:name,event,name:name+'_'+event,argBytes:bytes});
  });
  applyPrototypes(s,[],'cp1252');
  return s.an.funcs;
};

test('every event slot of a designer has its name',()=>{
  const common={12:'Click',13:'DblClick',14:'GotFocus',15:'KeyDown',16:'KeyPress',17:'KeyUp',18:'LostFocus',19:'MouseDown',20:'MouseMove',21:'MouseUp',22:'Paint',
    23:'Initialize',24:'Terminate',25:'OLEDragOver',26:'OLEDragDrop',27:'OLEGiveFeedback',28:'OLEStartDrag',29:'OLESetData',30:'OLECompleteDrag'};
  const drag={0:'DragDrop',1:'DragOver'}, hosted={31:'WriteProperties',32:'ReadProperties',33:'InitProperties',34:'AsyncReadComplete',35:'EnterFocus',36:'ExitFocus',37:'Show',38:'Hide'};
  for (const [kind,slots] of Object.entries({
    MDIForm:common,
    UserControl:{...drag,7:'Resize',...common,...hosted,39:'AmbientChanged',40:'AccessKeyPress',41:'AsyncReadProgress',42:'GetDataMember',43:'HitTest'},
    UserDocument:{...drag,7:'Resize',...common,...hosted,39:'Scroll',41:'AsyncReadProgress'},
    PropertyPage:{...drag,...common,31:'ApplyChanges',32:'SelectionChanged',33:'EditProperty'},
  })) {
    const list=Object.keys(slots).map(Number);
    assert.deepEqual(events(list.map(n=>[kind,kind,n])).map(f=>f.name),list.map(n=>kind+'_'+slots[n]),kind);
  }
});

test('the first events of a hosted control belong to its container, with their parameters',()=>{
  const header=(slot,bytes)=>declarationFor(events([['Dial1','Dial',slot,'Demo',undefined,bytes]])[0])?.header;
  assert.equal(header(0,4),'Private Sub Dial1_GotFocus()');
  assert.equal(header(1,4),'Private Sub Dial1_LostFocus()');
  assert.equal(header(6,16),'Private Sub Dial1_DragDrop(Source As Control, X As Single, Y As Single)');
  assert.equal(header(7,20),'Private Sub Dial1_DragOver(Source As Control, X As Single, Y As Single, State As Integer)');
  assert.equal(header(8,8),'Private Sub Dial1_Validate(Cancel As Boolean)');
  assert.equal(header(6,12),undefined,'another number of arguments proves nothing');
});

test('a mouse position that the library counts in pixels is a Single in the handler',()=>{
  const [f]=events([['Slider1','Slider',0,'MSComctlLib','MouseDown',20]]);
  assert.match(declarationFor(f).header,/^Private Sub Slider1_MouseDown\(ByVal Button As Integer, ByVal Shift As Integer, ByVal x As Single, ByVal y(?: As Single)?\)/);
});

test('the first public procedure of each kind of object is found at its own vtable offset',()=>{
  const first={Class:0x1c,Form:0x6f8,MDIForm:0x6f8,UserControl:0x7a4,UserDocument:0x770,PropertyPage:0x710};
  const le=n=>[...word(n&0xffff),...word(n>>>16)];
  for (const [kind,offset] of Object.entries(first)) {
    const b=new ImageBuilder({title:'Tables'}), names=b.numbers([b.ansi('steps')]);
    // One type-list record: Sub (ByVal steps As Long), public, at the first slot.
    const at=b.put(b.reserve(0x24),[1<<2,0,...word(offset|1),0xff,0xff,0,0,...le(0),...le(0x60030000),...le(names),...Array(12).fill(0),0x1e,8]);
    const o=b.object({name:'Thing',kind:kind==='Class'?kind:'Form',methods:[{name:'Spin',body:c=>c.leave(8)}],controls:kind==='Class'?[]:[{name:kind,className:kind,id:0}]});
    b.number(o.info+0xc,b.numbers([0,o.info,0xffffffff,0,0,0,b.numbers([at]),0,0,0,0,0,0,0,0,0]));
    const r=run(b.build()), row=r.table('prototypes');
    assert.deepEqual(row.map(p=>[p.kind,p.scope,p.name,p.parameters]),[['Sub','Public','Spin','ByVal steps As Long']],kind);
    assert.ok(r.read('review-utf8/'+r.rows[0].file).includes('\r\nPublic Sub Spin(ByVal steps As Long)\r\n'),kind);
  }
});

test('a module function that returns through a pointer does not show the pointer as a parameter',()=>{
  const of=(list,argBytes)=>{ const {s,f}=interpreted(list,{argBytes});applyPrototypes(s,[],'cp1252');return declarationFor(f).header; };
  assert.match(of([['ExitProcCb',16]],12),/^Public Function Work\(arg_10\) As Variant/);
  assert.match(of([['ExitProcCb',16]],8),/^Public Function Work\(\) As Variant/);
  assert.match(of([['ExitProcCb',24]],12),/^Public Function Work\(arg_10\) ' result of 24 bytes/);
});

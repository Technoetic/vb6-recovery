// The written project file and the names of the source files, for each kind of
// project and object. Every image is a parser fixture that exists in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import {projectLines} from '../lib/inventory.mjs';

const temp=workspace('vb6-project-');
let runs=0;
const run=(bytes,prepare)=>recoverImage(temp,'run-'+(++runs),bytes,{},prepare);
const empty=c=>c.leave(4);
const designers=['Form','MDIForm','UserControl','UserDocument','PropertyPage'];
// objects: [name, kind]. A designer is known by the control that stands for the object itself.
function image(title,objects,{dll=false,main}={}) {
  const b=new ImageBuilder({title});
  for (const [name,kind] of objects) {
    const own=designers.includes(kind);
    b.object({name,kind:own?'Form':kind,methods:[{name:kind==='Module'?null:'Work',key:name,body:kind==='Module'?c=>c.leave():empty}],
      controls:own?[{name:kind,className:kind,id:0}]:[]});
  }
  const bytes=b.build(), header=bytes.indexOf('VB5!');
  if (dll) bytes.writeUInt16LE(0x2000,bytes.readUInt32LE(60)+22);
  if (main) bytes.writeUInt32LE(b.at(main),header+0x2c);
  return bytes;
}
const project=r=>r.read('review-utf8/Project.vbp');
const written=r=>fs.readdirSync(path.join(r.dir,'review-utf8')).filter(f=>f!=='Project.vbp').sort();
const lines=(...l)=>l.join('\r\n')+'\r\n';

test('a program lists its files in object order, its name and Sub Main',()=>{
  const r=run(image('Shop',[['Tools','Module'],['Order','Class'],['Desk','MDIForm'],['Entry','Form']],{main:'Tools'}));
  assert.equal(project(r),lines('Type=Exe','Module=Tools; Tools.bas','Class=Order; Order.cls','Form=Desk.frm','Form=Entry.frm',
    'Name="Shop"','Startup="Sub Main"'));
  assert.deepEqual(written(r),['Desk.frm','Entry.frm','Order.cls','Tools.bas']);
  assert.equal(r.rows.find(q=>q.file==='Tools.bas').name,'Main');
  assert.equal(r.read('vb6-cp949/Project.vbp'),project(r));
});

test('a program that starts with a form names no start procedure',()=>{
  assert.equal(project(run(image('Shop',[['Entry','Form'],['Tools','Module']]))),
    lines('Type=Exe','Form=Entry.frm','Module=Tools; Tools.bas','Name="Shop"'));
});

test('a library is an ActiveX DLL, and with a user control an ActiveX control',()=>{
  const dll=run(image('Books',[['Ledger','Class'],['Page','UserDocument']],{dll:true}));
  assert.equal(project(dll),lines('Type=OleDll','Class=Ledger; Ledger.cls','UserDocument=Page.dob','Name="Books"'));
  assert.deepEqual(written(dll),['Ledger.cls','Page.dob']);
  const control=run(image('Dials',[['Dial','UserControl'],['Sheet','PropertyPage'],['Tools','Module']],{dll:true}));
  assert.equal(project(control),lines('Type=Control','UserControl=Dial.ctl','PropertyPage=Sheet.pag','Module=Tools; Tools.bas','Name="Dials"'));
  assert.deepEqual(written(control),['Dial.ctl','Sheet.pag','Tools.bas']);
  // A program may hold a private user control and stays a program.
  assert.match(project(run(image('Shop',[['Dial','UserControl']]))),/^Type=Exe\r\nUserControl=Dial\.ctl\r\n/);
});

test('an ActiveX program is known by its type library, and every kind keeps its start procedure',()=>{
  const [head]=projectLines({project:{projectName:'Shop'},img:{resources:[{type:'TYPELIB'}]}},[],'cp1252');
  assert.equal(head,'Type=OleExe');
  const books=image('Books',[['Ledger','Class'],['Tools','Module']],{dll:true,main:'Tools'});
  assert.equal(project(run(books)),lines('Type=OleDll','Class=Ledger; Ledger.cls','Module=Tools; Tools.bas','Name="Books"','Startup="Sub Main"'));
});

test('each file starts with the header of its kind and carries its name',()=>{
  const r=run(image('Kinds',[...designers.map(k=>['My'+k,k]),['MyClass','Class'],['MyModule','Module']]));
  const extension={Form:'frm',MDIForm:'frm',UserControl:'ctl',UserDocument:'dob',PropertyPage:'pag'};
  for (const kind of designers) {
    assert.equal(r.table('objects').find(o=>o.originalName==='My'+kind).kind,kind);
    assert.ok(r.read(`review-utf8/My${kind}.${extension[kind]}`).startsWith(
      lines('VERSION 5.00',`Begin VB.${kind} My${kind}`,'End',`Attribute VB_Name = "My${kind}"`)),kind);
  }
  assert.ok(r.read('review-utf8/MyClass.cls').startsWith(lines('VERSION 1.0 CLASS','BEGIN',"  MultiUse = -1  'True",'END','Attribute VB_Name = "MyClass"')));
  assert.ok(r.read('review-utf8/MyModule.bas').startsWith(lines('Attribute VB_Name = "MyModule"')));
});

test('a DLL function is declared as a comment in the module that calls it, and nowhere else',()=>{
  const b=new ImageBuilder({title:'Api'});
  const entry=b.numbers([b.ansi('kernel32'),b.ansi('Beep')]), list=b.numbers([7,entry]), stub=b.reserve(16);
  const call=c=>{
    const next=0x400000+Math.ceil(b.next.code/16)*16+c.bytes.length+5, to=Buffer.alloc(4);
    to.writeInt32LE(stub-next);
    return c.raw(0xe8,...to);
  };
  b.object({name:'Quiet',kind:'Class',methods:[{name:'Rest',body:empty}]});
  b.object({name:'Sounds',methods:[{key:'Beeps',body:c=>call(c.enter()).leave()}]});
  const bytes=b.build(), info=bytes.readUInt32LE(bytes.indexOf('VB5!')+0x30)-0x400000;
  bytes.writeUInt32LE(list,info+0x234);bytes.writeUInt32LE(1,info+0x238);
  // The engine looks for the stub of a Declare in executable sections only, and there are none here.
  const r=run(bytes,s=>s.an.declareStubs.set(stub,s.project.declares[0]));
  assert.ok(r.read('review-utf8/Sounds.bas').split('\r\n').includes("' Unverified signature: Private Declare Function Beep Lib \"kernel32\" (...)"));
  assert.doesNotMatch(r.read('review-utf8/Quiet.cls'),/Declare/);
  assert.deepEqual(r.table('declarations').map(d=>[d.library,d.member]),[['kernel32','Beep']]);
});

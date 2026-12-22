// Which type library files are read, how often, and what each of them is said to be.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {codepage,enrich,openProject,systemLibraries} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {addr,hash} from '../lib/files.mjs';
import {workspace} from './support/run.mjs';

const temp=workspace('vb6-search-'), windows={skip:process.platform!=='win32'}, guid=n=>`{${n}BCDEF01-1234-0000-0000-00000000000A}`;
// A type library with a name, its own id and one class.
function library(name,own=guid(1),named=guid(2)) {
  const head=Buffer.alloc(0x54+4+15*16), type=Buffer.alloc(0x64), ids=Buffer.alloc(48), text=Buffer.alloc(12+name.length);
  [own,named].forEach((g,i)=>{const b=Buffer.from(g.replace(/[{}-]/g,''),'hex');b.subarray(0,4).reverse();b.subarray(4,6).reverse();b.subarray(6,8).reverse();b.copy(ids,24*i);});
  type.writeUInt32LE(5,0);
  for (const at of [0x34,0x3c,0x54]) type.writeInt32LE(-1,at);
  type.writeInt32LE(24,0x2c);text[8]=name.length;text.write(name,12,'latin1');
  head.writeUInt32LE(0x5446534d,0);head.writeUInt32LE(1,0x20);head.writeUInt32LE(0x30002,0x18);
  for (let i=0;i<15;i++) head.writeInt32LE(-1,0x58+16*i);
  let at=head.length;
  for (const [i,part] of [[0,type],[5,ids],[7,text]]) {head.writeInt32LE(at,0x58+16*i);head.writeInt32LE(part.length,0x5c+16*i);at+=part.length;}
  return Buffer.concat([head,type,ids,text]);
}
let n=0;
const save=(bytes,...names)=>{const file=path.join(temp,'dir-'+(++n),...names);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);return file;};
function read(opts,components=[],change) {
  const {s}=openProject(example('native')), loaded=[];
  s.loadTypeLib=bytes=>{loaded.push(hash(Buffer.from(bytes)));change?.(s);};
  s.project.components=components;
  return {...enrich(s,{system:false,...opts}),loaded,s};
}

test('a library is described by its name, ids and version, and read once',()=>{
  const bytes=library('Books'), file=save(bytes,'a.tlb'), copy=save(bytes,'b.tlb'), other=save(library('Other',guid(3),guid(4)),'c.tlb');
  const part=(id,raw)=>({guid:id,name:'x',file:'',raw}), parts=[part(guid(1).toLowerCase(),['one']),part(guid(2),['two','three']),part(guid(5),[]),part('',[])];
  const r=read({libs:[file,copy,other]},parts);
  assert.deepEqual(r.loaded.length,2);
  assert.deepEqual(r.libs[0],{source:'explicit',sha256:hash(bytes),name:'Books',guid:guid(1),version:'2.3',types:1,matchedComponents:2,componentIds:[guid(1),guid(2)],status:'parsed'});
  assert.deepEqual(r.libs.map(l=>[l.name,l.matchedComponents]),[['Books',2],['Other',0]]);
  // A class keeps the interfaces of the components that have its id.
  assert.deepEqual(r.classes.map(c=>[c.clsid,c.controls]),[[guid(2),['two','three']],[guid(4),[]]]);
});
test('a library that was asked for must be readable',()=>{
  assert.throws(()=>read({libs:[save(Buffer.from('no library'),'a.tlb')]}),{code:'LIBRARY'});
  assert.throws(()=>read({libs:[path.join(temp,'absent.tlb')]}));
  const empty=library('Empty');empty.writeUInt32LE(0,0x20);
  assert.throws(()=>read({libs:[save(empty,'a.tlb')]}),{code:'LIBRARY'});
});
test('a control file is looked for only by a plain name with an id',()=>{
  const dir=path.dirname(save(library('Dial'),'Dial.ocx')), found=c=>read({libraryDirs:[dir]},[{name:'x',raw:[],guid:guid(1),...c}]).libs.map(l=>[l.source,l.status]);
  const parsed=[['component-directory','parsed']];
  assert.deepEqual([found({file:'Dial.ocx'}),found({file:'DIAL.OCX',guid:guid(2).toLowerCase()})],process.platform==='win32'?[parsed,parsed]:[parsed,parsed]);
  assert.deepEqual(found({file:'Dial.ocx',guid:guid(7)}),[['component-directory','guid-mismatch']]);
  for (const c of [{file:'Dial.ocx',guid:''},{file:'Dial.dll'},{file:'..\\Dial.ocx'},{file:'x/Dial.ocx'},{file:'.ocx'},{file:'Knob.ocx'},{file:undefined}]) assert.deepEqual(found(c),[],JSON.stringify(c));
  // Two components that name one file: either id is enough.
  const two=read({libraryDirs:[dir]},[{name:'x',raw:[],guid:guid(7),file:'Dial.ocx'},{name:'y',raw:[],guid:guid(1),file:'dial.ocx'}]).libs;
  assert.deepEqual(two.map(l=>l.status),['parsed']);
  assert.throws(()=>read({libraryDirs:[path.join(temp,'absent')]}),{code:'LIBRARY'});
  assert.deepEqual(read({libraryDirs:[path.dirname(save(Buffer.from('damaged'),'Dial.ocx'))]},[{name:'x',raw:[],guid:guid(1),file:'Dial.ocx'}]).libs.map(l=>l.status),['unreadable']);
});
test('the database library of Windows is taken only under its own name',windows,()=>{
  const key='CommonProgramFiles(x86)', before=process.env[key];
  const at=name=>{process.env[key]=path.dirname(path.dirname(path.dirname(save(library(name),'System','ado','msado15.dll'))));return read({system:true}).libs.filter(l=>l.source==='windows-ado').map(l=>[l.status,l.name]);};
  try {
    assert.deepEqual([at('ADODB'),at('adodb')],[[['parsed','ADODB']],[['parsed','adodb']]]);
    assert.deepEqual(at('Other'),[['unreadable',undefined]]);
    assert.equal(systemLibraries(true).length,1);
    assert.deepEqual(systemLibraries(false),[]);
    process.env[key]=temp;
    assert.deepEqual(systemLibraries(true),[]);
    process.env[key]='\\\\server\\share';
    assert.deepEqual(systemLibraries(true),[]);
  } finally {if (before===undefined) delete process.env[key];else process.env[key]=before;}
});
test('a name from a library is listed, and refused when the module has it already',()=>{
  const file=save(library('Names'),'a.tlb');
  const renamed=(name,more)=>{
    const {renames,s}=read({libs:[file]},[],s=>{const [f]=s.an.funcs;f.name=name;f.fullName='A.'+name;if (more) s.an.funcs.push({...f,va:9,name:more});});
    return [renames.map(r=>r.slice(2)),s.an.funcs[0].name,s.an.funcs[0].fullName];
  };
  const {s}=openProject(example('native')), [old]=s.an.funcs;
  assert.deepEqual(renamed('Turned'),[[['Turned','library']],'Turned','A.Turned']);
  assert.deepEqual(renamed(old.name),[[],old.name,'A.'+old.name]);
  assert.deepEqual(read({libs:[file]},[],q=>{q.an.funcs[0].name='Turned';}).renames,[[addr(old.va),old.name,'Turned','library']]);
});

test('the language of a file selects its code page, then the forms do, then the western one',()=>{
  const pages={1042:'cp949',1041:'cp932',2052:'cp936',4100:'cp936',1028:'cp950',3076:'cp950',1049:'cp1251',1058:'cp1251',1045:'cp1250',1029:'cp1250',1032:'cp1253',1055:'cp1254',1037:'cp1255',1025:'cp1256',1061:'cp1257',1066:'cp1258',1054:'cp874'};
  for (const [lcid,page] of Object.entries(pages)) assert.equal(codepage(+lcid,'auto',['shift_jis']),page,lcid);
  assert.equal(codepage(0x10000+1042),'cp949');
  assert.deepEqual([codepage(1033),codepage(1033,'auto',['gbk']),codepage(1033,'auto',['gbk','big5','big5']),codepage(1033,'auto',['utf-8']),codepage(1042,'cp932')],['cp1252','cp936','cp950','cp1252','cp932']);
  assert.throws(()=>codepage(1033,'cp1'),{code:'OPTION'});
});

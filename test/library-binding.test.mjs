// Names that a type library gives to the events of a control, and the files it may come from.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {argumentSlots,bindEvents,enrich,openProject,preflight,retryForm} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {workspace} from './support/run.mjs';

test('the parameters of an event take the slots of their types',()=>{
  for (const [type,slots] of [['Integer',1],['Long',1],['String',1],['Object',1],['Double',2],['Currency',2],['Date',2],['Variant',4]])
    assert.equal(argumentSlots(['Value As '+type]),slots,type);
  assert.equal(argumentSlots([]),0);
  assert.equal(argumentSlots(['Day As Date','Row As Long','Text As Variant']),7);
});

// One control whose events come from a library. slots: how many argument slots each handler takes.
const cls='{10000000-1234-0000-0000-000000000000}', id='{20000000-1234-0000-0000-000000000000}';
function bind(events,slots,others=[]) {
  const funcs=[...slots.map((n,i)=>({va:i+1,ctl:'Dial',kind:'event',event:'Event'+(9+i),name:'Dial_Event'+(9+i),obj:0,argBytes:4+4*n})),
    ...others.map(([obj,name],i)=>({va:100+i,kind:'method',name,obj,argBytes:4}))];
  const ctl={name:'Dial',className:'Dial',eventCount:9+events.length,eventGuid:id,events:slots.map((_,i)=>({targetVA:i+1,slot:9+i}))};
  const s={project:{objects:[{name:'A',index:0,controls:[ctl]},{name:'B',index:1,controls:[]}],components:[{guid:cls,name:'Dial',raw:[id]}]},
    forms:new Map([[0,{controls:[{name:'Dial',className:'Lib.Dial'}]}]]),pcode:new Map(),an:{funcs,funcByVA:new Map(funcs.map(f=>[f.va,f]))}};
  const rows=bindEvents(s,[{clsid:cls,name:'Dial',events:events.map(e=>e[0]),eventParams:events.map(e=>e.slice(1))}]);
  return {names:funcs.slice(0,slots.length).map(f=>f.name),verdicts:rows.map(r=>r.at(-1)),counts:rows.map(r=>r.slice(4,6)),funcs};
}
test('an event with a Date fits a handler with two slots for it',()=>{
  const right=bind([['Chosen','Day As Date']],[2]), wrong=bind([['Chosen','Day As Date']],[1]);
  assert.deepEqual([right.names,right.verdicts,right.counts],[['Dial_Chosen'],['bound'],[[2,2]]]);
  assert.deepEqual(right.funcs[0].eventParams,['Day As Date']);
  assert.deepEqual([wrong.names,wrong.verdicts,wrong.counts],[['Dial_Event9'],['arity-mismatch'],[[1,2]]]);
});
test('a name that the module already has is given to no second handler',()=>{
  // The library names two events alike: the first handler gets the name.
  const twice=bind([['Turned','By As Long'],['turned','By As Long']],[1,1]);
  assert.deepEqual([twice.names,twice.verdicts],[['Dial_Turned','Dial_Event10'],['bound','duplicate']]);
  // Another procedure of the module has the name, whatever its letters.
  const held=bind([['Turned','By As Long']],[1],[[0,'DIAL_TURNED']]);
  assert.deepEqual([held.names,held.verdicts],[['Dial_Event9'],['duplicate']]);
  const elsewhere=bind([['Turned','By As Long']],[1],[[1,'Dial_Turned']]);
  assert.deepEqual([elsewhere.names,elsewhere.verdicts],[['Dial_Turned'],['bound']]);
});

test('a second reading of a form that has fewer controls is not taken',()=>{
  const control=(name,partial)=>({name,typeCode:5,cId:name.length,partial});
  const original={controls:[control('One',true),control('Three',false)],errors:['cut'],frm:'first'};
  const less={controls:[control('One',false)],errors:[],frm:'less'};
  const full={controls:[control('One',false),control('Three',false)],errors:[],frm:'full'};
  const read=parses=>{
    const g={o:{index:0},form:original,file:'A.frm'}, audit=[];
    retryForm({forms:new Map()},g,'cp949',{forms:(...r)=>audit.push(r)},(_img,_p,_o,_cp,_from,trial)=>parses[trial]);
    return [g.form.frm,audit];
  };
  assert.deepEqual(read({1:less}),['first',[]]);
  assert.deepEqual(read({1:less,2:full}),['full',[['A.frm',2,2,2,1,0,1,0]]]);
});

test('sections that together claim more than twice the file are refused',()=>{
  // Every section may lie in the file and still cover the same bytes again and again.
  const bytes=Buffer.concat([example('native'),Buffer.alloc(4096)]), pe=bytes.readUInt32LE(60);
  const table=pe+24+bytes.readUInt16LE(pe+20), count=bytes.readUInt16LE(pe+6);
  const spare=n=>{
    const copy=Buffer.from(bytes);
    let total=0;
    for (let i=0;i<count;i++) total+=copy.readUInt32LE(table+40*i+16);
    // The added section fills the sum up to n bytes past twice the length.
    copy.writeUInt16LE(count+1,pe+6);
    const at=table+40*count, size=2*copy.length-total+n, whole=copy.length-512;
    assert.ok(size>0 && at+80<=0x400,'no room for another section');
    copy.fill(0,at,at+80);
    copy.writeUInt32LE(Math.min(size,whole),at+16);copy.writeUInt32LE(512,at+20);
    if (size>whole) {copy.writeUInt16LE(count+2,pe+6);copy.writeUInt32LE(size-whole,at+56);copy.writeUInt32LE(512,at+60);}
    return copy;
  };
  assert.equal(preflight(spare(0)).n,1);
  assert.throws(()=>preflight(spare(1)),{code:'FORMAT',message:'Invalid section extents.'});
  // The file was cut: its last section ends one byte behind the end.
  assert.equal(preflight(example('native')).n,1);
  assert.throws(()=>preflight(example('native').subarray(0,-1)),{code:'FORMAT',message:'Invalid section extents.'});
});

// A type library with one class: the header, fifteen segments, the class and two ids.
function library(own,named) {
  const head=Buffer.alloc(0x54+4+15*16), type=Buffer.alloc(0x64), ids=Buffer.alloc(48);
  [own,named].forEach((g,i)=>{const b=Buffer.from(g.replace(/[{}-]/g,''),'hex');b.subarray(0,4).reverse();b.subarray(4,6).reverse();b.subarray(6,8).reverse();b.copy(ids,24*i);});
  type.writeUInt32LE(5,0);
  for (const at of [0x34,0x3c,0x54]) type.writeInt32LE(-1,at);
  type.writeInt32LE(24,0x2c);
  head.writeUInt32LE(0x5446534d,0);head.writeUInt32LE(1,0x20);
  for (let i=0;i<15;i++) head.writeInt32LE(-1,0x58+16*i);
  head.writeInt32LE(head.length,0x58);head.writeInt32LE(type.length,0x5c);
  head.writeInt32LE(head.length+type.length,0x58+16*5);head.writeInt32LE(ids.length,0x5c+16*5);
  return Buffer.concat([head,type,ids]);
}
test('a control file whose ids are not those of the program is left out',()=>{
  const temp=workspace('vb6-library-'), other='{30000000-1234-0000-0000-000000000000}', third='{40000000-1234-0000-0000-000000000000}';
  let n=0;
  const read=(...files)=>{
    const {s}=openProject(example('native')), loaded=[], dirs=files.map(bytes=>{
      const dir=path.join(temp,'dir-'+(++n));
      fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'Dial.ocx'),bytes);
      return dir;
    });
    s.loadTypeLib=bytes=>loaded.push(bytes.length);
    s.project.components=[{name:'Dial',file:'Dial.ocx',guid:cls,raw:[id]}];
    return [enrich(s,{libraryDirs:dirs,system:false}).libs.map(l=>l.status),loaded.length];
  };
  // Either the library or one of its classes has the id that the program names.
  assert.deepEqual(read(library(cls,other)),[['parsed'],1]);
  assert.deepEqual(read(library(other,cls)),[['parsed'],1]);
  assert.deepEqual(read(library(other,third)),[['guid-mismatch'],0]);
  // The search goes on after a file that does not fit and ends with one that does.
  assert.deepEqual(read(library(other,third),library(other,cls),library(cls,third)),[['guid-mismatch','parsed'],1]);
});

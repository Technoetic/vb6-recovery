// What stands between a proposed change and the review copy: the binding of an
// edit file, the flags of doubtful lines and the names taken from a library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {controlsFor,engine,preflight} from '../lib/engine.mjs';
import {checkEngine,hash} from '../lib/files.mjs';
import {restore} from '../lib/review.mjs';
import {ImageBuilder} from './support/image.mjs';
import {assemble} from './support/pcode.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-guards-');
let runs=0;
const run=(bytes,prepare,options)=>recoverImage(temp,'run-'+(++runs),bytes,options,prepare);
const fixed=samples.repairs();
// Replaces the printed lines of one procedure, as another engine result would.
const prints=(at,...text)=>s=>{
  const decompile=s.decompile.bind(s);
  s.decompile=va=>{
    const doc=decompile(va);
    if (va===at) doc.lines=text.map((t,i)=>({va:va+i,indent:1,kind:/^\w+:$/.test(t)?'label':undefined,text:t}));
    return doc;
  };
};
const flagged=(r,kind)=>r.table('issues').filter(i=>i.kind===kind).map(i=>[r.line(i.file,i.line).trim(),+i.line]);

const clean=samples.clean();
const first=run(clean.bytes), id=first.row('First').id;
const line=first.table('lines').filter(l=>l.procedure===id)[0];
const edit={procedure:id,line:+line.bodyLine,va:line.va,before:line.before,text:'Kill "three"'};
const replay=(change,edits=[edit])=>{
  const file=path.join(temp,'edits-'+(++runs)+'.json');
  fs.writeFileSync(file,JSON.stringify({schema:'vb6-recovery/edits/1',input:hash(clean.bytes),engine:checkEngine().sha256,edits,...change}));
  return run(clean.bytes,undefined,{edits:file});
};
test('an edit file made with another version of the engine is refused',()=>{
  assert.deepEqual(replay({}).body('First'),['Kill "three"','Kill "two"']);
  for (const change of [{engine:hash('another engine')},{engine:undefined},{input:hash('another file')},{schema:'vb6-recovery/edits/2'}])
    assert.throws(()=>replay(change),{code:'EDIT',message:/input- and engine-bound/},JSON.stringify(change));
});
test('two edits of one line are refused, whatever they say',()=>{
  assert.throws(()=>replay({},[edit,{...edit,text:'Kill "four"'}]),{code:'EDIT',message:/same line/});
  assert.throws(()=>replay({},[edit,edit]),{code:'EDIT',message:/same line/});
  const next={...edit,line:edit.line+1,va:first.table('lines').filter(l=>l.procedure===id)[1].va,before:hash('Kill "two"'),text:'Kill "four"'};
  assert.deepEqual(replay({},[next,edit]).body('First'),['Kill "three"','Kill "four"']);
});

test('a line with a hidden control character is cleaned and flagged on that line',()=>{
  const r=run(clean.bytes,prints(clean.at('First'),'Kill "one"','Kill "a\u202eb"','Kill "two"'));
  assert.deepEqual(r.body('First'),['Kill "one"','Kill "a b"','Kill "two"']);
  assert.deepEqual(flagged(r,'embedded-control'),[['Kill "a b"',r.row('First').start+2]]);
});

test('a jump without its label is flagged on the line of the jump',()=>{
  const r=run(clean.bytes,prints(clean.at('First'),'Kill "one"','GoTo Elsewhere','Kill "two"'));
  assert.deepEqual(flagged(r,'branch-target'),[['GoTo Elsewhere',r.row('First').start+2]]);
});

test('a variable that is set to something else no longer names the members of a control',()=>{
  const at=fixed.at('Go_Click');
  const body=(...text)=>run(fixed.bytes,s=>{samples.entryForm(s);prints(at,...text)(s);}).body('Go_Click');
  assert.deepEqual(body('Set var_24 = Me.Title','var_38 = var_24.DispID_10001'),['Set var_24 = Me.Title','var_38 = var_24.Index']);
  // Without Set the variable holds a value, not the control.
  assert.equal(body('Set var_24 = Me.Title','var_24 = var_30','var_38 = var_24.DispID_10001').at(-1),'var_38 = var_24.DispID_10001');
});

test('a control name that the form or the libraries use for two classes names no member',()=>{
  const at=fixed.at('Go_Click'), body=more=>run(fixed.bytes,s=>{
    samples.entryForm(s);
    const [form]=s.forms.values();
    form.controls.push(...more.map(className=>({...form.controls[1],className,cId:9})));
    prints(at,'Set var_24 = Me.Title','var_38 = var_24.DispID_10001')(s);
  }).body('Go_Click').at(-1);
  assert.equal(body(['VB.TextBox']),'var_38 = var_24.Index');
  assert.equal(body(['VB.Label']),'var_38 = var_24.DispID_10001');
  const [one,two]=['{A}','{B}'].map(id=>({clsid:id,name:'Grid',controls:[id]}));
  const table=(...ids)=>controlsFor({form:{controls:[{name:'G',className:'Lib.Grid'}]},o:{controls:ids.map(eventGuid=>({name:'G',className:'x',eventGuid}))}},[one,two]).get('G');
  assert.equal(table('{A}'),one);
  assert.equal(table('{A}','{A}'),one);
  assert.ok(!table('{A}','{B}'));
});

test('a statement printed after Resume is flagged, a block end or a label is not',()=>{
  const after=(text,kind)=>restore([{va:1,text:'Resume Next',indent:1},{va:2,text,kind,indent:1}],
    {targets:new Set(),calls:new Map(),handlers:{inserts:new Map(),sites:new Map([[0,{kind:'Resume',text:'Resume Next'}]])}}).issues;
  assert.deepEqual(after('Kill "late"'),[[1,'error-handler']]);
  for (const text of ['End If','Else','ElseIf var_8 Then','Case 2','Loop','Next var_8','Wend','Exit Sub']) assert.deepEqual(after(text),[],text);
  assert.deepEqual(after('Label_2:','label'),[]);
});

test('an event of an unknown control keeps its number and is flagged',()=>{
  const bytes=Buffer.from(fixed.bytes), h=engine().classByName('TextBox').eventsGuid.replace(/[{}-]/g,'');
  const id=Buffer.from(h,'hex'), at=bytes.indexOf(Buffer.concat([id.subarray(0,4).reverse(),id.subarray(4,6).reverse(),id.subarray(6,8).reverse(),id.subarray(8)]));
  assert.ok(at>0);
  bytes[at+15]^=0x5a;
  const r=run(bytes);
  assert.deepEqual(r.rows.filter(q=>q.issues.includes('generated-event')).map(q=>[q.file,q.name.replace(/\d+$/,'#')]),[['Entry.frm','Title_Event#']]);
});

test('a variable of an object whose type is a guess is flagged on its declaration',()=>{
  const b=new ImageBuilder({title:'Data',pcode:true});
  // Two bytes move into the object: that fits an Integer and a Boolean.
  b.object({name:'Rates',kind:'Class',methods:[{name:'Keep',body:{bytes:[...assemble([['FLdI2',-0x92],['FMemStI2',8,0x34],['ExitProcHresult']])],argumentBytes:4}}]});
  const r=run(b.build());
  assert.deepEqual(r.body('Keep').at(-1),'m_34 = var_92');
  assert.deepEqual(r.table('issues').filter(i=>!i.procedure).map(i=>[r.line(i.file,i.line),i.kind]),[["Private m_34 As Integer ' or Boolean",'inferred-declaration']]);
});

test('a line number without a line of its own is counted against its procedure',()=>{
  const b=new ImageBuilder({title:'Numbers'}), record=b.reserve(0x40);
  // The error record says: statement 2 is line 10, statement 3 is line 20. The code has two statements.
  b.short(record,0x40);b.short(record+2,0x14);b.number(record+24,record+0x20);
  const body=last=>c=>{ c.enter().set(-0x14,record).set(-4,1).set(-4,2).push(b.text('one')).runtime('rtcKillFiles');
    return (last?c.set(-4,3).push(b.text('two')).runtime('rtcKillFiles'):c).leave(4); };
  [3,0,0,10,20].forEach((n,i)=>b.short(record+0x20+2*i,n));
  b.object({name:'Tidy',kind:'Class',methods:[{name:'Short',body:body(false)},{name:'Whole',body:body(true)}]});
  const r=run(b.build());
  assert.deepEqual([r.body('Short'),r.flags('Short')],[['10:','Kill "one"'],['missing-line-number']]);
  assert.deepEqual([r.body('Whole'),r.flags('Whole')],[['10:','Kill "one"','20:','Kill "two"'],[]]);
});

test('a library that would give two procedures of a module one name renames neither',()=>{
  // An empty type library: the header, fifteen segments and one class.
  const type=Buffer.alloc(0x64), head=Buffer.alloc(0x54+4+15*16);
  type.writeUInt32LE(5,0);
  for (const at of [0x2c,0x34,0x3c]) type.writeInt32LE(-1,at);
  head.writeUInt32LE(0x5446534d,0);head.writeUInt32LE(1,0x20);
  for (let i=0;i<15;i++) head.writeInt32LE(-1,0x58+16*i);
  head.writeInt32LE(head.length,0x58);head.writeInt32LE(type.length,0x5c);
  const file=path.join(temp,'names.tlb');
  fs.writeFileSync(file,Buffer.concat([head,type]));
  const named=name=>run(clean.bytes,s=>{s.loadTypeLib=()=>{s.an.funcByVA.get(clean.at('First')).name=name;};},{libs:[file]});
  const taken=named('Second'), free=named('Third');
  assert.deepEqual(taken.rows.map(q=>[q.name,q.issues]),[['First',[]],['Second',[]]]);
  assert.deepEqual(taken.table('libraryNames').map(n=>[n.before,n.after,n.result]),[['First','Second','rejected']]);
  assert.deepEqual(free.rows.map(q=>q.name),['Third','Second']);
  assert.deepEqual(free.table('libraryNames').map(n=>n.result),['library']);
});

test('a code range that ends outside the image is refused before anything walks it',()=>{
  const bytes=Buffer.from(clean.bytes), info=bytes.readUInt32LE(bytes.indexOf('VB5!')+0x30)-0x400000;
  bytes.writeUInt32LE(0x400000+bytes.length,info+0x10);
  assert.equal(preflight(bytes).n,1);
  bytes.writeUInt32LE(0x400001+bytes.length,info+0x10);
  assert.throws(()=>preflight(bytes),{code:'FORMAT',message:/code range/});
});

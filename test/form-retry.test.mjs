// A second reading of a form replaces the first one only when it is the same
// form with fewer gaps, and a repaired line only the line it belongs to.
import test from 'node:test';
import assert from 'node:assert/strict';
import {repairForm,retryForm} from '../lib/engine.mjs';
import {hash} from '../lib/files.mjs';

const control=(name,more)=>({name,typeCode:5,cId:1,partial:false,...more});
const cut={controls:[control('One',{partial:true}),control('Two',{partial:true})],errors:['a','b'],frm:'first'};
const whole=(...changes)=>({controls:[control('One',changes[0]),control('Two',changes[1])],errors:[],frm:'second'});
// readings: what the parser gives for each way of reading, by its number.
function retry(readings,original=cut) {
  const asked=[], rows=[], g={o:{index:4,name:'Desk'},form:original,file:'Desk.frm'}, s={img:'image',project:'project',forms:new Map()};
  retryForm(s,g,'cp949',{forms:(...r)=>rows.push(r)},(img,project,o,codepage,decode,way)=>{
    asked.push(way);
    assert.deepEqual([img,project,o,decode],['image','project',g.o,undefined]);
    assert.equal(codepage,original.codepage||'euc-kr');
    if (!(way in readings)) throw new Error('not readable');
    return structuredClone(readings[way]);
  });
  return {text:g.form?.frm,kept:g.form===original,stored:s.forms.get(4)?.frm,rows,asked};
}

test('the ways to read a form are tried in a fixed order until one is better',()=>{
  assert.deepEqual(retry({}).asked,[1,2,4,3,5,6,7]);
  const r=retry({4:whole(),3:{...whole(),frm:'later'}});
  assert.deepEqual([r.asked,r.text,r.stored,r.rows],[[1,2,4],'second','second',[['Desk.frm',4,2,2,2,0,2,0]]]);
  assert.deepEqual(retry({1:whole()},{...cut,codepage:'shift_jis'}).rows.length,1);
});

test('a form without a gap is not read again',()=>{
  assert.deepEqual(retry({1:whole()},whole()).asked,[]);
  assert.deepEqual(retry({1:whole()},undefined).asked.length>0,true);
  const none={rows:[]}, g={o:{index:0},form:undefined};
  retryForm({forms:new Map()},g,'cp949',{forms:r=>none.rows.push(r)},()=>assert.fail('nothing to read'));
  assert.deepEqual([g.form,none.rows],[undefined,[]]);
  // One error or one control read in part is a gap.
  assert.deepEqual(retry({1:whole()},{...whole(),errors:['a'],frm:'first'}).text,'second');
  assert.deepEqual(retry({1:whole()},{...whole({partial:true}),frm:'first'}).text,'second');
});

test('a second reading must hold the same controls in the same order',()=>{
  const taken=(...changes)=>!retry({1:whole(...changes)}).kept;
  assert.equal(taken({name:'ONE'}),true,'the letter case of a name says nothing');
  assert.equal(taken({name:'Two'},{name:'One'}),false,'exchanged names');
  assert.equal(taken({},{name:'Three'}),false,'another name');
  assert.equal(taken({},{typeCode:6}),false,'another kind of control');
  assert.equal(taken({cId:9}),false,'another number');
  const longer={...whole(),controls:[...whole().controls,control('Three')]};
  assert.deepEqual(retry({1:longer}).rows,[['Desk.frm',1,2,3,2,0,2,0]]);
  assert.equal(retry({1:{...whole(),controls:[control('One')]}}).kept,true,'a control is missing');
});

test('a second reading must close a gap and open none',()=>{
  const gaps=(errors,partial)=>({...whole({partial:partial>0},{partial:partial>1}),errors:Array(errors).fill('x')});
  // The first reading has two errors and two controls that were read in part.
  const good=[[0,0],[0,2],[1,1],[1,2],[2,0],[2,1]], bad=[[2,2],[3,0],[3,2],[4,1]];
  for (const [errors,partial] of good) assert.equal(retry({1:gaps(errors,partial)}).kept,false,errors+' errors, '+partial+' in part');
  for (const [errors,partial] of bad) assert.equal(retry({1:gaps(errors,partial)}).kept,true,errors+' errors, '+partial+' in part');
  const third={...whole({partial:true},{partial:true}),controls:[...whole({partial:true},{partial:true}).controls,control('Three',{partial:true})]};
  assert.equal(retry({1:third}).kept,true,'one more control read in part');
  assert.equal(retry({1:{...whole(),frm:''}}).kept,true,'no text');
});

// Form data with the name Entry and one command button, as the compiler stores it.
const short=n=>Buffer.from([n&255,n>>8]);
function stored(name,type) {
  const rest=Buffer.concat([Buffer.from([0,1]),short(name.length),Buffer.from(name,'latin1'),Buffer.from([0,type])]);
  return Buffer.concat([short(rest.length+3),Buffer.from([0]),rest]);
}
const data=Buffer.concat([Buffer.alloc(0x40),stored('Entry',13),Buffer.from([255,1]),stored('Go',4),Buffer.from([255,2,4])]);
// lines: what the second reading prints.
function repair(raw,lines,{form={frm:'\ufffd',controls:[1,2]},cp='cp949'}={}) {
  const rows=[], seen=[], g={o:{name:'Entry',formDataVA:1,formDataSize:data.length},form,file:'Entry.frm'};
  const out=repairForm({img:{slice:()=>data},project:{lcid:1042,components:[]}},g,cp,raw,{changes:(...r)=>rows.push(r)},(s,q)=>{seen.push(q.form.controls.map(c=>c.name),q.file);return lines;});
  return {out,rows,seen};
}

test('a damaged line is replaced by the same line of the second reading only',()=>{
  const raw=['Caption = "\ufffd"','Tag = "kept"','Text = "\ufffd"','ToolTip = "\ufffd"'];
  const r=repair(raw,['Caption = "Go"','Tag = "other"','Value = "one"','ToolTip = "\ufffd\ufffd"']);
  assert.deepEqual(r.out,['Caption = "Go"',...raw.slice(1)]);
  assert.deepEqual(r.rows,[['','Entry.frm',1,1,'','form-codepage',hash(raw[0]),hash(r.out[0])]]);
  assert.deepEqual(r.seen,[['Entry','Go'],'Entry.frm']);
  // Another number of lines or controls means that the readings cannot be laid side by side.
  assert.deepEqual(repair(raw,['Caption = "Go"']).out,raw);
  assert.deepEqual(repair(raw,['Caption = "Go"',...raw.slice(1)],{form:{frm:'\ufffd',controls:[1]}}).out,raw);
  // Without a damaged character there is no second reading.
  const whole=repair(['Caption = "Go"'],['Caption = "Else"'],{form:{frm:'Caption',controls:[1,2]}});
  assert.deepEqual([whole.out,whole.seen],[['Caption = "Go"'],[]]);
});

test('a font name is shown in the code page of the file, other lines are not touched',()=>{
  const name=Buffer.from([0xb1,0xbc,0xb8,0xb2]).toString('latin1');
  const raw=['   Name            =   "'+name+'"  \'x','   Caption = "'+name+'"','   Name = ""','   FontName = "'+name+'"'], form={frm:'',controls:[]};
  const r=repair(raw,[],{form});
  assert.deepEqual(r.out,['   Name            =   "\uad74\ub9bc"  \'x',...raw.slice(1)]);
  assert.deepEqual(r.rows,[['','Entry.frm',1,1,'','form-codepage',hash(raw[0]),hash(r.out[0])]]);
  assert.deepEqual(repair(raw,[],{form,cp:'cp1252'}).rows,[]);
  // An object without a form keeps its lines, in a list of its own.
  const none=repair(raw,[],{form:null});
  assert.deepEqual([none.out,none.rows,none.out===raw],[raw,[],false]);
});

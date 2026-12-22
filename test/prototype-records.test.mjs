import test from 'node:test';
import assert from 'node:assert/strict';
import {declarationFor,incomplete,readRecord} from '../lib/prototypes.mjs';

// Memory with a bounds check and an allocator, as in prototypes.test.mjs, but with real GUIDs.
const base=0x400000, size=0x8000, end=base+size;
const le=(n,k=4)=>Array.from({length:k},(_,i)=>Math.floor((n>>>0)/2**(8*i))&255);
function memory() {
  const b=Buffer.alloc(size);
  let next=0x100;
  const at=(a,n)=>{assert.ok(a>=base && a+n<=end,'read outside');return a-base;};
  const m={b,isMapped:a=>a>=base && a<end,u8:a=>b.readUInt8(at(a,1)),u16:a=>b.readUInt16LE(at(a,2)),i16:a=>b.readInt16LE(at(a,2)),
    u32:a=>b.readUInt32LE(at(a,4)),i32:a=>b.readInt32LE(at(a,4)),
    cstr:(a,max)=>{let s='';for (let p=a-base;s.length<max && b[p];p++) s+=String.fromCharCode(b[p]);return s;},
    guid:a=>{const p=at(a,16), h=(o,n)=>b.readUIntLE(p+o,n).toString(16).padStart(2*n,'0'), x=b.subarray(p+8,p+16).toString('hex');
      return `{${h(0,4)}-${h(4,2)}-${h(6,2)}-${x.slice(0,4)}-${x.slice(4)}}`.toLowerCase();},
    put(...v) {next=(next+3)&~3;const p=next, list=v.flat();Buffer.from(list).copy(b,p);next+=Math.max(4,list.length);return base+p;},
    words:(...n)=>m.put(...n.map(v=>le(v))),text:s=>m.put([...Buffer.from(s+'\0','latin1')]),
    id(text) {const h=text.replace(/[{}-]/g,'');return m.put(le(parseInt(h.slice(0,8),16)),le(parseInt(h.slice(8,12),16),2),le(parseInt(h.slice(12,16),16),2),[...Buffer.from(h.slice(16),'hex')]);}};
  return m;
}
const session=(img,objects=[])=>({img,project:{objects,components:[]},forms:new Map(),pcode:new Map(),an:{funcs:[],funcByVA:new Map()}});
// types: the raw type list. head: single bytes of the record that differ from a good one.
function record(m,{kind=0,ret=false,names=[],types=[],count=names.length+ret,flags=+ret,slot=0x1d,target=0xffff,defaults=0,memid=kind?0x68030000:0x60030000,change={}}={}) {
  const list=m.words(...names.map(n=>n?m.text(n):0),0);
  const bytes=[count<<2|kind,flags,le(slot,2),le(target,2),0,0,le(defaults),le(memid),le(list),Array(12).fill(0),memid>>>16?0x1e:0,types].flat();
  for (const [k,v] of Object.entries(change)) bytes[k]=v;
  return m.put(bytes);
}
const show=(m,q)=>{const r=readRecord(session(m),record(m,q));return r && declarationFor({name:'P',signature:{...r,scope:'Public'}}).header.replace('Public ','');};

// Type numbers of a record: bit 5 is ByRef, bit 6 an array, bit 7 Optional.
const plain={3:'Boolean',5:'Byte',6:'Integer',8:'Long',0xa:'Single',0xb:'Double',0xc:'Date',0xd:'Currency',0xf:'Variant',0x10:'String',0x1a:'Long',0x1b:'Object'};
const width={Double:8,Date:8,Currency:8,Variant:16};
test('each type number is one type, passed by value or by reference, alone or as an array, with its width on the stack',()=>{
  const m=memory();
  for (let code=0;code<32;code++) {
    const type=plain[code];
    if (type===undefined) {
      if (![0x11,0x13,0x14,0x1c,0x1d].includes(code)) assert.equal(show(m,{names:['a'],types:[code]}),null,'number '+code);
      continue;
    }
    // The pad bytes put the next type of an array on a multiple of four.
    for (const [bits,text,bytes] of [[0,'ByVal a As '+type,width[type]||4],[0x20,'a As '+type,4],[0x60,'a() As '+type,4],[0x80,'Optional ByVal a As '+type,width[type]||4],[0xa0,'Optional a As '+type,4]]) {
      const q={names:['a','b'],types:[code|bits,...bits&0x40?[0,0]:[],8]};
      assert.equal(show(m,q),'Sub P('+text+', ByVal b As Long)',code+' '+bits);
      const r=readRecord(session(m),record(m,q));
      assert.deepEqual([r.params.map(p=>p.offset),r.bytes],[[12,12+bytes],4+bytes+4],code+' '+bits);
    }
    assert.equal(show(m,{ret:true,types:[code|0x20]}),'Function P() As '+type);
    assert.equal(show(m,{ret:true,types:[code|0x60]}),'Function P() As '+type+'()');
  }
});

const ids={'{A4C46780-499F-101B-BB78-00AA00383CBB}':'Collection','{BEF6E003-A874-101A-8BBA-00AA00300CAB}':'StdFont','{7BF80981-BF32-101A-8BBB-00AA00300CAB}':'StdPicture',
  '{00000000-0000-0000-C000-000000000046}':'IUnknown','{41A7D760-6018-11CF-9016-00AA0068841E}':'DataObject','{CBB76011-C508-11D1-A3E3-00A0C90AEA82}':'AsyncProperty',
  '{C4D651F2-7697-11D1-A1E9-00A0C90F2731}':'EventInfo','{33AD4EF1-6699-11CF-B70C-00AA0060D393}':'CommandButton','{38911D91-E448-11D0-84A3-00DD01104159}':'ComCtl3.CoolBar'};
test('an interface is named by its id, with the library when it is no part of Visual Basic',()=>{
  const m=memory(), face=(id,lib=0)=>m.words(lib,m.id(id),0,0);
  const said=(id,lib,code=0x1d)=>show(m,{names:['a','n'],types:[code,0,0,...le(face(id,lib)),8]});
  for (const [id,name] of Object.entries(ids)) for (const code of [0x1c,0x1d]) {
    const got=said(id,0,code);
    if (name.includes('.')) assert.match(got,/^Sub P\(ByVal a As \w+\.CoolBar, ByVal n As Long\)$/);
    else assert.equal(got,'Sub P(ByVal a As '+name+', ByVal n As Long)');
  }
  assert.equal(said('{12345678-0000-0000-0000-000000000000}'),"Sub P(ByVal a, ByVal n As Long) ' type not recorded: a");
});
test('a type number with an address takes it from the next multiple of four',()=>{
  const m=memory(), id=Object.keys(ids)[0], face=m.words(0,m.id(id),0,0);
  // The list starts at 0x21, so two, one, no or three pad bytes stand between the number and the address.
  for (const [n,pad] of [2,1,0,3].entries()) {
    const said=show(m,{names:[...'abc'].slice(0,n).concat('x','y'),types:[...Array(n).fill(8),0x1d,...Array(pad).fill(0),...le(face),6]});
    assert.match(said,/ByVal x As Collection, ByVal y As Integer\)$/,'after '+n);
  }
});

test('a class of the project is named as its object, an unknown type is a gap',()=>{
  const m=memory(), info=m.words(...Array(16).fill(0));
  const objects=[{index:0,name:'Clock',infoVA:info},{index:1,name:'Next',infoVA:info+4}];
  const said=(to,code)=>{const r=readRecord(session(m,objects),record(m,{ret:true,names:['a'],types:[code,0,0,...le(to),0x28]}));return r && [r.params[0].type,r.params[0].code,r.note];};
  assert.deepEqual(said(info,0x13),['Clock',undefined,undefined]);
  assert.deepEqual(said(info+4,0x13),['',0x13,'type not recorded: a'],'a reserved word is no name');
  assert.equal(said(info+8,0x13),null);
  assert.deepEqual(said(info,0x11),['',0x11,'type not recorded: a']);
  assert.deepEqual(said(0,0x14),['',0x14,'type not recorded: a']);
  assert.deepEqual(said(0,0x1d),['',0x1d,'type not recorded: a']);
  // The result and a parameter without a name.
  const both=show(m,{ret:true,names:['','b'],types:[0x11,0,0,0,0,0,0,8,0x31,0,0,0,0,0,0]});
  assert.equal(both,"Function P(ByVal arg_C, ByVal b As Long) ' type not recorded: arg_C, the result");
});

// One optional parameter of the type, or [type, stored value] pairs.
const code=type=>+Object.keys(plain).find(k=>plain[k]===type)|0x80;
const real=(v,n)=>{const b=Buffer.alloc(n);n===4?b.writeFloatLE(v):b.writeDoubleLE(v);return [...b];};
const text=s=>[...le(s.length,2),...Buffer.from(s,'utf16le')];
function stored(m,rows,more={}) {
  const values=rows.flatMap(([,vt,v])=>vt===undefined?[]:[...le(vt,2),...v]);
  const header=m.words(more.size??values.length,more.from??m.put(values.length?values:[0]));
  return show(m,{names:rows.map((_,i)=>'abcdef'[i]),types:rows.map(r=>code(r[0])),defaults:more.header??header,flags:(more.empty||0)<<2});
}
test('every kind of stored default value is written as Visual Basic writes it',()=>{
  const m=memory();
  for (const [type,vt,bytes,want] of [
    ['Integer',2,le(-5,2),'-5'],['Integer',2,le(32767,2),'32767'],['Long',3,le(-70000),'-70000'],['Long',3,le(5),'5'],
    ['Single',4,real(1.5,4),'1.5'],['Single',4,real(0.1,4),'0.1'],['Single',4,real(3,4),'3!'],['Single',4,real(1e20,4),'100000000000000000000!'],['Single',4,real(1e30,4),'1E+30'],
    ['Double',5,real(1.5,8),'1.5'],['Double',5,real(-3,8),'-3#'],['Double',5,real(0.1,8),'0.1'],['Double',5,real(1e-7,8),'1E-7'],['Double',5,real(1e300,8),'1E+300'],
    ['Currency',6,[...le(25000),...le(0)],'2.5@'],['Currency',6,[...le(-25000),...le(-1)],'-2.5@'],['Currency',6,[...le(10000),...le(0)],'1@'],['Currency',6,[...le(5),...le(0)],'0.0005@'],
    ['Currency',6,[...le(0),...le(1)],'429496.7296@'],['Date',7,real(2,8),'CDate(2#)'],['Date',7,real(2.5,8),'CDate(2.5)'],
    ['String',8,text(''),'""'],['String',8,text('a"b'),'"a""b"'],['String',8,text('d\u00e9'),'"d\u00e9"'],['Boolean',11,le(-1,2),'True'],['Boolean',11,le(0,2),'False'],['Byte',17,[200,0],'200']]) {
    assert.equal(stored(m,[[type,vt,bytes]]),'Sub P(Optional ByVal a As '+type+' = '+want+')',type+' '+want);
    // A Variant keeps a value of any kind.
    assert.equal(stored(m,[['Variant',vt,bytes]]),'Sub P(Optional ByVal a As Variant = '+want+')');
  }
  const note=" ' a default value was not read";
  // An Error value, control characters and a number that is none have no literal.
  assert.equal(stored(m,[['Variant',10,le(0x80020004|0)]]),'Sub P(Optional ByVal a As Variant)'+note);
  for (const c of ['\0','\n','\x1f','\x7f','\x9f','\u2028','\u2029']) assert.equal(stored(m,[['String',8,text('a'+c)]]),'Sub P(Optional ByVal a As String)'+note);
  for (const v of [NaN,Infinity]) {assert.equal(stored(m,[['Double',5,real(v,8)]]),'Sub P(Optional ByVal a As Double)'+note);assert.equal(stored(m,[['Date',7,real(v,8)]]),'Sub P(Optional ByVal a As Date)'+note);}
});

test('a default value of another type than its parameter is not guessed',()=>{
  const m=memory(), bytes={2:le(1,2),3:le(1),4:real(1,4),5:real(1,8),6:[...le(1),...le(0)],7:real(1,8),8:text('a'),11:le(1,2),17:[1,0]};
  const own={2:'Integer',3:'Long',4:'Single',5:'Double',6:'Currency',7:'Date',8:'String',11:'Boolean',17:'Byte'};
  for (const vt of Object.keys(own)) for (const type of Object.values(own)) {
    const got=stored(m,[[type,+vt,bytes[vt]]]);
    if (type===own[vt]) assert.match(got,/ = /,type);
    else assert.equal(got,'Sub P(Optional ByVal a As '+type+") ' a default value was not read",vt+' for '+type);
  }
});

test('stored values go to the optional parameters in order and the header counts the Variants without one',()=>{
  const m=memory(), long=v=>['Long',3,le(v)], none=['Variant'], byte=['Byte',17,[7,0]];
  assert.equal(stored(m,[long(1),byte,long(3)]),'Sub P(Optional ByVal a As Long = 1, Optional ByVal b As Byte = 7, Optional ByVal c As Long = 3)');
  assert.equal(stored(m,[long(1),none,byte],{empty:1}),'Sub P(Optional ByVal a As Long = 1, Optional ByVal b As Variant, Optional ByVal c As Byte = 7)');
  assert.equal(stored(m,[none,long(1),none],{empty:2}),'Sub P(Optional ByVal a As Variant, Optional ByVal b As Long = 1, Optional ByVal c As Variant)');
  // A count that does not fit leaves all of them open.
  for (const empty of [0,2]) assert.match(stored(m,[long(1),none,byte],{empty}),/^Sub P\(Optional ByVal a As Long, .* ' a default value was not read$/);
  // Without a list there is no default, and nothing is missing.
  assert.equal(stored(m,[long(1)],{header:0}),'Sub P(Optional ByVal a As Long)');
  // Zeros behind the last value fill the list up.
  const pad=m.put([...le(3,2),...le(9),0,0]);
  assert.equal(stored(m,[long(1)],{size:8,from:pad}),'Sub P(Optional ByVal a As Long = 9)');
});
test('a list of default values that does not fit refuses the record',()=>{
  const m=memory(), one=[['Long',3,le(1)]];
  assert.ok(stored(m,one));
  for (const [why,more] of Object.entries({'no size':{size:0},'too long':{size:65537},'cut off':{size:5},'a value behind the end':{from:end-4},'outside':{from:base-1},'the header outside':{header:end-4}}))
    assert.equal(stored(m,one,more),null,why);
  assert.equal(stored(m,[['Long',9,le(1)]]),null,'an unknown kind');
  assert.equal(stored(m,[['String',8,[...le(9,2),65,0]]]),null,'a text that is cut off');
  // No parameter is optional, but the record has a list.
  const list=m.words(6,m.put(le(3,2),le(1)));
  assert.equal(show(m,{names:['a'],types:[8],defaults:list}),null);
});

test('each field of a record has to fit',()=>{
  const m=memory(), good={ret:true,names:['a','b'],types:[8,8,0x28]}, event={memid:5,slot:0xffff,names:['a'],types:[8]};
  const read=(q,s)=>readRecord(s||session(m),record(m,q));
  assert.equal(read(good).offset,0x1c);
  assert.equal(read(event).offset,-1);
  for (const [why,q] of Object.entries({
    'bit 1 of the flags':{flags:3},'byte 6':{change:{6:1}},'byte 7':{change:{7:1}},'byte 0x20':{change:{0x20:0}},'byte 0x20 of 1':{change:{0x20:0x1f}},'a result without a type':{count:0,names:[],types:[]},
    'a member number of another kind':{memid:0x60040000},'a property number for a function':{memid:0x68030000},'bit 1 of the slot':{slot:0x1e},
    'a result by value':{types:[8,8,8]},'an optional result':{types:[8,8,0xa8]},'a name with a blank':{names:['a','b c']},'a digit in front':{names:['1a','b']}})) assert.equal(read({...good,...q}),null,why);
  for (const [why,q] of Object.entries({'no number':{memid:0},'a slot':{slot:0x1d},'a kind':{kind:1},'a result':{ret:true,types:[8,0x28]},'byte 0x20':{change:{0x20:0x1e}}})) assert.equal(read({...event,...q}),null,'event with '+why);
  // Property kinds need their number, a value to set, or a result to give.
  assert.ok(read({kind:1,ret:true,types:[0x28]}));
  for (const q of [{kind:1,types:[],names:[]},{kind:2,ret:true,names:['a'],types:[8,0x28]},{kind:2},{kind:3},{kind:2,names:['a'],types:[8],memid:0x60030000}]) assert.equal(read(q),null,JSON.stringify(q));
  // Only an array of Variants is a ParamArray.
  const last=(types,names=['v'])=>show(m,{names,types,flags:0xfc});
  assert.equal(last([0x6f]),'Sub P(ParamArray v() As Variant)');
  assert.equal(last([0xef]),'Sub P(ParamArray v() As Variant)');
  assert.equal(last([8,0x6f],['n','v']),'Sub P(ByVal n As Long, ParamArray v() As Variant)');
  for (const no of [[0x2f],[0x68]]) assert.equal(last(no),null);
  assert.equal(last([],[]),null);
});

test('the exposed bit, the slot, the target and the stack size are read',()=>{
  const m=memory(), read=q=>{const r=readRecord(session(m),record(m,q));return [r.kind,r.offset,r.exposed,r.target,r.memid,r.bytes,r.basis];};
  assert.deepEqual(read({slot:0x2d}),['Sub',0x2c,true,0xffff,0x60030000,4,'type-record']);
  assert.deepEqual(read({slot:0x2c,target:0x1c}),['Sub',0x2c,false,0x1c,0x60030000,4,'type-record']);
  assert.deepEqual(read({ret:true,types:[0x2b]}),['Function',0x1c,true,0xffff,0x60030000,8,'type-record']);
  assert.deepEqual(read({kind:1,ret:true,types:[0x2b]}).slice(0,1),['Property Get']);
  assert.deepEqual(read({memid:7,slot:0xffff,names:['a'],types:[0xb]}),['Sub',-1,true,0xffff,7,12,'type-record']);
});

test('the last value of a property procedure is called RHS when the file gives no name',()=>{
  const m=memory();
  for (const [kind,word] of [[2,'Let'],[3,'Set']]) {
    assert.equal(show(m,{kind,names:['i',''],types:[8,0x1b]}),'Property '+word+' P(ByVal i As Long, ByVal RHS As Object)');
    assert.equal(show(m,{kind,names:['','v'],types:[8,0x1b]}),'Property '+word+' P(ByVal arg_C As Long, ByVal v As Object)');
    assert.equal(show(m,{kind,names:['rhs',''],types:[8,0x1b]}),'Property '+word+' P(ByVal rhs As Long, ByVal arg_10 As Object)');
  }
  assert.equal(show(m,{names:[''],types:[8]}),'Sub P(ByVal arg_C As Long)');
});

test('a type or a default value that is missing makes a declaration incomplete',()=>{
  const p={name:'a',type:'Long',offset:12}, q=(kind,returns,params=[p])=>({kind,returns,params});
  for (const [kind,returns,want] of [['Sub','',false],['Function','',true],['Function','Long',false],['Property Get','',true],['Property Get','Long',false],['Property Let','',false],['Property Set','',false]])
    assert.equal(incomplete(q(kind,returns)),want,kind+' '+returns);
  assert.equal(incomplete(q('Sub','',[p,{...p,type:''}])),true);
  assert.equal(incomplete(q('Sub','',[p,{...p,unknownDefault:true}])),true);
});

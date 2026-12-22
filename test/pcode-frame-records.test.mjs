// The descriptor of a frame, written by hand: each kind of entry, each element
// type of an array and each place where a damaged list has to end. And the
// evidence that decides the type of a variable.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanup,frameOf,vartype,Variable} from '../lib/pcode-frame.mjs';

// Memory from address 0x1000. A list of numbers is written as [bytes, value].
const start=0x1000, w=(...v)=>v.map(x=>[2,x]), d=(...v)=>v.map(x=>[4,x]), y=(...v)=>v.map(x=>[1,x]);
function memory(parts,length=0x400) {
  const mem=Buffer.alloc(length);
  for (const [va,list] of parts) { let at=va-start;for (const [n,x] of list) { mem.writeUIntLE(n===4?x>>>0:x&(n===2?0xFFFF:0xFF),at,n);at+=n; } }
  return {offsetOf:va=>va>=start&&va<start+length?va-start:-1,u8:va=>mem.readUInt8(va-start),u16:va=>mem.readUInt16LE(va-start),u32:va=>mem.readUInt32LE(va-start)};
}
const size=list=>list.reduce((n,[k])=>n+k,0);
// The head of the list: its size, the number of entries at +6, flags at +8.
const head=(entries,{count=entries.length,flags=0,cut=0}={})=>[...w(12+size(entries.flat())-cut,0,0,count),...d(flags),...entries.flat()];
const list=(entries,more)=>cleanup(memory([[start,head(entries,more)],[0x1300,w(0,24)]]),start);
const entries=(...e)=>Object.fromEntries([...list(e).slots].map(([off,{first,header,...rest}])=>[off,rest]));
const plain=(off,kind,more=0)=>[...w(off),...y(kind,more)];
// A fixed array: header with dimensions, features, element size, then count and
// lowest index of each dimension, the last one first, then the element type.
const fixed=(off,features,bytes,bounds,tail=[])=>[...plain(off,5),...d(0,0,0),...w(bounds.length,features),...d(bytes,0,0),...bounds.flatMap(([lo,hi])=>d(hi-lo+1,lo)),...tail];

test('each number of a type stands for one type',()=>{
  const names={2:'Integer',3:'Long',4:'Single',5:'Double',6:'Currency',7:'Date',8:'String',9:'Object',11:'Boolean',12:'Variant',13:'Object',14:'record',15:'Object',17:'Byte'};
  for (let n=0;n<64;n++) assert.equal(vartype(n),names[n]||'',String(n));
  // The bits for an array and for an address do not change the type of the element.
  for (const n of Object.keys(names)) assert.deepEqual([vartype(0x2000|n),vartype(0x4000|n),vartype(0x6000|n)],[names[n],names[n],names[n]]);
});

test('each kind of entry gives its slot a type',()=>{
  assert.deepEqual(entries(plain(-0x18,1),plain(-0x28,2),plain(-0x2C,3),plain(-0x30,6),[...plain(-0x50,9),...d(0x1300,0,0,0,0)],plain(8,1)),
    {[-0x18]:{kind:1,type:'String'},[-0x28]:{kind:2,type:'Variant'},[-0x2C]:{kind:3,type:'Object'},[-0x30]:{kind:6,type:'enumerator'},[-0x50]:{kind:9,type:'record',bytes:24},8:{kind:1,type:'String'}});
  // Only the low half of the byte is the kind.
  assert.deepEqual(entries(plain(-0x18,0x81)),{[-0x18]:{kind:1,type:'String'}});
  // The first entry is known as such.
  assert.deepEqual([...list([plain(-4,1),plain(-8,1),plain(-12,3)]).slots.values()].map(e=>e.first),[true,false,false]);
  // A record without a readable type has no known size.
  assert.equal(list([[...plain(-0x50,9),...d(0x9000,0,0,0,0)]]).slots.get(-0x50).bytes,0);
  assert.equal(list([[...plain(-0x50,9),...d(start+0x3FD,0,0,0,0)]]).slots.get(-0x50).bytes,0);
});

test('a code range takes four more bytes in front of what follows',()=>{
  assert.deepEqual(Object.keys(entries([...plain(4,1,0x20),...w(1,2)],plain(8,3),[...plain(12,9,0x20),...w(1,2),...d(0x1300,0,0,0,0)],plain(16,2))),['4','8','12','16']);
});

test('a dynamic array says what its elements hold',()=>{
  const dynamic=(off,kind)=>[...plain(off,5,1),...w(0,0),...y(kind,0),...(kind===9?[...w(0),...d(0,0,0,0,0)]:[])];
  assert.deepEqual(entries(dynamic(4,1),dynamic(8,2),dynamic(12,3),dynamic(16,9),dynamic(20,0),plain(24,1)),{
    4:{kind:5,array:'dynamic',type:'String'},8:{kind:5,array:'dynamic',type:'Variant'},12:{kind:5,array:'dynamic',type:'Object'},16:{kind:5,array:'dynamic',type:'record'},20:{kind:5,array:'dynamic',type:''},24:{kind:1,type:'String'}});
});

test('a fixed array says its bounds and the type of its elements',()=>{
  const one=(features,bytes,tail=[],bounds=[[0,9]])=>{ const r=entries(fixed(4,features,bytes,bounds,tail),plain(8,1));assert.deepEqual(r[8],{kind:1,type:'String'});return r[4]; };
  // Bit 80h: the number of the type follows. Bit 40h: an identifier of a class.
  for (const [n,type,bytes] of [[2,'Integer',2],[3,'Long',4],[4,'Single',4],[5,'Double',8],[6,'Currency',8],[7,'Date',8],[11,'Boolean',2],[17,'Byte',1]])
    assert.deepEqual(one(0x92,bytes,d(n)),{kind:5,array:'fixed',size:bytes,bounds:[[0,9]],type},type);
  for (const [features,type,bytes,tail] of [[0x112,'String',4],[0x812,'Variant',16],[0x212,'Object',4],[0x412,'Object',4],[0x32,'record',12],[0x12,'',4],[0x452,'Object',4,d(0x1300)]])
    assert.deepEqual(one(features,bytes,tail),{kind:5,array:'fixed',size:bytes,bounds:[[0,9]],type},type+features);
  // Dim x(1 To 3, -5 To 5, 7): the last dimension stands first.
  assert.deepEqual(one(0x92,2,d(2),[[0,7],[-5,5],[1,3]]).bounds,[[1,3],[-5,5],[0,7]]);
  assert.deepEqual(one(0x92,2,d(2),Array.from({length:60},()=>[0,1])).bounds.length,60);
  assert.equal(list([fixed(4,0x92,2,[[0,9]],d(2))]).slots.get(4).header,start+12+16);
});

test('an array of records has the longer entry',()=>{
  // Kind 9 of the elements and the features of a record at +26.
  const long=[...plain(4,5),...d(0),...y(9,0),...w(0),...d(0,0,0,0,0),...w(1,0x32),...d(12,0,0,3,1)];
  const r=entries(long,plain(8,1));
  assert.deepEqual(r,{4:{kind:5,array:'fixed',size:12,bounds:[[1,3]],type:'record'},8:{kind:1,type:'String'}});
});

test('a list ends at its size, at its count and at what it does not know',()=>{
  const three=[plain(4,1),plain(8,2),plain(12,3)], keys=(e,more)=>[...list(e,more).slots.keys()];
  assert.deepEqual([keys(three),keys(three,{count:2}),keys(three,{count:9}),keys(three,{cut:1}),keys(three,{cut:4}),keys(three,{count:0}),keys([])],[[4,8,12],[4,8],[4,8,12],[4,8],[4,8],[],[]]);
  for (const kind of [0,4,7,8,10,15]) assert.deepEqual(keys([plain(4,1),plain(8,kind),plain(12,3)]),[4],String(kind));
  // No dimensions, too many of them, or more than the list has room for.
  for (const bad of [fixed(8,0x112,4,[]),fixed(8,0x112,4,Array.from({length:61},()=>[0,1]))]) assert.deepEqual(keys([plain(4,1),bad,plain(12,3)]),[4]);
  assert.deepEqual([keys([plain(4,1),fixed(8,0x112,4,[[0,9]])]),keys([plain(4,1),fixed(8,0x112,4,[[0,9]])],{cut:1})],[[4,8],[4]]);
});

test('a list outside of the program or without its head is empty',()=>{
  const good=head([plain(4,1)]), at=(va,list,length)=>cleanup(memory([[va,list]],length),va), none={slots:new Map(),result:false};
  assert.deepEqual([cleanup(memory([]),0),cleanup(memory([]),0x9000),cleanup(memory([[start,[...w(11,0,0,1),...d(0x01000000)]]]),start)],[none,none,none]);
  assert.deepEqual([at(0x1010,good,0x20).slots.size,at(0x1010,good,0x1F+1).slots.size],[1,1]);
  assert.deepEqual(at(0x1010,[...w(17,0,0,1),...d(0),...plain(4,1)],0x20),none);
  // Bit 24 of the flags: the first entry is the result of a function.
  assert.deepEqual([list([plain(4,1)],{flags:0x01000000}).result,list([plain(4,1)],{flags:0xFEFFFFFF}).result],[true,false]);
});

test('a frame has the variables, the temporaries and the line numbers of its procedure',()=>{
  const rtmi=0x1100, frame=(more=[],length)=>frameOf(memory([[rtmi+10,w(0x80)],[rtmi+0x18,head([plain(-0x18,1)],{flags:0x01000000})],[rtmi+0x80,head([plain(-0x40,2),plain(-0x44,3)])],...more],length),{rtmi});
  const f=frame();
  assert.deepEqual([[...f.locals.keys()],[...f.temps.keys()],f.returns,f.lines.size],[[-0x18],[-0x40,-0x44],true,0]);
  const lines=(offset,...table)=>[...frame([[rtmi+14,w(offset)],[rtmi+0x100,w(...table)]]).lines];
  assert.deepEqual([lines(0x100,2,0,10,8,20),lines(0x100,1,6,100,8,20),lines(0x100,0),lines(-0x10,2),lines(0,2,0,10)],[[[0,10],[8,20]],[[6,100]],[],[],[]]);
  // A table that leaves the memory is not read.
  const last=(count,length)=>[...frame([[rtmi+14,w(0x100)],[rtmi+0x100,w(count)],[rtmi+0x102,w(4,10)]],length).lines];
  assert.deepEqual([last(1,0x206),last(1,0x208),last(2,0x206),last(200,0x208)],[[[4,10]],[[4,10]],[],[]]);
  for (const proc of [{rtmi:0},{},{rtmi:0x9000}]) assert.deepEqual(frameOf(memory([]),proc),{locals:new Map(),temps:new Map(),returns:false,lines:new Map()});
});

// --- evidence ------------------------------------------------------------

const variable=(votes=[],proofs=[],more)=>{ const x=new Variable('x',more);for (const v of votes) x.vote(...v);for (const p of proofs) x.prove(...p);return x; };
test('the strongest evidence names the type, a proof before any vote',()=>{
  for (const [votes,proofs,type,sure] of [
    [[],[],'',false],[[['Long']],[],'Long',true],[[['Long',0.5]],[],'Long',false],[[['Long',0.5],['Long',0.5]],[],'Long',false],
    [[['Long'],['String',2]],[],'String',true],[[['Long',2],['String',2]],[],'Long',true],[[['Long'],['String'],['String']],[],'String',true],[[['']],[],'',false],
    [[['Long',9]],[['String',1]],'String',true],[[],[['Integer',1],['Boolean']],'Boolean',true],
    // Integer and Boolean, Double and Date have one width: a likely type and its twin.
    [[['Boolean']],[['Integer',1]],'Integer',false],[[['Integer']],[['Boolean',1]],'Boolean',false],[[['Date']],[['Double',1]],'Double',false],[[['Double']],[['Date',1]],'Date',false],
    [[['Boolean']],[['Integer',3]],'Integer',true],[[['Boolean',0.5]],[['Integer',1]],'Integer',true],[[['Long']],[['Integer',1]],'Integer',true],
    [[],[['Integer',3],['Boolean',3]],'Integer',false],[[],[['Integer',3],['Boolean',1]],'Integer',true],[[],[['Integer',2],['Boolean',2]],'Integer',false],
  ]) { const x=variable(votes,proofs);assert.deepEqual([x.type(),x.sure()],[type,sure],JSON.stringify([votes,proofs])); }
  // What is declared stands above all evidence.
  const known=variable([['Long',9]],[['String']],{known:'Date'});
  assert.deepEqual([known.type(),known.sure()],['Date',true]);
});

test('a proof counts once, and only a stronger one replaces it',()=>{
  const x=new Variable('x');
  assert.deepEqual([x.prove('Long',1),x.prove('Long',1),x.prove('Long'),x.prove('Long',3),x.prove('Long',2),x.prove('')],[true,false,true,false,false,false]);
  assert.equal(x.must.get('Long'),3);
});

test('two names of one variable put their evidence together',()=>{
  const x=variable([['Long',1],['String',0.5]],[]), y=variable([['Long',2],['Integer',4],['Boolean',0.5]],[['Integer',1]]);
  x.add(y);
  assert.deepEqual([[...x.votes],[...x.strong].sort(),[...x.must]],[[['Long',3],['String',0.5],['Integer',4],['Boolean',0.5]],['Integer','Long'],[['Integer',1]]]);
  const z=variable([],[['Integer',3]]);z.add(y);
  assert.deepEqual([...z.must],[['Integer',3]]);
});

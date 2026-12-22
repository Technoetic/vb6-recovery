import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {decompile} from '../lib/decompile.mjs';
import {example} from '../lib/example.mjs';
import {ImageBuilder} from './support/image.mjs';

// What the instructions show about the type of a variable, and constants whose
// type a program can see.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00, cell=0x1100;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const at=n=>Buffer.from([-n&0xff]).toString('hex');
const helpers=['__vbaNew','__vbaObjSet','__vbaObjSetAddref','__vbaVarMove','__vbaVarDup','__vbaLateIdSt','rtcDoEvents'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function read(body,kind='Module') {
  const image=example('native'), hex=typeof body==='string'?body:body(openProject(image).s), bytes=Buffer.from(('558bec 83ec60'+hex+'8be5 5d c20400').replace(/\s+/g,''),'hex');
  assert.ok(code+bytes.length<facts);
  bytes.copy(image,code);
  const {s}=openProject(image), f=s.an.funcs[0];
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  f.end=f.va+bytes.length;f.argBytes=4;
  s.project.objects[0].kind=kind;
  const doc=s.decompile(f.va);
  return {doc,dims:doc.lines.filter(l=>l.kind==='decl').map(l=>l.text),lines:doc.lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text)};
}
const real=(from,to)=>'d945'+at(from)+'d84508'+'d95d'+at(to), long=(from,to)=>'dd45'+at(from)+'dc45'+at(from)+'dd5d'+at(to);

test('the width of a floating point access names Single and Double, and says what else fits',()=>{
  const {dims}=read(real(0x18,0x18)+long(0x28,0x28));
  assert.ok(dims.includes('Dim var_18 As Single'),dims.join('\n'));
  assert.ok(dims.includes("Dim var_28 As Double  ' or Date"),dims.join('\n'));
});

test('a stack slot that two types share is no Single and no Long, a value written into its statement does not count',()=>{
  // The compiler uses the slot of a temporary again. fstp keeps arg_8+arg_8, and a mov puts a number from a module variable there.
  const slot=at(0x18), show=n=>'d91d'+le(base+cell+n), sum='d94508 d84508 d95d'+slot;
  const number='a1'+le(base+cell+8)+'8945'+slot+'8b45'+slot+'0faf45'+slot+'a3'+le(base+cell+12);
  const once=sum+'d945'+slot+'d84508'+show(0), twice=sum+'d945'+slot+'d845'+slot+show(0);
  assert.deepEqual(read(once+number).dims,['Dim var_18 As Long']);
  assert.deepEqual(read(twice).dims,['Dim var_18 As Single']);
  assert.deepEqual(read(twice+number).dims,["Dim var_18 As Variant  ' type not known: it holds Single and Long values"]);
});

test('a class of one Set statement is the type, Nothing does not make it a Variant',()=>{
  const into='8d4d'+at(0x18)+'51', {dims,lines}=read(s=>'68'+le(s.project.objects[0].infoVA)+rt('__vbaNew')+'50'+into+rt('__vbaObjSet')+'6a00'+into+rt('__vbaObjSetAddref')+rt('rtcDoEvents'));
  assert.deepEqual(lines,['Set var_18 = New Calculator','Set var_18 = Nothing','DoEvents']);
  assert.deepEqual(dims,['Dim var_18 As Calculator']);
});

test('fields of an object and module variables come back with their types',()=>{
  // mov eax,[ebp+8]; fld dword [eax+34h]; fstp dword [eax+34h]; mov word [eax+38h],5; fld qword [global]
  const {doc}=read('8b4508 d94034 d95834 66c740380500 dd05'+le(base+cell)+'dd1d'+le(base+cell),'Class');
  const field=n=>doc.fields.find(f=>f.name===n);
  assert.deepEqual(field('m_34'),{name:'m_34',type:'Single',sure:true,array:false,other:undefined});
  assert.deepEqual({...field('m_38')},{name:'m_38',type:'Integer',sure:false,array:false,other:'Boolean'});
});

test('a constant in a Variant keeps its type',()=>{
  const value=(tag,v)=>'83ec10 8bd4 c702'+le(tag)+'c74208'+le(v)+'6a05 ff7508'+rt('__vbaLateIdSt');
  const line=(tag,v)=>read(value(tag,v)).lines[0];
  assert.equal(line(2,7),'arg_8.DispID_5 = 7');
  assert.equal(line(3,7),'arg_8.DispID_5 = 7&');
  assert.equal(line(3,70000),'arg_8.DispID_5 = 70000');
  assert.equal(line(17,7),'arg_8.DispID_5 = CByte(7)');
  assert.equal(line(4,0x3fc00000),'arg_8.DispID_5 = 1.5!');
  assert.equal(line(11,-1),'arg_8.DispID_5 = True');
});

test('a text that holds control characters stays a text, other data gets no name',()=>{
  const image=new ImageBuilder({title:'Texts'});
  const texts=['Text (*.txt)\0*.txt\0','\0','\x1b@','\x02data\x03','plain'];
  const data=image.numbers([12,0xd8010001,0xd8030002,0xd8050004,0]);
  image.object({name:'Lits',kind:'Class',methods:[
    ...texts.map((t,i)=>({name:'P'+i,body:c=>c.enter().push(c.image.text(t)).runtime('rtcKillFiles').leave(4)})),
    {name:'Data',body:c=>c.enter().push(data+4).runtime('rtcKillFiles').leave(4)}]});
  const ctx=openProject(image.build()), all=ctx.s.an.funcs.map(f=>decompile(ctx,f).doc.lines.map(l=>l.text).join('\n'));
  assert.match(all[0],/Kill "Text \(\*\.txt\)" & vbNullChar & "\*\.txt" & vbNullChar/);
  assert.match(all[1],/Kill vbNullChar/);
  assert.match(all[2],/Kill Chr\$\(27\) & "@"/);
  assert.match(all[3],/Kill Chr\$\(2\) & "data" & Chr\$\(3\)/);
  assert.match(all[4],/Kill "plain"/);
  assert.equal(all[5],'Kill ?');
  assert.doesNotMatch(all.join('\n'),/global_/);
});

test('a one byte store of a constant has no sign, a word does',()=>{
  const cellAt=le(base+cell+0x38), hex=n=>Buffer.from([n]).toString('hex');
  const wrong=[];
  // this image has no names for its module variables
  for (let n=128;n<256;n++) {
    const b=hex(n), want=(body,text,kind)=>{const got=read(body,kind).lines;if (!got.some(l=>l.trim()===text)) wrong.push(text+': '+got.join(' | '));};
    want('c645'+at(0x18)+b+('8a45'+at(0x18)+'a2'+cellAt).repeat(2),'var_18 = '+n);
    want('c605'+cellAt+b,'? = '+n);
    want('b0'+b+'a2'+cellAt,'? = '+n);
    want('8b4508 c64034'+b,'m_34 = '+n,'Class');
    want('8b4d08 c601'+b,'arg_8 = '+n);
    want('c6440303'+b,'(ebx + eax).field_3 = '+n);
    want('c645'+at(0x18)+b+'8a45'+at(0x18),'Quantity = '+n);
    want('803d'+cellAt+b+'7506'+rt('rtcDoEvents'),'If ? = '+n+' Then');
    want('b0'+b,'Quantity = '+n);
  }
  assert.deepEqual(wrong,[]);
  for (const [op,word] of [['0c','Or'],['24','And'],['34','Xor']]) assert.deepEqual(read('a0'+cellAt+op+'f0a2'+cellAt).lines,['? = ? '+word+' 240']);
  assert.deepEqual(read('66c705'+cellAt+'ffff').lines,['? = -1']);
});

// One slot, two values. Every way to write a value of every type, each followed by two reads that show no more than the write.
const table=['__vbaLenBstr','__vbaStrMove','__vbaStrI4','__vbaVarDup','__vbaStrCopy','rtcAnsiValueBstr','rtcIsNumeric','__vbaUI1I2','__vbaR8Str','rtcGetTimer'];
helpers.push(...table);
const slot=at(0x18), cellOf=n=>le(base+cell+n), kindsOf={
  Integer:{vt:2,keeps:['Byte','Boolean']},Long:{vt:3,keeps:['Integer','Byte','Boolean']},Single:{vt:4,keeps:['Integer','Byte','Boolean']},
  Double:{vt:5,keeps:['Long','Single','Integer','Byte','Boolean']},Boolean:{vt:11,keeps:[]},Byte:{vt:17,keeps:[]},String:{vt:8,keeps:[]},Object:{keeps:[]}};
const copies={1:'8a45'+slot+'a2'+cellOf(0x60)+'8a45'+slot+'a2'+cellOf(0x61),2:'668b45'+slot+'66a3'+cellOf(0x62)+'668b45'+slot+'66a3'+cellOf(0x64),
  4:'8b45'+slot+'a3'+cellOf(0x68)+'8b45'+slot+'a3'+cellOf(0x6c),8:'dd45'+slot+'dd1d'+cellOf(0x70)+'dd45'+slot+'dd1d'+cellOf(0x78)};
const textArg='ff35'+cellOf(8), toSlot='8d4d'+slot, made=textArg+rt('__vbaStrI4'), object=s=>'68'+le(s.project.objects[0].infoVA)+rt('__vbaNew');
const writes={
  Integer:{instruction:'66a1'+cellOf(0x30)+'668945'+slot+'668b45'+slot+'660faf45'+slot+'66a3'+cellOf(0x34),result:textArg+rt('rtcAnsiValueBstr')+'668945'+slot+copies[2],literal:'66c745'+slot+'0500'+copies[2]},
  Long:{instruction:'a1'+cellOf(8)+'8945'+slot+'8b45'+slot+'0faf45'+slot+'a3'+cellOf(12),result:textArg+rt('__vbaLenBstr')+'8945'+slot+copies[4],literal:'c745'+slot+le(70000)+copies[4],
    product:'a1'+cellOf(8)+'0faf05'+cellOf(0x44)+'8945'+slot+copies[4],sum:'a1'+cellOf(0x44)+'8945'+slot+'a1'+cellOf(8)+'0145'+slot+copies[4],bits:'a1'+cellOf(8)+'0d00000100 8945'+slot+copies[4]},
  Single:{instruction:'d94508 d84508 d95d'+slot+'d945'+slot+'d845'+slot+'d91d'+cellOf(0),result:rt('rtcGetTimer')+'d95d'+slot+copies[4],literal:'c745'+slot+'0000c03f d945'+slot+'d845'+slot+'d91d'+cellOf(0)},
  Double:{instruction:'dd05'+cellOf(0x20)+'dc05'+cellOf(0x20)+'dd5d'+slot+'dd45'+slot+'dc45'+slot+'dd1d'+cellOf(0x28),result:textArg+rt('__vbaR8Str')+'dd5d'+slot+copies[8],literal:'c745'+slot+'00000000 c745'+at(0x14)+'0000f83f'+copies[8]},
  Boolean:{instruction:'33c0 833d'+cellOf(4)+'05 0f94c0 f7d8 668945'+slot+copies[2],result:textArg+rt('rtcIsNumeric')+'668945'+slot+copies[2],literal:'66c745'+slot+'ffff'+copies[2]},
  Byte:{instruction:'a0'+cellOf(0x38)+'8845'+slot+copies[1],result:'0fbf0d'+cellOf(0x30)+rt('__vbaUI1I2')+'8845'+slot+copies[1],literal:'c645'+slot+'05'+copies[1]},
  String:{instruction:made+'8bd0'+toSlot+rt('__vbaStrMove')+copies[4],result:made+'8945'+slot+copies[4],literal:'ba'+le(base+cell)+toSlot+rt('__vbaStrCopy')+copies[4]},
  Object:{instruction:s=>object(s)+'50'+toSlot+'51'+rt('__vbaObjSet')+copies[4],result:s=>object(s)+'8945'+slot+copies[4]},
};
for (const [type,{vt}] of Object.entries(kindsOf)) if (vt) writes[type].argument=(writes[type].literal??'')+'c745a0'+le(0x4000|vt)+'8d45'+slot+'8945a8 8d55a0 8d4dc0'+rt('__vbaVarDup');
const ways=Object.entries(writes).flatMap(([type,list])=>Object.entries(list).map(([way,hex])=>({type,way,name:type+' by '+way,hex})));
let shared;
function declared(...list) {
  const image=example('native'), {s}=shared??=openProject(image), f=s.an.funcs[0], bytes=Buffer.from(('558bec 83ec60'+rt('rtcDoEvents')+list.map(w=>typeof w.hex==='string'?w.hex:w.hex(s)).join('')+'8be5 5d c20400').replace(/\s+/g,''),'hex');
  assert.ok(code+bytes.length<facts);
  s.img.bytes.set(bytes,s.img.offsetOf(f.va));
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  f.end=f.va+bytes.length;f.argBytes=4;delete f.signature;
  s.project.objects[0].kind='Module';
  s.decompCache.clear();
  return s.decompile(f.va).lines.map(l=>l.text).filter(d=>d.startsWith('Dim var_18 '));
}

test('one slot with one type of value says nothing about others',()=>{
  const open={Integer:"Integer  ' or Boolean",Boolean:"Boolean  ' or Integer",Double:"Double  ' or Date",Object:'Calculator'};
  for (const w of ways) {
    const sure=w.way==='argument' || w.name==='Integer by instruction', literal=w.name==='Boolean by literal', plain=/product|sum|bits/.test(w.way);
    assert.deepEqual(declared(w),['Dim var_18 As '+(sure?w.type:literal?open.Integer:plain?"Variant  ' type not known":open[w.type]??w.type)],w.name);
  }
});

test('one slot with values of two types says so, however they are written and whatever else is known',()=>{
  const bad=[];
  ways.forEach((x,i)=>ways.forEach((y,j)=>{
    if (i>=j || x.type===y.type) return;
    const [a,b]=(i+j)%2?[y,x]:[x,y], [d='',...more]=declared(a,b), [,type,note='']=/ As (\w+)(?:  ' (.*))?$/.exec(d)||[];
    // -1 in two bytes can be a number, and an Integer keeps it
    const names=w=>[w.type,...w.name==='Boolean by literal'?['Integer']:[]], own=type in kindsOf?type:'Object';
    const told=w=>names(w).some(t=>type!=='Variant' && (t===own || kindsOf[own].keeps.includes(t)) || new RegExp('\\b'+t+'\\b').test(note));
    if (more.length || !told(a) || !told(b)) bad.push(a.name+' + '+b.name+': '+d);
  }));
  assert.deepEqual(bad,[]);
});

test('a type from a ByRef argument keeps the remark about the other type',()=>{
  const by=name=>ways.find(w=>w.name===name), pass=type=>({hex:writes[type].argument.slice(writes[type].literal.length)});
  const long=by('Long by instruction'), single=by('Single by instruction'), word=by('Integer by instruction'), moved=by('Long by result');
  assert.deepEqual(declared(single,long,pass('Long')),["Dim var_18 As Long  ' also holds Single values"]);
  assert.deepEqual(declared(single,long,pass('Integer')),["Dim var_18 As Integer  ' also holds Single and Long values"]);
  assert.deepEqual(declared(word,pass('Integer'),moved),["Dim var_18 As Integer  ' also holds Long values"]);
  assert.deepEqual(declared(by('Integer by argument'),by('Long by argument')),["Dim var_18 As Variant  ' type not known: it holds Long and Integer values"]);
  assert.deepEqual(declared(word,moved),["Dim var_18 As Variant  ' type not known: it holds Long and Integer values"]);
  assert.deepEqual(declared(single,moved),["Dim var_18 As Variant  ' type not known: it holds Single and Long values"]);
});

test('a constant of four bytes is a Single',()=>{
  // fld [slot]; fadd [slot]; fstp [slot]; fld [slot]; fcomp [global]; the jump goes back while it is smaller
  const loop='d945'+slot+'d845'+slot+'d95d'+slot+'d945'+slot+'d81d'+cellOf(0x20)+'dfe0 f6c401 75e7', sum='d94508 d84508 d95d'+slot, use='d945'+slot+'d845'+slot+'d91d'+cellOf(0);
  const pass='c745a0'+le(0x4004)+'8d45'+slot+'8945a8 8d55a0 8d4dc0'+rt('__vbaVarDup');
  for (const bits of ['0000c03f','0000803f','cdcccc3d']) {
    const put='c745'+slot+bits;
    for (const body of [put+loop+copies[4],put+copies[4]+sum+use,put+pass+sum+use,'833d'+cellOf(4)+'05 7509'+put+'eb09'+sum+use]) assert.deepEqual(declared({hex:body}),['Dim var_18 As Single'],body);
  }
  // the two halves of a Date are no Single, whichever comes first and however they are read
  const low='c745'+slot+'00000000', high='c745'+at(0x14)+'0000f83f', halves=copies[4]+'8b45'+at(0x14)+'a3'+cellOf(0x7c);
  const date='c745a0'+le(0x4007)+'8d45'+slot+'8945a8 8d55a0 8d4dc0'+rt('__vbaVarDup');
  for (const put of [low+high,high+low]) assert.deepEqual(declared({hex:put+copies[8]+put+halves+date}),['Dim var_18 As Date'],put);
  assert.deepEqual(declared({hex:writes.Double.literal+sum+use}),["Dim var_18 As Variant  ' type not known: it holds Single and Double values"]);
});

test('a Long that an instruction makes, changes in place or takes from a variable is told in a slot of another type',()=>{
  const by=name=>ways.find(w=>w.name===name), note=t=>["Dim var_18 As Variant  ' type not known: it holds "+t+' values'], put='8945'+slot+copies[4], taken='8b4508 0faf4508 a3'+cellOf(12)+'8b4508'+put;
  const times='8b4508 6bc003'+put, first={Boolean:'Long and Boolean',Single:'Single and Long',String:'String and Long',Object:'Object and Long',Integer:'Long and Integer',Byte:'Long and Byte'};
  for (const [type,text] of Object.entries(first)) {
    const w=by(type+' by instruction');
    for (const name of ['product','sum','bits']) assert.deepEqual(declared(w,by('Long by '+name)),note(text),type+' '+name);
    for (const hex of [times,taken]) assert.deepEqual(declared(w,{hex}),note(text),type+' parameter');
    // -1 by mov and by or: an Integer and a Single keep it, 0 fits everything
    for (const hex of ['c745'+slot+le(-1),'834d'+slot+'ff']) assert.deepEqual(declared(w,{hex:hex+copies[4]}),/Single|Integer/.test(type)?declared(w):note(text),type+' '+hex);
    if (type!=='Object') assert.deepEqual(declared(w,{hex:'c745'+slot+le(0)+copies[4]}),declared(w),type+' 0');
  }
});

test('a module variable that another procedure uses as a Long is one everywhere',()=>{
  const image=new ImageBuilder({title:'Slots'}), g=n=>le(0x40f100+n), raw=h=>c=>c.enter().raw(...Buffer.from(h.replace(/\s+/g,''),'hex')).leave(4);
  const single='dd05'+g(0x20)+'d95d'+slot+'d945'+slot+'d845'+slot+'d91d'+g(0), copy=(n=8)=>'a1'+g(n)+'8945'+slot+('8b45'+slot+'a3'+g(12)+'8b45'+slot+'a3'+g(16));
  image.object({name:'Tools',kind:'Module',methods:[{name:'P0',body:raw('a1'+g(8)+'0faf05'+g(8)+'a3'+g(8))},{name:'P1',body:raw(single+copy())},{name:'P2',body:raw(single+copy(0x30))}]});
  const ctx=openProject(image.build()), dims=ctx.s.an.funcs.map(f=>decompile(ctx,f).doc.lines.map(l=>l.text).filter(t=>t.startsWith('Dim var_')).join());
  assert.deepEqual(dims,['',"Dim var_18 As Variant  ' type not known: it holds Single and Long values",'Dim var_18 As Single']);
});

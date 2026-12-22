import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {engine} from '../lib/engine.mjs';
import {extender} from '../lib/pcode-names.mjs';

// Late-bound calls in hand-assembled procedures. Each call states how many
// arguments it has; the size of the clean-up after it proves nothing.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const byte=n=>Buffer.from([n&0xff]).toString('hex');
const helpers=['__vbaLateIdCallLd','__vbaLateIdCall','__vbaLateIdSt','__vbaLateIdCallSt','__vbaLateMemNamedCall','__vbaVarIndexLoad','__vbaVarIndexLoadRefLock','__vbaVarIndexStore','rtcDoEvents',
  '__vbaNew2','__vbaObjSet','__vbaObjSetAddref','__vbaCastObj'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function body(hex,data=[],prepare=()=>{}) {
  const image=example('native'), bytes=Buffer.from(('558bec 83ec60'+hex+'8be5 5d c20400').replace(/\s+/g,''),'hex');
  assert.ok(code+bytes.length<facts);
  bytes.copy(image,code);
  for (const [at,...list] of data) list.forEach((n,i)=>image.writeInt32LE(n|0,at+4*i));
  const {s}=openProject(image), f=s.an.funcs[0];
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  f.end=f.va+bytes.length;f.argBytes=4;
  s.project.objects[0].kind='Module';
  prepare(s);
  return s.decompile(f.va).lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text);
}
const fill=(tag,v)=>'8bd4 c702'+le(tag)+'c74208'+le(v), room='83ec10';
const variant=(tag,v)=>room+fill(tag,v); // sub esp,10h; mov edx,esp; the tag and the value
const push=n=>'6a'+byte(n), object='ff7508', clean=n=>'83c4'+byte(n);
const to=n=>'8d45'+byte(-n)+'50'; // lea eax,[ebp-n]; push eax

test('a value stored in an indexed property keeps its indexes',()=>{
  // Grid.TextMatrix(2, 3) = 7: the value lies lowest, then the last index
  const call=(indexes,value)=>indexes.map(n=>variant(2,n)).join('')+variant(2,value)+push(indexes.length)+push(0x41)+object+rt('__vbaLateIdCallSt');
  assert.deepEqual(body(call([2,3],7)+clean(0x3c)),['arg_8.DispID_41(2, 3) = 7']);
  assert.deepEqual(body(call([4],9)+clean(0x2c)),['arg_8.DispID_41(4) = 9']);
  assert.deepEqual(body(variant(2,7)+push(5)+object+rt('__vbaLateIdSt')),['arg_8.DispID_5 = 7']);
});

test('one clean-up for two late calls gives neither of them more arguments',()=>{
  const lines=body(variant(2,1)+push(1)+push(0x19)+object+to(0x30)+rt('__vbaLateIdCallLd')+
    push(0)+push(7)+object+to(0x40)+rt('__vbaLateIdCallLd')+clean(0x30)+rt('rtcDoEvents'));
  assert.deepEqual(lines,['var_30 = arg_8.DispID_19(1)','var_40 = arg_8.DispID_7','DoEvents']);
});

test('a clean-up that leaves room for the next Variant takes no argument away',()=>{
  const call=n=>push(1)+push(n)+object+to(0x30+n)+rt('__vbaLateIdCallLd');
  const lines=body(variant(2,5)+call(1)+clean(0x10)+fill(2,6)+call(2)+clean(0x20));
  assert.deepEqual(lines,['var_31 = arg_8.DispID_1(5)','var_32 = arg_8.DispID_2(6)']);
});

test('arguments that wait for an outer call survive a late clean-up',()=>{
  // Outer(4) with the inner call evaluated in between and one add esp for both
  const lines=body(variant(2,4)+push(0)+push(7)+object+to(0x30)+rt('__vbaLateIdCallLd')+clean(0x10)+
    push(1)+push(9)+object+rt('__vbaLateIdCall')+clean(0x1c));
  assert.deepEqual(lines,['var_30 = arg_8.DispID_7','arg_8.DispID_9 4']);
});

test('a named argument is printed with its name',()=>{
  // Open 2, Key:=3: the number of names, the names, then the named value first
  const lines=body(variant(2,2)+variant(2,3)+'68'+le(base+facts+16)+push(1)+push(2)+'68'+le(base+facts)+object+rt('__vbaLateMemNamedCall')+clean(0x34),
    [[facts,0x0070004f,0x006e0065,0,0,0x0065004b,0x79,0]]);
  assert.deepEqual(lines,['arg_8.Open 2, Key:=3']);
});

test('an array in a Variant takes one Variant for each index, the first one lowest',()=>{
  const at=n=>'8d45'+byte(-n)+'50', two=variant(2,3)+variant(2,2);
  assert.deepEqual(body(two+variant(2,7)+push(2)+at(0x20)+rt('__vbaVarIndexStore')+clean(0x38)),['var_20(2, 3) = 7']);
  assert.deepEqual(body(two+push(2)+at(0x20)+to(0x40)+rt('__vbaVarIndexLoad')+clean(0x2c)),['var_40 = var_20(2, 3)']);
  assert.deepEqual(body(two+push(2)+at(0x50)+at(0x20)+to(0x40)+rt('__vbaVarIndexLoadRefLock')+clean(0x30)),['var_40 = var_20(2, 3)']);
});

// A form that is created on first use: both ways in leave its address in one temporary.
const form=base+facts+0x80;
const firstUse='833d'+le(form)+'00 7518'+'68'+le(form)+'68'+le(form+16)+rt('__vbaNew2')+'c745a8'+le(form)+'eb07'+'c745a8'+le(form)+'8b45a8 8b08';
const into=n=>'8d55'+byte(-n)+'52';
const branch='833d'+le(form+32)+'00 7506'+rt('rtcDoEvents'); // what follows is reached in two ways
const getter=off=>'8b45e0 8b08 50 ff91'+le(off)+'50'+into(0x30)+rt('__vbaObjSet')+'50'+rt('__vbaLateIdSt');
const set=(id,off)=>variant(0xb,-1)+'68'+le(id)+getter(off);
const known=s=>{
  s.an.globals.set(form,'Form2');s.an.globalTypes.set(form,0);
  Object.assign(s.project.objects[0],{kind:'Form',vtableBase:0x6f8,controls:[{name:'Text1',ctlIndex:3,className:'TextBox',fieldOffset:0}]});
};
const last=(hex,prepare)=>body(hex,[],prepare).at(-1);

test('the object of a form variable survives the test that creates the form',()=>{
  // Form2.Text1.Visible = True, and the same inside With Form2
  assert.equal(last(firstUse+'894de0'+set(0x80010007,0x304),known),'Form2.Text1.Visible = True');
  const lines=body(firstUse+'51'+into(0x20)+rt('__vbaObjSetAddref')+branch+set(0x80010007,0x304),[],known);
  assert.ok(lines.includes('Set var_20 = Form2'),lines.join('\n'));
  assert.equal(lines.at(-1),'var_20.Text1.Visible = True');
});

test('the control of an unknown form is an object, not a status and not zero',()=>{
  const lines=body(object+into(0x20)+rt('__vbaObjSetAddref')+branch+set(0x80010003,0x304));
  assert.equal(lines.at(-1),'arg_8.Method_304.Left = True');
});

test('only one known class for every assignment names the members of a variable',()=>{
  const cast='68'+le(form+48)+'51'+rt('__vbaCastObj')+'50'+into(0x20)+rt('__vbaObjSet');
  assert.equal(last(firstUse+cast+branch+set(0x80010007,0x304),known),'var_20.Method_304.Visible = True');
  const twice=firstUse+'51'+into(0x20)+rt('__vbaObjSetAddref')+'ff750c'+into(0x20)+rt('__vbaObjSetAddref');
  assert.equal(last(twice+branch+set(0x80010007,0x304),known),'var_20.Method_304.Visible = True');
});

test('the members of a hosted control have the same names in both kinds of code',()=>{
  const names=Object.entries(engine().HOSTED).map(([n,name])=>[0x80010000+ +n,name]);
  assert.deepEqual(names.sort((a,b)=>a[0]-b[0]),[...extender].map(([id,m])=>[id,m.name]).sort((a,b)=>a[0]-b[0]));
});

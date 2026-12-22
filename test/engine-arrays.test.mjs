import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures, see engine.test.mjs. SAFEARRAY: element size +4, data +0Ch,
// then {count, lower bound} per dimension from +10h, the last dimension first.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['__vbaRedim','__vbaAryConstruct2','__vbaErase','__vbaVarMove','rtcArray'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function procedure(hex,{args=1,kind='Module',data=[]}={}) {
  const image=example('native');
  const bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  for (const [at,...list] of data) list.forEach((n,i)=>image.writeInt32LE(n|0,at+4*i));
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;
  s.project.objects[0].kind=kind;
  const r=s.decompile(f.va), shown=r.lines.filter(l=>l.text&&l.kind!=='decl');
  return {decl:r.lines.filter(l=>l.kind==='decl').map(l=>l.text),body:shown.map(l=>l.text.trim()),flags:shown.map(l=>(l.issues??[]).join())};
}
// the frame holds variables from ebp-20h to ebp-80h; the array pointer is at ebp-24h
const enter='558bec 83ec18 68'+le(base+0x200)+'50 83ec60 535657 8965e8 c745ec'+le(base+facts);
const leave=n=>'5f5e5b 8be5 5d c2'+Buffer.from([4*n,0]).toString('hex');
// push lower, upper, 1 dimension, type; lea ecx,[ebp-24h]; push ecx, size, features; call; add esp,1Ch
const redim=(vt,size,features,upper)=>'6a00'+upper+'6a01 6a'+vt+'8d4ddc 51 6a'+size+'68'+le(features)+rt('__vbaRedim')+'83c41c';

test('an element of a dynamic array has its index, not the arithmetic on the descriptor',()=>{
  const r=procedure(enter+redim('03','04',0x80,'8b4508 50')+ // ReDim a(0 To n) As Long
    // mov edx,a; mov eax,i; sub eax,[edx+14h]; mov ecx,[edx+0Ch]; mov [ecx+eax*4],7
    '8b55dc 8b450c 2b4214 8b4a0c c7048107000000'+leave(2),{args:2});
  assert.deepEqual(r.body,['ReDim var_24(0 To arg_8)','var_24(arg_C) = 7']);
  assert.deepEqual(r.flags,['','']);
  assert.deepEqual(r.decl,['Dim var_24() As Long']);
});

test('two dimensions: the count of the first one is a factor',()=>{
  // (j - lower2) * count1 + i - lower1; the bounds of the last dimension come first
  const r=procedure(enter+'8b55dc 8b450c 2b4214 0faf4218 034508 2b421c 8b4a0c c7048107000000'+leave(2),{args:2});
  assert.deepEqual(r.body,['var_24(arg_8, arg_C) = 7']);
});

test('fields of a record element keep one name each',()=>{
  const at='8b55dc 8b4508 2b4214 6bc00c 8b4a0c'; // 12 bytes per record
  const r=procedure(enter+at+'c744010807000000'+at+'c7040108000000'+leave(1));
  assert.deepEqual(r.body,['var_24(arg_8).field_8 = 7','var_24(arg_8).field_0 = 8']);
});

test('an array with fixed bounds in the frame takes them from its template',()=>{
  // template: 2 dimensions, 2-byte elements, {5 from 0}, {3 from 1}
  const r=procedure(enter+'6a02 68'+le(base+facts+0x40)+'8d45a0 50'+rt('__vbaAryConstruct2')+
    '8b450c 6bc003 034508 8b4dac 66c74441fe0500 8b4dac 66c7410a0600'+leave(2),
  {args:2,data:[[facts+0x40,0x00920002,2,0,0,5,0,3,1]]});
  assert.deepEqual(r.body,['var_60(arg_8, arg_C) = 5','var_60(3, 1) = 6']);
  assert.deepEqual(r.decl,['Dim var_60(1 To 3, 0 To 4) As Integer']);
});

test('the temporary array of Array(...) becomes its arguments, or its lines are marked',()=>{
  // Variant 7 at ebp-40h -> element 0, Variant 8 at ebp-50h -> element 1
  const first='c745c003000000 c745c807000000 8b45dc 8b4814 c1e104 8bd9 8b480c 2bcb 8d55c0'+rt('__vbaVarMove');
  const second='c745b003000000 c745b808000000 8b45dc b901000000 2b4814 c1e104 03480c 8d55b0'+rt('__vbaVarMove');
  const rest='8d4ddc 51 8d55a0 52'+rt('rtcArray')+'8d45dc 50 6a00'+rt('__vbaErase')+'8d55a0 b9'+le(base+0x5000)+rt('__vbaVarMove')+leave(1);
  const start=enter+redim('00','10',0x880,'6a01');
  const r=procedure(start+first+second+rest);
  assert.deepEqual(r.body,['global_405000 = Array(7&, 8&)']);
  assert.deepEqual(r.flags,['']);
  const partial=procedure(start+first+rest); // element 1 is never set
  assert.ok(!partial.body.some(t=>/Array\(7\)/.test(t)),partial.body.join('\n'));
  assert.ok(partial.flags.includes('unproven-line'),partial.body.join('\n'));
  // element 0 is read after the call: mov eax,a; mov ecx,[eax+14h]; shl ecx,4; mov eax,[eax+0Ch]; sub eax,ecx; mov ecx,[eax+8]
  const kept=procedure(start+first+second+rest.replace(rt('rtcArray'),rt('rtcArray')+'8b45dc 8b4814 c1e104 8b400c 2bc1 8b4808 894dd0'));
  const read=kept.body.findIndex(t=>/ = var_24\(0\)/.test(t));
  assert.ok(read>=0,kept.body.join('\n'));
  assert.equal(kept.flags[read],'unproven-line');
});

test('a pointer to an element is read as the element until the index changes',()=>{
  // lea of a(n) kept in a local; field 0 = 5; If then field 4 = 6
  const hold=enter+'8b55dc 8b4508 2b4214 6bc00c 8b4a0c 03c8 894dc0 c70105000000';
  const same=procedure(hold+'8b450c 85c0 740a 8b4dc0 c7410406000000'+leave(2),{args:2});
  assert.ok(same.body.includes('var_24(arg_8).field_4 = 6'),same.body.join('\n'));
  const moved=procedure(hold+'c7450802000000 8b450c 85c0 740a 8b4dc0 c7410406000000'+leave(2),{args:2});
  assert.ok(!moved.body.includes('var_24(arg_8).field_4 = 6'));
  assert.equal(moved.flags[moved.body.findIndex(t=>/field_4 = 6$/.test(t))],'unproven-line');
});

test('an array with fixed bounds behind a class variable is marked: its lower bound is not known',()=>{
  // mov eax,Me; mov eax,[eax+40h]; mov ecx,i; mov [eax+ecx*4],7
  const r=procedure(enter+'8b4508 8b4840 8b450c c7048107000000'+leave(2),{args:2,kind:'Class'});
  assert.deepEqual(r.body,['m_34(arg_C) = 7']);
  assert.deepEqual(r.flags,['unproven-line']);
});

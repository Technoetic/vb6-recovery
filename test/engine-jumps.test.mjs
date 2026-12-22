import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures in the non-runnable parser image: the code lies in
// a section without the execute flag and the image has no entry point.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['__vbaOnError','__vbaGosub','__vbaGosubReturn','__vbaOnGoCheck','rtcDoEvents','rtcBeep'];
const R=['eax','ecx','edx'], CC={ae:3,e:4,le:14,g:15,a:7};

/** A small assembler: labels, long jumps and tables of label addresses. */
class Asm {
  constructor() {this.bytes=[];this.labels=new Map();this.fixes=[];}
  hex(h) {this.bytes.push(...Buffer.from(h.replace(/\s+/g,''),'hex'));return this;}
  label(n) {this.labels.set(n,this.bytes.length);return this;}
  fix(n,relative) {this.fixes.push([this.bytes.length,n,relative]);return this.hex('00000000');}
  j(cc,n) {return this.hex(cc?'0f'+(0x80|CC[cc]).toString(16):'e9').fix(n,true);}
  rt(name) {return this.hex('ff15'+le(base+slots+4*helpers.indexOf(name)));}
  table(reg,n) {return this.hex('ff24'+(0x85|R.indexOf(reg)<<3).toString(16)).fix(n,false);} // jmp [reg*4+n]
  dd(n,list) {this.label(n);for (const t of list) this.fix(t,false);return this;}
  db(n,list) {this.label(n);this.bytes.push(...list);return this;}
  set(n,v) {return this.hex('c705'+global(n)+le(v));} // mov dword [global n],v
  gosub(n) {return this.hex('8d45d0 50').rt('__vbaGosub').hex('85c0').j('e',n);}
  back() {return this.hex('8d45d0 50').rt('__vbaGosubReturn');}
  done() {
    const out=Buffer.from(this.bytes);
    for (const [at,n,relative] of this.fixes) out.writeInt32LE(relative?this.labels.get(n)-at-4:base+code+this.labels.get(n),at);
    return out;
  }
}
const global=n=>le(base+0x5000+4*n), name=n=>'global_'+(base+0x5000+4*n).toString(16);
const enter='558bec 83ec40', leave='8be5 5d c20400';

/** Decompile one procedure with one argument. */
function procedure(asm) {
  const image=example('native'), bytes=asm.done();
  assert.ok(code+bytes.length<=facts);
  bytes.copy(image,code);
  const {s}=openProject(image);
  helpers.forEach((n,i)=>s.an.iatNames.set(base+slots+4*i,n));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4;
  s.project.objects[0].kind='Module';
  const lines=s.decompile(f.va).lines.filter(l=>l.text&&l.kind!=='decl');
  // labels carry addresses: number them in the order of their first mention
  const seen=[];
  const text=l=>l.text.replace(/Label_[0-9A-F]+/g,m=>{if (!seen.includes(m)) seen.push(m);return 'L'+(seen.indexOf(m)+1);});
  return {body:lines.map(text),lines};
}

test('a jump table behind a range test is a Select Case',()=>{
  const a=new Asm().hex('8b442404 48 83f803').j('a','other').table('eax','t'); // arg-1 > 3 ?
  ['a','b','c','d'].forEach((l,i)=>a.label(l).set(0,10*i+10).j('','end'));
  a.label('other').set(0,99).label('end').hex('c20400').dd('t',['a','b','c','d']);
  const g=name(0);
  assert.deepEqual(procedure(a).body,['Select Case arg_8',
    'Case 1',g+' = 10','Case 2',g+' = 20','Case 3',g+' = 30','Case 4',g+' = 40','Case Else',g+' = 99','End Select']);
});

test('a byte map in front of the table gives lists, ranges and holes',()=>{
  // the value goes through a temporary: x = arg: x = x - 10: if x > 6 (unsigned) then none
  const a=new Asm().hex('558bec83ec20 8b4508 8945e0 8b4de0 83e90a 894de0 837de006').j('a','end')
    .hex('8b55e0 33c0 8a82').fix('m',false).table('eax','t');
  a.label('a').set(0,1).j('','end').label('b').set(0,2).j('','end').label('c').set(0,3);
  a.label('end').hex('8be55d c20400').dd('t',['a','b','c','end']).db('m',[0,0,3,1,2,2,2]);
  const g=name(0);
  assert.deepEqual(procedure(a).body,['Select Case arg_8','Case 10, 11',g+' = 1','Case 13',g+' = 2','Case 14 To 16',g+' = 3','End Select']);
});

test('a table after the On check is On ... GoTo with its labels in order',()=>{
  const a=new Asm().hex('8b442404 50').rt('__vbaOnGoCheck').hex('0fbfc0 48 83f802').j('a','other').table('eax','t');
  a.label('other').set(0,-1).j('','done').label('a').set(0,1).j('','done');
  a.label('b').set(0,2).label('c').set(0,3).label('done').hex('c20400').dd('t',['a','b','c']); // b runs on into c
  const g=name(0);
  assert.deepEqual(procedure(a).body,['On arg_8 GoTo L1, L2, L3',g+' = -1','Exit Sub',
    'L1:',g+' = 1','Exit Sub','L2:',g+' = 2','L3:',g+' = 3']);
});

test('a table of GoSub calls is On ... GoSub',()=>{
  const a=new Asm().hex(enter+'8b4508 50').rt('__vbaOnGoCheck')
    .hex('0fbfc8 894de0 8b55e0 83ea01 8955e0 837de002').j('a','next').hex('8b45e0').table('eax','t');
  for (const k of [1,2,3]) a.label('c'+k).gosub('s'+k).j('','next');
  a.label('next').set(5,5).hex(leave);
  for (const k of [1,2,3]) a.label('s'+k).set(0,k).back();
  a.dd('t',['c1','c2','c3']);
  const g=name(0);
  assert.deepEqual(procedure(a).body,['On arg_8 GoSub L1, L2, L3',name(5)+' = 5','Exit Sub',
    'L1:',g+' = 1','Return','L2:',g+' = 2','Return','L3:',g+' = 3','Return']);
});

test('a table that cannot be tied to its range test is flagged and keeps its targets',()=>{
  // the tested value is the argument, the index is a global
  const a=new Asm().hex('8b442404 8b0d'+global(3)+' 83f802').j('a','end').table('ecx','t');
  a.label('a').set(0,1).j('','end').label('b').set(0,2).j('','end').label('c').set(0,3);
  a.label('end').hex('c20400').dd('t',['a','b','c']);
  const {body,lines}=procedure(a), at=body.findIndex(t=>t.startsWith("' jump through a table"));
  assert.deepEqual(lines[at].issues,['unproven-line']);
  assert.match(body[at],/: L1, L2, L3$/);
  const g=name(0);
  assert.deepEqual(body.slice(body.indexOf('L1:')),['L1:',g+' = 1','Exit Sub','L2:',g+' = 2','Exit Sub','L3:',g+' = 3']);
  assert.ok(!body.some(t=>t.startsWith('Select Case')));
});

test('a subroutine keeps its loop, and code after Return stays in it',()=>{
  const a=new Asm().hex(enter).gosub('sub').set(0,1).hex(leave);
  a.label('sub').hex('c745f001000000').label('top').hex('8b45f0 3b4508').j('g','end') // For i = 1 To arg
    .hex('8b45f0 a3'+global(2)+'8b45f0 83c001 8945f0').j('','top');
  a.label('end').hex('837d0805').j('le','more').back().label('more').set(1,2).back();
  assert.deepEqual(procedure(a).body,['GoSub L1',name(0)+' = 1','Exit Sub',
    'L1:','For i = 1 To arg_8',name(2)+' = i','Next i','If arg_8 > 5 Then','Return','End If',name(1)+' = 2','Return']);
});

test('an old value and a call result stay in front of what changes them',()=>{
  // s = x: x = 5: y = s
  const old=new Asm().hex(enter+'a1'+global(0)+'8945d8').set(0,5).hex('8b45d8 a3'+global(1)+leave);
  const [first,second,third]=procedure(old).body, v=first.split(' = ')[0];
  assert.deepEqual([first,second,third],[v+' = '+name(0),name(0)+' = 5',name(1)+' = '+v]);
  // s = DoEvents(): On Error GoTo 0: Beep: y = s
  const call=new Asm().hex(enter).rt('rtcDoEvents').hex('8945d8 6a00').rt('__vbaOnError').rt('rtcBeep').hex('8b45d8 a3'+global(1)+leave);
  const body=procedure(call).body, w=body[0].split(' = ')[0];
  assert.deepEqual(body,[w+' = DoEvents()','On Error GoTo 0','Beep',name(1)+' = '+w]);
});

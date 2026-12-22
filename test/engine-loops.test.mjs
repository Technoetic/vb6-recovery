import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures in the non-runnable parser image, as in engine.test.mjs.
const base=0x400000, code=0x980, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['rtcDoEvents'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function procedure(hex,{args=1}={}) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;
  s.project.objects[0].kind='Module';
  const r=s.decompile(f.va);
  return {body:r.lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text),decl:r.lines.filter(l=>l.kind==='decl').map(l=>l.text)};
}
const frame='558bec 83ec20', leave='8be5 5d c20400';

test('one register that serves two variables gives two names',()=>{
  // edx=n; eax=0; ecx=0; while ecx<n: eax+=ecx, ecx+=1; ecx=n+n; while ecx>0: eax+=ecx, ecx-=3
  const r=procedure('8b542404 33c0 33c9 85d2 7e09 03c1 83c101 3bca 7cf7 8d0c12 85c9 7e09 03c1 83e903 85c9 7ff7 c20400');
  const [,sum,i]=/^(\w+) = \1 \+ (\w+)$/.exec(r.body[1]) || assert.fail(r.body.join('\n'));
  const [,j]=/^(\w+) = arg_8 \+ arg_8$/.exec(r.body[4]) || assert.fail(r.body.join('\n'));
  assert.notEqual(i,j);
  assert.deepEqual(r.body,[`Do While ${i} < arg_8`,`${sum} = ${sum} + ${i}`,`${i} = ${i} + 1`,'Loop',`${j} = arg_8 + arg_8`,
    `Do While ${j} > 0`,`${sum} = ${sum} + ${j}`,`${j} = ${j} - 3`,'Loop',`Quantity = ${sum}`]);
  assert.deepEqual(r.decl.slice().sort(),[sum,i,j].map(n=>`Dim ${n} As Long`).sort());
});

test('a register that a call changed on one path keeps its register name',()=>{
  // edx=n; ecx=1; if n<>0 call DoEvents; eax=ecx
  const r=procedure('8b542404 b901000000 85d2 7406'+rt('rtcDoEvents')+'8bc1 c20400');
  assert.equal(r.body.at(-1),'Quantity = reg_ecx');
});

test('a test before the loop that skips a second loop as well is Do While for both',()=>{
  // ecx=0; if n<=0 goto end; do ecx+=1 while ecx<n; if ecx=0 goto end; do ecx-=1 while ecx<>0; end: eax=ecx
  const r=procedure('8b542404 33c9 85d2 7e12 83c101 3bca 7cf9 85c9 7407 83e901 85c9 75f9 8bc1 c20400');
  const [,i]=/^Do While (\w+) < arg_8$/.exec(r.body[0]) || assert.fail(r.body.join('\n'));
  assert.deepEqual(r.body.slice(1),[`${i} = ${i} + 1`,'Loop',`Do While ${i} <> 0`,`${i} = ${i} - 1`,'Loop',`Quantity = ${i}`]);
});

test('a loop tests the old value of a counter or the new one, as the code does',()=>{
  // do ecx=eax, eax+=1 while ecx<n
  const old=procedure('8b542404 33c0 8bc8 83c001 3bca 7cf7 c20400');
  const [,kept,i]=/^(\w+) = (\w+)$/.exec(old.body[1]) || assert.fail(old.body.join('\n'));
  assert.deepEqual(old.body,['Do',`${kept} = ${i}`,`${i} = ${i} + 1`,`Loop While ${kept} < arg_8`,`Quantity = ${i}`]);
  // do eax+=edx, edx-=1 while edx<>0, on the flags of the subtraction
  const now=procedure('8b542404 33c0 03c2 83ea01 75f9 c20400');
  const [,n]=/^Loop While (\w+) <> 0$/.exec(now.body[4]) || assert.fail(now.body.join('\n'));
  assert.equal(now.body[3],`${n} = ${n} - 1`);
});

test('the slot of a parameter that holds something else gets its own name',()=>{
  // ebx=n; [n]=0; do [n]=[n]+ebx while [n]<100
  const r=procedure('53 8b5c2408 c744240800000000 8b442408 03c3 89442408 83f864 7cf1 5b c20400');
  const [,sum]=/^(\w+) = \1 \+ arg_8$/.exec(r.body[1]) || assert.fail(r.body.join('\n'));
  assert.notEqual(sum,'arg_8');
  assert.equal(r.body[2],`Loop While ${sum} < 100`);
});

test('step and limit that only feed a For go into its line',()=>{
  // [step]=-1; [i]=n; [limit]=1; goto test; next: [i]+=[step]; test: if [i]<[limit] goto end; [s]+=[i]; goto next
  const r=procedure(frame+'c745f4ffffffff 8b4508 8945fc c745f001000000 eb09 8b4dfc 034df4 894dfc 8b55fc 3b55f0 7c0b 8b45f8 0345fc 8945f8 ebe4 8b45f8'+leave);
  assert.deepEqual(r.body,['For i = arg_8 To 1 Step -1','var_8 = var_8 + i','Next i','Quantity = var_8']);
});

test('a loop whose limit changes inside it is not a For',()=>{
  // [i]=1; while [i]<=n: n-=1, [i]+=1
  const r=procedure(frame+'c745fc01000000 8b45fc 3b4508 7f14 8b4d08 83e901 894d08 8b55fc 83c201 8955fc ebe4 8b45fc'+leave);
  assert.ok(!r.body.some(t=>/^For /.test(t)),r.body.join('\n'));
  assert.ok(r.body.some(t=>/^Do While \w+ <= arg_8$/.test(t)),r.body.join('\n'));
});

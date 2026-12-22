import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {decompile} from '../lib/decompile.mjs';
import {example} from '../lib/example.mjs';
import {findings} from '../lib/review.mjs';

// Compilers divide by a constant without a division: with a shift for 2, 4, 8 ... and with a
// multiplication for the rest. Both need the sign of the value, which cdq leaves in edx.
const code=0x980, facts=0xd00, cell=0x401100;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');}, hex=n=>Buffer.from([n&255]).toString('hex');
const [x,y,z,w]=[8,12,16,20].map(n=>le(cell+n));
function read(body) {
  const image=example('native'), pe=image.readUInt32LE(0x3c), at=pe+24+image.readUInt16LE(pe+20);
  // Module variables get names when their section can be written.
  for (let k=0;k<image.readUInt16LE(pe+6);k++) image.writeUInt32LE((image.readUInt32LE(at+40*k+36)|0x80000000)>>>0,at+40*k+36);
  const bytes=Buffer.from(('558bec 83ec60'+body+'8be5 5d c20400').replace(/\s+/g,''),'hex');
  assert.ok(code+bytes.length<facts);
  bytes.copy(image,code);
  const ctx=openProject(image), {s}=ctx, f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4;s.project.objects[0].kind='Module';
  const names={'08':'x','0C':'y',10:'z',14:'w'};
  return decompile(ctx,f).doc.lines.filter(l=>l.text && l.kind!=='decl').map(l=>{
    const text=l.text.trim().replace(/global_4011(08|0C|10|14)/g,(_,n)=>names[n]);
    return (l.issues?.length || findings(text).found.length ? '? ' : '')+text;
  });
}
// An older value in edx, which the sign replaces.
const older='8b15'+z+'8915'+w, load='a1'+x, store='a3'+y;

test('a shift with the sign of the value is a division by 2, 4, 8 and so on',()=>{
  const bias=k=>k===1?'2bc2':'83e2'+hex(2**k-1)+'03c2';
  for (const k of [1,2,3,4,6]) {
    assert.deepEqual(read(load+'99'+bias(k)+'c1f8'+hex(k)+store),['y = x \\ '+2**k]);
    assert.deepEqual(read(older+load+'99'+bias(k)+'c1f8'+hex(k)+store),['w = z','y = x \\ '+2**k],'with an older value in edx');
  }
  // mov ax, [x]; cwd; sub ax, dx; sar ax, 1
  assert.deepEqual(read(older+'66a1'+x+'6699 662bc2 66d1f8 66a3'+y),['w = z','y = x \\ 2']);
  // The value goes on, and it can be a sum.
  assert.deepEqual(read(load+'99 2bc2 d1f8 40'+store),['y = x \\ 2 + 1']);
  assert.deepEqual(read('8b15'+z+load+'03c2 99 2bc2 d1f8'+store),['y = (x + z) \\ 2']);
  // Another shift than the sign belongs to, and the sign alone, are no VB.
  for (const odd of ['99 2bc2 c1f802','99 83e203 03c2 d1f8','99 33c2 2bc2','99 8bc2']) assert.match(read(older+load+odd+store)[1],/^\? y = .*\bedx\b/,odd);
});

test('a shift without the sign rounds down, and a division does not',()=>{
  for (const [shift,line] of [['d1f8','y = x \\ 2'],['c1f804','y = x \\ 16'],['c1e804','y = x \\ 16'],['0305'+z+'d1f8','y = (x + z) \\ 2'],['24f0 c1f804','y = (x And -16) \\ 16']])
    assert.deepEqual(read(load+shift+store),['? '+line],shift);
  // A value that cannot be negative.
  assert.deepEqual(read(load+'25f0000000 c1f804'+store),['y = (x And 240) \\ 16']);
  assert.deepEqual(read('0fb605'+x+'c1e804'+store),['y = x \\ 16']);
  assert.deepEqual(read('a0'+x+'c0e803 a2'+y),['y = x \\ 8']);
});

// The multiplier and the shift for a divisor, after Hacker's Delight (10-1).
function magic(d) {
  const all=2n**31n, by=BigInt(d), limit=all-1n-all%by;
  let p=31n, q1=all/limit, r1=all%limit, q2=all/by, r2=all%by, delta;
  do {
    p++;q1*=2n;r1*=2n;q2*=2n;r2*=2n;
    if (r1>=limit) {q1++;r1-=limit;}
    if (r2>=by) {q2++;r2-=by;}
    delta=by-r2;
  } while (q1<delta || q1===delta && !r1);
  return {m:Number(BigInt.asIntN(32,q2+1n)),shift:Number(p-32n)};
}
test('a multiplication by the reciprocal is a division',()=>{
  const seen=new Set();
  for (const d of [3,5,6,7,9,10,11,12,13,14,15,24,25,28,60,100,125,365,625,1000,1440,3600,86400,1000000]) {
    const {m,shift}=magic(d), high='b8'+le(m)+'f7e9'+(m<0?'03d1':'')+(shift?'c1fa'+hex(shift):'');
    seen.add((m<0)+'/'+!!shift);
    assert.deepEqual(read('8b0d'+x+high+'8bc2 c1e81f 03d0 8915'+y),['y = x \\ '+d],'sum in edx');
    assert.deepEqual(read('8b0d'+x+high+'8bc2 c1e81f 03c2 a3'+y),['y = x \\ '+d],'sum in eax');
  }
  assert.deepEqual([...seen].sort(),['false/false','false/true','true/true']);
  // mov ecx, M; mov eax, [x]; imul ecx
  assert.deepEqual(read('b9'+le(magic(1000).m)+load+'f7e9 c1fa06 8bc2 c1e81f 03d0 8915'+y),['y = x \\ 1000']);
  // A multiplier that lacks its sum, a quotient without its sign and the high half of any product have a mark.
  assert.match(read('8b0d'+x+'b8'+le(magic(7).m)+'f7e9 c1fa02 8bc2 c1e81f 03d0 8915'+y)[0],/^\? y = /);
  assert.match(read('8b0d'+x+'b8'+le(magic(3).m)+'f7e9 8915'+y)[0],/^\? y = /);
  assert.deepEqual(read(load+'f72d'+z+'8915'+y+'a3'+w),['? y = edx','w = z * x']);
  // mul leaves its result in eax and edx, which the text does not follow.
  assert.deepEqual(read(load+'f725'+z+store).at(-1),'? y = eax');
});

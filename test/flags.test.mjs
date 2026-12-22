import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from '../lib/example.mjs';
import {levelOf} from '../lib/flags.mjs';
import {recoverImage,workspace} from './support/run.mjs';

// The whole way from bytes to the flag of a procedure. Each image is the
// project's own example with other bytes in the place of its one procedure.
const temp=workspace('vb6-flags-');
let runs=0;
const recover=(bytes,prepare)=>recoverImage(temp,'run-'+(++runs),bytes,{},prepare);
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const flagsOf=r=>r.flags('Quantity');

// The P-Code of a procedure ends where its descriptor starts.
function pcode(code,argumentBytes=0) {
  const data=example('pcode');
  data.fill(0,0x960,0x980);
  data.set(code,0x980-code.length);
  data.writeUInt16LE(argumentBytes,0x984);
  data.writeUInt16LE(code.length,0x988);
  return data;
}
const store=[0xf3,42,0,0x70,0xec,0xff], exit=0x14;

const slots=0x400f00;
const helpers=['rtcDoEvents','__vbaFreeStr','rtcKillFiles'];
const call=name=>'ff15'+le(slots+4*helpers.indexOf(name));
const named=s=>helpers.forEach((name,i)=>s.an.iatNames.set(slots+4*i,name));
function native(hex) {
  const data=example('native'), code=Buffer.from(hex.replace(/\s+/g,''),'hex');
  data.set(code,0x980);
  data.writeUInt32LE(0x400980+code.length,0x310);
  return data;
}

test('bytes that are no instruction give decode-warning',()=>{
  const good=recover(pcode([...store,exit]));
  assert.deepEqual(flagsOf(good),[]);
  assert.deepEqual(good.body('Quantity').filter(l=>!/^Dim /.test(l)),['var_14 = 42']);
  const bad=recover(pcode([...store,0xff,0xff,exit]));
  assert.ok(flagsOf(bad).includes('decode-warning'));
  assert.ok(bad.table('diagnostics').some(d=>d.source==='decoder' && d.object===bad.row('Quantity').id));
  assert.equal(levelOf('decode-warning'),3);
});

test('empty-body stands where code was read and nothing was printed',()=>{
  // The example tests a register, and no line says so.
  const lost=recover(example('native'));
  assert.deepEqual(lost.body('Quantity'),[]);
  assert.deepEqual(flagsOf(lost),['empty-body']);
  // Code that only leaves the procedure has nothing to print.
  for (const image of [native('c20400'),pcode([exit])]) {
    const empty=recover(image);
    assert.deepEqual(empty.body('Quantity'),[]);
    assert.deepEqual(flagsOf(empty),[]);
  }
});

test('code that no jump reaches is unmapped, or cleanup when it only releases values',()=>{
  // DoEvents; ret; then an unreachable part of the procedure
  const after=hex=>recover(native(call('rtcDoEvents')+'c3'+hex),named);
  assert.deepEqual(flagsOf(after('')),[]);
  const code=after(call('rtcDoEvents')+'c3');
  assert.deepEqual(flagsOf(code),['unmapped-range']);
  assert.deepEqual(code.table('gaps').map(g=>g.kind),['linear-candidate']);
  // lea ecx,[ebp-18h]; call FreeStr; ret
  const tidy=after('8d4de8'+call('__vbaFreeStr')+'c3');
  assert.deepEqual(flagsOf(tidy),['cleanup-range']);
  assert.deepEqual([tidy.report.flagged,tidy.report.noted],[0,1]);
  // Bytes that only fill the space between two procedures say nothing.
  assert.deepEqual(flagsOf(after('cccccc')),[]);
});

test('a declaration without a type record says where its types come from',()=>{
  const known=recover(pcode([exit],4));
  assert.deepEqual(flagsOf(known),['inferred-declaration']);
  assert.match(known.line(known.row('Quantity').file,known.row('Quantity').start),/^Public Sub Quantity\(\) ' types inferred from the code$/);
  assert.equal(known.report.flagged,0);
  // One argument whose type is written nowhere.
  const open=recover(pcode([exit],8));
  assert.deepEqual(flagsOf(open),['incomplete-declaration']);
  assert.match(open.line(open.row('Quantity').file,open.row('Quantity').start),/^Public Sub Quantity\(arg_C\) ' .*parameter types not recorded$/);
  assert.equal(open.report.flagged,1);
});

// A type record for the one method, as the compiler writes it for a class.
function typed(data,{name,types,results}) {
  const words=(at,...v)=>v.forEach((n,i)=>data.writeUInt32LE(n>>>0,at+4*i));
  const base=0x400000, object=0x700, descriptor=0xa00, list=0xa50, record=0xa60, names=0xaa0, text=0xab0;
  words(object+0xc,base+descriptor);
  words(descriptor+4,base+object);
  words(descriptor+0x18,base+list);
  words(list,base+record);
  // Entries, result flag, vtable offset 0x1C of a public method, no event target.
  data.set([(1+results)<<2,results,0x1d,0,0xff,0xff],record);
  words(record+0xc,0x60030000,base+names);
  data[record+0x20]=0x1e;
  data.set(types,record+0x21);
  words(names,base+text);
  data.write(name+'\0',text,'latin1');
  return data;
}
test('a recorded declaration gives the header, the names in the body and the End line',()=>{
  // push ebp; mov ebp,esp; Kill [ebp+0Ch]; xor eax,eax; pop ebp; ret 0Ch
  const body='558bec 8b450c 50'+call('rtcKillFiles')+'33c0 5d c20c00';
  const r=recover(typed(native(body),{name:'Path',types:[0x10,0x28],results:1}),named), row=r.row('Quantity');
  assert.equal(r.line(row.file,row.start),'Public Function Quantity(ByVal Path As String) As Long');
  assert.deepEqual(r.body('Quantity'),['Kill Path']);
  assert.equal(r.line(row.file,row.end),'End Function');
  assert.deepEqual(row.issues,[]);
  // The engine knew neither the name nor the result.
  assert.deepEqual(r.body('Quantity','raw'),['Kill arg_C']);
  assert.deepEqual(r.table('changes').filter(c=>c.procedure===row.id).map(c=>[c.rule,Number(c.reviewLine)]),
    [['declared-signature',row.start],['declared-signature',row.end],['parameter-name',row.start+1]]);
});

test('a line that the instructions contradict is unproven-line',()=>{
  // mov eax,[esp+4]; cmp eax,5; jle end; DoEvents; end: ret 4
  const code='8b442404 83f805 7e06'+call('rtcDoEvents')+'c20400';
  const right=recover(native(code),named);
  assert.deepEqual(right.body('Quantity'),['If Me > 5 Then','DoEvents','End If']);
  assert.deepEqual(flagsOf(right),[]);
  const wrong=recover(native(code),s=>{
    named(s);
    const decompile=s.decompile.bind(s);
    s.decompile=va=>{const doc=decompile(va);for (const l of doc.lines) l.text=l.text.replace('> 5','<= 5');return doc;};
  });
  assert.deepEqual(flagsOf(wrong),['unproven-line']);
  assert.deepEqual(wrong.table('issues').map(i=>wrong.line(i.file,i.line).trim()),['If Me <= 5 Then']);
});

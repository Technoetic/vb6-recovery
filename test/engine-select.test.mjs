import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures in the non-runnable parser image, as in engine.test.mjs.
const base=0x400000, code=0x980, slots=0xf00, texts=0xe00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['__vbaStrCmp','__vbaVarTstGt','__vbaVarCmpEq','__vbaVarOr','__vbaBoolVarNull'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
const text=n=>'68'+le(base+texts+4*n); // push the n-th literal
const jumps={je:'74',jne:'75',jl:'7c',jge:'7d',jle:'7e',jg:'7f',jae:'73',jmp:'eb'};
/** 'jne x' is a short jump to the entry 'x:'; everything else is code in hexadecimal. */
function assemble(...parts) {
  const size=p=>p.endsWith(':')?0:/^j/.test(p)?2:p.replace(/\s+/g,'').length/2, at=new Map();
  let pos=0; for (const p of parts) { if (p.endsWith(':')) at.set(p.slice(0,-1),pos); pos+=size(p); }
  pos=0;
  return parts.map(p=>{ pos+=size(p); const [j,to]=p.split(' '); return p.endsWith(':')?'':jumps[j]?jumps[j]+Buffer.from([at.get(to)-pos&255]).toString('hex'):p; }).join('');
}
function procedure(hex,{args=1,strings=[]}={}) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  strings.forEach((t,i)=>s.an.strings.set(base+texts+4*i,{text:t}));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;
  s.project.objects[0].kind='Module';
  // it does not matter here whether a register variable or the result gets the value
  return s.decompile(f.va).lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text.replace(/\b(reg_\w+|local\d+|Quantity)\b/g,'r'));
}
const set=n=>'b8'+le(n); // mov eax,n
const enter='558bec 83ec70', leave='8be5 5d c20400';

test('tests that jump to one body are the values of one Case',()=>{
  const r=procedure(assemble('8b4c2404','85c9','jne a',set(1),'jmp end',
    'a:','83f901','je list','83f902','je list','83f903','je list',
    '83f904','jl b','83f909','jg b',set(3),'jmp end',
    'b:','83f964','jle c',set(4),'jmp end','c:',set(5),'jmp end',
    'list:',set(2),'end:','c20400'));
  assert.deepEqual(r,['Select Case arg_8','Case 0','r = 1','Case 1, 2, 3','r = 2','Case 4 To 9','r = 3','Case Is > 100','r = 4','Case Else','r = 5','End Select']);
});

test('the sign of __vbaStrCmp is a comparison, two of them are a range',()=>{
  const cmp=n=>'ff7508'+text(n)+rt('__vbaStrCmp');
  const r=procedure(enter+assemble(cmp(0),'33db 85c0 0f9fc3',cmp(1),'33c9 85c0 0f9cc1 0bd9','jne b',set(1),'jmp end',
    'b:',cmp(2),'85c0','jl c',set(2),'jmp end','c:',set(3),'end:')+leave,{strings:['m','c','x']});
  assert.deepEqual(r.filter(l=>/If/.test(l)),['If arg_8 <= "m" And arg_8 >= "c" Then','ElseIf arg_8 >= "x" Then','End If']);
});

test('the operand pushed first is the left one in a Variant comparison',()=>{
  // push &arg; push &constant; constant = 5 (Integer)
  const r=procedure(enter+assemble('33c0','8d4508 8d4dc4 50 51 c745cc05000000 c745c402800000'+rt('__vbaVarTstGt'),'6685c0','je b',set(1),'jmp end','b:',set(2),'end:')+leave,{args:4});
  assert.deepEqual(r.slice(0,2),['If arg_8 > 5 Then','r = 1']);
});

test('If on Variant comparisons joined by Or needs no CBool',()=>{
  const eq=(n,to)=>'8d4508 8d4dc4 50 51 8d55'+to+' 52 c745cc'+le(n)+'c745c402800000'+rt('__vbaVarCmpEq');
  const r=procedure(enter+assemble(eq(1,'d4'),'50','8d4508 8d4db4 50 51 8d55e4 52 c745bc02000000 c745b402800000'+rt('__vbaVarCmpEq'),'50','8d4da4 51'+rt('__vbaVarOr'),'50'+rt('__vbaBoolVarNull'),'6685c0','je b',set(1),'jmp end','b:',set(2),'end:')+leave,{args:4});
  // the constants may print as values or through the temporaries that hold them
  const values=l=>l.replace(/var_\w+/g,v=>r.find(x=>x.startsWith(v+' = ')).split(' = ')[1]);
  assert.equal(values(r.find(l=>/^If/.test(l))),'If arg_8 = 1 Or arg_8 = 2 Then');
});

test('the opposite of a test on bits or on a number is = 0, not Not',()=>{
  // xor eax,eax; test byte [esp+4],4; jne end; mov eax,1
  assert.equal(procedure(assemble('33c0','f644240404','jne end',set(1),'end:','c20400')).find(l=>/^If/.test(l)),'If (arg_8 And 4) = 0 Then');
  // mov cx,[esp+4]; test cx,cx
  assert.equal(procedure(assemble('33c0','668b4c2404 6685c9','jne end',set(1),'end:','c20400')).find(l=>/^If/.test(l)),'If arg_8 = 0 Then');
});

test('a comparison of two halves is one Currency comparison',()=>{
  // edx:ecx < 100000: cmp edx,0; jg end; jl body; cmp ecx,186A0h; jae end
  const r=procedure(assemble('33c0','8b4c2404 8b542408','83fa00','jg end','jl body','81f9a0860100','jae end','body:',set(1),'end:','c20800'),{args:2});
  assert.equal(r.find(l=>/^If/.test(l)),'If arg_8 < 10@ Then');
  assert.equal(r.filter(l=>/^If/.test(l)).length,1);
});

test('a value loaded before the second test is set before it',()=>{
  // test ecx,ecx; jle else; test edx,edx; mov eax,1; jne end
  const r=procedure(assemble('8b4c2404 8b542408','85c9','jle no','85d2',set(1),'jne end','no:',set(2),'end:','c20800'),{args:2});
  assert.deepEqual(r,['If arg_8 > 0 Then','r = 1','If arg_C = 0 Then','r = 2','End If','Else','r = 2','End If']);
});

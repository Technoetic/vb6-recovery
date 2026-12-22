import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {inspect} from '../lib/flow.mjs';
import {checkLines,expression,secondReading} from '../lib/native-check.mjs';

// Hand-assembled procedures in the non-runnable parser image, as in engine.test.mjs.
const base=0x400000, code=0x980, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['rtcDoEvents','__vbaErrorOverflow','__vbaVarMove','__vbaVarTstGt','rtcMsgBox','__vbaStrCopy','rtcKillFiles','__vbaFreeVar','__vbaFreeVarList'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function read(hex,{args=1,strings={},doubles={}}={}) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  for (const [at,v] of Object.entries(doubles)) image.writeDoubleLE(v,at-base);
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  for (const [va,text] of Object.entries(strings)) s.an.strings.set(+va,{text,va:+va,kind:'unicode',refs:1});
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;s.project.objects[0].kind='Module';
  const doc=s.decompile(f.va), flow=inspect(s,f);
  // Marks on the text as it is, or after an edit of the lines.
  const marks=change=>{
    const lines=doc.lines.filter(l=>l.text).map(l=>({...l,issues:undefined})), d={...doc,lines:change?change(lines):lines};
    return [...checkLines(s,f,d,flow)].map(([id,why])=>[d.lines[id].text.trim(),why[0].split(' ')[0]]);
  };
  const swap=(from,to)=>marks(lines=>{
    const l=lines.find(q=>q.text.includes(from));
    assert.ok(l,from+' not in\n'+lines.map(q=>q.text).join('\n'));
    l.text=l.text.replace(from,to);
    return lines;
  });
  return {s,f,doc,flow,marks,swap,at:n=>f.va+n};
}

// mov eax,[esp+4]; cmp eax,5; jle end; call DoEvents; end: ret 4
const over5='8b442404 83f805 7e06 '+rt('rtcDoEvents')+' c20400';
test('a condition that the jump contradicts is marked',()=>{
  const r=read(over5);
  assert.deepEqual(r.marks(),[]);
  assert.deepEqual(r.swap('arg_8 > 5','5 < arg_8'),[]);
  assert.deepEqual(r.swap('arg_8 > 5','arg_8 <= 5'),[['If arg_8 <= 5 Then','direction']]);
  for (const wrong of ['arg_8 >= 5','arg_8 < 5','arg_8 = 5','arg_8 > 6']) assert.deepEqual(r.swap('arg_8 > 5',wrong),[['If '+wrong+' Then','condition']]);
});

test('each jump is read as its own comparison, from either side',()=>{
  // cmp eax,5; jcc end: the statement runs when the jump is not taken
  for (const [jump,op,turned,wrong] of [['7e','>','<','>='],['7d','<','>','<='],['7f','<=','>=','<'],['7c','>=','<=','>'],['75','=','=','<>'],['74','<>','<>','=']]) {
    const r=read('8b442404 83f805 '+jump+'06 '+rt('rtcDoEvents')+' c20400'), text='arg_8 '+op+' 5';
    assert.deepEqual(r.marks(),[],text);
    assert.deepEqual(r.swap(text,'5 '+turned+' arg_8'),[],turned);
    assert.equal(r.swap(text,'arg_8 '+wrong+' 5').length,1,wrong);
    assert.equal(r.swap(text,'5 '+op+' arg_8').length,/^(?:=|<>)$/.test(op)?0:1,'5 '+op+' arg_8');
  }
});

test('another constant is wrong even when the turned comparison would fit',()=>{
  // mov ecx,6; cmp eax,ecx; jle end
  const held=read('8b442404 b906000000 3bc1 7e06 '+rt('rtcDoEvents')+' c20400');
  assert.deepEqual(held.marks(),[]);
  assert.deepEqual(held.swap('arg_8 > 6','arg_8 < 5'),[['If arg_8 < 5 Then','condition']]);
  // cmp [global],5; jle end: the variable has no name of its own
  const global=read('833d'+le(base+0x4000)+'05 7e06 '+rt('rtcDoEvents')+' c20400');
  const text=cond=>global.marks(()=>[{text:'If '+cond+' Then',va:global.at(7),indent:1},{text:'DoEvents',va:global.at(9),indent:2},{text:'End If',indent:1}]);
  assert.deepEqual(text('Total > 5'),[]);
  assert.deepEqual(text('Total < 6'),[['If Total < 6 Then','condition']]);
});

test('a constant that the code negates first is compared with its sign',()=>{
  // mov ecx,[esp+4]; mov eax,5; neg eax; cmp ecx,eax; jle end
  const r=read('8b4c2404 b805000000 f7d8 3bc8 7e06 '+rt('rtcDoEvents')+' c20400');
  const text=cond=>r.marks(()=>[{text:'If '+cond+' Then',va:r.at(13),indent:1},{text:'DoEvents',va:r.at(15),indent:2},{text:'End If',indent:1}]);
  assert.deepEqual(text('arg_8 > -5'),[]);
  assert.deepEqual(text('arg_8 > 5'),[['If arg_8 > 5 Then','condition']]);
});

test('a Currency constant is known by its ten-thousandths',()=>{
  // cmp [global],15000; jle end: the variable has no name of its own
  const r=read('813d'+le(base+0x4000)+le(15000)+' 7e06 '+rt('rtcDoEvents')+' c20400');
  const text=cond=>r.marks(()=>[{text:'If '+cond+' Then',va:r.at(10),indent:1},{text:'DoEvents',va:r.at(12),indent:2},{text:'End If',indent:1}]).map(m=>m[1]);
  for (const [cond,mark] of [['Total > 1.5',[]],['1.5 < Total',[]],['Total <= 1.5',['direction']],['Total >= 1.5',['condition']]]) assert.deepEqual(text(cond),mark,cond);
});

test('an answer that waits in a temporary is followed, a lost one judges nothing',()=>{
  // neg, sbb, inc and neg turn "is zero" into True; the answer passes a release before the test
  const one='8d4df0 '+rt('__vbaFreeVar'), list='8d45f0 50 6a01 '+rt('__vbaFreeVarList')+'83c408 ';
  const kept=(dec,release=one)=>read('558bec 83ec20 8b4508 '+dec+'f7d8 1bc0 40 f7d8 668945ec '+release+'66837dec00 7506 '+rt('rtcDoEvents')+' 8be5 5d c20400');
  const text=(r,at,cond)=>r.marks(()=>[{text:'If '+cond+' Then',va:r.at(at),indent:1},{text:'DoEvents',va:r.at(at+2),indent:2},{text:'End If',indent:1}]);
  for (const [r,at] of [[kept(''),34],[kept('',list),40]]) {
    assert.deepEqual(text(r,at,'arg_8 <> 0'),[]);
    assert.deepEqual(text(r,at,'arg_8 = 0'),[['If arg_8 = 0 Then','direction']]);
  }
  // After dec eax the check no longer knows the value, so both readings pass.
  const lost=kept('48 ');
  for (const op of ['<>','=']) assert.deepEqual(text(lost,35,'arg_8 - 1 '+op+' 0'),[],op);
  // The text tests a variable that got its answer earlier.
  const named=read('8b442404 83f805 7406 '+rt('rtcDoEvents')+' c20400');
  for (const cond of ['Same','Not Same']) assert.deepEqual(text(named,7,cond),[],cond);
});

test('And and Or are followed through their jumps',()=>{
  // cmp eax,5; jle end; cmp eax,9; jg end; call DoEvents
  const r=read('8b442404 83f805 7e0b 83f809 7f06 '+rt('rtcDoEvents')+' c20400');
  assert.deepEqual(r.marks(),[]);
  assert.equal(r.swap(' And ',' Or ').length,1);
  assert.equal(r.swap('<= 9','> 9').length,1);
  // The second jump alone does not make up for the first one.
  const half=r.marks(lines=>{lines.find(l=>/^\s*If /.test(l.text)).text='If arg_8 <= 9 Then';return lines;});
  assert.deepEqual(half,[['If arg_8 <= 9 Then','condition']]);
});

test('And and Or without a jump between them are told apart',()=>{
  // cmp eax,1; sete al; mov ecx,[esp+8]; cmp ecx,2; setg cl; and eax,ecx; je end
  const code=op=>'8b442404 83f801 0f94c0 8b4c2408 83f902 0f9fc1 '+op+' 7406 '+rt('rtcDoEvents')+' c20800';
  for (const [op,right,wrong] of [['23c1','And','Or'],['0bc1','Or','And']]) {
    const r=read(code(op),{args:2});
    const text=word=>r.marks(()=>[{text:'If arg_8 = 1 '+word+' arg_C > 2 Then',va:r.at(22),indent:1},{text:'DoEvents',va:r.at(24),indent:2},{text:'End If',indent:1}]);
    assert.deepEqual(text(right),[]);
    assert.deepEqual(text(wrong),[['If arg_8 = 1 '+wrong+' arg_C > 2 Then','condition']]);
  }
});

test('Case lines are read as conditions on the same jumps',()=>{
  // cmp eax,1; je one; cmp eax,4; jl end; cmp eax,9; jg end; call DoEvents; ret 4; one: call MsgBox; end: ret 4
  const r=read('8b442404 83f801 7413 83f804 7c14 83f809 7f0f '+rt('rtcDoEvents')+' c20400 '+rt('rtcKillFiles')+' c20400');
  const text=(a,b)=>r.marks(()=>[{text:'Select Case arg_8',va:r.at(7)},{text:'Case '+a,va:r.at(7)},{text:'Kill "x"',va:r.at(28)},
    {text:'Case '+b,va:r.at(12)},{text:'DoEvents',va:r.at(19)},{text:'End Select'}]).filter(m=>/^Case/.test(m[0]));
  assert.deepEqual(text('1','4 To 9'),[]);
  for (const [a,b] of [['Is <> 1','4 To 9'],['1','4 To 8'],['1','Is < 4, Is > 9'],['2','4 To 9']]) assert.equal(text(a,b).length,1,a+' / '+b);
});

test('the first pushed Variant is the left side of a comparison',()=>{
  // push &x; push &(Integer 3); call VarTstGt; test ax,ax; je end; call DoEvents
  const r=read('558bec 83ec30 c745e002800000 c745e803000000 8d4508 50 8d4de0 51 '+rt('__vbaVarTstGt')+' 6685c0 7406 '+rt('rtcDoEvents')+' 8be5 5d c21000',{args:4});
  const text=cond=>r.marks(()=>[{text:'If '+cond+' Then',va:r.at(37),indent:1},{text:'DoEvents',va:r.at(39),indent:2},{text:'End If',indent:1}]);
  assert.deepEqual(text('arg_8 > 3'),[]);
  assert.equal(text('3 > arg_8').length,1);
});

test('a call without a line and a line without its call are marked',()=>{
  const r=read(rt('rtcDoEvents')+rt('rtcDoEvents')+' c20400');
  assert.deepEqual(r.marks(),[]);
  assert.deepEqual(r.marks(lines=>lines.slice(1)),[['DoEvents','lost-call']]);
  assert.equal(r.marks(lines=>[lines[0],lines[0],...lines.slice(1)]).length,1);
  // A third line for two calls, at an address of its own.
  assert.deepEqual(r.marks(lines=>[...lines,{text:'DoEvents',va:r.at(12),indent:1}]),[['DoEvents','extra-call']]);
});

test('a call through an object needs its member',()=>{
  // mov eax,[esp+4]; mov edx,[eax]; push eax; call [edx+44h]; DoEvents
  const r=read('8b442404 8b10 50 ff5244 '+rt('rtcDoEvents')+' c20400');
  const events={text:'DoEvents',va:r.at(10),indent:1};
  assert.deepEqual(r.marks(()=>[{text:'arg_8.Method_44',va:r.at(7),indent:1},events]),[]);
  assert.deepEqual(r.marks(()=>[events]),[['DoEvents','lost-member']]);
});

test('a store that outlives the procedure needs a line',()=>{
  // mov [global],eax; cmp eax,5; jle end; DoEvents
  const r=read('8b442404 a3'+le(base+0x4000)+' 83f805 7e06 '+rt('rtcDoEvents')+' c20400');
  const body=[{text:'If arg_8 > 5 Then',va:r.at(12),indent:1},{text:'DoEvents',va:r.at(14),indent:2},{text:'End If',indent:1}];
  assert.deepEqual(r.marks(()=>[{text:'Total = arg_8',va:r.at(4),indent:1},...body]),[]);
  assert.deepEqual(r.marks(()=>body),[['If arg_8 > 5 Then','lost-effect']]);
});

test('a sum with an overflow check needs its operator',()=>{
  // mov eax,[esp+4]; add eax,7; jo over; ret 4; over: call ErrorOverflow
  const r=read('8b442404 83c007 7003 c20400 '+rt('__vbaErrorOverflow'));
  assert.deepEqual(r.marks(),[]);
  assert.equal(r.swap('arg_8 + 7','arg_8')[0][1],'lost-operator');
  assert.equal(r.swap('+ 7','+ 41')[0][1],'invented');
});

test('a string constant and the value of an argument have to appear',()=>{
  // push "gone"; call Kill
  const at=base+0x5000, r=read('68'+le(at)+rt('rtcKillFiles')+' c20400',{strings:{[at]:'gone'}});
  const line=text=>r.marks(()=>[{text,va:r.at(5),indent:1}]);
  assert.deepEqual(line('Kill "gone"'),[]);
  assert.equal(line('Kill "other"')[0][1],'lost-text');
  assert.equal(line('Kill "gone" & "other"')[0][1],'invented');
  assert.deepEqual(line('Kill ?'),[],'a question mark already says it');
  assert.deepEqual(line('Kill ? & 41'),[],'and nothing else is said about the line');
});

test('a constant belongs to the call that takes it',()=>{
  // sub esp,30h; Variant(Integer 42) in [ebp-20h]; push its address; call MsgBox
  const r=read('558bec 83ec30 c745e002000000 c745e82a000000 8d45e0 50 '+rt('rtcMsgBox')+' 8be5 5d c20400');
  const line=text=>r.marks(()=>[{text,va:r.at(24),indent:1}]);
  assert.deepEqual(line('MsgBox 42'),[]);
  assert.deepEqual(line('MsgBox 48'),[['MsgBox 48','argument']],'48 is only the size of the frame');
});

test('a floating-point constant that the code loads has to appear',()=>{
  // fld qword [constant]; fstp qword [ebp-8]; DoEvents
  const at=base+0xe00, r=read('558bec 83ec08 dd05'+le(at)+' dd5df8 '+rt('rtcDoEvents')+' 8be5 5d c20400',{doubles:{[at]:2.75}});
  const events={text:'DoEvents',va:r.at(15),indent:1};
  assert.deepEqual(r.marks(()=>[{text:'var_8 = 2.75',va:r.at(12),indent:1},events]),[]);
  assert.deepEqual(r.marks(()=>[events]),[['DoEvents','lost-number']]);
});

test('a variable that is read needs the assignment that the code makes',()=>{
  // Variant(Integer 42) in [ebp-20h] is moved to [ebp-30h], then a comparison reads it
  const r=read('558bec 83ec30 c745e002000000 c745e82a000000 8d55e0 8d4dd0 '+rt('__vbaVarMove')+
    ' 8d45d0 50 8d4d08 51 '+rt('__vbaVarTstGt')+' 6685c0 7406 '+rt('rtcDoEvents')+' 8be5 5d c21000',{args:4});
  const body=[{text:'If var_30 > arg_8 Then',va:r.at(49),indent:1},{text:'DoEvents',va:r.at(51),indent:2},{text:'End If',indent:1}];
  assert.deepEqual(r.marks(()=>[{text:'var_30 = 42',va:r.at(26),indent:1},...body]),[]);
  assert.deepEqual(r.marks(()=>body),[['If var_30 > arg_8 Then','lost-store']]);
});

test('a byte is stored with its exact value',()=>{
  // mov byte [global],n, the same through al, and a word
  const cell=le(base+0x1138), hex=n=>Buffer.from([n]).toString('hex');
  for (const n of [128,200,254,255]) for (const body of ['c605'+cell+hex(n),'b0'+hex(n)+'a2'+cell]) {
    const r=read(body+' c20400'), marked=v=>r.marks(lines=>lines.map(l=>({...l,text:'var_18 = '+v}))).length;
    assert.equal(marked(n),0,'the value itself '+n);
    for (const v of [n-1,n+1,n-256,n-255,-n]) assert.equal(marked(v),1,v+' for '+n);
    assert.equal(marked('True'),n===255?0:1);
  }
  const word=read('66c705'+cell+'ffff c20400');
  assert.deepEqual(word.marks(lines=>lines.map(l=>({...l,text:'var_18 = -1'}))),[]);
});

test('marks become flags and a fault keeps the body',()=>{
  const r=read(over5), lines=r.doc.lines.filter(l=>l.text).map(l=>({...l}));
  lines[0].text='If arg_8 <= 5 Then';
  checkLines(r.s,r.f,{lines},r.flow);
  assert.deepEqual(lines.map(l=>l.issues),lines.map((l,id)=>id?undefined:['unproven-line']));
  const broken=[{text:'x = 1',va:1}];
  secondReading({},r.f,{lines:broken},{blocks:[{}]});
  assert.deepEqual(broken[0].issues,['unproven-line']);
});

test('expressions bind as in Visual Basic and nonsense is refused',()=>{
  const e=expression('Not a = 1 And b(2, "x""y") > -3# Or c.d');
  assert.equal(e.op,'Or');
  assert.equal(e.l.op,'And');
  assert.equal(e.l.l.k,'not');
  assert.equal(e.l.l.e.op,'=');
  assert.equal(e.l.r.l.args[1].v,'x"y');
  assert.equal(e.l.r.r.v,-3);
  for (const bad of ['a +','(a','a b','? > 1','']) assert.equal(expression(bad),undefined);
  assert.doesNotThrow(()=>expression('('.repeat(3000)+'a'+')'.repeat(3000)));
});

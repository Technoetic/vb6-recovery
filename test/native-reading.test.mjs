import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {inspect} from '../lib/flow.mjs';
import {checkLines} from '../lib/native-check.mjs';

// Hand-assembled code, as in native-compare.test.mjs. A word with @ names the
// place of the next instruction, so that a line can be put there.
const base=0x400000, code=0x980, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const orders={Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>='};
const helpers=['rtcDoEvents','rtcMsgBox','__vbaErrorOverflow','__vbaBoolVarNull','__vbaVarForInit','__vbaVarMove','__vbaI4Var',
  ...Object.keys(orders).map(k=>'__vbaVarCmp'+k),...['VarAdd','VarSub','VarMul','VarCat','CyAdd','CySub','CyMul','StrCat'].map(n=>'__vba'+n)];
const rt=name=>{assert.ok(helpers.includes(name),name);return ' ff15'+le(base+slots+4*helpers.indexOf(name))+' ';};
const events=rt('rtcDoEvents');
function read(text,{args=1,doubles={}}={}) {
  const at={};
  let hex='';
  for (const w of text.trim().split(/\s+/)) if (w[0]==='@') at[w.slice(1)]=hex.length/2;else hex+=w;
  const image=example('native'), bytes=Buffer.from(hex,'hex');
  bytes.copy(image,code);
  for (const [va,v] of Object.entries(doubles)) image.writeDoubleLE(v,va-base);
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;s.project.objects[0].kind='Module';
  const flow=inspect(s,f);
  return (...rows)=>{
    const lines=rows.map(([text,place])=>({text,va:place===undefined?undefined:f.va+at[place],indent:1}));
    return [...checkLines(s,f,{lines},flow)].map(([id,why])=>[lines[id].text,why[0].split(' ')[0]]);
  };
}
// One condition at @if around the DoEvents at @do.
const when=(marks,cond)=>marks(['If '+cond+' Then','if'],['DoEvents','do'],['End If']).map(m=>m[1]);
const opposite={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>'}, turned={'=':'=','<>':'<>','<':'>','>':'<','<=':'>=','>=':'<='};
// The right sign passes from either side and every other one is marked, also from either side.
function signs(marks,left,right,sign,label) {
  for (const op of Object.keys(opposite)) {
    const mark=op===sign?[]:[op===opposite[sign]?'direction':'condition'];
    assert.deepEqual(when(marks,left+' '+op+' '+right),mark,label+': '+left+' '+op+' '+right);
    assert.deepEqual(when(marks,right+' '+turned[op]+' '+left),mark,label+': '+right+' '+turned[op]+' '+left);
  }
}

test('a comparison of Variants that leaves its answer in a Variant has the first pushed value on the left',()=>{
  // push &x; push &y; push &answer; call VarCmpXx; push eax; call BoolVarNull; test ax,ax; je end; DoEvents
  for (const [name,sign] of Object.entries(orders)) {
    const marks=read('558bec 83ec30 8d4508 50 8d4d18 51 8d55d0 52'+rt('__vbaVarCmp'+name)+'50'+rt('__vbaBoolVarNull')+
      '6685c0 @if 7406 @do'+events+'8be5 5d c22000',{args:8});
    signs(marks,'arg_8','arg_18',sign,name);
  }
});

test('a comparison of reals has the loaded value on the left and the mask names the sign',()=>{
  // fld x; fcom(p) y; fnstsw ax; test ah,mask; jcc end; DoEvents. C0 says less, C3 says equal.
  for (const [mask,jump,sign] of [['01','74','<'],['01','75','>='],['40','74','='],['40','75','<>'],['41','74','<='],['41','75','>']])
    for (const compare of ['dc5d10','dc5510']) {
      const marks=read('558bec dd4508 '+compare+' dfe0 f6c4'+mask+' @if '+jump+'06 @do'+events+'5d c21000',{args:4});
      signs(marks,'arg_8','arg_10',sign,'mask '+mask+' jump '+jump);
    }
});

test('each arithmetic instruction for reals needs its own operator',()=>{
  // fld x; op y; fstp z; DoEvents
  const line=(marks,op)=>marks(['var_8 = arg_8 '+op+' arg_10','set'],['DoEvents','do']).map(m=>m[1]);
  const memory={dc4510:'+',dc6510:'-',dc6d10:'-',dc4d10:'*',da4510:'+',da6510:'-',da4d10:'*'};
  const stack={dec1:'+',dee9:'-',dee1:'-',dec9:'*'};
  for (const [op,sign] of [...Object.entries(memory),...Object.entries(stack).map(([op,sign])=>['dd4510 '+op,sign])]) {
    const marks=read('558bec 83ec08 dd4508 '+op+' @set dd5df8 @do'+events+'8be5 5d c21000',{args:4});
    // The check counts a sum and a difference as one kind, so it does not notice a swapped sign.
    for (const right of sign==='*'?['*']:['+','-']) assert.deepEqual(line(marks,right),[],op+' '+right);
    for (const wrong of sign==='*'?['+','-','&','/']:['*','&','/']) assert.deepEqual(line(marks,wrong),['lost-operator'],op+' '+wrong);
  }
});

test('each arithmetic helper needs its own operator',()=>{
  const all={VarAdd:'+',VarSub:'-',VarMul:'*',VarCat:'&',CyAdd:'+',CySub:'-',CyMul:'*',StrCat:'&'};
  for (const [name,sign] of Object.entries(all)) {
    // push &x; push &y; push &z; call helper; DoEvents
    const marks=read('558bec 83ec30 8d4508 50 8d4d18 51 8d55d0 52 @set'+rt('__vba'+name)+'@do'+events+'8be5 5d c22000',{args:8});
    const line=op=>marks(['var_30 = arg_8 '+op+' arg_18','set'],['DoEvents','do']).map(m=>m[1]);
    const same=/[-+]/.test(sign)?['+','-']:[sign];
    for (const op of ['+','-','*','&']) assert.deepEqual(line(op),same.includes(op)?[]:['lost-operator'],name+' '+op);
  }
});

// Two arguments in eax and on the stack: cmp eax,[esp+n]; jle end; DoEvents.
const pair=(load,offset)=>'8b4424'+load+' 3b4424'+offset+' @if 7e06 @do'+events;
const larger=(marks,label)=>{
  assert.deepEqual(when(marks,'arg_8 > arg_C'),[],label);
  assert.deepEqual(when(marks,'arg_C < arg_8'),[],label);
  assert.deepEqual(when(marks,'arg_C > arg_8'),['condition'],label);
  assert.deepEqual(when(marks,'arg_8 <= arg_C'),['direction'],label);
};
test('without a frame the arguments are found through every move of the stack pointer',()=>{
  larger(read(pair('04','08')+'c20800',{args:2}),'untouched');
  larger(read('83ec08 '+pair('0c','10')+'83c408 c20800',{args:2}),'sub esp,8');
  larger(read('83ec08 83c408 '+pair('04','08')+'c20800',{args:2}),'add esp,8');
  larger(read('56 '+pair('08','0c')+'5e c20800',{args:2}),'push esi');
  larger(read('56 5e '+pair('04','08')+'c20800',{args:2}),'pop esi');
  // push x; call I4Var: the helper takes its argument off the stack.
  larger(read('ff742404'+rt('__vbaI4Var')+pair('04','08')+'c20800',{args:2}),'I4Var');
  // push three addresses; call VarCmpGt takes them all.
  larger(read('50 50 50'+rt('__vbaVarCmpGt')+pair('04','08')+'c20800',{args:2}),'VarCmpGt');
  // So do the operators that leave their result in a Variant.
  for (const [name,op] of [['VarAdd','+'],['VarSub','-'],['VarMul','*'],['VarCat','&']]) {
    const marks=read('50 50 50 @set'+rt('__vba'+name)+pair('04','08')+'c20800',{args:2});
    larger((...rows)=>marks(['x = y '+op+' z','set'],...rows),name);
  }
});
test('after a call that takes an unknown number of arguments no name is guessed',()=>{
  // push y; call MsgBox: whether the argument is still there is not known.
  const marks=read('ff742408'+rt('rtcMsgBox')+pair('04','08')+'c20800',{args:2});
  for (const cond of ['arg_8 > arg_C','arg_C > arg_8']) assert.deepEqual(marks(['MsgBox arg_C','if'],['If '+cond+' Then','if'],['DoEvents','do'],['End If']),[],cond);
});

test('the overflow check of a sum is no decision of the source',()=>{
  // cmp x,5; jle end; add x,7; jo over; cmp x,9; jle end; DoEvents; end: ret 4; over: call ErrorOverflow
  const marks=read('8b442404 83f805 @if 7e10 83c007 700e 83f809 7e06 @do'+events+'c20400'+rt('__vbaErrorOverflow'));
  assert.deepEqual(when(marks,'arg_8 > 5 And arg_8 + 7 > 9'),[]);
  for (const wrong of ['arg_8 > 5 And arg_8 + 7 < 9','arg_8 > 5 And arg_8 + 7 <= 9','arg_8 > 5 Or arg_8 + 7 > 9'])
    assert.deepEqual(when(marks,wrong),['condition'],wrong);
});

test('a line that reads and sets one variable is its own assignment',()=>{
  // Integer 1 in [ebp-20h]; push &v; push &one; push &sum; call VarAdd; v = sum; VarCmpGt v, x
  const marks=read('558bec 83ec60 c745e002000000 c745e801000000 8d45d0 50 8d4de0 51 8d55c0 52'+rt('__vbaVarAdd')+
    '8bd0 8d4dd0 @set'+rt('__vbaVarMove')+'8d45d0 50 8d4d08 51 8d55c0 52'+rt('__vbaVarCmpGt')+'50'+rt('__vbaBoolVarNull')+
    '6685c0 @if 7406 @do'+events+'8be5 5d c21000',{args:4});
  const lines=(...set)=>marks(...set,['If var_30 > arg_8 Then','if'],['DoEvents','do'],['End If']);
  assert.deepEqual(lines(['var_30 = var_30 + 1','set']),[]);
  assert.ok(lines(['var_38 = var_30 + 1','set']).some(m=>m[1]==='lost-store'));
});

test('a loop that counts by one has no Step, any other step is printed',()=>{
  // Integers 2, 5 and the step in Variants; push their addresses and two of the loop; call VarForInit
  const loop=step=>read('558bec 81eca0000000 c745e002000000 c745e802000000 c745d002000000 c745d805000000 c745c002000000 c745c8'+le(step)+
    ' 8d45c0 50 8d45d0 50 8d45e0 50 8d4590 50 8d4580 50 @for'+rt('__vbaVarForInit')+'@do'+events+'8be5 5d c20400');
  const line=(marks,text)=>marks([text,'for'],['DoEvents','do'],['Next']).filter(m=>/^For/.test(m[0])).map(m=>m[1]);
  assert.deepEqual(line(loop(1),'For var_80 = 2 To 5'),[]);
  assert.deepEqual(line(loop(1),'For var_80 = 2 To 6'),['argument']);
  assert.deepEqual(line(loop(3),'For var_80 = 2 To 5 Step 3'),[]);
  assert.deepEqual(line(loop(3),'For var_80 = 2 To 5'),['argument']);
});

test('a real number or a date in a Variant belongs to the call that takes it',()=>{
  // Variant(type, 2.75) in [ebp-20h]; push its address; call MsgBox
  for (const type of [5,7]) {
    const marks=read('558bec 83ec30 c745e0'+le(type)+' c745e800000000 c745ec00000640 8d45e0 50 @say'+rt('rtcMsgBox')+'8be5 5d c20400');
    const line=text=>marks([text,'say']).map(m=>m[1]);
    for (const right of ['MsgBox 2.75','MsgBox CDate(2.75)']) assert.deepEqual(line(right),[],right);
    // 48 is the size of the frame: the number is in the code, but not in this call.
    for (const wrong of ['MsgBox 48','MsgBox CDate(48)','MsgBox "x"']) assert.deepEqual(line(wrong),['argument'],type+' '+wrong);
  }
});

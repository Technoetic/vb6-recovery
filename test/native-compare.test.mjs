import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {inspect} from '../lib/flow.mjs';
import {checkLines} from '../lib/native-check.mjs';

// Hand-assembled code, as in native-check.test.mjs, against lines written by hand.
const base=0x400000, code=0x980, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const oneArgument=['BoolVar','BoolVarNull','LenBstrB','I2Str','I4Var','R4Var','R8Str','StrI2','UI1I4','CyVar','DateVar','BoolStr'].map(n=>'__vba'+n);
const helpers=['rtcDoEvents','rtcKillFiles','rtcMsgBox','__vbaVarTstGt','__vbaObjIs','__vbaStrCmp','__vbaStrTextCmp',...oneArgument];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
const events=rt('rtcDoEvents'), kill=rt('rtcKillFiles');
// Returns marks([text, offset of its instruction], ...) -> [[text, first word of the reason]].
function read(hex,args=1) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;s.project.objects[0].kind='Module';
  const flow=inspect(s,f);
  return (...rows)=>{
    const lines=rows.map(([text,at,kind])=>({text,va:at===undefined?undefined:f.va+at,kind,indent:1}));
    return [...checkLines(s,f,{lines},flow)].map(([id,why])=>[lines[id].text,why[0].split(' ')[0]]);
  };
}
// One condition around DoEvents.
const when=(marks,at,cond)=>marks(['If '+cond+' Then',at],['DoEvents',at+2],['End If']).map(m=>m[1]);

const opposite={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>'}, turned={'=':'=','<>':'<>','<':'>','>':'<','<=':'>=','>=':'<='};
// The right sign passes from either side; its opposite and every other sign are marked.
function signs(marks,at,right,label) {
  assert.deepEqual(when(marks,at,'arg_8 '+right+' 5'),[],label+' '+right);
  assert.deepEqual(when(marks,at,'5 '+turned[right]+' arg_8'),[],label+' turned');
  for (const wrong of Object.keys(opposite)) if (wrong!==right)
    assert.deepEqual(when(marks,at,'arg_8 '+wrong+' 5'),[wrong===opposite[right]?'direction':'condition'],label+' '+wrong);
}
test('every conditional jump, signed or not, allows one comparison',()=>{
  // cmp eax,5; jcc end; DoEvents: the statement runs when the jump is not taken
  for (const [jump,right] of [['74','<>'],['75','='],['7c','>='],['72','>='],['7e','>'],['76','>'],['7f','<='],['77','<='],['7d','<'],['73','<']])
    signs(read('8b442404 83f805 '+jump+'06 '+events+' c20400'),7,right,'j'+jump);
});

test('every comparison kept as a value, signed or not, allows one comparison',()=>{
  // cmp eax,5; setcc al; test al,al; je end; DoEvents
  for (const [set,right] of [['94','='],['95','<>'],['9c','<'],['92','<'],['9e','<='],['96','<='],['9f','>'],['97','>'],['9d','>='],['93','>=']])
    signs(read('8b442404 83f805 0f'+set+'c0 84c0 7406 '+events+' c20400'),12,right,'set'+set);
});

test('a conversion takes its own argument and leaves the one pushed before it',()=>{
  // push &x; push [ebp+28h]; call conversion; push eax; call VarTstGt; test ax,ax; je end; DoEvents
  for (const name of oneArgument) {
    const marks=read('558bec 83ec30 8d4508 50 ff7528 '+rt(name)+' 50 '+rt('__vbaVarTstGt')+' 6685c0 7406 '+events+' 8be5 5d c22400',9);
    for (const [cond,mark] of [['arg_8 > y',[]],['y < arg_8',[]],['arg_8 <= y',['direction']],['arg_8 < y',['condition']],['y > arg_8',['condition']]])
      assert.deepEqual(when(marks,29,cond),mark,name+' '+cond);
  }
});

test('Is compares two objects and its opposite is marked',()=>{
  // push x; push y; call ObjIs; test ax,ax; je end; DoEvents
  const marks=read('558bec ff7508 ff750c '+rt('__vbaObjIs')+' 6685c0 7406 '+events+' 5d c20800',2);
  for (const right of ['arg_8 Is arg_C','arg_C Is arg_8']) assert.deepEqual(when(marks,18,right),[],right);
  assert.deepEqual(when(marks,18,'Not arg_8 Is arg_C'),['direction']);
});

test('one place cannot follow both when a condition holds and when it does not',()=>{
  // cmp eax,1; je one; cmp eax,2; je ...; cmp eax,3; jne two; one: DoEvents; two: Kill
  const run=second=>read('8b442404 83f801 740a 83f802 74'+second+' 83f803 7506 '+events+kill+' c20400')(
    ['If arg_8 = 1 Or arg_8 = 2 Or arg_8 = 3 Then',7],['DoEvents',19],['End If'],['Kill "x"',25]).map(m=>m[1]);
  assert.deepEqual(run('05'),[]);
  assert.deepEqual(run('0b'),['condition'],'2 goes where every other number goes');
});

test('a class id in a statement is no Visual Basic, in a declaration it names the type',()=>{
  const marks=read(events+' c20400'), id='{10000000-1234-0000-0000-000000000000}';
  assert.deepEqual(marks(['Dim var_8 As '+id,undefined,'decl'],['DoEvents',0]),[]);
  assert.deepEqual(marks(['Set var_8 = New '+id,0],['DoEvents',0]),[['Set var_8 = New '+id,'class']]);
});

test('an argument that the code leaves out has no name in the text',()=>{
  // Variant(Error 80020004h) in [ebp-20h]; push its address; call MsgBox
  const marks=read('558bec 83ec30 c745e00a000000 c745e804000280 8d45e0 50 '+rt('rtcMsgBox')+' 8be5 5d c20400');
  assert.deepEqual(marks(['MsgBox "x"',24]),[]);
  assert.deepEqual(marks(['MsgBox "x", var_20',24]),[['MsgBox "x", var_20','omitted']]);
});

test('a statement shared by two branches may be printed in each, not twice in one',()=>{
  // cmp eax,5; jcc L; DoEvents; L: Kill
  for (const [jump,open,...others] of [['7e',['If arg_8 > 5 Then',7],['Else'],['End If']],
    ['75',['If arg_8 = 5 Then',7],['ElseIf arg_8 <> 5 Then',7],['End If']],
    ['75',['Case 5',7],['Case Else'],['End Select']]]) {
    const marks=read('8b442404 83f805 '+jump+'06 '+events+kill+' c20400'), [other,end]=others;
    const head=/^Case/.test(open[0])?[['Select Case arg_8',7]]:[], tail=['Kill "x"',15];
    assert.deepEqual(marks(...head,open,['DoEvents',9],tail,other,tail,end),[],other[0]);
    assert.deepEqual(marks(...head,open,['DoEvents',9],tail,tail,other,tail,end),[[tail[0],'printed']],other[0]);
  }
});

test('calls in one line have to stand in the order of the code',()=>{
  // call DoEvents; call MsgBox; call Kill
  const marks=read(events+rt('rtcMsgBox')+kill+' c20400');
  const line=text=>marks([text,12]).map(m=>m[1]).filter(m=>m==='call-order');
  for (const right of ['x = (DoEvents() + MsgBox("a")) + Kill("b")','x = Kill(MsgBox(DoEvents()))','Kill MsgBox(DoEvents())',
    'If DoEvents() + MsgBox("a") = Kill("b") Then','Call Kill(DoEvents() + MsgBox("a"))']) assert.deepEqual(line(right),[],right);
  for (const wrong of ['x = Kill("b") + (DoEvents() + MsgBox("a"))','x = DoEvents(Kill(MsgBox("a")))','DoEvents MsgBox("a") + Kill("b")',
    'If MsgBox("a") = DoEvents() + Kill("b") Then']) assert.deepEqual(line(wrong),['call-order'],wrong);
  // The same name twice, or another set of names, says nothing about the order.
  for (const unclear of ['x = MsgBox("a") + DoEvents() + MsgBox("b")','x = Kill("b") + DoEvents()']) assert.deepEqual(line(unclear),[],unclear);
});

test('a comparison of two texts is judged with and without regard to case',()=>{
  // push x; push y; call the comparison; test eax,eax; jne end; DoEvents
  for (const name of ['__vbaStrCmp','__vbaStrTextCmp']) {
    const marks=read('558bec ff7508 ff750c '+rt(name)+' 85c0 7506 '+events+' 5d c20800',2);
    assert.deepEqual(when(marks,17,'arg_8 = arg_C'),[],name);
    assert.deepEqual(when(marks,17,'arg_8 <> arg_C'),['direction'],name);
    assert.deepEqual(when(marks,17,'arg_8 < arg_C'),['condition'],name);
  }
});

test('a fraction that the code does not show in a known form proves nothing',()=>{
  // mov ecx,25000; cmp [global],15000; jle end; DoEvents: 15000 is 1.5 as a Currency and no form of 2.5
  const marks=read('b9'+le(25000)+'813d'+le(base+0x4000)+le(15000)+' 7e06 '+events+' c20400');
  assert.deepEqual(when(marks,15,'Total < 1.5'),['condition']);
  assert.deepEqual(when(marks,15,'Total < 2.5'),[]);
});

test('another constant is wrong on either side of the printed comparison',()=>{
  // mov ecx,6; cmp eax,ecx; jle end; DoEvents
  const marks=read('8b442404 b906000000 3bc1 7e06 '+events+' c20400');
  for (const right of ['arg_8 > 6','6 < arg_8']) assert.deepEqual(when(marks,11,right),[],right);
  for (const wrong of ['arg_8 < 5','5 > arg_8']) assert.deepEqual(when(marks,11,wrong),['condition'],wrong);
});

test('a line stands for the last call before it, so the earlier call is the missing one',()=>{
  // DoEvents; Kill; DoEvents
  const marks=read(events+kill+events+' c20400');
  assert.deepEqual(marks(['DoEvents',0],['Kill "x"',6],['DoEvents',12]),[]);
  assert.deepEqual(marks(['Kill "x"',6],['DoEvents',12]),[['Kill "x"','lost-call']]);
});

test('or eax, -1 is the constant -1',()=>{
  // mov ecx,x; or eax,-1; cmp ecx,eax; jne end; DoEvents, with 32 and with 16 bits
  for (const [hex,at] of [['8b4c2404 83c8ff 3bc8 7506',9],['8b4c2404 6683c8ff 663bc8 7506',11]]) {
    const marks=read(hex+events+' c20400');
    assert.deepEqual(when(marks,at,'arg_8 = -1'),[],hex);
    assert.deepEqual(when(marks,at,'arg_8 = 1'),['condition'],hex);
    assert.deepEqual(when(marks,at,'arg_8 <> -1'),['direction'],hex);
  }
  // One byte of a register is no constant for the whole one.
  assert.deepEqual(when(read('8b4c2404 0cff 3bc8 7506'+events+' c20400'),8,'arg_8 = 1'),[]);
});

test('a mask is judged by the width that the code shows, and by every width when it shows none',()=>{
  const mask=(hex,at,...values)=>{const marks=read(hex);return values.filter(v=>!marks(...hex.includes(events)?[['DoEvents',5]]:[],['x = y And '+v,at]).some(m=>m[1]==='mask'));}, x='a3'+le(base+0x1108), b='a2'+le(base+0x1108);
  // mov eax,[esp+4]; and ah,0Fh: the parameter can be a Long or an Integer, never only its second byte.
  assert.deepEqual(mask('8b442404 80e40f '+x+' c20400',7,'-61441','4095','3840','15'),['-61441','4095']);
  // movsx eax, word [x]; test ah, 80h: the sign of an Integer, as a Long or as an Integer.
  assert.deepEqual(mask('0fbf05'+le(base+0x1104)+' f6c480 '+x+' c20400',7,'32768','-32768','128'),['32768','-32768']);
  // movzx eax, byte [x]; or ah, 20h: 8192 for a Byte that was widened.
  assert.deepEqual(mask('0fb605'+le(base+0x1104)+' 80cc20 '+x+' c20400',7,'8192','32'),['8192']);
  // mov eax,[x]; and al,0F0h: a Long.
  assert.deepEqual(mask('a1'+le(base+0x1104)+' 24f0 '+x+' c20400',7,'-16','240'),['-16']);
  // A call in between leaves a result of unknown width.
  assert.deepEqual(mask('a1'+le(base+0x1104)+events+' 24f0 '+b+' c20400',13,'-16','240','241'),['-16','240']);
});

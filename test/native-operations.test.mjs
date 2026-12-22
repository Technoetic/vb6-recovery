import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {inspect} from '../lib/flow.mjs';
import {checkLines,compare,expression,operations,readCode} from '../lib/native-check.mjs';

// Hand-assembled code, as in native-reading.test.mjs, with every runtime name at a slot of its own.
const base=0x400000, code=0x980, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
function read(hex,{names=[],args=1,strings={}}={}) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  const {s}=openProject(image);
  names.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  for (const [va,text] of Object.entries(strings)) s.an.strings.set(+va,{text,va:+va,kind:'unicode',refs:1});
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;s.project.objects[0].kind='Module';
  const flow=inspect(s,f);
  const marks=(...rows)=>{
    const lines=rows.map(([text,at,kind])=>({text,va:at===undefined?undefined:f.va+at,kind,indent:1}));
    return [...checkLines(s,f,{lines},flow)].map(([id,why])=>[lines[id].text,...why]);
  };
  return {s,f,flow,marks,code:readCode(s,f,flow)};
}
const call=n=>'ff15'+le(base+slots+4*n);

test('each runtime function is missed under the name that Visual Basic gives it',()=>{
  const own=`LeftChar Left,RightChar Right,MidChar Mid,LeftTrim LTrim,RightTrim RTrim,UpperCase UCase,LowerCase LCase,InStrChar InStr,StrConvVar2 StrConv,VarFromFormat Format,
BstrFromFormat Format,CurrentDir CurDir,R8ValFromBstr Val,AnsiValue Asc,CharValue AscW,BstrFromAnsi Chr,VarBstrFromAnsi Chr,BstrFromChar ChrW,VarBstrFromChar ChrW,BstrFromByte ChrB,
GetPresentDate Now,GetTimer Timer,KillFiles Kill,MakeDir MkDir,RemoveDir RmDir,ChangeDir ChDir,ChangeDrive ChDrive,GetFileAttr GetAttr,SetFileAttr SetAttr,EndOfFile EOF,FileLength LOF,
FileLocation Loc,FileSeek Seek,CreateObject2 CreateObject,RandomNext Rnd,GetMonthOfYear Month,GetDayOfMonth Day,GetYear Year,GetHourOfDay Hour,GetMinuteOfHour Minute,GetSecondOfMinute Second,
GetDayOfWeek Weekday,PackDate DateSerial,PackTime TimeSerial,GetDateValue DateValue,GetTimeValue TimeValue,ImmediateIf IIf,CVErrFrom CVErr,GetErl Erl,ErrObj Err,CompareBstr StrComp,
LeftCharVar Left,LeftCharBstr Left,UpperCaseVar UCase,MidCharBstr Mid`.split(/,\s*/).map(q=>q.split(' '));
  const same=`MsgBox InputBox Trim Space String Replace Split Join StrReverse Filter InStrRev FormatNumber FormatCurrency FormatDateTime FormatPercent MonthName WeekdayName Dir IsNumeric IsDate
IsArray IsEmpty IsNull IsObject IsMissing IsError RGB QBColor Shell DoEvents Beep FreeFile FileCopy FileLen FileDateTime GetObject CreateObject Command Environ GetSetting SaveSetting
DeleteSetting GetAllSettings SendKeys AppActivate Randomize TypeName VarType DateAdd DateDiff DatePart Sqr Log Exp Sin Cos Tan Atn Round CallByName Choose Switch Partition LoadResString
LoadResData LoadResPicture Array`.split(/\s+/).flatMap(n=>[[n,n],[n+'Var',n],[n+'Bstr',n]]);
  const statements=Object.entries({RaiseEvent:'RaiseEvent',Error:'Error',FileOpen:'Open',FileClose:'Close',Erase:'Erase',End:'End',LenBstr:'Len',InStr:'InStr',VarForInit:'For',PrintFile:'Print',LineInputStr:'Input'});
  for (const [name,word] of [...[...own,...same].map(([a,b])=>['rtc'+a,b]),...statements.map(([a,b])=>['__vba'+a,b])]) {
    const {marks}=read(call(0)+'c20400',{names:[name]});
    assert.deepEqual(marks(['x = 1',0]),[['x = 1','lost-call '+word.toUpperCase()]],name);
    assert.deepEqual(marks(['x = '+word+'()',0]),[],name);
  }
  for (const name of ['rtcUnknownThing','__vbaStrMove','rtc']) assert.deepEqual(read(call(0)+'c20400',{names:[name]}).marks(['x = 1',0]),[],name);
});

test('only a call that acts is wrong when the text has one more of them',()=>{
  const extra=(name,word)=>read(call(0)+'c20400',{names:[name]}).marks([word+' 1',0],['y = '+word+'(1)',6]).map(m=>m[1]);
  for (const word of ['MsgBox','InputBox','Shell','DoEvents','Dir','CreateObject','FileCopy','SendKeys','SaveSetting','DeleteSetting','CallByName']) assert.deepEqual(extra('rtc'+word,word),['extra-call '+word.toUpperCase()],word);
  assert.deepEqual(extra('rtcRandomNext','Rnd'),['extra-call RND']);
  assert.deepEqual(extra('rtcKillFiles','Kill'),['extra-call KILL']);
  assert.deepEqual(extra('__vbaRaiseEvent','RaiseEvent'),['extra-call RAISEEVENT']);
  for (const [name,word] of [['rtcTrim','Trim'],['rtcGetYear','Year'],['rtcRound','Round']]) assert.deepEqual(extra(name,word),[],word);
});

// The kinds of the operations that code needs, in order.
const kinds=(hex,names)=>operations(read(hex,{names}).code).map(q=>q.kind).join(' ');
const over='c20400'+call(0), fault=['__vbaErrorOverflow'];
// op; jo over; ret 4; over: call ErrorOverflow
const checked=(op,skip='')=>'8b442404 8b4c2408'+op+skip+'7003'+over;
test('a sum counts when its overflow is checked, and not otherwise',()=>{
  for (const [op,kind] of [['03c1','+'],['2bc1','+'],['40','+'],['48','+'],['f7d8','+'],['0fafc1','*'],['6bc003','*'],['69c000010000','*'],['83c007','+'],['83442404 07','+'],['ff442404','+'],['03c0','+*'],['0fafc0','*']])
    assert.equal(kinds(checked(op),fault),kind,op);
  for (const op of ['23c1','0bc1','33c1','3bc1','85c0','d1e0','f7e1','99f7f9','83c408']) assert.equal(kinds(checked(op),fault),'',op);
  assert.equal(kinds('8b442404 03c1 c20400',fault),'','no check');
  // What keeps the overflow flag may stand between the two, everything else ends it.
  for (const quiet of ['8bd8','8d4801','50','58','90','0fbec9','0fb6c9','f7d1','0f94c1','99','6699','d9e8']) assert.equal(kinds(checked('03c1',quiet),fault),'+',quiet);
  for (const ends of ['3bc1','85c0','23c1','c1e002']) assert.equal(kinds(checked('03c1',ends),fault),'',ends);
  // Each check belongs to the last sum before it, and to one only.
  assert.equal(kinds('8b442404 03c1 7009 0fafc1 7004 7002 c3 90'+call(0),fault),'+ *');
});
test('a check that follows a plain jump still belongs to the sum before it',()=>{
  // add eax,ecx; jmp next; next: ...; jo over; ret 4; over: call ErrorOverflow
  const way=(jump,next)=>kinds('03c1'+jump+next+'7003'+over,fault);
  for (const next of ['','8bd8','50']) assert.equal(way('eb00',next),'+',next);
  // A comparison, a second jump or a decision in between ends it.
  for (const [jump,next] of [['eb00','3bc1'],['eb00','eb00'],['7400','']]) assert.equal(way(jump,next),'',jump+next);
});
test('each instruction for reals and each helper counts once, in the order of the code',()=>{
  const memory={dc4508:'+',d84508:'+',dc6508:'+',dc6d08:'+',da4508:'+',de4508:'+',da6508:'+',dc4d08:'*',d84d08:'*',da4d08:'*',dec1:'+',dee9:'+',dee1:'+',dec9:'*',d8c1:'+*',d8e1:'+',d8c9:'*'};
  for (const [op,kind] of Object.entries(memory)) assert.equal(kinds('558bec dd4508'+op+'5dc21000'),kind,op);
  for (const op of ['dc7508','def9','d9e0','d9e1','d9fa','dd5d08']) assert.equal(kinds('558bec dd4508'+op+'5dc21000'),'',op);
  const helpers={VarAdd:'+',VarSub:'+',VarMul:'*',VarCat:'&',CyAdd:'+',CySub:'+',CyMul:'*',StrCat:'&',StrAdd:'+',VarDiv:'',VarPow:'',CyMulI2:'',VarAddX:''};
  for (const [name,kind] of Object.entries(helpers)) assert.equal(kinds(call(0)+'c20400',['__vba'+name]),kind,name);
  assert.equal(kinds('558bec dd4508'+call(1)+'dc4508'+call(0)+'5dc21000',['__vbaStrCat','__vbaCyMul']),'* + &');
});

test('operators in a line are counted by their kind, signs and exponents are not',()=>{
  // Two checked sums, one product and one joined text.
  const r=read('8b442404 03c1 7015 03c1 7011 0fafc1 700c'+call(1)+'c20400 9090'+call(0),{names:['__vbaErrorOverflow','__vbaStrCat']});
  const lost=text=>r.marks([text,30]).flatMap(m=>m.slice(1)).filter(m=>/^lost-operator/.test(m)).map(m=>m.split(' ')[1]).sort().join('');
  assert.equal(lost('x = (a + b - c) * d & e'),'');
  assert.equal(lost('x = (a - b - c) * d & e'),'');
  for (const [text,what] of [['x = a','&*++'],['x = (a + b) * d & e','+'],['x = a + b - c & e','*'],['x = (a + b - c) * d','&'],['x = a + 1E+5 * d & e','+'],['x = a + -5 * d & e','+'],['x = (a + b - c) * &H10','&'],
    ['x = "a + b - c" * d & e','++']]) assert.equal(lost(text),what,text);
  assert.equal(r.marks(["' x",30,'comment'],['Next i',30]).flatMap(m=>m.slice(1)).filter(m=>/^lost-operator \+/.test(m)).length,1,'Next adds one');
});

test('a printed expression binds as Visual Basic does, for every operator',()=>{
  const e=text=>expression(text), order=[['Imp'],['Eqv'],['Xor'],['Or'],['And'],['=','<>','<','>','<=','>=','Like','Is'],['&'],['+','-'],['Mod'],['\\'],['*','/'],['^']];
  order.forEach((low,i)=>order.forEach((high,k)=>{ for (const a of low) for (const b of high) {
    const first=e('x '+a+' y '+b+' z'), tight=k>i;
    // The tighter one lies below; equals bind from the left.
    assert.deepEqual([first.op,tight?first.r.op:first.l.op],tight?[a,b]:[b,a],a+' '+b);
  } }));
  assert.deepEqual([e('Not x = y').k,e('Not x And y').op,e('Not x And y').l.k],['not','And','not']);
  assert.deepEqual([e('-x ^ y').k,e('-x ^ y').e.op,e('-x * y').op,e('-x * y').l.k],['neg','^','*','neg']);
  assert.deepEqual(e('-5'),{k:'num',v:-5,t:''});
});
test('numbers, texts, names and calls are read as they are printed',()=>{
  const n=text=>[expression(text).v,expression(text).t];
  assert.deepEqual([n('12'),n('1.5'),n('.5'),n('2E+3'),n('2E-3'),n('7#'),n('7@'),n('7!')],[[12,''],[1.5,''],[.5,''],[2000,''],[.002,''],[7,'#'],[7,'@'],[7,'!']]);
  assert.deepEqual([n('&HFF')[0],n('&HFFFFFFFF&')[0],n('&H80000000')[0],n('&O17')[0]],[255,-1,-2147483648,15]);
  assert.deepEqual([expression('True'),expression('False')],[{k:'num',v:-1,bool:true},{k:'num',v:0,bool:true}]);
  assert.equal(expression('"a ""b"""').v,'a "b"');
  assert.equal(expression('#1/2/2003 4:05:06 PM#').k,'date');
  assert.deepEqual(expression('New Clock'),{k:'new'});
  const c=expression('a.b(1, , c)(2).d');
  assert.deepEqual([c.k,c.v,c.o.k,c.o.args.length,c.o.f.args.length,c.o.f.f.v],['member','d','call',1,2,'b']);
  assert.deepEqual(expression('f(1 To 5)').args.map(a=>a.v),[1,5]);
  for (const bad of ['a.','a.1','f(1','f 1',')','(a, b)','()','* 2','Not','-','a = = b','New Clock x']) assert.equal(expression(bad),undefined,bad);
  assert.ok(expression('a'+' + a'.repeat(1999)));
  assert.equal(expression('a'+' + a'.repeat(2001)),undefined);
});

test('a string variable that changes between the two sides of a comparison is known by its name',()=>{
  // The left side was read while var_10 held "a", the right side when it held "b".
  const code={op:'=',l:{n:'var_10',s:'a'},r:{n:'var_10',s:'b'}};
  for (const [text,verdict] of [['"a" = var_10','same'],['var_10 = "b"','same'],['"a" <> var_10','not'],['"c" = var_10','bad']])
    assert.equal(compare(expression(text),code),verdict,text);
});

test('a printed comparison is judged by the operands that are known',()=>{
  const id=v=>({k:'id',v}), num=v=>({k:'num',v,t:''}), t=(op,l,r)=>({op,l,r}), x={n:'x'}, y={n:'y'}, c=v=>({c:v,imm:true});
  assert.equal(compare(t('>',id('x'),id('y')),t('>',x,y)),'same');
  assert.equal(compare(t('<=',id('x'),id('y')),t('>',x,y)),'not');
  assert.equal(compare(t('>=',id('x'),id('y')),t('>',x,y)),'bad');
  assert.equal(compare(t('<',id('y'),id('x')),t('>',x,y)),'same');
  assert.equal(compare(t('>',id('x'),num(5)),t('>',x,c(5))),'same');
  assert.equal(compare(t('>',id('x'),num(6)),t('>',x,c(5))),'bad');
  assert.equal(compare(t('<',num(6),id('x')),t('>',x,c(5))),'bad');
  assert.equal(compare(t('>',id('a'),id('b')),t('>',x,y)),undefined,'two other names');
  for (const none of [undefined,{},{op:'and'},{op:'or'}]) assert.equal(compare(t('=',id('x'),num(1)),none),undefined);
});

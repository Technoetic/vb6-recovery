// The runtime library once more, as its type library and the language reference
// describe it. The reader's own tables have to say the same, entry by entry: a
// wrong name, type or default there puts another function into the source text.
import test from 'node:test';
import assert from 'node:assert/strict';
import {builtins,extender,runtimeFunction,slotsOf,wellKnown} from '../lib/pcode-names.mjs';

// Export and declaration. Brackets are arguments the source may leave out. A
// star: the calling convention rests on the size of the arguments at the call.
const functions=`
rtcAnsiValueBstr Asc(String) As Integer
rtcByteValueBstr AscB(String) As Integer
rtcCharValueBstr AscW(String) As Integer
rtcBstrFromAnsi Chr$(Long) As String
rtcVarBstrFromAnsi Chr(Long) As Variant
rtcBstrFromByte ChrB$(Long) As String
rtcVarBstrFromByte ChrB(Long) As Variant
rtcBstrFromChar ChrW$(Long) As String
rtcVarBstrFromChar ChrW(Long) As Variant
rtcLowerCaseBstr LCase$(String) As String
rtcLowerCaseVar LCase(Variant) As Variant
rtcUpperCaseBstr UCase$(String) As String
rtcUpperCaseVar UCase(Variant) As Variant
rtcTrimBstr Trim$(String) As String
rtcTrimVar Trim(Variant) As Variant
rtcLeftTrimBstr LTrim$(String) As String
rtcLeftTrimVar LTrim(Variant) As Variant
rtcRightTrimBstr RTrim$(String) As String
rtcRightTrimVar RTrim(Variant) As Variant
rtcSpaceBstr Space$(Long) As String
rtcSpaceVar Space(Long) As Variant
rtcStringBstr String$(Long, Variant) As String
rtcStringVar String(Long, Variant) As Variant
rtcLeftCharBstr Left$(String, Long) As String
rtcLeftCharVar Left(Variant, Long) As Variant
rtcRightCharBstr Right$(String, Long) As String
rtcRightCharVar Right(Variant, Long) As Variant
rtcMidCharBstr Mid$(String, Long, [Variant]) As String
rtcMidCharVar Mid(Variant, Long, [Variant]) As Variant
rtcLeftBstr LeftB$(String, Long) As String
rtcLeftVar LeftB(Variant, Long) As Variant
rtcRightBstr RightB$(String, Long) As String
rtcRightVar RightB(Variant, Long) As Variant
rtcMidBstr MidB$(String, Long, [Variant]) As String
rtcMidVar MidB(Variant, Long, [Variant]) As Variant
rtcInStrRev InStrRev(String, String, [Long = -1], [Long = 0]) As Long
rtcReplace Replace(String, String, String, [Long = 1], [Long = -1], [Long = 0]) As String
rtcSplit Split(String, [Variant], [Long = -1], [Long = 0]) As Variant
rtcJoin Join(Variant, [Variant]) As String
rtcFilter Filter(Variant, String, [Boolean = -1], [Long = 0]) As Variant
rtcStrReverse StrReverse(String) As String
rtcStrConvVar2 StrConv(Variant, Long, [Long = 0]) As Variant
rtcStrConvVar StrConv(Variant, Long) As Variant *
rtcBstrFromFormatVar Format$(Variant, [Variant], [Long = 1], [Long = 1]) As String
rtcVarFromFormatVar Format(Variant, [Variant], [Long = 1], [Long = 1]) As Variant
rtcFormatNumber FormatNumber(Variant, [Long = -1], [Long = -2], [Long = -2], [Long = -2]) As String *
rtcFormatCurrency FormatCurrency(Variant, [Long = -1], [Long = -2], [Long = -2], [Long = -2]) As String *
rtcFormatPercent FormatPercent(Variant, [Long = -1], [Long = -2], [Long = -2], [Long = -2]) As String *
rtcFormatDateTime FormatDateTime(Variant, [Long = 0]) As String *
rtcMonthName MonthName(Long, [Boolean = 0]) As String
rtcWeekdayName WeekdayName(Long, [Boolean = 0], [Long = 0]) As String
rtcStrFromVar Str$(Variant) As String
rtcVarStrFromVar Str(Variant) As Variant
rtcHexBstrFromVar Hex$(Variant) As String
rtcHexVarFromVar Hex(Variant) As Variant
rtcOctBstrFromVar Oct$(Variant) As String
rtcOctVarFromVar Oct(Variant) As Variant
rtcR8ValFromBstr Val(String) As Double
rtDecFromVar CDec(Variant) As Variant
rtcCVErrFromVar CVErr(Variant) As Variant
rtcVarDateFromVar CVDate(Variant) As Variant
rtcBstrFromError Error$([Variant]) As String
rtcVarFromError Error([Variant]) As Variant
rtcLenCharVar Len(Variant) As Variant
rtcLenVar LenB(Variant) As Variant
rtcGetPresentDate Now() As Variant
rtcGetDateVar Date() As Variant
rtcGetDateBstr Date$() As String
rtcGetTimeVar Time() As Variant
rtcGetTimeBstr Time$() As String
rtcGetTimer Timer() As Single
rtcSetDateVar Date(Variant)
rtcSetDateBstr Date$(String)
rtcSetTimeVar Time(Variant)
rtcSetTimeBstr Time$(String)
rtcDateAdd DateAdd(String, Double, Variant) As Variant
rtcDateDiff DateDiff(String, Variant, Variant, [Long = 1], [Long = 1]) As Variant
rtcDatePart DatePart(String, Variant, [Long = 1], [Long = 1]) As Variant
rtcPackDate DateSerial(Integer, Integer, Integer) As Variant
rtcPackTime TimeSerial(Integer, Integer, Integer) As Variant
rtcGetDateValue DateValue(String) As Variant
rtcGetTimeValue TimeValue(String) As Variant
rtcGetYear Year(Variant) As Variant
rtcGetMonthOfYear Month(Variant) As Variant
rtcGetDayOfMonth Day(Variant) As Variant
rtcGetDayOfWeek Weekday(Variant, [Long = 1]) As Variant
rtcGetHourOfDay Hour(Variant) As Variant
rtcGetMinuteOfHour Minute(Variant) As Variant
rtcGetSecondOfMinute Second(Variant) As Variant
rtcMsgBox MsgBox(Variant, [Long = 0], [Variant], [Variant], [Variant]) As Long
rtcInputBox InputBox(Variant, [Variant], [Variant], [Variant], [Variant], [Variant], [Variant]) As String
rtcShell Shell(Variant, [Integer = 2]) As Double
rtcDoEvents DoEvents() As Integer
rtcBeep Beep()
rtcAppActivate AppActivate(Variant, [Variant])
rtcSendKeys SendKeys(String, [Variant])
rtcCommandBstr Command$() As String
rtcCommandVar Command() As Variant
rtcEnvironBstr Environ$(Variant) As String
rtcEnvironVar Environ(Variant) As Variant
rtcGetSetting GetSetting(String, String, String, [Variant]) As String
rtcSaveSetting SaveSetting(String, String, String, String)
rtcDeleteSetting DeleteSetting(String, [Variant], [Variant])
rtcGetAllSettings GetAllSettings(String, String) As Variant
rtcCreateObject2 CreateObject(String, [Variant]) As Variant
rtcCreateObject CreateObject(String) As Variant
rtcGetObject GetObject([Variant], [Variant]) As Variant
rtcCallByName CallByName(Object, String, Long, Variant()) As Variant *
rtcDir Dir([Variant], [Long = 0]) As String
rtcCurrentDirBstr CurDir$([Variant]) As String
rtcCurrentDir CurDir([Variant]) As Variant
rtcFileCopy FileCopy(String, String)
rtcKillFiles Kill(Variant)
rtcMakeDir MkDir(String)
rtcRemoveDir RmDir(String)
rtcChangeDir ChDir(String)
rtcChangeDrive ChDrive(String)
rtcFileLen FileLen(String) As Long
rtcFileDateTime FileDateTime(String) As Variant
rtcGetFileAttr GetAttr(String) As Long
rtcSetFileAttr SetAttr(String, Long)
rtcFileReset Reset()
rtcFreeFile FreeFile([Variant]) As Integer
rtcEndOfFile EOF(Integer) As Boolean
rtcFileLength LOF(Integer) As Long
rtcFileLocation Loc(Integer) As Long
rtcFileSeek Seek(Integer) As Long
rtcFileAttributes FileAttr(Integer, [Integer = 1]) As Long
rtcInputCharCount Input$(Long, Integer) As String
rtcInputCharCountVar Input(Long, Integer) As Variant
rtcInputCount InputB$(Long, Integer) As String
rtcInputCountVar InputB(Long, Integer) As Variant
rtcIsArray IsArray(Variant) As Boolean
rtcIsDate IsDate(Variant) As Boolean
rtcIsEmpty IsEmpty(Variant) As Boolean
rtcIsError IsError(Variant) As Boolean
rtcIsMissing IsMissing(Variant) As Boolean
rtcIsNull IsNull(Variant) As Boolean
rtcIsNumeric IsNumeric(Variant) As Boolean
rtcIsObject IsObject(Variant) As Boolean
rtcTypeName TypeName(Variant) As String
rtcVarType VarType(Variant) As Long
rtcImmediateIf IIf(Variant, Variant, Variant) As Variant
rtcChoose Choose(Single, Variant()) As Variant
rtcSwitch Switch(Variant()) As Variant
rtcArray Array(Variant()) As Variant
rtcPartition Partition(Variant, Variant, Variant, Variant) As Variant
rtcRgb RGB(Integer, Integer, Integer) As Long
rtcQBColor QBColor(Integer) As Long
rtcRandomize Randomize([Variant])
rtcRandomNext Rnd([Variant]) As Single
rtcRound Round(Variant, [Long = 0]) As Variant
rtcAbsVar Abs(Variant) As Variant
rtcFixVar Fix(Variant) As Variant
rtcIntVar Int(Variant) As Variant
rtcSgnVar Sgn(Variant) As Integer *
rtcAtn Atn(Double) As Double
rtcCos Cos(Double) As Double
rtcExp Exp(Double) As Double
rtcLog Log(Double) As Double
rtcSin Sin(Double) As Double
rtcSqr Sqr(Double) As Double
rtcTan Tan(Double) As Double
rtcSLN SLN(Double, Double, Double) As Double
rtcSYD SYD(Double, Double, Double, Double) As Double
rtcDDB DDB(Double, Double, Double, Double, [Variant]) As Double
rtcIPMT IPmt(Double, Double, Double, Double, [Variant], [Variant]) As Double
rtcPPMT PPmt(Double, Double, Double, Double, [Variant], [Variant]) As Double
rtcPMT Pmt(Double, Double, Double, [Variant], [Variant]) As Double
rtcPV PV(Double, Double, Double, [Variant], [Variant]) As Double
rtcFV FV(Double, Double, Double, [Variant], [Variant]) As Double
rtcNPer NPer(Double, Double, Double, [Variant], [Variant]) As Double
rtcRate Rate(Double, Double, Double, [Variant], [Variant], [Variant]) As Double
rtcIRR IRR(Double(), [Variant]) As Double
rtcMIRR MIRR(Double(), Double, Double) As Double
rtcNPV NPV(Double, Double()) As Double
rtcIMEStatus IMEStatus() As Integer
rtcErrObj Err() As ErrObject
rtcGetErl Erl() As Long
VarPtr VarPtr(Any) As Long
__vbaLenBstr Len(String) As Long
__vbaLenBstrB LenB(String) As Long
__vbaLenVar Len(Variant) As Variant
__vbaLenVarB LenB(Variant) As Variant
__vbaCyI2 CCur(Integer) As Currency
__vbaCyI4 CCur(Long) As Currency
__vbaCyStr CCur(String) As Currency
__vbaCyVar CCur(Variant) As Currency
__vbaDateStr CDate(String) As Date
__vbaDateVar CDate(Variant) As Date
__vbaI2Str CInt(String) As Integer
__vbaI2Var CInt(Variant) As Integer
__vbaI4Str CLng(String) As Long
__vbaI4Var CLng(Variant) As Long
__vbaR4Str CSng(String) As Single
__vbaR4Var CSng(Variant) As Single
__vbaR8Str CDbl(String) As Double
__vbaR8Var CDbl(Variant) As Double
__vbaUI1I2 CByte(Integer) As Byte
__vbaUI1I4 CByte(Long) As Byte
__vbaUI1Str CByte(String) As Byte
__vbaUI1Var CByte(Variant) As Byte
__vbaBoolStr CBool(String) As Boolean
__vbaBoolVar CBool(Variant) As Boolean
__vbaStrI2 CStr(Integer) As String
__vbaStrI4 CStr(Long) As String
__vbaStrUI1 CStr(Byte) As String
__vbaStrBool CStr(Boolean) As String
__vbaStrR4 CStr(Single) As String
__vbaStrR8 CStr(Double) As String
__vbaStrCy CStr(Currency) As String
__vbaStrDate CStr(Date) As String
__vbaStrVarCopy CStr(Variant) As String
__vbaStrVarMove CStr(Variant) As String
__vbaError Error(Long)
__vbaEnd End()
`.trim().split('\n').map(line=>{
  const [,name,vb,list,returns='',star]=line.match(/^(\w+) ([\w$]+)\((.*?)\)(?: As (\w+))?( \*)?$/)||line.match(/^(\w+) ([\w$]+)\((.*\(\).*)\) As (\w+)( \*)?$/);
  const params=list?list.split(', ').map(p=>p.match(/^\[?([\w()]+)(?: = (-?\d+))?/)):[];
  return {name,sure:!star,says:{vb,params:params.map(p=>p[1]),optional:params.map(p=>p[0][0]==='['),defaults:params.map(p=>p[2]===undefined?null:+p[2]),
    // A Variant comes back through an address in front of the arguments.
    out:returns==='Variant',returns,statement:!returns}};
});
const wide=/^(?:Double|Date|Currency)$/;
const bytes=f=>4*(f.says.params.reduce((n,t)=>n+(wide.test(t)?2:1),0)+(f.says.out?1:0));

test('every runtime function has its name, parameters, defaults and result',()=>{
  assert.equal(new Set(functions.map(f=>f.name)).size,functions.length);
  for (const f of functions) {
    assert.deepEqual(runtimeFunction(f.name,bytes(f)),f.says,f.name);
    assert.deepEqual(runtimeFunction(f.name),f.sure?f.says:null,f.name+' without a size');
  }
});

test('a call whose argument bytes do not fit the description is not named',()=>{
  for (const f of functions) for (const more of [-4,4,8,12]) {
    const got=runtimeFunction(f.name,bytes(f)+more);
    // Where the convention is not proven, one more slot is the address of a Variant.
    if (!f.sure && !f.says.out && more===4) assert.deepEqual(got,{...f.says,out:true,returns:'Variant'},f.name);
    else if (f.name==='rtcCallByName' && more===4) assert.deepEqual(got,{...f.says,params:[...f.says.params,'Long'],optional:[...f.says.optional,true],defaults:[...f.says.defaults,0]});
    else assert.equal(got,null,f.name+' '+more);
  }
});

test('a description that is handed out can be changed without harm',()=>{
  for (const f of functions) {
    const one=runtimeFunction(f.name,bytes(f));one.params.push('x');one.optional.push('x');one.defaults.push('x');one.vb='x';
    assert.deepEqual(runtimeFunction(f.name,bytes(f)),f.says,f.name);
  }
});

test('doubles, dates and currencies take two slots, everything else one',()=>{
  for (const t of ['Double','Date','Currency']) assert.equal(slotsOf(t),2,t);
  for (const t of ['Byte','Boolean','Integer','Long','Single','String','Object','Variant','Any','Variant()','Double()','ErrObject']) assert.equal(slotsOf(t),1,t);
});

test('every operator of the runtime is written with its own sign',()=>{
  const signs={'&':['StrCat','VarCat'],'+':['VarAdd','CyAdd'],'-':['VarSub','CySub'],'*':['VarMul','CyMul','CyMulI2'],'/':['VarDiv'],'\\':['VarIdiv'],
    Mod:['VarMod'],'^':['VarPow'],And:['VarAnd'],Or:['VarOr'],Xor:['VarXor'],Eqv:['VarEqv'],Imp:['VarImp'],
    '=':['VarTstEq','VarCmpEq'],'<>':['VarTstNe','VarCmpNe'],'<':['VarTstLt','VarCmpLt'],'<=':['VarTstLe','VarCmpLe'],'>':['VarTstGt','VarCmpGt'],'>=':['VarTstGe','VarCmpGe'],
    Is:['ObjIs'],Like:['StrLike','VarLike']};
  for (const [sign,names] of Object.entries(signs)) for (const n of names) for (const size of [undefined,8,12])
    assert.deepEqual(runtimeFunction('__vba'+n,size),{vb:sign,params:[],out:false,returns:'',statement:false,operator:true},n);
});

const some=(head,...tails)=>tails.map(t=>'__vba'+head+t), kinds=['Obj','Var','Ad'];
const helpers=[...some('Ary','Construct','Construct2','Destruct','Lock','Unlock','Move','Copy','Var'),...some('CyFor','Init','Next'),...some('Date','R4','R8'),
  ...some('ExitEach','Ary','Coll','Var'),...some('ForEach','Ary','Var'),...some('ForEachColl',...kinds),...some('NextEach','Ary','Var'),...some('NextEachColl',...kinds),
  ...some('Fp','Cy','I2','I4','R4','R8','UI1'),...some('Free','Obj','ObjList','Str','StrList','Var','VarList','Varg'),...some('Gosub','','Free','Return'),
  ...some('HresultCheck','','Obj','Nonvirt'),...some('New','','2'),...some('ObjSet','','Addref'),...some('Redim','','Preserve'),
  ...some('R4','ForNextCheck','Cy'),...some('R8','ForNextCheck','Cy'),...some('I2','ForNextCheck'),...some('I4','ForNextCheck'),
  ...some('Str','Copy','Move','Cmp','ToAnsi','ToUnicode'),...some('Var','Copy','Dup','ForInit','ForNext','Move','Zero'),
  ...some('','CastObj','Chkstk','Erase','ErrorOverflow','ExceptHandler','ExitProc','FPException','FailedFriend','GenerateBoundsError','ObjAddref','OnError','OnGoCheck','RaiseEvent','Resume','SetSystemError')];
test('a helper of the runtime has no text, and only the whole name makes it one',()=>{
  const listed=new Set([...helpers,...functions.map(f=>f.name)]);
  for (const name of helpers) {
    assert.deepEqual(runtimeFunction(name,4),{vb:'',params:[],out:false,returns:'',statement:false,helper:true},name);
    for (const other of [name.slice(0,-1),name+'s',name+'2','x'+name,name.slice(1),name.replace('__vba','rtc')]) if (!listed.has(other)) assert.equal(runtimeFunction(other),null,other);
  }
  for (const name of some('','Ary','Free','CyFor','DateR','R6ForNextCheck','I8ForNextCheck','I2Cy','ForEachColl','NextEachColl','ExitEach','Str','Var','Fp','')) assert.equal(runtimeFunction(name),null,name);
});

// --- objects of the runtime ----------------------------------------------

// A line of a type library: place, kind, name, parameters, type.
const line=(text)=>{
  const [,at,kind,name,list,type='']=text.trim().match(/^(\w+) (Property Get|Property Let|Sub|Function) (\w+)\((.*)\)(?: As (\w+))?$/);
  return [parseInt(at,16),{name,kind:{'Property Get':'get','Property Let':'let'}[kind]||'method',returnType:type,
    params:list?list.split(', ').map(p=>{ const [,open,n,t='Variant']=p.match(/^(\[?)(\w+)(?: As (\w+))?/);return {name:n,type:t,byRef:t==='Variant',optional:!!open}; }):[]}];
};
const members=text=>text.trim().split('\n').map(line);
const seen=map=>[...map].map(([at,{name,kind,returnType,params}])=>[at,{name,kind,returnType,params}]);
const objects={
  ErrObject:['{A4C466B8-499F-101B-BB78-00AA00383CBB}','',`
    1C Property Get Number() As Long
    20 Property Let Number(Value As Long)
    24 Property Get Source() As String
    28 Property Let Source(Value As String)
    2C Property Get Description() As String
    30 Property Let Description(Value As String)
    34 Property Get HelpFile() As String
    38 Property Let HelpFile(Value As String)
    3C Property Get HelpContext() As Long
    40 Property Let HelpContext(Value As Long)
    44 Sub Raise(Number As Long, [Source], [Description], [HelpFile], [HelpContext])
    48 Sub Clear()
    4C Property Get LastDllError() As Long`],
  Collection:['{A4C46780-499F-101B-BB78-00AA00383CBB}','{A4C4671C-499F-101B-BB78-00AA00383CBB}',`
    1C Function Item(Index) As Variant
    20 Sub Add(Item, [Key], [Before], [After])
    24 Function Count() As Long
    28 Sub Remove(Index)`],
  SelectedControls:['{2CE46480-1A08-11CF-AD63-00AA00614F3E}','',`
    20 Property Get Item(Index As Long) As Object`],
  ControlArray:['{00000000-0000-0000-0000-000000000000}','',`
    40 Property Get Item(Index As Integer) As Control
    44 Property Get LBound() As Integer
    48 Property Get UBound() As Integer
    4C Property Get Count() As Integer`],
};
for (const [name,[guid,clsid,text]] of Object.entries(objects)) test('the members of '+name+' stand at their places',()=>{
  assert.deepEqual([builtins[name].guid,builtins[name].clsid],[guid,clsid]);
  assert.deepEqual(seen(builtins[name].vtable),members(text));
});

test('a container gives a hosted control these members',()=>{
  const list=members(`
    00 Property Get Name() As String
    03 Property Get Left() As Single
    04 Property Get Top() As Single
    05 Property Get Width() As Single
    06 Property Get Height() As Single
    07 Property Get Visible() As Boolean
    08 Property Get Parent() As Object
    09 Property Get DragMode() As Integer
    0B Property Get Tag() As String
    0F Property Get TabIndex() As Integer
    1C Property Get Object() As Object
    32 Property Get HelpContextID() As Long
    46 Property Get WhatsThisHelpID() As Long
    47 Property Get Container() As Object
    48 Property Get CausesValidation() As Boolean
    4A Property Get ToolTipText() As String
    1000 Sub SetFocus()
    1001 Sub ZOrder([Position])
    1002 Sub Move(Left As Single, [Top], [Width], [Height])
    1003 Sub Drag([Action])
    1004 Sub ShowWhatsThis()`);
  assert.deepEqual(seen(extender),list.map(([id,m])=>[0x80010000+id,m]));
  // A property can also be assigned, a method cannot.
  for (const [,m] of extender) assert.equal(m.property,m.kind==='get',m.name);
});

test('the identifiers of fonts, pictures and plain objects have names',()=>{
  assert.deepEqual([...wellKnown].map(([id,name])=>name+' '+id).sort(),[
    'IUnknown {00000000-0000-0000-C000-000000000046}','Object {00020400-0000-0000-C000-000000000046}',
    'StdFont {0BE35203-8F91-11CE-9DE3-00AA004BB851}','StdFont {BEF6E003-A874-101A-8BBA-00AA00300CAB}',
    'StdPicture {0BE35204-8F91-11CE-9DE3-00AA004BB851}','StdPicture {7BF80981-BF32-101A-8BBB-00AA00300CAB}']);
});

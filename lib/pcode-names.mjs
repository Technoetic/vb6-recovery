// Facts about runtime exports and runtime objects that the engine's type tables lack.
// Argument sizes, extender ids and vtable offsets were checked against the public
// samples of the crate visualbasic v0.7.1 (Apache-2.0) and their VB6 source.

const codes={s:'String',v:'Variant',l:'Long',i:'Integer',y:'Byte',b:'Boolean',f:'Single',d:'Double',t:'Date',c:'Currency',o:'Object',
  a:'Variant()',x:'Double()',p:'Any',e:'ErrObject'};
// Evaluation stack slots. A Variant is passed by its address.
export const slotsOf=t=>['Double','Date','Currency'].includes(t)?2:1;

// export  VB name  parameters  result
//   a parameter is a type code, then "?" when a missing Variant may be omitted,
//   or "=n" when the value n may be omitted. "-" stands for no parameters.
//   result: a type code; ">" the first parameter is the address that receives a
//   Variant; "!" a statement; a trailing "~" marks a convention no sample proves,
//   which is then only used when the call's own argument bytes agree with it.
const functions=`
rtcAnsiValueBstr Asc s i
rtcByteValueBstr AscB s i
rtcCharValueBstr AscW s i
rtcBstrFromAnsi Chr$ l s
rtcVarBstrFromAnsi Chr l >
rtcBstrFromByte ChrB$ l s
rtcVarBstrFromByte ChrB l >
rtcBstrFromChar ChrW$ l s
rtcVarBstrFromChar ChrW l >
rtcLowerCaseBstr LCase$ s s
rtcLowerCaseVar LCase v >
rtcUpperCaseBstr UCase$ s s
rtcUpperCaseVar UCase v >
rtcTrimBstr Trim$ s s
rtcTrimVar Trim v >
rtcLeftTrimBstr LTrim$ s s
rtcLeftTrimVar LTrim v >
rtcRightTrimBstr RTrim$ s s
rtcRightTrimVar RTrim v >
rtcSpaceBstr Space$ l s
rtcSpaceVar Space l >
rtcStringBstr String$ l,v s
rtcStringVar String l,v >
rtcLeftCharBstr Left$ s,l s
rtcLeftCharVar Left v,l >
rtcRightCharBstr Right$ s,l s
rtcRightCharVar Right v,l >
rtcMidCharBstr Mid$ s,l,v? s
rtcMidCharVar Mid v,l,v? >
rtcLeftBstr LeftB$ s,l s
rtcLeftVar LeftB v,l >
rtcRightBstr RightB$ s,l s
rtcRightVar RightB v,l >
rtcMidBstr MidB$ s,l,v? s
rtcMidVar MidB v,l,v? >
rtcInStrRev InStrRev s,s,l=-1,l=0 l
rtcReplace Replace s,s,s,l=1,l=-1,l=0 s
rtcSplit Split s,v?,l=-1,l=0 >
rtcJoin Join v,v? s
rtcFilter Filter v,s,b=-1,l=0 >
rtcStrReverse StrReverse s s
rtcStrConvVar2 StrConv v,l,l=0 >
rtcStrConvVar StrConv v,l >~
rtcBstrFromFormatVar Format$ v,v?,l=1,l=1 s
rtcVarFromFormatVar Format v,v?,l=1,l=1 >
rtcFormatNumber FormatNumber v,l=-1,l=-2,l=-2,l=-2 s~
rtcFormatCurrency FormatCurrency v,l=-1,l=-2,l=-2,l=-2 s~
rtcFormatPercent FormatPercent v,l=-1,l=-2,l=-2,l=-2 s~
rtcFormatDateTime FormatDateTime v,l=0 s~
rtcMonthName MonthName l,b=0 s
rtcWeekdayName WeekdayName l,b=0,l=0 s
rtcStrFromVar Str$ v s
rtcVarStrFromVar Str v >
rtcHexBstrFromVar Hex$ v s
rtcHexVarFromVar Hex v >
rtcOctBstrFromVar Oct$ v s
rtcOctVarFromVar Oct v >
rtcR8ValFromBstr Val s d
rtDecFromVar CDec v >
rtcCVErrFromVar CVErr v >
rtcVarDateFromVar CVDate v >
rtcBstrFromError Error$ v? s
rtcVarFromError Error v? >
rtcLenCharVar Len v >
rtcLenVar LenB v >
rtcGetPresentDate Now - >
rtcGetDateVar Date - >
rtcGetDateBstr Date$ - s
rtcGetTimeVar Time - >
rtcGetTimeBstr Time$ - s
rtcGetTimer Timer - f
rtcSetDateVar Date v !
rtcSetDateBstr Date$ s !
rtcSetTimeVar Time v !
rtcSetTimeBstr Time$ s !
rtcDateAdd DateAdd s,d,v >
rtcDateDiff DateDiff s,v,v,l=1,l=1 >
rtcDatePart DatePart s,v,l=1,l=1 >
rtcPackDate DateSerial i,i,i >
rtcPackTime TimeSerial i,i,i >
rtcGetDateValue DateValue s >
rtcGetTimeValue TimeValue s >
rtcGetYear Year v >
rtcGetMonthOfYear Month v >
rtcGetDayOfMonth Day v >
rtcGetDayOfWeek Weekday v,l=1 >
rtcGetHourOfDay Hour v >
rtcGetMinuteOfHour Minute v >
rtcGetSecondOfMinute Second v >
rtcMsgBox MsgBox v,l=0,v?,v?,v? l
rtcInputBox InputBox v,v?,v?,v?,v?,v?,v? s
rtcShell Shell v,i=2 d
rtcDoEvents DoEvents - i
rtcBeep Beep - !
rtcAppActivate AppActivate v,v? !
rtcSendKeys SendKeys s,v? !
rtcCommandBstr Command$ - s
rtcCommandVar Command - >
rtcEnvironBstr Environ$ v s
rtcEnvironVar Environ v >
rtcGetSetting GetSetting s,s,s,v? s
rtcSaveSetting SaveSetting s,s,s,s !
rtcDeleteSetting DeleteSetting s,v?,v? !
rtcGetAllSettings GetAllSettings s,s >
rtcCreateObject2 CreateObject s,v? >
rtcCreateObject CreateObject s >
rtcGetObject GetObject v?,v? >
rtcCallByName CallByName o,s,l,a >~
rtcDir Dir v?,l=0 s
rtcCurrentDirBstr CurDir$ v? s
rtcCurrentDir CurDir v? >
rtcFileCopy FileCopy s,s !
rtcKillFiles Kill v !
rtcMakeDir MkDir s !
rtcRemoveDir RmDir s !
rtcChangeDir ChDir s !
rtcChangeDrive ChDrive s !
rtcFileLen FileLen s l
rtcFileDateTime FileDateTime s >
rtcGetFileAttr GetAttr s l
rtcSetFileAttr SetAttr s,l !
rtcFileReset Reset - !
rtcFreeFile FreeFile v? i
rtcEndOfFile EOF i b
rtcFileLength LOF i l
rtcFileLocation Loc i l
rtcFileSeek Seek i l
rtcFileAttributes FileAttr i,i=1 l
rtcInputCharCount Input$ l,i s
rtcInputCharCountVar Input l,i >
rtcInputCount InputB$ l,i s
rtcInputCountVar InputB l,i >
rtcIsArray IsArray v b
rtcIsDate IsDate v b
rtcIsEmpty IsEmpty v b
rtcIsError IsError v b
rtcIsMissing IsMissing v b
rtcIsNull IsNull v b
rtcIsNumeric IsNumeric v b
rtcIsObject IsObject v b
rtcTypeName TypeName v s
rtcVarType VarType v l
rtcImmediateIf IIf v,v,v >
rtcChoose Choose f,a >
rtcSwitch Switch a >
rtcArray Array a >
rtcPartition Partition v,v,v,v >
rtcRgb RGB i,i,i l
rtcQBColor QBColor i l
rtcRandomize Randomize v? !
rtcRandomNext Rnd v? f
rtcRound Round v,l=0 >
rtcAbsVar Abs v >
rtcFixVar Fix v >
rtcIntVar Int v >
rtcSgnVar Sgn v i~
rtcAtn Atn d d
rtcCos Cos d d
rtcExp Exp d d
rtcLog Log d d
rtcSin Sin d d
rtcSqr Sqr d d
rtcTan Tan d d
rtcSLN SLN d,d,d d
rtcSYD SYD d,d,d,d d
rtcDDB DDB d,d,d,d,v? d
rtcIPMT IPmt d,d,d,d,v?,v? d
rtcPPMT PPmt d,d,d,d,v?,v? d
rtcPMT Pmt d,d,d,v?,v? d
rtcPV PV d,d,d,v?,v? d
rtcFV FV d,d,d,v?,v? d
rtcNPer NPer d,d,d,v?,v? d
rtcRate Rate d,d,d,v?,v?,v? d
rtcIRR IRR x,v? d
rtcMIRR MIRR x,d,d d
rtcNPV NPV d,x d
rtcIMEStatus IMEStatus - i
rtcErrObj Err - e
rtcGetErl Erl - l
VarPtr VarPtr p l
__vbaLenBstr Len s l
__vbaLenBstrB LenB s l
__vbaLenVar Len v >
__vbaLenVarB LenB v >
__vbaCyI2 CCur i c
__vbaCyI4 CCur l c
__vbaCyStr CCur s c
__vbaCyVar CCur v c
__vbaDateStr CDate s t
__vbaDateVar CDate v t
__vbaI2Str CInt s i
__vbaI2Var CInt v i
__vbaI4Str CLng s l
__vbaI4Var CLng v l
__vbaR4Str CSng s f
__vbaR4Var CSng v f
__vbaR8Str CDbl s d
__vbaR8Var CDbl v d
__vbaUI1I2 CByte i y
__vbaUI1I4 CByte l y
__vbaUI1Str CByte s y
__vbaUI1Var CByte v y
__vbaBoolStr CBool s b
__vbaBoolVar CBool v b
__vbaStrI2 CStr i s
__vbaStrI4 CStr l s
__vbaStrUI1 CStr y s
__vbaStrBool CStr b s
__vbaStrR4 CStr f s
__vbaStrR8 CStr d s
__vbaStrCy CStr c s
__vbaStrDate CStr t s
__vbaStrVarCopy CStr v s
__vbaStrVarMove CStr v s
__vbaError Error l !
__vbaEnd End - !
`;
const operators={__vbaStrCat:'&',__vbaVarCat:'&',__vbaVarAdd:'+',__vbaVarSub:'-',__vbaVarMul:'*',__vbaVarDiv:'/',__vbaVarIdiv:'\\',
  __vbaVarMod:'Mod',__vbaVarPow:'^',__vbaVarAnd:'And',__vbaVarOr:'Or',__vbaVarXor:'Xor',__vbaVarEqv:'Eqv',__vbaVarImp:'Imp',
  __vbaVarTstEq:'=',__vbaVarTstNe:'<>',__vbaVarTstLt:'<',__vbaVarTstLe:'<=',__vbaVarTstGt:'>',__vbaVarTstGe:'>=',
  __vbaVarCmpEq:'=',__vbaVarCmpNe:'<>',__vbaVarCmpLt:'<',__vbaVarCmpLe:'<=',__vbaVarCmpGt:'>',__vbaVarCmpGe:'>=',
  __vbaCyAdd:'+',__vbaCySub:'-',__vbaCyMul:'*',__vbaCyMulI2:'*',__vbaObjIs:'Is',__vbaStrLike:'Like',__vbaVarLike:'Like'};
// Helpers that stand for no text of their own: moves, cleanup, loops, error state.
const helpers=/^__vba(?:Ary(?:Construct2?|Destruct|Lock|Unlock|Move|Copy|Var)|CastObj|Chkstk|CyFor(?:Init|Next)|DateR[48]|Erase|ErrorOverflow|ExceptHandler|ExitEach(?:Ary|Coll|Var)|ExitProc|FPException|FailedFriend|ForEach(?:Ary|Coll(?:Ad|Obj|Var)|Var)|Fp(?:Cy|I2|I4|R4|R8|UI1)|Free(?:Obj|ObjList|Str|StrList|Var|VarList|Varg)|GenerateBoundsError|Gosub(?:Free|Return)?|HresultCheck(?:Obj|Nonvirt)?|New2?|NextEach(?:Ary|Coll(?:Ad|Obj|Var)|Var)|ObjSet(?:Addref)?|ObjAddref|OnError|OnGoCheck|R[48]ForNextCheck|I[24]ForNextCheck|R[48]Cy|RaiseEvent|Redim(?:Preserve)?|Resume|SetSystemError|Str(?:Copy|Move|Cmp|ToAnsi|ToUnicode)|Var(?:Copy|Dup|ForInit|ForNext|Move|Zero))$/;

const table=new Map();
for (const line of functions.trim().split('\n')) {
  const [name,vb,list,result]=line.split(' ');
  const parts=list==='-'?[]:list.split(',');
  const sure=!result.endsWith('~'), r=sure?result:result.slice(0,-1);
  table.set(name,{vb,params:parts.map(p=>codes[p[0]]),
    optional:parts.map(p=>p.length>1), defaults:parts.map(p=>p[1]==='='?Number(p.slice(2)):null),
    out:r==='>',returns:r==='>'?'Variant':r==='!'?'':codes[r],statement:r==='!',sure});
}

// The VB meaning of a runtime export. argBytes, when known, is the size the call
// itself records; a description that disagrees with it is not returned.
export function runtimeFunction(name,argBytes) {
  const f=table.get(name);
  if (!f) {
    if (Object.hasOwn(operators,name)) return {vb:operators[name],params:[],out:false,returns:'',statement:false,operator:true};
    if (helpers.test(name)) return {vb:'',params:[],out:false,returns:'',statement:false,helper:true};
    return null;
  }
  const {sure,...known}=f;
  const copy=o=>({...o,params:[...o.params],optional:[...o.optional],defaults:[...o.defaults]});
  const plain=known.params.reduce((n,t)=>n+slotsOf(t),0);
  if (argBytes===undefined) return sure?copy(known):null;
  const slots=argBytes/4;
  if (slots===plain+(known.out?1:0)) return copy(known);
  if (sure) return null;
  // The export either returns its value or fills a Variant; the size tells which.
  if (!known.out && slots===plain+1) return copy({...known,out:true,returns:'Variant'});
  // CallByName ends with a locale id that no source text shows.
  if (name==='rtcCallByName' && slots===plain+2) {
    const r=copy(known); r.params.push('Long'); r.optional.push(true); r.defaults.push(0); return r;
  }
  return null;
}

// Interfaces of the runtime, by vtable offset: name, kind, parameters, result.
// A parameter "?" may be omitted. Variants go by address.
const m=(name,kind,params='',returnType='',dispid)=>({name,kind,returnType,dispid,
  params:params?params.split(',').map(p=>{ const [n,t]=p.split(':'); const optional=t.endsWith('?'); return {name:n,type:optional?t.slice(0,-1):t,byRef:t.startsWith('Variant'),optional}; }):[]});
const property=(at,name,type,dispid)=>[[at,m(name,'get','',type,dispid)],[at+4,m(name,'let','Value:'+type,'',dispid)]];
export const builtins={
  ErrObject:{guid:'{A4C466B8-499F-101B-BB78-00AA00383CBB}',clsid:'',vtable:new Map([
    ...property(0x1c,'Number','Long'),...property(0x24,'Source','String'),...property(0x2c,'Description','String'),
    ...property(0x34,'HelpFile','String'),...property(0x3c,'HelpContext','Long'),
    [0x44,m('Raise','method','Number:Long,Source:Variant?,Description:Variant?,HelpFile:Variant?,HelpContext:Variant?')],
    [0x48,m('Clear','method')],[0x4c,m('LastDllError','get','','Long')]])},
  Collection:{guid:'{A4C46780-499F-101B-BB78-00AA00383CBB}',clsid:'{A4C4671C-499F-101B-BB78-00AA00383CBB}',vtable:new Map([
    [0x1c,m('Item','method','Index:Variant','Variant')],
    [0x20,m('Add','method','Item:Variant,Key:Variant?,Before:Variant?,After:Variant?')],
    [0x24,m('Count','method','','Long')],[0x28,m('Remove','method','Index:Variant')]])},
  // The property page object; its other members appear in no sample.
  SelectedControls:{guid:'{2CE46480-1A08-11CF-AD63-00AA00614F3E}',clsid:'',vtable:new Map([
    [0x20,m('Item','get','Index:Long','Object')]])},
  ControlArray:{guid:'{00000000-0000-0000-0000-000000000000}',clsid:'',vtable:new Map([
    [0x40,m('Item','get','Index:Integer','Control')],
    [0x44,m('LBound','get','','Integer')],[0x48,m('UBound','get','','Integer')],[0x4c,m('Count','get','','Integer')]])},
};
// Members a container adds to a hosted control. Calls name them by these ids.
const x=(id,name,type,params)=>[0x80010000+id,{...m(name,type===undefined?'method':'get',params,type??''),property:type!==undefined}];
export const extender=new Map([
  x(0,'Name','String'),x(3,'Left','Single'),x(4,'Top','Single'),x(5,'Width','Single'),x(6,'Height','Single'),x(7,'Visible','Boolean'),
  x(8,'Parent','Object'),x(9,'DragMode','Integer'),x(0xb,'Tag','String'),x(0xf,'TabIndex','Integer'),x(0x1c,'Object','Object'),
  x(0x32,'HelpContextID','Long'),x(0x46,'WhatsThisHelpID','Long'),x(0x47,'Container','Object'),x(0x48,'CausesValidation','Boolean'),
  x(0x4a,'ToolTipText','String'),
  x(0x1000,'SetFocus'),x(0x1001,'ZOrder',undefined,'Position:Variant?'),
  x(0x1002,'Move',undefined,'Left:Single,Top:Variant?,Width:Variant?,Height:Variant?'),x(0x1003,'Drag',undefined,'Action:Variant?'),
  x(0x1004,'ShowWhatsThis')]);
// Well-known identifiers whose names no table of the engine holds.
export const wellKnown=new Map([
  ['{00000000-0000-0000-C000-000000000046}','IUnknown'],['{00020400-0000-0000-C000-000000000046}','Object'],
  ['{BEF6E003-A874-101A-8BBA-00AA00300CAB}','StdFont'],['{0BE35203-8F91-11CE-9DE3-00AA004BB851}','StdFont'],
  ['{7BF80981-BF32-101A-8BBB-00AA00300CAB}','StdPicture'],['{0BE35204-8F91-11CE-9DE3-00AA004BB851}','StdPicture'],
]);

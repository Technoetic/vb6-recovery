// Conversions that decide what a line calculates, and what is left of a value or
// an object after an instruction that has no translation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';
import {beside} from './support/objects.mjs';

const A=-0x88, D=-0x98, I=-0x8E, V=-0xB0, W=-0xC0;
const lines=(...list)=>read([...list,['ExitProc']]).text.join('|');
const declared=(name,...list)=>read([...list,['ExitProc']]).decl.find(l=>l.includes(name))?.match(/ As (\w+)/)?.[1];

test('a store converts to the type of its variable, so another conversion in front of it stays',()=>{
  const rows=[['CSng','FStFPR8','CSng'],['CR4R8','FStFPR8','CSng'],['CSng','FStFPR4',''],['CR4R8','FStFPR4',''],['CI2R8','FStI2',''],['CI4R8','FStR4',''],['CCyR4','FStR8','']];
  for (const [mn,store,name] of rows) assert.equal(lines(['FLdFPR8',A],[mn],[store,W]),'var_C0 = '+(name?name+'(var_88)':'var_88'),mn+' '+store);
  assert.equal(lines(['FLdFPR8',A],['CI2R8'],['CR8I2'],['FStFPR8',W]),'var_C0 = CInt(var_88)');
  assert.equal(lines(['FLdFPR8',A],['CI2R8'],['CI4UI1'],['FStR4',W]),'var_C0 = CInt(var_88)');
  // The same instruction may leave a Single or a Double for a text, so a Single variable needs no word.
  assert.equal(lines(['ILdRf',A],['CR8Str'],['FStFPR4',W]),'var_C0 = var_88');
  assert.equal(lines(['ILdRf',A],['CR8Str'],['FStFPR8',W]),'var_C0 = var_88');
});

// What the source converts, the instructions for it, those that put it into a Variant and into a text, and
// how Select Case keeps and compares it.
const parameters=[['i','Integer',0xC],['l','Long',0x10],['s','Single',0x14],['d','Double',0x18],['v','Variant',0x20],['t','String',0x30],['w','Date',0x34]];
const signature={kind:'Sub',scope:'Public',basis:'record',returns:'',params:parameters.map(([name,type,offset])=>({name,type,byRef:false,offset}))};
const load={i:['FLdI2',0xC],l:['ILdRf',0x10],s:['FLdFPR4',0x14],d:['FLdFPR8',0x18],v:['FLdRfVar',0x20],t:['ILdRf',0x30],w:['FLdFPR8',0x34]};
const named=Object.fromEntries(parameters.map(([name,,offset])=>[name,'arg_'+offset.toString(16).toUpperCase()]));
const typed=(code,options={})=>read([...code,['ExitProc']],{argBytes:0x3C,signature,...options}).text;
const written=[
  ['CInt','d','CI2R8','CVarI2','CStrI2',['FStI2','FLdI2',n=>['LitI2_Byte',n],'EqI2']],
  ['CLng','d','CI4R8','CVarI4','CStrI4',['FStR4','ILdRf',n=>['LitI4',n],'EqI4']],
  ['CSng','d','CSng','CVarR4','CStrR4',['FStFPR4','FLdFPR4',n=>['LitI2FP',n],'EqR4']],
  ['CCur','d','CCyR4','CVarCy','CStrCy',['FStR8','FLdR8',n=>['LitCy4',n*10000],'EqCy']],
  ['CInt','t','CI2Str','CVarI2','CStrI2',['FStI2','FLdI2',n=>['LitI2_Byte',n],'EqI2']],
  ['CLng','v','CI4Var','CVarI4','CStrI4',['FStR4','ILdRf',n=>['LitI4',n],'EqI4']],
  ['CSng','l','FnCSngI4','CVarR4','CStrR4',['FStFPR4','FLdFPR4',n=>['LitI2FP',n],'EqR4']],
  ['CDbl','s','FnCDblR8','CVarR8','CStrR8',['FStFPR8','FLdFPR8',n=>['LitI2FP',n],'EqR4']],
  ['CDbl','w','FnCDblR8','CVarR8','CStrR8',['FStFPR8','FLdFPR8',n=>['LitI2FP',n],'EqR4']],
  ['CLng','i','CI4UI1','CVarI4'],['CDbl','l','CR8I4','CVarR8'],['CByte','i','CUI1I2','CVarUI1','CStrUI1'],['CDate','d','CDateR8','CVarDate','CStrDate'],
  ['CBool','i','CBoolUI1','CVarBoolI2','CStrBool'],['CStr','i','CStrI2','CVarStr'],['CStr','d','CStrR8','CVarStr'],
];
test('whoever gets a Variant, a selector or a text sees the type of a written conversion',()=>{
  const X=-0xD0, call=(count,...rest)=>[['PopAdLdVar'],['FLdPr',A],...rest,count];
  const places=[
    [v=>[...v,...call(1).slice(0,2),['LateMemCall',0,1]],e=>`var_88.Go ${e}`,['Go']],
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateMemCallLdVar',X,0,1],['FStVar',V]],e=>`var_B0 = var_88.Go(${e})`,['Go']],
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateMemSt',0]],e=>`var_88.Go = ${e}`,['Go']],
    // By number, with a member that no type information names. Number 0 is the default member.
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateIdCall',5,1]],e=>`var_88.DispID_5 ${e}`],
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateIdSt',5]],e=>`var_88.DispID_5 = ${e}`],
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateIdCallLdVar',X,0,1],['FStVar',V]],e=>`var_B0 = var_88(${e})`],
    [v=>[...v,['PopAdLdVar'],['FLdPr',A],['LateIdNamedCall',5,1,[2]]],e=>`var_88.DispID_5 Arg_2:=${e}`],
    [v=>[...v,['PopAdLdVar'],['RaiseEvent',1,1]],e=>`RaiseEvent Event_1(${e})`],
    [v=>[load.v,...v,['EqVarBool'],['FStI2',I]],e=>`var_8E = arg_20 = ${e}`],
    [v=>[...v,['PopAdLdVar'],['FLdRfVar',V],['VarIndexLdVar',X,1],['FStVar',-0xE0]],e=>`var_E0 = var_B0(${e})`],
    [v=>[...v,['FStVar',V]],e=>`var_B0 = ${e}`],
    [v=>[load.v,...v,['AddVar',X],['FStVar',V]],e=>`var_B0 = arg_20 + ${e}`],
    // & makes a text of a number by itself, but of the number that it gets.
    [v=>[load.v,...v,['ConcatVar',X],['FStVar',V]],e=>`var_B0 = arg_20 & ${e.replace(/^CStr\((.*)\)$/,'$1')}`],
    [v=>[...v,['ImpAdCallI2',0,4],['FStStr',-0x90]],e=>`var_90 = Str$(${e})`,[runtime('rtcStrFromVar')]],
    ...['Print','Write'].flatMap(verb=>[['NL',''],['Comma',','],['Semi',';']].map(([end,mark])=>[v=>[['LitI2_Byte',1],[verb+'Chan'],...v,['PrintItem'+end],...end==='NL'?[]:[['PrintEos']]],e=>`${verb} #1, ${e}${verb==='Print'?mark:''}`])),
  ];
  for (const [name,from,mn,variant,string,select] of written) {
    const e=`${name}(${named[from]})`, code=[load[from],[mn]];
    for (const [place,text,strings] of places) assert.equal(typed(place([...code,[variant,W]]),{strings})[0],text(e),text(e));
    // A text is made of the value after its conversion, and Len of a number would be the size of its variable.
    if (string) {
      assert.equal(typed([['LitStr',1],...code,[string],['ConcatStr'],['FStStr',-0x90]],{strings:['x','a']})[0],`var_90 = "a" & ${e}`);
      assert.equal(typed([...code,[string],['FnLenStr'],['FStR4',-0x90]])[0],`var_90 = Len(CStr(${e}))`);
    }
    if (select) {
      const [store,again,constant,equal]=select, at=-0xA8, put=n=>[['LitI4',n],['FStR4',-0x90]];
      const lines=typed([...code,[store,at],[again,at],constant(1),[equal],['BranchF','next'],...put(1),['Branch','end'],'next',[again,at],constant(2),[equal],['BranchF','end'],...put(2),'end',['LitI4',9],['FStR4',A]]);
      assert.equal(lines[0],'Select Case '+e);
      // The variable of the same type converts by itself.
      assert.equal(typed([...code,[store,-0xA8]])[0],'var_A8 = '+named[from],e);
    }
  }
  assert.equal(typed([load.i,['CStrI2'],['FnLenStr'],['FStR4',-0x90]])[0],'var_90 = Len(CStr(arg_C))');
  assert.equal(typed([load.t,['FnLenStr'],['FStR4',-0x90]])[0],'var_90 = Len(arg_30)');
});

test('the limits of a For keep a conversion that is not to the type of its counter',()=>{
  const loop=(kind,from,to)=>typed([...from,['FLdRfVar',D],...to,['For'+kind,-0xA8,'end'],'body',['FLdRfVar',D],['Next'+kind,-0xA8,'body'],'end'])[0];
  const wide=(from,mn)=>[load[from],[mn],['CR8I2']];
  assert.equal(loop('R8',wide('d','CI2R8'),wide('t','CI2Str')),'For var_98 = CInt(arg_18) To CInt(arg_30)');
  assert.equal(loop('I4',[load.d,['CI2R8'],['CI4UI1']],[load.d,['CI2R8'],['CI4UI1']]),'For var_98 = CInt(arg_18) To CInt(arg_18)');
  // The counter is a Long and converts by itself.
  assert.equal(loop('I4',[load.d,['CI4R8']],[load.d,['CI4R8']]),'For var_98 = arg_18 To arg_18');
});

test('a comparison keeps the conversions of its two sides',()=>{
  const rows=[['CI2R8',['FLdI2',I],'EqI2','CInt'],['CI4R8',['ILdRf',D],'LtI4','CLng'],['CSng',['FLdFPR4',D],'GtR4','CSng'],['CCyR4',['FLdR8',D],'NeCy','CCur']];
  const signs={Eq:'=',Lt:'<',Gt:'>',Ne:'<>'};
  for (const [mn,other,op,name] of rows) {
    const o='var_'+(-other[1]).toString(16).toUpperCase(), sign=signs[op.slice(0,2)];
    assert.equal(typed([load.d,[mn],other,[op],['FStI2',-0xA8]])[0],`var_A8 = ${name}(arg_18) ${sign} ${o}`,op);
    assert.equal(typed([other,load.d,[mn],[op],['FStI2',-0xA8]])[0],`var_A8 = ${o} ${sign} ${name}(arg_18)`,op);
  }
});

test('a calculation has the type of its instruction, so a conversion to a smaller type stays',()=>{
  const b=['FLdUI1',0x14], c=['FLdUI1',0x18], options={argBytes:0x18,signature:{...signature,params:[['i','Integer',0xC],['l','Long',0x10],['b','Byte',0x14],['c','Byte',0x18]].map(([name,type,offset])=>({name,type,byRef:false,offset}))}};
  const line=(...code)=>typed(code,options)[0], long=[load.i,['CI4UI1'],['LitI4',2]];
  for (const [op,sign] of [['Add','+'],['Sub','-'],['Mul','*'],['IDv','\\'],['Mod','Mod']]) {
    const sum=`CInt(arg_C ${sign} 2&)`, e=[...long,[op+'I4'],['CI2I4']];
    assert.equal(line(...e,['CI4UI1'],['FStR4',0x10]),'arg_10 = '+sum);
    assert.equal(line(...e,['CVarI2',W],['FStVar',V]),'var_B0 = '+sum);
    assert.equal(typed([...e,['CVarI2',W],['PopAdLdVar'],['FLdPr',A],['LateMemCall',0,1]],{...options,strings:['Go']})[0],'var_88.Go '+sum);
    // The variable of the same type converts by itself.
    assert.equal(line(...e,['FStI2',0xC]),`arg_C = arg_C ${sign} 2&`);
    assert.equal(line(...long,[op+'I4'],['CVarI4',W],['FStVar',V]),`var_B0 = arg_C ${sign} 2&`);
    assert.equal(line(b,['CI2UI1'],c,['CI2UI1'],[op+'I2'],['CUI1I2'],['CI4UI1'],['FStR4',0x10]),`arg_10 = CByte(CInt(arg_14) ${sign} arg_18)`);
    assert.equal(line(b,c,[op+'UI1'],['CI4UI1'],['FStR4',0x10]),`arg_10 = arg_14 ${sign} arg_18`);
  }
  const sum=[...long,['AddI4']];
  assert.equal(line(...sum,['UMiI4'],['CI2I4'],['CVarI2',W],['FStVar',V]),'var_B0 = CInt(-(arg_C + 2&))');
  assert.equal(line(...sum,['FnAbsI4'],['CI2I4'],['CVarI2',W],['FStVar',V]),'var_B0 = CInt(Abs(arg_C + 2&))');
});

test('a parameter of a known type converts by itself, one that is a Variant or not known does not',()=>{
  const code=[load.d,['CI2R8'],['CVarI2',W],['PopAdLdVar']], integer=6, variant=0xF, long=8;
  // The event a class declares: count and list of prototypes, then number and types of the event.
  const raise=(...types)=>typed([...code,['RaiseEvent',7,1]],{kind:'Class',fill:w=>{
    w.u32(0x40500C,0x407000);w.u16(0x407012,1);w.u32(0x407024,0x407040);w.u32(0x407040,0x407060);w.u8(0x407060,types.length<<2);w.u32(0x40706C,7);w.u8(0x407081,...types); }})[0];
  assert.equal(raise(integer),'RaiseEvent Event_7(arg_18)');
  assert.equal(raise(variant),'RaiseEvent Event_7(CInt(arg_18))');
  assert.equal(raise(long),'RaiseEvent Event_7(CInt(arg_18))');
  assert.equal(raise(),'RaiseEvent Event_7(CInt(arg_18))');
  // A member that is found by its number.
  const on={signature:{...signature,params:[...signature.params,{name:'o',type:'Table',byRef:false,offset:0x3C}]},argBytes:0x40};
  const by=(code,last)=>beside([...code,['FLdPr',0x3C],last],[{name:'Go',types:[integer],argBytes:8},{name:'Any',types:[variant],argBytes:8},{name:'Both',types:[integer,variant],argBytes:12}],on).read().text[0], call=(...last)=>by(code,last);
  assert.equal(call('LateIdCall',1,1),'arg_3C.Go arg_18');
  assert.equal(call('LateIdCall',2,1),'arg_3C.Any CInt(arg_18)');
  // A name says which parameter it is, not the place in the call.
  const long1=[load.i,['CI4UI1'],['CVarI4',W],['PopAdLdVar']], named=k=>by(long1,['LateIdNamedCall',3,1,[k]]);
  assert.deepEqual([named(0),named(1)],['arg_3C.Both Arg_0:=arg_C','arg_3C.Both Arg_1:=CLng(arg_C)']);
});

test('a Variant or a text of a Single calculation tells whether the program widened it',()=>{
  const product=[load.s,['LitI2FP',2],['MulR4']];
  assert.equal(typed([...product,['CVarR4',W],['FStVar',V]])[0],'var_B0 = arg_14 * 2');
  assert.equal(typed([...product,['CVarR8',W],['FStVar',V]])[0],'var_B0 = CDbl(arg_14 * 2)');
  assert.equal(typed([load.s,['CStrR4'],['FStStr',-0x90]])[0],'var_90 = arg_14');
  assert.equal(typed([load.s,['CStrR8'],['FStStr',-0x90]])[0],'var_90 = CDbl(arg_14)');
  assert.equal(typed([load.d,['CVarR8',W],['FStVar',V]])[0],'var_B0 = arg_18');
  assert.equal(typed([load.d,['CVarR4',W],['FStVar',V]])[0],'var_B0 = CSng(arg_18)');
  // 0.1! is another number than 0.1, but 2.5 is the same in both types.
  const constant=x=>{ const b=Buffer.alloc(4);b.writeFloatLE(x);return ['LitR4FP',b.readInt32LE(0)]; };
  for (const [x,mn,want] of [[0.1,'CVarR8','CDbl(0.1!)'],[0.1,'CVarR4','0.1!'],[2.5,'CVarR8','2.5'],[2.5,'CVarR4','2.5!']]) assert.equal(typed([constant(x),[mn,W],['FStVar',V]])[0],'var_B0 = '+want,mn);
});

test('Abs, Int, Fix and Sgn work with the converted value',()=>{
  const rows=[['Abs','d','CI2R8','FnAbsI2','CInt','FStI2'],['Abs','d','CI4R8','FnAbsI4','CLng','FStR4'],['Abs','d','CCyR4','FnAbsCy','CCur','FStR8'],['Int','d','CCyR4','FnIntCy','CCur','FStR8'],
    ['Fix','t','CR8Str','FnFixR8','CDbl','FStFPR8'],['Sgn','d','CI4R8','FnSgnI4','CLng','FStI2'],['Abs','d','CSng','FnAbsR4','CSng','FStFPR4']];
  for (const [f,from,mn,call,name,store] of rows) assert.equal(typed([load[from],[mn],[call],[store,-0x90]])[0],`var_90 = ${f}(${name}(${named[from]}))`);
});

test('the first of two conversions is written: it rounds, or a Variant keeps its type',()=>{
  const currency=[['CStrCy','FStStr'],['CI4Cy','FStR4'],['CI2Cy','FStI2'],['CR8Cy','FStFPR8']];
  for (const [mn,store] of currency) {
    const list=[['FLdFPR8',A],['CCyR4'],[mn],[store,W]];
    assert.equal(lines(...list),'var_C0 = CCur(var_88)',mn);
    // The variable is still a Double.
    assert.equal(declared('var_88',...list),'Double',mn);
  }
  const variant=[['FLdI2','CR8I2','CVarR8','CDbl'],['FLdI2','CI4UI1','CVarI4','CLng'],['FLdI2','CCyI2','CVarCy','CCur']];
  for (const [load,mn,last,name] of variant) assert.equal(lines([load,I],[mn],[last,V],['FStVar',W]),`var_C0 = ${name}(var_8E)`,mn);
  assert.equal(lines(['FLdFPR8',A],['CCyR4'],['CVarCy',V],['FStVar',W]),'var_C0 = CCur(var_88)');
  // An addition makes a Currency of its other operand by itself.
  const sum=[['FLdR8',D],['FLdFPR8',A],['CCyR4'],['AddCy'],['FStR8',W]];
  assert.deepEqual([lines(...sum),declared('var_98',...sum),declared('var_88',...sum)],['var_C0 = var_98 + var_88','Currency','Double']);
});

test('eight bytes that an instruction takes from the stack as a Currency are one',()=>{
  const rows=[[['FLdR8',A],['UMiCy'],['FStR8',W]],[['FLdR8',A],['FLdI2',I],['MulCyI2'],['FStR8',W]],...['Eq','Ne','Lt','Le','Gt','Ge'].map(k=>[['FLdR8',A],['FLdFPR8',D],[k+'CyR8'],['FStI2',W]])];
  for (const list of rows) assert.equal(declared('var_88',...list),'Currency',list.at(-2)[0]);
  assert.equal(lines(...rows[0]),'var_C0 = -var_88');
  assert.equal(lines(...rows[1]),'var_C0 = var_88 * var_8E');
  assert.equal(lines(...rows[2]),'var_C0 = var_88 = var_98');
  assert.equal(declared('var_98',...rows[2]),'Double');
});

test('a text as a condition is converted before Not turns it round',()=>{
  const code=[['ILdRf',A],['CBoolStr'],['BranchF',18],['LitI2',1],['FStI2',W]], r=read([...code,['ExitProc']]);
  assert.match(r.text[0],/^If (?:Not CBool\(var_88\)|var_88) Then/);
  assert.equal(r.decl.find(l=>l.includes('var_88')).trim(),'Dim var_88 As String');
});

test('a late bound member or argument whose name is empty is written as ? with a mark',()=>{
  const value=[['LitVarI2',W,5],['PopAdLdVar'],['FLdPr',A]], one=(...list)=>{ const r=read([...list,['ExitProc']],{strings:['']});return [r.text[0],...r.issues]; };
  assert.deepEqual(one(['FLdPr',A],['LateMemCall',0,0]),['var_88.?','unresolved-expression']);
  assert.deepEqual(one(...value,['LateMemSt',0]),['var_88.? = 5','unresolved-expression']);
  assert.deepEqual(one(...value,['LateMemNamedCall',0,1,[0]]),['var_88.? ?:=5','unresolved-expression']);
  // Number 0 is the default member, which needs no name.
  assert.deepEqual(one(...value,['LateIdSt',0]),['var_88.Value = 5']);
});

test('an object that could not be read is not the one before it',()=>{
  const strings=['Add','b'], unknown=['FLdLateIdUnkVar',A,7,W];
  const two=read([['FLdPr',-0x8C],['LateMemCall',0,0],unknown,['LateMemCall',0,0],['ExitProc']],{strings});
  assert.deepEqual([two.text[0],two.text.at(-1)],['var_8C.Add','?.Add']);
  assert.ok(two.issues.includes('unresolved-expression') && two.issues.includes('untranslated-instruction'),two.issues.join());
  const one=read([unknown,['LateMemCall',0,0],['ExitProc']],{strings});
  assert.equal(one.text.at(-1),'?.Add');
  assert.ok(one.issues.includes('unresolved-expression'));
  // An instruction that has nothing to do with the object leaves it alone.
  const kept=read([['FLdPr',-0x8C],['LateMemCall',0,0],['ExitProc']],{strings});
  assert.deepEqual([kept.text,kept.issues],[['var_8C.Add'],[]]);
});

test('a class method that returns a record builds it where its last instruction says',()=>{
  const body=at=>[['LitI4',7],['FStR4',at],['LitI4',8],['FStR4',at+4],['ExitProcFrameCbHresult',at,0x10,8]];
  for (const at of [-0x8C,-0x90,-0xA0]) assert.deepEqual(read(body(at),{kind:'Class'}).text,['Work.m_0 = 7','Work.m_4 = 8'],String(at));
});

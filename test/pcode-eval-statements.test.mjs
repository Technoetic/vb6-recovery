// The statement forms of the P-Code reader, one row per form: loops in every
// type, files, arrays, With, error handling and what is left at the end of a line.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, N=-0x92, D=-0x98, E=-0x9C, T=-0xA0, V=-0xB0, W=-0xC0, X=-0xD0, Y=-0xE0;
const strings=['a.dat','b','c',runtime('rtcTrimBstr'),runtime('rtcDoEvents',0x402720)];
const lines=(list,options={strings})=>{ const r=read([...list,['ExitProc']],options);assert.deepEqual(r.doc.errors,[]);return r; };
// Text without a single mark, and text with the marks of every line.
const text=(list,options)=>{ const r=lines(list,options);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[],r.text.join('|'));return r.text; };
const marks=(list,options)=>lines(list,options).doc.lines.filter(l=>l.kind!=='decl').map(l=>[l.text,...l.issues||[]]);
const declared=(list,slot,options)=>lines(list,options).decl.find(l=>l.includes(slot))?.replace(/^Dim \w+(?:\(\))?(?: As )?/,'');
const set=(n,slot)=>[['LitI4',n],['FStR4',slot]];
const double=x=>{ const b=Buffer.alloc(8);b.writeDoubleLE(x);return [b.readInt32LE(),b.readInt32LE(4)]; };
const single=x=>{ const b=Buffer.alloc(4);b.writeFloatLE(x);return b.readInt32LE(); };
const items=(...bytes)=>({strings:[{va:0x402700,bytes:[bytes.length,0,...bytes]}]});

test('a constant in a Variant is written in its own type',()=>{
  const rows=[[['LitVar_Empty',V],'Empty'],[['LitVar_Null',V],'Null'],[['LitVarI2',V,7],'7'],[['LitVarI4',V,7],'7&'],[['LitVarR4',V,single(0.1)],'0.1!'],[['LitVarR4',V,single(2)],'2!'],
    [['LitVarR8',V,...double(3)],'3#'],[['LitVarR8',V,...double(0.25)],'0.25'],[['LitVarCy',V,25000,0],'2.5@'],[['LitVarDate',V,...double(2)],'#1/1/1900#'],[['LitVarStr',V,0],'"a.dat"'],
    [['LitVar_TRUE',V],'True'],[['LitVar_FALSE',V],'False'],[['LitVarUI1',V,200],'CByte(200)']];
  for (const [put,shown] of rows) assert.deepEqual(text([put,['FStVar',W]]),['var_C0 = '+shown],put[0]);
});

test('a Boolean variable receives True and False, an Integer the number',()=>{
  // The conversion into a Variant shows that the first variable is a Boolean.
  assert.deepEqual(text([['LitI2',0],['FStI2',N],['FLdI2',N],['CVarBoolI2',V],['FStVar',W],['LitI2',-1],['FStI2',N]]),['var_92 = False','var_C0 = var_92','var_92 = True']);
  assert.deepEqual(text([['LitI2',0],['FStI2',N],['LitI2',-1],['FStI2',N],['LitI2',5],['FStI2',N]]),['var_92 = 0','var_92 = -1','var_92 = 5']);
  // A comparison is a Boolean. VB reads it from left to right, so no parentheses.
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['EqI4'],['LitI2',0],['EqI2'],['FStI2',N]]),['var_92 = var_88 = var_8C = False']);
});

test('constants for places of four and eight bytes',()=>{
  assert.deepEqual(text([['LitR4FP',single(0.1)],['FStFPR4',B]]),['var_8C = 0.1']);
  assert.deepEqual(text([['LitCy',15000,0],['FStR8',D],['LitCy4',-25000],['FStR8',D]]),['var_98 = 1.5@','var_98 = -2.5@']);
  assert.deepEqual(text([['LitI2FP',5],['FStFPR8',D],['LitI2FP',-5],['FStFPR8',D]]),['var_98 = 5','var_98 = -5']);
  // A whole number that is converted to a Date is written as one.
  assert.deepEqual(text([['LitR8FP',...double(36526)],['CDateR8'],['FStFPR8',D]]),['var_98 = #1/1/2000#']);
  assert.equal(declared([['FLdFPR8',A],['LitI2FP',1],['AddR8'],['CDateR8'],['FStFPR8',D]],'var_98'),'Date');
  assert.equal(declared([['ILdRf',A],['CCyI4'],['FStR8',D]],'var_98'),'Currency');
  // One signed byte: 0 to 127 and -128 to -1.
  assert.deepEqual(text([['LitI2_Byte',127],['FStI2',N],['LitI2_Byte',128],['FStI2',N]]),['var_92 = 127','var_92 = -128']);
});

test('With: a member of the inner object has a point, one of the outer object its name',()=>{
  const block=(slot,object,...list)=>[['ILdRf',object],['FStAdFunc',slot],...list.flat(),['LitNothing'],['FStAdFunc',slot]], put=(slot,n,member)=>[['LitI4',n],['FMemStI4',slot,member]];
  assert.deepEqual(text(block(W,A,put(W,5,0x10),block(X,B,put(X,6,0x14),put(W,7,0x18)),put(W,8,0x1C))),
    ['With var_88','  .m_10 = 5','  With var_8C','    .m_14 = 6','    var_88.m_18 = 7','  End With','  .m_1C = 8','End With']);
  // Two blocks behind each other with one slot.
  assert.deepEqual(text([...block(W,A,put(W,1,0x10)),...block(W,B,put(W,2,0x10))]),['With var_88','  .m_10 = 1','End With','With var_8C','  .m_10 = 2','End With']);
});

const loop=(mn,parts,slot,more=[],next)=>[...parts,[mn,T,...more,'end'],'body',...set(1,E),['FLdRfVar',slot],[next,T,...more,'body'],'end'];
test('For names start, limit and step in every type of counter',()=>{
  const small=n=>['LitI2',n], long=n=>['LitI4',n], fp=n=>['LitI2FP',n], cy=n=>['LitCy4',n*10000], v=(slot,n)=>['LitVarI2',slot,n];
  const rows=[['UI1',A,[small(1),small(9)],small(2),'1 To 9','2','Byte'],['I2',A,[small(1),small(9)],small(2),'1 To 9','2','Integer'],['I4',A,[long(1),long(9)],long(2),'1 To 9','2','Long'],
    ['R4',A,[fp(1),fp(9)],fp(2),'1 To 9','2','Single'],['R8',D,[fp(1),fp(9)],fp(2),'1 To 9','2','Double'],['Cy',D,[cy(1),cy(9)],cy(2),'1@ To 9@','2@','Currency'],['Var',W,[v(V,1),v(X,9)],v(Y,2),'1 To 9','2','Variant']];
  for (const [k,slot,[from,to],by,range,step,type] of rows) {
    const name='var_'+(-slot).toString(16).toUpperCase(), body=['  var_9C = 1','Next '+name];
    const plain=loop('For'+k,[from,['FLdRfVar',slot],to],slot,[],'NextStep'+k), stepped=loop('ForStep'+k,[from,['FLdRfVar',slot],to,by],slot,[],'NextStep'+k);
    assert.deepEqual(text(plain),[`For ${name} = ${range}`,...body],k);
    assert.deepEqual(text(stepped),[`For ${name} = ${range} Step ${step}`,...body],k);
    assert.ok(declared(plain,name).startsWith(type),k+': '+declared(plain,name));
  }
  assert.deepEqual(text(loop('ForStepR4',[['LitR4FP',single(0.5)],['FLdRfVar',A],['LitI2FP',9],['LitR4FP',single(0.1)]],A,[],'NextStepR4'))[0],'For var_88 = 0.5 To 9 Step 0.1');
});

test('For Each names the element first and the list last',()=>{
  const each=(mn,item,list,more=[])=>[list,['FLdRfVar',item],['ForEach'+mn,T,...more,'end'],'body',...set(1,E),['FLdRfVar',item],['NextEach'+mn,T,...more,'body'],'end'];
  for (const [mn,item,list,more,type] of [['CollObj',B,['ILdRf',A],[0],'Object'],['CollAd',B,['ILdRf',A],[],'Object'],['CollVar',W,['ILdRf',A],[],'Variant'],['AryVar',W,['ILdRf',A],[16],'Variant'],['Var',W,['FLdRfVar',V],[],'Variant']]) {
    const name=item===B?'var_8C':'var_C0', from=mn==='Var'?'var_B0':'var_88', list2=each(mn,item,list,more);
    assert.deepEqual(text(list2),[`For Each ${name} In ${from}`,'  var_9C = 1','Next '+name],mn);
    assert.equal(declared(list2,name),type,mn);
  }
  assert.match(lines(each('AryVar',W,['ILdRf',A],[16])).decl.join(),/Dim var_88\(\)/);
  assert.equal(declared(each('CollVar',W,['ILdRf',A]),'var_88'),'Object');
  assert.deepEqual(text([['ILdRf',A],['FLdRfVar',B],['ForEachCollAd',T,'end'],'body',...set(1,E),['ExitForCollObj',T,'end'],['FLdRfVar',B],['NextEachCollAd',T,'body'],'end',...set(2,E)]),
    ['For Each var_8C In var_88','  var_9C = 1','  Exit For','Next var_8C','var_9C = 2']);
});

test('On Error, Resume, GoSub and On GoTo keep their form and their place',()=>{
  const plain=list=>text(list).map(l=>l.replace(/Label_\w+/g,'L'));
  assert.deepEqual(plain([['OnErrorGoto','trap'],...set(1,B),['OnErrorGoto',0xFFFE],['OnErrorGoto',0xFFFF],['ExitProc'],'trap',['Resume','back'],'back',...set(2,B),['Resume',0xFFFF]]),
    ['On Error GoTo L','var_8C = 1','On Error GoTo 0','On Error Resume Next','Exit Sub','L:','Resume L','L:','var_8C = 2','Resume Next']);
  assert.deepEqual(plain([['Gosub','sub'],...set(1,B),['ExitProc'],'sub',...set(2,B),['Return']]),['GoSub L','var_8C = 1','Exit Sub','L:','var_8C = 2','Return']);
  const on=[['ILdRf',A],['OnGoto',['one','two']],...set(1,B),'one',...set(2,B),'two',...set(3,B)];
  assert.deepEqual(plain(on),['On var_88 GoTo L, L','var_8C = 1','L:','var_8C = 2','L:','var_8C = 3']);
  assert.equal(declared(on,'var_88'),'Integer');
  assert.deepEqual(text([['LitI4',5],['Error'],['ILdRf',A],['LitI4',3],['GtI4'],['Assert']]),['Error 5','Debug.Assert var_88 > 3']);
});

test('Open: the mode is one of five numbers, and any other flag is not guessed',()=>{
  const open=(flags,length=255)=>[['LitStr',0],['LitI2_Byte',1],['LitI2',length],['OpenFile',flags]];
  for (const [flags,mode] of [[1,'Input'],[2,'Output'],[4,'Random'],[8,'Append'],[32,'Binary']]) assert.deepEqual(text(open(flags)),[`Open "a.dat" For ${mode} As #1`]);
  assert.deepEqual(text([...open(4,128),...open(4,-1)]),['Open "a.dat" For Random As #1 Len = 128','Open "a.dat" For Random As #1']);
  for (const flags of [0,0x10,0x420,0x5020,0x8020]) {
    const [[line,...issues],...rest]=marks(open(flags));
    assert.match(line,/^' OpenFile -?\d+ \("a\.dat", 1, 255\)$/);assert.deepEqual(issues,['untranslated-instruction']);assert.deepEqual(rest,[]);
  }
});

test('Close, Lock and Unlock',()=>{
  assert.deepEqual(text([['LitI2_Byte',3],['Close'],['CloseAll']]),['Close #3','Close']);
  const lock=flags=>[['LitI2_Byte',2],['LitI4',1],['LitI4',5],['LockFile',flags]];
  assert.deepEqual(text([...lock(0),...lock(1)]),['Lock #2','Unlock #2']);
  assert.deepEqual(marks(lock(8)),[["' LockFile 8 (2, 1, 5)",'untranslated-instruction']]);
});

test('Print, Write and Input item by item',()=>{
  const item=(n,end)=>[['LitI4',n],['PrintItem'+end]], chan=mn=>[['LitI2_Byte',1],[mn]];
  assert.deepEqual(text([...chan('PrintChan'),...item(7,'Comma'),['PrintComma'],['LitI4',3],['PrintSpc'],['LitI4',9],['PrintTab'],...item(8,'NL')]),['Print #1, 7, , Spc(3); Tab(9); 8']);
  assert.deepEqual(text([...chan('WriteChan'),...item(7,'Comma'),...item(8,'NL'),...chan('WriteChan'),...item(9,'Comma'),['PrintEos']]),['Write #1, 7, 8','Write #1, 9']);
  for (const [k,type] of Object.entries({UI1:'Byte',I2:'Integer',I4:'Long',R4:'Single',R8:'Double',Cy:'Currency',Var:'Variant',Str:'String',Bool:'Boolean',Date:'Date'})) {
    const list=[['LitI2_Byte',1],['Input'],['FLdRfVar',A],['InputItem'+k],['InputDone']];
    assert.deepEqual(text(list),['Input #1, var_88'],k);assert.equal(declared(list,'var_88'),type,k);
  }
});

test('Print, Write and Input with a list of items',()=>{
  const at=(mn,bytes,list,...codes)=>text([...list,['LitI2_Byte',4],[mn,0,bytes]],items(...codes));
  assert.deepEqual(at('WriteFile',16,[['LitI4',2],['LitI4',1]],3,0x83),['Write #4, 1, 2']);
  assert.deepEqual(at('InputFile',16,[['FLdRfVar',B],['FLdRfVar',A]],3,8),['Input #4, var_88, var_8C']);
  const input=lines([['FLdRfVar',B],['FLdRfVar',A],['LitI2_Byte',4],['InputFile',0,16]],items(3,8));
  assert.deepEqual(input.decl,['Dim var_88 As Long','Dim var_8C As String']);
  // 0Bh is a Boolean. The eight bytes of one constant are read by the type of the item.
  for (const [n,word] of [[-1,'True'],[0,'False']]) assert.deepEqual(at('PrintFile',12,[['LitI2',n]],0x8B),['Print #4, '+word]);
  assert.deepEqual(at('PrintFile',16,[['LitCy',15000,0]],0x86),['Print #4, 1.5@']);
  assert.deepEqual(at('PrintFile',16,[['LitCy',...double(2.5)]],0x85),['Print #4, 2.5']);
  assert.deepEqual(at('PrintFile',16,[['LitCy',...double(2)]],0x87),['Print #4, #1/1/1900#']);
  assert.deepEqual(at('PrintFile',12,[['LitI4',1]],0,0x83),['Print #4, , 1']);
  assert.deepEqual(at('PrintFile',8,[]),['Print #4,']);
  // Print writes a number with a blank, a text without: a conversion stays.
  assert.deepEqual(at('PrintFile',12,[['ILdRf',A],['CStrI4']],0x88),['Print #4, CStr(var_88)']);
  assert.deepEqual(text([['LitI4',1],['ILdRf',A],['PrintObject',0,12]],items(0x83)),['var_88.Print 1']);
});

test('ReDim: bounds, Preserve and the type of the elements',()=>{
  const redim=(mn,bounds,...more)=>[...bounds.map(n=>['LitI4',n]),['FLdRfVar',A],[mn,bounds.length/2,...more]];
  for (const [code,size,type] of [[2,2,'Integer'],[3,4,'Long'],[4,4,'Single'],[5,8,'Double'],[6,8,'Currency'],[7,8,'Date'],[8,4,'String'],[9,4,'Object'],[11,2,'Boolean'],[12,16,'Variant'],[17,1,'Byte']]) {
    assert.deepEqual(text(redim('Redim',[0,5],code,size,0)),['ReDim var_88(5)']);
    assert.deepEqual(lines(redim('Redim',[0,5],code,size,0)).decl,['Dim var_88() As '+type]);
  }
  assert.deepEqual(text([...redim('RedimPreserve',[0,5],3,4,0),...redim('Redim',[1,5,0,7],3,4,0)]),['ReDim Preserve var_88(5)','ReDim var_88(1 To 5, 7)']);
  assert.deepEqual(lines(redim('Redim',[0,5],3,12,0)).decl,["Dim var_88() ' elements of 12 bytes"]);
  assert.deepEqual(text([...redim('RedimVar',[2,5],12),...redim('RedimPreserveVar',[0,5],8)]),['ReDim var_88(2 To 5)','ReDim Preserve var_88(5)']);
  assert.deepEqual(lines(redim('RedimVar',[2,5],12)).decl,['Dim var_88 As Variant']);
});

test('elements of arrays and of Variants',()=>{
  assert.deepEqual(text([['LitI4',9],['LitI4',2],['ILdRf',A],['Ary1StI4'],['LitI4',2],['ILdRf',A],['Ary1LdI4'],['FStR4',B]]),['var_88(2) = 9','var_8C = var_88(2)']);
  assert.deepEqual(text([['LitStr',0],['LitI4',2],['ILdRf',A],['Ary1StStr'],['ILdRf',B],['LitI4',2],['ILdRf',C],['Ary1StAd'],['ILdRf',B],['CVarAd',V],['LitI4',3],['ILdRf',E],['Ary1StVarAd']]),
    ['var_88(2) = "a.dat"','Set var_90(2) = var_8C','Set var_9C(3) = var_8C']);
  const v=n=>[['LitVarI2',V,n],['PopAdLdVar']];
  assert.deepEqual(text([...v(1),...v(2),['FLdRfVar',W],['VarIndexLdVar',X,2],['FStVar',Y]]),['var_E0 = var_C0(1, 2)']);
  assert.deepEqual(text([...v(1),...v(5),['FLdRfVar',W],['VarIndexSt',1],...v(1),['ILdRf',A],['CVarAd',V],['PopAdLdVar'],['FLdRfVar',W],['VarIndexStAd',1]]),['var_C0(1) = 5','Set var_C0(1) = var_88']);
  for (const mn of [['Erase'],['EraseDestruct',0],['EraseDestrKeepData',0]]) { const r=lines([['FLdRfVar',A],mn]);assert.deepEqual(r.text,['Erase var_88']);assert.match(r.decl.join(),/^Dim var_88\(\)/); }
});

test('copies of Variants, texts, objects, arrays and records',()=>{
  assert.deepEqual(text([['FDupVar',W,V],['FDupStr',A,B]]),['var_B0 = var_C0','var_8C = var_88']);
  assert.equal(declared([['FDupVar',W,V]],'var_B0'),'Variant');assert.equal(declared([['FDupStr',A,B]],'var_8C'),'String');
  assert.deepEqual(text([['FLdRfVar',V],['FLdRfVar',W],['SetVarVar'],['ILdRf',B],['CVarAd',V],['FStVarAd',X],['ILdRf',B],['FStAd',C]]),['Set var_C0 = var_B0','Set var_D0 = var_8C','Set var_90 = var_8C']);
  const array=lines([['ILdRf',A],['FLdRfVar',B],['StAryCopy']]);
  assert.deepEqual(array.text,['var_8C = var_88']);assert.match(array.decl.join(),/Dim var_8C\(\)/);
  const record=lines([['FLdRfVar',V],['FLdRfVar',W],['CopyBytes',12]]);
  assert.deepEqual(record.text,['var_C0 = var_B0']);assert.ok(record.decl.includes("Dim var_C0 ' record of 12 bytes"),record.decl.join());
});

test('texts of a fixed length',()=>{
  const put=mn=>[['LitStr',1],['FLdRfVar',V],[mn,8]];
  for (const [mn,line] of [['StFixedStr','var_B0 = "b"'],['StFixedStrFree','var_B0 = "b"'],['StLsetFixStr','var_B0 = "b"'],['StFixedStrR','RSet var_B0 = "b"'],['StFixedStrRFree','RSet var_B0 = "b"']]) {
    const r=lines(put(mn));assert.deepEqual(r.text,[line],mn);assert.deepEqual(r.decl,['Dim var_B0 As String * 8'],mn);
  }
  assert.deepEqual(text([['FLdRfVar',V],['LdFixedStr',8],['FStStrCopy',B]]),['var_8C = var_B0']);
  // What comes back after a call is no statement.
  assert.deepEqual(text([['FLdRfVar',V],['LdFixedStr',8],['FLdRfVar',V],['StFixedStr',8]]),[]);
});

test('the Mid statement in its four forms, with and without a length',()=>{
  const mid=(slot,length,value,mn)=>[['FLdRfVar',slot],['LitI4',2],['LitI4',length],value,mn];
  const string=['LitStr',1], variant=['LitVarStr',V,1];
  assert.deepEqual(text([...mid(A,3,string,['MidStr',0]),...mid(A,3,string,['MidBStr',0]),...mid(W,3,variant,['MidVar']),...mid(W,3,variant,['MidBVar'])]),
    ['Mid(var_88, 2, 3) = "b"','MidB(var_88, 2, 3) = "b"','Mid(var_C0, 2, 3) = "b"','MidB(var_C0, 2, 3) = "b"']);
  for (const all of [0x7FFFFFFF,0x3FFFFFFF]) assert.deepEqual(text(mid(A,all,string,['MidStr',0])),['Mid(var_88, 2) = "b"']);
  assert.equal(declared(mid(A,3,string,['MidStr',0]),'var_88'),'String');assert.equal(declared(mid(W,3,variant,['MidVar']),'var_C0'),'Variant');
});

test('InStr and StrComp write a start and a mode only when they are not the usual ones',()=>{
  const find=(from,mode,mn='FnInStr4')=>text([['LitI4',from],['ILdRf',A],['ILdRf',B],['LitI4',mode],[mn],['FStR4',C]])[0];
  assert.equal(find(1,0),'var_90 = InStr(var_88, var_8C)');
  assert.equal(find(2,0),'var_90 = InStr(2, var_88, var_8C)');
  assert.equal(find(1,1),'var_90 = InStr(1, var_88, var_8C, 1)');
  assert.equal(find(1,0,'FnInStrB4'),'var_90 = InStrB(var_88, var_8C)');
  assert.deepEqual(text([['LitI4',2],['FLdRfVar',V],['FLdRfVar',W],['LitI4',0],['FnInStr4Var',X],['FStVar',Y]]),['var_E0 = InStr(2, var_B0, var_C0)']);
  assert.deepEqual(text([['ILdRf',A],['ILdRf',B],['LitI4',0],['FnStrComp3'],['FStI2',N],['FLdRfVar',V],['FLdRfVar',W],['LitI4',1],['FnStrComp3Var',X],['FStVar',Y]]),
    ['var_92 = StrComp(var_88, var_8C)','var_E0 = StrComp(var_B0, var_C0, 1)']);
  assert.equal(declared([['ILdRf',A],['ILdRf',B],['LitI4',0],['FnStrComp3'],['FStI2',N]],'var_88'),'String');
});

test('a value that is left at the end of a line is shown with a mark',()=>{
  const left=(...list)=>marks([...list,['LargeBos',0],...set(1,B)]), last=['var_8C = 1'];
  // No statement of VB only reads an element or adds two numbers.
  assert.deepEqual(left(['LitI4',2],['ILdRf',A],['Ary1LdI4']),[['Debug.Print var_88(2)','unproven-line'],last]);
  assert.deepEqual(left(['LitI4',2],['ILdRf',A],['Ary1LdFPR8']),[['Debug.Print var_88(2)','unproven-line'],last]);
  assert.deepEqual(left(['ILdRf',A],['LitI4',1],['AddI4']),[["' var_88 + 1",'untranslated-instruction'],last]);
  // A function can be called for what it does.
  assert.deepEqual(left(['LitStr',0],['ImpAdCallI2',3,4]),[['Trim$ "a.dat"'],last]);
});

test('a Currency read through With takes eight bytes of the record',()=>{
  // With r: x = .c: End With, then the four bytes at offset 8 are still part of r.
  const R=-0xF0, W=-0xC0, r=read([['FLdRfVar',R],['FStR4',W],['FMemLdCy',W,4],['FStR8',-0x98],['LitI4',0],['FStR4',W],['ILdRf',R+8],['FStR4',-0x8C],['ExitProc']]);
  assert.deepEqual(r.text.map(l=>l.trim()),['With var_F0','var_98 = .m_4','End With','var_8C = var_F0.m_8']);
  assert.ok(r.decl.includes("Dim var_F0 ' record of 12 bytes"),r.decl.join('|'));
});

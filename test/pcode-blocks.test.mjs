// Every block form from its jumps, alone and inside each other: which jump is an
// Exit, an Else or a GoTo, and where numbers, marks and labels go. The items are
// written by hand in the order in which the compiler lays them out.
import test from 'node:test';
import assert from 'node:assert/strict';
import {structure,caseOf} from '../lib/pcode-structure.mjs';

const s=(va,text,more)=>({op:'stmt',va,text,...more}), jmp=(va,to,more)=>({op:'goto',va,to,...more}), place=va=>({op:'label',va});
// Jumps when the first text holds. The second is its opposite, which the body needs.
const iff=(va,cond,not,to,more)=>({op:'if',va,cond,not,to,...more}), unless=(va,test,to,more)=>iff(va,'Not '+test,test,to,more);
const loop=(va,counter,exit,more)=>({op:'for',va,counter,from:'1',limit:'3',step:'',exit,...more}), next=(va,counter,body,after,more)=>({op:'next',va,counter,body,after,...more});
const each=(va,item,exit)=>({op:'foreach',va,item,list:'all',exit}), nextEach=(va,item,body,after)=>({op:'nexteach',va,item,body,after});
const n=(va,number,more)=>({op:'line',va,number,...more}), on=(va,targets,gosub=false)=>({op:'on',va,index:'k',gosub,targets});
const lines=(items,options)=>structure(items,options);
const show=(items,options)=>lines(items,options).map(l=>'  '.repeat(Math.max(0,l.indent-1))+l.text);
const end=va=>jmp(va,-1);

test('each kind of loop, one inside the other, with the Exit of each',()=>{
  // For i: Do: If a Then Exit Do: If b Then Exit For: Loop: Next: a statement behind them
  assert.deepEqual(show([loop(1,'i',30),s(2,'p'),unless(3,'a',5),jmp(4,20),unless(5,'b',7),jmp(6,30),s(7,'q'),jmp(8,2),s(20,'r'),next(21,'i',2,30),s(30,'z'),end(31)]),
    ['For i = 1 To 3','  Do','    p','    If a Then','      Exit Do','    End If','    If b Then','      Exit For','    End If','    q','  Loop','  r','Next i','z']);
  // Do While: For Each: If a Then Exit For: If b Then Exit Do: Next: Loop
  assert.deepEqual(show([unless(1,'w',30),each(2,'x',20),unless(3,'a',5),jmp(4,20),unless(5,'b',7),jmp(6,30),s(7,'q'),nextEach(8,'x',3,20),s(20,'r'),jmp(21,1),s(30,'z'),end(31)]),
    ['Do While w','  For Each x In all','    If a Then','      Exit For','    End If','    If b Then','      Exit Do','    End If','    q','  Next x','  r','Loop','z']);
  // Only the innermost loop of a kind can be left with Exit.
  assert.deepEqual(show([loop(1,'i',30),loop(2,'j',20),unless(3,'a',5),jmp(4,30),s(5,'q'),next(6,'j',3,20),s(20,'r'),next(21,'i',2,30),s(30,'z'),end(31)]),
    ['For i = 1 To 3','  For j = 1 To 3','    If a Then','      GoTo Label_1E','    End If','    q','  Next j','  r','Next i','Label_1E:','z']);
});

test('the word at a loop follows the side of the test that has no Not',()=>{
  const top=(cond,not)=>show([iff(1,cond,not,9),s(2,'a'),jmp(3,1),s(9,'z'),end(10)])[0];
  assert.deepEqual([top('i','Not i'),top('Not i','i'),top('i > 1','i <= 1'),top('Not a','Not b'),top('Nothing','b')],['Do Until i','Do While i','Do While i <= 1','Do While Not b','Do While b']);
  const bottom=(cond,not)=>show([s(1,'a'),iff(2,cond,not,1),s(9,'z'),end(10)])[2];
  assert.deepEqual([bottom('i','Not i'),bottom('Not i','i'),bottom('i > 1','i <= 1'),bottom('Not a','Not b')],['Loop While i','Loop Until i','Loop While i > 1','Loop While Not a']);
  // A test alone that jumps to itself is a loop without a body.
  assert.deepEqual(show([iff(1,'i','Not i',1),s(9,'z'),end(10)]),['Do','Loop While i','z']);
  assert.deepEqual(show([jmp(1,1)]),['Do','Loop']);
});

test('a head test that leaves a loop closed by another test is an If inside it',()=>{
  // Do: If a Then Exit Do: Loop While b has a test at both ends.
  assert.deepEqual(show([unless(1,'a',3),jmp(2,9),s(3,'p'),iff(4,'b','Not b',1),s(9,'z'),end(10)]),['Do','  If a Then','    Exit Do','  End If','  p','Loop While b','z']);
});

test('ElseIf, Else and nested If keep their branches',()=>{
  const chain=[unless(1,'a',4),s(2,'p'),jmp(3,20),unless(4,'b',7),s(5,'q'),jmp(6,20),s(7,'r'),s(20,'z'),end(21)];
  assert.deepEqual(show(chain),['If a Then','  p','ElseIf b Then','  q','Else','  r','End If','z']);
  // Without the last Else.
  assert.deepEqual(show([unless(1,'a',4),s(2,'p'),jmp(3,20),unless(4,'b',20),s(5,'q'),s(20,'z'),end(21)]),['If a Then','  p','ElseIf b Then','  q','End If','z']);
  // A statement beside the second If keeps it inside the Else.
  assert.deepEqual(show([unless(1,'a',4),s(2,'p'),jmp(3,20),unless(4,'b',6),s(5,'q'),s(6,'r'),s(20,'z'),end(21)]),['If a Then','  p','Else','  If b Then','    q','  End If','  r','End If','z']);
  // A label in front of the second test has no place at an ElseIf.
  assert.deepEqual(show([on(0,[4]),...chain]),['On k GoTo Label_4','If a Then','  p','Else','Label_4:','  If b Then','    q','  Else','    r','  End If','End If','z']);
  // The inner If has the empty Else: its test and its jump go to one place.
  assert.deepEqual(show([unless(1,'a',9),unless(2,'b',9),s(3,'p'),jmp(4,9),s(9,'z'),end(10)]),['If a Then','  If b Then','    p','  Else','  End If','End If','z']);
  // Here the inner test goes to the jump, so the outer If has the empty Else.
  assert.deepEqual(show([unless(1,'a',9),unless(2,'b',4),s(3,'p'),jmp(4,9),s(9,'z'),end(10)]),['If a Then','  If b Then','    p','  End If','Else','End If','z']);
});

test('empty branches of an ElseIf chain stay a chain',()=>{
  assert.deepEqual(show([unless(1,'a',3),jmp(2,9),unless(3,'b',5),jmp(4,9),s(5,'x'),s(9,'z'),end(10)]),['If a Then','ElseIf b Then','Else','  x','End If','z']);
  // One empty branch alone is the opposite test.
  assert.deepEqual(show([unless(1,'a',3),jmp(2,9),s(3,'x'),s(9,'z'),end(10)]),['If Not a Then','  x','End If','z']);
  // With a number or a label at the jump there has to be an Else that carries it.
  assert.deepEqual(show([unless(1,'a',3),n(2,20),jmp(2,9),s(3,'x'),s(9,'z'),end(10)]),['If a Then','20 Else','  x','End If','z']);
  assert.deepEqual(show([on(0,[2]),unless(1,'a',3),jmp(2,9),s(3,'x'),s(9,'z'),end(10)]),['On k GoTo Label_2','If a Then','Label_2:','Else','  x','End If','z']);
});

test('a place that a handler, GoSub or On names is left with GoTo',()=>{
  // The same jumps as an If, but the source has a label there anyway.
  const body=[unless(1,'a',3),jmp(2,9),s(3,'x'),s(9,'z'),end(10)], skip=['If a Then','  GoTo Label_9','End If','x','Label_9:','z'];
  for (const [first,text] of [[{op:'onerror',va:0,mode:'goto',to:9},'On Error GoTo Label_9'],[{op:'gosub',va:0,to:9},'GoSub Label_9'],[on(0,[9]),'On k GoTo Label_9'],[on(0,[9],true),'On k GoSub Label_9'],[{op:'resume',va:0,mode:'label',to:9},'Resume Label_9']])
    assert.deepEqual(show([first,...body]),[text,...skip],text);
});

test('a jump out of a loop is no reason for GoTo outside of it',()=>{
  const inner=(...tail)=>[unless(1,'a',3),jmp(2,20),...tail,s(20,'z'),end(21)];
  assert.deepEqual(show(inner(loop(3,'i',20),unless(4,'b',6),jmp(5,20),s(6,'y'),next(7,'i',4,20))),
    ['If Not a Then','  For i = 1 To 3','    If b Then','      Exit For','    End If','    y','  Next i','End If','z']);
  assert.deepEqual(show(inner(s(3,'y'),unless(4,'b',6),jmp(5,20),s(6,'w'),jmp(7,3))),
    ['If Not a Then','  Do','    y','    If b Then','      Exit Do','    End If','    w','  Loop','End If','z']);
  assert.deepEqual(show(inner(s(3,'y'),unless(4,'b',6),jmp(5,20),s(6,'w'),iff(7,'c','Not c',3))),
    ['If Not a Then','  Do','    y','    If b Then','      Exit Do','    End If','    w','  Loop While c','End If','z']);
});

test('no block cuts through a For',()=>{
  // Into the loop, out of it past its end, and from one loop into the next.
  assert.deepEqual(show([iff(1,'c','d',4),loop(2,'i',9),s(3,'a'),s(4,'b'),next(5,'i',3,9),s(9,'z'),end(10)]),['If c Then GoTo Label_4','For i = 1 To 3','  a','Label_4:','  b','Next i','z']);
  assert.deepEqual(show([loop(1,'i',9),iff(2,'c','d',10),s(3,'a'),next(4,'i',2,9),s(9,'y'),s(10,'z'),end(11)]),['For i = 1 To 3','  If c Then GoTo Label_A','  a','Next i','y','Label_A:','z']);
  assert.deepEqual(show([s(1,'p'),loop(2,'i',9),s(3,'a'),iff(4,'c','d',1),next(5,'i',3,9),s(9,'z'),end(10)]),['Label_1:','p','For i = 1 To 3','  a','  If c Then GoTo Label_1','Next i','z']);
});

test('For and Next belong together only when both name the same places',()=>{
  const lost=/its (?:Next|For|For Each) was not found/, of=items=>show([...items,s(20,'z'),end(21)]).filter(l=>lost.test(l));
  const For="' For i = 1 To 3 (its Next was not found)", Next="' Next i (its For was not found)";
  assert.deepEqual(of([loop(1,'i',20),s(2,'a'),next(3,'i',2,20)]),[]);
  // An address between two items starts the later one.
  assert.deepEqual(show([loop(1,'i',19),s(3,'a'),unless(4,'b',6),jmp(5,19),next(6,'i',2,19),s(20,'z'),end(21)]),['For i = 1 To 3','  a','  If b Then','    Exit For','  End If','Next i','z']);
  assert.deepEqual(show([loop(1,'i',9),s(2,'a'),next(3,'i',2,9)]),['For i = 1 To 3','  a','Next i']);
  // Another end, another start, an unknown start, an unknown end.
  assert.deepEqual(of([loop(1,'i',21),s(2,'a'),next(3,'i',2,20)]),[For,Next]);
  assert.deepEqual(of([loop(1,'i',20),s(2,'a'),s(3,'b'),next(4,'i',3,20)]),[For,Next]);
  assert.deepEqual(of([s(1,'p'),loop(2,'i',20),s(4,'a'),next(5,'i',1,20)]),[For,Next]);
  assert.deepEqual(of([loop(1,'i',20),s(2,'a'),next(3,'i',0x99,20)]),[For,Next]);
  assert.deepEqual(of([loop(1,'i',0x99),s(2,'a'),next(3,'i',2,0x99)]),[For,Next]);
  assert.deepEqual(of([loop(1,'i',2),s(2,'a'),next(3,'i',2,2)]),[For,Next]);
  // For Each has a Next of its own.
  assert.deepEqual(of([each(1,'x',20),s(2,'a'),next(3,'x',2,20)]),["' For Each x In all (its Next was not found)","' Next x (its For was not found)"]);
  assert.deepEqual(of([loop(1,'i',20,{step:'-1'}),s(2,'a'),nextEach(3,'i',2,20)]),["' For i = 1 To 3 Step -1 (its Next was not found)","' Next i (its For Each was not found)"]);
  // A For without a Next inside another loop does not disturb it.
  assert.deepEqual(show([loop(1,'i',20),loop(2,'j',0x99),s(3,'a'),next(4,'i',2,20),s(20,'z'),end(21)]),['For i = 1 To 3',"  ' For j = 1 To 3 (its Next was not found)",'  a','Next i','z']);
});

test('only the first thousand open loops are written as blocks',()=>{
  const items=[], deep=1001;
  for (let i=0;i<deep;i++) items.push(loop(i,'i',3*deep-i));
  items.push(s(deep,'a'));
  for (let i=deep-1;i>=0;i--) items.push(next(3*deep-i-1,'i',i+1,3*deep-i));
  assert.equal(show([...items,end(3*deep)]).filter(l=>/not found/.test(l)).length,2);
  // Loops behind each other are not open at the same time.
  const row=Array.from({length:deep},(_,k)=>[loop(3*k,'i',3*k+3),s(3*k+1,'a'),next(3*k+2,'i',3*k+1,3*k+3)]).flat();
  assert.equal(show([...row,end(3*deep)]).filter(l=>/not found/.test(l)).length,0);
});

const case1=(...tail)=>[s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',10),s(3,'a'),...tail,iff(10,'var_90 <> 2','var_90 = 2',20),s(11,'b'),s(20,'z'),end(21)];
test('a Case needs a last statement that never comes back',()=>{
  const both=last=>['Select Case k','  Case 1','    a','    '+last,'  Case 2','    b','End Select','z'];
  for (const [item,text] of [[end(4),'Exit Sub'],[{op:'return',va:4},'Return'],[{op:'resume',va:4,mode:'next'},'Resume Next'],[{op:'resume',va:4,mode:'retry'},'Resume'],
    ...['End','Exit Sub','Exit Function','Exit Property'].map(t=>[s(4,t),t])]) assert.deepEqual(show(case1(item)),both(text),text);
  // Otherwise the first body runs into the second test.
  for (const t of ['Stop','Exit Do','Ending','x = End']) assert.equal(show(case1(s(4,t)))[0],'var_90 = k',t);
  // So does a test that skips the last statement.
  assert.equal(show(case1(iff(4,'c','d',10),end(5)))[0],'var_90 = k');
  assert.deepEqual(show(case1(jmp(4,20))),['Select Case k','  Case 1','    a','  Case 2','    b','End Select','z']);
});

test('Case Else is what stands behind the last test, also when it is empty',()=>{
  const last=(...body)=>show([s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',10),s(3,'a'),jmp(4,20),...body,s(20,'z'),end(21)]);
  assert.deepEqual(last(s(10,'b')),['Select Case k','  Case 1','    a','  Case Else','    b','End Select','z']);
  // The jump over nothing: Case Else without a statement.
  const empty=(...body)=>show([s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',20),...body,s(20,'z'),end(21)]);
  assert.deepEqual(empty(s(3,'a'),jmp(4,20)),['Select Case k','  Case 1','    a','  Case Else','End Select','z']);
  // The same jump belongs to an If of the last Case that has an empty Else.
  assert.deepEqual(empty(unless(3,'c',20),s(4,'a'),jmp(5,20)),['Select Case k','  Case 1','    If c Then','      a','    Else','    End If','End Select','z']);
});

test('every place that reads the temporary keeps it as a variable',()=>{
  const kept=more=>show([s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',5),s(3,'a'),s(5,'b'),...more,s(30,'z'),end(31)])[0];
  assert.equal(kept([]),'Select Case k');
  const text='var_90';
  for (const more of [[s(6,'x = var_90 + 1')],[iff(6,'var_90 > c','var_90 <= c',30)],[iff(6,'c','Not var_90',30)],[{...loop(6,'i',30),from:text},s(7,'q'),next(8,'i',7,30)],[{...loop(6,'i',30),limit:text},s(7,'q'),next(8,'i',7,30)],
    [{...loop(6,'i',30),step:text},s(7,'q'),next(8,'i',7,30)],[loop(6,text,30),s(7,'q'),next(8,text,7,30)],[{...each(6,'x',30),list:text},s(7,'q'),nextEach(8,'x',7,30)],[each(6,text,30),s(7,'q'),nextEach(8,text,7,30)],[{...on(6,[30]),index:text}]])
    assert.equal(kept(more),'var_90 = k',JSON.stringify(more[0]));
  // A longer name is another variable, and a second Select may use the slot again.
  assert.equal(kept([s(6,'x = var_90A')]),'Select Case k');
  assert.deepEqual(show([s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',5),s(3,'a'),s(5,'var_90 = m'),iff(6,'var_90 <> 2','var_90 = 2',9),s(7,'b'),s(9,'z'),end(10)]),
    ['Select Case k','  Case 1','    a','End Select','Select Case m','  Case 2','    b','End Select','z']);
  // The slot of the function result is no temporary.
  const f=result=>show([s(1,'var_8C = k'),iff(2,'var_8C <> 1','var_8C = 1',5),s(3,'a'),s(5,'z'),end(6)],{exitText:'Exit Function',result})[0];
  assert.deepEqual([f('var_8C'),f('var_88'),f('')],['var_8C = k','Select Case k','Select Case k']);
});

test('what only looks like a Case is an If',()=>{
  const of=(first,cond,not,more)=>show([s(1,first),iff(2,cond,not,5,more),s(3,'a'),s(5,'z'),end(6)])[0];
  assert.equal(of('var_90 = k','var_90 <> 1','var_90 = 1'),'Select Case k');
  // The value depends on the old one; the test is a value by itself; the test compares something else.
  assert.equal(of('var_90 = var_90 + 1','var_90 <> 1','var_90 = 1'),'var_90 = var_90 + 1');
  assert.equal(of('var_90 = k','var_90 <> 1','var_90 = 1',{value:true}),'var_90 = k');
  assert.equal(of('var_90 = k','var_94 <> 1','var_94 = 1'),'var_90 = k');
  assert.equal(of('m_90 = k','m_90 <> 1','m_90 = 1'),'m_90 = k');
  // VB accepts no number between Select Case and the first Case.
  const numbered=va=>show(case1(jmp(4,20)).flatMap(it=>it.va===va ? [n(va,50),it] : [it]));
  assert.equal(numbered(2)[0],'var_90 = k');
  assert.deepEqual(numbered(10),['Select Case k','  Case 1','    a','  50 Case 2','    b','End Select','z']);
  assert.equal(numbered(1)[0],'50 Select Case k');
});

test('several tests of one Case go to one body',()=>{
  const both=(first,second,...more)=>show([s(1,'var_90 = k'),iff(2,'var_90 = 1','var_90 <> 1',first),iff(3,'var_90 = 5','var_90 <> 5',second),iff(4,'var_90 <> 7','var_90 = 7',9),s(5,'a'),s(6,'b'),...more,s(9,'z'),end(10)]);
  assert.deepEqual(both(5,5),['Select Case k','  Case 1, 5, 7','    a','    b','End Select','z']);
  assert.equal(both(5,6)[0],'var_90 = k');
  assert.equal(both(6,6)[0],'var_90 = k');
});

test('the text of a test becomes the text of a Case',()=>{
  const of=t=>caseOf(t,'var_A0');
  for (const op of ['<>','<','<=','>','>=']) assert.equal(of(`var_A0 ${op} 5`),`Is ${op} 5`);
  assert.equal(of('((var_A0 = 5))'),'5');
  assert.equal(of('var_A0 = "say ""hi"" (now"'),'"say ""hi"" (now"');
  assert.equal(of('var_A0 = f("a, b", 1)'),'f("a, b", 1)');
  assert.equal(of('var_A0 >= -1 And var_A0 <= #1/2/2000#'),'-1 To #1/2/2000#');
  assert.equal(of('(var_A0 >= 1) And (var_A0 <= 9)'),'1 To 9');
  // A lone # is the sign of a Double. Words count only as whole words.
  assert.equal(of('var_A0 = 1.5#'),'1.5#');
  assert.equal(of('var_A0 = Android + Total'),'Android + Total');
  for (const word of ['And','Or','Xor','Eqv','Imp','Like','Is','To']) assert.equal(of(`var_A0 = a ${word} b`),null,word);
  for (const t of ['var_A0 = a, b','var_A0 = a:b','var_A0 = a = b','var_A0 = ','var_A0 <= 9 And var_A0 >= 1','var_A0 >= 1 And var_A0 <= 5 And var_A0 <= 9','var_A0 = 1)','(var_A0 = 1) + (2)','var_A0']) assert.equal(of(t),null,t);
});

test('statements that change the way the code goes have one text each',()=>{
  const text=it=>{ const [l]=lines([it,s(5,'z'),end(6)]);return [l.text,l.kind,...l.issues||[]]; };
  const to=5;
  for (const [it,want] of [[{op:'gosub',to},'GoSub Label_5'],[{op:'return'},'Return'],[on(1,[5,6]),'On k GoTo Label_5, Label_6'],[on(1,[6,5],true),'On k GoSub Label_6, Label_5'],
    [{op:'onerror',mode:'next'},'On Error Resume Next'],[{op:'onerror',mode:'goto',to},'On Error GoTo Label_5'],[{op:'onerror',mode:'0'},'On Error GoTo 0'],
    [{op:'resume',mode:'next'},'Resume Next'],[{op:'resume',mode:'label',to},'Resume Label_5'],[{op:'resume',mode:'retry'},'Resume']]) assert.deepEqual(text({va:1,...it}),[want,undefined],want);
  // Without a source form the line is a marked comment.
  assert.deepEqual(text({op:'other',va:1}),["' other",'comment','untranslated-instruction']);
  assert.deepEqual(text({op:'stmt',va:1,text:'a',issues:['dispatch','dispatch']}),['a',undefined,'dispatch']);
});

test('a line number stands alone where something jumps between it and its statement',()=>{
  assert.deepEqual(show([on(0,[1]),n(1,10),s(3,'a'),end(4)]),['On k GoTo Label_1','Label_1:','10 a']);
  assert.deepEqual(show([on(0,[3]),n(1,10),s(3,'a'),end(4)]),['On k GoTo Label_3','10','Label_3:','a']);
  assert.deepEqual(show([on(0,[2,3]),n(1,10),place(2),s(3,'a'),end(4)]),['On k GoTo Label_2, Label_3','10','Label_2:','Label_3:','a']);
  assert.deepEqual(show([n(1,10),place(2),s(3,'a'),end(4)]),['10 a']);
  assert.deepEqual(show([n(1,10),s(3,'a'),iff(4,'c','d',3),end(5)]),['10','Do','  a','Loop While c']);
  // The three places of a loop count as well.
  assert.deepEqual(show([loop(1,'i',9),n(2,10),s(3,'a'),next(4,'i',3,9),s(9,'z'),end(10)]).filter(l=>/not found/.test(l)).length,2);
  assert.deepEqual(show([loop(1,'i',9),s(2,'a'),next(3,'i',2,9),n(8,10),s(9,'z'),end(10)]).filter(l=>/^10/.test(l)),['10']);
  // Two numbers, and a number behind the last statement.
  assert.deepEqual(show([n(1,10),n(1,20),s(1,'a'),n(2,30)]),['10','20 a','30']);
  assert.deepEqual(lines([n(1,10,{issues:['x']}),n(1,20),s(1,'a'),end(2)]).map(l=>[l.text,l.va,l.issues]),[['10',1,['x']],['20 a',1,undefined]]);
});

test('a number goes with the line that its statement became',()=>{
  assert.deepEqual(show([n(1,10),unless(1,'a',9),s(2,'p'),n(3,30),jmp(3,1),n(9,40),s(9,'z'),end(10)]),['10 Do While a','  p','30 Loop','40 z']);
  assert.deepEqual(show([n(1,10),s(1,'p'),n(3,30),iff(3,'b','Not b',1),end(10)]),['Do','  10 p','30 Loop While b']);
  assert.deepEqual(show([n(1,10),unless(1,'a',5),n(2,20),s(2,'p'),n(3,30),jmp(3,9),n(5,50),s(5,'q'),s(9,'z'),n(10,60),end(10)]),['10 If a Then','  20 p','30 Else','  50 q','End If','z','60']);
  assert.deepEqual(show([n(1,10),iff(1,'c','d',0x99),n(2,20),jmp(2,-1),n(3,30),end(3)]),['10 If c Then GoTo Label_99','20 Exit Sub','30']);
});

test('the end of a procedure is written only where more follows or inside a block',()=>{
  assert.deepEqual(show([s(1,'a'),end(2)]),['a']);
  assert.deepEqual(show([s(1,'a'),end(2),s(3,'b'),end(4)],{exitText:'Exit Property'}),['a','Exit Property','b']);
  // A label behind the last instruction is the end of the If.
  assert.deepEqual(show([unless(1,'c',9),s(2,'a'),end(3),place(9)]),['If c Then','  a','  Exit Sub','End If']);
  assert.deepEqual(show([on(1,[9]),s(2,'a'),place(9)]),['On k GoTo Label_9','a','Label_9:']);
  assert.deepEqual(show([iff(1,'c','d',-1),s(2,'a'),end(3)]),['If c Then Exit Sub','a']);
});

test('every line knows the address it came from',()=>{
  const at=items=>lines(items).map(l=>[l.text,l.va]);
  assert.deepEqual(at([s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',5),s(3,'a'),jmp(4,9),s(5,'b'),s(9,'z'),end(10)]),
    [['Select Case k',1],['Case 1',2],['a',3],['Case Else',undefined],['b',5],['End Select',undefined],['z',9]]);
  assert.deepEqual(at([unless(1,'a',4),s(2,'p'),jmp(3,1),loop(4,'i',9),s(5,'q'),next(6,'i',5,9),on(9,[9]),end(10)]),
    [['Do While a',1],['p',2],['Loop',3],['For i = 1 To 3',4],['q',5],['Next i',6],['Label_9:',9],['On k GoTo Label_9',9]]);
  assert.deepEqual(at([unless(1,'a',4),s(2,'p'),jmp(3,9),s(4,'q'),s(9,'z'),end(10)]),[['If a Then',1],['p',2],['Else',3],['q',4],['End If',undefined],['z',9]]);
  assert.deepEqual(lines([on(1,[2]),s(2,'a'),end(3)]).find(l=>l.kind==='label'),{text:'Label_2:',va:2,indent:0,kind:'label'});
});

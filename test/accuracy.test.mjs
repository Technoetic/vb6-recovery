import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFile} from './corpus/vbtext.mjs';
import {compareProgram,matchProcedures} from './corpus/compare.mjs';
import {check,readCsv,table} from './corpus/measure.mjs';

const file=(name,body)=>parseFile(`Attribute VB_Name = "${name.replace(/\..*/,'')}"\n${body}\n`,name);
const compare=(source,recovered,more={})=>compareProgram({mode:'pcode',source:[file('M.bas',source)],recovered:[file('M.bas',recovered)],...more});
const states=r=>r.rows.filter(q=>!['exact','renamed'].includes(q.state)).map(q=>q.state);
const sub=body=>'Public Sub Work(ByVal n As Long)\n'+body+'\nEnd Sub';
const both=(a,b,more)=>compare(sub(a),sub(b),more);
const equal=(a,b)=>{ const r=both(a,b); assert.deepEqual(r.rows.filter(q=>!['exact','renamed'].includes(q.state)).map(q=>[q.source,q.recovered]),[],a+'\n---\n'+b); assert.equal(r.totals.equalShare,1); return r; };
const differs=(a,b,want)=>{ const r=both(a,b); assert.ok(r.totals.silent>0,a+'\n---\n'+b); if (want) assert.deepEqual(states(r),want); return r; };

const SOURCE=`Dim a As Long, b As Long, s As String
a = n * 2
b = a - n
If a > b Then
  s = "up"
Else
  s = "down"
End If
b = a - b
Print1 s, 3`;
const RENAMED=`Dim var_8C As Long, var_90 As Long, var_94 As String
var_8C = arg_C * 2
var_90 = var_8C - arg_C
If var_8C > var_90 Then
  var_94 = "up"
Else
  var_94 = "down"
End If
var_90 = var_8C - var_90
Print1 var_94, 3`;
const anonymous=t=>'Public Sub Work(arg_C)\n'+t+'\nEnd Sub';

test('identical text and a consistent renaming are equal, and are told apart',()=>{
  const same=equal(SOURCE,SOURCE).totals, other=compare(sub(SOURCE),anonymous(RENAMED)).totals;
  assert.equal(same.exact,same.statements); assert.equal(same.renamed,0);
  assert.equal(other.equal,other.statements); assert.ok(other.renamed>0); assert.equal(other.silent,0);
});

test('each kind of error is reported',()=>{
  const wrong=(from,to,want)=>{
    assert.ok(RENAMED.includes(from));
    const r=compare(sub(SOURCE),anonymous(RENAMED.replace(from,to)));
    assert.ok(r.totals.silent>0,from+' => '+to); if (want) assert.deepEqual(states(r),want,from+' => '+to);
    return r;
  };
  wrong('var_8C - var_90\n','var_90 - var_8C\n',['different']);              // swapped operands
  wrong('var_90 = var_8C - arg_C\n','',['missing']);                         // missing statement
  wrong('Print1','var_8C = var_8C + 1\nPrint1',['invented']);                // invented line
  wrong('* 2','* 3',['different']);                                         // wrong constant
  wrong('"up"','"Up"',['different']);
  wrong('var_8C > var_90','var_8C >= var_90',['different']);
  wrong('Print1 var_94','Print1 var_8C',['different']);                      // another local
  wrong('arg_C * 2','arg_10 * 2',['different']);                             // another parameter
  wrong('  var_94 = "up"\nElse\n  var_94 = "down"','  var_94 = "down"\nElse\n  var_94 = "up"');  // wrong branch
  wrong('  var_94 = "down"\nEnd If','End If\nvar_94 = "down"');              // moved out of the branch
  wrong('End If\n','');
  wrong('Print1 var_94, 3','Print1 ?, 3',['different']);
  wrong('Print1 var_94, 3','Print1 var_94, 3 0x1',['different']);
});

test('one recovered name cannot stand for two source names, nor two for one',()=>{
  const r=compare(sub('Dim a, b\na = 1\nb = 2\na = a + 5\nb = b + 6'),anonymous('var_8C = 1\nvar_90 = 2\nvar_8C = var_8C + 5\nvar_8C = var_8C + 6'));
  assert.deepEqual(states(r),['different']); assert.equal(r.rows.at(-1).nameClash,true);
  assert.deepEqual(states(compare(sub('Dim a\na = 1\na = a + 5\na = a + 6'),anonymous('var_8C = 1\nvar_8C = var_8C + 5\nvar_90 = var_90 + 6'))),['different']);
});

test('what compilation cannot keep is not a difference',()=>{
  equal('Dim i\nWhile i < n\ni = i + 1\nWend','Dim i\nDo While i < n\ni = i + 1\nLoop');
  equal('Dim i As Long\nDo Until i = n\ni = i + 1\nLoop','Dim i As Long\nDo While i <> n\ni = i + 1\nLoop');
  equal('Dim i\nDo While i < n\ni = i + 1\nLoop','Dim i\nLabel_1:\nIf i < n Then\ni = i + 1\nGoTo Label_1\nEnd If');
  equal('Dim i\nFor i = 1 To n\nIf i > 3 Then Exit For\nFoo i\nNext','Dim i\nFor i = 1 To n Step 1\nIf i > 3 Then\nGoTo L1\nEnd If\nCall Foo(i)\nNext i\nL1:');
  equal('If Not n = 1 Then Foo','If n <> 1 Then\nFoo\nEnd If');
  equal('If n = 1 Then Foo: Bar Else Baz','If n = 1 Then\nFoo\nBar\nElse\nBaz\nEnd If');
  equal('If n = 1 Then\nFoo\nEnd If\nBar','If n <> 1 Then GoTo L1\nFoo\nL1:\nBar');
  equal('Select Case n\nCase 1, 2: Foo\nCase 3 To 5: Bar\nCase Is > 9: Baz\nCase Else: Foo\nEnd Select','Dim v\nv = n\nIf v = 1 Or v = 2 Then\nFoo\nElseIf v >= 3 And v <= 5 Then\nBar\nElseIf v > 9 Then\nBaz\nElse\nFoo\nEnd If');
  equal('With Obj\n.Add 1\n.X = .Y\nEnd With','Obj.Add 1\nObj.X = Obj.Y');
  equal('Dim s$\ns = Left$("a", 1) & Chr$(65)','dim s as string: S = LEFT("a",1) & chr(65)');
  equal('Foo &H10, 1.5@, #1/2/2000#, True, vbTextCompare, vbObjectError + 1','Foo 16&, 1.5, 36527, -1, 1, &H80040001');
  equal('Foo ByVal n, _\n  2 \' note','Foo n, 2');
  equal('Debug.Print n\nFoo','Foo');
  equal('Unused:\nFoo','Foo');
  equal('Dim s As String\ns = n','Dim s As String\ns = CStr(n)');
  equal('Foo Replace("a", "b", "c"), InStr("a", "b"), Split("a")','Foo Replace("a", "b", "c", 1, -1, 0), InStr(1, "a", "b", 0), Split("a", " ", -1, 0)');
  equal('ReDim a(n), b(1 To 2)\nErase a, b','ReDim a(0 To n)\nReDim b(1 To 2)\nErase a\nErase b');
  equal('Print "x"; n','Me.Print "x"; n');
});

test('the normalisations stay narrow',()=>{
  differs('If n = 1 Then Foo','If n = 1 Then Bar',['different']);
  differs('Do While n < 3\nFoo\nLoop','Do\nFoo\nLoop While n < 3');
  differs('Dim i\nFor i = 1 To n\nIf i > 3 Then Exit For\nNext\nFoo\nBar','Dim i\nFor i = 1 To n\nIf i > 3 Then GoTo L1\nNext\nFoo\nL1:\nBar');
  differs('Select Case n\nCase 1 To 5: Foo\nEnd Select','Dim v\nv = n\nIf v > 1 And v <= 5 Then\nFoo\nEnd If',['different']);
  differs('Foo CInt(n)','Foo CLng(n)',['different']);
  differs('Foo CInt(n) * 2','Foo n * 2',['different']);
  differs('Foo (n)','Foo n',['different']);
  differs('Foo InStr("a", "b")','Foo InStr(1, "a", "b", 1)',['different']);
  differs('Foo InStr("a", "b")','Foo InStr(2, "a", "b")',['different']);
  differs('Print #1, n','Print 1, n',['different']);
  differs('Erase a, b','Erase a',['missing']);
  differs('Set Obj = n','Obj = n',['different']);
  differs('Obj.Text = "a"','Obj.Caption = "a"',['different']);
  differs('On Error Resume Next\nFoo','On Error GoTo 0\nFoo',['different']);
  differs('Dim i\nFor i = 1 To n\nFoo\nNext','Dim i\nFor i = 1 To n\nFoo');
  differs('Dim i, j\nFor i = 1 To n\nFoo j\nNext i','Dim i, j\nFor i = 1 To n\nFoo j\nNext j');
  differs('On Error GoTo A\nFoo\nExit Sub\nA:\nBar\nB:\nBaz\nGoTo B','On Error GoTo B\nFoo\nExit Sub\nA:\nBar\nB:\nBaz\nGoTo B');
});

// Two statements in the same procedure of the same module; the declarations are the same on both sides.
const HEAD=`Private Declare Sub CopyMemory Lib "kernel32" Alias "RtlMoveMemory" (Dest As Any, Src As Any, ByVal n As Long)
Private Type Pair
X As Long
Y As Long
End Type
Private Sub Keep(ByVal q As Long, k As Long, ByVal v As Variant)
End Sub
Private Function Half(ByVal q As Double) As Double
End Function
Private Sub Third(ByVal q As Single)
End Sub
Private Function Made(ByVal q As Long) As Object
End Function
Private Function Fresh() As Object
End Function
Private Property Get Shelf() As Object
End Property
`;
const BODY=t=>HEAD+'Public Sub Work(ByVal n As Long, ByVal i As Integer, ByVal d As Double, ByVal s As String, ByVal v As Variant)\nDim l As Long, f As Single, c As Currency, t As Date, b As Boolean, w As Variant, u As String, o As Object, p As Pair, parts2(3) As Pair\n'+t+'\nEnd Sub';
const pair=(a,b)=>compare(BODY(a),BODY(b));
const alike=(a,b)=>assert.deepEqual(pair(a,b).rows.filter(r=>!['exact','renamed'].includes(r.state)).map(r=>[r.source,r.recovered,r.reason]),[],a+'\n---\n'+b);
const unlike=(a,b,why)=>{ const r=pair(a,b), rows=r.rows.filter(q=>q.state==='different'); assert.equal(rows.length,1,a+'\n---\n'+b); assert.equal(r.totals.silent,1); assert.match(rows[0].reason||'',why,a+'\n---\n'+b); };

test('a conversion on one side counts as equal only where the types make it the same',()=>{
  unlike('d = CInt(n / 3) * 3','d = n / 3 * 3',/calculated|conversion to integer/);
  alike('d = CDbl(n) / 3 * 3','d = n / 3 * 3');
  unlike('b = CByte(n) > 300','b = n > 300',/conversion to byte of long/);
  alike('b = CLng(n) > 300','b = n > 300');
  unlike('d = CInt(d)','d = d',/conversion to integer of double/);
  alike('i = CInt(d)','i = d');
  // The recovered text gets the same treatment.
  unlike('d = n / 3 * 3','d = CInt(n / 3) * 3',/calculated|conversion to integer/);
  unlike('d = n * i','d = CDbl(n) * i',/calculated as long, not as double/);
  alike('d = n * d','d = CDbl(n) * d');
  alike('n = i + n','n = CLng(i) + n');
  unlike('l = i * i','l = CLng(i) * CLng(i)',/calculated as integer, not as long/);
  alike('l = CLng(i) * i','l = i * CLng(i)');
  alike('c = CCur(v) + CCur(d)','c = CCur(v) + d');
  unlike('d = CCur(d) * d','d = d * d',/conversion to currency/);
  alike('t = t + n','t = t + CDbl(n)');
  alike('d = f * n','d = CDbl(f) * n'); unlike('d = f * i','d = CDbl(f) * i',/calculated as single, not as double/);
  unlike('d = CInt(2.5)','d = 2.5',/conversion to integer of double/);
  unlike('Select Case CInt(d)\nCase 1: l = 1\nEnd Select','Select Case d\nCase 1: l = 1\nEnd Select',/conversion to integer of double/);
  alike('Select Case CLng(n)\nCase 1: l = 1\nEnd Select','Select Case n\nCase 1: l = 1\nEnd Select');
  // A condition, an index, text and a parameter convert by themselves.
  alike('If n Then l = 1','If CBool(n) Then l = 1');
  unlike('If n And i Then l = 1','If CBool(n) And CBool(i) Then l = 1',/conversion to boolean/);
  alike('u = "a" & n','u = "a" & CStr(n)');
  unlike('l = Len(n)','l = Len(CStr(n))',/conversion to string of long/);
  alike('u = Left$(s, d)','u = Left$(s, CLng(d))');
  alike('d = Half(n)','d = Half(CDbl(n))');
  unlike('d = Half(CInt(d))','d = Half(d)',/conversion to integer/);
  alike('Keep d, l, 1','Keep CLng(d), l, 1');
  unlike('Keep n, CLng(l), 1','Keep n, l, 1',/conversion to long/); // a copy: the callee cannot change l
  unlike('o.Put CLng(i)','o.Put i',/conversion to long/);
  alike('l = Int(i) + Fix(n)','l = i + n');
  unlike('l = Int(d)','l = d',/^$/);
});

test('a constant in a Variant has a type',()=>{
  for (const [a,b,why] of [['7&','7',/long, not integer/],['CByte(7)','7',/byte, not integer/],['1.5!','1.5',/single, not double/],['7#','7',/double, not integer/],['1.5@','1.5',/currency, not double/],['True','-1',/boolean, not integer/],['#1/2/2000#','36527',/date, not long/]]) {
    unlike('w = '+a,'w = '+b,why); unlike('Keep n, l, '+a,'Keep n, l, '+b,why); unlike('o.Put '+a,'o.Put '+b,why); unlike('w = Array('+a+')','w = Array('+b+')',why); unlike('w = v + '+a,'w = v + '+b,why);
    alike('w = '+a,'w = '+a);
  }
  alike('w = 7&','w = CLng(7)'); alike('w = 70000','w = 70000&'); alike('w = 1.5','w = 1.5#'); alike('w = &H7','w = 7'); alike('w = 1 + 2','w = 3');
  // Elsewhere the place gives the type.
  alike('l = 7&','l = 7'); alike('f = 1.5!','f = 1.5'); alike('Keep 7&, l, 1','Keep 7, l, 1'); alike('b = v > 7&','b = v > 7');
  // In a calculation the constant decides how VB6 calculates.
  unlike('l = i * 200&','l = i * 200',/calculated as long, not as integer/); alike('l = n * 200&','l = n * 200');
  // A named constant brings its own type.
  alike('Const K As Long = 7\nw = K','w = 7&'); unlike('Const K As Long = 7\nw = K','w = 7',/long, not integer/); alike('Const K = 7\nw = K','w = 7'); alike('w = vbTextCompare','w = 1&');
});

test('a constant keeps its value; only a Single place rounds a real one',()=>{
  // Two integers with the same nearest Single are two integers.
  unlike('l = n + 16777217','l = n + 16777216',/constant 16777217, not 16777216/); unlike('l = 123456789','l = 123456792',/constant/); unlike('f = 16777217','f = 16777216',/constant/); unlike('If n = 16777217 Then l = 1','If n = 16777216 Then l = 1',/constant/);
  // 0.1! is not 0.1 in a Double calculation, a comparison or a Double place.
  for (const [a,b] of [['0.1!','0.1'],['0.1','0.1!'],['0.1','0.100000001490116']]) {
    unlike('d = d * '+a,'d = d * '+b,/constant/); unlike('If d > '+a+' Then l = 1','If d > '+b+' Then l = 1',/constant/); unlike('d = '+a,'d = '+b,/constant/); unlike('d = Half('+a+')','d = Half('+b+')',/constant/);
    unlike('For d = 0 To 1 Step '+a+'\nNext','For d = 0 To 1 Step '+b+'\nNext',/constant/); unlike('Foo '+a,'Foo '+b,/constant/); unlike('w = '+a,'w = '+b,/constant/);
    alike('f = '+a,'f = '+b); alike('Third '+a,'Third '+b); alike('For f = 0 To 1 Step '+a+'\nNext','For f = 0 To 1 Step '+b+'\nNext');
  }
  alike('d = d * 0.1!','d = d * 0.1!'); alike('d = d * 0.1!','d = d * 0.10000000149011612'); alike('d = d * 2.5!','d = d * 2.5'); alike('f = 16777217#','f = 16777216#'); unlike('f = 1.5','f = 2.5',/^$/);
  // A named constant and a folded one have the value of their type.
  unlike('Const K As Single = 0.1\nd = d * K','d = d * 0.1',/constant/); unlike('d = d * CDbl(0.1!)','d = d * 0.1',/constant/); unlike('d = d * (0.1! + 0.5#)','d = d * 0.6',/constant/); alike('Const K As Single = 0.1\nf = K','f = 0.1');
  const byDefault=(type,a,b)=>compare(`Sub F(Optional ByVal c As ${type} = ${a})\nEnd Sub`,`Sub F(Optional ByVal c As ${type} = ${b})\nEnd Sub`).signatures[0].defaults;
  assert.equal(byDefault('Double','0.1!','0.1'),'different'); assert.equal(byDefault('Single','0.1!','0.1'),'exact');
});

test('a condition is turned round only where no part of it can be Null',()=>{
  const loop=c=>'Do '+c+'\nl = l + 1\nLoop', when=c=>'If '+c+' Then\nl = 1\nEnd If', skip=c=>'If '+c+' Then GoTo L\nl = 1\nL:\nl = 2', no=/can be Null/;
  // v is a Variant; Fields and o.Size have no known type.
  for (const x of ['v','v + 1','Fields','o.Size','Left(v, 1)','Len(v)']) {
    unlike(loop('Until '+x+' > 3'),loop('While '+x+' <= 3'),no); unlike(loop('While '+x+' <= 3'),loop('Until '+x+' > 3'),no); unlike(loop('Until '+x+' > 3'),loop('While Not '+x+' > 3'),no);
    unlike(when('Not ('+x+' > 3)'),when(x+' <= 3'),no); alike(when('Not ('+x+' > 3)'),when('Not '+x+' > 3')); alike(loop('Until '+x+' > 3'),loop('Until '+x+' > 3'));
    unlike(skip(x+' = 3'),'If '+x+' <> 3 Then\nl = 1\nEnd If\nl = 2',no); unlike(skip(x+' = 3'),'If Not '+x+' = 3 Then\nl = 1\nEnd If\nl = 2',no);
    alike(loop('Until '+x+' > 3'),'Do\nIf '+x+' > 3 Then Exit Do\nl = l + 1\nLoop'); alike(skip(x+' = 3'),skip(x+' = 3'));
  }
  unlike(loop('Until v > 3 And n < 5'),loop('While Not (v > 3 And n < 5)'),no); unlike(loop('Until v Like "a"'),loop('While Not v Like "a"'),no); unlike(loop('Until Not (v > 3 Or b)'),loop('While v > 3 Or b'),no);
  unlike('Select Case v\nCase 1\nIf Not (v > 3) Then l = 1\nEnd Select','Select Case v\nCase 1\nIf v <= 3 Then l = 1\nEnd Select',no);
  // Turned twice is not turned.
  alike(when('Not (Not (v > 3))'),when('v > 3')); alike(when('Not (Not (v > 3 Or b))'),when('v > 3 Or b'));
  // The hidden variable of Select Case has the type of its selector.
  const cases=x=>['Select Case '+x+'\nCase 1: GoTo L\nEnd Select\nl = 1\nL:\nl = 2','w = '+x+'\nIf w <> 1 Then\nl = 1\nEnd If\nl = 2'];
  unlike(...cases('v'),no); alike(...cases('n'));
  // Without the declaration of b the recovered text does not show that the condition is a Boolean.
  const mixed=x=>states(both('Dim '+x+', b As Boolean\nDo While Not (k > 3 And b)\nFoo\nLoop','Dim '+x+', b\nDo Until k > 3 And b\nFoo\nLoop'));
  assert.deepEqual([mixed('k'),mixed('k As Long')],[['different'],[]]);
  // Known types without a Variant have no Null.
  for (const x of ['n','d','c + i','s & v','CLng(v)','p.X','Half(n)','Len(s)']) {
    alike(loop('Until '+x+' > "3"'),loop('While '+x+' <= "3"')); alike(when('Not ('+x+' > "3")'),when(x+' <= "3"')); alike(skip(x+' = "3"'),'If '+x+' <> "3" Then\nl = 1\nEnd If\nl = 2');
  }
  alike(loop('Until n > 3 And b'),loop('While Not (n > 3 And b)')); alike(loop('Until o Is Nothing'),loop('While Not o Is Nothing')); alike(loop('Until IsNull(v)'),loop('While Not IsNull(v)')); alike(loop('Until EOF(1)'),loop('While Not EOF(1)'));
  alike(loop('Until Not (n > 3 Or b)'),loop('While n > 3 Or b'));
});

test('With evaluates its object once',()=>{
  const twice=(x,s=x)=>[`With ${x}\n.Add 1\n.Add 2\nEnd With`,`${s}.Add 1\n${s}.Add 2`], list=(...rows)=>rows.map(states=>states);
  for (const x of ['Made(1)','Made(1).Items','Fresh','New Collection','Store(1)','parts2(Half(1))']) { const [a,b]=twice(x), r=pair(a,b), q=pair(b,a); assert.deepEqual(states(r),['missing','different','different'],x); assert.equal(r.totals.silent,3); assert.deepEqual(states(q).sort(),['different','different','invented'],x); alike(a,a); }
  // The kept object may have a name in the recovered text.
  alike('With Made(1)\n.Add 1\n.Add 2\nEnd With','Dim var_8C As Object\nSet var_8C = Made(1)\nvar_8C.Add 1\nvar_8C.Add 2');
  assert.deepEqual(list(states(pair('With Made(1)\n.Add 1\nEnd With','With Made(2)\n.Add 1\nEnd With'))),[['different']]);
  // A variable, an element or a chain of properties may be written out.
  for (const x of ['o','p','o.Items','parts2(1)','parts2(n + 1)','Shelf','o.Items.First','Text1']) alike(...twice(x));
  alike('With o\nWith .Items\n.Add 1\nEnd With\n.Add 2\nEnd With','o.Items.Add 1\no.Add 2');
});

test('variables that only the recovered copy has are counted and have to hold what they get',()=>{
  const head='Private Type Pair\nX As Long\nEnd Type\nPrivate Function F() As Long\nEnd Function\nPrivate Function G() As String\nEnd Function\nPrivate Function H()\nEnd Function\n';
  const own=(dim,text,more={},front='')=>{ const r=compare(head+sub('Foo'),front+head+sub(`Dim z${dim}\nDim d As Double, i As Integer, c As Currency, t As Date, s As String, o As Object\nFoo\n`+text),more); return [r.variables.filter(v=>v.state==='own' && v.name==='z')[0],r.totals.variables]; };
  const bad=(dim,text,why)=>{ const [v,t]=own(dim,text); assert.equal(v.silent,true,dim+' / '+text); assert.match(v.text,why); assert.deepEqual([t.own,t.ownSilent,t.silentDifferent],[7,1,1]); };
  const good=(dim,text)=>{ const [v,t]=own(dim,text); assert.equal(v.silent,false,dim+' / '+text+' '+v.text); assert.deepEqual([t.own,t.ownSilent,t.silentDifferent],[7,0,0]); };
  bad(' As Single','z = F()',/^single, gets long from f$/); bad(' As Integer','z = n',/gets long/); bad(' As Integer','z = i\nz = 40000',/gets long from 40000/); bad(' As Byte','z = -1',/integer/); bad(' As Byte','z = i',/integer/); bad(' As Long','z = d',/double/);
  bad(' As Single','z = 16777217',/long/); bad(' As Single','z = d',/double/); bad(' As Double','z = c',/currency/); bad(' As Currency','z = d',/double/); bad(' As Currency','z = 0.00001',/double/); bad(' As Date','z = d',/double/); bad(' As Boolean','z = n And 4',/long/);
  bad(' As Long','z = G()',/string/); bad(' As String','z = n',/long/); bad(' As Object','z = n',/long/); bad(' As String * 3','z = "four"',/string/); bad(' As String * 3','z = s',/string/); bad('(3) As Integer','z(1) = n',/long/); bad(' As Integer','For z = i To n\nNext',/long/); bad(' As Long','z = n / 2',/double/);
  good(' As Long','z = F()'); good(' As Double','z = F()'); good(' As Single','z = i'); good(' As Single','z = 0.1'); good(' As Single','z = 16777216'); good(' As Byte','z = 255'); good(' As Currency','z = n'); good(' As Currency','z = 1.5'); good(' As Integer','z = CInt(n)'); good('','z = n'); good(' As String','z = G()'); good(' As String * 3','z = "abc"');
  good(' As Boolean','z = n = 4'); good(' As Date','z = t'); good(' As Double','z = t'); good(' As Integer','z = i'); good(' As Pair','z.X = n'); good(' As Object','Set z = o'); good('(3) As Long','z(1) = n');
  // A Variant or an unknown type proves nothing, and a mark tells the reader.
  good(' As Integer','z = H()'); good(' As Integer','z = o.Size'); good(' As Integer','Foo z');
  assert.equal(own(" As Single ' or Long",'z = F()')[0].silent,false);
  for (const [level,silent] of [[1,true],[2,false]]) assert.equal(own(' As Single','z = F()',{flagsAt:()=>['x'],levelOf:()=>level})[0].silent,silent);
  // Module variables, and the variables of a procedure that the source does not have.
  const r=compare('Private mA As Long\n'+sub('mA = 1'),'Private m_34 As Long, m_38 As Integer\n'+sub('m_34 = 1')+'\nSub Extra()\nDim q As Byte\nm_38 = m_34\nq = m_38\nEnd Sub');
  assert.deepEqual(r.variables.map(v=>[v.name,v.state,v.silent]),[['ma','exact',false],['q','own',true],['m_38','own',true]]); assert.deepEqual([r.totals.variables.own,r.totals.variables.ownSilent,r.totals.variables.silentDifferent],[2,2,2]);
  // A name that stands for a variable of the source, or for a Static one, is not of its own.
  assert.equal(both('Dim a As Long\na = 1','Dim z As Long\nz = 1').totals.variables.own,0);
  assert.equal(compare(sub('Static k As Long\nk = k + 1'),'Private m_34 As Long\n'+sub('m_34 = m_34 + 1')).totals.variables.own,0);
});

test('ByVal in a call matters where the Declare statement leaves it open',()=>{
  unlike('CopyMemory n, ByVal n, 4','CopyMemory n, n, 4',/ByVal/);
  unlike('CopyMemory n, n, 4','CopyMemory n, ByVal n, 4',/ByVal/);
  alike('CopyMemory n, ByVal n, 4','CopyMemory n, ByVal n, 4');
  alike('CopyMemory n, n, ByVal n','CopyMemory n, n, n');
  alike('Keep ByVal n, l, 1','Keep n, l, 1');
  // The recovered declaration may say it instead of the call.
  const told=BODY('CopyMemory n, n, 4').replace('Src As Any','ByVal Src As Any');
  assert.deepEqual(states(compare(BODY('CopyMemory n, ByVal n, 4'),told)),[]);
  assert.deepEqual(states(compare(BODY('CopyMemory n, n, 4'),told)),[]);
});

test('Static is not Dim',()=>{
  const r=both('Static k As Long\nk = k + 1','Dim k As Long\nk = k + 1',{});
  assert.deepEqual(states(r),['different']); assert.equal(r.rows.find(q=>q.state==='different').reason,'Static');
  assert.deepEqual(states(both('Dim k As Long\nk = k + 1','Static k As Long\nk = k + 1')),['different']);
  equal('Static k As Long\nk = k + 1','Static k As Long\nk = k + 1');
  // A module variable lives as long as a Static one.
  assert.deepEqual(states(compare(sub('Static k As Long\nk = k + 1'),'Private m_34 As Long\n'+sub('m_34 = m_34 + 1'))),[]);
});

test('another Option Compare changes every statement that compares texts',()=>{
  const text=t=>BODY(t).replace(/^/,'Option Compare Text\n'), wrong=(t,more)=>compare(text(t),BODY(t),more);
  for (const t of ['b = s = "a"','b = s <> u','If s < u Then l = 1','b = s Like "a*"','If v = w Then l = 1','l = InStr(s, u)','l = StrComp(s, u)','Do While s > u\nl = 1\nLoop']) { const r=wrong(t); assert.deepEqual(states(r),['different'],t); assert.equal(r.totals.silent,1); }
  assert.deepEqual(states(wrong('Select Case s\nCase "a": l = 1\nCase "b" To "c": l = 2\nEnd Select')),['different','different']);
  for (const t of ['b = n = 1','If d < n Then l = 1','b = v = 1','Select Case n\nCase 1: l = 1\nEnd Select','u = s & "a"']) assert.deepEqual(states(wrong(t)),[],t);
  assert.deepEqual(states(compare(text('l = StrComp(s, u, 0) + InStr(1, s, u, 1)'),BODY('l = StrComp(s, u, 0) + InStr(1, s, u, 1)'))),[]);
  assert.deepEqual(states(compare(text('b = s = u'),text('b = s = u'))),[]);
  const line=BODY('').split('\n').length+1; // the Attribute line comes first
  assert.equal(wrong('b = s = u',{flagsAt:(f,l)=>l===line-1?['confirm']:[],levelOf:()=>2}).totals.silent,0);
});

test('the types of variables are measured',()=>{
  const types='Private Type Pair\nX As Long\nY As Long\nEnd Type\n', use='\nx1 = 1\nEnd Sub';
  const of=(s,r,more={},a='',b='')=>{ const t=compare(types+a+'Private Sub A()\n'+s+use,types.replace('Pair','Record_1')+b+'Private Sub A()\n'+r+use.replaceAll('x1','var_8C'),more); return t.variables[0]; };
  const is=(s,r,state,silent=false,more)=>{ const v=of('Dim x1'+s,r&&'Dim var_8C'+r,more); assert.deepEqual([v.state,v.silent],[state,silent],s+' / '+r); };
  is(' As Long',' As Long','exact'); is(' As VBA.Collection',' As Collection','exact'); is('',"",'exact'); is('$',' As String','exact');
  is(' As Long',' As Integer','different',true); is(' As Long','','different',true); is(' As String * 8',' As String','different',true); is('() As Long',' As Long','different',true); is(' As Pair',' As Record_1','different',true);
  is(' As Double'," As Date ' or Double",'unknown'); is(' As Single'," As Date ' or Double",'different');
  is(' As Long'," As Variant ' type not proven",'unknown'); is('() As Byte',"() ' element type not recorded",'unknown'); is(' As Control'," As Object ' class not recorded",'unknown'); is(' As Long'," As Object ' class not recorded",'different');
  is(' As Pair'," As Record_1 ' record of 8 bytes",'unknown'); is(' As Pair'," As Record_1 ' record of 12 bytes",'different');
  const flag=k=>({flagsAt:()=>['x'],levelOf:()=>k}); is(' As Long',' As Integer','different',true,flag(1)); is(' As Long',' As Integer','different',false,flag(2));
  assert.deepEqual([of('Dim x1 As Long, y1 As Long','Dim var_8C As Long').state,compare(types+'Private Sub A()\nDim x1 As Long, y1 As Long'+use,'Private Sub A()\nDim var_8C As Long\nvar_8C = 1\nEnd Sub').totals.variables.absent],['exact',1]);
  // Module variables, declared or not.
  const shared=(s,r)=>compare(s+sub('mA = 1'),r+sub('m_34 = 1')).totals.variables;
  assert.deepEqual(shared('Private mA As Long\n','Private m_34 As Long\n'),{exact:1,different:0,unknown:0,absent:0,own:0,ownSilent:0,silentDifferent:0});
  assert.deepEqual(shared('Private mA As Long\n',''),{exact:0,different:1,unknown:0,absent:0,own:0,ownSilent:0,silentDifferent:1});
  assert.deepEqual(shared('Private mA As Long, mB As Long\n','Private m_34 As Byte\n'),{exact:0,different:1,unknown:0,absent:1,own:0,ownSilent:0,silentDifferent:1});
});

test('only a flag of level 2 or 3 at the right place makes a difference visible',()=>{
  const at=(line,kind)=>({flagsAt:(f,l)=>l===line?[kind]:[],levelOf:k=>({note:1,confirm:2,stop:3,'empty-body':2}[k])});
  const s='Foo\nn = n - 1\nBar\nBaz\nFoo', changed='Foo\nn = 1 - n\nBar\nBaz\nFoo', short='Foo\nBar\nBaz\nFoo';
  // line 1 is the Attribute line, line 2 the header
  assert.equal(both(s,changed,at(4,'confirm')).totals.silent,0);
  assert.equal(both(s,changed,at(4,'note')).totals.silent,1);
  assert.equal(both(s,changed,at(5,'stop')).totals.silent,1);
  assert.equal(both(s,short,at(4,'confirm')).totals.silent,0);
  assert.equal(both(s,short,at(6,'stop')).totals.silent,1);
  assert.equal(both(s,short,at(2,'confirm')).totals.silent,1);
  assert.equal(both(s,short,at(2,'empty-body')).totals.silent,0);
  assert.equal(both(s,s,at(4,'confirm')).totals.flaggedEqual,1);
});

test('fields and module variables follow the layout and one name each',()=>{
  const head='Private Type P\nX As Long\nY As Double\nEnd Type\nPrivate mA As Long, mB As Long\n';
  const s=head+sub('Dim q As P\nq.X = 1\nq.Y = 2\nmA = 1\nmB = 2\nmA = mA + 3');
  const r=t=>compare(s,anonymous(t));
  assert.deepEqual(states(r('var_90.m_0 = 1\nvar_90.m_4 = 2\nm_34 = 1\nm_38 = 2\nm_34 = m_34 + 3')),[]);
  assert.deepEqual(states(r('var_90.m_4 = 1\nvar_90.m_4 = 2\nm_34 = 1\nm_38 = 2\nm_34 = m_34 + 3')),['different']);
  assert.deepEqual(states(r('var_90.m_0 = 1\nvar_90.m_4 = 2\nm_34 = 1\nm_38 = 2\nm_34 = m_38 + 3')),['different']);
});

test('procedures are matched by name, source position or order, never by content',()=>{
  const src=file('M.bas','Private Declare Sub X Lib "k" ()\nPrivate Sub A()\nFoo\nEnd Sub\nPrivate Sub B()\nBar\nEnd Sub\nSub Main()\nA\nB\nEnd Sub');
  const names=(text,mode)=>{ const q=file('M.bas',text); q.procs.forEach((p,i)=>{ p.va=i; }); const m=matchProcedures(src.procs,q.procs,mode); return [m.pairs.map(p=>p.s.name+'='+p.r.name).sort(),m.missing.length,m.extra.length]; };
  const p=n=>`Sub ${n}()\nBar\nEnd Sub\n`;
  assert.deepEqual(names(p('Proc_0_2_401000')+p('Main')+p('Proc_0_1_402000'),'pcode'),[['a=proc_0_1_402000','b=proc_0_2_401000','main=main'],0,0]);
  assert.deepEqual(names(p('Proc_0_401000')+p('Proc_0_402000')+p('Main'),'native'),[['a=proc_0_401000','b=proc_0_402000','main=main'],0,0]);
  assert.deepEqual(names(p('Proc_0_401000')+p('Main'),'native'),[['main=main'],2,1]);
  const r=compare('Private Sub A()\nFoo\nEnd Sub\nPrivate Sub B()\nBar\nEnd Sub\nSub Main()\nA\nB\nEnd Sub','Sub Proc_0_0_1()\nFoo\nEnd Sub\nSub Proc_0_1_2()\nBar\nEnd Sub\nSub Main()\nProc_0_1_2\nProc_0_0_1\nEnd Sub');
  assert.ok(r.totals.silent>0);
  const lost=compare('Sub Main()\nFoo\nEnd Sub\nSub Other()\nBar\nEnd Sub','Sub Main()\nFoo\nEnd Sub').totals;
  assert.deepEqual([lost.unmatchedSource,lost.missing,lost.silent],[1,1,1]);
});

test('signatures compare kind, names, types, passing, defaults and result',()=>{
  const s='Public Function F(ByVal a As Double, b As String, Optional ByVal c As Long = 5) As Long\nF = 1\nEnd Function';
  const of=h=>compare(s,h+'\nF = 1\nEnd Function').signatures[0];
  assert.equal(of('Public Function F(ByVal a As Double, ByRef b As String, Optional ByVal c As Long = 5) As Long').overall,'exact');
  assert.equal(of('Public Function F(ByVal a As Single, ByRef b As String, Optional ByVal c As Long = 5) As Long').types,'different');
  assert.equal(of('Public Function F(a As Double, ByRef b As String, Optional ByVal c As Long = 5) As Long').passing,'different');
  assert.equal(of('Public Function F(ByVal a As Double, ByRef b As String, Optional ByVal c As Long = 6) As Long').defaults,'different');
  assert.equal(of('Public Function F(ByVal a As Double, ByRef b As String, Optional ByVal c As Long = 5) As Integer').returns,'different');
  assert.equal(of('Public Function F(ByVal a As Double, ByRef x As String, Optional ByVal c As Long = 5) As Long').names,'different');
  const byDefault=(type,a,b)=>compare(`Sub F(Optional ByVal c As ${type} = ${a})\nEnd Sub`,`Sub F(Optional ByVal c As ${type} = ${b})\nEnd Sub`).signatures[0].defaults;
  assert.equal(byDefault('Long','5','5&'),'exact'); assert.equal(byDefault('Variant','5','5&'),'different');
  assert.equal(of('Public Function F(arg_C, arg_14, arg_18) As Long').overall,'unknown');
  assert.equal(of('Public Function F(arg_C, arg_10, arg_14, arg_18) As Long').count,'different');
  assert.equal(compare(s,'Public Sub F(arg_C, arg_14, arg_18)\nEnd Sub').signatures[0].kind,'different');
});

test('the floor, the table and the CSV reader',()=>{
  const t=compare(sub(SOURCE),sub(SOURCE.replace('* 2','* 3'))).totals;
  const floor=(a,b)=>({modes:{pcode:{minEqualShare:a,maxSilent:b,maxSilentSignatures:0}}});
  assert.deepEqual(check({pcode:t},floor(0.5,1)),[]);
  assert.equal(check({pcode:t},floor(1,0)).length,2);
  assert.equal(check({},floor(0,0)).length,1);
  const typed=compare(sub('Dim a As Long\na = 1'),sub('Dim a As Byte\na = 1')).totals, most=n=>({modes:{pcode:{minEqualShare:1,maxSilent:0,maxSilentSignatures:0,maxSilentVariables:n}}});
  assert.deepEqual(check({pcode:typed},most(1)),[]); assert.match(check({pcode:typed},most(0)).join(),/1 variables with a silently wrong type/);
  assert.match(table([{name:'one',totals:t}],{pcode:t},true),/^\| program .*\n\| ---/);
  assert.deepEqual(readCsv('\uFEFFa,b\r\n"x,""y""",2\r\n'),[{a:'x,"y"',b:'2'}]);
});

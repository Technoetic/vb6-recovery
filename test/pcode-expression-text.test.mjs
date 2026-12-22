// How values and operations are written. The expected texts follow the language
// reference: which constant names a character has, which operator binds tighter,
// which type an operation gives and which conversions VB makes by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bare,binary,call,cast,convert,currency,date,doubts,hasCall,hasHole,hole,isNumber,lit,natural,negate,not,nullable,quote,real,received,show,
  spelled,statement,text,tooLarge,typeOf,unary,unmarked} from '../lib/pcode-expr.mjs';

const v=(name,type='')=>({k:'var',v:{name,type:()=>type}}), a=v('a'), b=v('b'), c=v('c');
const table=(rows,run)=>assert.deepEqual(rows.map(([...r])=>run(...r.slice(0,-1))),rows.map(r=>r.at(-1)));

test('each control character has its constant or its number, the rest stays in quotes',()=>{
  const named={0:'vbNullChar',9:'vbTab',10:'vbLf',13:'vbCr'};
  for (let n=0;n<32;n++) {
    const ch=String.fromCharCode(n), word=named[n]||`Chr$(${n})`;
    assert.deepEqual([quote(ch),quote('x'+ch+'y'),quote(ch+ch)],[[word],['"x"',word,'"y"'],[word,word]]);
  }
  table([['',[]],[' ',['" "']],['~\x7F\xA0',['"~\x7F\xA0"']],['say "a"',['"say ""a"""']],['"',['""""']],['a\r\nb',['"a"','vbCrLf','"b"']],
    ['\n\r',['vbLf','vbCr']],['\r\r\n\n',['vbCr','vbCrLf','vbLf']],['\t"\0',['vbTab','""""','vbNullChar']]],quote);
});

test('a text of several parts is a chain of &, an empty one two quotes',()=>{
  table([['','""'],['a','"a"'],['a\tb','"a" & vbTab & "b"'],['\r\n','vbCrLf']],s=>show(text(s)));
  for (const s of ['','a','a\tb']) assert.equal(typeOf(text(s)),'String');
  // The chain is one operand.
  table([['&','a & ("x" & vbLf)'],['+','a + ("x" & vbLf)'],['=','a = "x" & vbLf'],['Like','a Like "x" & vbLf']],op=>show(binary(op,a,text('x\n'))));
  assert.equal(show(binary('&',text('x\n'),a)),'"x" & vbLf & a');
  assert.equal(show(binary('&',a,text('x'))),'a & "x"');
});

test('floating point constants have as many digits as their value needs',()=>{
  table([[0,'0'],[0.1,'0.1'],[-2.5,'-2.5'],[1/3,'0.3333333333333333'],[0.1+0.2,'0.30000000000000004'],[123456789012345,'123456789012345'],[1e21,'1E+21'],[1.5e300,'1.5E+300'],
    [1e-7,'1E-7'],[-2.5e-10,'-2.5E-10'],[NaN,'?'],[Infinity,'?'],[-Infinity,'?']],n=>show(real(n)));
  // A Single whose digits are another Double keeps its mark, unless the place holds a Single.
  const single=n=>Math.fround(n), both=n=>[show(real(single(n),'Single')),show(unmarked(real(single(n),'Single')))];
  table([[0.5,['0.5','0.5']],[0.1,['0.1!','0.1']],[-1.1,['-1.1!','-1.1']],[16777216,['16777216','16777216']],[1.00000012,['1.0000001!','1.0000001']],[1000.00006,['1000.00006!','1000.00006']],[1e30,['1E+30!','1E+30']],
    [3.4028234663852886e38,['3.4028235E+38!','3.4028235E+38']]],both);
  assert.deepEqual([typeOf(real(1)),typeOf(real(1,'Single'))],['Double','Single']);
  // The digits that are written always give the same Single again.
  for (const n of [8589973504,0.30000004172325134,1.000000238418579,33554436,5.960465188081798e-8,1023.99993896484375]) assert.equal(Math.fround(+show(unmarked(real(n,'Single')))),n);
});

test('a Currency counts ten-thousandths in 64 bits',()=>{
  table([[0,0,'0@'],[10000,0,'1@'],[15000,0,'1.5@'],[1,0,'0.0001@'],[1230,0,'0.123@'],[-1,-1,'-0.0001@'],[-15000,-1,'-1.5@'],[0,1,'429496.7296@'],[-2147483648,0,'214748.3648@'],
    [-1,0x7FFFFFFF,'922337203685477.5807@'],[0,-2147483648,'-922337203685477.5808@']],(lo,hi)=>show(currency(lo,hi)));
  assert.deepEqual([currency(15000,0).n,currency(-15000,-1).n,typeOf(currency(1,0))],[1.5,-1.5,'Currency']);
});

test('a date is written as month, day and year with a clock of twelve hours',()=>{
  table([[1,'#12/31/1899#'],[2,'#1/1/1900#'],[60,'#2/28/1900#'],[61,'#3/1/1900#'],[36526,'#1/1/2000#'],[36585,'#2/29/2000#'],[2958465,'#12/31/9999#'],[-1,'#12/29/1899#'],
    [36526.75,'#1/1/2000 6:00:00 PM#'],[36526+61/86400,'#1/1/2000 12:01:01 AM#'],[0.5+3599/86400,'#12:59:59 PM#'],[86399/86400,'#11:59:59 PM#'],
    // Before the first day the time still runs forward, and a rounded second can end a day.
    [-1.25,'#12/29/1899 6:00:00 AM#'],[1.999999999,'#1/1/1900#'],[0.999999999,'#12/31/1899#'],[0,'#12:00:00 AM#'],
    // A part of a second and a negative time of day have no literal.
    [36526.500001,'CDate(36526.500001)'],[0.9999999,'CDate(0.9999999)'],[-0.5,'CDate(-0.5)'],[2958466,'?'],[-2958466,'?'],[NaN,'?']],n=>show(date(n)));
  for (let h=0;h<24;h++) assert.equal(show(date(h/24)),`#${[12,1,2,3,4,5,6,7,8,9,10,11][h%12]}:00:00 ${h>11?'PM':'AM'}#`);
  assert.deepEqual([typeOf(date(1)),date(1.5).n],['Date',1.5]);
});

test('a constant in a Variant is written so that VB gives it the same type',()=>{
  const own=(n,t)=>show({...(t==='Double'||t==='Single'?real(n,t):lit(String(n),t,n)),own:true});
  table([[7,'Integer','7'],[32767,'Integer','32767'],[-32767,'Integer','-32767'],[-32768,'Integer','&H8000'],
    [0,'Long','0&'],[7,'Long','7&'],[-7,'Long','-7&'],[32767,'Long','32767&'],[32768,'Long','32768'],[-32767,'Long','-32767&'],[-32768,'Long','-32768'],[2147483647,'Long','2147483647'],[-2147483648,'Long','&H80000000'],
    [7,'Byte','CByte(7)'],[1.5,'Single','1.5!'],[7,'Single','7!'],[7,'Double','7#'],[-7,'Double','-7#'],[1.5,'Double','1.5'],[1e300,'Double','1E+300']],own);
  assert.equal(spelled(lit('True','Boolean')),'True');
  // Where only the value counts, the mark of a whole number is left out.
  const seven=t=>({...lit('7',t,7),own:true});
  for (const t of ['Byte','Integer','Long']) for (const op of ['=','<>','<','<=','>','>=']) assert.equal(show(binary(op,a,seven(t)))+show(binary(op,seven(t),a)),`a ${op} 77 ${op} a`);
  assert.equal(show(binary('+',a,seven('Long'))),'a + 7&');
});

// --- operators -----------------------------------------------------------

// The language reference lists the operators in this order; those of one group
// are worked out from left to right.
const groups=[['^'],['-x'],['*','/'],['\\'],['Mod'],['+','-'],['&'],['=','<>','<','>','<=','>=','Like','Is'],['Not'],['And'],['Or'],['Xor'],['Eqv'],['Imp']];
const place=op=>groups.findIndex(g=>g.includes(op)), operators=groups.flat().filter(op=>op!=='-x'&&op!=='Not');
test('parentheses stand exactly where the order of the operators needs them',()=>{
  assert.equal(operators.length,21);
  for (const outer of operators) for (const inner of operators) {
    const first=place(inner)>place(outer), second=place(inner)>=place(outer), t=(yes,s)=>yes?`(${s})`:s;
    assert.equal(show(binary(outer,binary(inner,a,b),c)),`${t(first,`a ${inner} b`)} ${outer} c`);
    assert.equal(show(binary(outer,a,binary(inner,b,c))),`a ${outer} ${t(second,`b ${inner} c`)}`);
  }
});

test('a minus sign and Not have their own place in that order',()=>{
  for (const op of operators) {
    const minus=place(op)<place('-x'), no=place(op)<place('Not'), t=(yes,s)=>yes?`(${s})`:s;
    assert.equal(show(binary(op,unary('-',a),b)),`${t(minus,'-a')} ${op} b`);
    assert.equal(show(binary(op,a,unary('-',b))),`a ${op} ${t(minus,'-b')}`);
    assert.equal(show(binary(op,lit('-1','Integer',-1),b)),`${t(minus,'-1')} ${op} b`);
    assert.equal(show(unary('-',binary(op,a,b))),minus?`-a ${op} b`:`-(a ${op} b)`);
    assert.equal(show(binary(op,not(a),b)),`${t(no,'Not a')} ${op} b`);
    assert.equal(show(not(binary(op,a,b))),no?`Not a ${op} b`:`Not (a ${op} b)`);
  }
  assert.deepEqual([show(not(not(a))),show(unary('-',unary('-',a)))],['Not (Not a)','-(-a)']);
  const kind={k:'typeof',e:a,name:'Form1',t:'Boolean'};
  assert.deepEqual([show(kind),show(not(kind)),show(binary('And',kind,b)),show(binary('=',b,kind)),show(binary('&',kind,b))],
    ['TypeOf a Is Form1','Not TypeOf a Is Form1','TypeOf a Is Form1 And b','b = (TypeOf a Is Form1)','(TypeOf a Is Form1) & b']);
  assert.equal(show(binary('no such',a,b)),'?');
});

const order=['Byte','Integer','Long','Single','Double','Currency'];
test('an operation has the type of its wider operand',()=>{
  for (const [i,x] of order.entries()) for (const [j,y] of order.entries()) {
    // A Single cannot hold every Long.
    const wide=x+y==='LongSingle'||x+y==='SingleLong'?'Double':order[Math.max(i,j)];
    for (const op of ['+','-']) assert.equal(natural(op,v('x',x),v('y',y)),wide,x+op+y);
    // A product of a Currency and a Single or a Double is a Double.
    assert.equal(natural('*',v('x',x),v('y',y)),wide==='Currency' && (/^[SD]/.test(x)||/^[SD]/.test(y))?'Double':wide,x+'*'+y);
    // Whole-number division works with whole numbers.
    for (const op of ['\\','Mod']) assert.equal(natural(op,v('x',x),v('y',y)),order[Math.min(2,Math.max(i,j))],x+op+y);
    assert.equal(natural('^',v('x',x),v('y',y)),'Double');
    if (x==='Long'||y==='Long'||i>3||j>3) assert.equal(natural('/',v('x',x),v('y',y)),'Double',x+'/'+y);
    assert.equal(natural('&',v('x',x),v('y',y)),'String');
  }
  for (const x of ['Byte','Integer','Single']) assert.deepEqual([natural('/',v('x',x),v('y','Single')),natural('/',v('x','Single'),v('y',x))],['Single','Single'],x);
  for (const x of order) assert.deepEqual([natural('+',v('d','Date'),v('x',x)),natural('+',v('x',x),v('d','Date')),natural('-',v('d','Date'),v('x',x))],['Date','Date','Date'],x);
  table([['+','String','String','String'],['-','String','String','Double'],['+','String','Long','Double'],['*','Byte','String','Double'],['\\','String','Long','Long'],['Mod','String','String','Long'],
    ['-','Date','Date','Double'],['*','Date','Long','Double'],['*','Double','Date','Double'],['+','Date','Date','Date'],['*','Variant','Long','Variant'],['+','Long','Variant','Variant'],['+','','Long',''],['+','Long','',''],['&','','','String']],
    (op,x,y)=>natural(op,v('x',x),v('y',y)));
  // A small number stands for an Integer, unless it is marked as a Long.
  table([['7','Long',7,'Integer'],['-32767','Long',-32767,'Integer'],['32768','Long',32768,'Long'],['7&','Long',7,'Long'],['7','Byte',7,'Integer']],(x,t,n)=>natural('+',lit(x,t,n),v('i','Integer')));
  for (const op of ['=','<>','<','<=','>','>=','Like','Is']) assert.equal(typeOf(binary(op,v('x','Long'),v('y','Long'))),'Boolean',op);
  assert.deepEqual([typeOf(binary('+',v('x','Long'),v('y','Byte'))),typeOf(binary('And',v('x','Boolean'),v('y','Boolean'),'Boolean')),typeOf(binary('&',a,b))],['Long','Boolean','String']);
});

test('an operation that is wider than its operands had a conversion in the source',()=>{
  const name={Byte:'CByte',Integer:'CInt',Long:'CLng',Currency:'CCur',Double:'CDbl'};
  for (const [i,domain] of ['Byte','Integer','Long'].entries()) for (const [j,x] of order.slice(0,3).entries()) for (const [k,y] of order.slice(0,3).entries())
    for (const op of ['+','-','*','\\','Mod']) {
      // One conversion is enough to widen. To narrow, each operand that is too wide needs its own.
      const one=(n,t)=>t>i?`${name[domain]}(${n})`:n, wider=Math.max(j,k)<i;
      assert.equal(show(binary(op,v('x',x),v('y',y),'',domain)),wider?`${name[domain]}(x) ${op} y`:`${one('x',j)} ${op} ${one('y',k)}`,[x,op,y,domain].join(' '));
    }
  // To narrow is a guess: no compiler does that by itself, so the line says that it is not proven.
  for (const [x,domain,marks] of [['Long','Integer',['unproven-line']],['Integer','Byte',['unproven-line']],['Integer','Long',[]],['Byte','Integer',[]],['Integer','Integer',[]]]) {
    doubts.clear();
    show(binary('+',v('x',x),v('y',domain),'',domain));
    assert.deepEqual([...doubts],marks,x+' in '+domain);
  }
  doubts.clear();
  for (const x of ['Byte','Integer','Long']) {
    const two=(op,domain)=>show(binary(op,v('x',x),v('y',x),'',domain));
    assert.deepEqual([two('+','Double'),two('/','Double'),two('^','Double'),two('*','Currency')],['CDbl(x) + y','x / y','x ^ y','CCur(x) * y'],x);
    // A comparison is done in the wider type by VB itself, and text needs no number.
    assert.deepEqual([two('<','Double'),two('=','Long'),two('&','String')],['x < y','x = y','x & y'],x);
  }
  const mixed=(op,x,y,domain)=>show(binary(op,v('x',x),v('y',y),'',domain));
  assert.deepEqual([mixed('*','Single','Integer','Double'),mixed('+','Integer','Double','Double'),mixed('-','Currency','Long','Currency')],['x * y','x + y','x - y']);
  // The mark of a constant does the same as a conversion.
  const i=v('i','Integer'), flag=v('f','Boolean'), y=v('y','Byte');
  assert.deepEqual([show(binary('*',i,lit('2','Long',2),'','Long')),show(binary('*',i,real(100),'','Double')),show(binary('-',lit('1','Long',1),i,'','Long'))],['i * 2&','i * 100#','1& - i']);
  // A minus sign makes an Integer of a Byte or a Boolean, and a Double of a text.
  assert.deepEqual([show(binary('+',unary('-',y,'Integer'),y,'','Integer')),show(binary('+',unary('-',flag,'Integer'),y,'','Integer')),show(binary('+',unary('-',v('s','String')),i,'','Double'))],['-y + y','-f + y','-s + i']);
  // A sign, Not and the functions of one number have an operand that can be too narrow as well.
  assert.deepEqual([show(unary('-',i,'Long')),show(unary('-',i,'Double')),show(not(y,'Integer')),show(not(i,'Integer')),show(call('Abs',[i],'Long',{pure:true,calc:'Long'})),show(call('Int',[i],'Integer',{pure:true,calc:'Integer'}))],
    ['-CLng(i)','-CDbl(i)','Not CInt(y)','Not i','Abs(CLng(i))','Int(i)']);
  // A Currency is compared with a Single or a Double as it is, a Date becomes a Double first.
  const beside=t=>show(binary('=',v('c','Currency'),v('d',t),'Boolean','Mixed'));
  assert.deepEqual(['Double','Single','Integer','Date'].map(beside),['c = d','c = d','c = d','c = CDbl(d)']);
  // A date in a Currency calculation was made a number first.
  assert.deepEqual([mixed('+','Date','Currency','Currency'),mixed('-','Currency','Date','Currency')],['CDbl(x) + y','x - CDbl(y)']);
});

// --- conversions ---------------------------------------------------------

const functions={Byte:'CByte',Integer:'CInt',Long:'CLng',Single:'CSng',Double:'CDbl',Currency:'CCur',String:'CStr',Boolean:'CBool',Date:'CDate'};
test('a conversion is written unless VB widens the value by itself',()=>{
  const step={Byte:0,Boolean:1,Integer:1,Long:2,Single:3,Double:4,Date:4,Currency:5};
  for (const from of Object.keys(functions)) for (const to of Object.keys(functions)) {
    const widens=from===to || from in step && to in step && step[from]<step[to], n=convert(to,v('x',from));
    assert.equal(show(n),widens?'x':functions[to]+'(x)',from+' to '+to);
    assert.equal(typeOf(n),to);
    // The place that receives the value converts as well.
    assert.deepEqual([show(received(n)),show(received(n,to)),show(bare(n))],['x','x','x']);
    if (!widens) assert.equal(show(received(n,to==='Long'?'Integer':'Long')),functions[to]+'(x)');
  }
  for (const t of Object.keys(functions)) assert.deepEqual([show(convert('Variant',v('x',t))),show(convert(t,v('x','Variant')))],['x','x'],t);
  assert.equal(show(convert('Integer',hole())),'?');
  // The type that the instruction names counts more than the one the variable shows.
  assert.equal(show(convert('Integer',v('x','Integer'),'Long')),'CInt(x)');
});

test('only the last of two conversions is what the receiver does',()=>{
  const twice=convert('Integer',convert('Byte',v('x','Long')));
  assert.deepEqual([show(twice),show(convert('Byte',convert('Integer',v('x','Long'))))],['CByte(x)','CByte(CInt(x))']);
  assert.deepEqual([show(received(convert('Byte',convert('Integer',v('x','Long'))))),show(received(convert('Integer',convert('Double',v('x','Long'))))),show(bare(convert('Byte',convert('Integer',v('x','Long')))))],['CInt(x)','x','x']);
});

test('each type has its conversion function, other names have none',()=>{
  for (const [t,f] of [...Object.entries(functions),['Variant','CVar']]) assert.deepEqual([show(cast(t,a)),typeOf(cast(t,a)),hasCall(cast(t,a)),hasCall(cast(t,call('F')))],[f+'(a)',t,false,true]);
  for (const t of ['Object','record','','Form1']) assert.equal(show(cast(t,a)),'a',t);
  for (const t of ['Byte','Boolean','Integer','Long','Single','Double','Date','Currency']) assert.equal(isNumber(t),true,t);
  for (const t of ['String','Variant','Object','','record']) assert.equal(isNumber(t),false,t);
});

test('a constant takes the type of its place',()=>{
  const n=(x,t='Integer')=>lit(String(x),t,x), to=(t,x)=>{ const r=convert(t,x);return show(r)+' '+typeOf(r); };
  table([['Long',n(7),'7 Long'],['Byte',n(7),'7 Byte'],['Integer',n(7,'Long'),'7 Integer'],['Boolean',n(-1),'True Boolean'],['Boolean',n(3),'True Boolean'],['Boolean',n(0),'False Boolean'],
    ['Currency',n(7),'7 Currency'],['Currency',real(1.5),'1.5 Currency'],['Integer',real(2.5),'CInt(2.5) Integer'],['Byte',real(2.5),'CByte(2.5) Byte'],['Long',real(-0.5),'CLng(-0.5) Long'],['Long',real(3),'3 Long'],
    ['Single',real(0.1),'0.1! Single'],['Single',real(0.5),'0.5 Single'],['String',n(7),'CStr(7) String'],['Double',date(1),'CDbl(#12/31/1899#) Double'],['Date',lit('"x"','String'),'CDate("x") Date']],to);
  assert.equal(show(convert('Long',{...n(7,'Integer'),own:true})),'7');
});

// --- conditions ----------------------------------------------------------

test('the opposite of a condition',()=>{
  const x=v('x','Long'), y=v('y','Long'), flag=v('f','Boolean'), no=e=>show(negate(e));
  for (const [op,other] of [['=','<>'],['<','>='],['>','<=']]) assert.deepEqual([no(binary(op,x,y)),no(binary(other,x,y))],[`x ${other} y`,`x ${op} y`]);
  table([[lit('True','Boolean'),'False'],[lit('False','Boolean'),'True'],[flag,'Not f'],[not(flag),'f'],[negate(x),'x'],[negate(binary('=',x,y)),'x = y'],
    [x,'x = 0'],[v('d','Double'),'d = 0'],[v('v','Variant'),'Not CBool(v)'],[v('s','String'),'Not CBool(s)'],[convert('Boolean',v('s','String')),'Not CBool(s)'],[a,'Not CBool(a)'],[binary('And',flag,flag,'Boolean'),'Not (f And f)'],[binary('Like',a,b),'Not a Like b'],
    [binary('Is',a,b),'Not a Is b'],[not(x),'(Not x) = 0'],[convert('Boolean',x),'x = 0'],[hole(),'Not ?']],no);
  // As an operand it is put in parentheses like any other.
  assert.deepEqual([show(binary('And',negate(flag),flag)),show(binary('=',negate(flag),flag)),show(binary('=',flag,negate(binary('=',x,y))))],['Not f And f','(Not f) = f','f = (x <> y)']);
});

test('only a test of a Variant can be Null',()=>{
  const x=v('x','Long'), w=v('w','Variant'), sure=binary('=',x,x), open={...binary('=',w,x),any:true};
  for (const n of [w,open,binary('And',open,sure),binary('Or',sure,open),binary('Xor',open,sure),binary('Eqv',sure,open),binary('Imp',open,sure),not(open),{k:'wrap',e:open},{k:'paren',e:open},convert('Boolean',w),binary('+',w,x)]) assert.equal(nullable(n),true,show(n));
  for (const n of [x,sure,binary('And',sure,sure),binary('+',x,x),not(sure),{k:'paren',e:sure},convert('Boolean',x),lit('1','Integer',1)]) assert.equal(nullable(n),false,show(n));
});

// --- calls and members ---------------------------------------------------

const gap={k:'missing'}, inside={k:'wrap',e:a,with:true}, form={k:'implicit'};
test('arguments that were left out keep their comma, except at the end',()=>{
  table([[[],'F'],[[a],'F(a)'],[[a,b],'F(a, b)'],[[a,gap,b],'F(a, , b)'],[[gap,b],'F(, b)'],[[a,gap,gap],'F(a)'],[[gap,gap],'F'],[[{k:'named',name:'After',e:b}],'F(After:=b)'],[[a,{k:'named',name:'x',e:binary('+',a,b)}],'F(a, x:=a + b)']],list=>show(call('F',list)));
  table([[[],'F'],[[a],'F a'],[[a,gap,b],'F a, , b'],[[a,gap],'F a']],list=>statement(call('F',list)));
  assert.deepEqual([show(call('F',[],'',{parens:true})),statement(call('F',[],'',{parens:true})),show(call('F',[{k:'array',items:[a,b]}]))],['F()','F','F(a, b)']);
});

test('a member stands behind its object, behind a dot in With, or alone',()=>{
  const field=(base,more)=>({k:'field',base,name:'Tag',...more});
  table([[field(a),'a.Tag'],[field(form),'Tag'],[field(inside),'.Tag'],[field(field(a)),'a.Tag.Tag'],[field({k:'wrap',e:a}),'a.Tag'],[field(binary('+',a,b)),'(a + b).Tag'],[field(a,{whole:()=>true}),'a'],[field(a,{whole:()=>false}),'a.Tag'],
    [call('Go',[b],'',{obj:a}),'a.Go(b)'],[call('Go',[],'',{obj:form}),'Go'],[call('Go',[b],'',{obj:inside}),'.Go(b)'],[call('Go',[],'',{obj:binary('&',a,b)}),'(a & b).Go'],[{k:'index',base:a,args:[b,c]},'a(b, c)'],
    [{k:'new',name:'Class1'},'New Class1'],[{k:'named',name:'Key',e:a},'Key:=a'],[{k:'paren',e:a},'(a)'],[gap,''],[form,''],[{k:'unknown'},'?'],[undefined,'?'],
    [{k:'raw',list:[a,b,c,a,b]},'(a, b)-(c, a), b, BF']],show);
  table([[call('Go',[b],'',{obj:a}),'a.Go b'],[{k:'wrap',e:call('Go',[],'',{obj:form})},'Go'],[convert('Long',call('Go',[a],'String')),'Go a'],[a,null],[binary('+',a,b),null]],statement);
});

test('ByVal is written unless the slot holds an address already',()=>{
  const slot=(off,byRef,param)=>({k:'byval',e:{...v('p'),off,v:{name:'p',byRef,param,type:()=>'Long'}}});
  table([[slot(12,true),'p'],[slot(12,false,{byRef:true}),'p'],[slot(12,false,{byRef:false}),'ByVal p'],[slot(12,false),'ByVal p'],[slot(-12,true),'ByVal p'],[{k:'byval',e:lit('5','Long',5)},'ByVal 5']],show);
});

test('calls and gaps are found wherever they stand in a tree',()=>{
  const go=call('Go'), quiet=call('Len',[a],'Long',{pure:true});
  for (const wrap of [n=>binary('+',n,a),n=>binary('+',a,n),n=>not(n),n=>unary('-',n),n=>({k:'field',base:n,name:'x'}),n=>call('F',[],'',{obj:n,pure:true}),n=>call('F',[a,n],'',{pure:true}),n=>({k:'array',items:[a,n]}),n=>n]) {
    assert.deepEqual([hasCall(wrap(go)),hasCall(wrap(quiet)),hasCall(wrap(hole())),hasHole(wrap(hole())),hasHole(wrap(a))],[true,false,false,true,false]);
  }
  assert.deepEqual([hasCall(null),hasHole(null),hasCall('x'),hasHole(undefined)],[false,false,false,false]);
});

test('a tree is too large above 10000 parts or 1200 levels',()=>{
  const wide=n=>call('F',Array.from({length:n},()=>lit('1','Integer',1))), deep=n=>{ let e=lit('1','Integer',1);for (let i=1;i<n;i++) e=not(e);return e; };
  assert.deepEqual([wide(9999),wide(10000),deep(1200),deep(1201)].map(tooLarge),[false,true,false,true]);
  // A part that is used twice is printed twice.
  const double=n=>{ let e=lit('1','Integer',1);for (let i=0;i<n;i++) e={k:'bin',op:'+',a:e,b:e,t:'Long'};return e; };
  assert.deepEqual([double(12),double(13)].map(tooLarge),[false,true]);
  // A list grows after it was measured.
  const list={k:'array',items:[a]};
  assert.equal(tooLarge(list),false);
  for (let i=0;i<10000;i++) list.items.push(lit('1','Integer',1));
  assert.equal(tooLarge(list),true);
});

test('printing collects the doubts about what it prints',()=>{
  doubts.clear();show(binary('+',a,b));assert.deepEqual([...doubts],[]);
  show(binary('+',{...call('F'),doubt:'dispatch'},{k:'var',v:{name:'x',doubt:'unproven-line',type:()=>''}}));
  assert.deepEqual([...doubts].sort(),['dispatch','unproven-line']);doubts.clear();
});

test('a sign, Not or function that narrows its operand is marked as unproven',()=>{
  const x=t=>v('x',t), say=n=>{ doubts.clear();return [show(n),...doubts]; };
  assert.deepEqual([say(unary('-',x('Long'),'Integer')),say(call('Abs',[x('Long')],'Integer',{pure:true,calc:'Integer'})),say(not(x('Integer'),'Byte'))],
    [['-CInt(x)','unproven-line'],['Abs(CInt(x))','unproven-line'],['Not CByte(x)','unproven-line']]);
  assert.deepEqual([say(unary('-',x('Integer'),'Long')),say(unary('-',x('Integer'),'Integer'))],[['-CLng(x)'],['-x']]);
});

test('a hexadecimal constant of four digits is an Integer, one of five a Long',()=>{
  // The sum has the type of the instruction as it stands, so no conversion is printed.
  const sum=(text,n,t)=>show(binary('+',v('i','Integer'),lit(text,t,n),'',t));
  assert.equal(sum('-32768',-32768,'Integer'),'i + &H8000');
  assert.equal(sum('&H8000',-32768,'Integer'),'i + &H8000');
  assert.equal(sum('&H10000',65536,'Long'),'i + &H10000');
});

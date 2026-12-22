// Reads the recovered text of one operation back with the rules of VB6 and
// compares the type it calculates in with the type of the instruction.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,tables,columns} from './support/pcode.mjs';

const names=new Set(tables.flat().filter(r=>r && r[columns.indexOf('size')]).map(r=>r[columns.indexOf('mnemonic')]));
const bytes=(n,write)=>{ const b=Buffer.alloc(n);write(b);return b; };
const R8=x=>{ const b=bytes(8,b=>b.writeDoubleLE(x));return [b.readInt32LE(0),b.readInt32LE(4)]; };
const R4=x=>bytes(4,b=>b.writeFloatLE(x)).readInt32LE();
const Cy=x=>{ const b=bytes(8,b=>b.writeBigInt64LE(BigInt(Math.round(x*10000))));return [b.readInt32LE(0),b.readInt32LE(4)]; };

// --- a small reader of VB6 expressions: [type] of every operation -----------
const level={'^':13,'*':11,'/':11,'\\':10,Mod:9,'+':8,'-':8,'&':7,'=':6,'<>':6,'<':6,'>':6,'<=':6,'>=':6,Like:6,And:4,Or:3,Xor:2,Eqv:1,Imp:0};
const casts={CByte:'Byte',CInt:'Integer',CLng:'Long',CSng:'Single',CDbl:'Double',CCur:'Currency',CDate:'Date',CVar:'Variant',CStr:'String',CBool:'Boolean'};
const whole=['Byte','Boolean','Integer'];
export function calculated(op,a,b) {
  const has=(...t)=>t.includes(a)||t.includes(b);
  if (op==='&') return 'String';
  if (has('Variant')) return 'Variant';
  if (op==='^') return 'Double';
  if (level[op]===6 && a===b) return a;
  if (level[op]<5 || op==='\\' || op==='Mod') return a==='Byte'&&b==='Byte'?'Byte':a==='Boolean'&&b==='Boolean'&&level[op]<5?'Boolean':whole.includes(a)&&whole.includes(b)?'Integer':'Long';
  if (op==='+' && a==='String' && b==='String') return 'String';
  if (op==='/') return has('Single') && !has('Long','Double','Currency','Date','String') ? 'Single' : 'Double';
  if (has('Date')) return op==='*' || op==='-' && a===b ? 'Double' : 'Date';
  if (has('Currency')) return has('Single','Double','String') && (op==='*' || level[op]===6) ? op==='*'?'Double':'Mixed' : 'Currency';
  if (has('Double','String')) return 'Double';
  if (has('Single')) return has('Long') ? 'Double' : 'Single';
  return has('Long') ? 'Long' : a==='Byte' && b==='Byte' ? 'Byte' : 'Integer';
}
function constant(x) {
  const mark={'&':'Long','!':'Single','#':'Double','@':'Currency'}[x.at(-1)];
  if (/^&H/.test(x)) return mark || parseInt(x.slice(2),16)>0xFFFF ? 'Long' : 'Integer';
  if (mark) return mark;
  return /[.E]/.test(x) || +x>2147483647 ? 'Double' : +x>32767 ? 'Long' : 'Integer';
}
// Returns the tree as {t,op,a,b} with the type VB6 gives every part.
export function parse(text,types) {
  const tokens=text.match(/"(?:[^"]|"")*"|#\d+\/\d+\/\d+[^#]*#|&H[0-9A-F]+&?|(?:\d+(?:\.\d+)?|\.\d+)(?:E[+-]\d+)?[&!#@]?(?![\w.])|[A-Za-z_]\w*|<>|<=|>=|[-+*\/\\^=<>&(),]/g)||[];
  let at=0;
  function primary() {
    const x=tokens[at++];
    if (x==='(') { const e=expression(0);assert.equal(tokens[at++],')',text);return e; }
    if (x==='-') { const e=expression(12);return {t:whole.includes(e.t)?'Integer':e.t==='String'?'Double':e.t,op:'neg',a:e}; }
    if (x==='Not') { const e=expression(5);return {t:['Byte','Boolean','Integer','Variant'].includes(e.t)?e.t:'Long',op:'not',a:e}; }
    if (/^"/.test(x)) return {t:'String'};
    if (/^#/.test(x)) return {t:'Date'};
    if (/^[\d.&]/.test(x)) return {t:constant(x)};
    if (x==='True' || x==='False') return {t:'Boolean'};
    if (tokens[at]==='(') { at++;const e=expression(0);assert.equal(tokens[at++],')',text);return casts[x] ? {t:casts[x],op:x,a:e} : {t:/^(?:Abs|Int|Fix)$/.test(x)?whole.includes(e.t)&&e.t!=='Byte'?'Integer':e.t:assert.fail(x),op:x,a:e}; }
    assert.ok(types[x],'No type for '+x+' in '+text);
    return {t:types[x]};
  }
  function expression(min) {
    let a=primary();
    while (level[tokens[at]]!==undefined && level[tokens[at]]>=min) {
      const op=tokens[at++], b=expression(level[op]+1), calc=calculated(op,a.t,b.t);
      a={op,a,b,calc,t:level[op]===6?calc==='Variant'?'Variant':'Boolean':calc};
    }
    return a;
  }
  const e=expression(0);
  assert.equal(at,tokens.length,'Not read to the end: '+text);
  return e;
}

test('the reader follows the rules of VB6',()=>{
  const types={i:'Integer',l:'Long',s:'Single',d:'Double',c:'Currency',b:'Byte',v:'Variant',t:'Date'};
  for (const [x,t] of [['i * 100','Integer'],['i * 100#','Double'],['i * 2!','Single'],['l * 2!','Double'],['i * 40000','Long'],['i + -32768','Long'],['i + &H8000','Integer'],['i + &H8000&','Long'],['b + b','Byte'],['b + 1','Integer'],
    ['c + d','Currency'],['c * d','Double'],['c * 2','Currency'],['t + 1','Date'],['t - t','Double'],['i / 2','Double'],['s / 2','Single'],['i ^ 2','Double'],['d \\ 2','Long'],['v + 1','Variant'],['i + 0.5','Double'],['i * 2 + 1.5','Double'],['-2 ^ 2','Double'],['i * 3000000000','Double']])
    assert.equal(parse(x,types).t,t,x);
});

// --- all instructions, operand types and constants ------------------------
// A variable of each type, how the compiler loads it and how it converts it.
const A=-0x88, B=-0x90, D=-0x98, T=-0xA0, W=-0xC0, X=-0xD0, V=-0xB0;
const place={Byte:'UI1',Integer:'I2',Boolean:'I2',Long:'I4',Single:'R4',Double:'R8',Currency:'Cy',Date:'Date',Variant:'Var',String:'Str'};
const load=(t,off)=>({Byte:['FLdUI1',off],Integer:['FLdI2',off],Boolean:['FLdI2',off],Long:['ILdRf',off],Single:['FLdFPR4',off],Double:['FLdFPR8',off],Date:['FLdFPR8',off],Currency:['FLdR8',off],Variant:['FLdRfVar',off],String:['ILdRf',off]}[t]);
// The declared types come from the signature, so nothing here depends on a guess.
const sizes={Byte:1,Integer:1,Boolean:1,Long:1,Single:1,Double:2,Date:2,Currency:2,Variant:4,String:1};
// Conversion to the type of the calculation. The table names some of them after
// another handler that does the same.
const convert={
  Byte:{Byte:[],Integer:['CUI1I2'],Boolean:['CUI1Bool'],Long:['CUI1I4'],Single:['CUI1R4'],Double:['CUI1R4'],Currency:['CUI1Cy'],Variant:['CUI1Var'],String:['CUI1Str']},
  Integer:{Byte:['CI2UI1'],Integer:[],Boolean:[],Long:['CI2I4'],Single:['CI2R8'],Double:['CI2R8'],Date:['CI2R8'],Currency:['CI2Cy'],Variant:['CI2Var'],String:['CI2Str']},
  Long:{Byte:['CI4UI1'],Integer:['CI4UI1'],Boolean:['CI4UI1'],Long:[],Single:['CI4R8'],Double:['CI4R8'],Date:['CI4R8'],Currency:['CI4Cy'],Variant:['CI4Var'],String:['CI4Str']},
  Double:{Byte:['CR8I2'],Integer:['CR8I2'],Boolean:['CR8I2'],Long:['CR8I4'],Single:[],Double:[],Date:[],Currency:['CR8Cy'],Variant:['CR4Var'],String:['CR8Str']},
  Currency:{Byte:['CCyI2'],Integer:['CCyI2'],Boolean:['CCyI2'],Long:['CCyI4'],Single:['CCyR4'],Double:['CCyR4'],Date:['CCyR4'],Currency:[],Variant:['CCyVar'],String:['CCyStr']},
};
const inVariant=(t,slot)=>({Byte:['CVarUI1',slot],Integer:['CVarI2',slot],Boolean:['CVarBoolI2',slot],Long:['CVarI4',slot],Single:['CVarR4',slot],Double:['CVarR8',slot],Date:['CVarDate',slot],Currency:['CVarCy',slot],String:['CVarStr',slot]}[t]);
const types=Object.keys(place), numbers=[0,1,2,-1,100,32767,-32768,32768,40000,70000,-2147483648,0.5,0.1,1e30];
const short=x=>Number.isInteger(x) && x>=-32768 && x<=32767, long=x=>Number.isInteger(x) && Math.abs(x)<=2147483648 && x<2147483648, money=x=>Math.abs(x)<1e14 && Number.isInteger(x*10000);
// Every constant that can stand in a calculation of this type: [its own type, instructions].
const constants=calc=>numbers.flatMap(x=>({
  Byte:x>=0&&x<=255&&short(x)?[['LitI2_Byte',x]]:[],
  Integer:short(x)?[['LitI2',x]]:[],
  Long:long(x)?[['LitI4',x]]:[],
  Double:[...short(x)?[['LitI2FP',x]]:[],['LitR8FP',...R8(x)],...Math.fround(x)===x||x===0.1||x===1e30?[['LitR4FP',R4(x)]]:[]],
  Currency:money(x)?[['LitCy',...Cy(x)]]:[],
  Variant:[...short(x)?[['LitVarI2',X,x]]:[],...long(x)?[['LitVarI4',X,x]]:[],['LitVarR8',X,...R8(x)]],
}[calc]).filter(([mn])=>names.has(mn)).map(l=>[l])
  // A constant that is converted when the program runs.
  .concat(calc==='Double'&&short(x)?[[['LitI2',x],['CR8I2']]]:[],calc==='Double'&&long(x)?[[['LitI4',x],['CR8I4']]]:[],calc==='Currency'&&short(x)?[[['LitI2',x],['CCyI2']]]:[],calc==='Currency'?[[['LitR8FP',...R8(x)],['CCyR4']]]:[]));
const signs={Add:'+',Sub:'-',Mul:'*',Div:'/',IDv:'\\',Mod:'Mod',Pwr:'^',Eqv:'Eqv',Imp:'Imp',Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>='};
const kinds={UI1:['Byte','Byte'],I2:['Integer','Integer'],I4:['Long','Long'],R4:['Double','Double'],R8:['Double','Double'],R8R8:['Double','Double'],R8I2:['Double','Integer'],Cy:['Currency','Currency'],CyI2:['Currency','Integer'],CyR8:['Currency','Double'],Var:['Variant','Variant'],VarBool:['Variant','Variant']};
const instructions=[...names].map(n=>[n,/^(Add|Sub|Mul|Div|IDv|Mod|Pwr|Eqv|Imp|Eq|Ne|Lt|Le|Gt|Ge)(UI1|I2|I4|R8R8|R8I2|R8|R4|CyI2|CyR8|Cy|VarBool|Var)$/.exec(n)]).filter(([,m])=>m).map(([n,m])=>({name:n,sign:signs[m[1]],kind:m[2]}));

// One operand: its instructions, its declared type and the slot of the parameter.
function operands(calc) {
  const variables=types.filter(t=>calc==='Variant' || convert[calc][t]).map(t=>({t,code:off=>calc==='Variant' ? t==='Variant'?[load(t,off)]:[load(t,off),inVariant(t,off===P[0]?W:X)] : [load(t,off),...convert[calc][t].map(c=>[c])]}));
  return {variables,constants:constants(calc).map(code=>({code:()=>code}))};
}
const P=[0xC,0x1C];
const exact=/^(?:Byte|Boolean|Integer|Long)$/, real=/^(?:Single|Double|Date)$/;
// Whether an operation read from the text gives what the instruction gives.
function same(e,{sign,kind}) {
  const calc=kinds[kind][0], a=e.a.t, b=e.b.t;
  if (level[sign]!==6) return sign==='Eqv'||sign==='Imp' ? calc==='Variant'||(e.calc==='Byte')===(kind==='UI1') : calc==='Double' ? real.test(e.calc) : e.calc===calc;
  if (calc==='Variant') return a==='Variant'||b==='Variant'||exact.test(a)&&exact.test(b)||a===b;
  if (exact.test(a) && exact.test(b)) return true;
  if (kind==='CyR8') return e.calc==='Mixed' || (a==='Currency'&&exact.test(b)) || (b==='Currency'&&exact.test(a)) || a==='Currency'&&b==='Currency';
  if (calc==='Currency') return e.calc==='Currency' || e.calc==='Mixed';
  return (exact.test(a)||real.test(a)) && (exact.test(b)||real.test(b));
}
const store=(kind,compare)=>compare&&kind!=='Var' ? [['FStI2',-0x86]] : {UI1:[['FStUI1',-0x86]],I2:[['FStI2',-0x86]],I4:[['FStR4',A]],R4:[['FStFPR8',D]],R8:[['FStFPR8',D]],R8R8:[['FStFPR8',D]],R8I2:[['FStFPR8',D]],Cy:[['FStR8',D]],CyI2:[['FStR8',D]],Var:[['FStVar',V]]}[kind];
const param=(o,name,offset)=>({name,type:o.t||'Long',byRef:false,offset});
// One procedure holds the same two operands for all instructions of a kind.
function check(ops,x,y,failures) {
  const list=ops.flatMap(op=>[...x.code(P[0]),...y.code(P[1]),op.kind==='Var'?[op.name,T]:[op.name],...store(op.kind,level[op.sign]===6)]);
  const {doc}=read([...list,['ExitProc']],{argBytes:0x24,signature:{kind:'Sub',scope:'Public',basis:'record',params:[param(x,'p',P[0]),param(y,'q',P[1])],returns:''}});
  const lines=doc.lines.filter(l=>l.text.startsWith('var_'));
  assert.equal(lines.length,ops.length,ops[0].name+' '+JSON.stringify(list));
  ops.forEach((op,i)=>{
    const right=lines[i].text.slice(lines[i].text.indexOf(' = ')+3);
    if (lines[i].issues?.includes('unproven-line')) return;
    let e=parse(right,{p:x.t,q:y.t,arg_C:x.t,arg_1C:y.t});
    while (casts[e.op]) e=e.a;
    if (e.op!==op.sign || !same(e,op)) failures.push(`${op.name} ${x.t||'constant'} ${y.t||'constant'}: ${right} calculates in ${e.calc}`);
  });
  return ops.length;
}
test('every operation is written in the type its instruction calculates in',()=>{
  assert.ok(instructions.length>70,String(instructions.length));
  const failures=[];
  let cases=0;
  for (const kind of Object.keys(kinds)) {
    const ops=instructions.filter(op=>op.kind===kind);
    if (!ops.length) continue;
    const [left,right]=kinds[kind].map(operands);
    for (const x of left.variables) for (const y of [...right.variables,...right.constants]) cases+=check(ops,x,y,failures);
    for (const y of right.variables) for (const x of left.constants) cases+=check(ops,x,y,failures);
  }
  assert.ok(cases>40000,String(cases));
  assert.deepEqual([...new Set(failures)].slice(0,60),[],failures.length+' of '+cases);
});

// A recovered condition runs the branch that the jump on it takes, also for Null.
// One small machine runs the instructions, another one the text, and both must
// store the same numbers in the same order or fail at the same place.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,columns,tables} from './support/pcode.mjs';

const values=[true,false,0,1,2,-1,undefined,null];   // undefined is Empty, null is Null
const A=-0x88, B=-0x8C, F=-0x92, D=-0x98, E=-0x9C, V=-0xB0, W=-0xC0, S=-0xD0, P=0xC, last=8;
const slot=n=>n<0?'var_'+(-n).toString(16).toUpperCase():'arg_'+n.toString(16).toUpperCase();
const fail=()=>{ throw Object.assign(Error('Invalid use of Null'),{vb:94}); };

// --- values: Null goes through every operator but Is, And with False and Or with True
const num=x=>x===true?-1:x===false||x===undefined?0:typeof x==='string'?+x:x;
const both=f=>(a,b)=>a===null||b===null?null:f(num(a),num(b));
const like=(a,b)=>a===null||b===null?null:new RegExp('^'+b.replace('*','.*')+'$').test(a===undefined?'':a===true?'True':a===false?'False':String(a));
const not=a=>a===null?null:typeof a==='boolean'?!a:~num(a);
const bits=f=>(a,b)=>{
  if (a!==null && b!==null) { const r=f(num(a),num(b));return typeof a==='boolean' && typeof b==='boolean' ? r!==0 : r; }
  // A bit of Null can be 0 or 1. Only a result that is the same for both is known.
  const all=x=>x===null?[0,-1]:[num(x)], seen=new Set(all(a).flatMap(x=>all(b).map(y=>f(x,y))));
  return seen.size===1 ? [...seen][0] : null;
};
const operator={'=':both((a,b)=>a===b),'<>':both((a,b)=>a!==b),'<':both((a,b)=>a<b),'<=':both((a,b)=>a<=b),'>':both((a,b)=>a>b),'>=':both((a,b)=>a>=b),
  Like:like,Is:(a,b)=>a===b,And:bits((a,b)=>a&b),Or:bits((a,b)=>a|b),Xor:bits((a,b)=>a^b),Eqv:bits((a,b)=>~(a^b)),Imp:bits((a,b)=>~a|b)};
const holds=x=>x!==null && num(x)!==0;
const compares={Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>=',Like:'Like'};

// --- (a) the instructions
function run(list, world, strings) {
  const at=new Map(), out=[], stack=[], kept=new Map(), pop=()=>stack.pop();
  list.forEach((x,i)=>{ if (typeof x==='string') at.set(x,i); });
  const value=name=>kept.has(name)?kept.get(name):world(name,out.length);
  try {
    for (let i=0,steps=0;i<list.length && out.length<last && steps<900;i++,steps++) {
      if (typeof list[i]==='string') continue;
      const [mn,a,b]=list[i];
      let m, x, y;
      if (/^(?:FLdRfVar|ILdRf|FLdI2)$/.test(mn)) stack.push(mn==='FLdI2'?num(value(slot(a))):value(slot(a)));
      else if (mn==='FLdPr' || /^FFree/.test(mn)) ;
      else if (mn==='LateMemLdVar') stack.push(value(slot(A)+'.'+strings[b]));
      else if (mn==='Ary1LdRfVar') { pop();stack.push(value(slot(E)+'('+pop()+')')); }
      else if (/^Lit(?:I2|I4)$/.test(mn)) stack.push(a);
      else if (mn==='LitVarI2') stack.push(b);
      else if (mn==='LitVarStr') stack.push(strings[b]);
      else if (mn==='LitNothing') stack.push('Nothing');
      else if (mn==='FStVarCopy') kept.set(slot(a),pop());
      else if (mn==='FStR4') out.push(slot(a)+' = '+pop());
      else if (mn==='FnAbsVar') { x=pop();stack.push(x===null?null:Math.abs(num(x))); }
      else if (mn==='CVarBoolI2') stack.push(pop()!==0);
      else if (mn==='CBoolVarNull') stack.push(holds(pop())?-1:0);
      else if (mn==='CBoolVar') { x=pop();stack.push(x===null?fail():holds(x)?-1:0); }
      else if (/^CI[24]Var$/.test(mn)) { x=pop();stack.push(x===null?fail():num(x)); }
      else if (/^Not(?:I4|Var)$/.test(mn)) stack.push(not(pop()));
      else if (mn==='BetweenVar') { y=pop();x=pop();const v=pop();stack.push(holds(operator['>='](v,x)) && holds(operator['<='](v,y))?-1:0); }
      else if ((m=mn.match(/^(And|Or|Xor|Eqv|Imp)(?:I[24]|Var)$/))) { y=pop();x=pop();stack.push(operator[m[1]](x,y)); }
      else if ((m=mn.match(/^(Eq|Ne|Lt|Le|Gt|Ge|Like)(I[24]|VarBool|Var)$/))) { y=pop();x=pop();const r=operator[compares[m[1]]](x,y);stack.push(m[2]==='Var'?r:holds(r)?-1:0); }
      else if (mn==='ObjIs') { y=pop();x=pop();stack.push(x===y?-1:0); }
      else if ((m=mn.match(/^Branch(T|F)(?:Var|VarFree)?$/))) { if (holds(pop())===(m[1]==='T')) i=at.get(a); }
      else if (mn==='Branch') i=at.get(a);
      else throw Error('No rule for '+mn);
    }
  } catch (e) { if (!e.vb) throw e;out.push('error '+e.vb); }
  return out;
}

// --- (b) the text
const loosest=[['Imp'],['Eqv'],['Xor'],['Or'],['And'],['Not'],['=','<>','<','<=','>','>=','Like','Is']];
function parse(text) {
  const t=text.match(/"[^"]*"|[A-Za-z]\w*(?:\.\w+)*|-?\d+|<=|>=|<>|[=<>(),]/g);
  let i=0;
  const level=n=>{
    if (n===loosest.length) return primary();
    if (n===5) { if (t[i]!=='Not') return level(6);i++;const e=level(5);return w=>not(e(w)); }
    let a=level(n+1);
    while (loosest[n].includes(t[i])) { const f=operator[t[i++]], l=a, r=level(n===6?7:n+1);a=w=>f(l(w),r(w)); }
    return a;
  };
  const primary=()=>{
    const x=t[i++];
    if (x==='(') { const e=level(0);assert.equal(t[i++],')',text);return e; }
    if (/^-?\d/.test(x)) return ()=>+x;
    if (x[0]==='"') return ()=>x.slice(1,-1);
    if (x==='True' || x==='False') return ()=>x==='True';
    if (x==='Nothing') return ()=>x;
    if (t[i]!=='(') return w=>w(x);
    i++;const e=level(0);assert.equal(t[i++],')',text);
    if (x==='CBool') return w=>{ const v=e(w);return v===null?fail():holds(v); };
    if (x==='Abs') return w=>{ const v=e(w);return v===null?null:Math.abs(num(v)); };
    return w=>w(x+'('+e(w)+')');
  };
  const e=level(0);
  assert.equal(i,t.length,'Not read: '+text);
  return e;
}
function compile(lines) {
  const code=[], labels=new Map(), open=[], place=l=>{ l.at=code.length; };
  const label=name=>labels.get(name)??labels.set(name,{}).get(name), inner=op=>open.findLast(b=>b.op===op);
  const jump=to=>code.push({to}), test=(e,to,when)=>code.push({e,to,when});
  // An If or a While takes Null as False. An Until does so too, and goes on.
  for (const line of lines) {
    const s=line.trim();
    let m;
    if ((m=s.match(/^(\w+):$/))) place(label(m[1]));
    else if ((m=s.match(/^(If|ElseIf) (.+) Then$/))) {
      if (m[1]==='ElseIf') { jump(open.at(-1).end);place(open.at(-1).next); } else open.push({op:'If',end:{}});
      test(parse(m[2]),open.at(-1).next={},false);
    }
    else if ((m=s.match(/^If (.+) Then (?:GoTo (\w+)|Exit (Do|Sub))$/))) test(parse(m[1]),m[2]?label(m[2]):m[3]==='Do'?inner('Do').exit:null,true);
    else if (s==='Else') { const b=open.at(-1);jump(b.end);place(b.next);b.next=null; }
    else if (s==='End If') { const b=open.pop();if (b.next) place(b.next);place(b.end); }
    else if ((m=s.match(/^Do(?: (While|Until) (.+))?$/))) { const b={op:'Do',top:{},exit:{}};open.push(b);place(b.top);if (m[1]) test(parse(m[2]),b.exit,m[1]==='Until'); }
    else if ((m=s.match(/^Loop(?: (While|Until) (.+))?$/))) { const b=open.pop();if (m[1]) test(parse(m[2]),b.top,m[1]==='While'); else jump(b.top);place(b.exit); }
    else if ((m=s.match(/^GoTo (\w+)$/))) jump(label(m[1]));
    else if (s==='Exit Do') jump(inner('Do').exit);
    else if (s==='Exit Sub') jump(null);
    else if ((m=s.match(/^Select Case (.+)$/))) { open.push({op:'Select',end:{},next:null});code.push({pick:parse(m[1])}); }
    else if ((m=s.match(/^Case (.+)$/))) {
      const b=open.at(-1);
      if (b.next) { jump(b.end);place(b.next); }
      b.next={};
      if (m[1]!=='Else') code.push({cases:m[1].split(', ').map(c=>c.match(/^(-?\d+) To (-?\d+)$/)?.slice(1).map(Number)??(c.match(/^Is (\S+) (-?\d+)$/)?.slice(1)??['=',c])),to:b.next});
    }
    else if (s==='End Select') { const b=open.pop();if (b.next) place(b.next);place(b.end); }
    else if ((m=s.match(/^(\w+) = (-?\d+|var_\w+)$/))) code.push({set:m[1],e:parse(m[2])});
    else throw Error('No rule for '+s);
  }
  assert.equal(open.length,0);
  return code;
}
function follow(code, world) {
  const out=[], kept=new Map(), value=name=>kept.has(name)?kept.get(name):world(name,out.length);
  let chosen;
  try {
    for (let i=0,steps=0;i<code.length && out.length<last && steps<900;steps++) {
      const c=code[i++];
      if (c.set) { const v=c.e(value);if (c.set===slot(B)||c.set===slot(D)) out.push(c.set+' = '+v); else kept.set(c.set,v); }
      else if (c.pick) chosen=c.pick(value);
      else if (c.cases) { if (!c.cases.some(([a,b])=>holds(typeof a==='number'?operator.And(operator['>='](chosen,a),operator['<='](chosen,b)):operator[a](chosen,+b)))) i=c.to.at; }
      else if (!c.e || holds(c.e(value))===c.when) i=c.to?c.to.at:code.length;
    }
  } catch (e) { if (!e.vb) throw e;out.push('error '+e.vb); }
  return out;
}

// --- the conditions. A Variant ends in one of the jumps on a Variant.
let free;
const temp=()=>free-=0x10, one=n=>[['LitVarI2',temp(),n]], star=()=>[['LitVarStr',temp(),1]];
const strings=['Enabled','1*'];
const leaf={
  local:()=>[['FLdRfVar',V]], other:()=>[['FLdRfVar',W]], parameter:()=>[['ILdRf',P]], member:()=>[['FLdPr',A],['LateMemLdVar',temp(),0]],
  element:()=>[['LitI4',1],['ILdRf',E],['Ary1LdRfVar']], call:()=>[['FLdRfVar',V],['FnAbsVar',temp()]],
};
const compare=(x,op,bool,n=1)=>[...x(),...(op==='Like'?star():one(n)),bool?[op+'VarBool']:[op+'Var',temp()]];
const flag=()=>[['FLdI2',F],['CVarBoolI2',temp()]], over=(x,op,y)=>()=>[...x(),...y(),[op+'Var',temp()]], turn=x=>()=>[...x(),['NotVar',temp()]];
const variants={...leaf};
for (const [name,x] of Object.entries(leaf)) {
  variants['not '+name]=turn(x);
  for (const op of name==='local'?Object.keys(compares):['Eq','Gt','Like']) { variants[`${name} ${op}`]=()=>compare(x,op);variants[`not ${name} ${op}`]=turn(()=>compare(x,op)); }
}
for (const op of ['And','Or','Xor','Eqv','Imp']) for (const [k,x,y] of [['values',leaf.local,leaf.other],['tests',()=>compare(leaf.local,'Gt'),()=>compare(leaf.other,'Eq')],['a test and a Boolean',()=>compare(leaf.local,'Ge'),flag],['a Boolean and a value',flag,leaf.parameter]]) {
  variants[`${op} of ${k}`]=over(x,op,y);
  variants[`not ${op} of ${k}`]=turn(over(x,op,y));
  if (op==='And' || op==='Or') variants[`${op} of ${k} and Not`]=over(turn(x),op,over(y,'Or',turn(leaf.other)));
}
const number=n=>[['ILdRf',D],['LitI4',n]];
const numbers={};
for (const op of Object.keys(compares)) numbers[`${op} at once`]=()=>compare(leaf.local,op,true);
Object.assign(numbers,{
  between:()=>[...leaf.local(),...one(0),...one(1),['BetweenVar']],
  'a Boolean':()=>[['FLdI2',F]], 'a number':()=>[...number(1),['GtI4']], 'an object':()=>[['ILdRf',A],['LitNothing'],['ObjIs']],
  'not of a test':()=>[...compare(leaf.local,'Gt',true),['NotI4']], 'not of not of a test':()=>[...compare(leaf.member,'Eq',true),['NotI4'],['NotI4']],
  'not of a Variant':()=>[...leaf.local(),['CBoolVarNull'],['NotI4']], 'not of a strict Variant':()=>[...leaf.local(),['CBoolVar'],['NotI4']],
  'And of two tests':()=>[...compare(leaf.local,'Gt',true),...compare(leaf.other,'Eq',true),['AndI4']], 'Or of two tests':()=>[...compare(leaf.local,'Gt',true),...compare(leaf.other,'Eq',true),['OrI4']],
  'not of And':()=>[...compare(leaf.local,'Gt',true),...number(0),['LtI4'],['AndI4'],['NotI4']],
  'And of numbers':()=>[...number(0),['GtI4'],['FLdI2',F],['AndI4']], 'not of numbers':()=>[...number(0),['GtI4'],['FLdI2',F],['OrI4'],['NotI4']],
});
const ends={
  BranchVar:(t,to)=>[[`Branch${t}Var`,to]], BranchVarFree:(t,to)=>[[`Branch${t}VarFree`,to]],
  CBoolVarNull:(t,to)=>[['CBoolVarNull'],['Branch'+t,to]], CBoolVar:(t,to)=>[['CBoolVar'],['Branch'+t,to]], freed:(t,to)=>[['CBoolVarNull'],['FFree1Var',S],['Branch'+t,to]], strict:(t,to)=>[['CBoolVar'],['FFree1Var',S],['Branch'+t,to]],
};
const tests=[...Object.entries(variants).flatMap(([name,x])=>Object.entries(ends).map(([end,f])=>({name:name+' by '+end,jump:(t,to)=>[...x(),...f(t,to)]}))),
  ...Object.entries(numbers).map(([name,x])=>({name,jump:(t,to)=>[...x(),['Branch'+t,to]]}))];

// --- the shapes. T and F say which value jumps.
const set=(n,to=B)=>[['LitI4',n],['FStR4',to]], go=to=>['Branch',to], after=set(9,D);
const single={
  'If':(c,t)=>[...c(t,'end'),...set(1),'end',...after],
  'If with Else':(c,t)=>[...c(t,'else'),...set(1),go('end'),'else',...set(2),'end',...after],
  'loop tested first':(c,t)=>['top',...c(t,'out'),...set(1),go('top'),'out',...after],
  'loop tested last':(c,t)=>['top',...set(1),...c(t,'top'),...after],
  'loop with an exit':(c,t)=>['top',...set(1),...c(t,'on'),go('out'),'on',...set(2),go('top'),'out',...after],
  'loop left by a jump':(c,t)=>['top',...set(1),...c(t,'out'),...set(2),go('top'),'out',...after],
};
const double={
  'ElseIf':(c,d,t,u)=>[...c(t,'two'),...set(1),go('end'),'two',...d(u,'three'),...set(2),go('end'),'three',...set(3),'end',...after],
  'ElseIf without Else':(c,d,t,u)=>[...c(t,'two'),...set(1),go('end'),'two',...d(u,'end'),...set(2),'end',...after],
  'loop with two exits':(c,d,t,u)=>['top',...c(t,'out'),...set(1),...d(u,'out'),...set(2),go('top'),'out',...after],
  'tested loop with an exit':(c,d,t,u)=>['top',...set(1),...c(t,'out'),...set(2),...d(u,'top'),'out',...after],
  'both by jumps':(c,d,t,u)=>[...c(t,'end'),...d(u,'end'),...set(1),'end',...after],
  'one of two by jumps':(c,d,t,u)=>[...c(t,'body'),...d(u,'end'),'body',...set(1),'end',...after],
  'loop in a loop':(c,d,t,u)=>['top',...set(1),'in',...c(t,'on'),...set(2),go('in'),'on',...d(u,'top'),...after],
};
const names=[slot(V),slot(W),slot(P),slot(A)+'.Enabled',slot(E)+'(1)'];
// What a variable holds changes with every number that was stored.
function* worlds() {
  for (const step of [0,3]) for (let i=0;i<values.length;i++) for (let j=0;j<values.length;j++) yield (name,n)=>{
    const k=names.indexOf(name);
    if (k>=0) return values[((k===1?j:i+(k>1?k:0))+n*step)%values.length];
    if (name===slot(F)) return (j+n*step)%2===1;
    if (name===slot(D)) return (j+n*step)%3;
    if (name===slot(E)) return 'an array';
    if (name===slot(A)) return (i+n*step)%2?'Nothing':'Something';
    throw Error('No value for '+name);
  };
}
function same(list, title) {
  free=-0x200;
  const code=list(), r=read([...code,['ExitProc']],{argBytes:8,strings}), text=r.text.map(l=>l.trim()), marked=r.issues.includes('unproven-line');
  if (marked) return {marked,text};
  assert.deepEqual(r.doc.errors??[],[],title);
  const program=compile(text);
  for (const world of worlds()) {
    const a=run(code,world,strings), b=follow(program,world);
    if (a.join()!==b.join()) assert.fail(title+'\n'+text.join('\n')+'\n'+names.map(n=>n+' is '+(world(n,0)===undefined?'Empty':world(n,0))).join(', ')+'\ninstructions: '+a.join('; ')+'\ntext: '+b.join('; '));
  }
  return {marked,text};
}

test('every jump on a value is one of the jumps tried here',()=>{
  const at=Object.fromEntries(columns.map((n,i)=>[n,i])), found=new Set(tables.flat().filter(r=>r && r[at.category]==='branch_cond').map(r=>r[at.mnemonic]));
  assert.deepEqual([...found].filter(n=>!/^(?:For|Next|OnGo)/.test(n)).sort(),['BranchF','BranchFVar','BranchFVarFree','BranchT','BranchTVar','BranchTVarFree']);
});

for (const [shape,make] of Object.entries(single)) test(shape+' runs the same way as its instructions',()=>{
  for (const c of tests) for (const t of ['T','F']) {
    const title=`${shape}, ${c.name}, Branch${t}`;
    assert.equal(same(()=>make(c.jump,t),title).marked,false,title);
  }
});

test('two conditions in one shape run the same way as their instructions',()=>{
  const some=['local by BranchVar','not parameter by BranchVarFree','element Gt by CBoolVarNull','Or of tests by freed','member by CBoolVar','Gt at once','a number'].map(n=>tests.find(c=>c.name===n));
  assert.ok(some.every(Boolean));
  for (const [shape,make] of Object.entries(double)) for (const c of some) for (const d of some) for (const [t,u] of ['TT','TF','FT','FF']) {
    const title=`${shape}, ${c.name} (${t}), ${d.name} (${u})`;
    assert.equal(same(()=>make(c.jump,d.jump,t,u),title).marked,false,title);
  }
});

test('Select Case on a Variant takes the same Case as its instructions',()=>{
  const is=(op,n)=>[['FLdRfVar',S],...one(n),[op+'VarBool']], span=(a,b)=>[['FLdRfVar',S],...one(a),...one(b),['BetweenVar']], copy=[['FLdRfVar',V],['FStVarCopy',S]];
  for (const op of ['Eq','Ne','Lt','Le','Gt','Ge']) {
    const title='Select Case with '+op;
    const {text}=same(()=>[...copy,...is(op,1),['BranchF','two'],...set(1),go('end'),'two',...is('Eq',2),['BranchT','body'],...span(-1,0),['BranchF','else'],'body',...set(2),go('end'),'else',...set(3),'end',...after],title);
    assert.deepEqual([text[0],text.filter(l=>/^Case/.test(l)).length],['Select Case var_B0',3],title);
    // Turned round this is no Case.
    same(()=>[...copy,...is(op,1),['BranchT','two'],...set(1),go('end'),'two',...set(2),'end',...after],title+', turned');
  }
});

// Compiled code does not mix these. Where an operator on numbers meets what was a
// Null, no plain condition is the same, and the line has to say so.
test('a condition that no text can say is marked',()=>{
  const test1=()=>compare(leaf.local,'Gt',true), strict=x=>[...x(),['CBoolVar']], loose=x=>[...x(),['CBoolVarNull']], b=[['FLdI2',F]];
  const mixed={
    'Xor of a test':()=>[...test1(),...b,['XorI4']], 'Eqv of a test':()=>[...test1(),...b,['EqvI4']], 'Imp of a test':()=>[...test1(),...b,['ImpI4']],
    'And with Not of a test':()=>[...test1(),['NotI4'],...b,['AndI4']], 'a test that is False':()=>[...test1(),['LitI2',0],['EqI2']],
    'And of strict Variants':()=>[...strict(leaf.local),...strict(leaf.other),['AndI4']], 'Or of loose Variants':()=>[...loose(leaf.local),...loose(leaf.other),['OrI4']],
    'a Variant made a number':()=>[...leaf.local(),['CI4Var'],...one(1).slice(1),['LitI4',1],['GtI4']], 'Variants by Var inside numbers':()=>[...leaf.local(),...leaf.other(),['AndVar',temp()],['CBoolVar'],...b,['AndI4']],
  };
  for (const [name,x] of Object.entries(mixed)) for (const t of ['T','F']) assert.equal(same(()=>single.If((v,to)=>[...x(),['Branch'+v,to]],t),name).marked,true,name);
});

test('the value of a jump on a Variant is noted as one',()=>{
  for (const x of [leaf.local,turn(leaf.local)]) { free=-0x200;assert.ok(read([...x(),['BranchTVar','end'],...set(1),'end',['ExitProc']]).decl.includes('Dim var_B0 As Variant')); }
  free=-0x200;
  assert.deepEqual(read([...leaf.parameter(),['BranchTVar','end'],...set(1),'end',['ExitProc']],{argBytes:8}).text,['If arg_C Then','Else','  var_8C = 1','End If']);
});

test('a conversion that rounds or fails stays in the condition',()=>{
  const first=(...list)=>read([...list,['BranchF','end'],...set(1),'end',['ExitProc']],{strings}).text[0];
  assert.equal(first(['FLdRfVar',V],['CBoolVar']),'If CBool(var_B0) Then');
  assert.equal(first(['FLdRfVar',V],['CI2Var']),'If CInt(var_B0) Then');
  assert.equal(first(['FLdFPR8',D],['CI4R8']),'If CLng(var_98) Then');
  assert.equal(first(['FLdUI1',F],['CI4UI1']),'If var_92 Then');
  assert.equal(first(['ILdRf',B],['CBoolI4']),'If var_8C Then');
});

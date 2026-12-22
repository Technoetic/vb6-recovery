// Runs the evaluation stack and the x87 stack of one P-Code procedure on
// expression trees and turns every store, call and jump into a statement item.
// The opcode table drives the moves; only opcodes with a meaning of their own
// have a case here. What has no case becomes a flagged comment.
import {operandText,slotName} from './pcode-decode.mjs';
import {vartype,Variable} from './pcode-frame.mjs';
import {tooLarge,binary,bare,call,cast,convert,currency,date,doubts,hasCall,hasHole,hole,kept,lit,negate,not,real,received,nullable,reads as written,show,statement,text,typed,typeOf,unary,unmarked,isNumber} from './pcode-expr.mjs';

const suffix={UI1:'Byte',I2:'Integer',I4:'Long',R4:'Single',R8:'Double',FPR4:'Single',FPR8:'Double',Cy:'Currency',Str:'String',Bool:'Boolean',Date:'Date',Var:'Variant'};
const operators={Add:'+',Sub:'-',Mul:'*',Div:'/',IDv:'\\',Mod:'Mod',Pwr:'^',And:'And',Or:'Or',Xor:'Xor',Eqv:'Eqv',Imp:'Imp',Concat:'&',Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>=',Like:'Like'};
// Arguments of one ParamArray. Damaged code can name any number.
const mostItems=1024;
const bytesOf={Byte:1,Integer:2,Boolean:2,Long:4,Single:4,String:4,Object:4,Double:8,Date:8,Currency:8,Variant:16};
const logic=/^(?:And|Or|Xor|Eqv|Imp)$/;
const binaries=/^(Add|Sub|Mul|Div|IDv|Mod|Pwr|And|Or|Xor|Eqv|Imp|Concat|Eq|Ne|Lt|Le|Gt|Ge|Like)(Text)?(UI1|I2|I4|R4|R8R8|R8I2|R8|CyI2|CyR8|Cy|Var|Str)(Bool)?$/;
const buffer=new DataView(new ArrayBuffer(8));
const single=v=>{buffer.setInt32(0,v,true);return buffer.getFloat32(0,true);};
const double=(a,b)=>{buffer.setInt32(0,a,true);buffer.setInt32(4,b,true);return buffer.getFloat64(0,true);};
const integer=(n,t)=>lit(String(n),t,n);
const nothing=()=>lit('Nothing','Object');
const isNothing=n=>n.k==='lit' && n.x==='Nothing';
const missing=()=>({k:'missing',t:'Variant'});
const zero=n=>n.k==='lit' && n.n===0;
// Arguments the compiler fills in when the source leaves them out.
const defaults={Format:[,,1,1],Format$:[,,1,1],DatePart:[,,1,1],DateDiff:[,,,1,1],Weekday:[,1],WeekdayName:[,0,0],InStrRev:[,,-1,0],Replace:[,,,1,-1,0],Split:[,,-1,0],Filter:[,,-1,0],StrConv:[,,0],MsgBox:[,0],Shell:[,2],FormatNumber:[,-1,-2,-2,-2],FormatCurrency:[,-1,-2,-2,-2],FormatPercent:[,-1,-2,-2,-2],FormatDateTime:[,0],Round:[,0],MonthName:[,0],DoEvents:[]};
// Where these take their compare mode.
const compared={InStrRev:3,Replace:5,Split:3,Filter:3};
export const textCompare=mn=>/^(?:Eq|Ne|Lt|Le|Gt|Ge|Like|Between)Text(?:Str|Var|VarBool)$/.test(mn);
export const binaryCompare=mn=>/^(?:Eq|Ne|Lt|Le|Gt|Ge|Like|Between)(?:Str|Var|VarBool)$/.test(mn);

// A plain copy joins places of one type. Only a Boolean goes into an Integer and
// a Date into a Double without a conversion.
function agree(same) {
  const special=/^(?:Boolean|Date|Currency)$/, plain=/^(?:Integer|Double|Currency)$/;
  const weight=v=>v.known?3:v.must.get(v.type())||0;
  for (let again=true, round=0;again && round<100;round++) {
    again=false;
    for (const [to,from] of same) {
      const a=to.type(), b=from.type(), wa=weight(to), wb=weight(from);
      if (wa && !from.known && special.test(a) && from.prove(a,wa)) again=true;
      if (wb>2 && !to.known && plain.test(b) && to.prove(b)) again=true;
      if (wb && !to.known && special.test(b) && to.prove(b,b==='Currency'?wb:1)) again=true;
    }
  }
}

export function evaluate(ctx) {
  const {insns,frame,api:calls,proc,owner,isObject,known,base:start}=ctx;
  const stack=[], fpu=[], items=[], calledAt=new Map(), temps=new Map(), vars=ctx.vars, withs=ctx.withs, open=[], reopened=new Map();
  const same=[];
  let pr=null, issues=[], pending=[], at=0, insn, guessed=false;

  // --- variables ---------------------------------------------------------
  function variable(off) {
    if (vars.has(off)) return vars.get(off);
    const v=new Variable(slotName(off),{off});
    const slot=frame.locals.get(off);
    if (slot) {
      v.known=slot.type==='enumerator'||slot.type==='record'?'':slot.type||'';
      if (slot.array) { v.array=slot;v.element=v.known;v.known=''; }
      if (slot.type==='record') v.record=true;
      v.loose=v.known==='Object';
    }
    if (known.has(off)) Object.assign(v,known.get(off),{loose:false});
    vars.set(off,v);
    return v;
  }
  function slotNode(off, t, whole) {
    const rec=ctx.recordAt(off);
    if (!rec) return {k:'var',v:variable(off),off,t:t||''};
    const v=rec[0]===ctx.resultSlot ? ctx.result : variable(rec[0]);
    v.record=true;v.bytes=rec[1];
    const base={k:'var',v,off:rec[0],t:''};
    return whole && off===rec[0] ? base : {k:'field',base,name:'m_'+(off-rec[0]).toString(16).toUpperCase(),off:off-rec[0],t:t||''};
  }
  // An address may stand for the record or for the array or string it starts with.
  const wholeAddress=()=>!/^(?:Redim|Erase|Ary|StFixedStr|LdFixedStr|FnLBound|FnUBound|ForEachAry)/.test(insns[at+1]?.mn||'');
  // One variable outside the frame, or a field when it lies inside a record.
  function outside(kind, where, name, at, t, whole, more) {
    const key=kind+where.start;
    if (!vars.has(key)) vars.set(key,ctx.described(new Variable(name(where.start),more(where.start)),where.entry));
    const base={k:'var',v:vars.get(key),t:where.record?'':t||''};
    return !where.record || whole && at===where.start ? base : {k:'field',base,name:'m_'+(at-where.start).toString(16).toUpperCase(),off:at-where.start,t:t||''};
  }
  const shared=(va, t, whole)=>outside('g',ctx.shared(va),va=>'global_'+va.toString(16).toUpperCase(),va,t,whole,va=>({va}));
  const me=()=>({k:'var',v:ctx.me,t:'Object'});
  const isMe=n=>n?.k==='var' && n.v===ctx.me;
  function field(base, off, t, whole) {
    off&=0xFFFF;
    if (!base) return hole();
    if (isMe(base)) return outside('m',ctx.instance(off),at=>ctx.memberName(at)||'m_'+at.toString(16).toUpperCase(),off,t,whole,member=>({member}));
    if (base.k==='var') base.v.hasFields=true;
    const array=base.k==='index' ? arrayOf(base.base) : null;
    if (array) (array.fields??=new Set()).add(off);
    // An element that is only ever used at offset 0 is a plain value.
    if (array && off===0) return {k:'field',base,name:'m_0',off,t:t||'',whole:()=>array.fields.size===1 && !array.record};
    return {k:'field',base,name:'m_'+off.toString(16).toUpperCase(),off,t:t||''};
  }
  const paths=ctx.paths;
  function arrayOf(n) {
    if (n.k==='var') return n.v;
    if (n.k!=='field') return null;
    const key=show(n);
    if (!paths.has(key)) paths.set(key,{});
    return paths.get(key);
  }
  // Static variables live in a block that the module or the instance points to.
  function block(base, off, t, whole) {
    if (base?.k!=='var' || base.v.va===undefined && base.v.member===undefined) return field(base,off,t,whole);
    off&=0xFFFF;
    base.v.hidden=true;
    return outside('s',ctx.statics(off),at=>'static_'+at.toString(16).toUpperCase(),off,t,whole,at=>({static:at}));
  }
  // What holds a value: a variable, the elements of an array or one field.
  function cellOf(n) {
    if (n?.k==='var') return n.v===ctx.me ? null : n.v;
    if (n?.k==='index') { const v=cellOf(n.base);if (!v) return null;const c=v.cell??=new Variable('');if (v.element) c.known=v.element;return c; }
    if (n?.k!=='field' || n.off===undefined) return null;
    const all=fieldsOf(n.base);
    if (!all) return null;
    if (!all.has(n.off)) all.set(n.off,new Variable(n.name));
    return all.get(n.off);
  }
  function fieldsOf(base) {
    if (base?.k==='wrap') return fieldsOf(base.e);
    const c=cellOf(base);
    return c ? c.cells??=new Map() : null;
  }
  // The places whose type a value of two or eight bytes shares.
  function origins(n) {
    if (n.k==='wrap' || n.k==='paren' || n.k==='not') return origins(n.e);
    if (n.k==='bin' && logic.test(n.op)) return [...origins(n.a),...origins(n.b)];
    const c=cellOf(n);
    return c ? [c] : [];
  }
  // The compiler converts whatever does not fit. So a plain store says what the
  // two sides have in common, and a conversion names the type of the target.
  function evidence(cell, n, how) {
    const pair=how.width===2?['Integer','Boolean']:how.width===8?['Double','Date']:null;
    if (!cell || !pair || how.set) return;
    const [plainType,special]=pair, t=typeOf(n);
    if (n.k==='cv') { if (pair.includes(n.to)) cell.prove(n.to);return; }
    if (n.dated || n.k==='lit' && t==='Date') { cell.prove('Date');return; }
    for (const from of origins(n)) same.push([cell,from]);
    if (how.width===8 && !how.fpu) return;
    if (n.k==='lit') { if (how.width===2 && t==='Boolean') cell.prove('Boolean',1); else if (how.width===2 && typeof n.n==='number' && n.n!==0 && n.n!==-1) cell.prove('Integer'); }
    else if (n.k==='bin' && !logic.test(n.op) || n.k==='un') cell.prove(t==='Boolean'?special:plainType,t==='Boolean'?1:3);
    else if (n.k==='typeof') cell.prove('Boolean',1);
    else if (n.k==='call' && !n.guess && !n.doubt && pair.includes(t)) cell.prove(t,t===special?1:3);
  }
  const elementType=n=>{ const b=bare(n);return b.k==='var' ? b.v.element||'' : ''; };
  // Tells a variable what an instruction takes it for.
  function want(n, t, weight=1) {
    let e=n;
    while (e.k==='wrap') e=e.e;
    if (e.k==='var' && t) e.v.vote(t,weight);
    else if (t) cellOf(e)?.vote(t,weight);
    return n;
  }
  function classOf(n) {
    const e=bare(n);
    return e.cls || (e.k==='var' && e.v.cls) || (e.k==='wrap' && classOf(e.e)) || null;
  }
  // The class of a value that is stored is a guess for the variable.
  function setClass(n, cls, guess=false) {
    if (!cls) return;
    const e=bare(n);
    if (e.k==='var' && !e.v.cls) { e.v.cls=cls;e.v.guess=guess; }
    else if (e.k!=='var') e.cls??=cls;
  }

  // --- stacks ------------------------------------------------------------
  const push=(n,w=1,slot)=>{stack.push({n,w,slot});};
  const flag=name=>{ if (!issues.includes(name)) issues.push(name); };
  function pop(w=1) {
    const e=stack.pop();
    if (!e) { flag('unresolved-expression');return {n:hole(),w}; }
    if (e.w!==w && w!==0) {
      // One value may be read as several slots only when the widths agree.
      flag('unresolved-expression');
    }
    return e;
  }
  const popFpu=()=>fpu.pop() || (flag('unresolved-expression'),hole());
  function popSlots(count) {
    const out=[];
    while (count>0 && stack.length) { const e=stack.pop();count-=e.w;out.push(e); }
    if (count) flag('unresolved-expression');
    return out;
  }
  // Follows the table's order: the last operand comes off first.
  const operands=()=>insn.info.popped.map(w=>w==='f'?{n:popFpu(),w:'f'}:pop(+w));

  // --- items -------------------------------------------------------------
  function add(item) {
    if (issues.length) { item.issues=[...(item.issues||[]),...issues];issues=[]; }
    // A call without a record took its arguments by guess. What the same
    // statement still has on the stacks is not proven either.
    if (guessed) { item.issues=[...(item.issues||[]),'dispatch'];guessed=stack.length+fpu.length>0; }
    items.push(item);
  }
  const stmt=(textOf,va=insn.va,extra={})=>add({op:'stmt',va,text:textOf,...extra});
  function untranslated(info='') {
    const line="' "+(insn.mn+' '+operandText(insn.ops)).trim()+info;
    stmt(()=>line,insn.va,{comment:true,issues:['untranslated-instruction']});
  }
  const report=n=>{
    const c=bare(n);
    if (c.k==='call') return ()=>statement(c);
    return null;
  };
  // VB has no statement that only reads a property. The compiler removes
  // Debug.Print but not the evaluation of what it prints, so that is the source
  // that comes closest; the code shows no more than a value that is not used.
  const dropped=n=>{ const c=bare(n);return c.k==='index' || c.k==='call' && c.get ? ()=>'Debug.Print '+show(c) : null; };
  // A call whose result nobody read is a statement of its own.
  function settle(limit=Infinity) {
    if (!pending.length) return;
    const left=[];
    for (const p of pending) {
      // The marks of a call whose result was used belong to the line that shows it.
      if (p.used) { issues.push(...p.issues);continue; }
      if (p.at>=limit || p.off!==undefined && temps.get(p.off)===p.n && p.at<at && later(p.off)) { left.push(p);continue; }
      // A value that nobody read was no temporary after all.
      const c=p.kept ? ()=>show(slotNode(p.off))+' = '+show(p.n) : report(p.n), read=!p.kept && dropped(p.n);
      if (c || read) add({op:'stmt',va:p.va,text:read||c,issues:read?[...p.issues,'unproven-line']:p.issues});
    }
    pending=left;
  }
  // Statement boundaries: both stacks are empty in compiled code.
  function boundary() {
    settle();
    for (const n of [...stack.splice(0).map(e=>e.n),...fpu.splice(0)]) {
      const read=dropped(n), c=read||report(n);
      if (c) stmt(c,insn.va,read?{issues:['unproven-line']}:{});
      else stmt(()=>"' "+show(n),insn.va,{comment:true,issues:['untranslated-instruction']});
    }
  }
  function emit(textOf, extra) {
    // Results produced by this statement's own operands are read by now.
    settle();
    // Calls of the unfinished statement ran before this line and are shown after it.
    if ([...stack,...pending].some(e=>hasCall(e.n)) || fpu.some(hasCall)) flag('unproven-line');
    stmt(textOf,insn.va,extra);
  }

  // --- temporaries -------------------------------------------------------
  const isTemp=off=>off<-0x84 && (ctx.freed.has(off) || (frame.temps.has(off) && !frame.locals.has(off)));
  // Whether this block still reads a slot before something else fills it.
  function later(off) {
    for (const i of placesOf(off,at)) {
      const u=ctx.uses[i];
      if (insns[i].va>=blockEnd() || u.free?.includes(off) || u.write===off || u.address===off) return false;
      if (u.read===off) return true;
    }
    return false;
  }
  const ends=insns.filter(i=>ctx.targets.has(i.va) || /^(?:branch|return)$/.test(i.info?.category||'')).map(i=>i.va);
  let nextEnd=0;
  const blockEnd=()=>{ while (nextEnd<ends.length && ends[nextEnd]<=insn.va) nextEnd++;return ends[nextEnd]??Infinity; };
  // The instructions behind one place that name a slot, in order.
  const places=new Map();
  ctx.uses.forEach((u,i)=>{ for (const off of new Set([u.read,u.write,u.address,...u.free||[]])) if (off!==undefined) { if (!places.has(off)) places.set(off,[]);places.get(off).push(i); } });
  function* placesOf(off, from) {
    const list=places.get(off)||[];
    let lo=0, hi=list.length;
    while (lo<hi) { const mid=(lo+hi)>>1;if (list[mid]>from) hi=mid; else lo=mid+1; }
    for (;lo<list.length;lo++) yield list[lo];
  }
  // How often a slot is read before it is written or freed again.
  function reads(off, from) {
    let count=0;
    for (const i of placesOf(off,from)) {
      const u=ctx.uses[i];
      if (u.free?.includes(off)) break;
      if (u.read===off) count++;
      if (u.write===off) break;
      // The address goes to the next call, for a new result or as an argument.
      // Either way a temporary is done after it.
      if (u.address===off) { if (!count) count=1;if (ctx.answers.has(off) || ctx.freed.has(off)) break;count++; }
    }
    return count;
  }
  function keepTemp(off, n) {
    temps.set(off,n);
    pending.push({n,va:insn.va,at,off,issues:[],...(n.k==='call'?{}:{kept:true})});
  }
  function used(n) { for (const p of pending) if (p.n===n) p.used=true;return n; }
  function release(off) {
    if (!temps.has(off)) return;
    const p=pending.find(p=>p.off===off && !p.used);
    if (p) settle(p.at+1);
    temps.delete(off);
  }
  function loadSlot(off, t, whole) {
    if (temps.has(off)) return used(temps.get(off));
    const w=withs.get(off)?.current;
    // Only the innermost block can be left out of the text.
    if (w) return open.at(-1)===off ? {k:'wrap',with:true,e:w,cls:w.cls||w.v?.cls||null,t:typeOf(w)} : w;
    if (off===8) return isObject?me():{k:'module'};
    if (off===ctx.resultSlot && !ctx.recordAt(off)) return {k:'var',v:ctx.result,off,t:t||''};
    return slotNode(ctx.copies.get(off)??off,t,whole);
  }
  // [[ebp+off]+n], the member of what a slot points to.
  function pointed(off, more, t, whole) {
    const target=loadSlot(off);
    if (target.k==='module') return owner?.modulePublicVA ? shared(owner.modulePublicVA+(more&0xFFFF),t,whole) : {k:'field',base:{k:'implicit'},name:'module_'+(more&0xFFFF).toString(16).toUpperCase(),t:t||''};
    if (target.k==='var' && target.off>0) target.v.byRef=true;
    return field(target,more,t,whole);
  }
  const dynamicItems=n=>n.k==='array'?n:null;
  function element(arrayNode, args, t) {
    const a=bare(arrayNode), et=elementType(a);
    if (a.k==='var') a.v.isArray=true;
    else if (a.k==='field') { const c=cellOf(a);if (c) c.isArray=true; }
    if (a.k==='hole') return a;
    const n={k:'index',base:a,args:args.map(x=>received(x)),t:et||t||''};
    if (a.cls||a.v?.elementClass) n.cls=a.v?.elementClass;
    return n;
  }
  // Resolves one "place" of the movement column.
  function place(spec, t, whole) {
    const m=spec.match(/^(\w+)(?:\((.*)\))?$/), op=(k,n=0)=>insn.ops.filter(o=>o.k===k)[n]?.v;
    if (!m) return {n:hole()};
    const second=/#2/.test(m[2]||'')?1:0;
    switch (m[1]) {
      case 'f': { const off=/^-?(?:0x)?[0-9A-F]+$/i.test(m[2])?(m[2].startsWith('-')?-parseInt(m[2].slice(1),16):parseInt(m[2],16)):op('a',second);return {slot:off}; }
      case 'fi': {
        const off=op('a',second), n=loadSlot(off,t);
        if (n.k==='var' && n.off>0) n.v.byRef=true;
        return {n:n.t||!t?n:{...n,t}};
      }
      case 'm': return {n:pointed(op('a'),op('2'),t,whole)};
      case 'pr': return {n:block(pr,op('2'),t,whole)};
      case 'g': return {n:global(op('c'),t,whole)};
      case 'w': return {n:field(loadSlot(0x10),op('2'),t)};
      case 'wi': return {n:field(loadSlot(0x10),op('2'),t)};
      case 'pop': return {n:pop().n};
      case 'a1': { const a=pop().n,i=pop().n;return {n:element(a,[i],t),array:a,index:i}; }
      case 'an': { const a=pop().n,i=popSlots(op('2')).map(e=>e.n).reverse();return {n:element(a,i,t)}; }
      case 'ar': { const a=pop().n,i=popSlots(op('2')).map(e=>e.n).reverse();return {n:element(a,i,t)}; }
      default: return {n:hole()};
    }
  }
  function global(index, t, whole) {
    const p=calls.pool(proc,index);
    if (p?.kind==='string') return text(p.text);
    if (p?.va) { const n=shared(p.va,t,whole);if (n.k==='var' && p.type && !n.v.cls) { n.v.cls=p.type;n.v.predeclared=!!p.predeclared; } return n; }
    return  {k:'field',base:{k:'implicit'},name:'pool_'+index,t:t||''};
  }

  // --- stores ------------------------------------------------------------
  function assign(dst, value, how={}) {
    const {set=false,copy=false}=how;
    let n=value;
    const target=()=>typeOf(dst);
    evidence(cellOf(dst),value,how);
    if (dst.k==='var' && n.k==='cv' && !n.implicit && !how.weak) want(dst,n.to,2);
    else if (dst.k==='var' && !set) {
      const from=typeOf(n);
      if (from==='Boolean' || from==='Date' || (from==='Currency' && how.width===8 && !how.fpu)) want(dst,from,from==='Date'&&how.fpu?8:4);
      else if (from==='String' && how.width===4) want(dst,'String',4);
    }
    n=received(n);
    void copy;
    // An Integer would have been converted on its way into a Boolean.
    // The same holds for a number that becomes a Date or a Currency.
    if (!set && dst.k==='var' && n.k==='var' && n===value && !n.v.known && /^(?:Boolean|Date|Currency)$/.test(dst.v.known)) want(n,dst.v.known,8);
    emit(()=>{
      const t=target();
      // The variable converts by itself, but to its own type. A Double may be a Single here, see conversion().
      let e=n!==value && t && value.k==='cv' && !value.implicit && value.to!==t && !(value.to==='Double' && t==='Single') ? value : n;
      if (t==='Boolean' && e.k==='lit' && (e.n===0||e.n===-1) && e.t!=='Boolean') e=lit(e.n?'True':'False','Boolean');
      if ((t||how.type)==='Single') e=unmarked(e);
      return (set?'Set ':'')+show(dst)+' = '+show(e);
    },!set && value.k==='cv' && (!value.implicit || value.to==='Currency' || typeOf(value.e)==='Variant') ? {selector:()=>show({...value,implicit:false})} : undefined);
  }
  function storeSlot(off, value, how) {
    const {set,keep}=how, w=withs.get(off);
    if (w) {
      if (zero(bare(value)) || isNothing(value)) {
        if (w.current) { w.current=null;open.splice(open.indexOf(off),1);emit(()=>'End With',{with:-1}); }
        return;
      }
      const e=bare(value);
      emit(()=>'With '+show(e),{with:1});
      w.current=e;
      open.push(off);
      return;
    }
    const silent=keep && !ctx.touched.has(off);
    // A statement leaves nothing behind it on the stack, so this is in the middle of one.
    const inside=(stack.length>(keep?1:0) || fpu.length) && !frame.locals.has(off) && hasCall(value) && reads(off,at)===1;
    if (silent || isTemp(off) || inside || keep&&!frame.locals.has(off)) {
      if (hasCall(value) && reads(off,at)>1) {
        temps.delete(off);
        const v=slotNode(off);
        v.v.vote(typeOf(value),3);
        ctx.spilled.add(off);
        assign(v,value,how);
        if (keep) { const top=stack[stack.length-1];if (top) top.n=v; }
        return;
      }
      used(value);
      // The value that stays on the stack is still going to be read there.
      if (keep) temps.set(off,value); else keepTemp(off,value);
      return;
    }
    if (off===ctx.resultSlot && !ctx.recordAt(off)) {
      const r={k:'var',v:ctx.result,off,t:''};
      if (set) { ctx.result.vote('Object',4);setClass(r,classOf(value),true); }
      ctx.result.vote(how.type,how.weight||1);
      assign(r,value,how);
      return;
    }
    // The copy of a ByVal argument is the parameter, for a store as for a load.
    const v=slotNode(ctx.copies.get(off)??off);
    if (v.k!=='var') {
      if (set) setClass(v,classOf(value),true);
      cellOf(v)?.vote(set?'Object':how.type,set?4:how.weight||1);
      assign(v,value,how);
      if (keep) { const top=stack[stack.length-1];if (top) top.n=v; }
      return;
    }
    if (set) { v.v.vote('Object',4);setClass(v,classOf(value),true);if (value.k==='new') v.v.vote('Object',6); }
    else v.v.vote(how.type,how.weight||1);
    ctx.stored.add(off);
    const doubt=bare(value).doubt;
    if (doubt) v.v.doubt=doubt;
    assign(v,value,how);
    if (keep) { const top=stack[stack.length-1];if (top) top.n=v; }
  }
  function store(p, value, how) {
    if (p.slot!==undefined) return storeSlot(p.slot,value,how);
    const arr=p.array && dynamicItems(bare(p.array));
    if (arr) {
      const i=bare(p.index);
      if (Number.isInteger(i.n) && i.n>=0 && i.n<mostItems) { arr.items[i.n]=value;return; }
    }
    if (p.n.k==='var') p.n.v.vote(how.set?'Object':how.type,how.set?4:how.weight||1);
    if (p.n.k==='index' && p.n.base.k==='var' && !p.n.base.v.element && !p.n.base.v.records) p.n.base.v.elementVote=how.set?'Object':typeOf(value)==='Boolean'?'Boolean':how.type;
    if (p.n.k!=='var') cellOf(p.n)?.vote(how.set?'Object':how.type,how.set?4:how.weight||1);
    if (how.set) setClass(p.n,classOf(value),true);
    assign(p.n,value,how);
  }

  // --- one movement ------------------------------------------------------
  const proven=n=>n.k==='lit'?n.t==='Long'||n.n!==0&&n.n!==-1:n.k==='var'?n.v.sure():n.k==='un'||n.k==='cv'||n.k==='bin'&&!/^(?:And|Or|Xor|Eqv|Imp)$/.test(n.op);
  // What a copy says about its target is left to the comparison of both sides.
  const copied=n=>n.k==='var'||n.k==='field'||n.k==='index';
  // A constant in whole seconds can be written as a number and as a date.
  const dayOrNumber=n=>n.k==='lit' && typeof n.n==='number' && Math.abs(n.n)<2958466 && Math.abs(n.n*86400-Math.round(n.n*86400))<1e-4;
  const widthType={1:'Byte',2:'Integer',4:'Long',8:'Double',16:'Variant'};
  function moveValue(token) {
    const parts=token.split(':'), verb=parts[0];
    if (verb==='ld' || verb==='ldfp') {
      const bytes=parseInt(parts.at(-1),10), t=verb==='ldfp'?(bytes===4?'Single':'Double'):widthType[bytes];
      const p=place(parts[1],verb==='ldfp'||bytes<4||bytes===16?t:'');
      let n=p.n;
      if (p.slot!==undefined) {
        n=loadSlot(p.slot,'');
        if (n.k==='var' && n.off!==undefined) {
          n.v.vote(t,bytes===4&&verb==='ld'?0.2:bytes===8?0.4:bytes===2?0.5:3);
          if (bytes===8 && verb==='ld') n.v.pushed??=true; else if (bytes===8) n.v.pushed=false;
        }
      } else if (n.k==='var') n.v.vote(t,bytes===4&&verb==='ld'?0.2:bytes===8?0.4:bytes===2?0.5:3);
      if (n.k==='field' || n.k==='index') cellOf(n)?.vote(t,bytes===4&&verb==='ld'?0.2:bytes===8?0.4:bytes===2?0.5:3);
      if (p.array) { const a=dynamicItems(bare(p.array)),i=bare(p.index).n;if (a && a.items[i]) n=a.items[i]; }
      if (verb==='ldfp') fpu.push(n); else push(n,Math.max(1,bytes/4),bytes===4?p.slot:undefined);
      return true;
    }
    if (verb==='ad') {
      const p=place(parts[1],'',wholeAddress());
      if (p.slot!==undefined) {
        // Only the pop tells whether this is the old value or room for a new one.
        const p0=pending.find(q=>!q.used && q.n===temps.get(p.slot));
        push(loadSlot(p.slot,'',wholeAddress()),1,p.slot);
        if (p0) reopened.set(p.slot,p0); else reopened.delete(p.slot);
      }
      else push(p.n);
      if (stack.at(-1)) stack.at(-1).address=true;
      return true;
    }
    if (verb==='st' || verb==='stfp') {
      const bytes=parseInt(parts.at(-1),10);
      // The address was pushed first, so an indexed place comes off first.
      const indexed=/^(?:a1|an|ar|pop)/.test(parts[1]), p=indexed?place(parts[1]):null;
      const from=verb==='stfp'?{n:popFpu()}:pop(Math.max(1,bytes/4)), value=from.n, address=!!from.address;
      const t=verb==='stfp'?(bytes===4?'Single':'Double'):widthType[bytes];
      // A plain copy of eight bytes may be a Date as well.
      // Double and Date move over the x87 stack; eight plain bytes are a Currency.
      if (verb==='st' && bytes===8) { want(value,'Currency',2);store(p||place(parts[1]),value,{type:'Currency',weight:2,width:bytes});return true; }
      // A Single does the same, text and objects have instructions of their own.
      if (verb==='st' && bytes===4 && !address && !isNothing(value)) {
        const to=p||place(parts[1]), own=to.slot===undefined || !withs.has(to.slot) && !isTemp(to.slot);
        if (own && copied(value)) want(value,t);
        store(to,value,{type:t,weight:own?1:0.2,width:bytes});
        return true;
      }
      const weight=verb==='stfp'?(bytes===8&&(copied(value)||dayOrNumber(value))?0.4:6):bytes<5&&bytes>1?(typeOf(value)===t&&proven(value)?1:bytes===4?0.2:0.5):3;
      store(p||place(parts[1]),value,{type:t,weight,width:bytes,fpu:verb==='stfp'});
      return true;
    }
    if (verb==='zero') return true;
    if (verb==='const') { push(nothing());return true; }
    if (verb==='lit') {
      const v=insn.ops[0].v, bytes=parseInt(parts[1],10);
      if (/s8$/.test(parts[1])) push(currency(v,v>>31),2);
      else if (bytes===8) push(insn.mn==='LitCy'?eight(v,insn.ops[1].v):real(double(v,insn.ops[1].v)),2);
      else push(integer(bytes===1?(v<<24)>>24:v,bytes===4?'Long':'Integer'));
      return true;
    }
    if (verb==='litfp') {
      const v=insn.ops[0].v;
      fpu.push(/i$/.test(parts[1])?convert('Double',integer(v,'Integer')):parts[1]==='4'?real(single(v),'Single'):real(double(v,insn.ops[1].v)));
      return true;
    }
    if (verb==='pool') { push(poolText(insn.ops[0].v));return true; }
    if (verb==='var') { push(variantLiteral(parts[1]));return true; }
    if (verb==='prn' || verb==='pr' || verb==='prad') {
      const spec=parts[1];
      if (/^v(?:obj|disp)\(pop\)$/.test(spec)) { pr=received(pop().n);return true; }
      if (/^late/.test(spec)) return false;
      const p=place(spec,'',verb==='prad');
      if (p.slot!==undefined) {
        const n=loadSlot(p.slot);
        pr=n;
        if (n.k==='var' && n.off!==undefined && p.slot!==8 && !withs.has(p.slot)) n.v.vote('Object',2);
      } else {
        pr=p.n;
        if (p.array) { const a=dynamicItems(bare(p.array)),i=bare(p.index).n;if (a && a.items[i]) pr=a.items[i]; }
        if (verb==='prn' && pr.k==='var') pr.v.vote('Object',3);
        // The address of a record, not a pointer kept in a variable.
        if (verb==='prad' && pr.k==='var') pr={k:'wrap',e:pr,cls:pr.v.cls,t:pr.t};
      }
      return true;
    }
    if (verb==='x') return effect(parts[1],parts.slice(2));
    return false;
  }
  // One instruction pushes the literals of all eight-byte types.
  function eight(lo, hi) {
    const c=currency(lo,hi), raw=double(lo,hi), r=real(raw);
    return r.k!=='hole' && Math.abs(raw)>1e-9 && r.x.length<c.x.length-1 ? {...r,raw} : {...c,raw};
  }
  function poolText(index) {
    const p=calls.pool(proc,index,'string');
    if (p?.kind==='string') return text(p.text);
    flag('unresolved-expression');
    return hole();
  }
  // The type of a constant in a Variant is part of its value.
  function variantLiteral(spec) {
    const [vt,data]=spec.split('='), ops=insn.ops.slice(1);
    switch (+vt) {
      case 0: return lit('Empty','Variant');
      case 1: return lit('Null','Variant');
      case 2: return {...integer(ops[0].v,'Integer'),own:true};
      case 3: return {...integer(ops[0].v,'Long'),own:true};
      case 4: return {...real(single(ops[0].v),'Single'),own:true};
      case 5: return {...real(double(ops[0].v,ops[1].v)),need:true,own:true};
      case 6: return currency(ops[0].v,ops[1].v);
      case 7: return date(double(ops[0].v,ops[1].v));
      case 8: return poolText(ops[0].v);
      case 10: return missing();
      case 11: return lit(data==='0'?'False':'True','Boolean',data==='0'?0:-1);
      case 17: return {...integer(ops[0].v&255,'Byte'),own:true};
      default: return hole();
    }
  }
  const stores={
    bstr_move:{type:'String',weight:6}, bstr_copy:{type:'String',weight:6,copy:true},
    var_let:{type:'Variant',weight:6}, var_copy:{type:'Variant',weight:6}, var_move:{type:'Variant',weight:6}, var_dup:{type:'Variant',weight:6},
    varg_let:{type:'Variant',weight:6}, varg_copy:{type:'Variant',weight:6},
    set_obj:{set:true}, set_obj_owned:{set:true},
    set_var9:{set:true,type:'Variant'}, set_var9_owned:{set:true,type:'Variant'}, set_var13:{set:true,type:'Variant'}, set_var13_owned:{set:true,type:'Variant'},
    set_varg9:{set:true,type:'Variant'}, set_varg9_owned:{set:true,type:'Variant'}, set_varg13:{set:true,type:'Variant'}, set_varg13_owned:{set:true,type:'Variant'},
  };
  function fixedText(n) { const c=n.k==='field' ? cellOf(n) : null;if (c) { c.known='String';c.fixed=insn.ops[0].v; } }
  function effect(name, where) {
    const keep=/_keep$/.test(name), how=stores[name.replace(/_keep$/,'')];
    if (where.length===1 && how) {
      const spec=where[0];
      const p=/^(?:a1|pop)/.test(spec)?place(spec):null;
      const e=keep?stack.at(-1)||{n:hole()}:pop();
      const target=p||place(spec);
      if (/^set_var/.test(name)) { if (target.slot!==undefined) variable(target.slot).vote('Variant',8); else if (target.n.k==='var') target.n.v.vote('Variant',8); }
      store(target,e.n,{...how,keep});
      return true;
    }
    switch (name) {
      case 'zero_source': { const off=insn.ops[0].v;push(loadSlot(off),1,off);return true; }
      case 'bstr_from_fixed': { const n=pop().n;fixedText(n);push({k:'wrap',e:n,t:'String'});return true; }
      case 'fixstr_lset': case 'fixstr_lset_free': case 'fixstr_rset': case 'fixstr_rset_free': {
        const dst=pop().n, src=pop().n;
        if (dst.k==='var') { dst.v.known='String';dst.v.fixed=insn.ops[0].v; } else fixedText(dst);
        // The runtime hands a fixed-length argument back after the call.
        if (show(src)===show(dst)) return true;
        const right=/rset/.test(name);
        if (right) emit(()=>'RSet '+show(dst)+' = '+show(src));
        else assign(dst,src,{type:'String'});
        return true;
      }
      case 'var_dup': case 'bstr_copy': {
        const [from,to]=insn.ops.map(o=>o.v);
        storeSlot(to,loadSlot(from),{type:name==='var_dup'?'Variant':'String',weight:6});
        return true;
      }
      case 'ad_varg': {
        const p=place(where[0],'Variant');
        push(p.n);
        if (p.n.k==='var') p.n.v.vote('Variant',6);
        return true;
      }
      case 'ld_varg': { const p=place(where[0],'Variant');if (p.n.k==='var') p.n.v.vote('Variant',6);push(p.n,4);return true; }
      case 'ad_unref': push(place(where[0]).n);return true;
      case 'var_index_copy': case 'var_index_ad': {
        const base=pop().n, count=insn.ops.filter(o=>o.k==='2')[0].v;
        const args=popSlots(4*count).map(e=>e.n).reverse();
        push({k:'index',base:bare(base),args,t:'Variant'});
        return true;
      }
      case 'var_index_let': case 'var_index_set': {
        const base=pop().n, value=pop(4).n, args=popSlots(4*insn.ops[0].v).map(e=>e.n).reverse();
        assign({k:'index',base:bare(base),args,t:'Variant'},value,{set:name==='var_index_set'});
        return true;
      }
      case 'set_var_var': case 'set_var_var_move': { const dst=pop().n,src=pop().n;want(dst,'Variant',6);assign(dst,src,{set:true});return true; }
      case 'ary_move': case 'ary_copy': case 'ary_rec_move': case 'ary_rec_copy': {
        const dst=pop(), src=pop().n;
        if (dst.slot!==undefined && isTemp(dst.slot)) { temps.set(dst.slot,src);return true; }
        if (dst.n.k==='var') { dst.n.v.isArray=true; }
        if (bare(dst.n)===bare(src)&&false) return true;
        assign(dst.n,src,{});
        return true;
      }
      case 'late_get_pr': return false;
      case 'udt_from_var': case 'ary_from_var': push(pop().n);return true;
      case 'ld_zero_ary': { push(loadSlot(insn.ops[0].v));return true; }
      default: return false;
    }
  }

  // --- calls -------------------------------------------------------------
  const plain=n=>n.k==='wrap'&&!n.with?n.e:n;
  function trim(name, args) {
    const d=defaults[name];
    let out=args.map(plain);
    while (out.length) {
      const last=out.at(-1), i=out.length-1;
      if (ctx.options.text && compared[name]===i && last.n===0) break;
      if (last.k==='missing' || name==='CreateObject' && i===1 && last.x==='""' || (d && d[i]!==undefined && last.k==='lit' && last.n===d[i])) out.pop(); else break;
    }
    return out.flatMap(a=>a.k==='array'?a.items:[a]);
  }
  // A variable copied to a temporary whose address goes to a procedure of the
  // project stood in parentheses: the callee must not change it.
  const byCopy=(e, n)=>n.k==='var' && n.off!==undefined && (e.copy || e.address && e.slot<0 && n.off!==e.slot && !ctx.copies.has(e.slot) && !withs.has(e.slot)) ? {k:'paren',e:n,t:typeOf(n)} : n;
  const conversions={Byte:1,Integer:1,Long:1,Single:1,Double:1,Currency:1,String:1,Boolean:1,Date:1};
  // A by-value parameter converts what it receives.
  function argument(n, param) {
    const t=param?.type||'';
    if (n.k==='cv' && !t) return received(n);
    if (t==='Single' && !param.byRef) return unmarked(n);
    if (n.k==='cv') return param && !param.byRef && conversions[t] && n.to===t ? received(n,t) : n;
    if (t==='Boolean' && n.k==='lit' && (n.n===0||n.n===-1) && /^-?\d+$/.test(n.x)) return lit(n.n?'True':'False','Boolean',n.n);
    // By reference only the very type fits. A type that was itself inferred proves nothing.
    const cell=param && conversions[t] ? cellOf(n) : null;
    if (cell && param.guess) cell.vote(t,/^(?:Integer|Double)$/.test(t)?0.5:1);
    else if (cell) { if (param.byRef || /^(?:Boolean|Date)$/.test(t)) cell.prove(t);cell.vote(t,param.byRef?6:2); }
    if (param && n.k==='var' && t==='Variant' && param.byRef) want(n,'Variant',3);
    return n;
  }
  // Puts the result of a call where the code reads it.
  function result(c, slot, how) {
    calledAt.set(insn.va,true);
    if (slot!==undefined) {
      if (reopened.has(slot)) reopened.get(slot).used=false;
      if (reads(slot,at)>1 && hasCall(c)) {
        ctx.spilled.add(slot);
        temps.delete(slot);
        const v=slotNode(slot);
        if (c.doubt && v.v) v.v.doubt=c.doubt;
        v.v.vote(typeOf(c),2);
        assign(v,c,{set:!!how?.object});
        return;
      }
      temps.set(slot,c);
      pending.push({n:c,va:insn.va,at,off:slot,issues:issues.splice(0)});
      return;
    }
    // An element that nobody uses is no call, so no statement of its own.
    if (c.k==='index') emit(dropped(c),{issues:['unproven-line']});
    else emit(()=>statement(c));
  }
  // Trailing arguments equal to the declared default were left out by the source.
  function omitted(args, params) {
    const out=[...args];
    while (params && out.length && out.length<=params.length) {
      const p=params[out.length-1];
      if (p.optional && out.at(-1).k==='missing') { out.pop();continue; }
      const value=p.type==='Single'?unmarked(bare(out.at(-1))):bare(out.at(-1)), given={True:-1,False:0}[p.default]??+p.default;
      // A Variant tells 7 from 7&, so only the same spelling is the default.
      if (p.type==='Variant' && value.own && show(value)!==String(p.default)) break;
      if (!p.optional || p.default===undefined || show(value)!==String(p.default) && !(value.k==='lit' && typeof value.n==='number' && value.n===given)) break;
      out.pop();
    }
    return out;
  }
  // Line has a syntax of its own; only the flag value the samples prove is written so.
  function graphics(name, args, obj) {
    const [flags,x1,y1,x2,y2,color]=args;
    if (name==='Line' && bare(flags).n===38 && args.length===6) return {k:'call',obj,name:'Line',args:[{k:'raw',list:[x1,y1,x2,y2,color]}],t:''};
    flag('dispatch');
    return call(name,args,'',{obj});
  }
  function member(receiver, type, offset, {ret=null,width=1}={}) {
    ctx.called.set(insn.va,offset);
    const info=type?calls.member(type,offset):null;
    const address=!!info?.hasResult && !info.direct && !ret;
    let entries, slot, value=null;
    // A control of the form itself: its getter takes nothing, known or not.
    if (!info && ret==='push' && isMe(receiver) && isObject) entries=[];
    else if (info && (info.params || info.slots!==null)) {
      const slots=info.params ? info.params.reduce((n,p)=>n+(p.slots||1),0)+(address?1:0) : info.slots;
      entries=popSlots(slots);
      if (address) {
        slot=entries.pop()?.slot;
        if (slot===undefined) flag('unresolved-expression');
      }
    } else {
      // The callee's arguments are not recorded. The return slot is pushed
      // first, so it marks the end of this call's own arguments. Without one,
      // everything the rest of the block does not take belongs to the call.
      const quiet=ret==='fpu' && !floating(null,''), rest=needed(insn.info.pushes);
      let depth=0, slots=stack.reduce((n,e)=>n+e.w,0);
      for (let i=stack.length-1;i>=0;i--) {
        if (slots<=rest) break;
        slots-=stack[i].w;
        const e=stack[i];
        depth++;
        if (e.address && e.slot!==undefined && (ctx.answers.has(e.slot) || ctx.freed.has(e.slot)) && (!ret || quiet)) { slot=e.slot;break; }
      }
      entries=stack.splice(stack.length-depth).reverse();
      if (slot!==undefined) entries.pop();
      guessed=stack.length+fpu.length>0;
    }
    let args=entries.map((e,i)=>{ const a=argument(e.n,info?.params?.[i]);return info?.va!==undefined ? byCopy(e,a) : a; });
    const declared=info?.va!==undefined && ctx.exits(info.va).f?.signature?.params;
    const name=info?.name||'Method_'+offset.toString(16).toUpperCase();
    const own=isMe(receiver) && info && calls.me(proc)?.kind===type?.kind;
    const obj=own && info.va!==undefined || receiver?.k==='implicit' ? undefined : receiver||hole();
    if (info && (info.kind==='let' || info.kind==='set')) {
      value=args.pop()||hole();
      const dst=call(name,trim('',args),info.params?.at(-1)?.type||'',{obj,pure:true});
      // Assigning an object stores a reference only through Set.
      assign(dst,value,{set:info.kind==='set'});
      return;
    }
    const t=info?.returnType||'';
    args=omitted(args,declared);
    const array=type?.kind==='control' && type.array || type?.kind==='builtin' && /^(?:ControlArray|Controls|Forms)$/.test(type.name);
    const c=name==='Item' && array && args.length && receiver
      ? {k:'index',base:receiver,args:args.map(a=>received(a)),t:'Object',cls:info.returns||null}
      : /^(?:Line|PSet|Circle)$/.test(name) && info.params?.[0]?.name.toUpperCase()==='FLAGS' ? graphics(name,args,obj)
      : call(name,trim('',args),t,{obj,cls:info?.returns||null,...(info?.kind==='get' || type?.name==='Collection' && /^(?:Count|Item)$/.test(name)?{get:true}:{})});
    if (c.cls) c.t='Object';
    if (!info) c.doubt='dispatch';
    if (ret==='push') { push(c,width);return; }
    if (ret==='fpu' && slot===undefined) {
      if (floating(info,t)) fpu.push({...c,t:t||'Double'});
      else { const read=dropped(c);emit(read||(()=>statement(c)),read?{issues:['unproven-line']}:{}); }
      return;
    }
    result(c,slot,{object:!!c.cls||t==='Object'});
  }
  // Stack slots under the result of this call that later instructions pop.
  function needed(depth) {
    let below=0;
    for (let i=at+1;i<insns.length && i<at+400;i++) {
      const {mn,info,ops,va}=insns[i];
      if (!info || ctx.targets.has(va) || /^(?:bos|branch|return)/.test(info.category) && !/branch_cond/.test(info.category)) break;
      const more=/^ImpAdCall/.test(mn)?ops.find(o=>o.k==='x')?.v2>>>2:/^(?:Var)?Late/.test(mn)?4*(ops.find(o=>o.k==='2')?.v||0):0;
      const takes=info.popped.reduce((n,w)=>n+(w==='f'?0:+w),0)+more;
      if (takes>depth) { below+=takes-depth;depth=0; } else depth-=takes;
      depth+=info.pushes;
      if (/branch_cond/.test(info.category)) break;
    }
    return below;
  }
  const floats=t=>t==='Single'||t==='Double'||t==='Date';
  // Whether a call leaves its result in ST0 is only visible afterwards.
  function floating(info, t) {
    if (t) return floats(t);
    if (info?.va!==undefined) return floats(ctx.exits(info.va).type);
    if (info && info.hasResult===false) return false;
    let depth=fpu.length;
    for (let i=at+1;i<insns.length;i++) {
      const q=insns[i].info;
      if (!q) return false;
      if (q.fpuPops>depth) return true;
      if (/^(?:bos|branch|return)/.test(q.category)) return false;
      depth+=(/^\d+$/.test(q.fpuPush)?+q.fpuPush:0)-q.fpuPops;
      if (q.category==='call' || q.category==='store_frame') return false;
    }
    return false;
  }
  // A procedure of the project comes before a function of the VB runtime.
  const library=name=>name!=='Array' && !name.startsWith('VBA.') && ctx.taken(name) ? 'VBA.'+name : name;
  function direct() {
    const {v:index,v2:bytes}=insn.ops.find(o=>o.k==='x'), p=calls.pool(proc,index);
    let entries=popSlots(bytes>>>2);
    const mode=insn.info.fpuPush==='c'?'fpu':insn.info.pushes?'push':'none', width=insn.info.pushes;
    let c, t='', slot, info=null;
    if (p?.kind==='runtime') {
      // The size in the call settles the few whose convention no sample shows.
      info=calls.runtime(p.name)||calls.runtime(p.name,bytes);
      if (info?.out) {
        const own=e=>e?.slot!==undefined && e.slot<0 && (ctx.freed.has(e.slot)||ctx.answers.has(e.slot));
        slot=(entries.length>1 && !own(entries[0]) && own(entries.at(-1)) ? entries.pop() : entries.shift())?.slot;
      }
      const name=info?.vb||p.name;
      t=info?.returns||'';
      c=call(name,trim(name,entries.map((e,i)=>argument(e.n,typeof info?.params?.[i]==='string'?{type:info.params[i],byRef:false}:info?.params?.[i]))),t);
      if (name==='Array' && ctx.options.base) c.name='VBA.Array';
      if (name==='IsMissing' && bare(c.args[0]||hole()).k==='var') bare(c.args[0]).v.missing=true;
      if (/^(?:Err|Erl)$/.test(name)) { c={...c,k:'call',pure:true,cls:info?.type||null}; }
      if (/^rtc|^VarPtr$/.test(p.name)) c.name=library(c.name);
      // The clock of the computer is set like a variable: Date = x, Time$ = x.
      const sets=/^(?:Date|Time)\$?$/.test(name) && c.args.length===1;
      if (info?.statement && slot===undefined) { emit(()=>sets ? c.name+' = '+show(c.args[0]) : statement(c)??show(c));return; }
    } else if (p?.kind==='declare') {
      // A Variant result comes back through an address that is released later.
      const back=entries.at(-1);
      if (insn.mn==='ImpAdCallFPR4' && back?.address && back.slot!==undefined && ctx.freed.has(back.slot) && ctx.answers.has(back.slot) && !temps.has(back.slot)) slot=entries.pop().slot;
      // The file does not say how the parameters are declared, the push does.
      c=call(p.name,entries.map(e=>e.address || e.copy ? plain(e.n) : {k:'byval',e:plain(e.n),t:typeOf(e.n)}),'');
      t={UI1:'Byte',I2:'',I4:'Long',Cy:'Currency',R8:'Double'}[insn.mn.replace(/^ImpAdCall/,'')]||'';
      c.t=t;
    } else if (p?.kind==='procedure') {
      const callee=ctx.exits(p.va), f=callee.f;
      const own=f?.signature, guess=!own || own.basis==='frame';
      info=own?{params:guess?own.params.map(p=>({...p,guess})):own.params}:null;
      if (callee.hidden) slot=entries.shift()?.slot;
      let obj;
      if (callee.isObject) obj=entries.shift()?.n;
      if (callee.retval) slot=entries.pop()?.slot;
      t=f?.signature?.returns||callee.type;
      const name=!callee.isObject && ctx.taken(callee.name,callee.home) ? ctx.moduleName(callee.home)+'.'+callee.name : callee.name;
      c=call(name,entries.flatMap((e,i)=>{ const a=argument(e.n,info?.params[i]);return a.k==='array'?a.items:[byCopy(e,plain(a))]; }),t,obj&&!isMe(obj)?{obj}:{});
      c.args=omitted(c.args,f?.signature?.params);
      if (callee.cls) c.cls=callee.cls;
      if (guess) c.guess=true;
    } else {
      c=call('sub_'+(p?.va||0).toString(16).toUpperCase(),entries.map(e=>plain(e.n)),'');
      flag('engine-helper');
    }
    calledAt.set(insn.va,true);
    if (slot!==undefined) { result(c,slot,{object:!!c.cls});return; }
    if (mode==='push') push(c,width);
    else if (mode==='fpu' && (floats(t) || (p?.kind==='declare'||!t) && p?.kind!=='procedure' && floating(null,''))) fpu.push(c);
    else emit(()=>statement(c));
  }
  // IDispatch calls: the arguments are Variants by value in source order.
  function late() {
    const mn=insn.mn, named=/Named/.test(mn), stores=/(?:St|StAd)$/.test(mn), onVariant=/^VarLate/.test(mn);
    const byName=/LateMem/.test(mn), id=insn.ops.find(o=>o.k===(byName?'s':'4')).v;
    const count=/Call|StAd|Named/.test(mn)?insn.ops.find(o=>o.k==='2')?.v||0:0;
    const receiver=onVariant?received(pop().n):pr||hole();
    let value=stores?pop(4).n:null, args=popSlots(4*count).map(e=>e.n).reverse();
    const names=insn.ops.find(o=>o.list)?.list||[];
    if (bare(receiver).k==='var') bare(receiver).v.late=true;
    const type=classOf(receiver), info=byName?null:type?calls.dispatch(type,id):null;
    let name=byName?constant(id):info?.name||'';
    if (named) {
      // The names belong to the last arguments; the member itself comes first.
      const labels=names.map(v=>byName?constant(v):info?.params?.[v]?.name||'Arg_'+v);
      const from=args.length-labels.length;
      args=args.map((a,i)=>i<from?a:{k:'named',name:labels[i-from],e:a});
      if (!byName && !info) flag('dispatch');
    }
    if (!byName && !info && id!==0) { name='DispID_'+(id>>>0).toString(16).toUpperCase(); }
    if (!byName) {
      // Only a member of a known type converts by itself.
      const converts=t=>!!t && t!=='Variant', from=args.length-names.length;
      if (value && converts(info?.returnType)) value=typed(value);
      args=args.map((a,i)=>!converts(info?.params?.[i<from?i:names[i-from]]?.type)?a:a.k==='named'?{...a,e:typed(a.e)}:typed(a));
    }
    args=args.map((a,i)=>a.k==='named'?a:argument(a,info?.params?.[i]));
    const base=isMe(receiver)?receiver:receiver;
    let c;
    if (!name) c=args.length?{k:'index',base,args,t:'Variant'}:value?{k:'field',base,name:'Value',t:'Variant'}:{...bare(base),t:'Variant'};
    else c=call(name,trim('',args),info?.returnType||'Variant',{obj:base,cls:info?.returns||null});
    if (stores) { assign(c.k==='call'?{...c,pure:true}:c,value,{set:/StAd$/.test(mn)});return; }
    calledAt.set(insn.va,true);
    if (insn.info.pushes) { const slot=insn.ops.find(o=>o.k==='a')?.v;push(c,1);if (slot!==undefined) temps.set(slot,c); }
    else if (insn.mn==='FLdLateIdUnkVar') pr=c;
    else emit(()=>statement(c)??show(c));
  }
  const constant=index=>{ const p=calls.pool(proc,index,'name');if (p?.kind==='string' && !p.text) { flag('unresolved-expression');return '?'; }if (p?.kind==='string') return p.text;flag('dispatch');return 'Name_'+index; };

  // --- Print, Write, Input ----------------------------------------------
  function printing() {
    const [desc,bytes]=insn.ops.map(o=>o.v), va=ctx.poolAddress(desc), img=ctx.img;
    const entries=popSlots((bytes-4)>>2);
    const target=entries.shift()?.n||hole();
    if (!va || img.offsetOf(va)<0 || img.offsetOf(va+1)<0 || img.offsetOf(va+1+img.u16(va))<0) {
      untranslated(' ('+[target,...entries.map(e=>e.n)].map(n=>show(n)).join(', ')+')');
      return;
    }
    const codes=[...img.slice(va+2,img.u16(va))], write=insn.mn==='WriteFile', input=insn.mn==='InputFile', out=[];
    if (input) {
      const list=codes.map((c,i)=>{ const n=entries[i]?.n||hole();want(n,vartype(c&0x3F),6);return n; });
      emit(()=>'Input #'+show(target)+', '+list.map(n=>show(n)).join(', '));
      return;
    }
    for (const c of codes) {
      const kind=c&0x3F, end=c>>6, sep=end===0?',':end===1?';':'';
      let n=null;
      if (kind) {
        n=entries.shift()?.n||hole();
        const t=vartype(kind);
        if (n.raw!==undefined && kind!==6) n=kind===7?date(n.raw):real(n.raw);
        want(n,t,kind===3?2:5);
        // Print converts nothing by itself, and a number prints with spaces around it.
        if (n.k==='cv') n=cast(n.to,n.e);
        if (kind===11 && n.k==='lit' && n.t!=='Boolean') n=lit(n.n?'True':'False','Boolean');
        if (kind===0x20) n=call('Spc',[n],'',{pure:true});
        if (kind===0x21) n=call('Tab',[n],'',{pure:true});
      }
      out.push([n,sep]);
    }
    const body=()=>out.map(([n,sep],i)=>{
      const s=n?show(n):'', last=i===out.length-1;
      return s+(write?(last?'':', '):sep===';'?(last?';':'; '):sep===','?(last?',':', '):'');
    }).join('');
    if (insn.mn==='PrintObject') {
      const t=isMe(target)?'':target.k==='implicit'?'':null;
      emit(()=>((t??show(target,20)+'.')+'Print '+body()).trimEnd());
    } else emit(()=>`${write?'Write':'Print'} #${show(target)}, ${body()}`.trimEnd());
  }

  // Without the argument a call compares as the module's Option Compare says.
  const binaryMode=n=>bare(n).n===0 && !ctx.options.text;
  // --- conditions --------------------------------------------------------
  const under=n=>/^(?:not|un)$/.test(n.k) || n.k==='cv' && n.to==='Boolean' ? under(n.e) : n;
  // What a jump tests. If reads a Null as False, and so do CBoolVarNull and the
  // jumps on a Variant. CBoolVar fails for it, like CBool in the source.
  function tested(n, mn) {
    let i=at, turned=false;
    // Temporaries are freed between the test and the jump.
    const before=()=>{ do i--; while (/^F?Free/.test(insns[i]?.mn||''));return insns[i]?.mn||''; };
    let made=before(), variant=/Var/.test(mn);
    // Not of a test that is False for Null is True. Only the other branch says so.
    while (!variant && /^Not(?:I4|UI1)$/.test(made) && n.k==='not' && typeOf(n.e)==='Boolean' && nullable(n.e)) { n=n.e;turned=!turned;made=before(); }
    if (made==='CBoolVar') return {yes:cast('Boolean',n.k==='cv'?n.e:n),variant:false,turned};
    variant||=made==='CBoolVarNull';
    if (variant) want(under(n),'Variant',3);
    if (n.k==='cv' && n.to==='Boolean') n=n.e;
    // A conversion that rounds or fails is part of the test.
    while (n.k==='cv') n=variant || n.implicit && isNumber(typeOf(n.e)) ? n.e : cast(n.to,n.e);
    return {yes:n,variant,turned};
  }
  // Operators on numbers get False for a Null, or fail, before the text does. The
  // end of an And or Or is the same, but not that of any other operator.
  function early(n, inside=false) {
    if (n.k==='not') return early(n.e,true);
    if (n.k!=='bin' || n.op==='Is') return inside && nullable(n);
    if (n.any) return inside;
    if (n.t==='Variant') return true;
    const more=!/^(?:And|Or)$/.test(n.op), part=x=>x.k==='bin' || x.k==='not' ? early(x,inside||more) : nullable(x);
    return part(n.a) || part(n.b);
  }
  // --- the instructions with a meaning of their own ----------------------
  const channel=n=>'#'+show(n);
  function special() {
    const mn=insn.mn, cat=insn.info.category, op=insn.ops;
    let m;
    if (cat==='bos') { boundary();return true; }
    // Kept Binary, a comparison of the Text form does not mean what the line says.
    if (ctx.options.mixed && textCompare(mn)) flag('unproven-line');
    if ((m=mn.match(binaries))) return operate(m);
    if ((m=mn.match(/^Between(Text)?(UI1|I2|I4|R4|Cy|Var|Str)$/))) {
      const [hi,lo,x]=operands().map(e=>e.n), t=suffix[m[2]];
      for (const n of [hi,lo,x]) want(n,t==='Single'?'':t,2);
      push({...binary('And',binary('>=',x,lo,'Boolean',t),binary('<=',x,hi,'Boolean',t),'Boolean'),any:m[2]==='Var'});
      return true;
    }
    if (mn==='ObjIs') { const [b,a]=operands().map(e=>e.n);for (const n of [a,b]) want(n,'Object',3);push({k:'bin',op:'Is',a,b,t:'Boolean'});return true; }
    if ((m=mn.match(/^(Not|UMi)(UI1|I2|I4|R4|R8|Cy|Var)$/))) {
      const n=operands()[0].n, t=suffix[m[2]];
      if (m[1]==='UMi') want(n,/^(?:I2|I4|Cy)$/.test(m[2])?t:'',m[2]==='Cy'?3:2);
      let e;
      if (m[1]==='Not') e=not(n,t==='Variant'?'':t);
      else if (n.k==='lit' && typeof n.n==='number' && n.n>0 && !n.neg) e={...n,x:'-'+n.x,n:-n.n};
      else e=unary('-',n,t==='Single'?'Double':t);
      if (insn.info.pushes) { push(e,insn.info.pushes);tempValue(e); } else fpu.push(e);
      return true;
    }
    if ((m=mn.match(/^Fn(Abs|Fix|Int|Sgn|LenB|Len)(UI1|I2|I4|R4|R8|Cy|Var|Str)$/))) {
      const n=operands()[0].n, t=suffix[m[2]];
      want(n,m[2]==='R4'||m[2]==='R8'?'':t,3);
      // Len of a number is the size of its variable.
      const e=call(m[1],[/^Len/.test(m[1])&&n.k==='cv'&&!n.implicit?n:received(n)],/^Len/.test(m[1])?m[2]==='Var'?'Variant':'Long':m[1]==='Sgn'?'Integer':typeOf(n)||t,{pure:!hasCall(n)});
      if (n.k==='cv' && !/^Len/.test(m[1])) e.args=[n];
      if (/^(?:Abs|Fix|Int)$/.test(m[1])) e.calc=t==='Single'?'Double':t;
      if (insn.info.pushes) { push(e,insn.info.pushes);tempValue(e); } else fpu.push(e);
      return true;
    }
    if (cat==='convert' && conversion()) return true;
    if (/^F?ree1?(?:Str|Var|Ad)$/.test(mn) || /^FFree/.test(mn)) { for (const o of op) for (const v of o.list||[o.v]) release(v);return true; }
    if (/^(?:Free(?:Str|Var|Ad)NoPop|EraseNoPop|AryUnlock|GetLastError|SetLastError|Destruct\w+|AddRef|VerifyVarObj|VerifyPVarObj|HardType|ZeroRetVal\w*|InputDone)$/.test(mn)) return true;
    // Option Base 1 moves the bounds of Array(...), but not of VBA.Array(...).
    if (mn==='ArrayRebase1Var') {
      const made=bare(stack.at(-1)?.n||hole());
      if (made.k==='call' && made.name==='VBA.Array') made.name='Array'; else flag('unproven-line');
      return true;
    }
    if (mn==='AryLock') return true;
    if (mn==='AryDescTemp') return true;
    if (/^PopTmpLdAd/.test(mn)) {
      const e=operands()[0];
      temps.set(op[0].v,e.n);
      push(e.n,1);
      stack.at(-1).copy=true;
      return true;
    }
    if (/^PopFPR[48]$/.test(mn)) { push(popFpu(),insn.info.pushes);return true; }
    if (mn==='PopAdLd4') { push(pop().n);return true; }
    if (mn==='PopAdLdVar') { push(pop().n,4);return true; }
    if (mn==='PopAd') {
      const n=pop().n, kept=[...temps].find(([,e])=>e===n);
      // The value stays readable in its frame slot.
      if (kept) { if (hasCall(n) && n.k==='call') pending.push({n,va:insn.va,at,off:kept[0],issues:[]}); }
      else { const c=report(n);if (c) emit(c); }
      return true;
    }
    if (mn==='LdStkRf') return false;
    if (mn==='New') { push(made(op[0].v));return true; }
    if ((m=mn.match(/^NewIfNull(Pr|Ad|Rf)$/))) {
      const e=pop(), cls=made(op[0].v), n=automatic(e.n,cls);
      if (m[1]==='Pr') pr=n; else push(n);
      return true;
    }
    if (mn==='FnLBound' || mn==='FnUBound') {
      const [dim,array]=operands().map(e=>e.n), a=bare(array);
      if (a.k==='var') a.v.isArray=true;
      push(call(mn.slice(2),bare(dim).n===1?[a]:[a,received(dim)],'Long',{pure:true}));
      return true;
    }
    if ((m=mn.match(/^FnInStr(B?)4(Var)?$/))) {
      const [mode,b,a,from]=operands().map(e=>e.n), c=binaryMode(mode), first=bare(from).n===1;
      const e=call(library('InStr'+m[1]),[...(first&&c?[]:[received(from)]),received(a),received(b),...(c?[]:[received(mode)])],m[2]?'Variant':'Long',{pure:!hasCall(a)&&!hasCall(b)});
      if (!m[2]) for (const n of [a,b]) want(n,'String',3);
      push(e);tempValue(e);
      return true;
    }
    if ((m=mn.match(/^FnStrComp3(Var)?$/))) {
      const [mode,b,a]=operands().map(e=>e.n);
      const e=call(library('StrComp'),[received(a),received(b),...(binaryMode(mode)?[]:[received(mode)])],m[1]?'Variant':'Integer',{pure:!hasCall(a)&&!hasCall(b)});
      if (!m[1]) for (const n of [a,b]) want(n,'String',3);
      push(e);tempValue(e);
      return true;
    }
    if ((m=mn.match(/^Mid(B?)(?:Str|Var|StrB)$/)) || mn==='MidBStr') {
      const [value,len,from,dst]=operands().map(e=>e.n);
      const whole=[0x3FFFFFFF,0x7FFFFFFF].includes(bare(len).n);
      want(dst,/Var/.test(mn)?'Variant':'String',4);
      emit(()=>`Mid${/^MidB/.test(mn)?'B':''}(${show(dst)}, ${show(received(from))}${whole?'':', '+show(received(len))}) = ${show(received(value))}`);
      return true;
    }
    if (mn==='Erase' || mn==='EraseDestruct' || mn==='EraseDestrKeepData') {
      const e=pop();
      if (bare(e.n).k==='array') { release(e.slot);return true; }
      if (e.slot!==undefined && isTemp(e.slot)) return true;
      if (e.n.k==='var') e.n.v.isArray=true;
      emit(()=>'Erase '+show(e.n));
      return true;
    }
    if (/^Redim/.test(mn)) return redim();
    if (mn==='ParmAry1St') {
      const value=pop().n, arr=temps.get(op[0].v);
      if (arr?.k!=='array') return false;
      if (op[1].v>=mostItems) return false;
      arr.items[op[1].v]=value;
      return true;
    }
    if (mn==='CopyBytes' || mn==='CopyBytesZero' || mn==='AssignRecord') {
      const dst=pop(), src=pop().n;
      if (dst.slot!==undefined && isTemp(dst.slot)) { temps.set(dst.slot,src);return true; }
      const size=mn==='AssignRecord'?0:op[0].v;
      if (size && dst.n.k==='var') dst.n.v.size=size;
      if (dst.n.k==='var') dst.n.v.record=true;
      assign(dst.n,src,{});
      return true;
    }
    if (/^CStr2(Ansi|Uni)$/.test(mn) || /^CRec(2Ansi|2Uni|Ansi2Uni|Uni2Ansi)$/.test(mn) || /^CStrAry2/.test(mn)) return marshal();
    if (cat==='branch_cond' && /^Branch/.test(mn)) {
      const n=pop().n, to=op[0].target, direct=bare(n);
      // A Boolean takes two bytes; a test of four bytes compares a number with zero.
      if (direct.k==='var' && !/Var/.test(mn) && /:2u?$/.test(insns[at-1]?.info?.movement||'')) direct.v.vote('Boolean',2);
      else if (direct.k==='field') direct.t=direct.t==='Integer'?'Boolean':direct.t;
      const {yes,variant,turned}=tested(n,mn), no=negate(yes), jumpWhenTrue=/^BranchT/.test(mn)!==turned, exact=jumpWhenTrue?'cond':'not';
      settle();
      add({op:'if',va:insn.va,to,cond:()=>show(jumpWhenTrue?yes:no),not:()=>show(jumpWhenTrue?no:yes),...(direct.k==='var'?{value:true}:{}),
        only:()=>{ if (!variant && early(yes)) doubts.add('unproven-line');return variant && !/^(?:bin|lit)$/.test(under(yes).k) || nullable(yes) ? exact : ''; }});
      boundary();
      return true;
    }
    if (mn==='Branch' || /^ExitFor/.test(mn)) { boundary();add({op:'goto',va:insn.va,to:op.at(-1).target});return true; }
    if (mn==='Gosub') { boundary();add({op:'gosub',va:insn.va,to:op[0].target});return true; }
    if (mn==='Return') { boundary();add({op:'return',va:insn.va});return true; }
    if (mn==='OnGoto' || mn==='OnGosub') { const n=want(received(pop().n),'Integer');settle();add({op:'on',va:insn.va,index:()=>show(n),targets:op[0].list,gosub:mn==='OnGosub'});return true; }
    if (mn==='OnErrorGoto') { boundary();const v=op[0].v;add({op:'onerror',va:insn.va,mode:v===0xFFFF?'next':v===0xFFFE?'0':'goto',to:v>=0xFFFE?-1:op[0].target});return true; }
    if (mn==='Resume') { boundary();const v=op[0].v;add({op:'resume',va:insn.va,mode:v===0xFFFF?'next':v===0xFFFE?'retry':'label',to:v>=0xFFFE?-1:op[0].target});return true; }
    if (cat==='return') { boundary();add({op:'goto',va:insn.va,to:-1,exit:true});return true; }
    if ((m=mn.match(/^For(Step)?(UI1|I2|I4|R4|R8|Cy|Var)$/))) {
      const list=operands().map(e=>m[2]==='R4'?unmarked(e.n):e.n), step=m[1]?list.shift():null, [limit,counter,from]=list, t=suffix[m[2]];
      if (counter.k==='var') { const own=counter.v;own.vote(t,t==='Double'?0.9:3);if (t==='Integer') own.prove(t);if (typeOf(from)==='Date') own.vote('Date',4); }
      // The compiler converts all of them to the type of the counter.
      const width={I2:2,R8:8,Cy:8}[m[2]];
      for (const n of [from,limit,step]) if (n) {
        if (t==='Currency') want(n,t,3);
        else if (width) { evidence(cellOf(counter),n,{width,fpu:width===8});want(n,t,1); }
      }
      if (counter.k==='var') ctx.stored.add(counter.off);
      settle();
      add({op:'for',va:insn.va,counter:()=>show(counter),from:()=>show(received(from)),limit:()=>show(received(limit)),step:()=>step?show(received(step)):'',exit:op.at(-1).target});
      return true;
    }
    if (/^NextEach/.test(mn)) { const n=pop().n;settle();add({op:'nexteach',va:insn.va,item:()=>show(n),body:op.at(-1).target,after:insn.va+insn.len});return true; }
    if (/^Next/.test(mn)) { const n=pop().n;settle();add({op:'next',va:insn.va,counter:()=>show(n),body:op.at(-1).target,after:insn.va+insn.len});return true; }
    if (/^ForEach/.test(mn)) {
      const [item,list]=operands().map(e=>e.n);
      if (item.k==='var') { item.v.vote(/(?:Var|VarFree)$/.test(mn)?'Variant':'Object',5);ctx.stored.add(item.off); }
      if (bare(list).k==='var') { if (/Ary/.test(mn)) list.v.isArray=true; else if (/Coll/.test(mn)) want(list,'Object',2); }
      settle();
      add({op:'foreach',va:insn.va,item:()=>show(item),list:()=>show(list),exit:op.at(-1).target});
      return true;
    }
    if (mn==='Error') { const n=received(pop().n);emit(()=>'Error '+show(n));return true; }
    if (mn==='End' || mn==='Stop') { boundary();stmt(()=>mn);return true; }
    if (mn==='CheckType' || mn==='CheckTypeVar') {
      const n=pop().n, p=calls.pool(proc,op[0].v), name=p?.type?calls.typeName(p.type):'';
      if (!name) flag('unresolved-expression');
      push({k:'typeof',e:n,name:name||'?',t:'Boolean'});
      return true;
    }
    if (mn==='CastAd' || mn==='CastAdVar') {
      const n=pop().n, p=calls.pool(proc,op[0].v);
      push(p?.type?{k:'wrap',e:bare(n),cls:p.type,t:'Object'}:n);
      return true;
    }
    if (mn==='RaiseEvent') {
      const id=op[0].v, args=popSlots(4*op[1].v).map(e=>plain(e.n)).reverse(), ev=ctx.eventName(id), name=ev?.name;
      if (!ev?.named) flag('generated-event');
      // The handler gets the type of a conversion, unless the event declares another one.
      const sent=(a,t)=>t && t!=='Variant' ? received(typed(a),t) : received(a);
      emit(()=>'RaiseEvent '+(name||'Event_'+id)+(args.length?'('+args.map((a,i)=>show(sent(a,ev?.params?.[i]?.type))).join(', ')+')':''));
      return true;
    }
    if (mn==='Assert') { const n=pop().n;emit(()=>'Debug.Assert '+show(n));return true; }
    if (/^ImpAdCall/.test(mn)) { if (/CbFrame/.test(mn) || !op.some(o=>o.k==='x')) return false;direct();return true; }
    if (/^Late|^VarLate/.test(mn) || mn==='FLdLateIdUnkVar') { if (mn==='FLdLateIdUnkVar' || !op.some(o=>o.k===(/LateMem/.test(mn)?'s':'4'))) return false;late();return true; }
    if (/^(?:This)?VCall/.test(mn)) {
      if (/CbFrame/.test(mn)) return false;
      const own=/^This/.test(mn), o=op[0], receiver=own?me():pr;
      let type=o.k==='v'?calls.pool(proc,o.v2)?.type||null:null;
      if (own || isMe(receiver)) type=calls.me(proc)||type;
      // The interface of a control array does not say what its elements are.
      const cls=classOf(receiver||hole());
      if (!type || type.name==='ControlArray' && cls?.array) type=cls;
      if (type && receiver) setClass(receiver,type);
      if (receiver?.k==='var' && o.k==='v') receiver.v.typed=true;
      const ret=insn.info.fpuPush==='c'?'fpu':insn.info.pushes?'push':null;
      member(receiver,type,o.v,{ret,width:insn.info.pushes||1});
      return true;
    }
    if (/^(?:Print|Write|Input)(?:File|Object)$/.test(mn)) { printing();return true; }
    if (cat==='io' || mn==='SeekFile' || mn==='NameFile') return files();
    return false;
  }
  // Variant operators build their result in a frame slot, too.
  function tempValue(n) { const o=insn.ops.find(x=>x.k==='a');if (o) temps.set(o.v,n); }
  function operate(m) {
    const [,name,,kind,bool]=m, op=operators[name];
    let [b,a]=operands().map(e=>e.n);
    if (kind==='CyI2' ) { const x=operandsOrder(a,b);a=x[0];b=x[1]; }
    const logical=/^(?:And|Or|Xor|Eqv|Imp)$/.test(name);
    const domain={UI1:'Byte',I2:'Integer',I4:'Long',R4:'Double',R8:'Double',R8R8:'Double',R8I2:'Double',Cy:'Currency',CyI2:'Currency',CyR8:'Double',Var:'Variant',Str:'String'}[kind];
    const compare=/^(?:Eq|Ne|Lt|Le|Gt|Ge|Like)$/.test(name);
    if (!logical && kind!=='CyR8' && domain!=='Double' && !(kind==='CyI2')) for (const n of [a,b]) want(n,domain,compare&&domain==='Integer'?1:2);
    // Eight bytes from the stack that are no Double: only a Currency.
    if (/^Cy/.test(kind)) want(a,'Currency',3);
    if (kind==='Cy') want(b,'Currency',3);
    let t='';
    if (logical) {
      const known=[a,b].map(typeOf);
      if (known.every(x=>x==='Boolean')) t='Boolean';
      else if (known.includes('Boolean') && known.includes('Integer')) {
        // A Boolean variable looks like an Integer until it meets a comparison.
        const other=known[0]==='Boolean'?b:a;
        if (bare(other).k==='var') want(other,'Boolean',2);
        t='Boolean';
      }
    }
    // A Boolean compared with 0 or -1 reads as True or False.
    if (compare && kind==='I2') {
      const fix=(x,y)=>y.k==='lit' && (y.n===0||y.n===-1) && typeOf(x)==='Boolean' ? lit(y.n?'True':'False','Boolean',y.n) : y;
      [a,b]=[fix(b,a),fix(a,b)];
    }
    // And, Or and Xor give the same bits in every width.
    const calc=logical ? /^(?:Eqv|Imp)$/.test(name) && kind!=='Var' ? domain : '' : compare && kind==='CyR8' ? 'Mixed' : domain;
    const e=binary(op,a,b,compare?'Boolean':t||(kind==='Var'?'Variant':''),calc);
    if (kind==='Var' && !bool) e.t=compare?'Boolean':'Variant';
    if (kind==='Var' && compare) e.any=true;
    if (insn.info.pushes) { push(e,insn.info.pushes);tempValue(e); } else fpu.push(e);
    return true;
  }
  const operandsOrder=(a,b)=>[a,b];
  function conversion() {
    const mn=insn.mn;
    let m;
    if (/^CVar(?:Ad|Unk|AryVarg|AryUdt|Udt|DateVar)$/.test(mn)) {
      const e=pop();
      if (e.n.k==='var' && mn==='CVarAd') e.n.v.vote('Object',2);
      push(e.n);tempValue(e.n);
      return true;
    }
    if (mn==='CVarRef' || mn==='CVarRefUdt') { const e=pop();const vt=insn.ops[1].v&0x3FFF;if (mn==='CVarRef'&&!(vt&0x2000)) want(e.n,vartype(vt),6);push(e.n);tempValue(e.n);return true; }
    if (mn==='CDargRef' || mn==='CDargRefUdt') { const e=pop();if (mn==='CDargRef'&&!(insn.ops[0].v&0x2000)) want(e.n,vartype(insn.ops[0].v&0xFFF),6);push(e.n,4);return true; }
    if (mn==='CVarErrI4') { const e=pop(), n=bare(e.n), v=call('CVErr',[typeof n.n==='number'?integer(n.n&0xFFFF,'Integer'):received(e.n)],'Variant',{pure:true});push(v);tempValue(v);return true; }
    if (/^(?:CAdVar|CUnkVar|CRefVarAry|CExtInstUnk)$/.test(mn)) { push(received(pop().n));return true; }
    if (mn==='CStr2Vec' || mn==='CVar2Vec') { temps.set(insn.ops[0].v,received(pop().n));return true; }
    if (mn==='CVec2Var') { temps.set(insn.ops[0].v,loadSlot(insn.ops[1].v));return true; }
    if (/^CStr2|^CStrAry2|^CRec/.test(mn)) return false;
    if (mn==='CSng') { fpu.push(convert('Single',popFpu(),'Double'));return true; }
    if ((m=mn.match(/^(Fn)?C(VarBool|Str|Date|Var|Bool|Byte|Int|Lng|Sng|Dbl|Cur|UI1|I2|I4|Cy|R4|R8)(UI1|I2|I4|R4|R8|Cy|VarTmp|VarVal|VarNull|Var|Str|Bool|Date)$/))) {
      const to={VarBool:'Variant',Str:'String',Date:'Date',Var:'Variant',Bool:'Boolean',Byte:'Byte',Int:'Integer',Lng:'Long',Sng:'Single',Dbl:'Double',Cur:'Currency',UI1:'Byte',I2:'Integer',I4:'Long',Cy:'Currency',R4:'Single',R8:'Double'}[m[2]];
      const fromVar=/^Var/.test(m[3]), from=fromVar?'Variant':suffix[m[3]];
      let e, n=operands()[0].n;
      // Nobody converts a value twice without a word in the source. The first conversion rounds to four
      // digits or, in a Variant, decides what the program finds there.
      if (n.k==='cv' && to==='Variant') n=kept(n);
      else if (n.k==='cv' && n.implicit && (n.to==='Currency' || typeOf(n.e)==='Variant')) n={...n,implicit:false};
      // The name tells what the Variant or the text is made from.
      const wide=!fromVar && /^R[48]$/.test(m[3]) && /^(?:Variant|String)$/.test(to) && (n.k!=='lit' || from==='Double') ? from : '';
      if (wide && written(n)===(wide==='Double'?'Single':'Double')) n=kept(n,wide);
      if (m[2]==='VarBool') {
        if (bare(n).k==='var') want(n,'Boolean',4);
        e=n.k==='lit'&&typeof n.n==='number'?lit(n.n?'True':'False','Boolean',n.n):n;
      } else if (to==='Variant') {
        if (from==='Date') { if (bare(n).k==='var') want(n,'Date',5); }
        else if (n.k==='var' && !['Double','Single'].includes(from) && !(from==='Integer'&&typeOf(n)==='Boolean')) want(n,from,from==='Long'?1:2);
        e=n.raw!==undefined&&from!=='Currency'?{...real(n.raw),own:true}:n.k==='lit'&&typeof n.n==='number'&&isNumber(from)&&from!=='Currency'&&/^-?[\d.E+-]+$/.test(n.x)?{...n,t:from,own:true}:n;
        if (from==='Date' && n.k==='lit' && typeof n.n==='number' && n.t!=='Date') e=date(n.raw??n.n);
      } else if (m[1] && fromVar) e=cast(to,received(n));
      else if (to==='Date') e=n.k==='lit'&&typeof n.n==='number'?date(n.n):n.k==='cv'||fromVar||m[3]==='Str'?convert('Date',n,from):dated(n);
      else if (to==='Double' || to==='Single') {
        // The table shares R4 and R8 names between handlers of either width. For a
        // Variant it has them the other way round: CR4Var fills Double places and
        // CR8Var only those of a Single.
        const own=typeOf(n), width=fromVar && !m[1] ? {Single:'Double',Double:'Single'}[to] : to;
        if (isNumber(own) && (own==='Single'||own==='Double'||own==='Date')) e=width==='Single'&&own==='Double'?convert('Single',n,'Double'):n;
        else e=convert(m[1]?to:'Double',n,from==='Integer'&&own==='Byte'?'Byte':from);
      } else {
        const own=worked(n), real=['Single','Double','Date'].includes(own);
        if (from==='String' || from==='Currency' || from==='Variant') want(n,from,3);
        else if (n.k==='var' && (from==='Long') && !real) want(n,from,1);
        e=to==='Boolean'?(own==='Boolean'?n:convert(to,n,own||from)):convert(to,n,isNumber(own)&&!(real&&from==='Integer')?own:from);
        if (to==='String' && from==='Date') want(n,'Date',4);
      }
      // Only a function in the source makes this kind of instruction.
      if (m[1] && !fromVar) {
        if (e.k==='cv') e={...e,implicit:false};
        else if (to==='Double' && /^(?:Single|Date)$/.test(typeOf(e)) && e.k!=='lit') e={k:'cv',to,t:to,e,implicit:false};
      }
      if (insn.info.pushes) { push(e,insn.info.pushes);tempValue(e); } else fpu.push(e);
      return true;
    }
    return false;
  }
  // A sum has the type of its instruction: i + 2& is a Long, however small the constant.
  const worked=n=>/^(?:Byte|Integer|Long)$/.test(n.calc) && typeOf(n)!=='Boolean' ? n.calc : typeOf(n);
  // Date arithmetic is rounded back to a Date; the sum stays as written. A
  // variable that is converted is no Date itself.
  const dated=n=>n.k==='var'||n.k==='field'?convert('Date',want(n,'Double',4),'Double'):{...n,t:'Date',dated:true};
  function made(index) {
    const p=calls.pool(proc,index), name=p?.type?calls.typeName(p.type):'';
    const global=p?.type?.name==='VBGlobal';
    if (!name && !global) flag('unresolved-expression');
    return {k:'new',name:name||(global?'VBGlobal':'?'),cls:p?.type||null,t:'Object'};
  }
  // "As New" variables are created at each use; the runtime's own global
  // object and a form's default instance are never written in the source.
  function automatic(n, cls) {
    if (/^_?(?:VB)?Global$/i.test(cls.name)) return {k:'implicit',cls:cls.cls};
    if (n.k==='var' && n.v.va!==undefined && ctx.defaultInstance(cls.cls)) return {k:'field',base:{k:'implicit'},name:cls.name,cls:cls.cls,t:'Object'};
    if (n.k==='var') { n.v.asNew=cls.name;n.v.vote('Object',6);if (cls.cls) n.v.cls=cls.cls; }
    return n;
  }
  function redim() {
    const [dims,vt]=insn.ops.map(o=>o.v), preserve=/Preserve/.test(insn.mn), dst=pop();
    const list=popSlots(2*Math.max(1,dims)).map(e=>received(e.n)).reverse();
    if (dst.slot!==undefined && isTemp(dst.slot)) {
      const last=bare(list[1]||hole()).n, count=Number.isInteger(last) && last>=0 && last<mostItems ? last+1 : 0;
      temps.set(dst.slot,{k:'array',items:Array(count).fill(missing()),t:'Variant'});
      return true;
    }
    if (dims<1) return false;
    // An element size that does not belong to the type means a record.
    const variant=/Var/.test(insn.mn), size=insn.ops[2]?.v, own=vartype(vt), t=own!=='record' && size && bytesOf[own]!==size ? 'record' : own;
    if (dst.n.k==='var' && !variant) { dst.n.v.isArray=true;if (t==='record') { dst.n.v.records=true;dst.n.v.elementBytes=size; } else if (t) dst.n.v.element=t; }
    if (variant) want(dst.n,'Variant',6);
    const bounds=[];
    for (let i=0;i<dims;i++) bounds.push([list[2*i]||hole(),list[2*i+1]||hole()]);
    emit(()=>`ReDim ${preserve?'Preserve ':''}${show(dst.n)}(${bounds.map(([lo,hi])=>zero(lo)&&!ctx.options.base?show(hi):show(lo)+' To '+show(hi)).join(', ')})`);
    return true;
  }
  // Declare arguments travel through an ANSI copy, and back after the call.
  function marshal() {
    const dst=pop(), src=pop();
    if (/2Ansi$/.test(insn.mn)) {
      if (dst.slot!==undefined) temps.set(dst.slot,src.n);
      if (/^CStr/.test(insn.mn)) want(src.n,'String',4);
      return dst.slot!==undefined;
    }
    if (bare(dst.n)===bare(src.n) || show(dst.n)===show(src.n)) return true;
    if (dst.slot!==undefined && isTemp(dst.slot)) { temps.set(dst.slot,src.n);return true; }
    assign(dst.n,src.n,{});
    return true;
  }
  const chan=[];
  function files() {
    const mn=insn.mn, op=insn.ops;
    let m;
    if (mn==='OpenFile') {
      const [len,num,path]=operands().map(e=>received(e.n)), v=op[0].v;
      const mode={1:'Input',2:'Output',4:'Random',8:'Append',32:'Binary'}[v&0xFF];
      const access={0:'',0x100:' Access Read',0x200:' Access Write',0x300:' Access Read Write'}[v&0xF00];
      const lock={0:'',0x1000:' Lock Read Write',0x2000:' Lock Write',0x3000:' Lock Read',0x4000:' Shared'}[v&0xF000];
      if (!mode || access===undefined || lock===undefined || v&~0x7FFF) return untranslated(' ('+[path,num,len].map(n=>show(n)).join(', ')+')'),true;
      want(path,'String',3);want(num,'Integer',1);
      emit(()=>`Open ${show(path)} For ${mode}${access}${lock} As ${channel(num)}${len.n===-1||len.n===255?'':' Len = '+show(len)}`);
      return true;
    }
    if (mn==='Close') { const n=received(pop().n);emit(()=>'Close '+channel(n));return true; }
    if (mn==='CloseAll') { emit(()=>'Close');return true; }
    if (mn==='SeekFile') { const [pos,num]=operands().map(e=>received(e.n));emit(()=>`Seek ${channel(num)}, ${show(pos)}`);return true; }
    if (mn==='NameFile') { const [to,from]=operands().map(e=>received(e.n));emit(()=>`Name ${show(from)} As ${show(to)}`);return true; }
    if (mn==='LineInputStr' || mn==='LineInputVar') {
      const [dst,num]=operands().map(e=>received(e.n));
      want(dst,mn==='LineInputStr'?'String':'Variant',5);
      emit(()=>`Line Input ${channel(num)}, ${show(dst)}`);
      return true;
    }
    if (mn==='LockFile') {
      const [end,from,num]=operands().map(e=>received(e.n)), v=op[0].v, verb=v&1?'Unlock':'Lock';
      if (v&~7) return untranslated(' ('+[num,from,end].map(n=>show(n)).join(', ')+')'),true;
      const range=v&4?', '+'{from}':v&2?', {from} To {end}':'';
      if (v&2) flag('unresolved-expression');
      emit(()=>`${verb} ${channel(num)}${range.replace('{from}',()=>show(from)).replace('{end}',()=>show(end))}`);
      return true;
    }
    if ((m=mn.match(/^(Get|Put)Rec(FxStr|Owner|Own)?([34])$/))) {
      const list=operands().map(e=>received(e.n));
      const size=m[2]!=='Own' && m[2]!=='Owner' ? bare(list.shift()).n : 0;
      const [data,record,num]=m[3]==='4'?list:[list[0],null,list[1]], v=data.k==='var' ? data.v : null;
      // The length is the only thing here that tells what the variable is.
      if (v && m[2]==='FxStr' && size>0) { v.known='String';v.fixed=size; }
      else if (v && !v.known && !v.record && size>0 && !Object.values(bytesOf).includes(size)) { v.record=true;v.bytes=size; }
      emit(()=>{
        // What the file holds depends on every byte of the variable.
        if (v && !ctx.whole(v)) doubts.add('unproven-line');
        return `${m[1]} ${channel(num)}, ${record?show(record):''}, ${show(data)}`;
      });
      return true;
    }
    if (mn==='PrintChan' || mn==='WriteChan' || mn==='Input') { chan.length=0;chan.push({verb:mn==='Input'?'Input':mn==='WriteChan'?'Write':'Print',num:received(pop().n),out:[]});return true; }
    if ((m=mn.match(/^PrintItem(Comma|Semi|NL)$/)) && chan[0]) { chan[0].out.push([received(pop().n),{Comma:',',Semi:';',NL:''}[m[1]]]);if (m[1]==='NL') endPrint();return true; }
    if (mn==='PrintComma' && chan[0]) { chan[0].out.push([null,',']);return true; }
    if ((mn==='PrintSpc' || mn==='PrintTab') && chan[0]) { chan[0].out.push([call(mn.slice(5),[received(pop().n)]),';']);return true; }
    if ((mn==='PrintNL' || mn==='PrintEos')) { if (chan[0]) endPrint();return true; }
    if (/^InputItem/.test(mn) && chan[0]) { const c=chan[0], n=pop().n;want(n,suffix[mn.slice(9)],5);emit(()=>`Input ${channel(c.num)}, ${show(n)}`);return true; }
    return false;
  }
  function endPrint() {
    const c=chan.pop();
    emit(()=>`${c.verb} ${channel(c.num)}, ${c.out.map(([n,s],i)=>(n?show(n):'')+(c.verb==='Write'?(i<c.out.length-1?', ':''):s?s+(i<c.out.length-1?' ':''):'')).join('')}`.trimEnd());
  }

  // --- the walk ----------------------------------------------------------
  for (at=0;at<insns.length;at++) {
    insn=insns[at];
    if (ctx.targets.has(insn.va)) {
      boundary();
      pr=null;
      temps.clear();
      items.push({op:'label',va:insn.va});
    }
    if (frame.lines.has(insn.va-start)) {
      boundary();
      items.push({op:'line',va:insn.va,number:frame.lines.get(insn.va-start)});
    }
    if (!insn.info) { boundary();stmt(()=>"' "+insn.mn+' '+insn.len+' bytes',insn.va,{comment:true,issues:['untranslated-instruction']});continue; }
    if (ctx.skip.has(at)) continue;
    // No source line is that long. The value is given up, not the procedure.
    const top=stack.at(-1);
    if (top && tooLarge(top.n)) { top.n=hole();flag('unresolved-expression'); }
    if (fpu.length && tooLarge(fpu.at(-1))) { fpu[fpu.length-1]=hole();flag('unresolved-expression'); }
    const depth=stack.length, floatsBefore=fpu.length;
    if (special()) continue;
    const moves=insn.info.movement ? insn.info.movement.split('+') : [];
    if (moves.length && moves.every(token=>moveValue(token))) continue;
    // Nothing above knows this instruction. Keep the stacks as the table says.
    void depth; void floatsBefore;
    untranslated();
    if (/>pr/.test(insn.info.object)) pr=hole();
    const count=n=>/^count|^pairs|^variants|^bytes|^arg_bytes/.test(n);
    if (count(insn.info.extra) || insn.info.extra==='callee') stack.length=0;
    else for (const w of insn.info.popped) { if (w==='f') fpu.pop(); else stack.pop(); }
    if (insn.info.pushes) push(hole(),insn.info.pushes);
    if (/^\d+$/.test(insn.info.fpuPush)) for (let i=0;i<+insn.info.fpuPush;i++) fpu.push(hole());
  }
  insn=insns.at(-1);
  if (insn) boundary();
  agree(same);
  return {items};
}

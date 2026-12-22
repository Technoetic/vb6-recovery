// Expression trees for the P-Code reader and their VB text. Nodes are printed
// late, when the types of the variables they name are known.
const level={'^':13,'*':11,'/':11,'\\':10,Mod:9,'+':8,'-':8,'&':7,'=':6,'<>':6,'<':6,'>':6,'<=':6,'>=':6,Like:6,Is:6,And:4,Or:3,Xor:2,Eqv:1,Imp:0};
const inverse={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>'};
const rank={Byte:1,Boolean:2,Integer:2,Long:3,Single:4,Double:5,Date:5,Currency:6};
export const isNumber=t=>rank[t]!==undefined;

export const lit=(x,t,n)=>({k:'lit',x,t,n});
export const hole=()=>({k:'hole'});
export const call=(name,args=[],t='',more={})=>({k:'call',name,args,t,...more});
export const typeOf=n=>n.k==='var' ? n.v.type() || n.t || '' : n.k==='wrap' ? typeOf(n.e) : n.t||'';

export const quote=s=>{
  const parts=[];
  for (const p of String(s).split(/(\r\n|[\0-\x1F])/)) {
    if (!p) continue;
    const code=p.charCodeAt(0);
    parts.push(p==='\r\n'?'vbCrLf':code===9?'vbTab':code===10?'vbLf':code===13?'vbCr':code===0?'vbNullChar':code<32?`Chr$(${code})`:'"'+p.replace(/"/g,'""')+'"');
  }
  return parts;
};
export function text(s) {
  const parts=quote(s);
  return parts.length ? {k:'lit',x:parts.join(' & '),t:'String',prec:parts.length>1?7:20,s} : lit('""','String');
}
export function real(v, t='Double') {
  if (!Number.isFinite(v)) return hole();
  let x=String(+v.toPrecision(t==='Single'?7:15));
  if (t!=='Single') { if (+x!==v) x=String(v); }
  else for (let n=8;n<10 && Math.fround(+x)!==v;n++) x=String(+v.toPrecision(n));
  const short=t==='Single' && +x!==v;
  x=x.replace(/e\+?(-?)(\d+)/,'E$1$2').replace(/E(\d)/,'E+$1');
  const node=lit(x,t,v);
  if (Number.isInteger(v) && !/E/.test(x)) node.whole=true;
  // The nearest Single is not the number the digits say. Only its mark tells.
  if (short) node.short=true;
  return node;
}
// A place that holds a Single makes the same value of the digits alone.
export const unmarked=n=>n.k==='lit' && n.short ? {...n,short:false} : n;
export function currency(lo, hi) {
  const v=(BigInt(hi|0)<<32n)|BigInt(lo>>>0), neg=v<0n, a=neg?-v:v;
  const frac=String(a%10000n).padStart(4,'0').replace(/0+$/,'');
  return lit((neg?'-':'')+a/10000n+(frac?'.'+frac:'')+'@','Currency',Number(v)/10000);
}
// A constant in a Variant keeps its own type, and the program can ask for it.
// Digits alone are an Integer or a Long by their size, or a Double. So 7 as a
// Long needs its mark. -32768 is a Long and -2147483648 a Double when written out.
export function spelled(n) {
  const x=n.x, small=Math.abs(n.n)<32768;
  if (typeof n.n!=='number') return x;
  if (n.t==='Integer') return n.n===-32768?'&H8000':x;
  if (n.t==='Long') return n.n===-2147483648?'&H80000000':small?x+'&':x;
  if (n.t==='Byte') return `CByte(${x})`;
  if (n.t==='Single') return x+'!';
  return n.t==='Double' && n.whole ? x+'#' : x;
}
// Where only the value counts, a whole number stays plain.
const valued=n=>n.k==='lit' && n.own && /^(?:Byte|Integer|Long)$/.test(n.t) ? {...n,own:false} : n;
// VB dates count days from 1899-12-30; the time part always runs forward.
export function date(v) {
  if (!(Math.abs(v)<2958466)) return hole();
  const whole=Math.trunc(v), seconds=Math.round(Math.abs(v-whole)*86400), day=whole+(seconds===86400?1:0), s=seconds%86400;
  // A literal counts whole seconds. Any other value was a number in the source.
  if (Math.abs((day<0 ? day-s/86400 : day+s/86400)-v)>1e-8) return cast('Date',real(v));
  const d=new Date(Date.UTC(1899,11,30)+day*86400000);
  const two=n=>String(n).padStart(2,'0'), h=Math.floor(s/3600);
  const clock=`${h%12||12}:${two(Math.floor(s/60)%60)}:${two(s%60)} ${h<12?'AM':'PM'}`;
  const days=`${d.getUTCMonth()+1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
  return lit('#'+(day===0?clock:s?days+' '+clock:days)+'#','Date',v);
}

// How much text a tree prints and how deep it nests. A value that is used twice
// counts twice, so a short procedure can describe a text without end.
const children=n=>[n.a,n.b,n.e,n.base,n.obj,...n.args||[],...n.items||[],...n.list||[]].filter(x=>x && typeof x==='object');
export function measure(n) {
  if (!n || typeof n!=='object' || n.size && n.k!=='array') return n;
  let size=1, depth=0;
  for (const c of children(n)) { if (!c.size) measure(c);size+=c.size||1;depth=Math.max(depth,c.depth||0); }
  n.size=size;n.depth=depth+1;
  return n;
}
export const tooLarge=n=>measure(n)?.size>10000 || n?.depth>1200;

const effects=new Set(['call']);
export function hasCall(n) {
  if (!n || typeof n!=='object') return false;
  if (effects.has(n.k) && !n.pure) return true;
  return [n.a,n.b,n.e,n.base,n.obj,...(n.args||[]),...(n.items||[])].some(hasCall);
}
export function hasHole(n) {
  if (!n || typeof n!=='object') return false;
  return n.k==='hole' || [n.a,n.b,n.e,n.base,n.obj,...(n.args||[]),...(n.items||[])].some(hasHole);
}

// The type VB gives an operation from the types of its operands.
const small=/^(?:Byte|Boolean|Integer)$/;
function result(op, a, b) {
  const any=(...t)=>t.includes(a)||t.includes(b);
  if (op==='&' || op==='+' && a==='String' && b==='String') return 'String';
  if (any('Variant')) return 'Variant';
  if (any('String') && [a,b].every(t=>t==='String' || isNumber(t))) return op==='\\'||op==='Mod' ? 'Long' : 'Double';
  if (!isNumber(a) || !isNumber(b)) return a && b ? 'Variant' : '';
  const least=small.test(a) && small.test(b) ? a==='Byte' && b==='Byte' ? 'Byte' : 'Integer' : '';
  if (op==='^') return 'Double';
  if (op==='/') return any('Single') && !any('Long','Double','Date','Currency') ? 'Single' : 'Double';
  if (op==='\\' || op==='Mod') return least || 'Long';
  if (any('Date')) return op==='*' || op==='-' && a===b ? 'Double' : 'Date';
  if (any('Currency')) return op==='*' && any('Single','Double') ? 'Double' : 'Currency';
  return any('Double') || any('Single') && any('Long') ? 'Double' : any('Single') ? 'Single' : any('Long') ? 'Long' : least;
}
const sized=n=>n.k==='lit' && n.t==='Long' && Math.abs(n.n)<32768 && !/&$/.test(n.x) ? 'Integer' : typeOf(n);
export const natural=(op,a,b)=>result(op,sized(a),sized(b));

const digits=n=>n.own ? spelled(n) : n.whole && n.need ? n.x+'#' : n.short ? n.x+'!' : n.x;
const marks={'&':'Long','!':'Single','#':'Double','@':'Currency'};
// The type VB reads from a constant: its mark, else its size. -32768 is minus
// 32768 and so a Long.
function writtenType(x) {
  const hex=/^&H([0-9A-F]+)(&?)$/.exec(x), v=Math.abs(+x);
  if (hex) return hex[2] || hex[1].length>4 ? 'Long' : 'Integer';
  return x.startsWith('CByte(') ? 'Byte' : marks[x.at(-1)] || (/[.E]/.test(x) || v>2147483647 ? 'Double' : v>32767 ? 'Long' : 'Integer');
}
const counted=n=>n.k==='lit' && typeof n.n==='number' && /^(?:Byte|Integer|Long|Single|Double|Currency)$/.test(n.t);
// The type VB reads from the text of a value, whatever the instruction had.
export function reads(n) {
  switch (n.k) {
    case 'lit': return counted(n) ? writtenType(digits(n)) : n.t;
    case 'cv': return n.implicit ? reads(n.e) : n.to;
    case 'paren': return reads(n.e);
    case 'wrap': return n.t || reads(n.e);
    case 'un': { const t=n.calc ? single(n).t : reads(n.e);return small.test(t)?'Integer':t==='String'?'Double':t; }
    case 'bin': return n.calc ? carried(n).t || n.t || '' : n.t || '';
    case 'call': return n.calc ? single(n).t || n.t : n.t || '';
    default: return typeOf(n);
  }
}
// Other ways to write a constant, so that VB reads another type from it.
function spellings(n, to) {
  if (!counted(n)) return [];
  const plain=n.x.replace(/[&!#@]$/,''), real=/[.E]/.test(plain), as=(x,t=to)=>({...n,x,t,own:false,whole:false,need:false,short:false});
  if (to==='Double' && n.t==='Single') return [as(plain+'!','Single')];
  if (to==='Double') return real ? [as(plain)] : [as(plain),as(plain+'#')];
  if (to==='Currency') return /^-?\d+(?:\.\d{1,4})?$/.test(plain) ? [as(plain),as(plain+'@')] : [];
  if (real) return [];
  if (to==='Long') return [as(n.n===-2147483648?'&H80000000':plain),as(plain+'&')];
  return to==='Integer' ? [as(n.n===-32768?'&H8000':plain)] : [];
}
const caster={Byte:'CByte',Integer:'CInt',Long:'CLng',Single:'CSng',Double:'CDbl',Currency:'CCur',String:'CStr',Boolean:'CBool',Date:'CDate',Variant:'CVar'};
export const cast=(t,e)=>caster[t] ? call(caster[t],[e],t,{pure:!hasCall(e)}) : e;

// A conversion the compiler inserted. Widening is what VB does by itself; a
// narrowing one is printed unless the place that receives it converts anyway.
export function convert(to, e, from=typeOf(e)) {
  if (e.k==='hole') return e;
  if (e.k==='lit' && typeof e.n==='number' && e.t!=='Date' && rank[to]) {
    if (to==='Byte' || to==='Integer' || to==='Long') return Number.isInteger(e.n) ? {...e,t:to,own:false} : cast(to,e);
    if (to==='Boolean') return lit(e.n?'True':'False','Boolean');
    if (to==='Currency') return {...e,t:to,x:e.x.replace(/[#@]$/,''),own:false};
    if (to==='Single' && e.t!=='Single' && Number.isFinite(Math.fround(e.n)) && Math.fround(e.n)!==e.n) return real(Math.fround(e.n),to);
    return {...e,t:to,whole:Number.isInteger(e.n),own:false};
  }
  if (from===to) return e;
  return {k:'cv',to,t:to,e,implicit:(rank[from]||9)<(rank[to]||0) || to==='Variant' || from==='Variant'};
}
export const bare=n=>n.k==='cv' ? bare(n.e) : n;
// What is put into a Variant has the type of its conversion, and whoever gets the Variant sees that type.
// Only a member of known type gets a Variant that the compiler converted for it.
export const kept=(n,to=n.to)=>({k:'cv',to,t:to,e:n.k==='cv'&&to===n.to?n.e:n,implicit:false,kept:n.kept||n});
export const typed=n=>n.kept||n;
// For a place that converts by itself, such as an assignment.
export const received=(n,t='')=>n.k==='cv' && !n.kept && (!t || t===n.to || t==='Variant') ? bareOnce(n) : n;
const bareOnce=n=>n.e.k==='cv' && n.e.implicit ? n.e.e : n.e;

// Whether the text calculates as the instruction does. Two types that hold the
// same numbers compare alike, and the x87 stack does not tell Single from Double.
const floats=/^(?:Single|Double|Date)$/;
const exact=/^(?:Byte|Boolean|Integer|Long)$/;
function fits(op, calc, a, b, l, r) {
  if (level[op]===6) {
    const all=re=>re.test(a) && re.test(b), one=(x,y)=>a===x && y.test(b) || b===x && y.test(a);
    if (a==='Variant' || b==='Variant') return calc==='Variant';
    if (all(exact) || a==='String' && b==='String') return true;
    if (calc==='Variant') return a===b;
    if (calc==='Mixed') return one('Currency',/^(?:Single|Double)$/) || one('Currency',exact);
    if (calc==='Currency') return one('Currency',/^(?:Byte|Boolean|Integer|Long|Currency)$/) || one('Currency',floats) && [l,r].some(n=>counted(n) && Number.isInteger(+(n.n*10000).toPrecision(15)));
    return all(/^(?:Byte|Boolean|Integer|Long|Single|Double|Date)$/);
  }
  const t=result(op,a,b);
  if (/^(?:Eqv|Imp)$/.test(op)) return (a==='Byte' && b==='Byte')===(calc==='Byte');
  return calc==='Double' ? floats.test(t) : t===calc;
}
const known=t=>isNumber(t) || t==='Variant' || t==='String';
const narrower=(calc,t)=>/^(?:Byte|Integer|Long)$/.test(calc) && rank[t]>rank[calc];
// The operands as they have to be written: a mark on a constant if that is
// enough, else a conversion.
function carried(n) {
  const {op,calc,a,b}=n, ta=reads(a), tb=reads(b);
  const type=(x,y)=>level[op]===6 && x!=='Variant' && y!=='Variant' ? 'Boolean' : result(op,x,y);
  if (!calc || !known(ta) || !known(tb) || fits(op,calc,ta,tb,a,b)) return {a,b,t:type(ta,tb)};
  const to=calc==='Mixed' ? 'Currency' : calc, self={a:[a,ta],b:[b,tb]};
  const spell=x=>spellings(x,to).map(e=>[e,writtenType(e.x)]), force=(x,t)=>t===to ? [] : [[cast(to,x),to]];
  const A=spell(a), B=spell(b), ca=force(a,ta), cb=force(b,tb), pairs=[];
  const add=(xs,ys)=>{ for (const y of ys) for (const x of xs) pairs.push([x,y]); };
  add([self.a],B);add(A,[self.b]);add(A,B);
  if (a.k==='lit') { add([self.a],cb);add(ca,[self.b]); } else { add(ca,[self.b]);add([self.a],cb); }
  add(ca,B);add(A,cb);add(ca,cb);
  // A Date beside a Currency: only as a Double it is sure how VB compares them.
  if (calc==='Mixed') { add([self.a],[[cast('Double',b),'Double']]);add([[cast('Double',a),'Double']],[self.b]); }
  const hit=pairs.find(([x,y])=>fits(op,calc,x[1],y[1],x[0],y[0]));
  if (!hit) return {a,b,t:type(ta,tb),doubt:true};
  return {a:hit[0][0],b:hit[1][0],t:type(hit[0][1],hit[1][1]),doubt:hit.some(([e],i)=>e.k==='call' && e.args[0]===[a,b][i] && narrower(calc,[ta,tb][i]))};
}
// The same for the operand of a sign, of Not and of Abs, Int and Fix.
function single(n) {
  const e=n.k==='call' ? n.args[0] : n.e, t=reads(e), {calc}=n;
  const fit=n.k==='not' ? (t==='Byte')===(calc==='Byte') : calc==='Double' ? floats.test(t) : t===calc || calc==='Integer' && small.test(t);
  if (!known(t) || fit) return {e,t};
  const made=spellings(e,calc).find(x=>calc==='Double' ? floats.test(writtenType(x.x)) : writtenType(x.x)===calc);
  return made ? {e:made,t:calc==='Double'?writtenType(made.x):calc} : {e:cast(calc,e),t:calc,doubt:narrower(calc,t)};
}

export function binary(op, a, b, t, domain) {
  if (level[op]===undefined) return hole();
  const loose=n=>n.k==='cv' && (n.implicit || op==='&' && n.to==='String') ? n.e : n;
  let l=loose(a), r=loose(b);
  const compare=level[op]===6;
  if (compare) { l=valued(l);r=valued(r); }
  // Date arithmetic stays a Date unless the source took the number out of it.
  if (domain==='Currency') {
    if (typeOf(l)==='Date') l=cast('Double',l);
    if (typeOf(r)==='Date') r=cast('Double',r);
  }
  const calc=op==='&' || op==='Like' || domain==='String' ? '' : domain;
  return {k:'bin',op,a:l,b:r,t:compare?'Boolean':t||natural(op,l,r),calc};
}
export const unary=(op,e,calc)=>({k:'un',op,e,t:typeOf(e),calc});
export const not=(e,calc)=>({k:'not',e,t:typeOf(e),calc});
// The opposite of a branch condition. Not is bitwise, so it is only right for a
// Boolean; any other value is compared with zero.
export const negate=e=>({k:'neg',e});
// A test of a Variant fails for Null, and so does the opposite test. Every
// operator but Is hands a Null on.
export const nullable=n=>n.k==='bin' ? n.op!=='Is' && (!!n.any || n.t==='Variant' || nullable(n.a) || nullable(n.b)) :
  /^(?:cv|not|un|wrap|paren)$/.test(n.k) ? nullable(n.e) : typeOf(n)==='Variant';

function negated(e, min) {
  if (e.k==='cv') return negated(e.e,min);
  if (e.k==='neg') return shown(e.e,min);
  if (e.k==='not' && typeOf(e.e)==='Boolean') return shown(e.e,min);
  if (e.k==='bin' && inverse[e.op]) return shown({...e,op:inverse[e.op]},min);
  if (e.k==='lit' && /^(?:True|False)$/.test(e.x)) return e.x==='True'?'False':'True';
  const t=typeOf(e);
  if (e.k==='hole' || t==='Boolean') return shown(not(e),min);
  if (isNumber(t)) return shown({k:'bin',op:'=',a:e,b:lit('0','Integer',0),t:'Boolean'},min);
  return shown(not(cast('Boolean',e)),min);
}

const list=args=>{
  const out=args.map(a=>a.k==='missing'?'':a.name!==undefined&&a.k==='named'?a.name+':='+show(a.e):show(a));
  while (out.length && args[out.length-1].k==='missing') out.pop();
  return out.join(', ');
};
// Names of the flags that belong to what has been printed since the last clear.
// A member of a library that starts with _ is written in brackets.
const bracketed=name=>name.startsWith('_') ? '['+name+']' : name;
export const doubts=new Set();
function operand(n) {
  if (!n.calc) return n.e;
  const {e,doubt}=single(n);
  if (doubt) doubts.add('unproven-line');
  return e;
}
function shown(n, min=0) {
  const doubt=n?.doubt||n?.v?.doubt;
  if (doubt) doubts.add(doubt);
  const wrap=(s,p)=>p<min?'('+s+')':s;
  switch (n?.k) {
    case 'lit': {
      const x=digits(n);
      return wrap(x,n.prec ?? (/^-/.test(x)?12:20));
    }
    case 'var': return n.v.name;
    case 'wrap': return shown(n.e,min);
    case 'paren': return '('+shown(n.e)+')';
    case 'field': {
      if (n.whole?.()) return shown(n.base,min);
      if (n.base.k==='wrap' && n.base.with) return '.'+bracketed(n.name);
      const base=n.base.k==='implicit'?'':shown(n.base,20);
      return base ? base+'.'+bracketed(n.name) : n.name;
    }
    case 'index': return shown(n.base,20)+'('+list(n.args)+')';
    case 'call': {
      const head=n.obj ? (n.obj.k==='implicit'?'':n.obj.k==='wrap'&&n.obj.with?'.':shown(n.obj,20)+'.')+(n.obj.k==='implicit'?n.name:bracketed(n.name)) : n.name;
      const args=n.args.length?list(n.calc?[operand(n)]:n.args):'';
      return head+(args || n.parens?'('+args+')':'');
    }
    case 'bin': {
      const p=level[n.op];
      const {a,b,doubt}=n.calc ? carried(n) : n;
      if (doubt) doubts.add('unproven-line');
      return wrap(shown(a,p)+' '+n.op+' '+shown(b,p+1),p);
    }
    case 'un': return wrap(n.op+shown(operand(n),13),12);
    case 'not': return wrap('Not '+shown(operand(n),6),5);
    case 'neg': return negated(n.e,min);
    case 'cv': return n.implicit ? shown(n.e,min) : shown(cast(n.to,n.e),min);
    case 'new': return 'New '+n.name;
    case 'typeof': return wrap('TypeOf '+shown(n.e,20)+' Is '+n.name,6);
    case 'array': return list(n.items);
    case 'raw': {
      const [x1,y1,x2,y2,color]=n.list.map(e=>shown(e));
      return `(${x1}, ${y1})-(${x2}, ${y2}), ${color}, BF`;
    }
    case 'named': return n.name+':='+shown(n.e);
    // The slot of a ByRef parameter holds an address already.
    case 'byval': return (n.e.k==='var' && n.e.off>0 && (n.e.v.byRef || n.e.v.param?.byRef) ? '' : 'ByVal ')+shown(n.e);
    case 'missing': return '';
    case 'implicit': return '';
    default: doubts.add('unresolved-expression');return '?';
  }
}
export const show=(n,min=0)=>shown(n,min);
// The same call as a statement: no parentheses around the arguments.
export function statement(n) {
  if (n.k==='cv' || n.k==='wrap') return statement(n.e);
  if (n.k!=='call') return null;
  const args=n.args.length?list(n.args):'';
  return shown({...n,args:[],parens:false})+(args?' '+args:'');
}

// The declared types behind a normalised expression: what a conversion changes, in
// which type VB6 calculates, and what a call converts its arguments to. Null: not known.
export const CONVERT={cbyte:'byte',cint:'integer',clng:'long',csng:'single',cdbl:'double',ccur:'currency',cdate:'date',cvar:'variant',cstr:'string',cbool:'boolean'};
const BASIC=new Set([...Object.values(CONVERT)]);
const SMALL=new Set(['byte','boolean','integer']), ORDER=new Set(['=','<>','<','>','<=','>=']), WHOLE=new Set(['\\','mod','and','or','xor','eqv','imp']);
export const ARITHMETIC=new Set(['+','-','*','/','\\','mod']);
const LOOSE=new Set(['variant','object','control','form','collection']);
// The value that a constant has: 0.1! is the Single nearest to 0.1.
export const held=e=>e[2]==='single'?Math.fround(e[1]):e[1];
// The hidden variables of Select Case and With.
export const HIDDEN=/^(?:select|with)#/;
// These return Null for a Null argument.
const PASSING=new Set('left right mid leftb rightb midb lcase ucase trim ltrim rtrim len lenb instr instrb instrrev strcomp strconv hex oct str'.split(' '));

// The type in which VB6 calculates an operation, from the types of its operands.
export function operation(k,x,y) {
  if (k==='&' || k==='like') return 'string';
  if (x==='variant' || y==='variant') return 'variant';
  if (k==='^') return 'double';
  if (!BASIC.has(x) || !BASIC.has(y)) return null;
  const both=t=>x===t&&y===t, any=(...t)=>t.includes(x)||t.includes(y), small=t=>SMALL.has(t)||t==='single';
  if (WHOLE.has(k)) return both('byte')?'byte':both('boolean')&&k!=='\\'&&k!=='mod'?'boolean':SMALL.has(x)&&SMALL.has(y)?'integer':'long';
  if (both('string') && (k==='+' || ORDER.has(k))) return 'string';
  if (both('boolean') && ORDER.has(k)) return 'boolean';
  if (k==='/') return any('single')&&small(x)&&small(y)?'single':'double';
  if (any('date')) return k==='*'||(k==='-'&&both('date'))?'double':'date';
  if (any('currency')) return k==='*'&&any('single','double','string')?'double':'currency';
  if (any('double','string')) return 'double';
  if (any('single')) return any('long')?'double':'single';
  return any('long')?'long':both('byte')?'byte':'integer';
}

// Runtime functions: the result, then the arguments; the last one repeats after a star.
const RUNTIME=Object.fromEntries(`left string string long|right string string long|mid string string long long|lcase string string|ucase string string|trim string string|ltrim string string|rtrim string string|strreverse string string
asc integer string|ascw integer string|chr string long|chrw string long|space string long|string string long variant|str string variant|val double string|hex string variant|oct string variant|format string variant string long long
instr long long string string long|instrb long long string string long|instrrev long string string long long|strcomp integer string string long|replace string string string string long long long|split - string string long long|join string - string|strconv string string long long
sqr double double|sin double double|cos double double|tan double double|atn double double|exp double double|log double double|rnd single single|timer single|round variant variant long|len long -|lenb long -|sgn integer variant
now variant|date variant|time variant|dateadd variant string double variant|datediff variant string variant variant long long|datepart variant string variant long long|dateserial variant integer integer integer|timeserial variant integer integer integer|datevalue variant string|timevalue variant string
year variant variant|month variant variant|day variant variant|hour variant variant|minute variant variant|second variant variant|weekday variant variant long
isnull boolean variant|isempty boolean variant|isnumeric boolean variant|isdate boolean variant|isarray boolean variant|isobject boolean variant|iserror boolean variant|ismissing boolean variant|eof boolean integer|lof long integer|loc long integer|freefile integer variant
iif variant variant variant variant|choose variant single variant*|switch variant variant*|array variant variant*|typename string variant|vartype integer variant|cverr variant long|error string variant
msgbox long variant long variant|lbound long - long|ubound long - long|rgb long integer integer integer|qbcolor long integer|varptr long -|strptr long -|objptr long -|shell double variant integer`
  .split(/[|\n]/).map(l=>{ const [name,result,...args]=l.trim().split(' ').map(x=>x==='-'?null:x); return [name,{result,args}]; }));
// Properties that every form and control defines with the same type.
const PROPERTY=Object.fromEntries(Object.entries({string:'caption text tag tooltiptext fontname filename path pattern drive',single:'left top width height scalewidth scaleheight scaleleft scaletop currentx currenty fontsize',boolean:'enabled visible autosize autoredraw fontbold fontitalic',long:'backcolor forecolor hwnd'})
  .flatMap(([t,names])=>names.split(' ').map(n=>[n,t])));

const RESULT=['function','property get'];
export class Types {
  constructor(program,proc) { this.program=program; this.proc=proc; }
  kind(type) { return this.program.enums.has(type)?'long':type; }
  plain(d) { return d && !d.array ? this.kind(d.type) : null; }
  variable(e) {
    if (e[0]==='param') return this.proc.params[e[1]];
    if (e[0]==='local') return this.proc.locals.get(e[1]);
    return e[0]==='var' ? this.program.byName.get(e[1])?.vars.get(e[2]) : null;
  }
  // A place that a ByRef argument would hand over, not a copy.
  isPlace(e) { return !!this.variable(e) || (e[0]==='call' && !!this.variable(e[1])) || (e[0]==='mem' && this.program.types.has(this.of(e[1]))); }
  procedures(e) { return (this.program.byName.get(e[1])?.procs||[]).filter(p=>p.name===e[2]); }
  // What a name stands for in a class: the result of a procedure, a public variable or a field.
  member(e) {
    const hosted=e[1][0]==='name' && this.proc.object.controls.get(e[1][1]);
    const owner=e[1][0]==='me' ? this.proc.object.name : e[1][0]==='name' ? this.program.byName.has(hosted) ? hosted : null : this.of(e[1]);
    if (LOOSE.has(owner)) return {type:owner==='collection'&&e[2]==='count'?'long':'variant',late:true};
    const record=owner && this.program.types.get(owner), field=record?.fields.find(f=>f.name===e[2]);
    if (record) return {declared:field};
    const object=owner && this.program.byName.get(owner), procs=object?.procs.filter(p=>p.name===e[2])||[];
    if (procs.length) return {procs};
    return object?.vars.has(e[2]) ? {declared:object.vars.get(e[2])} : {type:object?null:PROPERTY[e[2]]||null};
  }
  result(procs) {
    const get=procs.find(p=>RESULT.includes(p.kind)); if (get) return this.kind(get.returns||'variant');
    return this.plain(procs.find(p=>/^property/.test(p.kind))?.params.at(-1));
  }
  of(e) {
    const k=e[0];
    if (k==='num') return e[2]||null;
    if (k==='str') return 'string';
    if (k==='local' && HIDDEN.test(e[1])) return this.of(this.proc.selectors.get(e[1]));
    if (k==='param' || k==='local' || k==='var') return this.plain(this.variable(e));
    if (k==='result') return this.kind(this.proc.returns||'variant');
    if (k==='proc') return this.result(this.procedures(e));
    if (k==='byvalue' || k==='paren') return this.of(e[1]);
    if (k==='new') return e[1];
    if (k==='me') return this.proc.object.name;
    if (k==='mem') { const m=this.member(e); return m.procs?this.result(m.procs):m.declared?this.plain(m.declared):m.type; }
    if (k==='name') {
      const control=this.program.defaultProperty(this.proc.object,e[1]);
      return control ? PROPERTY[control]||null : this.program.declareOf(e[1],this.proc.object)?.returns || RUNTIME[e[1]]?.result || (this.proc.object.module?null:PROPERTY[e[1]]||null);
    }
    if (k==='call') return this.called(e);
    if (ORDER.has(k) || k==='like') return [e[1],e[2]].some(x=>this.of(x)==='variant')?'variant':'boolean';
    if (k==='is' || k==='typeof' || k==='lnot') return 'boolean';
    if (k==='neg') { const t=this.of(e[1]); return t==='string'?'double':SMALL.has(t)?'integer':t; }
    if (k==='not') { const t=this.of(e[1]); return ['single','double','currency','date','string'].includes(t)?'long':t; }
    return e.length===3 && (ARITHMETIC.has(k) || WHOLE.has(k) || k==='^' || k==='&') ? operation(k,this.of(e[1]),this.of(e[2])) : null;
  }
  called(e) {
    const to=e[1], d=this.variable(to);
    if (d) return d.array ? this.kind(d.type) : LOOSE.has(d.type) ? 'variant' : null;
    if (to[0]==='mem') { const m=this.member(to); if (m.declared) return m.declared.array?this.kind(m.declared.type):null; return m.procs?this.result(m.procs):m.type; }
    if (to[0]!=='name') return this.of(to);
    if (CONVERT[to[1]]) return CONVERT[to[1]];
    if (['abs','int','fix'].includes(to[1]) && e[2]) { const t=this.of(e[2]); return t==='string'?'double':t==='boolean'?'integer':t; }
    return this.of(to);
  }
  // Null is possible where a part is a Variant or its type is not known.
  nullable(e) {
    const k=e[0], some=list=>list.some(x=>this.nullable(x));
    if (['num','str','is','typeof','omitted'].includes(k)) return false;
    if (k==='&') return this.nullable(e[1]) && this.nullable(e[2]);
    if (['not','lnot','neg','like','^'].includes(k) || ORDER.has(k) || ARITHMETIC.has(k) || WHOLE.has(k)) return some(e.slice(1));
    if (k==='local' && HIDDEN.test(e[1])) return this.nullable(this.proc.selectors.get(e[1]));
    if (k==='call' && e[1][0]==='name' && PASSING.has(e[1][1]) && some(e.slice(2))) return true;
    const t=this.of(e); return t==='variant' || !BASIC.has(t);
  }
  // A variable, an element or a chain of properties: written twice it is still the same object. A function would run twice.
  isPath(e) {
    const k=e[0], runs=procs=>procs.some(p=>p.kind==='function');
    if (['local','param','var','name','me','result','num','str','raw','unknown'].includes(k)) return true;
    if (k==='proc') return !runs(this.procedures(e));
    if (k==='mem') return this.isPath(e[1]) && !runs(this.member(e).procs||[]);
    if (k==='call') {
      const to=e[1], d=this.variable(to)||(to[0]==='mem'?this.member(to).declared:null), control=to[0]==='name' && this.proc.object.controls.has(to[1]);
      const element=control || (d ? d.array || d.type==='variant' || d.type==='collection' : to[0]==='local' || to[0]==='var');
      return element && this.isPath(to) && e.slice(2).every(x=>this.isPath(x));
    }
    return ['neg','byvalue','paren','&'].includes(k) || ARITHMETIC.has(k) ? e.slice(1).every(x=>this.isPath(x)) : false;
  }
  // Per argument: the type it is converted to and whether the callee may change it.
  arguments(e) {
    const to=e[1], n=e.length-2, d=this.variable(to), all=(type,byRef=false)=>Array(n).fill({type,byRef});
    if (d) return all(d.array?'long':null);
    const of=params=>Array.from({length:n},(_,i)=>{ const p=params[i]||(params.at(-1)?.paramArray?params.at(-1):null); return p?{type:p.paramArray?'variant':this.plain(p),byRef:!p.byVal}:{type:null}; });
    if (to[0]==='proc') { const p=this.procedures(to)[0]; return p?of(p.params):all(null); }
    if (to[0]==='mem') { const m=this.member(to); return m.procs?of(m.procs[0].params):m.declared?.array?all('long'):all(m.late?'variant':null,!!m.late); }
    if (to[0]!=='name') return all(null);
    const declared=this.program.declareOf(to[1],this.proc.object); if (declared) return of(declared.params||[]);
    const f=RUNTIME[to[1]]; if (!f) return all(null);
    return Array.from({length:n},(_,i)=>{ const last=f.args.at(-1), t=i<f.args.length?f.args[i]:last?.endsWith('*')?last:null; return {type:t?t.replace('*',''):null}; });
  }
  // Two texts are compared as Option Compare says unless one side is a number.
  comparesText(e) {
    if (!Array.isArray(e)) return false;
    const text=x=>{ const t=this.of(x); return t===null || t==='string' || t==='variant' || !BASIC.has(t); };
    if ((ORDER.has(e[0]) && text(e[1]) && text(e[2])) || e[0]==='like') return true;
    return e.slice(1).some(x=>this.comparesText(x));
  }
}

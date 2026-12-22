// Compares one recovered program with its original source.
import {Program,normalise,print} from './vbtext.mjs';
import {Types,CONVERT,ARITHMETIC,HIDDEN,operation,held} from './types.mjs';

const JUMPS=new Set(['goto','gosub','onerrorgoto','resumeto','ongoto','ongosub','label']);
const SIZES={double:8,currency:8,date:8,variant:16};
const GENERIC=/^(?:m|field|f|mem)_([0-9a-f]+)$/i;
const isConversion=e=>e[0]==='call' && e[1][0]==='name' && !!CONVERT[e[1][1]] && e.length===3;

// A library name may be left out, but two different ones never match.
const sameType=(a,b)=>a===b || (!a.includes('.') && b.endsWith('.'+a)) || (!b.includes('.') && a.endsWith('.'+b));

// Frame offset of each declared parameter.
export function offsets(proc,mode) {
  let at=mode==='native' && proc.object.module ? 8 : 12;
  // A module function that returns a Variant takes the address of the result first.
  if (proc.object.module && proc.returns==='variant') at+=4;
  return proc.params.map(p=>{ const here=at; at+=p.byVal && !p.array ? SIZES[p.type]||4 : 4; return here; });
}
const slot=n=>{ const m=/^arg_([0-9a-f]+)$/i.exec(n); return m?parseInt(m[1],16):null; };

const ORDER=new Set(['=','<>','<','>','<=','>=']), OPERATORS=new Set([...ARITHMETIC,...ORDER,'^','&','like','and','or','xor','eqv','imp']);
const refuse=(c,why)=>{ c.why??=why; return false; };
// The type of a recovered operand, told by the declarations of the source.
const typeIn=(b,a,t)=>isConversion(b)?CONVERT[b[1][1]]:b[0]==='num'?b[2]||null:t.of(isConversion(a)?a[2]:a);
// What the place of each part turns its value into. Null when an operation is calculated in another type.
function places(a,b,c) {
  const k=a[0], t=c.types, all=type=>a.map(()=>({type}));
  // The hidden variable of Select Case takes the type of its selector, so it converts nothing.
  if (k==='assign' && HIDDEN.test(a[1][1])) return all(null);
  if (k==='assign' || k==='for') return all(t.of(a[1]));
  if (['if','elseif','loop','endloop'].includes(k)) return all('boolean');
  if (k==='to') return all('long');
  if (k==='do' || k==='call') return [{},{},...t.arguments(a)];
  if (a.length!==3 || !OPERATORS.has(k)) return all(null);
  const one=operation(k,t.of(a[1]),t.of(a[2])), two=operation(k,typeIn(b[1],a[1],t),typeIn(b[2],a[2],t));
  if (ARITHMETIC.has(k) && one && two && one!==two) return refuse(c,`calculated as ${one}, not as ${two}`)||null;
  // The side without the conversion shows what VB6 does by itself. It calculates a Date as a Double.
  return a.map((x,i)=>{ const p=i && isConversion(x), q=i && isConversion(b[i]), type=p&&!q?two:ORDER.has(k)&&!p&&!q?null:one; return {type:type==='date'?'double':type}; });
}
// ByVal in a call matters where the Declare statement leaves it open.
function passing(a,b,c) {
  const said=(e,i,t)=>t.program.declareOf(e[1][1],t.proc.object)?.params?.[i]?.byVal===true;
  for (let i=0;i<a.length-2;i++) {
    const p=a.byVal?.[i], q=b.byVal?.[i], ps=said(a,i,c.types), qs=said(b,i,c.other);
    if ((p && !ps && !q && !qs) || (q && !qs && !p && !ps)) return refuse(c,'ByVal');
  }
  return true;
}

const REAL=new Set(['single','double','currency']);
// Null makes a condition that a jump turns differ from the same condition turned by Not or by its operator.
const sameTurn=(a,b,c)=>(a.turned||'')===(b.turned||'') || !c.types.nullable(a) || refuse(c,'turned condition that can be Null');

// Structure and values must agree; names that the file cannot hold are collected as pairs.
// want: the type that the place gives the value; byRef: the callee could change a variable here.
function same(a,b,c,want=null,byRef=false) {
  if (!Array.isArray(a) || !Array.isArray(b)) return a===b;
  const [ka]=a, [kb]=b;
  if (ka==='unknown' || kb==='unknown' || ka==='raw' || kb==='raw' || ka==='stray' || kb==='stray') return false;
  const ca=isConversion(a), cb=isConversion(b);
  if ((ca || cb) && !(ca && cb && a[1][1]===b[1][1])) {
    // A conversion that only one side writes: the operand has that type already, or the place gives it.
    const without=(from,to,x,y)=>{
      const own=c.types.of(from), mark=c.pairs.length, n=c.conversions;
      if ((own!==to && want!==to) || (byRef && c.types.isPlace(from))) return refuse(c,`conversion to ${to} of ${own||'an unknown type'}`);
      if (same(x,y,c,want)) { c.conversions++; return true; }
      c.pairs.length=mark; c.conversions=n; return false;
    };
    return (cb && without(a,CONVERT[b[1][1]],a,b[2])) || (ca && without(a[2],CONVERT[a[1][1]],a[2],b));
  }
  // Int and Fix of a whole number are that number; the compiler drops them.
  if (ka==='call' && a.length===3 && a[1][0]==='name' && ['int','fix'].includes(a[1][1]) && !(kb==='call' && b[1][0]==='name' && b[1][1]===a[1][1])) {
    const own=c.types.of(a[2]);
    return (['byte','integer','long'].includes(own) || (own==='boolean' && ['integer','long','single','double','currency'].includes(want))) && same(a[2],b,c,want);
  }
  if (ka==='param') {
    if (kb!=='param' && kb!=='local') return false;
    const name=b.at(-1), at=slot(name);
    if (at!==null ? at!==c.offsets[a[1]] : kb!=='param' || b[1]!==a[1]) return false;
    if (name!==a[2]) c.renamed=true;
    return true;
  }
  if (ka==='local') {
    if (kb==='local') {
      if (!!c.proc.locals.get(a[1])?.static!==!!c.other.proc.locals.get(b[1])?.static) return refuse(c,'Static');
      c.pairs.push(['local',a[1],b[1]]); return true;
    }
    if (kb==='var' && c.proc.locals.get(a[1])?.static) { c.pairs.push(['static',a[1],b.slice(1).join('.')]); return true; }
    return false;
  }
  if (ka==='var') {
    if (kb==='var') { c.pairs.push(['var',a.slice(1).join('.'),b.slice(1).join('.')]); return true; }
    return kb==='name' && a[2]===b[1];
  }
  if (ka==='proc') {
    if (kb==='proc') { const to=c.procs.get(b[1]+'.'+b[2]); if (to!==a[1]+'.'+a[2]) return false; if (a[2]!==b[2]) c.renamed=true; return true; }
    return kb==='name' && a[2]===b[1];
  }
  if (ka!==kb) {
    if ((ka==='not'&&kb==='lnot')||(ka==='lnot'&&kb==='not')) return c.proc.boolish(a[1]) && sameTurn(a,b,c) && same(a[1],b[1],c);
    return false;
  }
  if (!sameTurn(a,b,c)) return false;
  if (JUMPS.has(ka)) {
    if (a.length!==b.length) return false;
    let i=1; if (ka==='ongoto'||ka==='ongosub') { if (!same(a[1],b[1],c)) return false; i=2; }
    for (;i<a.length;i++) c.pairs.push(['label',a[i],b[i]]);
    return true;
  }
  if (ka==='num') {
    // Only a Single place turns a real constant into the nearest Single. An integer has to be the same everywhere.
    if (held(a)!==held(b)) {
      if (Math.fround(a[1])!==Math.fround(b[1])) return false;
      if (want!=='single' || !REAL.has(a[2])) return refuse(c,`constant ${held(a)}, not ${held(b)}`);
    }
    return want!=='variant' || !a[2] || !b[2] || a[2]===b[2] || refuse(c,`constant of type ${a[2]}, not ${b[2]}`);
  }
  if (ka==='new') return sameType(a[1],b[1]);
  if (ka==='typeof') return same(a[1],b[1],c) && sameType(a[2],b[2]);
  if (ka==='mem') {
    if (!same(a[1],b[1],c)) return false;
    if (a[2]===b[2]) return true;
    if (c.memberNames.get(b[2])===a[2]) { c.renamed=true; return true; }
    const at=GENERIC.exec(b[2]), known=c.fields.get(a[2]);
    if (!at || !known) return false;
    c.renamed=true;
    if (known.has(parseInt(at[1],16))) return true;
    if (!known.has(null)) return false;
    c.pairs.push(['field',a[2],b[2]]); return true;
  }
  if (a.length!==b.length) return false;
  if ((ka==='do' || ka==='call') && !passing(a,b,c)) return false;
  const at=places(a,b,c);
  return !!at && a.every((x,i)=>i===0 || same(x,b[i],c,at[i].type,at[i].byRef));
}

function leaves(e,out=[]) {
  if (!Array.isArray(e)) { out.push(String(e)); return out; }
  const k=e[0];
  if (['local','param','result'].includes(k)) out.push('§');
  else if (k==='var'||k==='proc') out.push('§'+k);
  else if (k==='num'||k==='str'||k==='name') out.push(k+':'+e[1]);
  else { out.push(k); for (const x of e.slice(1)) leaves(x,out); }
  return out;
}
function likeness(a,b) {
  const count=new Map(); for (const x of a) count.set(x,(count.get(x)||0)+1);
  let hit=0; for (const x of b) { const n=count.get(x); if (n) { hit++; count.set(x,n-1); } }
  return 2*hit/(a.length+b.length);
}
const family=k=>({elseif:'if',set:'assign',redimpreserve:'redim'}[k]||k);

const key=p=>p.join('|');
function consistent(pairs,maps,add) {
  const fresh=[];
  for (const [scope,a,b] of pairs) {
    const m=scope==='var'||scope==='field'?maps.program:maps.local, f=m.get('>'+scope+'|'+a), g=m.get('<'+scope+'|'+b);
    if ((f!==undefined && f!==b) || (g!==undefined && g!==a)) { for (const x of fresh) x[0].delete(x[1]); return false; }
    if (f===undefined) { m.set('>'+scope+'|'+a,b); fresh.push([m,'>'+scope+'|'+a]); }
    if (g===undefined) { m.set('<'+scope+'|'+b,a); fresh.push([m,'<'+scope+'|'+b]); }
  }
  if (!add) for (const x of fresh) x[0].delete(x[1]);
  return true;
}
function elect(votes) {
  const m=new Map();
  for (const [k] of [...votes].sort((a,b)=>b[1]-a[1])) {
    const [scope,a,b]=JSON.parse(k);
    if (m.has('>'+scope+'|'+a) || m.has('<'+scope+'|'+b)) continue;
    m.set('>'+scope+'|'+a,b); m.set('<'+scope+'|'+b,a);
  }
  return m;
}

function align(src,rec,base,maps) {
  const n=src.length, m=rec.length;
  const la=src.map(s=>leaves(s.node)), lb=rec.map(s=>leaves(s.node)), cell=[];
  const best=Array.from({length:n+1},()=>new Float64Array(m+1));
  for (let i=n-1;i>=0;i--) {
    cell[i]=[];
    for (let j=m-1;j>=0;j--) {
      const a=src[i].node, b=rec[j].node, c={...base,pairs:[],renamed:false,conversions:0};
      let s=0, eq=false, clash=false;
      if (same(a,b,c)) { eq=!maps || consistent(c.pairs,maps,false); s=eq?1:0.8; clash=!eq; }
      else if (family(a[0])===family(b[0])) { const l=likeness(la[i],lb[j]); if (l>=0.4) s=0.6*l; }
      else if (b[0]==='raw' && !src[i].closer) s=0.2; // unreadable text stands for the statement in its place
      if (src[i].closer) s*=0.4;
      cell[i][j]={s,eq,clash,c};
      best[i][j]=Math.max(best[i+1][j],best[i][j+1],s?s+best[i+1][j+1]:0);
    }
  }
  const out=[]; let i=0, j=0;
  while (i<n || j<m) {
    if (i<n && j<m && cell[i][j].s && Math.abs(best[i][j]-(cell[i][j].s+best[i+1][j+1]))<1e-9) { out.push({i,j,...cell[i][j]}); i++; j++; }
    else if (i<n && (j>=m || best[i+1][j]>=best[i][j+1])) out.push({i:i++,j:null});
    else out.push({i:null,j:j++});
  }
  return out;
}

// ---- procedures: by object, then by name; unnamed ones by the source position in
// the name (P-Code) or by order between named neighbours. Never by content.
export function matchProcedures(src,rec,mode,interfaces=new Map()) {
  const pairs=[], free=new Set(src), rest=[];
  const take=(s,r,basis)=>{ free.delete(s); pairs.push({s,r,basis}); };
  let open=[];
  for (const r of rec) { const s=[...free].find(q=>q.name===r.name && q.kind===r.kind); if (s) take(s,r,'name'); else open.push(r); }
  // The same name with another kind (Property Set written as Let) is still the same procedure.
  for (const r of open) { const s=[...free].filter(q=>q.name===r.name); if (s.length===1 && open.filter(q=>q.name===r.name).length===1) take(s[0],r,'name'); else rest.push(r); }
  const left=[], declares=src[0]?.object.declares.size||0;
  for (const r of rest) {
    const m=/^proc_\d+_(\d+)_[0-9a-f]+$/i.exec(r.name), s=mode==='pcode' && m && src[+m[1]-declares]; // Declare statements come first in the table
    if (s && free.has(s)) take(s,r,'position'); else left.push(r);
  }
  if (mode==='native') {
    // Address order is source order, so each run between two named neighbours must have equal length.
    const order=new Map(pairs.map(p=>[p.r,p.s.index]));
    const recs=[...rec].sort((a,b)=>a.va-b.va);
    let run=[], low=-1;
    const settle=high=>{
      const gap=src.filter(q=>free.has(q) && q.index>low && q.index<high);
      if (run.length && gap.length===run.length) run.forEach((r,i)=>{ take(gap[i],r,'order'); left.splice(left.indexOf(r),1); });
      run=[];
    };
    for (const r of recs) { if (order.has(r)) { if (order.get(r)>low) { settle(order.get(r)); low=order.get(r); } } else run.push(r); }
    settle(Infinity);
  } else {
    // Members of an implemented interface: slot 4 is its first public procedure.
    for (const r of [...left]) {
      const m=/^(.+)_event(\d+)$/i.exec(r.name), names=m && interfaces.get(m[1]), s=names && names[+m[2]-4], q=s && [...free].find(x=>x.name===m[1]+'_'+s.name && (s.kind===x.kind || src.filter(y=>y.name===x.name).length===1));
      if (q) { take(q,r,'interface'); left.splice(left.indexOf(r),1); }
    }
    const gap=src.filter(q=>free.has(q)), named=left.filter(r=>!/^proc_/i.test(r.name));
    // Event handlers whose event has no name yet carry the control name; accept one candidate only.
    for (const r of named) { const stem=r.name.replace(/_event\d+$/,'_'), s=gap.filter(q=>free.has(q) && q.name.startsWith(stem)); if (stem!==r.name && s.length===1 && named.filter(q=>q.name.startsWith(stem)).length===1) { take(s[0],r,'event'); left.splice(left.indexOf(r),1); } }
  }
  return {pairs,missing:[...free],extra:left};
}

function signature(s,r,mode,src,rec) {
  const at=offsets(s,mode), out={kind:s.kind===r.kind?'exact':'different'};
  const generic=r.params.some(p=>slot(p.name)!==null && !p.typed);
  const vote=v=>v.includes('different')?'different':v.includes('unknown')?'unknown':'exact';
  if (generic) out.count=r.params.every(p=>slot(p.name)===null || at.includes(slot(p.name))) && r.params.length<=s.params.length ? (r.params.length===s.params.length?'exact':'unknown') : 'different';
  else out.count=r.params.length===s.params.length?'exact':'different';
  const each=f=>out.count==='different'?'unknown':vote([...(out.count==='unknown'?['unknown']:[]),...s.params.map((p,i)=>{ const q=generic?r.params.find(x=>slot(x.name)===at[i])||r.params[i]:r.params[i]; return q?f(p,q):'unknown'; })]);
  out.names=each((p,q)=>p.name===q.name?'exact':slot(q.name)!==null?'unknown':'different');
  out.types=each((p,q)=>!q.typed?(p.typed||p.type!=='variant'?'unknown':'exact'):sameType(p.type,q.type) && p.array===q.array?'exact':'different');
  out.passing=each((p,q)=>!q.typed && !q.byVal?'unknown':!!p.byVal===!!q.byVal && p.optional===q.optional && p.paramArray===q.paramArray?'exact':'different');
  out.defaults=each((p,q)=>{ const a=src.defaultOf(p,s.object), b=rec.defaultOf(q,r.object); return a===b?'exact':b===null?'unknown':'different'; });
  const result=['function','property get'].includes(s.kind);
  out.returns=!result?(r.returns?'different':'exact'):!['function','property get'].includes(r.kind)?'different':!r.returns?((s.returns||'variant')==='variant'?'exact':'unknown'):sameType(s.returns||'variant',r.returns)?'exact':'different';
  const all=Object.values(out);
  // A missing name is expected where the file has none; it alone does not make a signature unknown.
  out.overall=all.includes('different')?'different':[out.count,out.types,out.passing,out.defaults,out.returns].includes('unknown')?'unknown':'exact';
  return out;
}

const NAMELESS=new Set(['generated-event','missing-owner','owner-guess']);
const WHOLE=new Set(['empty-body','unmapped-range']);
export function compareProgram({name='',mode,source,recovered,flagsAt=()=>[],levelOf=()=>2}) {
  const src=new Program(source), rec=new Program(recovered), matched=[], missing=[], extra=[], procs=new Map(), memberNames=new Map(), options=[];
  const interfaces=new Map(source.filter(o=>!o.module).map(o=>[o.name,o.procs.filter(p=>!/private|friend/.test(p.scope))]));
  for (const o of source) {
    const q=recovered.find(x=>x.name===o.name) || recovered.find(x=>x.file.toLowerCase()===o.file.toLowerCase());
    if (!q) { missing.push(...o.procs); continue; }
    if (o.compare!==q.compare) options.push({object:o.name,source:o.compare?'Text':'Binary',recovered:q.compare?'Text':'Binary'});
    const m=matchProcedures(o.procs,q.procs,mode,interfaces);
    matched.push(...m.pairs); missing.push(...m.missing); extra.push(...m.extra);
    for (const {s,r} of m.pairs) { procs.set(q.name+'.'+r.name,o.name+'.'+s.name); if (s.name!==r.name) memberNames.set(r.name,s.name); }
  }
  for (const q of recovered) if (!source.some(o=>o.name===q.name || o.file.toLowerCase()===q.file.toLowerCase())) extra.push(...q.procs);
  const bases=matched.map(({s,r})=>{ normalise(s,src); normalise(r,rec); return {proc:s,procs,memberNames,fields:src.fieldOffsets,offsets:offsets(s,mode),types:new Types(src,s),other:new Types(rec,r)}; });

  const shared=new Map(), local=[];
  const tally=(m,p)=>{ const k=JSON.stringify(p); m.set(k,(m.get(k)||0)+1); };
  matched.forEach(({s,r},i)=>{
    const votes=new Map();
    for (const x of align(s.statements,r.statements,bases[i],null)) if (x.eq) for (const p of x.c.pairs) tally(p[0]==='var'||p[0]==='field'?shared:votes,p);
    local.push(elect(votes));
  });
  const program=elect(shared), rows=[], signatures=[], procedures=[];
  const hard=(file,line)=>flagsAt(file,line).filter(k=>levelOf(k)>1);
  matched.forEach(({s,r,basis},i)=>{
    const maps={program,local:local[i]}, file=r.object.file, {types}=bases[i], otherCompare=s.object.compare!==r.object.compare, path=align(s.statements,r.statements,bases[i],maps);
    const head=flagsAt(file,r.line).filter(k=>levelOf(k)>2 || (WHOLE.has(k) && levelOf(k)>1));
    const sig=signature(s,r,mode,src,rec); signatures.push({object:s.object.name,name:s.name,recovered:r.name,file,line:r.line,flags:hard(file,r.line),...sig});
    const tot={object:s.object.name,name:s.name,recovered:r.name,basis,statements:s.statements.length,exact:0,renamed:0,different:0,missing:0,invented:0,silent:0};
    path.forEach((x,at)=>{
      const a=x.i===null?null:s.statements[x.i], b=x.j===null?null:r.statements[x.j]; let state, flags=[];
      if (a && b) {
        let ok=x.eq && consistent(x.c.pairs,maps,true);
        if (ok && otherCompare && types.comparesText(a.node)) ok=refuse(x.c,'Option Compare');
        state=!ok?'different':x.c.renamed || x.c.pairs.some(p=>p[1]!==p[2] && !HIDDEN.test(p[1]))?'renamed':'exact';
        flags=hard(file,b.line);
      } else if (b) { state='invented'; flags=hard(file,b.line); }
      else {
        state='missing';
        const near=(from,step)=>{ for (let k=from;k>=0 && k<path.length;k+=step) if (path[k].j!==null && path[k].i!==null) return r.statements[path[k].j].line; return null; };
        const from=near(at-1,-1)??r.line+1, to=near(at+1,1)??r.end;
        flags=[...head]; for (let l=from;l<=to;l++) flags.push(...hard(file,l));
      }
      tot[state]++;
      const wrong=state!=='exact' && state!=='renamed', silent=wrong && !flags.length;
      if (silent) tot.silent++;
      rows.push({program:name,object:s.object.name,procedure:s.name,state,silent,flags:[...new Set(flags)],nameClash:state==='different' && (x.clash || (x.eq && !x.c.why)) || undefined, reason:state==='different' && x.c.why || undefined,
        sourceLine:a?.line,file,line:b?.line,source:a?print(a.node):'',recovered:b?print(b.node):'',conversions:x.c?.conversions||undefined});
    });
    procedures.push(tot);
  });
  // An event handler without a confirmed name cannot be matched; its own header says so.
  const unnamed=r=>hard(r.object.file,r.line).filter(k=>NAMELESS.has(k));
  const stem=n=>n.replace(/_[^_]*$/,'');
  for (const s of missing) {
    normalise(s,src);
    const flags=[...new Set(extra.filter(r=>r.object.name===s.object.name && stem(r.name)===stem(s.name)).flatMap(unnamed))], silent=!flags.length;
    procedures.push({object:s.object.name,name:s.name,recovered:null,basis:'unmatched',statements:s.statements.length,exact:0,renamed:0,different:0,missing:s.statements.length,invented:0,silent:silent?s.statements.length:0});
    for (const a of s.statements) rows.push({program:name,object:s.object.name,procedure:s.name,state:'missing',silent,flags,sourceLine:a.line,file:s.object.file,source:print(a.node),recovered:''});
  }
  for (const r of extra) {
    normalise(r,rec); const tot={object:r.object.name,name:null,recovered:r.name,basis:'unmatched',statements:0,exact:0,renamed:0,different:0,missing:0,invented:0,silent:0};
    for (const b of r.statements) { const flags=[...unnamed(r),...hard(r.object.file,b.line)]; tot.invented++; if (!flags.length) tot.silent++; rows.push({program:name,object:r.object.name,procedure:r.name,state:'invented',silent:!flags.length,flags,file:r.object.file,line:b.line,source:'',recovered:print(b.node)}); }
    procedures.push(tot);
  }
  const variables=declarations({src,rec,matched,extra,local,program,hard});
  return {name,mode,procedures,rows,signatures,variables,optionCompare:options,totals:totals(mode,procedures,rows,signatures,source,variables)};
}

// ---- types of variables, for the names that the statements settled
const VAGUE=/not (?:proven|recorded|known)/i;
function judge(d,q,src,rec) {
  const s=src.enums.has(d.type)?'long':d.type, t=!q?'variant':rec.enums.has(q.type)?'long':q.type, note=q?.note||'', record=src.types.get(s), length=x=>x?.fixed?x.fixed.v:null;
  if (!q) return s==='variant' && !d.array ? 'exact' : 'different';
  if (sameType(s,t) && d.array===q.array && length(d)===length(q)) return 'exact';
  if (record) { const size=/\b(\d+) bytes/.exec(note); return d.array===q.array && (size ? record.size===null || record.size===+size[1] : VAGUE.test(note)) ? 'unknown' : 'different'; }
  if (d.array!==q.array) return 'different';
  if ([...note.matchAll(/\bor ([\w.]+)/gi)].some(m=>sameType(s,m[1].toLowerCase()))) return 'unknown';
  if (/class not recorded/i.test(note)) return t==='object' && !OTHER.has(s) ? 'unknown' : 'different';
  return VAGUE.test(note) ? 'unknown' : 'different';
}
const OTHER=new Set([...Object.values(CONVERT)]);
// Whether every value of the other type fits. A Variant or an unknown type proves nothing.
const FITS={boolean:[],byte:[],integer:['boolean','byte'],long:['boolean','byte','integer'],single:['boolean','byte','integer'],currency:['boolean','byte','integer','long'],date:['boolean','byte','integer'],double:['boolean','byte','integer','long','single','date'],string:[]};
const LIMIT={boolean:[-1,0],byte:[0,255],integer:[-32768,32767],long:[-0x80000000,0x7FFFFFFF]};
function holds(d,e,types) {
  const to=types.kind(d.type), from=types.of(e);
  if (to==='variant' || !from || from==='variant' || !OTHER.has(from)) return true;
  if (e[0]==='num' && FITS[to] && to!=='string') {
    const v=held(e); if (LIMIT[to]) return Number.isInteger(v) && v>=LIMIT[to][0] && v<=LIMIT[to][1];
    return to==='single' ? !Number.isInteger(v) || Math.fround(v)===v : to!=='currency' || Number.isInteger(Number((v*10000).toFixed(6)));
  }
  if (to==='string' && d.fixed) return e[0]==='str' ? e[1].length<=d.fixed.v : types.variable(e)?.fixed?.v<=d.fixed.v;
  return to===from || !!FITS[to]?.includes(from);
}
const written=d=>d ? (d.array?'()':'')+d.type+(d.fixed?' * '+d.fixed.v:'')+(d.note?" ' "+d.note:'') : 'not declared';
function declarations({src,rec,matched,extra,local,program,hard}) {
  const out=[], known=new Set(), at=(r,n)=>[r.object.name,r.name,r.line,n].join('.'), shared=k=>{ const [o,n]=[k.slice(0,k.lastIndexOf('.')),k.slice(k.lastIndexOf('.')+1)], q=rec.byName.get(o)||rec.objects.find(x=>x.vars.has(n)); known.add(q?.name+'.'+n); return [n,q?.vars.get(n),q]; };
  const add=(where,name,d,to,q,file,line)=>{
    const state=to===undefined?'absent':judge(d,q,src,rec), flags=q?.line?hard(file,q.line):[];
    out.push({...where,name,recovered:to,state,silent:state==='different' && !q?.note && !flags.length,flags,file,line:q?.line||line,source:written(d),text:to===undefined?'':written(q)});
  };
  matched.forEach(({s,r},i)=>{
    for (const [n,d] of s.locals) {
      const here=local[i].get('>local|'+n), kept=here===undefined?local[i].get('>static|'+n):undefined, where={object:s.object.name,procedure:s.name}; known.add(at(r,here));
      if (kept===undefined) add(where,n,d,here,r.locals.get(here),r.object.file,r.line); else { const [m,q,o]=shared(kept); add(where,n,d,m,q,o?.file); }
    }
  });
  for (const o of src.objects) for (const [n,d] of o.vars) {
    const to=program.get('>var|'+o.name+'.'+n);
    if (to===undefined) add({object:o.name},n,d); else { const [m,q,p]=shared(to); add({object:o.name},n,d,m,q,p?.file); }
  }
  // Variables that only the recovered copy has: nothing in the source to compare with, but each has to hold what the text puts into it.
  const procs=[...matched.map(m=>[m.r,m.s.name]),...extra.map(r=>[r,r.name])];
  const own=(where,n,d,file,among,is)=>{
    const flags=hard(file,d.line), bad=[];
    for (const r of among) for (const {node:[k,to,...from]} of r.statements) {
      if (!['assign','set','for'].includes(k) || !is(d.array && to[0]==='call'?to[1]:to)) continue;
      const types=new Types(rec,r); for (const e of from.slice(0,2)) if (!holds(d,e,types)) bad.push(types.of(e)+' from '+print(e));
    }
    out.push({...where,name:n,recovered:n,state:'own',silent:bad.length>0 && !d.note && !flags.length,flags,file,line:d.line,source:'not in the source',text:written(d)+(bad.length?', gets '+bad[0]:'')});
  };
  for (const [r,name] of procs) for (const [n,d] of r.locals) if (!known.has(at(r,n))) own({object:r.object.name,procedure:name},n,d,r.object.file,[r],e=>e[0]==='local' && e[1]===n);
  for (const q of rec.objects) for (const [n,d] of q.vars) if (!known.has(q.name+'.'+n)) own({object:q.name},n,d,q.file,procs.map(p=>p[0]),e=>e[0]==='var' && e[1]===q.name && e[2]===n);
  return out;
}

const blank=()=>({exact:0,different:0,unknown:0});
export function totals(mode,procedures,rows,signatures,source,variables=[]) {
  const t={mode,procedures:procedures.filter(p=>p.name).length,matched:procedures.filter(p=>p.name&&p.recovered).length,unmatchedSource:procedures.filter(p=>p.name&&!p.recovered).length,unmatchedRecovered:procedures.filter(p=>!p.name).length,
    statements:0,exact:0,renamed:0,different:0,missing:0,invented:0,silent:0,silentDifferent:0,silentMissing:0,silentInvented:0,flaggedEqual:0,conversions:0,
    droppedByCompiler:source.flatMap(o=>o.procs).reduce((a,p)=>a+(p.dropped||0),0)};
  for (const p of procedures) t.statements+=p.statements;
  for (const r of rows) {
    t[r.state]++;
    if (r.silent) { t.silent++; t['silent'+r.state[0].toUpperCase()+r.state.slice(1)]++; }
    if ((r.state==='exact'||r.state==='renamed') && r.flags.length) t.flaggedEqual++;
    if ((r.state==='exact'||r.state==='renamed') && r.conversions) t.conversions++;
  }
  t.signatures={overall:blank(),kind:blank(),count:blank(),names:blank(),types:blank(),passing:blank(),defaults:blank(),returns:blank(),silentDifferent:signatures.filter(s=>s.overall==='different'&&!s.flags.length).length};
  for (const s of signatures) for (const k of ['overall','kind','count','names','types','passing','defaults','returns']) t.signatures[k][s[k]]++;
  t.variables={...blank(),absent:0,own:0,ownSilent:variables.filter(v=>v.state==='own' && v.silent).length,silentDifferent:variables.filter(v=>v.silent).length};
  for (const v of variables) t.variables[v.state]++;
  return finish(t);
}
export function finish(t) { t.equal=t.exact+t.renamed; t.equalShare=t.statements?t.equal/t.statements:1; return t; }
export function add(a,b) {
  const o={}; for (const k of Object.keys(b)) o[k]=typeof b[k]==='number'?(a?.[k]||0)+b[k]:typeof b[k]==='object'?add(a?.[k],b[k]):b[k];
  return o;
}

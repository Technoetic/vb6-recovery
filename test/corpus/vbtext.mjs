// Reads VB6 source text into procedures and normalised statements, so that two
// versions of a program can be compared. README.md lists every normalisation.
import fs from 'node:fs';
import {CONVERT,Types,operation,held,HIDDEN} from './types.mjs';

const vbConstants=new Map(Object.entries(JSON.parse(fs.readFileSync(new URL('./constants.json',import.meta.url))))
  .map(([k,v])=>[k.toLowerCase(),typeof v==='number'?['num',v,'long']:['str',v]]));
const SUFFIX={'$':'string','%':'integer','&':'long','!':'single','#':'double','@':'currency'};
// The type of a literal: its suffix, otherwise the smallest type that holds it.
const literal=(v,suffix,real)=>SUFFIX[suffix]||(real||Math.abs(v)>0x7FFFFFFF?'double':v>32767?'long':'integer');

export function tokenize(text) {
  const out=[]; let i=0;
  const push=(t,v,sp,at,type)=>out.push({t,v,sp,at,type});
  while (i<text.length) {
    const from=i;
    while (/\s/.test(text[i]||'')) i++;
    if (i>=text.length) break;
    const sp=i>from, rest=text.slice(i), at=i; let m;
    if (text[i]==="'") break;
    if (/^rem(\s|$)/i.test(rest) && (!out.length || out.at(-1).v===':')) break;
    if (text[i]==='"') {
      let v=''; i++;
      while (i<text.length) { if (text[i]==='"') { if (text[i+1]==='"') { v+='"'; i+=2; continue; } break; } v+=text[i++]; }
      i++; push('str',v,sp,at);
    } else if ((m=/^#\s*(\d+\/\d+\/\d+(?:\s+\d+:\d+(?::\d+)?\s*(?:[AP]M)?)?|\d+:\d+(?::\d+)?\s*(?:[AP]M)?|\d+\s*[AP]M)\s*#/i.exec(rest))) {
      push('num',serial(m[1]),sp,at,'date'); i+=m[0].length;
    } else if ((m=/^&H([0-9A-F]+)(&?)/i.exec(rest)) || (m=/^&O?([0-7]+)(&?)/i.exec(rest))) {
      let n=parseInt(m[1],/^&h/i.test(rest)?16:8);
      if (!m[2] && n>0x7FFF && n<=0xFFFF) n-=0x10000;
      if (n>0x7FFFFFFF) n-=0x100000000;
      push('num',n,sp,at,m[2] || parseInt(m[1],/^&h/i.test(rest)?16:8)>0xFFFF?'long':'integer'); i+=m[0].length;
    } else if ((m=/^(\d+\.?\d*|\.\d+)([ED][+-]?\d+)?(?![A-Z_0-9])[!#@&%]?/i.exec(rest)) && !(m[0].endsWith('#') && /^#\s*\d+\//.test(rest.slice(m[0].length-1)))) {
      const v=Number((m[1]+(m[2]||'')).replace(/d/i,'e'));
      push('num',v,sp,at,literal(v,m[0].at(-1),/[.ed]/i.test(m[0]))); i+=m[0].length;
    } else if ((m=/^\[([^\]]+)\]/.exec(rest))) { push('id',m[1],sp,at); i+=m[0].length; }
    else if ((m=/^([A-Z_\u0080-\uffff][\w\u0080-\uffff]*)[$%!#@&]?/iu.exec(rest))) {
      // A suffix belongs to the name only when nothing that needs it follows.
      let n=m[0].length; const next=rest[n]||'';
      if (n>m[1].length) { const c=m[0].at(-1); if ((c==='&' || c==='!' || c==='#') && /[\w"(\[.]/.test(next) && !(next==='(' && c!=='&')) n=m[1].length; }
      push('id',m[1],sp,at,n>m[1].length?SUFFIX[m[0].at(-1)]:undefined); i+=n;
    } else if ((m=/^(<>|><|<=|=<|>=|=>|:=)/.exec(rest))) { push('op',{'><':'<>','=<':'<=','=>':'>='}[m[0]]||m[0],sp,at); i+=2; }
    else { push('op',text[i],sp,at); i++; }
  }
  return out;
}

function serial(text) {
  const m=/^(?:(\d+)\/(\d+)\/(\d+))?\s*(?:(\d+)(?::(\d+)(?::(\d+))?)?\s*([AP]M)?)?$/i.exec(text.trim());
  let v=0;
  if (m[3]) v=Date.UTC(+m[3]<100?1900+ +m[3]:+m[3],m[1]-1,+m[2])/864e5+25569;
  if (m[4]) { let h=+m[4]; if (/pm/i.test(m[7]||'') && h<12) h+=12; if (/am/i.test(m[7]||'') && h===12) h=0; v+=(h*3600+ +(m[5]||0)*60+ +(m[6]||0))/86400; }
  return v;
}

export function logicalLines(text) {
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n|\r|\n/), out=[];
  for (let i=0;i<lines.length;i++) {
    let s=lines[i]; const line=i+1;
    while (/\s_\s*$/.test(s) && i+1<lines.length) s=s.replace(/_\s*$/,' ')+lines[++i];
    out.push({text:s,line,last:i+1});
  }
  return out;
}

// ---- expressions: arrays ['kind', ...] so that they print and compare easily
const LEVEL=[['imp'],['eqv'],['xor'],['or'],['and'],['not'],['=','<>','<','>','<=','>=','like','is'],['&'],['+','-'],['mod'],['\\'],['*','/']];
const word=t=>t && (t.t==='id'||t.t==='op') ? String(t.v).toLowerCase() : '';
// The number of elements of a fixed array: (3), (1 To 4), (2, 5). Null when a bound is not a number.
const elements=dims=>{
  let count=1, part=[];
  for (const d of [...dims,{t:'op',v:','}]) {
    if (word(d)!==',') {part.push(d);continue;}
    const range=part.some(x=>word(x)==='to'), bounds=part.filter(x=>x.t==='num').map(x=>x.v);
    if (bounds.length!==(range?2:1)) return null;
    count*=(range?bounds[1]-bounds[0]:bounds[0])+1;part=[];
  }
  return count;
};
const KEYWORDS=new Set('then to step in as for access read write lock shared binary random input output append len until while goto gosub'.split(' '));

class Reader {
  constructor(tokens,withs) { this.k=tokens; this.i=0; this.withs=withs; }
  peek(n=0) { return word(this.k[this.i+n]); }
  get done() { return this.i>=this.k.length; }
  take(v) { if (this.peek()===v && this.k[this.i].t!=='str') { this.i++; return true; } return false; }
  need(v) { if (!this.take(v)) throw Error('expected '+v); }
  expr(level=0) {
    if (level>=LEVEL.length) return this.unary();
    const ops=LEVEL[level];
    if (ops[0]==='not') { if (this.take('not')) return ['not',this.expr(level)]; return this.expr(level+1); }
    let a=this.expr(level+1);
    while (!this.done && ops.includes(this.peek())) { const op=this.peek(); this.i++; a=[op,a,this.expr(level+1)]; }
    return a;
  }
  unary() {
    if (this.take('-')) return ['neg',this.unary()];
    if (this.take('+')) return this.unary();
    if (this.peek()==='not') return this.expr(5);
    let a=this.postfix();
    while (this.take('^')) a=['^',a,this.peek()==='-'?this.unary():this.postfix()];
    return a;
  }
  atom() {
    const t=this.k[this.i++];
    if (!t) throw Error('operand missing');
    if (t.t==='num') return ['num',t.v,t.type];
    if (t.t==='str') return ['str',t.v];
    if (t.t==='op') {
      if (t.v==='(') { const e=this.expr(); this.need(')'); return ['paren',e]; }
      if (t.v==='.') { const n=this.k[this.i++]; if (n?.t!=='id') throw Error('member name'); return ['mem',this.withs.at(-1)||['name','?with'],n.v.toLowerCase()]; }
      if (t.v==='!' && this.withs.length) { const n=this.k[this.i++]; return ['call',this.withs.at(-1),['str',n.v]]; }
      if (t.v==='?') return ['unknown'];
      throw Error('operand '+t.v);
    }
    const v=t.v.toLowerCase();
    if (v==='new') { const n=this.typeName(); return ['new',n]; }
    if (v==='typeof') { const e=this.postfix(); this.need('is'); return ['typeof',e,this.typeName()]; }
    if (v==='addressof') return ['addressof',this.postfix()];
    if (KEYWORDS.has(v) && !(['len','input'].includes(v) && this.peek()==='(')) throw Error('keyword '+v);
    return ['name',v];
  }
  typeName() { let n=''; do { const t=this.k[this.i++]; if (t?.t!=='id') throw Error('type name'); n=n?n+'.'+t.v:t.v; } while (this.take('.')); return bareType(n); }
  postfix(spaced=true) {
    let a=this.atom();
    for (;;) {
      const t=this.k[this.i];
      if (!t || t.t!=='op') return a;
      if (t.v==='.' && (!t.sp || !this.withs.length)) { const n=this.k[this.i+1]; if (n?.t!=='id') throw Error('member'); this.i+=2; a=['mem',a,n.v.toLowerCase()]; }
      else if (t.v==='!' && !t.sp && this.k[this.i+1]?.t==='id') { const n=this.k[this.i+1]; this.i+=2; a=['call',a,['str',n.v]]; }
      else if (t.v==='(' && (!t.sp || spaced)) { this.i++; const args=this.args(')'); this.need(')'); a=['call',a,...args]; }
      else return a;
    }
  }
  args(end) {
    const out=[];
    if (this.done || (end && this.peek()===end)) return out;
    for (;;) {
      if (this.peek()===',') out.push(['omitted']);
      else if (this.done || (end && this.peek()===end)) { out.push(['omitted']); break; }
      else {
        const copy=this.take('byval');
        if (this.k[this.i]?.t==='id' && this.peek(1)===':=') { const n=this.peek(); this.i+=2; out.push(['named',n,this.expr()]); }
        else { let e=this.expr(); if (this.take('to')) e=['to',e,this.expr()]; out.push(copy?['byval',e]:e); }
      }
      if (!this.take(',')) break;
    }
    return out;
  }
  // Statements with their own punctuation: Print #, Open, Line, Get, ...
  pieces(hash=false) {
    const out=[];
    while (!this.done) {
      const t=this.k[this.i], w=word(t);
      if (t.t==='op' && [',',';','#','-','='].includes(w)) { this.i++; if (w!=='#' || hash) out.push(['punct',w]); continue; }
      if (t.t==='id' && KEYWORDS.has(w) && !(['len','input'].includes(w) && this.peek(1)==='(')) { this.i++; out.push(['word',w]); continue; }
      if (w==='(') { const at=this.i; try { out.push(this.expr()); } catch { this.i=at+1; const a=this.args(')'); this.need(')'); out.push(['tuple',...a]); } continue; }
      out.push(this.expr());
    }
    return out;
  }
}
// The types of the OLE library are other names for these.
const oleType=n=>/^ole_[xy](?:pos|size)_container$/.test(n) ? 'single' : /^ole_(?:[xy](?:pos|size)_(?:pixels|himetric)|color|handle|tristate)$/.test(n) ? 'long'
  : /^ole_(?:cancelbool|optexclusive|enabledefaultbool)$/.test(n) ? 'boolean' : n;
export const bareType=n=>oleType(n.replace(/^(vba|vb|vbrun|stdole)\./i,'').toLowerCase());

const RAWSTMT=new Set('open close print write input put get seek lock unlock name line lset rset erase'.split(' '));
export function parseStatement(tokens,withs=[]) {
  const r=new Reader(tokens,withs), w=r.peek(), all=()=>{ r.i++; const e=r.expr(); if (!r.done) throw Error('extra text'); return e; };
  try {
    if (tokens[0].t==='id' && r.peek(1)!=='=' && r.peek(1)!=='.' ) {
      if (w==='set') { r.i++; const a=r.postfix(); r.need('='); const e=r.expr(); if (!r.done) throw Error('extra'); return ['set',a,e]; }
      if (w==='let') return parseStatement(tokens.slice(1),withs);
      if (w==='call') { r.i++; const a=r.postfix(); if (!r.done) throw Error('extra'); return a[0]==='call'?['do',a[1],...a.slice(2)]:['do',a]; }
      if (w==='goto') return ['goto',label(tokens[1])];
      if (w==='gosub') return ['gosub',label(tokens[1])];
      if (w==='return' && tokens.length===1) return ['return'];
      if (w==='exit') return ['exit',['sub','function','property'].includes(r.peek(1))?'proc':r.peek(1)];
      if (w==='resume') return tokens.length===1||tokens[1].v===0?['resume']:r.peek(1)==='next'?['resumenext']:['resumeto',label(tokens[1])];
      if (w==='on' && r.peek(1)==='error') return r.peek(2)==='resume'?['onerror','next']:tokens[3]?.v===0?['onerror','0']:['onerrorgoto',label(tokens[3])];
      if (w==='on') { r.i++; const e=r.expr(); const k=r.peek(); r.i++; const to=[]; while (!r.done) { to.push(label(r.k[r.i++])); r.take(','); } if (k!=='goto'&&k!=='gosub') throw Error('on'); return ['on'+k,e,...to]; }
      if (w==='raiseevent') { r.i++; const a=r.postfix(); return a[0]==='call'?['raiseevent',a[1][1],...a.slice(2)]:['raiseevent',a[1]]; }
      if (w==='redim') {
        r.i++; const keep=r.take('preserve'), out=[];
        do { const a=r.postfix(); if (r.take('as')) { r.typeName(); if (r.take('*')) r.expr(); } if (a[0]!=='call') throw Error('redim'); out.push(['array',a[1],...a.slice(2).map(b=>b[0]==='to'?b:['to',['num',0],b])]); } while (r.take(','));
        if (!r.done) throw Error('extra');
        return [keep?'redimpreserve':'redim',...out];
      }
      if ((w==='mid'||w==='midb') && r.peek(1)==='(') { const a=r.postfix(); if (r.take('=')) return ['assign',a,r.expr()]; r.i=0; }
      if (RAWSTMT.has(w) && !(r.peek(1)==='(' && ['get','name','line','print','input','seek','write','put'].includes(w) && hasAssign(tokens))) { r.i++; return ['io',w==='line'&&r.take('input')?'line input':w,...r.pieces(w==='print')]; }
    }
    let a=r.postfix();
    // Without Call, parentheses around the only argument pass a copy of it.
    if (r.done) return a[0]==='call'?['do',a[1],...(a.length===3?[['paren',a[2]]]:a.slice(2))]:['do',a];
    if (r.take('=')) { const e=r.expr(); if (!r.done) throw Error('extra'); return ['assign',a,e]; }
    r.i=0; a=r.postfix(false);
    if (a[0]==='mem' && ['print','line','circle','pset','scale'].includes(a[2])) return ['io',a[2],a[1],...r.pieces()];
    if (a[0]==='call') throw Error('extra');
    const args=r.args();
    if (!r.done) throw Error('extra');
    return ['do',a,...args];
  } catch { return ['raw',...tokens.map(t=>t.t+':'+String(t.v).toLowerCase())]; }
}
const label=t=>{ if (!t) throw Error('label'); return String(t.v).toLowerCase(); };
const hasAssign=k=>{ let d=0; for (const t of k) { if (t.t!=='op') continue; if (t.v==='(') d++; if (t.v===')') d--; if (t.v==='=' && !d) return true; } return false; };

// ---- blocks
function splitColons(tokens) {
  const out=[[]]; let d=0;
  for (const t of tokens) { if (t.t==='op' && t.v==='(') d++; if (t.t==='op' && t.v===')') d--; if (t.t==='op' && t.v===':' && d<=0) out.push([]); else out.at(-1).push(t); }
  return out;
}

export function parseBody(lines) {
  const root={k:'root',body:[]}, stack=[root], withs=[]; let selects=0, objects=0;
  const top=()=>stack.at(-1), add=n=>{ top().body.push(n); };
  const open=n=>{ add(n); stack.push({k:n.k,n,body:n.body}); };
  const stray=(name,line)=>add({k:'s',node:['stray',name],line});
  const ex=(tokens,line)=>{ try { const r=new Reader(tokens,withs), e=r.expr(); if (!r.done || !tokens.length) throw Error('extra'); return e; } catch { return ['raw',...tokens.map(t=>t.t+':'+String(t.v).toLowerCase())]; } };
  const cut=(tokens,w,from=0)=>{ let d=0; for (let i=from;i<tokens.length;i++) { const v=word(tokens[i]); if (tokens[i].t==='op' && v==='(') d++; else if (tokens[i].t==='op' && v===')') d--; else if (!d && v===w && tokens[i].t!=='str') return i; } return -1; };
  const close=(kinds,name,line)=>{ if (kinds.includes(top().k)) { const f=stack.pop(); if (f.n) f.n.closed=line; return f; } stray(name,line); return null; };

  function inline(tokens,line) {
    // everything after Then on the same line, including nested single-line Ifs
    let i=0;
    const list=()=>{
      const out=[]; let cur=[];
      const flush=()=>{ if (cur.length) { const save=stack.length; stack.push({k:'inline',body:out}); simple(cur,line,true); stack.length=save; cur=[]; } };
      while (i<tokens.length) {
        const w=word(tokens[i]);
        if (tokens[i].t==='id' && w==='else') break;
        if (tokens[i].t==='op' && w===':') { flush(); i++; continue; }
        if (tokens[i].t==='id' && w==='if' && !cur.length) {
          const th=cut(tokens,'then',i); if (th<0) { cur=tokens.slice(i); i=tokens.length; break; }
          const n={k:'if',cond:ex(tokens.slice(i+1,th),line),then:[],else:[],line,closed:line}; i=th+1; n.then=list();
          if (i<tokens.length && word(tokens[i])==='else') { i++; n.else=list(); }
          out.push(n); continue;
        }
        cur.push(tokens[i++]);
      }
      flush(); return out;
    };
    const a=list(); let b=[];
    if (word(tokens[i])==='else') { i++; b=list(); }
    return [a,b];
  }

  function simple(k,line,single=false) {
    const w=k[0].t==='id'?word(k[0]):'', w1=word(k[1]);
    if (single && k.length===1 && k[0].t==='num') return add({k:'s',node:['goto',String(k[0].v)],line});
    if (['dim','const','static'].includes(w) || (['private','public'].includes(w))) return;
    if (k[0].t==='id' && w1==='=' ) return add({k:'s',node:parseStatement(k,withs),line});
    if (w==='for') {
      if (w1==='each') { const at=cut(k,'in'); return open({k:'foreach',v:ex(k.slice(2,at)),x:ex(k.slice(at+1)),body:[],line}); }
      const eq=cut(k,'='), to=cut(k,'to'), st=cut(k,'step');
      return open({k:'for',v:ex(k.slice(1,eq)),from:ex(k.slice(eq+1,to)),to:ex(k.slice(to+1,st<0?undefined:st)),step:st<0?['num',1,'integer']:ex(k.slice(st+1)),body:[],line});
    }
    if (w==='next') {
      let rest=k.slice(1);
      do { const at=cut(rest,','), one=at<0?rest:rest.slice(0,at), f=close(['for','foreach'],'next',line); rest=at<0?[]:rest.slice(at+1); if (f && one.length && JSON.stringify(ex(one))!==JSON.stringify(f.n.v)) f.n.otherNext=true; } while (rest.length);
      return;
    }
    if (w==='do') return open({k:'do',pre:w1==='while'?ex(k.slice(2)):w1==='until'?['until',ex(k.slice(2))]:null,post:null,body:[],line});
    if (w==='while') return open({k:'do',pre:ex(k.slice(1)),post:null,body:[],line});
    if (w==='wend') return void close(['do'],'loop',line);
    if (w==='loop') { const f=close(['do'],'loop',line); if (f && w1) f.n.post=w1==='until'?['until',ex(k.slice(2))]:ex(k.slice(2)); else if (!f && w1) stray('loop condition',line); return; }
    if (w==='with') { const id='with#'+ ++objects; add({k:'with',id,x:ex(k.slice(1)),line}); withs.push(['once',id]); stack.push({k:'with',body:top().body}); return; }
    if (w==='end' && w1==='with') { if (top().k==='with') { stack.pop(); withs.pop(); } else stray('end with',line); return; }
    if (w==='select') return open({k:'select',id:++selects,x:ex(k.slice(2)),cases:[],line,body:[]});
    if (w==='case') {
      const f=top();
      if (f.k!=='case' && f.k!=='select') return stray('case',line);
      if (f.k==='case') stack.pop();
      const n=top().n, c={conds:null,body:[],line};
      if (w1!=='else') { c.conds=[]; let rest=k.slice(1); while (rest.length) { const at=cut(rest,','); const one=at<0?rest:rest.slice(0,at); rest=at<0?[]:rest.slice(at+1); const to=cut(one,'to'); if (word(one[0])==='is') c.conds.push([word(one[1]),null,ex(one.slice(2))]); else if (to>0) c.conds.push(['range',ex(one.slice(0,to)),ex(one.slice(to+1))]); else c.conds.push(['=',null,ex(one)]); } }
      n.cases.push(c); stack.push({k:'case',n:null,body:c.body}); return;
    }
    if (w==='end' && w1==='select') { if (top().k==='case') stack.pop(); close(['select'],'end select',line); return; }
    if (w==='if') {
      const th=cut(k,'then'); if (th<0) return add({k:'s',node:parseStatement(k,withs),line});
      const n={k:'if',cond:ex(k.slice(1,th)),then:[],else:[],line};
      if (th===k.length-1) { add(n); stack.push({k:'if',n,body:n.then}); return; }
      [n.then,n.else]=inline(k.slice(th+1),line); n.closed=line; add(n); return;
    }
    if (w==='else' && k.length===1) { if (top().k!=='if') return stray('else',line); const f=top(); f.body=f.n.else; f.n.elseLine=line; f.k='else'; return; }
    if (w==='elseif' || (w==='else' && w1==='if')) {
      if (top().k!=='if') return stray('elseif',line);
      const s=w==='elseif'?1:2, th=cut(k,'then'), f=top(), n={k:'if',cond:ex(k.slice(s,th<0?undefined:th)),then:[],else:[],line,chained:true};
      f.n.else.push(n); f.chain=[...(f.chain||[]),f.n]; f.n=n; f.body=n.then; return;
    }
    if (w==='end' && w1==='if') { const f=top(); if (f.k!=='if' && f.k!=='else') return stray('end if',line); stack.pop(); for (const n of [f.n,...(f.chain||[])]) n.closed=line; return; }
    add({k:'s',node:parseStatement(k,withs),line});
  }
  for (const {text,line} of lines) {
    const tokens=tokenize(text);
    if (!tokens.length) continue;
    if (tokens[0].t==='num') { add({k:'line',n:tokens[0].v,line}); tokens.shift(); if (tokens[0]?.v===':') tokens.shift(); }
    if (tokens.length>1 && tokens[0].t==='id' && tokens[1].t==='op' && tokens[1].v===':' && !['else','next','loop','wend','return','resume','beep','end','stop'].includes(word(tokens[0])) && !(tokens[1].sp)) {
      add({k:'label',name:word(tokens[0]),line}); tokens.splice(0,2);
    }
    if (!tokens.length) continue;
    if (word(tokens[0])==='if') { // a colon after Then belongs to the single-line form
      const th=cut(tokens,'then'); if (th>0 && th<tokens.length-1 && tokens[th+1].v!==':') { simple(tokens,line); continue; }
    }
    for (const part of splitColons(tokens)) if (part.length) simple(part,line);
  }
  return root.body;
}

// ---- declarations
export function parseDeclaration(tokens) {
  // name [(bounds)] [As [New] Type [* n]] [= value], ...
  const out=[]; let i=0;
  const at=()=>word(tokens[i]);
  while (i<tokens.length) {
    if (at()==='withevents') i++;
    const d={name:at(),type:tokens[i].type||'variant',array:false,dims:null}; i++;
    if (at()==='(') { d.array=true; const from=++i; let depth=1; while (i<tokens.length && depth) { if (at()==='(') depth++; if (at()===')') depth--; i++; } d.dims=tokens.slice(from,i-1); }
    if (at()==='as') { i++; if (at()==='new') { d.isNew=true; i++; } let n=at(); i++; while (at()==='.') { n+='.'+word(tokens[i+1]); i+=2; } d.type=bareType(n); if (at()==='*') { i++; d.fixed=tokens[i++]; } }
    if (at()==='=') { i++; const from=i; let depth=0; while (i<tokens.length && (depth || at()!==',')) { if (at()==='(') depth++; if (at()===')') depth--; i++; } d.value=tokens.slice(from,i); }
    out.push(d);
    while (i<tokens.length && at()!==',') i++;
    i++;
  }
  return out;
}

const HEADER=/^\s*((?:(?:public|private|friend|static)\s+)*)(sub|function|property\s+(?:get|let|set))\s+(\[[^\]]+\]|[\w\u0080-\uffff]+)([$%&!#@]?)\s*(.*)$/iu;
export function parseHeader(text) {
  const m=HEADER.exec(text); if (!m) return null;
  const tokens=tokenize(m[5]); let i=0, params=[];
  const kind=m[2].toLowerCase().replace(/\s+/g,' ');
  if (word(tokens[0])==='(') {
    let d=1, cur=[]; i=1;
    const flush=()=>{
      if (!cur.length) return;
      const p={byVal:null,optional:false,paramArray:false};
      while (['byval','byref','optional','paramarray'].includes(word(cur[0])) && cur.length>1 && cur[1].t==='id') { const w=word(cur.shift()); if (w==='byval') p.byVal=true; else if (w==='byref') p.byVal=false; else p[w==='optional'?'optional':'paramArray']=true; }
      const [q]=parseDeclaration(cur); p.name=q.name; p.array=q.array; p.typed=cur.some(t=>word(t)==='as') || q.type!=='variant'; p.type=q.type; if (q.value) p.value=new Reader(q.value,[]).args(); params.push(p); cur=[];
    };
    for (;i<tokens.length && d;i++) { const v=tokens[i].t==='op'?tokens[i].v:''; if (v==='(') d++; if (v===')') { d--; if (!d) break; } if (v===',' && d===1) flush(); else cur.push(tokens[i]); }
    flush(); i++;
  }
  let returns=SUFFIX[m[4]]||null;
  if (word(tokens[i])==='as') { returns=bareType(tokens.slice(i+1).map(t=>t.v).join('')); }
  return {scope:m[1].trim().toLowerCase(),kind,name:m[3].replace(/^\[|\]$/g,'').toLowerCase(),params,returns};
}

// Parameters and result of a Declare statement.
const declared=text=>{ const m=/\bdeclare\s+(sub|function)\s+([^\s(]+)[^(]*(\(.*)$/i.exec(text), h=m && parseHeader(m[1]+' '+m[2]+m[3]); return h?{params:h.params,returns:h.returns}:{params:null,returns:null}; };
// The remark behind the code of a line.
const remark=text=>{ let quoted=false; for (let i=0;i<text.length;i++) { if (text[i]==='"') quoted=!quoted; else if (text[i]==="'" && !quoted) return text.slice(i+1).trim(); } return ''; };

export function parseFile(text,file='') {
  const lines=logicalLines(text), object={file,name:file.replace(/\.[^.]+$/,'').toLowerCase(),module:/\.bas$/i.test(file),vars:new Map(),consts:[],enums:[],types:[],declares:new Map(),compare:0,events:new Set(),controls:new Map(),procs:[]};
  let proc=null, block=null;
  for (const l of lines) {
    const attr=/^\s*Attribute\s+VB_Name\s*=\s*"([^"]+)"/i.exec(l.text);
    if (attr) { object.name=attr[1].toLowerCase(); continue; }
    if (/^\s*Attribute\s/i.test(l.text)) continue;
    if (proc) {
      if (/^\s*end\s+(sub|function|property)\b/i.test(l.text)) { proc.end=l.line; proc=null; }
      else proc.lines.push(l);
      continue;
    }
    if (/^\s*Option\s+Compare\s+Text\b/i.test(l.text)) { object.compare=1; continue; }
    const h=parseHeader(l.text);
    if (h) { proc={...h,line:l.line,end:l.last,lines:[],index:object.procs.length,object}; object.procs.push(proc); continue; }
    const c=/^\s*Begin\s+([\w.]+)\s+(\w+)/.exec(l.text);
    if (c) { object.controls.set(c[2].toLowerCase(),c[1].split('.').pop().toLowerCase()); continue; }
    const tokens=tokenize(l.text); if (!tokens.length) continue;
    let k=tokens; const scope=word(k[0]);
    if (block) { if (scope==='end') { block=null; continue; } if (block.k==='type') block.fields.push(...parseDeclaration(k)); else block.items.push({name:word(k[0]),value:k.length>2?k.slice(2):null}); continue; }
    if (['public','private','global','dim','friend','static'].includes(scope)) k=k.slice(1); else if (!['const','type','enum','declare','event'].includes(scope)) continue;
    const w=word(k[0]);
    if (w==='const') object.consts.push(...parseDeclaration(k.slice(1)));
    else if (w==='type') { block={k:'type',name:word(k[1]),fields:[]}; object.types.push(block); }
    else if (w==='enum') { block={k:'enum',name:word(k[1]),items:[]}; object.enums.push(block); }
    else if (w==='declare') { const n=word(k[2]), a=/\balias\s+"([^"]+)"/i.exec(l.text), lib=/\blib\s+"([^"]+)"/i.exec(l.text); object.declares.set(n,{name:(a?a[1]:n).toLowerCase(),lib:lib?.[1],...declared(l.text)}); }
    else if (w==='event') object.events.add(word(k[1]));
    else for (const d of parseDeclaration(k)) object.vars.set(d.name,{...d,scope,line:l.line,note:remark(l.text)});
  }
  return object;
}

// ---- normalised form of one procedure
const COMPARE={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>'};
const BOOLFN=new Set('isnull isempty ismissing isnumeric isdate isarray isobject iserror eof cbool'.split(' '));
const DEFAULTS={textbox:'text',label:'caption',checkbox:'value',optionbutton:'value',listbox:'text',combobox:'text',hscrollbar:'value',vscrollbar:'value',commandbutton:'value',frame:'caption',picturebox:'picture',image:'picture',filelistbox:'filename',dirlistbox:'path',drivelistbox:'drive'};

// Optional arguments that the compiler fills in for runtime functions; null keeps the call as written.
const FILLED={replace:[null,null,null,1,-1,'compare'],instr:[null,null,null,'compare'],instrb:[null,null,null,'compare'],instrrev:[null,null,-1,'compare'],strcomp:[null,null,'compare'],
  split:[null,' ',-1,'compare'],join:[null,' '],filter:[null,null,-1,'compare'],format:[null,null,1,1],datediff:[null,null,null,1,1],datepart:[null,null,1,1],weekday:[null,1],strconv:[null,null,0],msgbox:[null,0],round:[null,0]};
function fill(name,args,compare) {
  const f=FILLED[name]; if (!f || !args.length || args.some(a=>a[0]==='named')) return args;
  const out=[...args]; if (name.startsWith('instr') && name!=='instrrev' && out.length===2) out.unshift(['num',1]);
  for (let i=0;i<f.length;i++) if (f[i]!==null && (!out[i] || out[i][0]==='omitted')) { while (out.length<i) out.push(['omitted']); out[i]=typeof f[i]==='number'?['num',f[i]]:f[i]==='compare'?['num',compare]:['str',f[i]]; }
  return out;
}

// A conversion of a constant is a constant of that type, as long as it keeps the value.
const converted=(name,v)=>{
  if (name==='cbool') return v?-1:0;
  if (name==='cdbl' || name==='cdate') return v;
  if (name==='csng') return Math.fround(v);
  const limit={cbyte:[0,255],cint:[-32768,32767],clng:[-0x80000000,0x7FFFFFFF]}[name];
  if (limit) return Number.isInteger(v) && v>=limit[0] && v<=limit[1] ? v : null;
  return name==='ccur' && Number.isInteger(Number((v*10000).toFixed(6))) ? v : null;
};

export class Program {
  constructor(objects) {
    this.objects=objects; this.byName=new Map(objects.map(o=>[o.name,o]));
    this.consts=new Map(); this.enums=new Set(); this.types=new Map();
    for (const o of objects) {
      for (const t of o.types) this.types.set(t.name,t);
      for (const e of o.enums) { this.enums.add(e.name); let last=-1; for (const it of e.items) { let v=last+1; if (it.value) { const x=this.fold(new Reader(it.value,[]).expr(),o); v=x[0]==='num'?x[1]:NaN; } last=v; this.consts.set(it.name,['num',v,'long']); } }
      o.constants=new Map();
      for (const c of o.consts) if (c.value) { const v=this.typed(c,o); o.constants.set(c.name,v); if (o.module) this.consts.set(c.name,v); }
    }
    this.fieldOffsets=new Map();
    for (const t of this.types.values()) this.layout(t);
  }
  layout(t) {
    if (t.size!==undefined) return t;
    let at=0; t.size=null; t.align=1;
    for (const f of t.fields) {
      const s={byte:1,integer:2,boolean:2,variant:16,double:8,currency:8,date:8}[f.type] ?? 4, sub=this.types.get(f.type);
      let size=s, align=Math.min(4,s);
      if (sub) { const q=this.layout(sub); size=q.size; align=q.align; }
      if (f.fixed) { size=typeof f.fixed.v==='number'?f.fixed.v*2:null; align=2; }
      if (f.array) { if (f.dims?.length) { const n=elements(f.dims); size=size===null||n===null?null:size*n; } else { size=4; align=4; } }
      if (at!==null) { at=Math.ceil(at/align)*align; }
      f.offset=at; t.align=Math.max(t.align,align);
      if (!this.fieldOffsets.has(f.name)) this.fieldOffsets.set(f.name,new Set());
      this.fieldOffsets.get(f.name).add(at);
      at=at===null||size===null?null:at+size;
    }
    t.size=at===null?null:Math.ceil(at/t.align)*t.align;
    return t;
  }
  // A constant has the type that its declaration gives, otherwise that of its value.
  typed(c,o,p) { const v=this.fold(new Reader(c.value,[]).expr(),o,p); return v[0]==='num' && c.type!=='variant' ? ['num',v[1],this.enums.has(c.type)?'long':c.type] : v; }
  // The type of a default value shows only in a Variant.
  defaultOf(p,o) { if (!p.value) return null; const v=this.fold(p.value[0],o); return JSON.stringify(v[0]!=='num' || p.type==='variant' ? v : ['num',p.type==='single'?Math.fround(v[1]):held(v)]); }
  declareOf(n,o) { for (const q of [o,...this.objects.filter(x=>x.module && x!==o)]) for (const d of q.declares.values()) if (d.name===n) return d; return null; }
  defaultProperty(o,n) { return DEFAULTS[o.controls.get(n)]; }
  constant(n,o,p) { return p?.constants?.get(n) || o?.constants?.get(n) || this.consts.get(n) || vbConstants.get(n); }
  fold(e,o,p) {
    const f=x=>Array.isArray(x)?this.fold(x,o,p):x;
    if (e[0]==='paren') { const x=f(e[1]); return ['num','str'].includes(x[0])?x:['paren',x]; }
    if (e[0]==='name') {
      const n=e[1];
      if (n==='true') return ['num',-1,'boolean']; if (n==='false') return ['num',0,'boolean'];
      if (p?.locals?.has(n) || p?.params?.some(q=>q.name===n)) return e;
      if (o?.vars?.has(n) || o?.controls?.has(n)) return e;
      return this.constant(n,o,p) || e;
    }
    if (e[0]==='mem' && e[1][0]==='name' && (this.enums.has(e[1][1]) || this.byName.get(e[1][1])?.constants?.has(e[2]))) return this.constant(e[2],this.byName.get(e[1][1])) || e;
    const r=[e[0],...e.slice(1).map(f)], [k,a,b]=r;
    if (k==='neg' && a[0]==='num') return ['num',-a[1],['byte','boolean'].includes(a[2])?'integer':a[2]];
    if (k==='call' && r.length===3 && a[0]==='name' && b[0]==='num') { const v=converted(a[1],held(b)); if (v!==null) return ['num',v,CONVERT[a[1]]]; }
    if (r.length===3 && a?.[0]==='num' && b?.[0]==='num') {
      const x=held(a), y=held(b);
      const v={'+':x+y,'-':x-y,'*':x*y,'/':y?x/y:NaN,'^':x**y}[k];
      if (v!==undefined && Number.isFinite(v)) return ['num',v,operation(k,a[2],b[2])];
    }
    return r;
  }
}

export function normalise(proc,program) {
  if (proc.statements) return proc;
  const o=proc.object; proc.locals=new Map(); proc.constants=new Map(); proc.selectors=new Map(); proc.withs=new Map(); proc.dropped=0;
  for (const l of proc.lines) for (const part of splitColons(tokenize(l.text))) {
    const w=word(part[0]);
    if (part[0]?.t!=='id' || !['dim','static','const'].includes(w)) continue;
    for (const d of parseDeclaration(part.slice(1))) if (w==='const') { if (d.value) proc.constants.set(d.name,program.typed(d,o,proc)); } else proc.locals.set(d.name,{...d,static:w==='static'||/static/.test(proc.scope),line:l.line,note:remark(l.text)});
  }
  const params=new Map(proc.params.map((q,i)=>[q.name,{...q,i}]));
  const returnsValue=['function','property get'].includes(proc.kind);
  const boolish=e=>e[0]==='bool'||COMPARE[e[0]]||['typeof','is','like','lnot'].includes(e[0])||(['and','or','xor','not','eqv','imp'].includes(e[0])&&e.slice(1).every(boolish))||(e[0]==='call'&&e[1][0]==='name'&&BOOLFN.has(e[1][1]))||
    (e[0]==='local'&&proc.locals.get(e[1])?.type==='boolean')||(e[0]==='param'&&proc.params[e[1]]?.type==='boolean')||(e[0]==='num'&&(e[1]===0||e[1]===-1));
  // The opposite of a condition keeps in "turned" what turned it: a jump (j) or the operator Not (n).
  // They differ for Null, which is neither True nor False; the comparison asks the types for it.
  const lneg=(e,by='j')=>{
    const [k]=e, was=e.turned||'', bare=Object.assign([],e,{turned:''});
    const to=COMPARE[k]?bare.with(0,COMPARE[k]):k==='lnot'||(k==='not'&&boolish(e[1]))?Object.assign([],e[1]):[boolish(e)?'not':'lnot',bare];
    to.turned=was.endsWith(by)?was.slice(0,-1):was+by; return to;
  };
  const types=new Types(program,proc);
  const classify=n=>{
    if (HIDDEN.test(n)) return ['local',n];
    if (n==='me') return ['me'];
    if (n===proc.name && returnsValue) return ['result'];
    if (params.has(n)) return ['param',params.get(n).i,n];
    if (proc.locals.has(n)) return ['local',n];
    if (/^(var|arg|tmp|reg|eax|ebx|ecx|edx|esi|edi|ebp|esp|st)_?[0-9A-F]*$/i.test(n) && !o.vars.has(n)) return ['local',n];
    if (o.vars.has(n)) return ['var',o.name,n];
    if (o.procs.some(q=>q.name===n)) return ['proc',o.name,n];
    if (o.controls.has(n)) return ['name',n];
    for (const q of program.objects) if (q.module && q!==o) {
      if (q.vars.has(n) && ['public','global'].includes(q.vars.get(n).scope)) return ['var',q.name,n];
      if (q.procs.some(x=>x.name===n && !/private/.test(x.scope))) return ['proc',q.name,n];
      if (q.declares.has(n)) return ['name',q.declares.get(n).name];
    }
    if (o.declares.has(n)) return ['name',o.declares.get(n).name];
    if (/^(m|field|fld|g|global|glob|data|mem|static|module)_[0-9A-F]+$/i.test(n)) return ['var',/^(g|global|glob|data|module)_/i.test(n)?'':o.name,n];
    return ['name',n];
  };
  // Bottom-up: classify names, flip negated comparisons, drop what the file cannot hold.
  const canon=e=>{
    if (!Array.isArray(e)) return e;
    const k=e[0];
    if (k==='paren') return canon(e[1]);
    if (k==='name') return classify(e[1]);
    if (k==='mem') {
      if (e[1][0]==='name') {
        if (e[1][1]==='me') { const c=classify(e[2]); if (c[0]==='result') return ['proc',o.name,e[2]]; if (c[0]!=='local' && c[0]!=='param') return c; return ['name',e[2]]; }
        const q=program.byName.get(e[1][1]);
        if (q?.module && !proc.locals.has(e[1][1]) && !params.has(e[1][1])) { if (q.vars.has(e[2])) return ['var',q.name,e[2]]; if (q.procs.some(x=>x.name===e[2])) return ['proc',q.name,e[2]]; }
      }
      const b=canon(e[1]);
      if (b[0]==='name' && DEFAULTS[o.controls.get(b[1])]===e[2]) return b;
      if (b[0]==='call' && b[1][0]==='name' && DEFAULTS[o.controls.get(b[1][1])]===e[2]) return b;
      if (b[0]==='name' && b[1]==='vba') return ['name',e[2]];
      return ['mem',b,e[2]];
    }
    if (k==='call' || k==='do') {
      let t;
      if (e[1][0]==='name' && e[1][1]===proc.name && k==='call' && returnsValue) t=['proc',o.name,proc.name]; else t=canon(e[1]);
      const args=e.slice(2).map(a=>a[0]==='byval'?a[1]:a).map(a=>a[0]==='paren'&&['name','mem'].includes(a[1][0])?['byvalue',canon(a[1])]:canon(a));
      while (args.length && args.at(-1)[0]==='omitted') args.pop();
      if (t[0]==='name' && /^[lu]bound$/.test(t[1]) && args.length===2 && args[1][0]==='num' && args[1][1]===1) args.pop();
      if (t[0]==='mem' && t[2]==='item' && args.length && t[1][0]==='local' && proc.locals.get(t[1][1])?.type==='collection') t=t[1];
      if (k==='call' && !args.length) return t;
      const r=[k,t,...t[0]==='name'?fill(t[1],args,o.compare):args];
      // ByVal in a call says something only where a Declare leaves it open.
      if (t[0]==='name' && program.declareOf(t[1],o)) r.byVal=e.slice(2).map(a=>a[0]==='byval');
      return r;
    }
    const r=[k,...e.slice(1).map(canon)];
    if (k==='io' && r[2]?.[0]==='me') r.splice(2,1);
    if (k==='not') { const x=r[1]; if (COMPARE[x[0]]||x[0]==='lnot'||(x[0]==='not'&&boolish(x[1]))) return lneg(x,'n'); r.turned='n'; }
    return r;
  };
  // The object of the With around it, for a member that starts with a dot.
  const around=e=>!Array.isArray(e)?e:e[0]==='once'?proc.withs.get(e[1])||['name','?with']:e.map(around);
  const x=e=>canon(program.fold(around(e),o,proc));
  const cond=e=>e[0]==='until'?lneg(x(e[1])):x(e);

  const build=list=>{
    const out=[];
    for (const n of list) {
      if (n.k==='label') out.push({...n});
      else if (n.k==='line') out.push({k:'line',n:n.n,line:n.line});
      else if (n.k==='with') {
        // VB6 evaluates the object once and keeps it. That shows as soon as a function runs.
        const v=x(n.x), path=types.isPath(v); proc.withs.set(n.id,path?around(n.x):['name',n.id]);
        if (!path) { proc.selectors.set(n.id,v); out.push({k:'s',node:['set',['local',n.id],v],line:n.line}); }
      }
      else if (n.k==='s') {
        const a=n.node;
        if (a[0]==='do' && ((a[1][0]==='mem' && a[1][1][0]==='name' && a[1][1][1]==='debug')) || (a[0]==='io' && a[2]?.[0]==='name' && a[2][1]==='debug')) { proc.dropped++; continue; }
        // One statement per array: the compiler treats them one after another.
        if (a[0]==='redim' || a[0]==='redimpreserve') for (const q of a.slice(1)) out.push({k:'s',node:x([a[0],q]),line:n.line});
        else if (a[0]==='io' && a[1]==='erase') { for (const q of a.slice(2)) if (q[0]!=='punct') out.push({k:'s',node:x(['io','erase',q]),line:n.line}); }
        else out.push({k:'s',node:x(a),line:n.line});
      }
      else if (n.k==='if') out.push({...n,cond:x(n.cond),then:build(n.then),else:build(n.else)});
      else if (n.k==='do') out.push({...n,pre:n.pre&&cond(n.pre),post:n.post&&cond(n.post),body:build(n.body)});
      else if (n.k==='for') out.push({...n,v:x(n.v),from:x(n.from),to:x(n.to),step:x(n.step),body:build(n.body)});
      else if (n.k==='foreach') out.push({...n,v:x(n.v),x:x(n.x),body:build(n.body)});
      else if (n.k==='select') {
        // The compiler stores the selector once and tests it from top to bottom.
        const v=['local','select#'+n.id]; proc.selectors.set(v[1],x(n.x));
        out.push({k:'s',node:['assign',v,x(n.x)],line:n.line});
        const test=c=>c[0]==='range'?['and',['>=',v,x(c[1])],['<=',v,x(c[2])]]:[c[0],v,x(c[2])];
        let into=out, last=null;
        for (const c of n.cases) {
          if (!c.conds) { if (last) last.else.push(...build(c.body)); else into.push(...build(c.body)); continue; }
          const q={k:'if',cond:c.conds.map(test).reduce((a,b)=>['or',a,b]),then:build(c.body),else:[],line:c.line,closed:n.closed,chained:!!last};
          (last?last.else:into).push(q); last=q;
        }
        if (!n.closed) out.push({k:'s',node:['stray','unclosed select'],line:n.line});
      }
    }
    return out;
  };
  let body=build(parseBody(proc.lines));

  const JUMPS=new Set(['goto','gosub','onerrorgoto','resumeto','ongoto','ongosub']);
  const visit=(list,fn)=>{ for (const n of list) { fn(n,list); for (const k of ['then','else','body']) if (n[k]) visit(n[k],fn); } };
  const refs=()=>{ const m=new Map(); visit(body,n=>{ if (n.k==='s' && JUMPS.has(n.node[0])) for (const t of n.node.slice(n.node[0].startsWith('ong')?2:1)) m.set(t,(m.get(t)||0)+1); }); return m; };
  const retarget=(from,to)=>visit(body,n=>{ if (n.k==='s' && JUMPS.has(n.node[0])) n.node=n.node.map((t,i)=>i>=(n.node[0].startsWith('ong')?2:1)&&t===from?to:t); });
  // A numbered line that is a jump target is also a label.
  { const r=refs(); visit(body,(n,list)=>{ if (n.k==='line' && r.has(String(n.n)) && !n.done) { n.done=true; list.splice(list.indexOf(n),0,{k:'label',name:String(n.n),line:n.line}); } }); }
  const merge=list=>{ for (let i=1;i<list.length;i++) if (list[i].k==='label' && list[i-1].k==='label') { retarget(list[i].name,list[i-1].name); list.splice(i--,1); } for (const n of list) for (const k of ['then','else','body']) if (n[k]) merge(n[k]); };
  merge(body);
  const isGoto=(n,l)=>n?.k==='s' && n.node[0]==='goto' && (l===undefined||n.node[1]===l);
  // A jump to the place just after a loop is Exit For or Exit Do.
  const exits=(list,loops,after)=>{
    list.forEach((n,i)=>{
      const next=list[i+1], here=next?(next.k==='label'?new Set([next.name]):new Set()):after;
      if (isGoto(n)) { for (const [kind,set] of Object.entries(loops)) if (set.has(n.node[1])) { n.node=['exit',kind]; break; } }
      else if (n.k==='if') { exits(n.then,loops,here); exits(n.else,loops,here); }
      else if (n.k==='do') exits(n.body,{...loops,do:here},new Set());
      else if (n.k==='for'||n.k==='foreach') exits(n.body,{...loops,for:here},new Set());
    });
  };
  exits(body,{},new Set());
  const drop=()=>{ const r=refs(); const f=list=>{ for (let i=list.length-1;i>=0;i--) { const n=list[i]; if (n.k==='label' && !r.has(n.name)) list.splice(i,1); else for (const k of ['then','else','body']) if (n[k]) f(n[k]); } }; f(body); return r; };
  const isExit=(n,k)=>n?.k==='s' && n.node[0]==='exit' && n.node[1]===k;
  const shape=list=>{
    for (const n of list) for (const k of ['then','else','body']) if (n[k]) shape(n[k]);
    const r=refs();
    for (let i=list.length-1;i>=0;i--) {
      const n=list[i];
      // L: If c Then ... GoTo L: End If   is the code of Do While c ... Loop
      if (n.k==='if' && !n.else.length && list[i-1]?.k==='label' && isGoto(n.then.at(-1),list[i-1].name) && r.get(list[i-1].name)===1) { list[i]={k:'do',pre:n.cond,post:null,body:n.then.slice(0,-1),line:n.line,closed:n.closed}; continue; }
      if (n.k==='do' && !n.pre && !n.post && n.body[0]?.k==='if' && n.body[0].then.length===1 && isExit(n.body[0].then[0],'do') && !n.body[0].else.length) { n.pre=lneg(n.body[0].cond); n.body.shift(); }
      else if (n.k==='do' && !n.pre && !n.post && n.body.at(-1)?.k==='if' && n.body.at(-1).then.length===1 && isExit(n.body.at(-1).then[0],'do') && !n.body.at(-1).else.length) { n.post=lneg(n.body.at(-1).cond); n.body.pop(); }
      // If c Then GoTo L: ...: L:   is   If Not c Then ...: End If
      if (n.k==='if' && n.closed && !n.else.length && isGoto(n.then.at(-1))) {
        const to=n.then.at(-1).node[1], j=list.findIndex((q,k)=>k>i && q.k==='label' && q.name===to);
        if (j>i+1 || (j===i+1 && n.then.length>1)) {
          const inner=list.splice(i+1,j-i-1);
          if (n.then.length===1) list[i]={...n,cond:lneg(n.cond),then:inner}; else { n.then.pop(); n.else=inner; }
        }
      }
    }
  };
  for (let i=0;i<4;i++) { const before=JSON.stringify([...refs()]); shape(body); drop(); merge(body); if (JSON.stringify([...refs()])===before) break; }
  drop();

  const out=[], emit=(node,line,closer=false)=>out.push({node,line,closer});
  const flat=list=>{
    for (const n of list) {
      if (n.k==='label') emit(['label',n.name],n.line);
      else if (n.k==='line') emit(['line',n.n],n.line);
      else if (n.k==='s') emit(n.node,n.line);
      else if (n.k==='if') {
        let q=n, head='if';
        for (;;) {
          emit([head,q.cond],q.line); flat(q.then);
          if (q.else.length===1 && q.else[0].k==='if') { q=q.else[0]; head='elseif'; continue; }
          if (q.else.length) { emit(['else'],q.elseLine||q.else[0].line||q.line,true); flat(q.else); }
          break;
        }
        if (n.closed) emit(['endif'],n.closed,true);
      }
      else if (n.k==='do') { emit(['loop',...(n.pre?[n.pre]:[])],n.line,!n.pre); flat(n.body); if (n.closed) emit(['endloop',...(n.post?[n.post]:[])],n.closed,!n.post); }
      else if (n.k==='for') { emit(['for',n.v,n.from,n.to,n.step],n.line); flat(n.body); if (n.closed) emit(n.otherNext?['stray','next with another variable']:['next'],n.closed,true); }
      else if (n.k==='foreach') { emit(['foreach',n.v,n.x],n.line); flat(n.body); if (n.closed) emit(n.otherNext?['stray','next with another variable']:['next'],n.closed,true); }
    }
  };
  flat(body);
  proc.statements=out; proc.boolish=boolish;
  return proc;
}

const passed=e=>e.slice(2).map((x,i)=>(e.byVal?.[i]?'byval ':'')+print(x)).join(', ');
export function print(e) {
  if (!Array.isArray(e)) return String(e);
  const [k,...a]=e, p=x=>print(x), list=x=>x.map(p).join(', ');
  if (k==='num') return String(a[0]); if (k==='str') return JSON.stringify(a[0]);
  if (k==='name'||k==='local') return a[0]; if (k==='var'||k==='proc') return a[1]; if (k==='param') return a[1]; if (k==='result') return '<result>'; if (k==='unknown') return '?';
  if (k==='mem') return p(a[0])+'.'+a[1]; if (k==='call') return p(a[0])+'('+passed(e)+')';
  if (k==='do') return p(a[0])+' '+passed(e); if (k==='assign') return p(a[0])+' = '+p(a[1]); if (k==='set') return 'Set '+p(a[0])+' = '+p(a[1]);
  if (k==='punct'||k==='word') return a[0]; if (k==='omitted') return ''; if (k==='neg') return '-'+p(a[0]);
  if (a.length===2 && /^\W|^(and|or|xor|eqv|imp|mod|like|is|to)$/.test(k)) return '('+p(a[0])+' '+k+' '+p(a[1])+')';
  return k+(a.length?' '+list(a):'');
}

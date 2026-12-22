// The declarations of a module that was compiled to machine code. The class
// records and cleanup lists of the file name some of them. The others are the
// names that the recovered procedures use, so all procedures are read first.
import {runtimeRegisters} from './arguments.mjs';
import {Variable} from './pcode-frame.mjs';
import {dataOf,described,membersOf,moduleHead} from './pcode.mjs';
import {callsFor} from './pcode-calls.mjs';
import {masked} from './review.mjs';

const sizes={Byte:1,Boolean:2,Integer:2,Long:4,Single:4,String:4,Object:4,Double:8,Date:8,Currency:8,Variant:16};
// A class and an enumeration fill four bytes.
const sizeOf=type=>sizes[type]??4;
const outside=/(?<![\p{L}\p{N}_.])(?:Me\.)?(m_[0-9A-F]+|global_[0-9A-F]+|[\p{L}_][\p{L}\p{N}_]*_var_[0-9A-F]+)(?![\p{L}\p{N}_])/gu;
const textCall=/^__vba(?:StrText(?:Cmp|Like)|VarText(?:(?:Tst|Cmp)(?:Eq|Ne|Lt|Le|Gt|Ge)|Like(?:Var)?))$/;
const binaryCall=/^__vba(?:Str(?:Cmp|Like)|Var(?:(?:Tst|Cmp)(?:Eq|Ne|Lt|Le|Gt|Ge)|Like(?:Var)?))$/;

// What a module compares with. An explicit compare argument is printed with the
// call, so InStr(1, a, b, vbTextCompare) says nothing about the module.
export const optionCompare=({text,binary})=>text?binary?'mixed':'Text':'';

// The runtime routine behind each call: [address, name].
export function runtimeCalls(s, flow) {
  const {an}=s, held=runtimeRegisters(flow.blocks,an.iatNames), out=[];
  for (const b of flow.blocks) for (const i of b.insns) {
    if (i.mn!=='call') continue;
    const o=i.ops?.[0];
    const name=o?.t==='r'?held(o.r,b.start,i.va):o?.t==='j'?an.thunks.get(o.v):o?.t==='m' && !o.base && !o.idx?an.iatNames.get(o.disp>>>0):undefined;
    if (name) out.push([i.va,name]);
  }
  return out;
}

// Lines that the option line of their module makes wrong. In a mixed module
// there is none, so its text comparisons would read as binary ones. Under
// Option Compare Text, InStr without a compare argument is not a binary search.
export function markComparisons(doc, option, textCalls) {
  if (!option) return;
  const code=doc.lines.filter(l=>l.va && l.kind!=='label' && l.kind!=='comment'), wrong=new Set();
  if (option==='mixed') for (const va of textCalls) {
    const after=code.filter(l=>l.va>=va), line=after.length ? after.reduce((a,b)=>b.va<a.va?b:a) : code.at(-1);
    if (line) wrong.add(line);
  } else for (const l of code) if (/(?<![\p{L}\p{N}_.])InStrB?\(/u.test(masked(l.text)) && !/vbTextCompare/.test(l.text)) wrong.add(l);
  for (const l of wrong) l.issues=[...new Set([...l.issues||[],'unproven-line'])];
}

// One variable as all procedures see it: [{type, sure, array}] → the same form.
// A sure type wins over a size that agrees with it. Two answers that cannot
// both be true leave the type unknown.
export function merged(list) {
  const seen=list.filter(q=>q.type || q.array), array=seen.some(q=>q.array), unknown={type:'',sure:false,array};
  if (array && seen.some(q=>!q.array && q.sure)) return {...unknown,clash:true};
  // A plain use of an array only shows the four bytes of its pointer.
  const typed=seen.filter(q=>q.type && (!array || q.array));
  let sure=[...new Set(typed.filter(q=>q.sure).map(q=>q.type))];
  if (sure.some(t=>!(t in sizes))) sure=sure.filter(t=>t!=='Object');
  const open=[...new Set(typed.filter(q=>!q.sure).map(q=>q.type))];
  if (sure.length>1 || new Set([...sure,...open].map(sizeOf)).size>1) return {...unknown,clash:true};
  return sure.length?{type:sure[0],sure:true,array}:open.length?{type:open[0],sure:false,array}:unknown;
}

// "value without a name of its own": the engine numbers a result that the code
// computes and keeps for later, or never uses. A remark behind a type says that
// the code leaves it open, as in the declarations read from P-Code.
export function declareTemporaries(doc) {
  const names=new Set(), known=new Set();
  for (const l of doc.lines) {
    const code=masked(l.text), own=/^\s*(?:Dim|Static)\s+(tmp\d+)\b/i.exec(code);
    if (l.kind==='decl' && / '/.test(l.text)) l.issues=[...new Set([...l.issues||[],'inferred-declaration'])];
    if (own) known.add(own[1]);
    else if (l.kind!=='comment') for (const m of code.matchAll(/(?<![\p{L}\p{N}_.])tmp\d+\b/gu)) names.add(m[0]);
  }
  const list=[...names].filter(n=>!known.has(n)).sort((a,b)=>a.slice(3)-b.slice(3))
    .map(n=>({text:`Dim ${n} As Variant ' a value without a name of its own, type not known`,indent:1,kind:'decl',added:true,issues:['inferred-declaration']}));
  if (!list.length) return;
  const last=doc.lines.findLastIndex(l=>l.kind==='decl');
  doc.lines.splice(last+1,0,...list,...last<0?[{text:'',indent:1,added:true}]:[]);
}

export function nativeModules(s, cp) {
  const {an,project}=s, uses=new Map(), compares=new Map(), places=new Map(), inner=new Map();
  for (const [va,name] of an.globals||[]) { const k=name.toUpperCase();places.set(k,[...places.get(k)||[],va]); }
  // Static variables of a class lie in a block of their own as well.
  const blocks=project.objects.flatMap(o=>[[o.modulePublicVA,o.index],[o.moduleStaticVA,o.index]])
    .filter(b=>b[0]).sort((a,b)=>a[0]-b[0]);
  const first=project.objects.find(o=>o.kind==='Module')?.index, home=f=>project.objects[f.obj]?f.obj:-1;

  // Every name leads to one entry: the data address or the offset in the object.
  function entry(name, obj) {
    const upper=name.toUpperCase(), field=/^M_([0-9A-F]+)$/.exec(upper), list=places.get(upper);
    const at=field?parseInt(field[1],16):list?.[0] ?? (/^GLOBAL_/.test(upper)?parseInt(upper.slice(7),16):undefined);
    if (at===undefined) return;
    const owner=field?obj:blocks.findLast(([from])=>from<=at)?.[1] ?? first ?? obj;
    const key=(field?obj+'/':'')+upper;
    if (!uses.has(key)) uses.set(key,{name,at,owner,twice:list?.length>1,users:new Set(),seen:[]});
    const u=uses.get(key);
    u.users.add(obj);
    return u;
  }
  function read(f, {doc,flow}) {
    for (const l of doc.lines) if (l.kind!=='comment') for (const m of masked(l.text).matchAll(outside)) entry(m[1],home(f));
    for (const q of doc.fields||[]) {
      const u=uses.get((/^(?:Me\.)?m_/i.test(q.name)?home(f)+'/':'')+q.name.replace(/^Me\./i,'').toUpperCase());
      u?.seen.push(q);
    }
    for (const [at,sure] of doc.inner||[]) if (sure || !inner.has(at)) inner.set(at,sure);
    delete doc.inner;
    const calls=runtimeCalls(s,flow), text=calls.filter(c=>textCall.test(c[1])).map(c=>c[0]);
    const c=compares.get(f.obj)||compares.set(f.obj,{text:false,binary:false}).get(f.obj);
    c.text||=text.length>0;
    c.binary||=calls.some(c=>binaryCall.test(c[1]));
    return text;
  }
  const compare=index=>optionCompare(compares.get(index)||{});
  // Is the name a place inside a variable that some procedure uses as a wider one? True, or false when only
  // a read of four bytes, an odd address or an unsure type says so.
  function inside(name, obj) {
    const field=/^m_/i.test(name), u=uses.get((field?obj+'/':'')+name.toUpperCase());
    if (!u || u.twice) return;
    if (!field) return inner.get('g'+u.at) ?? (u.at&1?false:undefined);
    for (let k=1;k<4 && k<=u.at;k++) {
      const q=uses.get(obj+'/M_'+(u.at-k).toString(16).toUpperCase()), type=q && merged(q.seen);
      if (type?.type && !type.array && Math.min(4,sizeOf(type.type))>k) return type.sure;
    }
  }
  function markParts(f, doc) {
    for (const l of doc.lines) {
      if (l.kind==='comment' || l.kind==='decl' || l.kind==='label') continue;
      const code=masked(l.text);
      for (const m of code.matchAll(outside)) {
        const part=inside(m[1],home(f));
        if (part || (part===false && /^\s+(?:And|Or|Xor)\s+-?\d/.test(code.slice(m.index+m[0].length)))) {l.issues=[...new Set([...l.issues||[],'unproven-line'])];break;}
      }
    }
  }

  // [{text, kind}]: the lines in front of the first procedure and their flags.
  function head(index) {
    const o=project.objects[index], out=[], own=[...uses.values()].filter(u=>u.owner===index);
    if (!o) return own.map(u=>({text:`Private ${u.name} As Variant ' type not known`,kind:'incomplete-declaration'}));
    const {data,statics}=dataOf(s,index), all=new Map(), notes=new Map();
    const record=at=>data.get(at-(o.kind==='Module'?o.modulePublicVA:0))||(o.moduleStaticVA?statics.get(at-o.moduleStaticVA):undefined);
    for (const u of own) {
      const v=new Variable(u.name,{placed:true}), q=u.twice?{type:''}:merged(u.seen), e=u.twice?undefined:record(u.at);
      // The cleanup list is a record of the file and wins. It cannot name a class
      // and often leaves out what an array holds.
      if (e && !(e.type==='Object' && !e.array && q.sure && !(q.type in sizes))) described(v,e);
      if (q.array && !v.known && !v.record && !v.element) Object.assign(v,{isArray:true},q.sure?{element:q.type}:{elementVote:q.type});
      else if (!q.array && !v.known && !v.record && !v.isArray) { if (q.sure) v.known=q.type;else v.vote(q.type,.5); }
      if (u.twice) notes.set(u.name,'two places in the data have this name');
      else if (q.clash && !v.known && !v.record && !v.element) notes.set(u.name,'type not known, the procedures disagree');
      all.set(u.at,v);
    }
    // A call from another module names a public variable by its offset too.
    if (o.kind!=='Module') for (const [off,m] of membersOf(s,callsFor(s,cp),index)) {
      if (!m.events && !m.implements && !all.has(off)) all.set(off,new Variable('m_'+off.toString(16).toUpperCase(),{placed:true}));
    }
    const shared=new Set(own.filter(u=>[...u.users].some(k=>k!==index)).map(u=>u.at));
    const option=compare(index), lines=moduleHead(s,index,cp,all,at=>shared.has(at));
    if (option==='Text') out.push({text:'Option Compare Text'});
    if (all.size) out.push({text:"' Names like "+[...all.values()][0].name+' are not the original ones.'});
    for (const text of lines) {
      const [,start,name,note]=/^((?:Public|Private) (?:WithEvents )?([^\s(]+)(?:\([^)]*\))?) ' (.+)$/.exec(text)||[];
      if (start) out.push({text:start+(/WithEvents/.test(start)?' As Object':' As Variant')+" ' "+(notes.get(name)||note.replace('not recorded','not known').replace(/ bytes$/,'$&, type not known')),kind:'incomplete-declaration'});
      else out.push({text,kind:text.includes(" ' ")?'inferred-declaration':undefined});
    }
    return out;
  }
  return {read,compare,head,markParts};
}

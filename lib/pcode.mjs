import {decode,operandText,slotName} from './pcode-decode.mjs';
import {evaluate,textCompare,binaryCompare} from './pcode-eval.mjs';
import {cleanup,frameOf,Variable} from './pcode-frame.mjs';
import {callsFor} from './pcode-calls.mjs';
import {structure} from './pcode-structure.mjs';
import {doubts} from './pcode-expr.mjs';
import {compareOption} from './options.mjs';

const longest=30000;
const lazy=['text','cond','not','only','from','limit','step','list','item','counter','index','selector'];
const resultSlots={1:-0x86,2:-0x86,4:-0x88,8:-0x8C,16:-0x94};

// How a procedure ends says where its result lives and what the caller passes.
function ending(insns) {
  const last=insns.findLast(i=>/^ExitProc/.test(i.mn)), mn=last?.mn||'', a=k=>last.ops.filter(o=>o.k===k);
  if (/CbHresult/.test(mn)) { const size=a('2')[0]?.v||0;return {mn,slot:/Frame/.test(mn)?a('a')[0]?.v:resultSlots[size],size,hiddenArg:a('a').at(-1)?.v,type:{1:'Byte',16:'Variant'}[size]||''}; }
  if (/^ExitProc(?:Frame)?Cb/.test(mn)) { const size=a('2')[0]?.v||0;return {mn,slot:/Frame/.test(mn)?a('a')[0]?.v:resultSlots[size],size,hidden:true,type:size===16&&!/Frame/.test(mn)?'Variant':''}; }
  const fixed={ExitProcI2:[-0x86,''],ExitProcUI1:[-0x86,'Byte'],ExitProcR4:[-0x88,'Single'],ExitProcR8:[-0x8C,''],ExitProcCy:[-0x8C,'Currency'],ExitProcStr:[-0x88,'String']}[mn];
  if (fixed) return {mn,slot:fixed[0],type:fixed[1]};
  return {mn,maybe:mn==='ExitProc'?-0x88:undefined,type:''};
}

const facts=new WeakMap();
function factsOf(s) {
  let f=facts.get(s);
  if (!f) facts.set(s,f={code:new Map(),members:new Map()});
  return f;
}
function codeOf(s, p) {
  const {code}=factsOf(s);
  let c=code.get(p.va);
  if (c) return c;
  const d=decode(s.img.slice(p.va,p.size),p.va);
  c={errors:d.errors,end:ending(d.insns),frame:frameOf(s.img,p)};
  code.set(p.va,c);
  return {...c,insns:d.insns};
}

// What the code of a module shows about its Option statements. text: every
// comparison ignores case. mixed: only some do. base: Array(...) starts at 1.
export function optionsOf(s, index) {
  const all=factsOf(s).options??=new Map();
  if (all.has(index)) return all.get(index);
  const seen={text:[],binary:[]};
  let base=false;
  for (const p of s.pcode.values()) if (p.obj===index) for (const i of decode(s.img.slice(p.va,p.size),p.va).insns) {
    if (textCompare(i.mn)) seen.text.push(i.va);
    else if (binaryCompare(i.mn)) seen.binary.push(i.va);
    else if (i.mn==='ArrayRebase1Var') base=true;
  }
  const {line,flagged}=compareOption(seen);
  const out={text:!!seen.text.length && !flagged.length,mixed:flagged.length>0,base,lines:[line,base?'Option Base 1':''].filter(Boolean)};
  all.set(index,out);
  return out;
}

// Names and types the object records of the class give to its instance data.
export function membersOf(s, api, index) {
  const {members}=factsOf(s), o=s.project.objects[index];
  if (members.has(index)) return members.get(index);
  const out=new Map(), type={kind:'object',index};
  members.set(index,out);
  if (!o?.optInfoVA) return out;
  const inherited=Math.max(0,s.img.i16(o.optInfoVA+0x2a)), links=Math.max(0,s.img.i16(o.optInfoVA+0x28));
  for (let k=0;k<Math.min(links,4096);k++) {
    const m=api.member(type,0x1c+4*(inherited+k));
    if (m?.variable && !out.has(m.field)) out.set(m.field,{name:m.name,type:m.returnType||m.params?.[0]?.type||'',cls:m.returns,public:m.public,events:m.events,asNew:m.asNew});
    else if (m?.variable && !out.get(m.field).type) out.get(m.field).type=m.params?.[0]?.type||'';
  }
  // The object behind "Implements" takes four bytes in front of its record.
  for (const c of o.controls||[]) if (c.fieldOffset>4 && !out.has(c.fieldOffset-4) && api.implemented(c)) out.set(c.fieldOffset-4,{name:c.name,type:'Object',implements:true});
  return out;
}

// Strings, objects, arrays and records in the data of a module or a class.
export function dataOf(s, index) {
  const f=factsOf(s), o=s.project.objects[index];
  f.data??=new Map();
  if (!f.data.has(index)) f.data.set(index,o ? {data:cleanup(s.img,o.publicBytesVA).slots,statics:cleanup(s.img,o.staticBytesVA).slots} : {data:new Map(),statics:new Map()});
  return f.data.get(index);
}
const within=(slots,off)=>{ for (const [at,e] of slots) if (e.type==='record' && !e.array && off>=at && off<at+e.bytes) return [at,e.bytes];return null; };
export function described(v, e) {
  if (!e) return v;
  if (e.array) Object.assign(v,{array:e,element:e.type==='record'?'':e.type,isArray:true});
  else if (e.type==='record') Object.assign(v,{record:true,bytes:e.bytes});
  else if (!v.known) { v.known=e.type;v.loose=e.type==='Object'; }
  return v;
}

function usesOf(insns) {
  return insns.map(i=>{
    const u={}, a=i.ops.filter(o=>o.k==='a').map(o=>o.v);
    if (/^FFree|^F?ree1/.test(i.mn)) return {free:i.ops.flatMap(o=>o.list||[o.v])};
    if (!a.length) return u;
    for (const token of i.info?.movement.split('+')||[]) {
      const f=/:f\(%a(#2)?\)/.exec(token), off=a[f?.[1]?1:0];
      if (/:(?:fi|m)\(%a/.test(token)) u.read=a[0];
      else if (/^var:/.test(token)) u.temp=a[0];
      else if (/^ad:f/.test(token)) u[u.write!==undefined?'also':'address']=off;
      else if (/^(?:ld|ldfp|prn):f|^x:zero_source/.test(token)) u.read=off;
      else if (/^x:var_dup:f\(%a#2|^x:bstr_copy:f\(%a#2/.test(token)) { u.read=a[0];u.write=a[1]; }
      else if (f) u.write=off;
    }
    if (/^PopTmp/.test(i.mn)) u.temp=a[0];
    if (!i.info?.movement && i.info?.pushes && /^(?:arith|compare|unary|convert|concat|function|call)/.test(i.info.category)) u.temp=a[0];
    if (/^CVarRef|^CDargRef/.test(i.mn)) u.temp=a[0];
    return u;
  });
}
// ByVal String and Variant arguments are copied to a local at the very start.
// The local is the parameter then, unless the code still uses the argument.
function prologue(insns, uses, resultSlot) {
  const copies=new Map(), skip=new Set(), kinds=new Map();
  let i=0;
  for (;i<insns.length;) {
    const a=insns[i], b=insns[i+1];
    if (a.info?.category==='bos') { i++;continue; }
    let from, to, n=0;
    if (/^FDup(?:Var|Str)$/.test(a.mn)) [from,to,n]=[a.ops[0].v,a.ops[1].v,1];
    else if (/^(?:ILdRf|FLdR4)$/.test(a.mn) && b?.mn==='FStStrCopy') [from,to,n]=[a.ops[0].v,b.ops[0].v,2];
    else if (/^(?:ILdRf|FLdR4)$/.test(a.mn) && b?.mn==='FStAd') [from,to,n]=[a.ops[0].v,b.ops[0].v,2];
    else if (a.mn==='FLdRfVar' && b?.mn==='FStVarCopy') [from,to,n]=[a.ops[0].v,b.ops[0].v,2];
    if (!n || !(from>8) || !(to<0) || to===resultSlot || copies.has(to)) break;
    const elsewhere=uses.some((u,k)=>(k<i||k>=i+n) && [u.read,u.write,u.address].includes(from));
    if (elsewhere) break;
    copies.set(to,from);
    kinds.set(from,/Var/.test(a.mn)?'Variant':b?.mn==='FStAd'&&n===2?'Object':'String');
    for (let k=0;k<n;k++) skip.add(i+k);
    i+=n;
  }
  return {copies,skip,kinds};
}
// A value that must survive the next call waits in a slot below all variables.
// It is read once, in the same block. Everything here is a reason to believe
// that; without one the slot stays a variable, which is always right.
function waiting(insns, uses, frame, targets, resultSlot) {
  const local=[...frame.locals.keys()].filter(v=>v<0), defined=new Set(), rejected=new Set(), found=new Map(), fromCall=new Set();
  const calls=i=>/^(?:call|function)$/.test(i.info?.category||'') || /Call|^Late|^VarLate/.test(i.mn);
  const freed=uses.flatMap(u=>u.free||[]).filter(v=>v<0 && !frame.locals.has(v)), top=Math.max(-0x7FFF,...freed);
  insns.forEach((i,k)=>{
    const u=uses[k], off=u.write;
    if (/^For/.test(i.mn)) for (let j=k-1;j>=0&&j>k-12;j--) if (uses[j].address!==undefined) { local.push(uses[j].address);rejected.add(uses[j].address);break; }
    for (const v of [u.also,u.temp]) if (v!==undefined) rejected.add(v);
    // Its address goes to a call that fills it, so that starts a new value too.
    if (u.address!==undefined) defined.add(u.address);
    if (u.read!==undefined && !defined.has(u.read)) rejected.add(u.read);
    if (off===undefined) return;
    defined.add(off);
    // Only a call result or a half-done sum on the x87 stack has to wait.
    const before=insns.slice(Math.max(0,k-3),k).filter(x=>x.mn!=='GetLastError').at(-1), called=!!before && calls(before);
    if (!/^FSt(?:UI1|I2|R4|R8|FPR4|FPR8|Str|AdFunc)$/.test(i.mn) || !called && !/^FStFPR/.test(i.mn)) { rejected.add(off);return; }
    if (called) fromCall.add(off);
    const w=found.get(off)||{foreign:true,called:true};
    let read=-1, crossed=false, foreign=insns[k+1]?.mn==='GetLastError';
    for (let j=k+1;j<insns.length;j++) {
      // A value that waits longer than this is no part of one statement.
      if (j>k+1000 && read<0 || targets.has(insns[j].va) && read<0) { rejected.add(off);break; }
      if (uses[j].write===off || uses[j].address===off) break;
      if (uses[j].read===off) { if (read>=0) rejected.add(off);read=j;continue; }
      if (read>=0) continue;
      const movement=insns[j].info?.movement||'';
      if (calls(insns[j]) || insns[j].mn==='GetLastError' || fromCall.has(uses[j].read)) crossed=true;
      if (/^(?:branch|return)/.test(insns[j].info?.category||'')) { rejected.add(off);break; }
      // A finished statement in between means the source kept the value itself.
      if (/^(?:st:|stfp:|x:(?!zero_source|ld_|ad_|bstr_from))/.test(movement) && uses[j].write===undefined && !/_keep/.test(movement)) { rejected.add(off);break; }
    }
    if (read<0) rejected.add(off);
    w.foreign&&=foreign;
    w.called&&=crossed;
    found.set(off,w);
  });
  const other=new Set([...freed,...uses.map(u=>u.temp)]);
  uses.forEach((u,k)=>{ if (rejected.has(u.write) && !other.has(u.write) && !/NoPop$/.test(insns[k].mn)) local.push(u.write); });
  const deepest=Math.min(0,...local), out=new Set();
  for (const [off,w] of found) if (!rejected.has(off) && off<0 && off!==resultSlot && !frame.locals.has(off) && (w.foreign || off<deepest && (w.called || off<top))) out.add(off);
  return out;
}
// A With block keeps its object in a slot of its own and clears it at the end.
function withSlots(insns, uses, frame) {
  const out=new Map(), base=new Set(), cleared=new Set(), copied=new Set(), other=new Set();
  insns.forEach((i,k)=>{
    const off=i.ops[0]?.k==='a'?i.ops[0].v:undefined;
    if (off===undefined || off>=0) return;
    if (/^FMem/.test(i.mn) || /^FLdPr/.test(i.mn)) base.add(off);
    const p=insns[k-1];
    if (uses[k].address===off || uses[k].read===off && !/^F(?:Mem|LdPr)/.test(i.mn)) other.add(off);
    if (uses[k].write===off && p?.mn!=='LitNothing') { if (/^(?:ILdRf|FMemLd|ImpAdLd|MemLd|FLdR4)/.test(p?.mn||'')) copied.add(off); else other.add(off); }
    if (uses[k].write===off && (p?.mn==='LitNothing' || /^LitI4/.test(p?.mn||'') && p.ops[0]?.v===0)) cleared.add(off);
  });
  const sure=off=>base.has(off) && cleared.has(off) && copied.has(off) && !other.has(off);
  const last=Math.min(0,...[...frame.locals.keys()].filter(v=>!sure(v)));
  for (const off of base) if (cleared.has(off) && (!frame.locals.has(off) || sure(off) && off<last)) out.set(off,{current:null});
  return out;
}

// Local records with a known extent. Their fields are plain frame slots.
function recordsOf(insns, frame, end, withs) {
  const out=new Map(), add=(off,size)=>{ if (off<0 && size>0 && size<=-off) out.set(off,Math.max(size,out.get(off)||0)); };
  for (const [off,e] of frame.locals) if (e.type==='record' && !e.array) add(off,e.bytes);
  if (/Frame/.test(end.mn)) add(end.slot,end.size);
  insns.forEach((i,k)=>{
    if (i.mn!=='FLdRfVar') return;
    const next=insns[k+1], off=i.ops[0]?.v;
    if (next?.mn==='CopyBytes') add(off,next.ops[0]?.v);
    if (next?.mn!=='FStR4' || !withs.has(next.ops[0]?.v)) return;
    for (const m of insns.slice(k+2)) {
      if (m.mn==='FStR4' && m.ops[0]?.v===next.ops[0]?.v) break;
      if (/^FMem/.test(m.mn) && m.ops[0]?.v===next.ops[0]?.v) add(off,m.ops[1]?.v+(/R8|Cy|FPR8/.test(m.mn)?8:/Var/.test(m.mn)?16:4));
    }
  });
  const list=[...out].sort((a,b)=>a[0]-b[0]);
  return off=>list.findLast(([at,size])=>off>=at && off<at+size);
}

export function readPCode(ctx, f) {
  const {s}=ctx, {img}=s, proc=s.pcode.get(f.va), api=callsFor(s,ctx.cp||'');
  const {insns:first,errors,frame,end}=codeOf(s,proc);
  const insns=first||decode(img.slice(proc.va,proc.size),proc.va).insns;
  const flow=graph(insns,proc);
  const owner=s.project.objects[proc.obj], isObject=!!owner && owner.kind!=='Module';
  const uses=usesOf(insns), sig=f.signature;

  const stored=uses.some(u=>u.write===-0x88), readBack=uses.some(u=>u.read===-0x88||u.address===-0x88);
  let resultSlot=end.slot, returns=!!end.mn && (end.slot!==undefined || end.hidden);
  if (end.maybe && !isObject) {
    const declared=sig && sig.basis!=='frame';
    // Without a record, a first local that is set and never read is the result.
    // Text and objects have a cleanup record of their own when they are not.
    returns=declared ? /^(?:Function|Property Get)$/.test(sig.kind) : frame.returns || sig?.kind==='Function' || (stored && !readBack && f.kind!=='main' && !frame.locals.has(end.maybe));
    if (returns) resultSlot=end.maybe;
  }
  const record=sig?.va ? api.prototype(sig.va) : null;
  const known=new Map(), byName=new Map(s.project.objects.map((o,index)=>[o.name.toUpperCase(),{kind:'object',index}]));
  const typed=(type,ref)=>{
    const array=/\(\)$/.test(type), t=type.replace(/\(\)$/,''), cls=ref||byName.get(t.toUpperCase());
    return array ? {isArray:true,element:t,elementClass:cls} : {known:t,cls:cls||null};
  };
  if (sig) sig.params.forEach((p,i)=>{ if (p.type) known.set(p.offset,{...typed(p.type,record?.params?.[i]?.ref),param:p}); });
  const result=new Variable(f.name,{off:resultSlot});
  if (sig?.returns || end.type) Object.assign(result,typed(sig?.returns||end.type,record?.returns));

  const freed=new Set();
  for (const u of uses) { for (const v of u.free||[]) freed.add(v);if (u.temp!==undefined) freed.add(u.temp); }
  const parked=waiting(insns,uses,frame,flow.targets,returns?resultSlot:undefined);
  for (const off of parked) freed.add(off);
  const {copies,skip,kinds}=prologue(insns,uses,resultSlot);
  const written=new Set(uses.map(u=>u.write)), answers=new Set(uses.map(u=>u.address).filter(v=>v<0 && (!written.has(v) || parked.has(v))));
  for (const [from,type] of kinds) if (!known.has(from)) known.set(from,{known:type});
  const members=isObject?membersOf(s,api,proc.obj):new Map();
  const vars=new Map();
  for (const [off,m] of members) vars.set('m'+off,new Variable(m.name,{member:off,...(m.type?typed(m.type,m.cls):{})}));
  const withs=withSlots(insns,uses,frame);
  const c={insns,frame,api,proc,owner,options:optionsOf(s,proc.obj),whole:v=>wholeOf(v,{s,index:proc.obj,public:false}),isObject,known,base:proc.va,vars,withs,recordAt:recordsOf(insns,frame,end,withs),
    me:new Variable('Me',{known:'Object',cls:api.me(proc)}),result,resultSlot:returns?resultSlot:undefined,copies,freed,uses,answers,touched:new Set(uses.flatMap(u=>[u.read,u.address])),
    stored:new Set(),spilled:new Set(),called:flow.calls,paths:new Map(),targets:flow.targets,skip,img,
    memberName:off=>off===0x10 && /^(?:UserControl|PropertyPage|UserDocument)$/.test(owner?.kind) ? owner.kind : '',
    // Where a variable of the module, the instance or the static block starts.
    shared:va=>{
      const o=s.project.objects.find(o=>o.modulePublicVA && va>=o.modulePublicVA && va<o.modulePublicVA+img.u16(o.publicBytesVA+2));
      if (!o) return {start:va};
      const {data}=dataOf(s,o.index), off=va-o.modulePublicVA, rec=within(data,off);
      return {start:rec?o.modulePublicVA+rec[0]:va,record:rec,entry:data.get(rec?rec[0]:off)};
    },
    instance:off=>{ const {data}=dataOf(s,proc.obj), rec=within(data,off);return {start:rec?rec[0]:off,record:rec,entry:data.get(rec?rec[0]:off)}; },
    statics:off=>{ const {statics}=dataOf(s,proc.obj), rec=within(statics,off);return {start:rec?rec[0]:off,record:rec,entry:statics.get(rec?rec[0]:off)}; },
    described,
    poolAddress:i=>{ const at=proc.constPool+4*i;return img.offsetOf(at)<0?0:img.u32(at); },
    exits:va=>describe(s,api,va),
    // Whether VB finds something else under this name than the procedure in home: the module
    // of the call comes first, then every standard module and the modules themselves.
    taken:(name,home)=>{
      const word=name.replace(/\$$/,'').toUpperCase();
      return home!==proc.obj && (ownNames(s,api,proc.obj,home!==undefined).has(word) || byName.has(word) ||
        holders(s,word).some(i=>i!==home && (i===proc.obj || s.project.objects[i]?.kind==='Module')));
    },
    moduleName:index=>s.project.objects[index].name,
    eventName:id=>api.event(proc,id),
    defaultInstance:t=>t?.kind==='object' && /^(?:Form|MDIForm)$/.test(s.project.objects[t.index]?.kind)};
  // The second pass knows the classes that the first one met only later on.
  evaluate(c);
  for (const w of c.withs.values()) w.current=null;
  const {items}=evaluate(c);

  const plain=items.map(it=>{
    const out={...it};
    doubts.clear();
    for (const k of lazy) if (typeof out[k]==='function') out[k]=out[k]();
    if (doubts.size) out.issues=[...new Set([...out.issues||[],...doubts])];
    // Damaged code can leave a value where a call belongs.
    if (out.op==='stmt' && typeof out.text!=='string') { out.text="' ?";out.issues=[...new Set([...out.issues||[],'untranslated-instruction'])]; }
    // The project writer accepts no line of this length.
    for (const k of lazy) if (out[k]?.length>longest) {
      out[k]=k==='text'?"' Statement of "+out[k].length+' characters':'?';
      out.issues=[...new Set([...out.issues||[],'untranslated-instruction'])];
    }
    return out;
  });
  const kind=sig?.kind?.split(' ')[0]||(returns?'Function':'Sub'), word=returns && kind==='Sub'?'Function':kind;
  const lines=blocks(structure(plain,{exitText:'Exit '+word,result:''}));
  for (const l of lines) {
    if (l.text.length>2*longest) { l.text="' Statement of "+l.text.length+' characters';l.issues=[...new Set([...l.issues||[],'untranslated-instruction'])]; }
    if (/^'/.test(l.text)) l.kind='comment';
  }
  const decls=declarations(lines,c,api,proc.va,{s,index:proc.obj,public:false});
  collect(s,c,proc.obj);
  if (sig?.basis==='frame') inferred(sig,c,returns,result);
  const params=(sig?.params||[]).map(p=>`${p.byRef?'':'ByVal '}${slotName(p.offset)}${p.type?' As '+p.type:''}`).join(', ');
  const type=returns ? result.isArray?(result.element||'Variant')+'()':result.cls&&api.typeName(result.cls)||result.type() : '';
  const doc={header:`${sig?.scope||(f.kind==='event'?'Private':'Public')} ${sig&&word===kind?sig.kind:word} ${f.name}(${params})${type?' As '+type:''}`,footer:'End '+word,
    lines:[...decls,...lines],errors:errors.map(e=>'decode-warning: '+e)};
  return {doc,flow};
}

// The other types a value can have as far as the code goes, or ''. Two bytes are
// an Integer or a Boolean, eight a Double, a Date or a Currency when they only
// pass through, and an object that nothing is called on can be of any class.
function openType(v, t, api) {
  if (!t || v.isArray || v.array || v.param?.type) return '';
  const name=v.cls && api.typeName(v.cls)||'';
  if (t==='Object' || name===t) {
    if (v.typed && name || v.late && !v.typed && t==='Object') return '';
    return name && name!=='Object' ? (v.guess ? t+' or '+(t===name?'Object':name) : '') : 'Object, class not recorded';
  }
  if (v.sure()) return '';
  // Pushed as eight plain bytes and nothing else.
  if (t==='Double' && v.pushed && !v.strong.size && !v.must.size) return 'Double, Date or Currency';
  return {Integer:'Integer or Boolean',Boolean:'Boolean or Integer',Double:'Double or Date',Date:'Date or Double',Currency:'Currency or Double'}[t]||t+' not proven';
}
// Fills in what the code shows where the file has no record of the parameters.
function inferred(sig, c, returns, result) {
  const named=v=>{ const t=v.type();return v.cls && (!t || t==='Object') && c.api.typeName(v.cls) || t; };
  sig.open=[];
  if (returns && sig.kind==='Sub') { sig.kind='Function';sig.note='the first local is set and never read; taken as the result'; }
  if (returns && !sig.returns) {
    sig.returns=named(result);
    const open=openType(result,sig.returns,c.api);
    if (open) sig.open.push('result: '+open);
  }
  const out=[];
  for (let i=0;i<sig.params.length;i++) {
    const p=sig.params[i], v=c.vars.get(p.offset);
    if (!v) { out.push(p);continue; }
    // The address of a record looks like a number until its fields are used.
    const record=v.hasFields||v.fields, t=v.isArray?(elementOf(v)||'Variant')+'()':record&&!v.sure()&&!v.cls?'':named(v);
    const wide=!v.byRef && {Double:2,Date:2,Currency:2,Variant:4}[t]||1;
    if (!p.type) p.type=t;
    p.byRef=!!v.byRef||v.isArray||record&&!t;
    if (v.missing) p.optional=true;
    const open=p.type===t && openType(v,t,c.api);
    if (open) sig.open.push(slotName(p.offset)+': '+open);
    out.push(p);
    // A wide value fills more than one slot when the next ones are never named.
    if (wide>1 && sig.params.slice(i+1,i+wide).every(q=>!c.vars.has(q.offset))) i+=wide-1;
  }
  // Everything behind an optional parameter is optional as well.
  const first=out.findIndex(p=>p.optional);
  if (first>=0) for (const p of out.slice(first)) p.optional=true;
  sig.params=out;
}

// The objects that have a procedure of this name, given in capitals. Names can be corrected later in a session.
function holders(s, word) {
  const f=factsOf(s), {funcs}=s.an;
  if (f.held?.names.length!==funcs.length || funcs.some((q,i)=>q.name!==f.held.names[i])) {
    f.held={names:funcs.map(q=>q.name),by:new Map()};
    for (const q of funcs) { const key=(q.name||'').toUpperCase();if (!f.held.by.has(key)) f.held.by.set(key,new Set());f.held.by.get(key).add(q.obj); }
  }
  return [...f.held.by.get(word)||[]];
}
// The names besides its procedures that the code of a form finds first: its controls and, for a call of
// the project, the members of its window. A function of the runtime like Left$ works next to those.
function ownNames(s, api, index, calls) {
  const f=factsOf(s), o=s.project.objects[index], key=index+(calls?'/':'');
  f.names??=new Map();
  if (!f.names.has(key)) {
    const names=new Set([...s.forms?.get(index)?.controls||[],...o?.controls||[]].map(c=>(c.name||'').toUpperCase()));
    if (calls && /^(?:Form|MDIForm|UserControl|PropertyPage|UserDocument)$/.test(o?.kind)) for (const n of api.windowNames(o.kind)) names.add(n.toUpperCase());
    f.names.set(key,names);
  }
  return f.names.get(key);
}
function describe(s, api, va) {
  const f=s.an.funcByVA.get(va), p=s.pcode.get(va), o=s.project.objects[p?.obj];
  if (!p) return {f,name:f?.name||'sub_'+va.toString(16).toUpperCase(),type:''};
  const {end}=codeOf(s,p), sig=f?.signature, ref=sig?.va?api.prototype(sig.va)?.returns:null;
  return {f,name:f?.name||p.name,home:p.obj,retval:end.hiddenArg!==undefined,type:sig?.returns||end.type||{ExitProcR8:'Double',ExitProcI2:'Integer'}[end.mn]||'',hidden:!!end.hidden,isObject:!!o && o.kind!=='Module',cls:ref};
}

// Fields as the code uses them: offset → type. Null when they do not fit into
// one layout, or when a field is a record or an array inside the record.
const sizes={Byte:1,Boolean:2,Integer:2,Long:4,Single:4,String:4,Object:4,Double:8,Date:8,Currency:8,Variant:16};
function layoutOf(cells) {
  const out=new Map();
  for (const [off,c] of cells||[]) {
    const type=c.isArray?'':c.type(), size=c.fixed?2*c.fixed:sizes[type];
    if (!size || c.cells?.size || off%Math.min(4,c.fixed?2:size)) return null;
    out.set(off,{type:c.fixed?'String * '+c.fixed:type,size,sure:c.sure()});
  }
  return out.size?out:null;
}
const pairs={Integer:'Boolean',Boolean:'Integer',Double:'Date',Date:'Double'};
function joined(a, b, bytes) {
  const out=new Map(a);
  for (const [off,f] of b) {
    const g=out.get(off);
    if (g && g.type!==f.type && !(pairs[g.type]===f.type && g.sure!==f.sure)) return null;
    if (!g || f.sure) out.set(off,f);
  }
  let end=0;
  for (const [off,f] of [...out].sort((x,y)=>x[0]-y[0])) { if (off<end) return null;end=off+f.size; }
  return end<=bytes?out:null;
}
// The Type of a record. Records of one module with the same size and fields that
// go together share it. The numbers run through the project.
function recordType(where, cells, bytes) {
  const fields=where && bytes && layoutOf(cells);
  if (!fields) return null;
  const f=factsOf(where.s), all=f.types??=new Map();
  if (!all.has(where.index)) all.set(where.index,[]);
  const list=all.get(where.index);
  for (const t of list) { const sum=t.bytes===bytes && joined(t.fields,fields,bytes);if (sum) { t.fields=sum;t.public||=where.public;return t; } }
  const own=joined(new Map(),fields,bytes);
  if (!own) return null;
  const t={name:'Record_'+(f.records=(f.records||0)+1),bytes,fields:own,public:where.public};
  list.push(t);
  return t;
}
// Whether the declaration of a variable says what all of its bytes are.
function wholeOf(v, where) {
  if (v.fixed || v.cls) return true;
  const list=v.isArray||v.array;
  if (!v.record && !v.records && !(list && v.array?.size && !elementOf(v))) return !!(list?elementOf(v):v.type());
  const bytes=list?v.array?.size||v.elementBytes:v.bytes, t=recordType(where,list?v.cell?.cells:v.cells,bytes);
  return !!t && [...t.fields.values()].reduce((n,f)=>n+f.size,0)===bytes;
}
const typeLines=t=>[`${t.public?'Public':'Private'} Type ${t.name} ' ${t.bytes} bytes, only the fields that the code uses`,
  ...[...t.fields].sort((a,b)=>a[0]-b[0]).map(([off,f])=>`    m_${off.toString(16).toUpperCase()} As ${f.type}${f.sure?'':" ' "+({Integer:'or Boolean',Boolean:'or Integer',Double:'or Date',Date:'or Double'}[f.type]||'type not proven')}`),'End Type'];
const elementOf=v=>v.element||v.cell?.must.size&&v.cell.type()||v.elementVote;
const shape=(v,api,where)=>{
  const list=v.isArray||v.array, own=list?elementOf(v):v.type();
  // A class that only the assigned value has is a guess; late calls rule it out.
  const late=v.cls && v.late && !v.typed;
  const t=!late&&v.cls&&(!own||own==='Object')&&api.typeName(v.cls)||own||'';
  const from1=where && v.array?.bounds && optionsOf(where.s,where.index).base;
  const dims=v.array?.bounds?'('+v.array.bounds.map(([lo,hi])=>lo===0&&!from1?String(hi):lo+' To '+hi).join(', ')+')':list?'()':'';
  if (v.record && !v.cls && !dims) { const r=recordType(where,v.cells,v.bytes);return (r?' As '+r.name:'')+" ' record"+(v.bytes?' of '+v.bytes+' bytes':', type not recorded'); }
  const element=!t && (v.array?.size || v.records && v.elementBytes);
  if (dims && element) { const r=recordType(where,v.cell?.cells,element);return dims+(r?' As '+r.name:'')+" ' elements of "+element+' bytes'; }
  const as=v.asNew?'New '+v.asNew:v.fixed?'String * '+v.fixed:t;
  if (!as) return dims+(list?" ' element type not recorded":" ' type not recorded");
  const open=as && !v.asNew && !v.fixed && (list?!v.element:v.cls?!late&&v.guess&&!v.typed&&as!=='Object':v.loose&&as==='Object'?!v.late:!v.sure());
  return dims+(as?' As '+as:'')+(open?" ' "+({Integer:'or Boolean',Boolean:'or Integer',Double:'or Date',Date:'or Double'}[as]||(v.cls?'or Object':v.loose?'class not recorded':'type not proven')):'');
};
function joinCells(sum, v) {
  if (v.cell) { if (sum.cell) { sum.cell.add(v.cell);joinCells(sum.cell,v.cell); } else sum.cell=v.cell; }
  if (!v.cells || v.cells===sum.cells) return;
  sum.cells??=new Map();
  for (const [off,c] of v.cells) {
    const own=sum.cells.get(off);
    if (!own) { sum.cells.set(off,c);continue; }
    own.add(c);
    for (const k of ['known','fixed','isArray','element']) if (!own[k] && c[k]) own[k]=c[k];
    joinCells(own,c);
  }
}
// Variables that belong to no procedure are collected while procedures are
// read. What each procedure takes a variable for adds up.
function collect(s, c, index) {
  const f=factsOf(s);
  f.outside??=new Map();
  if ((f.collected??=new Set()).has(c.base)) return;
  f.collected.add(c.base);
  for (const v of c.vars.values()) {
    if (v.hidden || v.predeclared || v.va===undefined && v.member===undefined) continue;
    const owner=v.va!==undefined ? s.project.objects.find(o=>o.modulePublicVA && v.va>=o.modulePublicVA && v.va<o.modulePublicVA+s.img.u16(o.publicBytesVA+2))?.index : index;
    if (owner===undefined) continue;
    if (!f.outside.has(owner)) f.outside.set(owner,new Map());
    const all=f.outside.get(owner), at=v.va??v.member;
    if (!all.has(at)) { all.set(at,v);continue; }
    const sum=all.get(at);
    if (sum===v) continue;
    sum.add(v);
    if (v.cls && (!sum.cls || sum.guess && !v.guess)) { sum.cls=v.cls;sum.guess=v.guess; }
    for (const k of ['element','elementVote','asNew','fixed','array','isArray','record','records','bytes','known','late','typed','elementBytes']) if (!sum[k] && v[k]) sum[k]=v[k];
    joinCells(sum,v);
  }
}
// The procedures that use the data of each standard module, own ones included.
function usersOf(s) {
  const f=factsOf(s);
  if (f.users) return f.users;
  const out=f.users=new Map(), blocks=s.project.objects.filter(o=>o.modulePublicVA).map(o=>[o.index,o.modulePublicVA,s.img.u16(o.publicBytesVA+2)]);
  if (blocks.length) for (const p of s.pcode.values()) for (const i of decode(s.img.slice(p.va,p.size),p.va).insns) for (const q of i.ops) {
    const at=p.constPool+4*q.v;
    if (q.k!=='c' || s.img.offsetOf(at)<0) continue;
    const va=s.img.u32(at), hit=blocks.find(([,start,size])=>va>=start && va<start+size);
    if (hit) { if (!out.has(hit[0])) out.set(hit[0],new Set());out.get(hit[0]).add(p.va); }
  }
  return out;
}
// "Private m_34 As Long" for every variable of a module or class that its
// records name or that P-Code uses, in the order of its data. Another module
// may use a variable too, so those procedures are read here and forgotten.
export function sharedDeclarations(s, index, cp='') {
  if (!s.project.objects[index]) return [];
  for (const va of usersOf(s).get(index)||[]) if (!factsOf(s).collected?.has(va)) {
    try { readPCode({s,cp},s.an.funcByVA.get(va)); } catch { /* reported when the procedure itself is written */ }
  }
  return moduleHead(s,index,cp,new Map(factsOf(s).outside?.get(index)||[]));
}
// The same head for both kinds of code. "all" holds what the code uses: an
// address in a module or an offset in an object → variable. The records of the
// file are added here and win.
export function moduleHead(s, index, cp, all, open=(at,base)=>!!base) {
  const o=s.project.objects[index], out=[];
  const api=callsFor(s,cp), {data}=dataOf(s,index), base=o.kind==='Module'?o.modulePublicVA:0;
  const members=o.kind==='Module'?new Map():membersOf(s,api,index);
  // Text, objects, arrays and records have a cleanup record even when no code uses them.
  for (const [off,e] of data) if (!all.has(base+off)) all.set(base+off,described(new Variable((base?'global_':'m_')+(base+off).toString(16).toUpperCase()),e));
  for (const [off,m] of members) { if (!all.has(off)) all.set(off,new Variable(m.name));const v=all.get(off);Object.assign(v,v.placed?{}:{name:m.name},m.cls?{cls:m.cls,guess:false}:{},m.type?{known:m.type,loose:false}:{}); }
  const taken=new Set([...(s.forms.get(index)?.controls||[]),...(o.controls||[])].map(c=>c.name.toUpperCase()));
  for (const m of members.values()) taken.delete(m.name.toUpperCase());
  for (const [at,v] of [...all].sort((a,b)=>a[0]-b[0])) {
    const m=members.get(at), name=v.name.toUpperCase();
    if (taken.has(name) || !m && !v.placed && !/^(?:M|GLOBAL)_[0-9A-F]+$/.test(name)) continue;
    taken.add(name);
    if (m?.implements) { out.push('Implements '+v.name);continue; }
    if (m?.asNew && v.cls) v.asNew=api.typeName(v.cls);
    const shown=m?m.public:open(at,base), text=shape(v,api,{s,index,public:shown});
    const stored=v.placed && m && !/^field_/.test(m.name) && m.name!==v.name ? (/ ' /.test(text)?'; ':" ' ")+'called '+m.name+' in the file' : '';
    out.push((shown?'Public ':'Private ')+(m?.events?'WithEvents ':'')+v.name+text+stored);
  }
  // Implements and types belong in front of the variables.
  const first=out.filter(l=>/^Implements/.test(l)), types=(factsOf(s).types?.get(index)||[]).flatMap(typeLines);
  return [...first,...types,...out.filter(l=>!/^Implements/.test(l))];
}

function declarations(lines, c, api, va, where) {
  const names=new Set();
  for (const l of lines) if (l.kind!=='comment') for (const m of l.text.replace(/"(?:[^"]|"")*"/g,'').matchAll(/\b(?:var|static)_[0-9A-F]+\b/g)) names.add(m[0]);
  const list=[...c.vars.values()].filter(v=>(v.off<0 || v.static!==undefined) && names.has(v.name)).sort((a,b)=>(b.off||0)-(a.off||0) || a.static-b.static);
  return list.map(v=>{ const as=shape(v,api,where);return {text:`${v.static!==undefined?'Static':'Dim'} ${v.name}${as}`,va,indent:1,kind:'decl',...(/ ' /.test(as)?{issues:['inferred-declaration']}:{})}; });
}
// With is a pair of statements to the structurer; its body is indented here.
function blocks(lines) {
  let more=0;
  return lines.map(l=>{
    if (l.text==='End With' && more) more--;
    const out=more && l.kind!=='label' ? {...l,indent:l.indent+more} : l;
    if (/^With /.test(l.text)) more++;
    return out;
  });
}

// Basic blocks and every way control can leave them.
export function graph(insns, proc) {
  const at=new Map(insns.map((i,k)=>[i.va,k])), targets=new Set(), starts=new Set(insns.length?[insns[0].va]:[]);
  const jump=va=>{ if (at.has(va)) { targets.add(va);starts.add(va); } };
  const ends=i=>/^(?:branch|branch_cond|return|raise|end|resume|return_gosub)$/.test(i.info?.category||'') || /^(?:OnGo|Gosub|Return|Resume|End$)/.test(i.mn);
  insns.forEach((i,k)=>{
    let leaves=ends(i);
    for (const o of i.ops) {
      if (o.k==='l' && o.target>=0) { jump(o.target);leaves=true; }
      if (o.k==='L') { o.list.forEach(jump);leaves=true; }
    }
    if (leaves && insns[k+1]) starts.add(insns[k+1].va);
  });
  const blocks=[], byVA=new Map();
  for (const i of insns) {
    if (starts.has(i.va)) blocks.push({start:i.va,kind:'pcode',succ:[],insns:[]});
    const b=blocks.at(-1);
    b.insns.push({va:i.va,len:i.len,mn:i.mn,ops:operandText(i.ops)});
    byVA.set(i.va,b.start);
  }
  let exits=0;
  for (const b of blocks) {
    const i=insns[at.get(b.insns.at(-1).va)], next=insns[at.get(i.va)+1]?.va, cat=i.info?.category||'';
    const to=i.ops.flatMap(o=>o.k==='l'&&o.target>=0?[o.target]:o.k==='L'?o.list:[]).filter(va=>at.has(va));
    if (/^ExitProc/.test(i.mn)) { exits++;b.tail='return'; }
    else if (/^Gosub$/i.test(i.mn)) { b.succ=[...to,...(next?[next]:[])];b.tail='gosub'; }
    else if (i.mn==='Return') b.tail='local-return';
    else if (cat==='branch' || cat==='resume' || i.mn==='Resume') b.succ=to;
    else if (cat==='end' || cat==='return' || !i.info) b.succ=[];
    else b.succ=[...to,...(next?[next]:[])];
    b.succ=[...new Set(b.succ)];
  }
  return {blocks,byVA,targets,calls:new Map(),gaps:[],exits,count:insns.length,isPCode:true,switches:[],parents:new Map(),va:proc.va};
}

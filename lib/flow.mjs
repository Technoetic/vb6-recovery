import {nativeGraph,receiverAt} from './native-flow.mjs';
import { engine } from './engine.mjs';
import { addr, need } from './files.mjs';
import {continuation,isRelease,lineNumbers,pushedNumber,unwindRecord} from './unwind.mjs';
import {calledName,runtimeRegisters} from './arguments.mjs';

// Vtable offsets from the type libraries. A name on an object of another or
// an unknown type proves nothing about its slot.
export const transactionSlots=Object.freeze({
  Connection:{BeginTrans:68,CommitTrans:72,RollbackTrans:76},
  Workspace:{BeginTrans:72,CommitTrans:76,Rollback:84},
  DBEngine:{BeginTrans:100,CommitTrans:104,Rollback:108},
  Database:{BeginTrans:112,CommitTrans:116,Rollback:120},
});
const verbs=['BeginTrans','CommitTrans','RollbackTrans','Rollback'];
const identifier='[\\p{L}_][\\p{L}\\p{N}_]*(?:\\(\\d+\\))?';
const receiverEnd=new RegExp('('+identifier+'(?:\\.'+identifier+')*)\\s*$','u');
const receiverAtEnd=code=>code.slice(-260).match(receiverEnd)?.[1]||'';
// Declared types that decide which slots apply. rdoConnection and the like
// stay unknown.
export function transactionType(name) {
  const m=String(name||'').match(/^(?:(ADODB|DAO)\.)?_?(Connection|Workspace|DBEngine|Database)(?:15)?$/i);
  if (!m) return;
  const type=Object.keys(transactionSlots).find(k=>k.toLowerCase()===m[2].toLowerCase());
  return m[1] && (m[1].toUpperCase()==='ADODB')!==(type==='Connection')?undefined:type;
}
export function receiverTypes(lines) {
  const types=new Map();
  for (const l of lines) for (const m of l.text.matchAll(/(?:^\s*(?:Dim|Static|Private|Public)\s+|,\s*)([\p{L}_][\p{L}\p{N}_]*)\s+As\s+(?:New\s+)?([\w.]+)/giu)) {
    const key=m[1].toUpperCase(), type=transactionType(m[2])||'';
    types.set(key,types.has(key) && types.get(key)!==type?'':type);
  }
  return types;
}
export function transactions(code,types) {
  const out=[];
  // Only named members on a receiver are transaction candidates. Never
  // label an arbitrary COM method from its numeric slot alone.
  const re=/\.\s*(BeginTrans|CommitTrans|RollbackTrans|Rollback)\b/gi;
  for (const hit of code.matchAll(re)) {
    const receiver=receiverAtEnd(code.slice(0,hit.index));
    const action=verbs.find(v=>v.toLowerCase()===hit[1].toLowerCase());
    const last=receiver.split('.').at(-1);
    const type=types?.get(receiver.toUpperCase()) ||
      (/^Workspaces\(\d+\)$/i.test(last)?'Workspace':/^DBEngine$/i.test(last)?'DBEngine':undefined);
    out.push({receiver,action,...type?{type}:{}});
  }
  return out;
}
// Transactions written in SQL text. The text is only a candidate: the server
// and the driver decide what happens, so no path is followed.
const sql=[
  ['sql-begin',/\bBEGIN\s+TRAN(?:SACTION)?\b/i],
  ['sql-commit',/(?:^|;)\s*COMMIT\b|\bCOMMIT\s+(?:TRAN(?:SACTION)?|WORK)\b/i],
  ['sql-rollback',/(?:^|;)\s*ROLLBACK\b|\bROLLBACK\s+(?:TRAN(?:SACTION)?|WORK)\b/i],
  ['sql-save',/\bSAVE\s+TRAN(?:SACTION)?\b/i],
];
// literals: the string constants of the line, from masked().
export function sqlTransactions(code,literals) {
  const out=[];
  const use=code.match(/\.\s*(?:Execute|Open|CommandText\s*=)/i);
  if (!use) return out;
  const receiver=receiverAtEnd(code.slice(0,use.index));
  for (const {index,text} of literals) {
    if (index<use.index) continue;
    for (const [action,re] of sql) if (re.test(text)) out.push({receiver,action,proof:'text-only'});
  }
  return out;
}

export function offsetProof(event,slot) {
  if (slot==null) return 'name-only';
  if (event.type) return transactionSlots[event.type]?.[event.action]===slot?'name-and-offset':'offset-conflict';
  return Object.values(transactionSlots).some(t=>t[event.action]===slot)?'name-and-offset':'type-unknown';
}

export function inspect(s, f) {
  const pc=s.pcode.get(f.va);
  let blocks, gaps=[], instructions;
  if (pc) {
    const g=s.graph(f.va);
    const successors=new Map(g.nodes.map(n=>[n.id,[]]));
    for (const e of g.edges) successors.get(e.from)?.push(e.to);
    const inst=new Map(pc.insns.map(i=>[i.va,i]));
    blocks=g.nodes.map(n=>({start:n.id,kind:'pcode',succ:successors.get(n.id),
      insns:n.rows.map(r=>inst.get(r.va)).filter(Boolean)}));
    instructions=pc.insns;
  } else {
    const fc=engine().disassembleFunction(s.an, f);
    blocks=fc.blocks;
    gaps=fc.unreached;
    instructions=fc.insns;
  }
  need(instructions.length <= 2000000,'LIMIT','Procedure too large.');
  const {switches,parents}=pc?{switches:[],parents:new Map()}:nativeGraph(s.img,blocks);
  const byVA=new Map(), calls=new Map(), targets=new Set();
  let exits=0;
  for (const b of blocks) {
    for (const a of b.succ) targets.add(a);
    for (const i of b.insns) {
      byVA.set(i.va,b.start);
      if (!pc && i.mn === 'call') {
        const op=i.ops[0];
        if (op?.t==='m' && op.base && !op.idx && !op.index && Number.isInteger(op.disp)) calls.set(i.va,op.disp);
      }
      if (/^(?:ret[nf]?|ExitProc\w*)$/i.test(i.mn)) exits++;
    }
  }
  return {blocks,byVA,gaps,calls,targets,exits,count:instructions.length,isPCode:!!pc,switches,parents};
}

export function pathRows(flow, events) {
  const graph=new Map(flow.blocks.map(b=>[b.start,b])), per=new Map();
  for (const e of events) {
    e.block=flow.byVA.get(e.va);
    e.slot=flow.calls.get(e.va);
    e.proof=offsetProof(e,e.slot);
    if (e.block==null) continue;
    if (!per.has(e.block)) per.set(e.block,[]);
    per.get(e.block).push(e);
  }
  for (const values of per.values()) values.sort((a,b)=>a.va-b.va || a.line-b.line);
  const rows=[];
  for (const start of events.filter(e=>e.action==='BeginTrans')) {
    const outcomes=new Set(), ends=new Set(), reachable=new Map(), witnesses=new Map();
    const receiver=start.receiver.toUpperCase();
    const queue=[], seen=new Map();
    function enqueue(id,stack,previous,initial=false) {
      const key=(initial?'start/':'')+id+'/'+stack.join(',');
      if (!seen.has(key)) {
        if (seen.size>=100000) {outcomes.add('limit');return;}
        const state={id,key,stack,previous,initial};
        seen.set(key,state);
        queue.push(state);
      }
      return key;
    }
    // One shortest observed witness per outcome. A witness says nothing
    // about whether a particular input satisfies the branch predicates.
    function record(state,kind,at) {
      if (witnesses.has(kind)) return;
      const route=[];
      for (let q=state;q;q=q.previous) route.push(q.id);
      witnesses.set(kind,{kind,at,route:route.reverse()});
    }
    function visit(q) {
      const b=graph.get(q.id);
      if (!b) {outcomes.add('unknown-target');record(q,'unknown-target');return;}
      for (const event of per.get(q.id)||[]) {
        if (q.initial && (event===start || event.va<start.va || (event.va===start.va && event.line<=start.line))) continue;
        if ((!event.receiver && event.storage==null) || event.proof==='offset-conflict') {
          outcomes.add('uncertain-receiver');continue;
        }
        if (start.storage!=null && event.storage!=null) {
          if (event.storage!==start.storage) continue;
        } else {
          if ((start.storage!=null)!==(event.storage!=null)) outcomes.add('uncertain-receiver');
          if (!receiver || event.receiver.toUpperCase()!==receiver) continue;
        }
        outcomes.add(event.action==='BeginTrans'?'another-begin':event.action==='CommitTrans'?'commit':'rollback');
        ends.add(addr(event.va));
        record(q,event===start?'repeat':event.action,event.va);
        return;
      }
      const last=b.insns.at(-1);
      let next=b.succ, stack=q.stack;
      if (b.tail==='gosub') {
        if (stack.length>=16) {outcomes.add('limit');record(q,'limit',last?.va);return;}
        next=b.succ.slice(0,1);
        stack=[...stack,b.succ[1]];
      } else if (b.tail==='local-return' && stack.length) {
        next=stack.slice(-1);
        stack=stack.slice(0,-1);
      }
      if (!next.length) {
        const ret=/^(?:ret[nf]?|ExitProc\w*)$/i.test(last?.mn||'');
        outcomes.add(ret?'exit-without-end':'unresolved-exit');
        record(q,b.tail || (ret?'return':'unresolved'),last?.va);
      } else {
        reachable.set(q.key,next.map(id=>enqueue(id,stack,q)).filter(Boolean));
      }
    }
    if (start.block==null || (!receiver && start.storage==null) || start.proof==='offset-conflict') outcomes.add('unmapped');
    else enqueue(start.block,[],undefined,true);
    for (let i=0;i<queue.length;i++) visit(queue[i]);
    // Test for a cycle in the unresolved subgraph. Merging paths alone
    // cannot establish a loop. A GoSub return stack is part of each key.
    const incoming=new Map([...reachable.keys()].map(k=>[k,0]));
    for (const next of reachable.values()) for (const v of next) {
      if (incoming.has(v)) incoming.set(v,incoming.get(v)+1);
    }
    const roots=[...incoming.keys()].filter(k=>incoming.get(k)===0);
    for (let i=0;i<roots.length;i++) for (const v of reachable.get(roots[i])) {
      if (incoming.has(v)) {
        incoming.set(v,incoming.get(v)-1);
        if (incoming.get(v)===0) roots.push(v);
      }
    }
    if (roots.length<incoming.size) outcomes.add('possible-cycle');
    if (!outcomes.size) outcomes.add('unknown-target');
    rows.push({start,outcomes:[...outcomes].sort(),ends:[...ends].sort(),visited:seen.size,
      witnesses:[...witnesses.values()]});
  }
  return rows;
}

export function directCalls(s) {
  const map=new Map();
  for (const [to,list] of s.an.xrefs) {
    const callee=s.an.funcByVA.get(to);
    const type=callee?'procedure':s.an.declareStubs.has(to)?'declare':s.an.iatNames.has(to)?'import':'other';
    for (const x of list) {
      if (x.kind!=='call' || !s.an.funcByVA.has(x.func)) continue;
      const entry={at:x.from,to,type};
      if (!map.has(x.func)) map.set(x.func,[]);
      map.get(x.func).push(entry);
    }
  }
  for (const hits of map.values()) hits.sort((x,y)=>x.at-y.at || x.to-y.to);
  return map;
}

// Lines this project adds or rewrites after the printing say so: "added", "printed".
const sameLine=(a,b)=>a && (a.printed??a.text)===b.text && a.va===b.va && a.indent===b.indent && a.kind===b.kind;
// Print the body again with the wanted labels. The result counts only when
// every other line is unchanged; it maps each address to a body position.
function relabel(s,f,doc,wanted) {
  try {
    const probe=new (engine().NativeDecompiler)(s.an,f,{forms:s.forms});
    for (const va of wanted) if (probe.blocks.has(va)) probe.usedLabels.add(va);
    const result=probe.run(), found=new Map();
    if (result.header!==doc.header || result.errors.length) return;
    let at=0;
    const own=()=>{while (doc.lines[at]?.added) at++;};
    own();
    for (const l of result.lines) {
      if (sameLine(doc.lines[at],l)) {at++;own();}
      else if (l.kind==='label' && wanted.includes(l.va) && !found.has(l.va)) found.set(l.va,at);
      else return;
    }
    return at===doc.lines.length?found:undefined;
  } catch { /* The caller reports the missing label. */ }
}
// True when nothing but release calls lies between an address and the end of
// the procedure. The engine leaves such code out, so a label belongs last.
function leaves(s,f,flow,va) {
  const blocks=new Map(flow.blocks.map(b=>[b.start,b])), seen=new Set();
  const runtime=runtimeRegisters(flow.blocks,s.an.iatNames), first=flow.byVA.get(va);
  let probe;
  try {probe=new (engine().NativeDecompiler)(s.an,f,{forms:s.forms});probe.run();} catch {return false;}
  for (const work=[first];work.length;) {
    const id=work.pop(), b=blocks.get(id);
    if (seen.has(id)) continue;
    seen.add(id);
    if (!b || seen.size>32) return false;
    for (const i of b.insns) {
      if (id===first && i.va<va) continue;
      if (/^j(?!mp)/.test(i.mn) || i.bad) return false;
      if (i.mn!=='call') continue;
      const o=i.ops[0];
      const name=calledName(s.an,o,r=>runtime(r,id,i.va));
      if (!isRelease(name) && name!=='__vbaExitProc' && !(o.t==='m' && o.base && !o.idx && o.disp===8)) return false;
    }
    if ((probe.blockStmts.get(id)||[]).some(q=>(id!==first || q.va>=va) && probe.stmtText(q)!==null)) return false;
    work.push(...b.succ);
  }
  return true;
}

const hexLabel=va=>'Label_'+va.toString(16).toUpperCase();
// Connect every On Error and Resume line with the number its call receives
// and with the handler table of the procedure. Returns replacements by body
// line, labels to insert by position, and one evidence row per handler.
export function handlerProof(s,f,doc,flow) {
  if (flow.isPCode || doc.errors.length || !flow.blocks.length) return null;
  const {record,reason}=unwindRecord(s.img,f,flow);
  Object.assign(flow,{unwind:record},record?lineNumbers(record,flow):{});
  const sites=new Map(), inserts=new Map(), wanted=new Map(), rows=[];
  const errorLabel=doc.lines.findIndex(l=>l.kind==='label' && l.text==='ErrorHandler:');
  const table=new Map(record?.handlers.map(h=>[h.number,h.target]));
  doc.lines.forEach((l,id)=>{
    const m=l.text.match(/^\s*(?:(On Error) (?:GoTo \w+|Resume Next)|Resume(?: \w+)?)\s*$/i);
    if (!m || !l.va || l.kind==='label') return;
    const site={id,va:l.va,kind:m[1]?'handler':'Resume',number:pushedNumber(flow,l.va)};
    const {number:n}=site;
    if (n===null) {
      // The engine resolved these from its own copy of the same constant.
      if (/Resume Next|GoTo 0/i.test(l.text)) return;
      site.reason='number-unknown';
    } else if (n===-1) site.text=m[1]?'On Error Resume Next':'Resume Next';
    else if (m[1]) {
      if (n===0) site.text='On Error GoTo 0';
      else if (!record) site.reason=reason;
      else if (table.has(n)) site.target=table.get(n);
      else site.reason='number-not-in-table';
    } else if (n===-2) site.text='Resume';
    else if (n===0) {
      // Zero returns, and the code that follows is the jump to the label.
      site.target=continuation(flow,l.va);
      if (site.target===null) site.reason='no-continuation';
    } else site.reason='number-not-in-table';
    sites.set(id,site);
    if (site.target) wanted.set(site.target,{});
  });
  if (!sites.size && errorLabel<0) return {record,reason,sites,inserts,rows,renamed:null};
  const labelled=new Map();
  doc.lines.forEach((l,id)=>{if (l.kind==='label' && l.va && !labelled.has(l.va)) labelled.set(l.va,id);});
  const missing=[...wanted.keys()].filter(va=>!labelled.has(va));
  const found=new Map();
  if (missing.length) {
    const all=relabel(s,f,doc,missing);
    for (const va of missing) {
      const one=all || relabel(s,f,doc,[va]);
      if (one?.has(va)) found.set(va,one.get(va));
    }
  }
  // One handler and the engine's label at its address: keep the name.
  const only=record?.handlers.length===1 && errorLabel>=0 && record.handlers[0].target===doc.lines[errorLabel].va;
  const renamed=record && errorLabel>=0 && !only?{id:errorLabel,label:hexLabel(doc.lines[errorLabel].va)}:null;
  for (const [va,w] of wanted) {
    const id=labelled.get(va);
    w.label=hexLabel(va);
    if (id!=null) {
      w.status='reuse';
      if (id!==renamed?.id) w.label=doc.lines[id].text.replace(/:\s*$/,'');
      continue;
    }
    const block=flow.byVA.get(va);
    let at=found.get(va);
    w.status='insert';
    if (at==null && block!=null && block!==va) {
      // A label in the middle of a block goes before its next printed line.
      const site=[...sites.values()].find(q=>q.target===va).id;
      const next=doc.lines.findIndex((l,k)=>k>site && l.va);
      if (next>=0 && doc.lines[next].va>=va && flow.byVA.get(doc.lines[next].va)===block) at=next;
    }
    if (at==null && block!=null && leaves(s,f,flow,va)) at=doc.lines.length;
    if (at==null) {w.status=block==null?'not-reached':'unconfirmed-body';continue;}
    if (!inserts.has(at)) inserts.set(at,[]);
    inserts.get(at).push(w.label);
  }
  for (const site of sites.values()) if (site.target) {
    const w=wanted.get(site.target);
    site.label=w.label;
    site.text=(site.kind==='handler'?'On Error GoTo ':'Resume ')+w.label;
    if (!/^(?:reuse|insert)$/.test(w.status)) site.reason=w.status;
  }
  if (record) for (const {number,target} of record.handlers) {
    const used=[...sites.values()].some(q=>q.kind==='handler' && q.number===number), w=wanted.get(target);
    rows.push([addr(record.source),addr(record.va),record.flags,number,addr(target),used?w.label:'',used?w.status:'not-used']);
  } else {
    for (const n of new Set([...sites.values()].filter(q=>q.kind==='handler' && !q.text).map(q=>q.number)))
      rows.push(['','','',n??'','','',reason]);
  }
  return {record,reason,sites,inserts,rows,renamed,guess:!record && errorLabel>=0?errorLabel:null};
}

export function linkReceivers(img,flow,events) {
  const hits=[];
  if (!events.length || flow.isPCode) return hits;
  const blocks=new Map(flow.blocks.map(b=>[b.start,b]));
  for (const e of events) {
    if (offsetProof(e,flow.calls.get(e.va))!=='name-and-offset') continue;
    const id=flow.byVA.get(e.va);
    if (id==null) continue;
    const evidence=receiverAt(img,blocks.get(id),e.va,flow.parents.get(id));
    if (!evidence) continue;
    e.storage=evidence.storage;
    hits.push({va:e.va,...evidence});
  }
  return hits;
}

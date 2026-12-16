import {nativeGraph,receiverAt} from './native-flow.mjs';
import { engine } from './engine.mjs';
import { addr, need } from './files.mjs';

export const transactionSlot = Object.freeze({BeginTrans:68,CommitTrans:72,RollbackTrans:76});
const verbs = Object.keys(transactionSlot);
export function transactions(code) {
  const out=[];
  // Only named members on a receiver are transaction candidates. Never
  // label an arbitrary COM method from its numeric slot alone.
  const re=/\.\s*(BeginTrans|CommitTrans|RollbackTrans)\b/gi;
  for (const hit of code.matchAll(re)) {
    const before=code.slice(Math.max(0,hit.index-260), hit.index);
    const receiver=before.match(/([\p{L}_][\p{L}\p{N}_]*(?:\(\d+\))?(?:\.[\p{L}_][\p{L}\p{N}_]*(?:\(\d+\))?)*)\s*$/u)?.[1] || '';
    const action=verbs.find(v=>v.toLowerCase()===hit[1].toLowerCase());
    out.push({receiver,action});
  }
  return out;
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
    e.proof=e.slot==null?'name-only':transactionSlot[e.action]===e.slot?'name-and-offset':'offset-conflict';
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

// VB stores a handler-table descriptor in the procedure frame. The small
// number passed to OnError is a mode/index, not a branch destination.
export function handlerDescriptor(img, f, blocks) {
  const starts=new Set(blocks.map(b=>b.start));
  const candidates=new Map();
  for (const b of blocks) for (const i of b.insns) {
    if (i.mn!=='mov') continue;
    const [mem,val]=i.ops;
    if (mem?.t!=='m' || mem.base!=='ebp' || mem.idx || mem.index || ![-16,-20].includes(mem.disp) || val?.t!=='i') continue;
    const d=val.v;
    if (!Number.isInteger(d) || !img.isMapped(d) || !img.isMapped(d+35) || d>=f.va && d<f.end) continue;
    if (img.u32(d+24)!==1 || img.u32(d+28)!==1) continue;
    const target=img.u32(d+32);
    if (target<f.va || target>=f.end || !starts.has(target)) continue;
    candidates.set(d,{descriptor:d,target,source:i.va});
  }
  return candidates.size===1?[...candidates.values()][0]:null;
}
export function handlerProof(s,f,doc,flow) {
  if (flow.isPCode || doc.errors.length || !doc.lines.some(l=>/^\s*On Error GoTo ErrorHandler\s*$/i.test(l.text)) ||
      doc.lines.some(l=>/^\s*ErrorHandler\s*:/i.test(l.text))) return null;
  const match=handlerDescriptor(s.img,f,flow.blocks);
  if (!match) return {status:'no-unique-descriptor'};
  const label='Label_'+match.target.toString(16).toUpperCase();
  const existing=doc.lines.findIndex(l=>l.kind==='label' && l.va===match.target && l.text===label+':');
  if (existing>=0) return {...match,status:'reuse',label,index:existing};
  try {
    const probe=new (engine().NativeDecompiler)(s.an,f,{forms:s.forms});
    if (!probe.blocks.has(match.target) || probe.fc.byVA.get(match.target)?.bad) return {...match,status:'invalid-block'};
    probe.usedLabels.add(match.target);
    const result=probe.run();
    const at=result.lines.findIndex(l=>l.kind==='label' && l.va===match.target && l.text===label+':');
    const stripped=result.lines.filter((_,i)=>i!==at);
    const identical=at>=0 && at<doc.lines.length && result.header===doc.header && !result.errors.length &&
      stripped.length===doc.lines.length && stripped.every((l,i)=>{
        const orig=doc.lines[i];
        return orig.text===l.text && orig.va===l.va && orig.indent===l.indent && orig.kind===l.kind;
      });
    if (identical) return {...match,status:'insert',label,index:at};
  } catch { /* Keep the ambiguous branch for review. */ }
  return {...match,status:'unconfirmed-body'};
}

export function linkReceivers(img,flow,events) {
  const hits=[];
  if (!events.length || flow.isPCode) return hits;
  const blocks=new Map(flow.blocks.map(b=>[b.start,b]));
  for (const e of events) {
    if (flow.calls.get(e.va)!==transactionSlot[e.action]) continue;
    const id=flow.byVA.get(e.va);
    if (id==null) continue;
    const evidence=receiverAt(img,blocks.get(id),e.va,flow.parents.get(id));
    if (!evidence) continue;
    e.storage=evidence.storage;
    hits.push({va:e.va,...evidence});
  }
  return hits;
}

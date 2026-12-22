// Enrich a decoded CFG with bounded, local VB Select Case tables, GoSub
// continuations and receiver storage evidence. Never disassemble new targets.
const memory=(o,base)=>o?.t==='m' && o.base===base && !o.idx && !o.index;
const flat=o=>o?.t==='m' && !o.base && !o.idx && !o.index && Number.isInteger(o.disp);
const address=o=>o?.t==='i'||o?.t==='j'?o.v>>>0:null;
const lowByte={al:'eax',bl:'ebx',cl:'ecx',dl:'edx'};
const wide=r=>/^e(?:ax|bx|cx|dx|si|di)$/.test(r);
const contiguous=(a,b)=>a && b && a.va+a.len===b.va;
const ingress=blocks=>{
  const result=new Map();
  for (const b of blocks) for (const id of b.succ) {
    if (!result.has(id)) result.set(id,[]);
    result.get(id).push(b);
  }
  return result;
};

// Compare the expression used in the bounds check to the one indexing the
// table. Account for an integer register copied, decremented or reloaded.
function indexProof(pre,cmp,body,idx) {
  const registers=new Map();
  const value=o=>{
    if (o?.t==='r' && wide(o.r)) return registers.has(o.r)?registers.get(o.r):{key:o.r,offset:0};
    if (memory(o,'ebp') && o.sz===4) return {key:'local/'+o.disp,offset:0};
  };
  const shift=(v,n)=>v && ({key:v.key,offset:v.offset+n});
  const set=i=>{
    const [a,b]=i.ops;
    if (a?.t!=='r' || !wide(a.r)) return false;
    let next;
    if (i.mn==='mov') next=value(b);
    else if (i.mn==='dec') next=shift(value(a),-1);
    else if (i.mn==='lea' && b?.base && !b.idx) next=shift(value({t:'r',r:b.base}),b.disp||0);
    else return false;
    if (!next) return false;
    registers.set(a.r,next);
    return true;
  };
  // Reset provenance at the first unknown instruction in the short prefix.
  for (const i of pre.slice(-3)) if (!set(i)) registers.clear();
  const subject=value(cmp.ops[0]);
  const same=o=>{
    const v=value(o);
    return subject && v && subject.key===v.key && subject.offset===v.offset;
  };
  if (body.length===2 && body[0].mn==='xor' && body[1].mn==='mov') {
    const [a,b]=body[0].ops,[dst,src]=body[1].ops;
    if (a?.r!==idx || b?.r!==idx || lowByte[dst?.r]!==idx || src?.sz!==1 || !src.base ||
        src.base===idx || src.idx || !src.disp || !same({t:'r',r:src.base})) return;
    return {map:src.disp>>>0};
  }
  if (body.every(set) && same({t:'r',r:idx})) return {map:null};
}

export function switchCases(img,starts,block,parents) {
  const end=block.insns.at(-1),table=end?.ops[0];
  if (block.succ.length || end?.mn!=='jmp' || table?.t!=='m' || table.base || !table.idx ||
      table.sc!==4 || !Number.isInteger(table.disp) || parents?.length!==1 || block.insns.length>3) return [];
  const p=parents[0], guard=p.insns.at(-1), cmp=p.insns.at(-2);
  if (p.succ.length!==2 || guard?.mn!=='ja' || cmp?.mn!=='cmp' || !contiguous(cmp,guard) ||
      !contiguous(guard,block.insns[0])) return [];
  const fallback=address(guard.ops[0]);
  if (fallback===block.start || !starts.has(fallback) || !p.succ.includes(fallback)) return [];
  const limit=cmp.ops[1],pre=p.insns.slice(0,-2);
  let n=limit?.t==='i'?limit.v:undefined;
  if (limit?.t==='r') {
    const set=pre.pop();
    if (set?.mn!=='mov' || set.ops[0].r!==limit.r || set.ops[1]?.t!=='i' || !contiguous(set,cmp)) return [];
    n=set.ops[1].v;
  }
  if (!Number.isInteger(n) || n<0 || n>=1024) return [];
  const proof=indexProof(pre,cmp,block.insns.slice(0,-1),table.idx);
  if (!proof) return [];
  const cases=[];
  for (let i=0;i<=n;i++) {
    if (proof.map && !img.isMapped(proof.map+i)) return [];
    const slot=proof.map?img.u8(proof.map+i):i;
    const pointer=(table.disp>>>0)+4*slot;
    if (slot>n || pointer>0xfffffffc || !img.isMapped(pointer) || !img.isMapped(pointer+3) ||
        img.offsetOf(pointer+3)!==img.offsetOf(pointer)+3) return [];
    const target=img.u32(pointer);
    if (!starts.has(target)) return [];
    cases.push({jump:end.va,compare:cmp.va,guard:guard.va,fallback,index:i,map:proof.map,slot,pointer,target});
  }
  return cases;
}

export function nativeGraph(img,blocks) {
  const rows=[], starts=new Set(blocks.map(b=>b.start)), parents=ingress(blocks);
  for (const b of blocks) {
    const last=b.insns.at(-1);
    if (!last) continue;
    const opcode=img.u8(last.va);
    if (last.mn==='jmp' && !b.succ.length) {
      const captured=switchCases(img,starts,b,parents.get(b.start));
      if (captured.length) {
        rows.push(...captured);
        b.succ=[...new Set(captured.map(r=>r.target))];
        b.tail='switch';
      }
    }
    if (b.succ.length===2 && last.mn==='jmp') {
      const push=b.insns.at(-2);
      if (push?.mn==='push' && push.ops[0]?.t==='i' && contiguous(push,last) &&
          address(last.ops[0])===b.succ[0] && address(push.ops[0])===b.succ[1]) b.tail='gosub';
    }
    if (!b.succ.length) b.tail=({
      0xc2:'return',0xc3:'local-return',0x90:'padding',0xe9:'external',0xeb:'external',0xcc:'trap',
    })[opcode] || (opcode===0xff && last.mn==='call'?'end-call':'unresolved');
  }
  return {switches:rows,parents:ingress(blocks)};
}

// A jump table is Select Case, On GoTo or On GoSub, and a pushed return address
// is GoSub. When the text shows none of them, its branches were printed one
// after another. Returns the address of each such jump.
export function lostBranches(flow,codes) {
  if (flow.isPCode) return [];
  const count=re=>codes.reduce((n,c)=>n+re.test(c),0);
  const jumps=new Set(flow.switches.map(r=>r.jump)), calls=[];
  // The epilogue calls the cleanup code in the same way, or a bare return.
  const {exit,locals,temps}=flow.unwind||{}, cleanup=new Set([exit,locals,temps]);
  for (const b of flow.blocks) if (b.insns[0]?.mn==='ret') cleanup.add(b.start);
  for (const b of flow.blocks) {
    const last=b.insns.at(-1);
    if (b.tail==='gosub') {if (!cleanup.has(b.succ[0])) calls.push(last.va);}
    else if (b.tail==='unresolved' && last?.mn==='jmp' && last.ops[0]?.t==='m' && last.ops[0].idx) jumps.add(last.va);
  }
  return [...jumps.size>count(/^\s*(?:Select\s+Case|On\b.+\bGo(?:To|Sub))\b/i)?jumps:[],
    ...calls.length>count(/\bGoSub\b/i)?calls:[]];
}

// Track the object pushed as "this" and the register read as its vtable.
// Record a global *storage slot*, never the runtime object's identity.
function globalCell(img,n) {
  const section=img.sectionOf(n);
  return n && !(n%4) && section && img.sectionOf(n+3)===section && (section.characteristics & 0x80000000);
}
function endWrite(block,offset,img) {
  for (const i of block.insns.slice(-10).reverse()) {
    const [a,b]=i.ops;
    if (i.mn==='call') return;
    if (memory(a,'ebp') && a.disp===offset) {
      if (i.mn!=='mov' || a.sz!==4 || b?.t!=='i' || !globalCell(img,b.v>>>0)) return;
      return {cell:b.v>>>0,load:i.va};
    }
  }
}
function pointerAt(parents,offset,img) {
  if (!parents?.length || parents.length>8) return;
  const values=parents.map(p=>endWrite(p,offset,img));
  if (values.every(v=>v && v.cell===values[0]?.cell)) return {kind:'pointer',cell:values[0].cell,
    origins:values.map(v=>v.load).sort((a,b)=>a-b),mode:'indirect'};
}
export function receiverAt(img,block,va,parents) {
  const at=block.insns.findIndex(i=>i.va===va);
  const call=block.insns[at];
  const target=call?.ops[0];
  if (call?.mn!=='call' || !target?.base || !memory(target,target.base)) return;
  const regs=new Map(),locals=new Map();
  let pushed;
  function source(o,i) {
    if (o?.t==='r') return regs.get(o.r);
    if (o?.t!=='m' || o.sz!==4) return;
    if (flat(o) && globalCell(img,o.disp>>>0))
      return {kind:'object',cell:o.disp>>>0,mode:'direct',origins:[i.va]};
    if (memory(o,'ebp')) {
      if (locals.has(o.disp)) return locals.get(o.disp);
      return pointerAt(parents,o.disp,img);
    }
    if (!o.base || o.idx || o.disp) return;
    const prev=regs.get(o.base);
    if (prev?.kind==='pointer') return {...prev,kind:'object'};
    if (prev?.kind==='object') return {...prev,kind:'vtable',vtable:i.va};
  }
  for (const i of block.insns.slice(Math.max(0,at-20),at)) {
    const [a,b]=i.ops;
    if (i.mn==='push') {
      pushed={value:source(a,i),site:i.va};
    } else if (i.mn==='mov' || i.mn==='lea') {
      const val=i.mn==='mov'?source(b,i):undefined;
      if (a?.t==='r' && wide(a.r)) regs.set(a.r,val);
      else if (memory(a,'ebp')) locals.set(a.disp,val);
      // The procedure entry sets up its own frame and the exception record.
      else if (a?.r==='ebp') {locals.clear();parents=undefined;}
      else if (a?.seg!=='fs') return;
    } else if (!['test','cmp','nop'].includes(i.mn)) {
      regs.clear();locals.clear();pushed=undefined;
      parents=undefined;
    }
  }
  const table=regs.get(target.base), obj=pushed?.value;
  if (table?.kind!=='vtable' || obj?.kind!=='object' || table.cell!==obj.cell ||
      table.origins.join()!==obj.origins.join()) return;
  return {storage:obj.cell,mode:obj.mode,loads:obj.origins,vtable:table.vtable,push:pushed.site};
}

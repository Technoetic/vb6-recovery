// Focused native checks for shared stack cleanup.
// Numeric argument values never cross a branch or a call.
const caches=new Set(['ebx','esi','edi']);
const plain=o=>o?.t==='m' && !o.base && !o.idx && !o.index && Number.isInteger(o.disp);
const parent=new Map([['bx','ebx'],['bl','ebx'],['bh','ebx'],['si','esi'],['di','edi']]);
const full=o=>o?.t==='r'?(parent.get(o.r)||o.r):undefined;
function assignment(i,r,iat) {
  const [dst,src]=i.ops;
  if (/^(?:push|cmp|test|call|jmp|bt)$/.test(i.mn)) return;
  if (/^(?:popa|rep|movs(?!x)|cmps|lods|stos|scas|ins|outs)/.test(i.mn) || (i.mn==='xchg' && full(src)===r)) return null;
  if (full(dst)!==r) return;
  return i.mn==='mov' && dst.r===r && plain(src) ? iat.get(src.disp>>>0)||null : null;
}

// Imported helpers often live in callee-saved registers. Walk backwards to
// the nearest write on every predecessor path. An open path, a different
// import, an unknown write or a search cap rules out an automatic correction.
export function runtimeRegisters(blocks,iat) {
  const sources=new Map(),pred=new Map(),memo=new Map();
  for (const block of blocks) {
    const writes=[];
    for (const i of block.insns) for (const r of caches) {
      const value=assignment(i,r,iat);
      if (value!==undefined) writes.push({at:i.va,r,value});
    }
    sources.set(block.start,writes);
    for (const id of block.succ) {
      if (!pred.has(id)) pred.set(id,[]);
      pred.get(id).push(block.start);
    }
  }
  const last=(id,r,limit=Infinity)=>sources.get(id)?.findLast(w=>w.r===r && w.at<limit);
  return function getter(r,block,at) {
    if (!caches.has(r)) return;
    const direct=last(block,r,at);
    if (direct) return direct.value;
    const key=r+'/'+block;
    if (memo.has(key)) return memo.get(key);
    const seen=new Set(), pending=[block];
    let value=null;
    while (pending.length) {
      if (seen.size>512) return;
      const id=pending.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      if (blocks[0].start===id || !pred.has(id)) return;
      for (const p of pred.get(id)) {
        const w=last(p,r);
        if (!w) pending.push(p);
        else if (!w.value || (value && w.value!==value)) return;
        else value=w.value;
      }
    }
    memo.set(key,value);
    return value;
  };
}
function value(op,reg) {
  if (op?.t==='i') return op.v;
  if (op?.t==='r') return reg.get(op.r);
}
function track(i, reg) {
  const [a,b]=i.ops;
  if (/^(?:popa|rep|movs(?!x)|cmps|lods|stos|scas|ins|outs|xchg|idiv|div|mul|imul|cwd|cdq|cpuid)/.test(i.mn)) reg.clear();
  if (a?.t!=='r'||/^(?:test|cmp|push|call)$/.test(i.mn)) return;
  if (a.sz!==4 || i.mn==='xchg') {reg.clear();return;}
  if (i.mn==='mov') reg.set(a.r,value(b,reg));
  else if ((i.mn==='xor'||i.mn==='sub') && b?.r===a.r) reg.set(a.r,0);
  else reg.delete(a.r);
}
function callName(op,an,reg,block,at) {
  if (op.t==='j') return an.thunks.get(op.v);
  if (plain(op)) return an.iatNames.get(op.disp>>>0);
  if (op.t==='r') return reg(op.r,block,at);
}
export function zeroArgumentSites(flow,an) {
  const result=new Map();
  if (flow.isPCode) return result;
  const regs=runtimeRegisters(flow.blocks,an.iatNames);
  for (const b of flow.blocks) {
    const known=new Map();
    let pushes=[];
    for (let index=0;index<b.insns.length;index++) {
      const i=b.insns[index],a=i.ops[0];
      if (i.mn==='call') {
        const name=callName(a,an,regs,b.start,i.va);
        if (name==='__vbaLateIdCallLd' || name==='__vbaLateIdCall') {
          const expected=name.endsWith('Ld')?4:3;
          const after=b.insns[index+1];
          const size=after?.mn==='add' && after.ops[0].r==='esp' && after.ops[1].t==='i'?after.ops[1].v:0;
          if (pushes.length===expected && pushes[0].v===0 && Number.isInteger(pushes[1].v) &&
              size>expected*4 && size%4===0 && size<=4096) {
            result.set(i.va,{name,member:pushes[1].v>>>0,zero:pushes[0].va,bytes:size,expected,at:i.va});
          }
        }
        known.clear();pushes=[];
      } else {
        if (i.mn==='push') pushes.push({v:value(a,known),va:i.va});
        else if (i.mn==='pop' || a?.r==='esp' || i.mn.startsWith('j')) pushes=[];
        track(i,known);
      }
    }
  }
  return result;
}
// Count, receiver member ID, address, size of excess cleanup and the
// all-placeholder shape must agree. Never drop an explicit argument.
export function zeroArgumentFix(code,site) {
  if (!site) return;
  const re=/\.DispID_([0-9a-f]{1,8})\s*(\(\s*\?(?:\s*,\s*\?)*\s*\))/gi;
  const hits=[...code.matchAll(re)];
  if (hits.length!==1) return;
  const m=hits[0];
  if (parseInt(m[1],16)!==site.member || m[2].split(',').length!==site.bytes/4-site.expected) return;
  return {start:m.index+m[0].length-m[2].length,size:m[2].length,value:'()',rule:'shared-cleanup',site};
}

// Registers, import slots and what a callee-saved register holds, read
// backwards from its use.
const parts={si:'esi',di:'edi',bp:'ebp',sp:'esp'};
for (const r of 'abcd') for (const p of 'xlh') parts[r+p]='e'+r+'x';
// The full register that a register name is a part of.
export const whole=r=>parts[r]||r;
// An address without a register, as an import slot has.
export const flat=o=>o?.t==='m' && !o.base && !o.idx && !o.index && !o.seg && Number.isInteger(o.disp);
// The runtime function a call reaches: over a thunk, an import slot or a
// register, when held(register) knows what was loaded into it.
export function calledName(an,o,held) {
  if (o?.t==='j') return an.thunks.get(o.v);
  if (o?.t==='r') return held?.(o.r);
  return flat(o)?an.iatNames.get(o.disp>>>0):undefined;
}

const caches=new Set(['ebx','esi','edi']);
const full=o=>o?.t==='r'?whole(o.r):undefined;
function assignment(i,r,iat) {
  const [dst,src]=i.ops;
  if (/^(?:push|cmp|test|call|jmp|bt)$/.test(i.mn)) return;
  if (/^(?:popa|rep|movs(?!x)|cmps|lods|stos|scas|ins|outs)/.test(i.mn) || (i.mn==='xchg' && full(src)===r)) return null;
  if (full(dst)!==r) return;
  return i.mn==='mov' && dst.r===r && flat(src) ? iat.get(src.disp>>>0)||null : null;
}

// Imported helpers often live in callee-saved registers. Walk backwards to
// the nearest write on every predecessor path. An open path, a different
// import, an unknown write or a search cap rules out an automatic correction.
export const runtimeRegisters=(blocks,iat)=>registerValues(blocks,(i,r)=>assignment(i,r,iat));
// read(i,r) gives undefined for no write, null for an unknown one.
export function registerValues(blocks,read) {
  const sources=new Map(),pred=new Map(),memo=new Map();
  for (const block of blocks) {
    const writes=[];
    for (const i of block.insns) for (const r of caches) {
      const value=read(i,r);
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
        else if (w.value===null || (value!==null && w.value!==value)) return;
        else value=w.value;
      }
    }
    memo.set(key,value);
    return value;
  };
}

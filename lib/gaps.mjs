import {engine} from './engine.mjs';
import {calledName,flat} from './arguments.mjs';
import {addr,hash} from './files.mjs';
import {isRelease} from './unwind.mjs';

export function tableAddresses(cases) {
  const parts=new Set();
  for (const row of cases) {
    if (row.map!=null) parts.add(row.map+row.index);
    for (let i=0;i<4;i++) parts.add(row.pointer+i);
  }
  return parts;
}
function runtimeName(i,an,held) {
  const label=i.mn==='call'?calledName(an,i.ops[0],r=>held.get(r)):'';
  return /^(?:__vba|rtc)[a-zA-Z0-9_]+$/.test(label)?label:'';
}

// Follow a helper kept in a register, within one range only.
function hold(i,an,held) {
  const [a,b]=i.ops;
  if (i.mn==='call') {for (const r of ['eax','ecx','edx']) held.delete(r);}
  else if (a?.t==='r' && !/^(?:push|cmp|test)$/.test(i.mn)) {
    const name=i.mn==='mov' && flat(b)?an.iatNames.get(b.disp>>>0):'';
    if (name) held.set(a.r,name); else held.delete(a.r);
  }
}
const plain=/^(?:mov|lea|push|jmp|ret|nop|int3)$/;
// Compiler cleanup is a call list, so everything else has to be harmless:
// without a record only register loads and pushes may surround the calls.
// With one, the range must start where the record says and hold no handler.
function cleanup(insns,record,names) {
  const entries=new Set(record?[record.exit,record.locals,record.temps].filter(Boolean):[]);
  const code=new Set(record?[...record.handlers.map(h=>h.target),...record.resume]:[]);
  let calls=0, open=false;
  for (const [k,i] of insns.entries()) {
    const fill=i.mn==='nop' || i.mn==='int3', [a]=i.ops;
    if (code.has(i.va) && !entries.has(i.va)) return false;
    if (entries.has(i.va)) open=true;
    if (record && !open && !fill) return false;
    if (i.mn==='call') {
      const own=record?.exit && i.va>=record.exit && a.t==='m' && a.base && !a.idx && a.disp===8;
      if (!isRelease(names[k]) && !own) return false;
      calls++;
    } else if (!record && (!(plain.test(i.mn) || /^j/.test(i.mn) || i.mn==='add' && a.r==='esp') ||
        i.mn!=='push' && a?.t==='m')) return false;
    if (/^(?:ret|jmp$)/.test(i.mn)) open=false;
  }
  return calls>0;
}

// An unreachable byte range can include tables, alignment bytes, handlers
// or data. A linear reading is a candidate, never a new edge in the CFG.
export function classifyGap(s,gap,table,budget,record) {
  const {start,end}=gap, size=end-start;
  const first=s.img.offsetOf(start), last=s.img.offsetOf(end-1);
  const base={size,offset:'',sha256:'',kind:'unavailable',decoded:[],covered:0,tableBytes:0};
  if (size<1 || first<0 || first+size-1!==last || last>=s.img.bytes.length) return base;
  const bytes=s.img.bytes.subarray(first,first+size);
  base.offset=first;
  base.sha256=hash(bytes);
  if (size>65536 || budget.remaining<=0) return {...base,kind:'limit'};
  let fill=0;
  for (let j=0;j<size;j++) {
    if (table.has(start+j)) base.tableBytes++;
    else if (bytes[j]===0 || bytes[j]===0x90 || bytes[j]===0xcc) fill++;
  }
  if (fill+base.tableBytes===size) return {...base,kind:base.tableBytes?'table-and-fill':'fill-pattern'};
  let frees=0, jumps=0;
  const insns=[], names=[], held=new Map();
  for (let k=0;k<size;) {
    if (table.has(start+k)) {k++;continue;}
    if (budget.remaining<=0) return {...base,kind:'limit'};
    let i;
    try { i=engine().decode(bytes,k,start+k,Math.min(15,size-k)); }
    catch { return {...base,kind:'partial'}; }
    if (!i || i.bad || !i.len || i.len>15 || k+i.len>size) return {...base,kind:'partial'};
    for (let d=0;d<i.len;d++) if (table.has(start+k+d)) return {...base,kind:'partial'};
    const runtime=runtimeName(i,s.an,held);
    hold(i,s.an,held);
    insns.push(i);names.push(runtime);
    if (/^__vbaFree/.test(runtime)) frees++;
    if (/^j/.test(i.mn)) jumps++;
    base.decoded.push([addr(i.va),first+k,i.len,i.mn,runtime]);
    k+=i.len;
    budget.remaining--;
    base.covered+=i.len;
  }
  base.kind=!base.tableBytes && cleanup(insns,record,names)?'cleanup':frees?'runtime-free':jumps?'branch-fragment':'linear-candidate';
  return base;
}
// unmapped counts ranges that need a separate check, cleanup the compiler's own.
export function gapEvidence(key,s,flow,t,budget) {
  const table=tableAddresses(flow.switches);
  const counts={unmapped:0,cleanup:0};
  for (const g of flow.gaps) {
    const r=classifyGap(s,g,table,budget,flow.unwind);
    if (r.kind==='cleanup') counts.cleanup++;
    else if (!['fill-pattern','table-and-fill'].includes(r.kind)) counts.unmapped++;
    t.gaps(key,addr(g.start),addr(g.end),r.offset,r.size,r.sha256,r.kind,r.covered,r.tableBytes,r.decoded.length);
    for (const record of r.decoded) t.gapInstructions(key,addr(g.start),...record);
  }
  return counts;
}

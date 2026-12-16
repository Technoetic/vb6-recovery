import {engine} from './engine.mjs';
import {addr,hash} from './files.mjs';

export function tableAddresses(cases) {
  const parts=new Set();
  for (const row of cases) {
    if (row.map!=null) parts.add(row.map+row.index);
    for (let i=0;i<4;i++) parts.add(row.pointer+i);
  }
  return parts;
}
function runtimeName(i,an) {
  if (i.mn!=='call') return '';
  const arg=i.ops[0];
  const label=arg?.t==='j'?an.thunks.get(arg.v):
    arg?.t==='m'&&!arg.base&&!arg.idx?an.iatNames.get(arg.disp>>>0):'';
  return /^(?:__vba|rtc)[a-zA-Z0-9_]+$/.test(label)?label:'';
}

// An unreachable byte range can include tables, alignment bytes, handlers
// or data. A linear reading is a candidate, never a new edge in the CFG.
export function classifyGap(s,gap,table,budget) {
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
  for (let k=0;k<size;) {
    if (table.has(start+k)) {k++;continue;}
    if (budget.remaining<=0) return {...base,kind:'limit'};
    let i;
    try { i=engine().decode(bytes,k,start+k,Math.min(15,size-k)); }
    catch { return {...base,kind:'partial'}; }
    if (!i || i.bad || !i.len || i.len>15 || k+i.len>size) return {...base,kind:'partial'};
    for (let d=0;d<i.len;d++) if (table.has(start+k+d)) return {...base,kind:'partial'};
    const runtime=runtimeName(i,s.an);
    if (/^__vbaFree/.test(runtime)) frees++;
    if (/^j/.test(i.mn)) jumps++;
    base.decoded.push([addr(i.va),first+k,i.len,i.mn,runtime]);
    k+=i.len;
    budget.remaining--;
    base.covered+=i.len;
  }
  base.kind=frees?'runtime-free':jumps?'branch-fragment':'linear-candidate';
  return base;
}
export function gapEvidence(key,s,flow,t,budget) {
  const table=tableAddresses(flow.switches);
  let inspect=0;
  for (const g of flow.gaps) {
    const r=classifyGap(s,g,table,budget);
    if (!['fill-pattern','table-and-fill'].includes(r.kind)) inspect++;
    t.gaps(key,addr(g.start),addr(g.end),r.offset,r.size,r.sha256,r.kind,r.covered,r.tableBytes,r.decoded.length);
    for (const record of r.decoded) t.gapInstructions(key,addr(g.start),...record);
  }
  return inspect;
}

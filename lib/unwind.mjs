// Native error handling. The compiler stores the address of one record in the
// procedure frame; the record names the handlers, the statements and the
// cleanup code. Nothing here is inferred from the order of the code.
import {engine} from './engine.mjs';
import {calledName,registerValues,whole} from './arguments.mjs';

const slots=new Set([4,8,0x10,0x14]);
const window=0x60;
const sizeOf=flags=>flags&0x40?28:flags&0x30?24:flags&0x0e?16:8;

// A walk that was led to a wrong address decodes there too. An address counts
// only when no other instruction covers it and the bytes before it line up.
function aligned(img,flow,lengths,edges,va) {
  for (let n=1;n<15;n++) if (lengths.get(va-n)>n) return false;
  const gap=flow.gaps?.find(g=>va>g.start && va<=g.end);
  if (!gap) return lengths.has(va) || flow.gaps?.some(g=>g.start===va);
  if (!edges.has(gap)) {
    const known=new Set(), first=img.offsetOf(gap.start);
    edges.set(gap,known);
    for (let at=gap.start;first>=0 && at<=gap.end;) {
      known.add(at);
      let i;
      try {i=engine().decode(img.bytes,first+at-gap.start,at);} catch {break;}
      if (!i || i.bad || !i.len) break;
      at+=i.len;
    }
  }
  return edges.get(gap).has(va);
}

export function unwindRecord(img,f,flow) {
  const no=reason=>({record:null,reason});
  const lengths=new Map(), edges=new Map(), found=[];
  const inside=a=>a>=f.va && a<f.end;
  const mapped=(a,n)=>img.isMapped(a) && img.isMapped(a+n-1) && img.offsetOf(a+n-1)===img.offsetOf(a)+n-1;
  for (const b of flow.blocks) for (const i of b.insns) {
    if (!i.bad) lengths.set(i.va,i.len);
    const [mem,val]=i.ops||[];
    if (i.va>=f.va+window || i.mn!=='mov' || mem?.t!=='m' || mem.base!=='ebp' || mem.idx || mem.index ||
        !slots.has(-mem.disp) || val?.t!=='i') continue;
    const va=val.v>>>0;
    if (va && !inside(va) && mapped(va,8) && img.u16(va+2)===-mem.disp) found.push({va,slot:-mem.disp,source:i.va});
  }
  if (!found.length) return no('no-record');
  if (found.length>1) return no('ambiguous-record');
  const {va,slot,source}=found[0], flags=img.u16(va), size=sizeOf(flags);
  if (!flags || flags>0xff) return no('unknown-flags');
  if (!mapped(va,size)) return no('truncated-record');
  // A field without its flag must be empty as far as the record reaches.
  let stray=false;
  const field=(mask,off)=>{
    const v=off<size?img.u32(va+off):0;
    if (!(flags&mask)) {stray||=v!==0;return 0;}
    stray||=v===0;
    return v;
  };
  const exit=field(1,4), locals=field(2,8), temps=field(12,12);
  const handlerTable=field(16,16), resumeTable=field(32,20), lineTable=field(64,24);
  if (stray) return no('field-conflict');
  const handlers=[], resume=[], lines=[];
  if (handlerTable) {
    const n=mapped(handlerTable,4)?img.u32(handlerTable):0;
    if (!n || n>4096 || inside(handlerTable) || !mapped(handlerTable,4+8*n)) return no('handler-table');
    for (let k=0;k<n;k++) handlers.push({number:img.u32(handlerTable+4+8*k),target:img.u32(handlerTable+8+8*k)});
    if (new Set(handlers.map(h=>h.number)).size!==n || handlers.some(h=>h.number<1 || h.number>n)) return no('handler-table');
  }
  if (resumeTable) {
    const n=mapped(resumeTable,4)?img.u32(resumeTable):0;
    if (!n || n>65535 || inside(resumeTable) || !mapped(resumeTable,8+4*n) || img.u32(resumeTable+4+4*n)!==0) return no('resume-table');
    for (let k=1;k<=n;k++) resume.push(img.u32(resumeTable+4*k));
  }
  if (lineTable) {
    const n=mapped(lineTable,2)?img.u16(lineTable):0;
    if (!n || inside(lineTable) || !mapped(lineTable,4+2*n)) return no('line-table');
    for (let k=0;k<=n;k++) lines.push(img.u16(lineTable+2+2*k));
    if (resume.length && resume.length!==n) return no('line-table');
  }
  for (const a of new Set([exit,locals,temps,...handlers.map(h=>h.target),...resume])) {
    if (!a) continue;
    if (!inside(a)) return no('outside-procedure');
    if (!aligned(img,flow,lengths,edges,a)) return no('not-an-instruction');
  }
  return {record:{va,flags,slot,exit,locals,temps,handlers,resume,lines,source},reason:''};
}

// The value a register holds after an instruction: undefined when it is left
// alone, null when it is written with anything but a constant.
function constant(i,r) {
  const [a,b]=i.ops;
  if (/^(?:push|cmp|test|call|bt|nop|f\w+)$/.test(i.mn) || i.mn.startsWith('j')) return;
  if (/^(?:popa|rep|movs(?!x)|cmps|lods|stos|scas|ins|outs)/.test(i.mn)) return null;
  if (/^(?:cdq|cwd|cbw|cwde|i?div|i?mul|cpuid)$/.test(i.mn) && (r==='eax' || r==='edx')) return null;
  if (i.mn==='xchg' && whole(b?.r)===r) return null;
  if (a?.t!=='r' || whole(a.r)!==r) return;
  if (a.r!==r) return null;
  if (i.mn==='mov' && b?.t==='i') return b.v|0;
  if (/^(?:xor|sub)$/.test(i.mn) && b?.t==='r' && b.r===r) return 0;
  return i.mn==='or' && b?.t==='i' && (b.v|0)===-1 ? -1 : null;
}

// The number pushed for the call at va, or null. It is only read from the
// block of the call; a register needs one constant on every path.
export function pushedNumber(flow,va) {
  const id=flow.byVA.get(va);
  const block=flow.blocks.find(b=>b.start===id);
  const at=block?.insns.findIndex(i=>i.va===va) ?? -1;
  if (at<0 || block.insns[at].mn!=='call') return null;
  for (let k=at-1;k>=0;k--) {
    const i=block.insns[k], op=i.ops[0];
    if (i.mn!=='push') {
      if (/^(?:call|ret|pop|leave|enter)/.test(i.mn) || i.mn.startsWith('j') || op?.r==='esp') return null;
      continue;
    }
    if (op.t==='i') return op.v|0;
    if (op.t!=='r') return null;
    for (let n=k-1;n>=0;n--) {
      const v=constant(block.insns[n],op.r);
      if (v!==undefined) return v;
      if (block.insns[n].mn==='call' && /^e[acd]x$/.test(op.r)) return null;
    }
    flow.constants??=registerValues(flow.blocks,constant);
    return flow.constants(op.r,block.start,i.va)??null;
  }
  return null;
}

// Where execution goes on after a call that returns: the next instruction, or
// the end of the jumps that follow it.
export function continuation(flow,va) {
  const index=new Map(flow.blocks.map(b=>[b.start,b]));
  const block=index.get(flow.byVA.get(va));
  const at=block?.insns.findIndex(i=>i.va===va) ?? -1;
  if (at<0) return null;
  let next=block.insns[at+1] || index.get(va+block.insns[at].len)?.insns[0];
  for (let n=0;next?.mn==='jmp' && n<8;n++) next=next.ops[0]?.t==='j'?index.get(next.ops[0].v)?.insns[0]:undefined;
  return next && next.mn!=='jmp' ? next.va : null;
}

// Line numbers by the address of their statement. The table is indexed by
// statement, and a statement without a number repeats the one before it, so a
// number can also belong to an Exit or GoTo that has no statement of its own.
// exits: the address of the jump before such a statement -> the number.
export function lineNumbers(record,flow) {
  const numbers=new Map(), unplaced=[], exits=new Map(), stores=new Map(), previous=new Map();
  if (!record?.lines.length || record.slot!==0x14) return {numbers,unplaced,exits,statements:[]};
  const insns=flow.blocks.flatMap(b=>b.insns).sort((a,b)=>a.va-b.va);
  insns.forEach((i,k)=>{
    const [mem,val]=i.ops;
    const p=insns[k-1];
    if (p && p.va+p.len===i.va) previous.set(i.va,p);
    if (i.mn==='mov' && mem?.t==='m' && mem.base==='ebp' && mem.disp===-4 && !mem.idx && val?.t==='i')
      stores.set(val.v,stores.has(val.v)?null:i.va);
  });
  const {lines,resume}=record;
  const start=k=>resume.length?resume[k-1]:stores.get(k);
  for (let k=1;k<lines.length;k++) {
    if (!lines[k] || lines[k]===lines[k-1]) continue;
    const va=start(k);
    // With a resume table the label and its code are two statements at one address.
    const clear=va && !numbers.has(va) && (resume.length?lines[k+1]===lines[k] && resume[k]===va:
      previous.has(va) && !/^(?:j|ret|int)/.test(previous.get(va).mn));
    const before=previous.get(va);
    if (clear) numbers.set(va,lines[k]);
    else {
      unplaced.push(lines[k]);
      if (!resume.length && before?.mn==='jmp' && !numbers.has(va)) exits.set(before.va,{number:lines[k],next:va});
    }
  }
  const statements=[...new Set(lines.map((_,k)=>k?start(k):0))].filter(Boolean).sort((a,b)=>a-b);
  return {numbers,unplaced,exits,statements};
}

const release=/^__vba(?:Free\w+|AryUnlock|AryDestruct|RecDestruct\w*|AptOffset)$/;
export const isRelease=name=>release.test(name||'');

// True when the code only keeps its frame: it stores the error record, holds
// its own object, hands back a zeroed result and releases temporaries. The
// source body is empty then, and nothing was lost.
export function provenEmpty(flow,an) {
  if (flow.isPCode) return flow.count<=2;
  let seen=false;
  for (const b of flow.blocks) {
    const kind=new Map([['esp','frame'],['ebp','frame']]);
    for (const i of b.insns) {
      const [to,from]=i.ops||[];
      seen=true;
      if (i.mn==='call') {
        const own=to?.t==='m' && to.base && !to.idx && (to.disp===4 || to.disp===8);
        if (!own && !isRelease(calledName(an,to))) return false;
        for (const r of ['eax','ecx','edx']) kind.delete(r);
      } else if (i.mn==='mov' && to?.t==='r') {
        if (from?.t==='i' && from.v!==0) return false;
        kind.set(whole(to.r),from?.t==='i'?'zero':from?.t==='r'?kind.get(whole(from.r)):from?.base==='ebp' && !from.idx && from.disp<0?'zero':'');
      } else if (i.mn==='mov' && to?.t==='m') {
        const plain=from?.t==='i'?from.v===0 || i.va===flow.unwind?.source:['zero','frame'].includes(kind.get(whole(from?.r))) || !to.base && to.disp===0;
        if (!plain) return false;
      } else if (i.mn==='xor' && to?.t==='r' && to.r===from?.r) kind.set(whole(to.r),'zero');
      else if (i.mn==='lea' && from?.base==='ebp' || i.mn==='pop' && to?.t==='r') kind.set(whole(to.r),'');
      else if (!/^(?:nop|int3|push|ret|leave|jmp)$/.test(i.mn) && !(i.mn==='sub' && to?.r==='esp')) return false;
    }
  }
  return seen;
}

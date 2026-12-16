import {engine} from './engine.mjs';
import {runtimeRegisters} from './arguments.mjs';

// A conditional branch can sit between a complete VB call frame and its
// consumer. Carry only the four validated header words over a unique edge.
// The second pass is read-only. It never substitutes a different CFG.
const broken=/^\s*\?\.Value\s*=\s*\?\.\?\s*$/i;
const name=/^[\p{L}_][\p{L}\p{N}_]*$/u;
export function frameEdges(flow,an) {
  const incoming=new Map();
  for (const parent of flow.blocks) for (const id of parent.succ)
    incoming.set(id,incoming.has(id)?null:parent);
  const runtime=runtimeRegisters(flow.blocks,an.iatNames);
  const matches=new Map();
  for (const b of flow.blocks) {
    const p=incoming.get(b.start), [call,cleanup]=b.insns;
    if (!p || p.start>=b.start || p.succ.length!==2 || call?.mn!=='call' || call.va!==b.start ||
        cleanup?.mn!=='add' || cleanup.ops[0]?.r!=='esp' || cleanup.ops[1]?.t!=='i' || cleanup.ops[1]?.v!==16) continue;
    const arg=call.ops[0];
    const imp=arg.t==='j'?an.thunks.get(arg.v):
      arg.t==='r'?runtime(arg.r,b.start,b.start):
      arg.t==='m'&&!arg.base&&!arg.idx?an.iatNames.get(arg.disp>>>0):undefined;
    if (imp!=='__vbaLateIdCallLd') continue;
    const last=p.insns.at(-1);
    if (!/^j(?!mp)/.test(last?.mn)) continue;
    const words=[];
    for (const i of p.insns.slice(-24,-1).reverse()) {
      if (i.mn==='push') words.unshift(i);
      else if (!['mov','movsx','movzx','lea','test','cmp','xor','nop'].includes(i.mn) || i.ops[0]?.r==='esp') break;
      if (words.length===4) break;
    }
    if (words.length!==4 || words[0].ops[0].t!=='i' || words[0].ops[0].v!==0 || words[1].ops[0].t!=='i') continue;
    matches.set(b.start,{at:b.start,from:p.start,zero:words[0].va,member:words[1].ops[0].v>>>0,bytes:16,expected:4});
  }
  return matches;
}
export function splitFrames(s,f,flow,doc) {
  const fixes=new Map();
  if (flow.isPCode || doc.errors.length || !doc.lines.some(l=>broken.test(l.text))) return fixes;
  const edges=frameEdges(flow,s.an);
  for (const [va] of edges) {
    if (doc.lines.filter(l=>l.va===va && broken.test(l.text)).length!==1) edges.delete(va);
  }
  if (!edges.size) return fixes;
  try {
    const probe=new (engine().NativeDecompiler)(s.an,f,{forms:s.forms});
    const prev=probe.execBlock, states=new Map(), expected=new Map();
    const parents=new Set([...edges.values()].map(e=>e.from));
    probe.execBlock=function(b,st) {
      if (b.start===f.va) { states.clear(); expected.clear(); }
      const e=edges.get(b.start);
      if (e && states.has(e.from) && this.predsOf(b.start).length===1 && this.predsOf(b.start)[0]===e.from) {
        const prior=states.get(e.from);
        const args=[0,4,8,12].map(n=>prior.slots.get(prior.esp+n));
        const [dst,obj,member,n]=args;
        if (dst?.k==='sp' && dst.o<0 && dst.o>=this.localsBottom && obj?.k==='v' && name.test(obj.n) &&
            member?.k==='c' && (member.v>>>0)===e.member && n?.k==='c' && n.v===0) {
          st.esp=prior.esp;
          for (const [i,v] of args.entries()) st.slots.set(st.esp+4*i,v);
          st.pushes=prior.pushes.filter(k=>k>=st.esp && k<st.esp+16);
          const prop=this.dispName(obj,member.v) || 'DispID_'+e.member.toString(16).toUpperCase();
          if (name.test(prop)) expected.set(e.at,this.slotName(dst.o)+' = '+obj.n+'.'+prop);
        }
      }
      prev.call(this,b,st);
      if (parents.has(b.start)) states.set(b.start,st);
    };
    const check=probe.run();
    if (check.errors.length || check.header!==doc.header) return fixes;
    for (const [va,text] of expected) {
      const lines=check.lines.filter(l=>l.va===va && l.kind==='code');
      if (lines.length===1 && (lines[0].text===text || lines[0].text===text+'()'))
        fixes.set(va,{value:lines[0].text,site:edges.get(va),rule:'split-frame'});
    }
  } catch { return new Map(); }
  return fixes;
}

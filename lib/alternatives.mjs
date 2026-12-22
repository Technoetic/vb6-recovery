import {cleanMembers,engine,literalsOf} from './engine.mjs';
import {oneLine} from './files.mjs';
import {masked,findings} from './review.mjs';
import {nameRuntime} from './runtime-names.mjs';

// Retain extra, unconfirmed readings for a human. These candidates are never
// substituted into the project, used to resolve aliases or counted as fixes.
export function incomingEdges(blocks) {
  const incoming=new Map();
  for (const b of blocks) for (const child of b.succ) {
    if (incoming.has(child) || child<=b.start || b.succ.length!==2) incoming.set(child,null);
    else incoming.set(child,b.start);
  }
  return incoming;
}

export function chooseAlternative(line, variants) {
  if (line.kind!=='code' || !line.va || line.manual || line.text!==line.raw || !line.text.includes('?')) return;
  if (variants.length!==1 || variants[0].kind!==line.kind) return;
  const alt=variants[0].text;
  if (alt.length>4000 || alt!==oneLine(alt) || !alt.trim() || /^\s*(?:'|Rem\b)/i.test(alt)) return;
  const before=findings(masked(line.text)), after=findings(masked(alt));
  if (!before.holes || after.holes>=before.holes || after.found.some(x=>!before.found.includes(x) && x!=='dispatch')) return;
  return {text:alt,before:before.holes,after:after.holes};
}

export function alternatives(s,f,flow,doc,body,Decoder=engine().NativeDecompiler) {
  const options=new Map();
  if (flow.isPCode || doc.errors.length || !body.some(l=>l.text.includes('?') && !l.manual)) return options;
  const edges=incomingEdges(flow.blocks);
  const rows=new Map();
  for (const l of body) {
    const block=flow.byVA.get(l.va);
    if (edges.get(block)==null || l.kind!=='code') continue;
    rows.set(l.va,rows.has(l.va)?null:l);
  }
  const sites=new Set([...rows.values()].filter(r=>r && r.text.includes('?') && !r.manual).map(r=>r.va));
  if (!sites.size) return options;
  try {
    const probe=new Decoder(s.an,f,{forms:s.forms});
    const prev=probe.execBlock, states=new Map(), direct=new Map();
    probe.execBlock=function(b,st) {
      if (states.has(b.start)) {states.clear();direct.clear();}
      const parent=edges.get(b.start);
      if (parent!=null && states.has(parent) && this.predsOf(b.start).length===1 &&
          this.predsOf(b.start)[0]===parent && this.succ.get(parent)?.length===2) {
        const ps=states.get(parent);
        Object.assign(st,{esp:ps.esp,slots:new Map(ps.slots),fpu:ps.fpu.slice(),pushes:ps.pushes.slice()});
        for (const i of b.insns) if (sites.has(i.va)) direct.set(i.va,parent);
      }
      prev.call(this,b,st);
      states.set(b.start,st);
    };
    const fresh=probe.run();
    if (fresh.errors.length || fresh.header!==doc.header || (fresh.footer && fresh.footer!==doc.footer)) return options;
    const variants=new Map(), literals=literalsOf(s,flow);
    nameRuntime(s,f,flow,fresh.lines);
    for (const line of fresh.lines) {
      if (!direct.has(line.va) || line.kind!=='code') continue;
      if (!variants.has(line.va)) variants.set(line.va,[]);
      variants.get(line.va).push({kind:line.kind,text:cleanMembers(s,literals,line.text)});
    }
    for (const [va,lines] of variants) {
      const row=rows.get(va);
      const candidate=chooseAlternative(row,lines);
      if (candidate) options.set(row.id,{...candidate,parent:direct.get(va),rule:'conditional-frame'});
    }
  } catch { return new Map(); }
  return options;
}

import { hash, addr, oneLine, json, readLimited, Output, checkEngine, need, version } from './files.mjs';
import { openProject, enrich, decodeName, repairForm, retryForm, controlsFor } from './engine.mjs';
import { tables, groupObjects, projectLines, preamble, writeProject, objectInventory, dependencyInventory } from './inventory.mjs';
import {assignRounds} from './rounds.mjs';
import {gapEvidence} from './gaps.mjs';
import {alternatives} from './alternatives.mjs';
import {splitFrames} from './frames.mjs';
import {zeroArgumentSites} from './arguments.mjs';
import { inspect, handlerProof, transactions, pathRows, directCalls, linkReceivers } from './flow.mjs';
import { editsFor, findings, masked, restore, topics } from './review.mjs';
import { writeViewer, writeIndex } from './report.mjs';

const inc=(obj,k,count=1)=>{obj[k]=(obj[k]||0)+count;};
const indent = l => l.kind==='label'?'':'    '.repeat(Math.min(80,Math.max(0,l.indent||0)));
const maxLine = 65536;

function collectProcedure(ctx, g, f, raw, review, duplicate) {
  const {s,t,edits,outgoing,cp,totals}=ctx;
  const key=addr(f.va);
  const current=edits.get(key);
  let doc,flow,failed=false;
  try {
    doc=s.decompile(f.va);
    flow=inspect(s,f);
  } catch {
    // A failure stays visible in both the ledger and the project.
    failed=true;
    doc={header:'Private Sub Unreadable_'+key.slice(2)+'()',footer:'End Sub',lines:[
      {text:"' Reconstruction unavailable at "+key,indent:1,kind:'comment'}],errors:[]};
    flow={blocks:[],switches:[],parents:new Map(),count:0,gaps:[],byVA:new Map(),targets:new Set(),calls:new Map(),exits:0,isPCode:s.pcode.has(f.va)};
  } finally { s.decompCache.delete(f.va); }
  if (doc.errors.length && doc.lines.some(l=>/Decompilation failed:/i.test(l.text))) failed=true;
  need(doc.lines.every(l=>l.text.length<=maxLine),'LIMIT','Decompiled line exceeds limit.');
  flow.handler=handlerProof(s,f,doc,flow);
  if (flow.handler) {
    const h=flow.handler;
    t.handlers(key,addr(h.source),addr(h.descriptor),addr(h.target),h.status);
  }
  if (doc.lines.some(l=>l.text.includes('?') && l.text.includes('DispID_'))) {
    flow.nullary=zeroArgumentSites(flow,s.an);
  }
  flow.frames=splitFrames(s,f,flow,doc);
  flow.controls=g.controls;
  const rec=restore(doc.lines,flow,g.o,current);
  const proposed=alternatives(s,f,flow,doc,rec.body);
  edits.delete(key);
  const header=oneLine(doc.header),footer=oneLine(doc.footer);
  raw.push('',"' "+key,header);
  review.push('',"' "+key,header);
  const start=review.length, rawStart=raw.length;
  const row={
    id:key, file:g.file, name:oneLine(decodeName(f.name,cp)), kind:f.kind,
    mode:flow.isPCode?'pcode':'native', start,rawStart, end:0,
    instructions:flow.count, blocks:flow.blocks.length, issues:[], unknown:0, edits:0,
    topics:[], calls:(outgoing.get(f.va)||[]).length, tx:0,
  };
  row.alternatives=proposed.size;
  const issueSet=new Set();
  function flag(kind,line=start,va=key) {
    t.issues(key,g.file,line,va,kind);
    issueSet.add(kind);
    inc(totals.findings,kind);
  }
  if (failed) flag('decompile-failed');
  if (doc.errors.length) flag('decode-warning');
  if (duplicate) flag('duplicate-name');
  if (f.attributionGuess) flag('owner-guess');
  if (g.o.index<0) flag('missing-owner');
  if (f.kind==='event' && /_Event\d+$/i.test(f.name)) flag('generated-event');
  t.signatures(key,f.argBytes,f.eventParams?.length,f.aliases?.length,!!f.attributionGuess);
  row.unmapped=gapEvidence(key,s,flow,t,ctx.probeBudget);
  if (row.unmapped) flag('unmapped-range');
  for (const row of flow.switches) {
    t.switches(key,addr(row.jump),addr(row.compare),addr(row.guard),addr(row.fallback),
      row.index,addr(row.map),row.slot,addr(row.pointer),addr(row.target));
  }
  for (const b of flow.blocks) {
    const last=b.insns.at(-1);
    const offset=s.img.offsetOf(b.start);
    const bytes=last?.len ? last.va+last.len-b.start : 0;
    t.blocks(key,addr(b.start),addr(last?.va),b.kind,b.insns.length,
      offset>=0?offset:'',bytes,b.succ.map(addr).join('|'),b.tail);
  }
  for (const hit of outgoing.get(f.va)||[]) t.calls(key,addr(hit.at),addr(hit.to),hit.type);
  const tx=[], seenTopics=new Set(), lineNos=[];
  let executable=0;
  for (const l of rec.body) {
    const inserted=rec.inserts.get(l.id);
    if (inserted) {
      review.push(inserted+':');
      t.changes(key,g.file,'',review.length,addr(l.va),'insert-label','',hash(inserted+':'));
      row.edits++;
    }
    const prefix=indent(l);
    raw.push(prefix+l.raw);
    review.push(prefix+l.text);
    const line=review.length;
    lineNos.push(line);
    const va=addr(l.va);
    t.lines(key,g.file,raw.length,line,l.id+1,va,addr(flow.byVA.get(l.va)),l.kind||'statement',hash(l.raw));
    const alternative=proposed.get(l.id);
    if (alternative) {
      row.firstAlternative??=line;
      const edit={procedure:key,line:l.id+1,va,before:hash(l.raw),text:alternative.text};
      t.alternatives(key,g.file,line,va,addr(alternative.parent),alternative.rule,
        alternative.before,alternative.after,edit.line,edit.before,edit.text);
      g.proposals.set(line,{parent:addr(alternative.parent),edit});
    }
    const code=masked(l.text);
    if (!code.trim()) continue;
    if (l.kind!=='label' && l.kind!=='decl' && !/^\s*(?:Dim\b|Static\b|[A-Za-z_]\w*:\s*$)/i.test(code)) executable++;
    const {found,holes}=findings(code);
    row.unknown+=holes;
    for (const k of found) flag(k,line,va);
    for (const [topic,pattern] of topics) if (!seenTopics.has(topic) && pattern.test(code)) {
      seenTopics.add(topic); t.usage(key,line,va,topic);
    }
    if (/Trans\b/i.test(code)) {
      for (const e of transactions(code)) tx.push({...e,line,va:l.va});
    }
  }
  review.push(footer);
  raw.push(footer);
  row.end=review.length;
  row.rawEnd=raw.length;
  row.hash=hash(review.slice(start-1,row.end).join('\r\n'));
  row.rawHash=hash(raw.slice(rawStart-1,row.rawEnd).join('\r\n'));
  row.topics=[...seenTopics].sort();
  row.edits+=rec.changes.length;
  row.tx=tx.length;
  if (!executable) flag('empty-body');
  for (const [id,kind] of rec.issues) flag(kind,lineNos[id],addr(rec.body[id].va));
  for (const [id,rule,before,after] of rec.changes) {
    t.changes(key,g.file,rawStart+id+1,lineNos[id],addr(rec.body[id].va),rule,before,after);
  }
  for (const m of rec.arguments) {
    t.arguments(key,g.file,lineNos[m.id],addr(m.site.at),addr(m.site.zero),m.site.member,m.site.bytes,m.site.expected,m.rule);
  }
  for (const m of rec.members) t.resolved(key,g.file,lineNos[m.id],addr(rec.body[m.id].va),m.slot,m.name,m.type,m.basis);
  for (const [id,...entry] of rec.branches) t.labels(key,lineNos[id],...entry);
  for (const q of linkReceivers(s.img,flow,tx)) {
    t.receivers(key,addr(q.va),addr(q.storage),q.mode,q.loads.map(addr).join('|'),addr(q.vtable),addr(q.push));
  }
  const paths=pathRows(flow,tx);
  for (const hit of tx) {
    const {line,va,block,receiver,action,slot,proof}=hit;
    inc(totals.actions,action);
    if (proof==='offset-conflict') flag('transaction-offset',line,addr(va));
    t.transactions(key,g.file,line,addr(va),addr(block),receiver,action,slot,proof,addr(hit.storage));
  }
  for (const {start:begin,outcomes,ends,visited,witnesses} of paths) {
    if (outcomes.some(k=>!['commit','rollback'].includes(k))) flag('transaction-review',begin.line,addr(begin.va));
    t.paths(key,addr(begin.va),begin.line,begin.receiver,outcomes.join('|'),ends.join('|'),visited,addr(begin.storage),
      witnesses.map(w=>w.kind).sort().join('|'));
    for (const w of witnesses) t.routes(key,addr(begin.va),w.kind,addr(w.at),w.route.length,w.route.map(addr).join('|'));
  }
  for (const [reason,probe,expect] of [
    ['database','Replay success and failure with an isolated test double','Durable state and cleanup at each observed exit'],
    ['arithmetic','Exercise zero, equal, fractional and boundary inputs','Independent expected results, types and rounding'],
    ['arrays','Try lower and upper bounds with zero and one item','Bounds, dimensions and adjacent index behavior'],
    ['dates','Compare month-end and leap-day inputs','Calendar output and locale agreement'],
    ['office','Use a disposable document with empty and populated cells','Selected sheet, cells and error cleanup'],
    ['loops','Check zero, one and many iterations','Exit condition and first and last writes'],
    ['strings','Check empty, padded, quoted and non-ASCII input','Order, delimiter, quoting and truncation'],
    ['control','Compare first and last rows in a disposable UI model','Control index, cell coordinates and final value'],
    ['events','Compare initial load and a single input change','Expected event sequence and cancellation route'],
    ['variants','Contrast Null, Empty, missing, zero and text','Value category and coercion before each call'],
    ['format','Exercise date and numeric formatting in the expected locale','Separators, rounding and caption value'],
    ['timing','Check a simulated wait at its boundary and timeout','Completion, timeout and cancellation routes'],
    ['export','Inspect a disposable output plan without external side effects','Field order, reset and finalization on failure'],
  ]) if (seenTopics.has(reason)) t.manualChecks(key,g.file,start,reason,probe,expect);
  row.issues=[...issueSet].sort();
  totals.instructions+=flow.count;
  totals.unknownArguments+=row.unknown;
  totals.rawUnknownArguments+=rec.body.reduce((n,l)=>n+(l.raw.includes("?")?findings(masked(l.raw)).holes:0),0);
  return row;
}

export function recover(bytes, dir, opts, progress=()=>{}) {
  const engine=checkEngine();
  const input=hash(bytes);
  const editsBytes=opts.edits ? readLimited(opts.edits, 16*1024*1024) : null;
  const edits=editsFor(editsBytes,input,engine.sha256);
  progress('parse');
  const {s,cp}=openProject(bytes,opts), p=s.project;
  progress('types');
  const library=enrich(s,opts);
  const groups=groupObjects(s,cp), outgoing=directCalls(s);
  const out=new Output(dir);
  const t=tables(out);
  const rows=[], objects=[];
  const totals={instructions:0,rawUnknownArguments:0,unknownArguments:0,findings:{},actions:{}};
  const ctx={s,t,edits,outgoing,cp,totals,probeBudget:{remaining:500000}};
  const originalFormErrors=[...s.forms.values()].reduce((n,f)=>n+f.errors.length,0);
  let counts;
  try {
    out.put('.gitignore','*\n');
    dependencyInventory(s,library,t);
    const vbp=projectLines(s,groups,cp);
    writeProject(out,t,'Project.vbp',vbp,vbp,cp);
    for (const g of groups) {
      const original=g.form;
      const raw=preamble(s,g);
      retryForm(s,g,cp,t);
      g.controls=controlsFor(g,library.classes);
      const candidate=original===g.form?raw:preamble(s,g);
      const review=repairForm(s,g,cp,candidate,t,preamble);
      if (candidate!==raw) t.changes('',g.file,1,1,'','form-retry',hash(raw.join('\r\n')),hash(review.join('\r\n')));
      g.proposals=new Map();
      const groupRows=[];
      const names=new Map();
      for (const f of g.funcs) names.set(f.name.toUpperCase(),(names.get(f.name.toUpperCase())||0)+1);
      objectInventory(s,g,t,out,opts.resources);
      for (const f of g.funcs) {
        groupRows.push(collectProcedure(ctx,g,f,raw,review,names.get(f.name.toUpperCase())>1));
      }
      const losses=writeProject(out,t,g.file,raw,review,cp);
      let scan=0;
      for (const row of groupRows) {
        while (scan<losses.length && losses[scan]<row.start) scan++;
        if (scan<losses.length && losses[scan]<=row.end) {
          row.issues.push('encoding-loss');
          t.issues(row.id,row.file,losses[scan],'','encoding-loss');
          inc(totals.findings,'encoding-loss');
        }
        t.procedures(row.id,row.file,row.start,row.end,row.name,row.kind,row.mode,row.instructions,
          row.blocks,row.issues.join('|'),row.unknown,row.hash);
        rows.push(row);
      }
      objects.push({file:g.file,kind:g.o.kind,index:g.o.index,count:groupRows.length,
        controls:g.o.controls.length,formErrors:g.form?.errors.length||0, encodingLosses:losses.length});
      writeViewer(out,g.file,review,groupRows,g.proposals);
      delete g.proposals;
      progress('export',rows.length,s.an.funcs.length);
    }
    totals.candidatesByRound=assignRounds(rows,t.rounds);
    need(edits.size===0,'EDIT','An edit referenced a missing procedure.');
    need(rows.length===s.an.funcs.length,'COVERAGE','Procedure inventory mismatch.');
  } finally { counts=out.finish(); }
  const report={
    schema:'vb6-recovery/run/1',version,engine,input,bytes:bytes.length,
    sample:opts.demo || null,codepage:cp,vb:p.vbVersion,mode:p.isPCode?'pcode':'native',
    lcid:p.lcid,project:'vb6-'+cp+'/Project.vbp',objects:p.objects.length,
    parserWarnings:p.warnings.length,forms:s.forms.size,
    partialControls: [...s.forms.values()].reduce((n,form)=>n+form.controls.filter(c=>c.partial).length,0),
    originalFormErrors,formErrors:objects.reduce((n,o)=>n+o.formErrors,0),
    procedures:rows.length, flagged:rows.filter(q=>q.issues.length).length,
    failed:totals.findings['decompile-failed']||0, tables:counts,...totals,
    libraries:library.libs,edits:editsBytes?hash(editsBytes):null,resources:opts.resources,
    executed:false, originalSourceCompared:false, compiled:false, behaviorTested:false,
  };
  out.put('run.json',json(report));
  out.put('inventory.json',json({objects,procedures:rows}));
  writeIndex(out,report,rows);
  return report;
}

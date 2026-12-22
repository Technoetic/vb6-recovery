import { hash, addr, oneLine, json, readLimited, Output, checkEngine, need, version, fault } from './files.mjs';
import { openProject, enrich, decodeName, repairForm, retryForm, controlsFor, changedNames, holdsChanged, storedName } from './engine.mjs';
import { tables, groupObjects, projectLines, preamble, writeProject, objectInventory, dependencyInventory } from './inventory.mjs';
import {assignRounds} from './rounds.mjs';
import {gapEvidence} from './gaps.mjs';
import {alternatives} from './alternatives.mjs';
import {splitFrames} from './frames.mjs';
import { handlerProof, inspect, transactions, sqlTransactions, receiverTypes, pathRows, directCalls, linkReceivers } from './flow.mjs';
import { decompile } from './decompile.mjs';
import { sharedDeclarations } from './pcode.mjs';
import { lostBranches } from './native-flow.mjs';
import { markComparisons, nativeModules } from './native-module.mjs';
import { provenEmpty } from './unwind.mjs';
import { applyPrototypes, declarationFor, incomplete, parameterNames } from './prototypes.mjs';
import { levelOf, needsReview } from './flags.mjs';
import { editsFor, findings, masked, restore, topics } from './review.mjs';
import { writeViewer, writeIndex } from './report.mjs';

const inc=(obj,k,count=1)=>{obj[k]=(obj[k]||0)+count;};
const indent = l => l.kind==='label'?'':'    '.repeat(Math.min(80,Math.max(0,l.indent||0)));
const maxLine = 65536;
// Property Get, Let and Set share one name by design.
const property = f => /^Property/.test(f.signature?.kind||'')?f.signature.kind:'';
// Only Property Get, Let and Set may share a name, each of them once.
const repeated = (kinds,f) => kinds.length>1 && (kinds.includes('') || kinds.indexOf(property(f))!==kinds.lastIndexOf(property(f)));

function mark(g,line,kind) {
  if (!g.marks.has(line)) g.marks.set(line,new Set());
  g.marks.get(line).add(kind);
}

// Without a type record the engine takes the types of a native header from the
// instructions. They cannot tell a Date from a Double, or one class from another.
export function inferredHeader(header) {
  const [,list,result]=header.match(/^[^(]*\((.*)\)( As .+)?$/)||[];
  if (!list && !result) return [];
  const open=/ As (?:Double|Object)\b/.test(header) || list && list.split(', ').some(p=>!/ As /.test(p));
  return [open?'incomplete-declaration':'inferred-declaration'];
}
// A comma of the declaration stands between two parameters, except in a default value.
export function parameterCount(header) {
  const code=masked(header);
  return /\(\s*[^\s)]/.test(code) ? code.split(',').length : 0;
}
function readProcedure(ctx, f) {
  const early=ctx.texts?.get(f);
  ctx.texts?.delete(f);
  try { return early ? early.error ? early : {doc:early.doc,flow:inspect(ctx.s,f)} : decompile(ctx,f); } catch (error) { return {error}; }
}
// A native procedure can use the variables of any module, so all of them are
// read before the first head is written. Their text stays; the instructions
// would fill the memory and are read again.
function readNative(ctx, groups) {
  const {s,cp}=ctx, modules=nativeModules(s,cp), compared=new Map();
  ctx.texts=new Map();
  for (const g of groups) for (const f of g.funcs) if (!s.pcode.has(f.va)) {
    const body=readProcedure({s,cp},f);
    if (!body.error) compared.set(f,modules.read(f,body));
    ctx.texts.set(f,body.error ? body : {doc:body.doc});
  }
  for (const [f,list] of compared) {
    const {doc}=ctx.texts.get(f);
    markComparisons(doc,modules.compare(f.obj),list);
    modules.markParts(f,doc);
  }
  return modules;
}
function collectProcedure(ctx, g, f, raw, review, duplicate, body) {
  const {s,t,edits,outgoing,cp,totals}=ctx;
  const key=addr(f.va);
  const current=edits.get(key);
  let doc,flow,failed=false;
  if (!body.error) ({doc,flow}=body);
  else {
    // A failure stays visible in both the ledger and the project.
    t.diagnostics('body',key,fault(body.error));
    failed=true;
    doc={header:'Private Sub Unreadable_'+key.slice(2)+'()',footer:'End Sub',lines:[
      {text:"' Reconstruction unavailable at "+key,indent:1,kind:'comment'}],errors:[]};
    flow={blocks:[],switches:[],parents:new Map(),count:0,gaps:[],byVA:new Map(),targets:new Set(),calls:new Map(),exits:0,isPCode:s.pcode.has(f.va)};
  }
  if (doc.errors.length && doc.lines.some(l=>/Decompilation failed:/i.test(l.text))) failed=true;
  need(doc.lines.every(l=>l.text.length<=maxLine),'LIMIT','Decompiled line exceeds limit.');
  flow.handlers=handlerProof(s,f,doc,flow);
  for (const row of flow.handlers?.rows||[]) t.handlers(key,...row);
  flow.frames=splitFrames(s,f,flow,doc);
  flow.controls=g.controls;
  flow.names=failed?new Map():parameterNames(f);
  const rec=restore(doc.lines,flow,current);
  const proposed=alternatives(s,f,flow,doc,rec.body);
  edits.delete(key);
  const header=oneLine(doc.header),footer=oneLine(doc.footer);
  const declared=failed?null:declarationFor(f);
  raw.push('',"' "+key,header);
  review.push('',"' "+key,declared?oneLine(declared.header):header);
  const start=review.length, rawStart=raw.length;
  const row={
    id:key, file:g.file, name:oneLine(decodeName(f.name,cp)), kind:f.kind,
    mode:flow.isPCode?'pcode':'native', start,rawStart, end:0,
    instructions:flow.count, blocks:flow.blocks.length, issues:[], unknown:0, edits:0,
    topics:[], parameters:parameterCount(review[start-1]), calls:(outgoing.get(f.va)||[]).length, tx:0,
  };
  row.alternatives=proposed.size;
  const issueSet=new Set();
  function flag(kind,line=start,va=key) {
    t.issues(key,g.file,line,va,kind);
    mark(g,line,kind);
    issueSet.add(kind);
    inc(totals.findings,kind);
  }
  if (failed) flag('decompile-failed');
  if (doc.errors.length) flag('decode-warning');
  for (const m of doc.errors) t.diagnostics('decoder',key,String(m).slice(0,500));
  if (duplicate) flag('duplicate-name');
  if ([f.name,f.ctl,review[start-1]].some(x=>holdsChanged(s,x))) flag('embedded-control');
  if (declared && (incomplete(f.signature) || f.signature.open?.length)) flag('incomplete-declaration');
  else if (declared && f.signature.basis==='frame') flag('inferred-declaration');
  else if (!declared && !failed && !flow.isPCode) for (const kind of inferredHeader(header)) flag(kind);
  if (rec.missingNumbers) flag('missing-line-number');
  if (f.attributionGuess) flag('owner-guess');
  if (g.o.index<0) flag('missing-owner');
  if (f.kind==='event' && /_Event\d+$/i.test(f.name)) flag('generated-event');
  t.signatures(key,f.argBytes,f.eventParams?.length,f.aliases?.length,!!f.attributionGuess);
  if (declared && declared.header!==header) {
    t.changes(key,g.file,rawStart,start,key,'declared-signature',hash(header),hash(oneLine(declared.header)));
    row.edits++;
  }
  const ranges=gapEvidence(key,s,flow,t,ctx.probeBudget);
  row.unmapped=ranges.unmapped;
  if (ranges.unmapped) flag('unmapped-range');
  if (ranges.cleanup) flag('cleanup-range');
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
  const tx=[], sql=[], types=receiverTypes(rec.body), seenTopics=new Set(), lineNos=[];
  let executable=0;
  const insert=(id,va)=>{
    for (const name of rec.inserts.get(id)||[]) {
      review.push(name+':');
      t.changes(key,g.file,'',review.length,addr(va),/^\d/.test(name)?'line-number':'insert-label','',hash(name+':'));
      row.edits++;
    }
  };
  for (const l of rec.body) {
    insert(l.id,l.va);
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
    const literals=[], code=masked(l.text,literals);
    if (!code.trim()) {
      for (const k of l.issues||[]) flag(k,line,va);
      continue;
    }
    if (l.kind!=='label' && l.kind!=='decl' && !/^\s*(?:Dim\b|Static\b|[A-Za-z_]\w*:\s*$)/i.test(code)) executable++;
    const {found,holes}=findings(code);
    row.unknown+=holes;
    for (const k of new Set([...found,...l.issues||[],...holdsChanged(s,code) ? ['embedded-control'] : []])) flag(k,line,va);
    for (const [topic,pattern] of topics) if (!seenTopics.has(topic) && pattern.test(code)) {
      seenTopics.add(topic); t.usage(key,line,va,topic);
    }
    if (/Trans\b|\.\s*Rollback\b/i.test(code)) {
      for (const e of transactions(code,types)) tx.push({...e,line,va:l.va});
    }
    if (literals.length) for (const e of sqlTransactions(code,literals)) sql.push({...e,line,va:l.va,block:flow.byVA.get(l.va)});
  }
  insert(rec.body.length);
  review.push(declared?oneLine(declared.footer):footer);
  raw.push(footer);
  // A Sub that turns out to be a Property ends with another line, too.
  if (review.at(-1)!==footer) {
    t.changes(key,g.file,raw.length,review.length,key,'declared-signature',hash(footer),hash(review.at(-1)));
    row.edits++;
  }
  row.end=review.length;
  row.rawEnd=raw.length;
  row.hash=hash(review.slice(start-1,row.end).join('\r\n'));
  row.rawHash=hash(raw.slice(rawStart-1,row.rawEnd).join('\r\n'));
  row.topics=[...seenTopics].sort();
  row.edits+=rec.changes.length;
  row.tx=tx.length+sql.length;
  if (!executable && !provenEmpty(flow,s.an)) flag('empty-body');
  for (const jump of failed?[]:lostBranches(flow,rec.body.map(l=>masked(l.text)))) {
    const id=rec.body.findLastIndex(l=>l.va && l.va<=jump);
    flag('lost-branch',lineNos[id],addr(jump));
  }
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
  for (const hit of [...tx,...sql]) {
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
  progress('parse');
  return recoverProject(openProject(bytes,opts),{engine,input:hash(bytes),size:bytes.length},dir,opts,progress);
}

export function recoverProject({s,cp}, {engine,input,size}, dir, opts, progress=()=>{}) {
  const editsBytes=opts.edits ? readLimited(opts.edits, 16*1024*1024) : null;
  const edits=editsFor(editsBytes,input,engine.sha256);
  const p=s.project;
  progress('types');
  const library=enrich(s,opts);
  const groups=groupObjects(s,cp), outgoing=directCalls(s);
  const prototypes=applyPrototypes(s,groups,cp);
  const out=new Output(dir);
  const t=tables(out);
  const rows=[], objects=[];
  const totals={instructions:0,rawUnknownArguments:0,unknownArguments:0,findings:{},actions:{}};
  const ctx={s,t,edits,outgoing,cp,totals,probeBudget:{remaining:500000}};
  const originalFormErrors=[...s.forms.values()].reduce((n,f)=>n+f.errors.length,0);
  let counts, doubtful=0;
  try {
    out.put('.gitignore','*\n');
    dependencyInventory(s,library,t);
    for (const row of prototypes) t.prototypes(...row);
    for (const m of p.warnings) t.diagnostics('parser','',String(m).slice(0,500));
    const vbp=projectLines(s,groups,cp);
    writeProject(out,t,'Project.vbp',vbp,vbp,cp);
    // The procedures of every object see the forms as they are written.
    for (const g of groups) {
      Object.assign(g,{original:g.form,raw:preamble(s,g)});
      retryForm(s,g,cp,t);
      g.controls=controlsFor(g,library.classes);
    }
    const modules=p.isPCode ? null : readNative(ctx,groups);
    for (const g of groups) {
      const {original,raw}=g;
      const candidate=original===g.form?raw:preamble(s,g);
      const review=repairForm(s,g,cp,candidate,t,preamble);
      if (candidate!==raw) t.changes('',g.file,1,1,'','form-retry',hash(raw.join('\r\n')),hash(review.join('\r\n')));
      for (const m of g.form?.errors||[]) t.diagnostics('form',g.file,String(m).slice(0,500));
      g.proposals=new Map();
      g.marks=new Map();
      const groupRows=[];
      const names=new Map();
      for (const f of g.funcs) names.set(f.name.toUpperCase(),[...names.get(f.name.toUpperCase())||[],property(f)]);
      objectInventory(s,g,t,out,opts.resources);
      // The procedures tell which variables the object has, so P-Code is read
      // before the declarations are written. One object is kept at a time.
      const bodies=new Map();
      for (const f of g.funcs) if (s.pcode.has(f.va)) bodies.set(f,readProcedure(ctx,f));
      const note=(line,k)=>{
        if (levelOf(k)>1) doubtful++;
        t.issues('',g.file,line,'',k);
        mark(g,line,k);
        inc(totals.findings,k);
      };
      // The name of the object, when the file has another one.
      const renamed=storedName(g.o)!==g.o.name ? 'embedded-control' : g.o.name && g.name!==g.o.name ? 'duplicate-name' : '';
      if (renamed) note(review.findIndex(l=>l.startsWith('Attribute VB_Name'))+1,renamed);
      // The comment says what the file does not record.
      const head=modules ? modules.head(g.o.index) : sharedDeclarations(s,g.o.index,cp).map(text=>({text,kind:text.includes(" ' ")?'inferred-declaration':''}));
      for (const {text,kind} of head) {
        raw.push(oneLine(text));
        review.push(oneLine(text));
        for (const k of [kind,holdsChanged(s,text) && 'embedded-control'].filter(Boolean)) note(review.length,k);
      }
      for (const f of g.funcs) {
        const body=bodies.get(f)||readProcedure(ctx,f);
        bodies.delete(f);
        groupRows.push(collectProcedure(ctx,g,f,raw,review,repeated(names.get(f.name.toUpperCase()),f),body));
      }
      const losses=writeProject(out,t,g.file,raw,review,cp);
      let scan=0;
      for (const row of groupRows) {
        while (scan<losses.length && losses[scan]<row.start) scan++;
        if (scan<losses.length && losses[scan]<=row.end) {
          row.issues.push('encoding-loss');
          t.issues(row.id,row.file,losses[scan],'','encoding-loss');
          mark(g,losses[scan],'encoding-loss');
          inc(totals.findings,'encoding-loss');
        }
        t.procedures(row.id,row.file,row.start,row.end,row.name,row.kind,row.mode,row.instructions,
          row.blocks,row.issues.join('|'),row.unknown,row.hash);
        rows.push(row);
      }
      objects.push({file:g.file,kind:g.o.kind,index:g.o.index,count:groupRows.length,
        controls:g.o.controls.length,formErrors:g.form?.errors.length||0, encodingLosses:losses.length});
      writeViewer(out,g.file,review,groupRows,g.proposals,g.marks,cp==='cp949');
      delete g.proposals;
      delete g.marks;
      delete g.raw;
      progress('export',rows.length,s.an.funcs.length);
    }
    // The reader finds the stored name here, because the source cannot show it.
    for (const [stored,name] of changedNames(s)) t.diagnostics('name','',(name+' stands for a name that VB does not allow: '+oneLine(stored)).slice(0,500));
    totals.candidatesByRound=assignRounds(rows,t.rounds);
    need(edits.size===0,'EDIT','An edit referenced a missing procedure.');
    need(rows.length===s.an.funcs.length,'COVERAGE','Procedure inventory mismatch.');
  } finally { counts=out.finish(); }
  const report={
    schema:'vb6-recovery/run/1',version,engine,input,bytes:size,
    sample:opts.demo || null,codepage:cp,vb:p.vbVersion,mode:p.isPCode?'pcode':'native',
    lcid:p.lcid,project:'vb6-'+cp+'/Project.vbp',objects:p.objects.length,
    parserWarnings:p.warnings.length,forms:s.forms.size,
    partialControls: [...s.forms.values()].reduce((n,form)=>n+form.controls.filter(c=>c.partial).length,0),
    originalFormErrors,formErrors:objects.reduce((n,o)=>n+o.formErrors,0),
    procedures:rows.length, flagged:rows.filter(q=>needsReview(q.issues)).length,
    noted:rows.filter(q=>q.issues.length && !needsReview(q.issues)).length,flaggedDeclarations:doubtful,
    flagLevels:Object.fromEntries(Object.keys(totals.findings).sort().map(k=>[k,levelOf(k)])),
    failed:totals.findings['decompile-failed']||0, tables:counts,...totals,
    libraries:library.libs,edits:editsBytes?hash(editsBytes):null,resources:opts.resources,
    executed:false, originalSourceCompared:false, compiled:false, behaviorTested:false,
    // The ZIP cannot be listed in itself, so this says that there is one.
    ...(opts.zip && {zip:true}),
  };
  out.put('run.json',json(report));
  out.put('inventory.json',json({objects,procedures:rows}));
  writeIndex(out,report,rows);
  // For seal. Not enumerable, because it is no part of the report.
  return Object.defineProperty(report,'sums',{value:out.sums});
}

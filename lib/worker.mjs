import { parentPort, workerData } from 'node:worker_threads';
import { checkEngine, fault, fileProblem, Problem, readLimited } from './files.mjs';
import { recover } from './recover.mjs';
import { example } from './example.mjs';
import { openProject } from './engine.mjs';
import { compare, seal, verify } from './verify.mjs';

let phase='start';
function run(opts,stage) {
  phase=opts.action;
  if (opts.action==='doctor') {
    const engine=checkEngine();
    const passed=['native','pcode'].every(kind=>{
      const {s}=openProject(example(kind));
      const f=s.an.funcs[0];
      return s.an.funcs.length>0 && s.decompile(f.va).header && s.project.isPCode===(kind==='pcode');
    });
    if (!passed) throw new Problem('ENGINE','Parser self-test failed.');
    return {ok:true,engine:engine.tag,node:process.version,native:true,pcode:true};
  }
  if (opts.action==='compare') return compare(...opts.inputs);
  if (opts.action==='verify') {
    const data=verify(opts.inputs[0]);
    return {ok:true,files:data.files,zip:data.zip,procedures:data.report.procedures,failed:data.report.failed};
  }
  phase='read';
  const bytes=opts.demo ? example(opts.demo) : readLimited(opts.inputs[0]);
  let previous='';
  const step=(stage,n,total)=>{
    phase=stage;
    const pct=total ? Math.floor(n*10/total)*10 : undefined;
    if (stage+pct===previous) return;
    previous=stage+pct;
    parentPort.postMessage({step:stage,pct});
  };
  const r=recover(bytes,stage,opts,step);
  step('checksums');
  seal(stage,opts.zip,r.sums);
  step('verify');
  const checked=verify(stage);
  return {
    ok:true,mode:r.mode,codepage:r.codepage,objects:r.objects,procedures:r.procedures,
    alternatives:r.tables.alternatives,rawUnknownArguments:r.rawUnknownArguments,
    flagged:r.flagged,noted:r.noted,flaggedDeclarations:r.flaggedDeclarations,failed:r.failed,unknownArguments:r.unknownArguments,
    encodingLosses:r.tables.encoding,transactions:r.tables.transactions,
    begins:r.tables.paths,files:checked.files,zip:checked.zip,verified:checked.ok,
    formErrors:r.formErrors,parserWarnings:r.parserWarnings,partialControls:r.partialControls,
    typeLibraries:r.libraries.filter(l=>l.status==='parsed').length,
    project:r.project,executed:false,compiled:false,originalSourceCompared:false,behaviorTested:false,
  };
}
try {
  const value=run(workerData.opts,workerData.stage);
  parentPort.postMessage({value});
} catch (err) {
  const known=err instanceof Problem ? err : fileProblem(err);
  parentPort.postMessage({error:{
    code:known?.code ?? 'ANALYSIS',
    message:known?.message ?? 'Could not parse or verify the input: '+fault(err)+' in phase "'+phase
      +'". Check its format and matching type libraries.',
    stack:workerData.opts.debug ? String(err?.stack) : undefined,
  }});
}

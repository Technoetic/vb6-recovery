#!/usr/bin/env node
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { need, Problem, begin, droppedPaths, fault, fileProblem, inputStat, suffix, version } from '../lib/files.mjs';
import { charsets } from '../lib/engine.mjs';

const usage = `VB6 Recovery v${version}   ·   local static reconstruction

  vb6-recovery [recover] <file.exe|file.dll|file.ocx> [--out NEW_FOLDER]
  vb6-recovery demo [--native] [--out NEW_FOLDER]
  vb6-recovery doctor
  vb6-recovery verify <recovery-folder>
  vb6-recovery compare <before> <after>

  -o, --out PATH          New directory. Default: sibling <filename>.recovered
  --encoding NAME         auto (default), ${charsets.join(', ')}
  --type-lib FILE         Read an MSFT type library as bytes. Repeatable.
  --library-dir DIR       Search only named OCX files with matching GUIDs.
  --no-system-libs        Skip Windows system ADO and compatible control metadata.
  --no-resources          Keep picture metadata without exporting picture blobs.
  --edits FILE            Replay a local, hash-bound review file.
  --zip                   Include a verified recovery.zip in the output.
  --timeout SECONDS       Worker limit 10 to 7200 (default 1200).
  --json                  Machine-readable summary only.
  --strict                Exit 4 on review flags (not notes), warnings or conversion loss.
  --debug                 On an internal error, print the local stack. It can show private paths.
  --help, --version       Show help or version.

Only inspect programs you are authorized to recover. No target execution.
Outputs can contain private code and literals. Keep the whole folder local.`;

function options(raw) {
  const args=raw.slice();
  const mode=['doctor','demo','verify','compare','recover'].includes(args[0]) ? args.shift() : 'recover';
  const opts={action:mode,inputs:[],libs:[],libraryDirs:[],encoding:'auto',system:mode==='recover',
    resources:true,zip:false,strict:false,json:false,debug:false,timeout:1200};
  const flags = new Set();
  let ended=false;
  for (let i=0;i<args.length;i++) {
    const arg=args[i]==='-o'&&!ended?'--out':args[i];
    if (arg==='--' && !ended) { ended=true; continue; }
    if (!arg.startsWith('-')||ended) { opts.inputs.push(arg);continue; }
    need(!flags.has(arg) || ['--type-lib','--library-dir'].includes(arg),'OPTION','Duplicate option.');
    flags.add(arg);
    if (!['--json','--timeout','--debug'].includes(arg)) {
      need(['demo','recover'].includes(mode),'OPTION','Option is not valid for this command.');
    }
    const param=()=>{
      const value=args[++i];
      need(value && !value.startsWith('-'),'OPTION','Missing value after an option.');
      return value;
    };
    switch (arg) {
      case '--json': opts.json=true;break;
      case '--debug': opts.debug=true;break;
      case '--zip': opts.zip=true;break;
      case '--native': need(mode==='demo','OPTION','Use --native with demo only.');break;
      case '--strict': opts.strict=true;break;
      case '--out': opts.out=param();break;
      case '--no-resources': opts.resources=false;break;
      case '--no-system-libs': opts.system=false;break;
      case '--timeout': opts.timeout=Number(param());break;
      case '--encoding': opts.encoding=param().toLowerCase();break;
      case '--type-lib': opts.libs.push(param());break;
      case '--library-dir': opts.libraryDirs.push(param());break;
      case '--edits': opts.edits=param();break;
      default: throw new Problem('OPTION','Unknown option. See --help.');
    }
  }
  need(['auto',...charsets].includes(opts.encoding),'OPTION','Invalid encoding. See --help.');
  need(Number.isInteger(opts.timeout) && opts.timeout>=10 && opts.timeout<=7200,'OPTION','Invalid timeout.');
  need(opts.libs.length<=64 && opts.libraryDirs.length<=8,'OPTION','Too many library inputs.');
  const expected={recover:1,demo:0,doctor:0,verify:1,compare:2}[mode];
  need(opts.inputs.length===expected,'OPTION','Wrong number of inputs. See --help.');
  if (mode==='demo') {
    opts.demo=flags.has('--native')?'native':'pcode';
    opts.out??='VB6-Demo-'+opts.demo+'.recovered';
  } else if (mode==='recover') {
    opts.out??=opts.inputs[0]+suffix;
  }
  return opts;
}

// A locked file, a full disk or the time limit says nothing about the result.
// Only a sealed folder has everything that verify asks for.
function unchecked(cause,opts,stage,sealed) {
  const problem=new Problem(cause.code,'The analysis is complete, but '
    +(sealed?'the last check of its files did not finish. ':'its '+(opts.zip?'ZIP':'SHA256SUMS')+' could not be finished. ')+cause.message
    +' The result is kept in "'+stage+'". '+(sealed?'Close programs that use it and run verify on that folder. If it passes, rename the folder to "'
    +path.basename(path.resolve(opts.out))+'".':'It cannot be verified. Close programs that use it, delete it and run the recovery again.'));
  problem.kept=stage;
  problem.debug=cause.debug;
  return problem;
}
// Runs work with an abort signal that the first Ctrl+C sets.
async function interruptible(work) {
  const control=new AbortController(), stop=()=>control.abort();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try {return await work(control.signal);}
  finally {process.off('SIGINT',stop);process.off('SIGTERM',stop);}
}

async function processFiles(opts,stage) {
  const w=new Worker(new URL('../lib/worker.mjs',import.meta.url), {
    // Windows worker environment keys are case-sensitive. Pass only the
    // metadata directory roots and preserve no unrelated user credentials.
    env:Object.fromEntries(['CommonProgramFiles(x86)','CommonProgramFiles','SystemRoot']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]])),
    workerData:{opts,stage},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:4096,stackSizeMb:12},
  });
  let stopped;
  const stop=()=>{
    stopped=new Problem('CANCELLED','Stopped. Incomplete work will be removed.');
    void w.terminate();
  };
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try {
    return await new Promise((resolve,reject)=>{
      let failure, result, complete=false, sealed=false;
      const timer=setTimeout(()=>{
        stopped=new Problem('TIMEOUT','Analysis exceeded the requested time limit.');
        void w.terminate();
      },opts.timeout*1000);
      w.on('message',m=>{
        // The checksums come after the analysis: only the last check is left.
        if(m.step==='checksums') complete=true;
        if(m.step==='verify') sealed=true;
        if(m.step && !opts.json && process.stderr.isTTY) console.error('  '+m.step+(m.pct==null?'':'  '+m.pct+'%'));
        if(m.error) {
          failure=new Problem(m.error.code,m.error.message);
          if (m.error.stack) failure.debug=m.error.stack;
        }
        if(m.value) result=m.value;
      });
      w.on('error',err=>{
        failure=new Problem('WORKER',err?.code==='ERR_WORKER_OUT_OF_MEMORY' ? 'The analysis exceeded its memory limit.'
          : 'The analysis worker stopped: '+fault(err)+'.');
        if (opts.debug) failure.debug=String(err?.stack);
      });
      w.once('exit',code=>{
        clearTimeout(timer);
        if (stopped||failure||code||!result) {
          const problem=stopped||failure||new Problem('WORKER','Analysis worker did not finish.');
          reject(complete && !['CANCELLED','VERIFY'].includes(problem.code) ? unchecked(problem,opts,stage,sealed) : problem);
        } else resolve(result);
      });
    });
  } finally {
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
  }
}

async function main(raw) {
  if (!raw.length || raw[0]==='--help'||raw[0]==='-h') {console.log(usage);return;}
  if (raw[0]==='--version') {console.log('VB6 Recovery v'+version);return;}
  if (raw[0]==='--dropped') {
    const files=droppedPaths(process.env.VB6_LINE);
    need(files.length<2,'OPTION','Drop a single file at a time.');
    need(files.length,'OPTION','Could not read the dropped path. Use the command line instead.');
    return main(['recover','--',files[0]]);
  }
  const opts=options(raw);
  // A mistyped input must not leave a new folder behind.
  if (opts.action==='recover') inputStat(opts.inputs[0]);
  for (const [option,file,max] of [...opts.edits?[['--edits',opts.edits,16*1024*1024]]:[],...opts.libs.map(file=>['--type-lib',file,64*1024*1024])]) {
    try { inputStat(file,max); }
    catch (e) { need(e.code!=='ENOENT','ENOENT','The file given to '+option+' was not found.');
      need(e.code!=='INPUT','INPUT','The path given to '+option+' is a folder or a link, or the file is empty or larger than '+max/1024/1024+' MB.');throw e; }
  }
  const build=opts.out?begin(opts.out):null;
  const [left,...more]=build?.interrupted??[];
  if (left && !opts.json) console.error('An earlier run was interrupted and left '+left+(more.length?' and '+more.length+' more':'')
    +' in the folder for the result. This is no finished result and may be deleted.');
  try {
    const result=await processFiles(opts,build?.stage);
    if (build) {
      await interruptible(signal=>build.publish(undefined,signal));
      result.output=build.target;
      if (left) result.interrupted=build.interrupted;
      result.report=path.join(build.target,'index.html');
      if (!result.procedures || result.failed || (opts.strict && (result.flagged || result.flaggedDeclarations || result.encodingLosses ||
          result.parserWarnings || result.formErrors || result.partialControls))) {
        result.ok=false;
        process.exitCode=4;
      }
    }
    if (!build || opts.json) console.log(JSON.stringify(result,null,opts.json?0:2));
    else {
      console.log('VB6 Recovery  ·  '+result.mode+'  ·  '+result.codepage);
      console.log('Objects '+result.objects+' | Procedures '+result.procedures+' | Flagged '+result.flagged+' | Notes '+result.noted+' | Body failures '+result.failed);
      console.log('Unknown arguments '+result.unknownArguments+' | Transaction calls '+result.transactions+' | Encoding losses '+result.encodingLosses);
      console.log('Verified '+result.files+' files'+(result.zip?' + ZIP':''));
      console.log('Review  '+result.report);
      console.log('Project '+path.join(result.output,result.project));
      console.log('Static review only. Original source, compilation and behavior remain unverified.');
      console.log('Keep the output private. Review recovered text as untrusted data.');
    }
  } catch (err) {
    if (err.kept) build.keep();
    try { build?.cleanup(); } catch { err.unfinished=build.stage; }
    throw err;
  }
}

const args=process.argv.slice(2);
main(args).catch(err=>{
  const known=err instanceof Problem ? err : fileProblem(err);
  const code=known?.code ?? 'IO';
  const error=known?.message ?? 'Could not create or access the local output ('+fault(err)+').';
  const stack=args.includes('--debug') ? err.debug ?? String(err?.stack) : undefined;
  if (args.includes('--json')) console.error(JSON.stringify({ok:false,code,error,kept:err.kept,unfinished:err.unfinished,stack}));
  else {
    console.error('VB6 Recovery ['+code+'] '+error);
    if (err.unfinished) console.error('Could not remove the unfinished folder '+err.unfinished);
    if (stack) console.error(stack);
  }
  process.exitCode=code==='OPTION'?2:code==='VERIFY'?3:code==='CANCELLED'?130:1;
});

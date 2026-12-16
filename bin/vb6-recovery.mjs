#!/usr/bin/env node
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { need, Problem, begin, version } from '../lib/files.mjs';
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
  --strict                Exit 4 on review flags, warnings or conversion loss.
  --help, --version       Show help or version.

Only inspect programs you are authorized to recover. No target execution.
Outputs can contain private code and literals. Keep the whole folder local.`;

function options(raw) {
  const args=raw.slice();
  const mode=['doctor','demo','verify','compare','recover'].includes(args[0]) ? args.shift() : 'recover';
  const opts={action:mode,inputs:[],libs:[],libraryDirs:[],encoding:'auto',system:mode==='recover',
    resources:true,zip:false,strict:false,json:false,timeout:1200};
  const flags = new Set();
  let ended=false;
  for (let i=0;i<args.length;i++) {
    const arg=args[i]==='-o'&&!ended?'--out':args[i];
    if (arg==='--' && !ended) { ended=true; continue; }
    if (!arg.startsWith('-')||ended) { opts.inputs.push(arg);continue; }
    need(!flags.has(arg) || ['--type-lib','--library-dir'].includes(arg),'OPTION','Duplicate option.');
    flags.add(arg);
    if (!['--json','--timeout'].includes(arg)) {
      need(['demo','recover'].includes(mode),'OPTION','Option is not valid for this command.');
    }
    const param=()=>{
      const value=args[++i];
      need(value && !value.startsWith('-'),'OPTION','Missing value after an option.');
      return value;
    };
    switch (arg) {
      case '--json': opts.json=true;break;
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
    opts.out??=opts.inputs[0]+'.recovered';
  }
  return opts;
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
      let failure, result;
      const timer=setTimeout(()=>{
        stopped=new Problem('TIMEOUT','Analysis exceeded the requested time limit.');
        void w.terminate();
      },opts.timeout*1000);
      w.on('message',m=>{
        if(m.step && !opts.json && process.stderr.isTTY) console.error('  '+m.step+(m.pct==null?'':'  '+m.pct+'%'));
        if(m.error) failure=new Problem(m.error.code,m.error.message);
        if(m.value) result=m.value;
      });
      w.on('error',()=>{failure=new Problem('WORKER','Analysis worker failed or exceeded its memory limit.');});
      w.once('exit',code=>{
        clearTimeout(timer);
        if (stopped||failure||code||!result) reject(stopped||failure||new Problem('WORKER','Analysis worker did not finish.'));
        else resolve(result);
      });
    });
  } finally {
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
  }
}

async function main(raw) {
  if (!raw.length || raw[0]==='--help'||raw[0]==='-h') {console.log(usage);return;}
  if (raw[0]==='--version') {console.log('VB6 Recovery v'+version);return;}
  const opts=options(raw);
  const build=opts.out?begin(opts.out):null;
  try {
    const result=await processFiles(opts,build?.stage);
    if (build) {
      build.publish();
      result.output=build.target;
      result.report=path.join(build.target,'index.html');
      if (!result.procedures || result.failed || (opts.strict && (result.flagged || result.encodingLosses ||
          result.parserWarnings || result.formErrors || result.partialControls))) {
        result.ok=false;
        process.exitCode=4;
      }
    }
    if (!build || opts.json) console.log(JSON.stringify(result,null,opts.json?0:2));
    else {
      console.log('VB6 Recovery  ·  '+result.mode+'  ·  '+result.codepage);
      console.log('Objects '+result.objects+' | Procedures '+result.procedures+' | Flagged '+result.flagged+' | Body failures '+result.failed);
      console.log('Unknown arguments '+result.unknownArguments+' | Transaction calls '+result.transactions+' | Encoding losses '+result.encodingLosses);
      console.log('Verified '+result.files+' files'+(result.zip?' + ZIP':''));
      console.log('Review  '+result.report);
      console.log('Project '+path.join(result.output,result.project));
      console.log('Static review only. Original source, compilation and behavior remain unverified.');
      console.log('Keep the output private. Review recovered text as untrusted data.');
    }
  } finally {build?.cleanup();}
}

const args=process.argv.slice(2);
main(args).catch(err=>{
  const code=err instanceof Problem?err.code:(['EACCES','EEXIST','ENOSPC','EPERM','ENOENT'].includes(err.code)?err.code:'IO');
  const error=err instanceof Problem?err.message:'Could not create or access the local output.';
  if (args.includes('--json')) console.error(JSON.stringify({ok:false,code,error}));
  else console.error('VB6 Recovery ['+code+'] '+error);
  process.exitCode=code==='OPTION'?2:code==='VERIFY'?3:code==='CANCELLED'?130:1;
});

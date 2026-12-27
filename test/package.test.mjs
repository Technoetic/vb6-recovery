import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {root,version} from '../lib/files.mjs';
import {distribution,paths} from '../scripts/files.mjs';
import {accuracyTable,counts as drawn,outdated} from '../scripts/figures.mjs';
import {countProblems,importProblems,listProblems,tokens,versionProblems} from './support/package-rules.mjs';

const files=new Set(['lib/a.mjs','lib/b.mjs','vendor/core.cjs','bin/run.mjs']);
const problems=source=>importProblems('lib/a.mjs',source,files).map(p=>p.replace('lib/a.mjs: ',''));

test('the modules in use are accepted in every form the package needs',()=>{
  for (const line of [
    "import fs from 'node:fs';","import {join} from \"node:path\";","import * as c from 'node:crypto';","import './b.mjs';",
    "import {\n  x,\n  y,\n} from './b.mjs';","export {x} from './b.mjs';","export * from '../lib/b.mjs';","const m=await import('./b.mjs');",
    "import {createRequire} from 'node:module';\nconst c=createRequire(import.meta.url)('../vendor/core.cjs');",
    "import {Worker} from 'node:worker_threads';\nnew Worker(new URL('./b.mjs',import.meta.url));",
  ]) assert.deepEqual(problems(line),[],line);
});

test('any other module is refused, with or without the prefix and however it is loaded',()=>{
  for (const name of ['node:child_process','child_process','node:http','https','node:net','node:os','fs','node:fs/promises',
    'esbuild','file:///c:/x.mjs','data:text/javascript,1','https://example.com/x.mjs','/etc/x.mjs']) {
    for (const line of ["import '"+name+"';","import x from '"+name+"';","import{x}from\""+name+"\"","export {x} from '"+name+"';",
      "export * from '"+name+"'","await import('"+name+"')","await import(`"+name+"`)","require('"+name+"')","x=require ( '"+name+"' )",
      "import {createRequire} from 'node:module';createRequire(import.meta.url)('"+name+"')"]) {
      assert.deepEqual(problems(line),['import of '+name],line);
    }
  }
  assert.deepEqual(problems("import './c.mjs';"),['import of a file outside the package: ./c.mjs']);
  assert.deepEqual(problems("import '../../b.mjs';"),['import of a file outside the package: ../../b.mjs']);
  assert.deepEqual(problems("import '\\x6eode:net'"),['import of node:net']);
  assert.deepEqual(problems("import/* quiet */'node:net'"),['import of node:net']);
});

test('a name that cannot be read is refused as well',()=>{
  for (const line of ["import('node:'+x)","import(x)","import(`node:${x}`)","require(x)","require('a'+'b')","const r=require;",
    "import {createRequire} from 'node:module';const r=createRequire(import.meta.url);r('child_process')",
    "import {createRequire} from 'node:module';createRequire('/')('../vendor/core.cjs')",
    "import {createRequire as r} from 'node:module';","import * as m from 'node:module';","import m from 'node:module';",
    "export * from 'node:module';","process.getBuiltinModule('child_process')","process['binding']('spawn_sync')",
    "process.binding('spawn_sync')","fetch('x')","globalThis.fetch","new Function('x')","eval('1')","new WebSocket('ws://x')"]) {
    assert.notDeepEqual(problems(line),[],line);
  }
});

test('words in comments, messages and patterns are not code',()=>{
  for (const line of ["// import 'node:net'","/* require('child_process') */","const s=\"import 'node:net'\";","const s='it\\'s import(\"x\")';",
    "const r=/import 'node:net'/;","const r=/['\"]/;// require('x')","const s=`from 'node:net' ${1+1} require('x')`;",
    "const q=a/b;const t='from';","x=y.map(z=>/'/.test(z));","x.require('y');"]) {
    assert.deepEqual(problems(line),[],line);
  }
  assert.deepEqual(problems("const a=`${await import('node:net')}`;"),['import of node:net']);
  assert.deepEqual(problems("const r=/'/;import('node:net')"),['import of node:net']);
  assert.deepEqual(problems("const a=1/2;const b='/';import('node:net')"),['import of node:net']);
  assert.equal(tokens("a='b'/*c*/+1").code.replace(/\u0001\d+\u0002/g,'#'),'a=# +1');
});

test('the file list is compared by name',()=>{
  const listed=['lib/a.mjs','lib/b.mjs','vendor/x.txt','README.md'];
  assert.deepEqual(listProblems('lib',['lib/a.mjs','lib/b.mjs'],listed),[]);
  assert.deepEqual(listProblems('lib',['lib/a.mjs','lib/c.mjs'],listed),['Not in scripts/files.mjs: lib/c.mjs','Listed but missing: lib/b.mjs']);
});

test('a number in a document has to match the code',()=>{
  const counts={tables:34,passes:28,flags:25};
  const check=text=>countProblems('README.md',text,counts).problems;
  assert.deepEqual(check('<!-- count:tables -->34<!-- /count --> tables, <!--count:passes-->28<!--/count--> passes, 99 more'),[]);
  assert.deepEqual(countProblems('x','<!-- count:flags -->25<!-- /count -->',counts).keys,['flags']);
  assert.deepEqual(check('<!-- count:tables -->33<!-- /count -->'),['README.md: tables is 34, the text says "33"']);
  assert.deepEqual(check('<!-- count:tables -->340<!-- /count -->').length,1);
  assert.deepEqual(check('<!-- count:rows -->3<!-- /count -->'),['README.md: unknown count "rows"']);
  assert.deepEqual(check('<!-- count:toString -->3<!-- /count -->').length,1);
  assert.deepEqual(check('<!-- count:tables -->34'),['README.md: a count mark is not closed']);
});

test('every install command, download and source link names the released version',()=>{
  const check=text=>versionProblems('README.md',text,'1.2.3').length;
  const at='https://github.com/Technoetic/vb6-recovery/';
  const good=['codex plugin marketplace add Technoetic/vb6-recovery@v1.2.3\n','Install Technoetic/vb6-recovery@v1.2.3.',
    '('+at+'releases/tag/v1.2.3)','('+at+'releases/download/v1.2.3/vb6-recovery-v1.2.3-win-x64.zip)','('+at+'blob/v1.2.3/test/corpus/README.md)',
    '('+at+'tree/v1.2.3/scripts)','`vb6-recovery-v1.2.3.zip`','alt="Release v1.2.3"','('+at+'actions/workflows/verify.yml)',
    'https://github.com/Technoetic/vb6-recovery','(https://github.com/other/tree/v9.9.9)'];
  for (const line of good) assert.equal(check(line),0,line);
  for (const line of good.slice(0,8)) {
    assert.ok(check(line.replaceAll('1.2.3','1.2.2'))>0,line);
    assert.ok(check(line.replaceAll('1.2.3','1.2.30'))>0,line);
  }
  assert.equal(check('('+at+'releases/download/v1.2.3/vb6-recovery-v1.2.2.zip)'),1);
  assert.equal(check('('+at+'blob/main/README.md)'),1);
  assert.equal(check('claude plugin marketplace add Technoetic/vb6-recovery\n'),1);
});

test('the table shows variable types only when they were measured, with what carries no flag',()=>{
  const part=(signatures,variables)=>({statements:1000,exact:900,flagged:60,silent:40,extra:5,extraSilent:2,signatures,variables});
  const old={version:'0.1.0',pcode:part({exact:6,total:9}),native:part({exact:1,total:2})};
  const rows=(lang,runs)=>accuracyTable(lang,{runs}).split('\n').filter(l=>l.startsWith('|')).map(l=>l.split('|').slice(1,-1).map(c=>c.trim()));
  const plain=rows('en',[old]);
  assert.deepEqual([plain[0].length,plain[0].at(-1),plain[2].at(-1)],[8,'Procedure declarations equal','6 / 9']);
  assert.match(accuracyTable('en',{runs:[old]}),/\n\nDeclarations of variables .* does not say whether the types of variables are right\. The native figures come from 3 of the 30 programs, the P-Code figures from 27\.$/);
  const now={version:'0.2.0',pcode:part({exact:8,total:9,silentDifferent:1},{exact:1200,different:7,unknown:3,silentDifferent:4}),native:part({exact:2,total:2,silentDifferent:0},{exact:5,different:0,unknown:1,silentDifferent:0})};
  const en=rows('en',[old,now]), ko=rows('ko',[old,now]);
  assert.deepEqual(en.map(r=>r.length),en.map(()=>9));
  assert.deepEqual([en[0].at(-1),ko[0].at(-1)],['Variable types equal','변수 형식 일치']);
  assert.deepEqual(en.slice(2).map(r=>r.slice(-2)),[['6 / 9','-'],['8 / 9 (1 differ without a flag)','1,200 / 1,210 (4 differ without a flag)'],['1 / 2','-'],['2 / 2 (0 differ without a flag)','5 / 6 (0 differ without a flag)']]);
  assert.deepEqual(ko[3].slice(-2),['8 / 9 (표식 없이 다름 1)','1,200 / 1,210 (표식 없이 다름 4)']);
  const counted=variables=>rows('en',[{...now,pcode:part({exact:8,total:9},variables)}])[2].at(-1);
  assert.equal(counted({exact:415,flagged:42,silent:2,total:459,absent:23}),'415 / 459 (2 differ without a flag)');
  assert.throws(()=>counted({exact:415}),/without a total/);
  assert.match(accuracyTable('ko',{runs:[now]}),/변수의 형식만 마지막 열에서 따로 대조했습니다\./);
});

test('a share too small for one decimal is not shown as zero',()=>{
  const part=silent=>({statements:10000,exact:9990,flagged:10-silent,silent,extra:0,extraSilent:0,signatures:{exact:1,total:1}});
  const silent=lang=>accuracyTable(lang,{runs:[{version:'0.2.0',pcode:part(1),native:part(0)}]}).split('\n').slice(2,4).map(l=>l.split('|')[6].trim());
  for (const lang of ['ko','en']) assert.deepEqual(silent(lang),['1 (<0.1%)','0 (0.0%)']);
});

test('a release has Windows line ends in the launcher and nowhere else',()=>{
  for (const [file,bytes] of distribution()) {
    if (file.endsWith('.png')) continue;
    const text=bytes.toString('utf8'), ends=text.match(/\r?\n/g)||[];
    assert.ok(ends.every(e=>e===(file==='Recover.cmd'?'\r\n':'\n')) && ends.length>0,file);
  }
});

test('only the command is a program in the ZIP of a release',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-release-')), out=path.join(dir,'new');
  try {
    const r=spawnSync(process.execPath,[path.join(root,'scripts','release.mjs'),'--out',out],{encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(r.status,0,r.stderr);
    const base='vb6-recovery-v'+version, zip=fs.readFileSync(path.join(out,base+'.zip')), modes=new Map();
    // The list of files at the end of the ZIP keeps the Unix mode in the upper half of a field.
    const end=zip.lastIndexOf('PK\x05\x06','latin1');
    for (let at=zip.readUInt32LE(end+16),n=zip.readUInt16LE(end+10);n--;) {
      const size=zip.readUInt16LE(at+28);
      assert.equal(zip.readUInt32LE(at),0x02014b50);
      assert.equal(zip[at+5],3,'made on Unix');
      modes.set(zip.toString('utf8',at+46,at+46+size),(zip.readUInt32LE(at+38)>>>16).toString(8));
      at+=46+size+zip.readUInt16LE(at+30)+zip.readUInt16LE(at+32);
    }
    assert.equal(modes.size,distribution().size);
    assert.deepEqual([...modes].filter(([,mode])=>mode!=='100644'),[[base+'/bin/vb6-recovery.mjs','100755']]);
  } finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
});

test('a generated file that was changed by hand is named',()=>{
  const now=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
  const after=(file,edit)=>outdated(name=>{ const text=now(name); if (name!==file) return text; const next=edit(text); assert.notEqual(next,text); return next; });
  assert.deepEqual(outdated(now),[]);
  assert.deepEqual(after('docs/english.md',t=>t.replace('count:silent -->'+drawn.silent,'count:silent -->'+(drawn.silent-1))),['docs/english.md']);
  assert.deepEqual(after('docs/art/accuracy.svg',t=>t.replace('30','31')),['docs/art/accuracy.svg']);
});

test('npm run check tells the counts it compared, and stops at a wrong table, badge, install command or link',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-check-'));
  try {
    for (const name of ['scripts','test','package-lock.json','docs/accuracy.json',...paths]) fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
    // One process for the syntax of each file takes too long here, and npm run check itself does that.
    const quick=path.join(dir,'quick.mjs');
    fs.writeFileSync(quick,`import child from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const run=child.spawnSync;
child.spawnSync=(file,args,options)=>args[0]==='--check'?{status:0,stderr:''}:run(file,args,options);
syncBuiltinESMExports();
`);
    const check=()=>spawnSync(process.execPath,['--import='+pathToFileURL(quick).href,path.join(dir,'scripts','check-package.mjs')],{encoding:'utf8',windowsHide:true,timeout:60000});
    const good=check();
    assert.equal(good.status,0,good.stderr);
    const told=good.stdout.match(/^Counts in the documents: (.*)$/m)[1].split(', ').sort();
    assert.deepEqual(told,['filters','flags','silent','tables'].map(k=>k+' '+drawn[k]));
    for (const [file,from,to,message] of [
      ['README.md',/(accuracy:start -->[^]*?v0\.1\.0 \| )/,'$11',/Out of date: README\.md/],
      ['docs/art/badge-release.svg','v'+version,'v9.9.9',/Out of date: docs\/art\/badge-release\.svg/],
      ['README.md','marketplace add Technoetic/vb6-recovery@v'+version,'marketplace add Technoetic/vb6-recovery@v9.9.9',/vb6-recovery@v9\.9\.9.* does not name v/],
      ['THIRD_PARTY.md','/tree/v'+version+'/','/tree/v9.9.9/',/tree\/v9\.9\.9.* does not name v/],
      ['package.json','"devDependencies": {','"dependencies": {"other": "1.0.0"},\n  "devDependencies": {',/AssertionError[^]*other/],
      ['README.md','](docs/format.md)','](docs/formats.md)',/Missing local link docs\/formats\.md/],
      ['README.md','srcset="docs/art/example-recovery-dark.svg"','srcset="docs/art/missing-dark.svg"',/Missing local link docs\/art\/missing-dark\.svg/],
      ['docs/art/accuracy-v02.svg','>97.9%</text>','>99.9%</text>',/docs\/art\/accuracy-v02\.svg: missing pcode v0\.2\.0 97\.9%/],
      ['docs/art/review-filters-v2.svg','>28</text>','>27</text>',/docs\/art\/review-filters-v2\.svg: missing total 28/],
    ]) {
      const at=path.join(dir,file), text=fs.readFileSync(at,'utf8'), wrong=text.replace(from,to);
      assert.notEqual(wrong,text,file);
      fs.writeFileSync(at,wrong);
      const r=check();
      fs.writeFileSync(at,text);
      assert.equal(r.status,1,file);
      assert.match(r.stderr,message);
    }
    // A folder behind a link could bring files along that nobody reviewed.
    fs.renameSync(path.join(dir,'assets'),path.join(dir,'elsewhere'));
    fs.symlinkSync(path.join(dir,'elsewhere'),path.join(dir,'assets'),'junction');
    const linked=check();
    assert.equal(linked.status,1);
    assert.match(linked.stderr,/AssertionError.*assets\/icon\.png/);
  } finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
});

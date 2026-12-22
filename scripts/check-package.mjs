import path from 'node:path';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {root,checkEngine,version,hash} from '../lib/files.mjs';
import {rounds} from '../lib/rounds.mjs';
import {tables} from '../lib/inventory.mjs';
import {countProblems,importProblems,listProblems,versionProblems} from '../test/support/package-rules.mjs';
import {counts as drawn,outdated} from './figures.mjs';
import {distribution,paths} from './files.mjs';

const all=distribution();
const text=file=>all.get(file).toString('utf8');
const read=file=>JSON.parse(text(file));
const core=checkEngine();
const pkg=read('package.json');
assert.equal(pkg.name,'vb6-recovery');
assert.match(version,/^\d+\.\d+\.\d+$/);
assert.equal(core.sha256,hash(all.get('vendor/vblens.cjs')));
assert.equal(pkg.private,true);
assert.deepEqual(Object.keys(pkg.dependencies||{}),[]);
assert.equal(pkg.bin[pkg.name],'bin/vb6-recovery.mjs');
const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json')));
assert.equal(lock.version,version);
assert.deepEqual(lock.packages[''].devDependencies,pkg.devDependencies);
for (const [name,ver] of Object.entries(core.packages)) {
  assert.equal(lock.packages['node_modules/'+name].version,ver);
}
for (const id of ['plugin.json','.codex-plugin/plugin.json','.claude-plugin/plugin.json']) {
  const p=read(id);
  for (const k of ['name','version','description','homepage','license','repository']) assert.equal(p[k],pkg[k],id);
  assert.equal(p.author.name,pkg.author);
  assert.equal((p.icon||p.interface?.logo||p.logo).replace(/^\.\//,''),'assets/icon.png');
}
for (const file of ['.agents/plugins/marketplace.json','.claude-plugin/marketplace.json']) {
  const m=read(file);
  assert.equal(m.name,'vb6-recovery-local');
  assert.equal(m.plugins.length,1);
  assert.equal(m.plugins[0].name,pkg.name);
  if (m.plugins[0].version) assert.equal(m.plugins[0].version,version);
}
assert.equal(rounds.length,28);
assert.match(text('skills/vb6-recovery/SKILL.md'),/^---\nname: vb6-recovery\ndescription: [^\n]+\n---\n/);
assert.ok(text('skills/vb6-recovery/agents/openai.yaml').includes('$vb6-recovery'));
const guide=text('docs/recovery-28.md');
for (const r of rounds) assert.equal(guide.split('| '+String(r.id).padStart(2,'0')+' |').length,2);
for (const name of ['README.md','docs/english.md']) {
  assert.ok(text(name).includes('v'+version+'-win-x64.zip'));
  assert.ok(text(name).includes('v'+version+'.zip'));
}
for (const file of paths.filter(p=>p.endsWith('.md'))) assert.deepEqual(versionProblems(file,text(file),version),[]);
const old=outdated();
assert.equal(old.length,0,'Out of date: '+old.join(', ')+'. Run node scripts/figures.mjs');
for (const folder of ['lib','vendor']) {
  const actual=fs.readdirSync(path.join(root,folder),{recursive:true,withFileTypes:true}).filter(e=>!e.isDirectory())
    .map(e=>path.relative(root,path.join(e.parentPath,e.name)).split(path.sep).join('/'));
  assert.deepEqual(listProblems(folder,actual,paths),[]);
}
const counts={
  ...drawn, tables:Object.keys(tables({table:name=>name})).length,
  tests:fs.readdirSync(path.join(root,'test')).filter(f=>f.endsWith('.test.mjs')).length,
};
const counted=new Set();
for (const file of paths.filter(p=>p.endsWith('.md'))) {
  const {problems,keys}=countProblems(file,text(file),counts);
  assert.deepEqual(problems,[]);
  for (const k of keys) counted.add(k);
}
// The bundled core brings four Node modules of its own dependencies along. A
// new line here means that an update reaches for something else.
assert.deepEqual(importProblems('vendor/vblens.cjs',text('vendor/vblens.cjs'),all).sort(),[
  'createRequire is not called with a literal name at once','import of buffer','import of module',
  'import of stream','import of string_decoder','use of Function','use of binding',
].map(p=>'vendor/vblens.cjs: '+p));
for (const file of paths) {
  assert.ok(!/\.(?:exe|dll|ocx|tlb|frm|frx|bas|cls|vbp|zip|csv|env|bin)$/i.test(file));
  if (file.endsWith('.md')) {
    for (const [,target] of text(file).matchAll(/\]\(([^)#]+)\)/g)) {
      if (target.startsWith('https://')) continue;
      const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(file),target));
      assert.ok(all.has(resolved),'Missing local link '+target);
    }
  }
  if (!file.endsWith('.mjs')) continue;
  const contents=text(file);
  assert.deepEqual(importProblems(file,contents,all),[]);
  assert.doesNotMatch(contents,/(?:node:child_process|node:https?|node:(?:net|tls|dgram)|\bfetch\s*\(|\beval\s*\()/);
  const lint=spawnSync(process.execPath,['--check',path.join(root,file)],{windowsHide:true});
  assert.equal(lint.status,0,lint.stderr.toString());
}
const test=spawnSync(process.execPath,[path.join(root,pkg.bin[pkg.name]),'doctor','--json'],{windowsHide:true});
assert.equal(test.status,0,test.stderr.toString());
assert.equal(JSON.parse(test.stdout).ok,true);
console.log('Verified '+paths.length+' files, '+rounds.length+' filters, three manifests and both parsers at v'+version);
console.log('Counts in the documents: '+([...counted].map(k=>k+' '+counts[k]).join(', ')||'none marked'));

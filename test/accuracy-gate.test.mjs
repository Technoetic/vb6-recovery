// The accuracy check decides in CI whether a change may be merged. It runs here
// as CI runs it, in a copy with a floor and a sample list of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {root} from '../lib/files.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-gate-'), tool=path.join(temp,'tool'), corpus=path.join(tool,'test/corpus');
for (const part of ['lib','bin','vendor','package.json','test/corpus']) fs.cpSync(path.join(root,part),path.join(tool,part),{recursive:true});
const start=(script,...args)=>{
  const p=spawnSync(process.execPath,[path.join(corpus,script),...args],{cwd:temp,encoding:'utf8',windowsHide:true,timeout:60000});
  return {status:p.status,out:p.stdout,err:p.stderr};
};

// One recovered program. Its own text serves as the original source.
const trees=path.join(temp,'trees'), sources=path.join(temp,'sources');
fs.mkdirSync(trees);
const demo=recoverImage(trees,'demo',samples.pcode().bytes);
const text=Object.fromEntries(['Rates.bas','Store.cls'].map(f=>[f,demo.read('review-utf8/'+f)]));
function original(name,change=t=>t) {
  fs.mkdirSync(path.join(sources,name),{recursive:true});
  for (const [file,body] of Object.entries(text)) fs.writeFileSync(path.join(sources,name,file),change(body));
}
const saved=JSON.parse(fs.readFileSync(path.join(corpus,'floor.json'),'utf8')).modes.pcode;
const measured=()=>{
  const file=path.join(temp,'result.json');
  assert.equal(start('measure.mjs',trees,sources,'--json',file).status,0);
  return JSON.parse(fs.readFileSync(file,'utf8')).modes.pcode;
};
original('demo');
const {statements}=measured();
// Nothing but the named limits can be reached.
const wide=Object.fromEntries(Object.entries(saved).filter(([,v])=>typeof v==='number').map(([k])=>[k,/^min/.test(k)?0:1e6]));
function gate(limits,...more) {
  fs.writeFileSync(path.join(corpus,'floor.json'),JSON.stringify({modes:{pcode:{...wide,statements,...limits}}}));
  return start('measure.mjs',trees,sources,'--check',...more);
}
const strict={minEqualShare:1,maxSilent:0,maxSilentSignatures:0};
const stopped=(limits,message)=>{
  const r=gate(limits);
  assert.equal(r.status,1,r.out+r.err);
  assert.deepEqual(r.err.match(/^FLOOR .*$/gm)?.length,1,r.err);
  assert.match(r.err,message);
  assert.doesNotMatch(r.out,/Floor respected/);
};

test('a result inside every limit passes with exit code 0',()=>{
  assert.ok(statements>8);
  const r=gate(strict);
  assert.equal(r.status,0,r.out+r.err);
  assert.match(r.out,/Floor respected/);
  assert.equal(r.err,'');
});

test('fewer or more source statements than expected stop the check',()=>{
  stopped({...strict,statements:statements+1},new RegExp('pcode: '+statements+' source statements, expected '+(statements+1)));
  stopped({...strict,statements:statements-1},/source statements/);
});

test('a program without a recovered tree stops the check',()=>{
  original('lost');
  try {
    stopped(strict,/no recovered tree for lost/);
    // The missing program is named even when nobody checks the floor.
    const plain=start('measure.mjs',trees,sources);
    assert.equal(plain.status,0,plain.err);
    assert.match(plain.out,/Not measured \(no recovered tree\): lost/);
  } finally { fs.rmSync(path.join(sources,'lost'),{recursive:true}); }
});

test('a wrong statement without a flag counts against its limit, and only there',()=>{
  original('demo',t=>t.replace('var_18 = 6','var_18 = 7'));
  try {
    stopped({maxSilent:0},/pcode: 1 silent differences, at most 0 allowed/);
    stopped({minEqualShare:1},/pcode: equal share 0\.\d+ is below 1/);
    assert.equal(gate({maxSilent:1,minEqualShare:(statements-1)/statements-1e-9,maxSilentSignatures:0}).status,0);
  } finally { original('demo'); }
});

test('a wrong declaration without a flag counts against its limit',()=>{
  original('demo',t=>t.replace('Sub Remove()','Sub Remove(ByVal n As Long)'));
  try {
    stopped({maxSilentSignatures:0},/pcode: 1 silent signature differences, at most 0 allowed/);
    assert.equal(gate({maxSilentSignatures:1}).status,0);
  } finally { original('demo'); }
});

test('fewer equal declarations or variable types than expected stop the check',()=>{
  const {signatures,variables}=measured();
  assert.ok(signatures.overall.exact>1 && variables.exact>0);
  assert.equal(gate({minSignatures:signatures.overall.exact,minVariables:variables.exact}).status,0);
  stopped({minSignatures:signatures.overall.exact+1},/pcode: \d+ equal declarations, at least \d+ expected/);
  stopped({minVariables:variables.exact+1},/pcode: \d+ variables with the right type, at least \d+ expected/);
});

test('without --check a bad result is printed and the exit code stays 0',()=>{
  gate({...strict,statements:1});
  const r=start('measure.mjs',trees,sources);
  assert.deepEqual([r.status,r.err],[0,'']);
  assert.match(r.out,/^demo +pcode/m);
  assert.equal(start('measure.mjs',path.join(temp,'nowhere'),sources,'--check').status,2);
});

test('a sample or a source with another content is refused before anything is recovered',()=>{
  const from=path.join(temp,'samples'), folder=path.join(from,'tiny'), out=path.join(temp,'recovered');
  const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
  const files={'tiny.bin':samples.clean().bytes,'Tidy.cls':Buffer.from('Sub First()\r\nEnd Sub\r\n')};
  const write=(name,bytes=files[name])=>fs.writeFileSync(path.join(folder,name),bytes);
  fs.mkdirSync(folder,{recursive:true});
  Object.keys(files).forEach(name=>write(name));
  fs.writeFileSync(path.join(corpus,'programs.json'),JSON.stringify({programs:[{name:'tiny',binary:'tiny.bin',
    bytes:files['tiny.bin'].length,blob:blob(files['tiny.bin']),sources:[{file:'Tidy.cls',blob:blob(files['Tidy.cls'])}]}]}));
  for (const name of Object.keys(files)) {
    const other=Buffer.from(files[name]);
    other[other.length-1]^=1;
    write(name,other);
    const r=start('recover-all.mjs',from,out);
    assert.notEqual(r.status,0,name);
    assert.match(r.err,new RegExp('Unexpected content: tiny.'+name.replace('.','\\.')));
    assert.equal(fs.existsSync(out),false,name);
    write(name);
  }
  const r=start('recover-all.mjs',from,out);
  assert.equal(r.status,0,r.out+r.err);
  assert.match(r.out,/^1 samples match their blob ids\ntiny +ok/);
  assert.ok(fs.existsSync(path.join(out,'tiny','run.json')));
});

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {version,root,hash} from '../lib/files.mjs';
import {engine} from '../lib/engine.mjs';
import {distribution,windows} from './files.mjs';

const args=process.argv.slice(2);
const base='vb6-recovery-v'+version;
let dir=path.join(root,'dist',base),nodeZip=null;
while (args.length) {
  const flag=args.shift(),value=args.shift();
  if (!value || value.startsWith('-')) throw Error('Expected an argument for '+flag);
  if (flag==='--out') dir=path.resolve(value);
  else if (flag==='--windows') nodeZip=value;
  else throw Error('Expected --out DIRECTORY or --windows OFFICIAL_NODE_ZIP');
}
assert.ok(!fs.existsSync(dir),'Use a new output folder.');
const {zipSync,unzipSync}=engine();
const files=distribution();
const artifacts=new Map();
function pack(suffix) {
  const data={};
  for (const [name,bytes] of files) {
    const mode=name.startsWith('bin/')?0o100755:0o100644;
    data[base+'/'+name]=[bytes,{os:3,attrs:mode<<16}];
  }
  const result=zipSync(data,{level:6,mtime:new Date(2000,0,1,0,0,0)});
  const check=unzipSync(result);
  assert.deepEqual(Object.keys(check),Object.keys(data));
  for (const [key,[buf]] of Object.entries(data)) assert.equal(hash(check[key]),hash(buf),key);
  artifacts.set(base+suffix+'.zip',result);
}
pack('');
if (nodeZip) {
  const official=fs.readFileSync(nodeZip);
  assert.equal(hash(official),windows.digest,'Unexpected runtime distribution');
  const folder=windows.file.slice(0,-4)+'/';
  const contents=unzipSync(official,{filter:f=>Object.keys(windows.files).some(k=>f.name===folder+k)});
  for (const [name,digest] of Object.entries(windows.files)) {
    const bytes=contents[folder+name];
    assert.equal(hash(bytes),digest,'Runtime entry mismatch');
    files.set('runtime/'+name,bytes);
  }
  pack('-win-x64');
}
fs.mkdirSync(path.dirname(dir),{recursive:true});
fs.mkdirSync(dir);
const sums=[];
for (const [name,bytes] of artifacts) {
  fs.writeFileSync(path.join(dir,name),bytes,{flag:'wx'});
  sums.push(hash(bytes)+'  '+name);
}
fs.writeFileSync(path.join(dir,'SHA256SUMS'),sums.join('\n')+'\n',{flag:'wx'});
console.log(sums.join('\n'));

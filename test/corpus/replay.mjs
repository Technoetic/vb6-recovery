// node test/corpus/replay.mjs [--update] [--out DIR]
// Recovers the sample programs from test/corpus/exports and compares the result with test/corpus/recovered.
// --update writes the new result there; read the difference before you commit it. --out keeps the whole trees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hash} from '../../lib/files.mjs';
import {programs,replay} from '../support/replay.mjs';

const folder=fileURLToPath(new URL('./recovered/',import.meta.url));
const list=(dir,sub)=>fs.existsSync(path.join(dir,sub)) ? fs.readdirSync(path.join(dir,sub),{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
  .map(e=>path.relative(dir,path.join(e.parentPath,e.name)).split(path.sep).join('/')).sort() : [];
// The sources as text, so that a change can be read. Of the tables only the hash.
export const expected=()=>({text:Object.fromEntries(programs.map(p=>[p,fs.readFileSync(path.join(folder,p+'.txt'),'utf8')])),
  tables:JSON.parse(fs.readFileSync(path.join(folder,'tables.json'),'utf8'))});
export async function recovered(name, dir) {
  await replay(name,dir);
  const read=f=>fs.readFileSync(path.join(dir,f));
  return {text:list(dir,'review-utf8').map(f=>'==> '+f.slice(12)+'\n'+read(f).toString('utf8').replace(/\r\n/g,'\n')).join('\n'),
    tables:Object.fromEntries([...list(dir,'evidence'),'inventory.json'].map(f=>[f,hash(read(f)).slice(0,16)]))};
}
export function difference(name, is, want) {
  const a=want.text.split('\n'), b=is.text.split('\n'), at=a.findIndex((l,i)=>l!==b[i]);
  if (at>=0 || a.length!==b.length) return name+'.txt line '+(at<0?a.length:at+1)+': '+JSON.stringify(b[at])+' instead of '+JSON.stringify(a[at]);
  const files=new Set([...Object.keys(is.tables),...Object.keys(want.tables)]);
  return [...files].filter(f=>is.tables[f]!==want.tables[f]).map(f=>name+' '+f).join(', ');
}
if (process.argv[1] && fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2), update=args.includes('--update'), at=args.indexOf('--out');
  const keep=at<0 ? '' : path.resolve(args[at+1]), base=keep || fs.mkdtempSync(path.join(os.tmpdir(),'vb6-replay-')), tables={};
  try {
    const want=update ? null : expected();
    for (const name of programs) {
      const dir=path.join(base,name);
      fs.mkdirSync(dir,{recursive:true});
      const is=await recovered(name,dir);
      tables[name]=is.tables;
      if (update) fs.writeFileSync(path.join(folder,name+'.txt'),is.text);
      else { const d=difference(name,is,{text:want.text[name],tables:want.tables[name]});if (d) { console.log(d);process.exitCode=1; } }
    }
    if (update) fs.writeFileSync(path.join(folder,'tables.json'),JSON.stringify(tables,null,1)+'\n');
  } finally { if (!keep) fs.rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:50}); }
}

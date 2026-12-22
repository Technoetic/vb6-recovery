// Runs the program in a process of its own, as a user would.
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const root=fileURLToPath(new URL('../../',import.meta.url));
export function run(args,{cwd,env={},timeout=60000}={}) {
  return new Promise((done,fail)=>{
    const child=spawn(process.execPath,[path.join(root,'bin','vb6-recovery.mjs'),...args],
      {cwd,windowsHide:true,timeout,stdio:['ignore','pipe','pipe'],env:{...process.env,...env}});
    const out=[], err=[];
    child.stdout.on('data',b=>out.push(b));
    child.stderr.on('data',b=>err.push(b));
    child.on('error',fail);
    child.on('close',(status,signal)=>done({status,signal,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8')}));
  });
}
// Runs work(item) for every item, as many at a time as there are processors.
export async function pool(items,work,width=Math.max(2,os.availableParallelism())) {
  let next=0;
  await Promise.all(Array.from({length:Math.min(width,items.length)},async()=>{ while (next<items.length) { const i=next++;await work(items[i],i); } }));
}

// node test/corpus/export.mjs <samples> <out> [--check]
// Runs in CI only. Reads the sample programs as bytes and never starts them. Writes what the recovery needs of
// each one as text: project tables, procedure bytes or decoded instructions, constants, the parsed type library.
// --check compares the result with test/corpus/exports.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {engine,enrich,openProject} from '../../lib/engine.mjs';

const plain=(k,v)=>v instanceof Map ? {map:[...v]} : v instanceof Set ? {set:[...v]}
  : ArrayBuffer.isView(v) ? {bytes:Buffer.from(v.buffer,v.byteOffset,v.byteLength).toString('hex').slice(0,4096)} : v;
// One line for each record, so that git can show a difference.
export function lines(o) {
  const value=v=>Array.isArray(v) && v.length ? '[\n'+v.map(x=>JSON.stringify(x,plain)).join(',\n')+'\n]' : JSON.stringify(v,plain);
  return '{\n'+Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>JSON.stringify(k)+':'+value(v)).join(',\n')+'\n}\n';
}
export function record(name, bytes) {
  const {s}=openProject(bytes,{}), {disassembleFunction,decode,loadTypeLibFromFile}=engine(), {img}=s, parts=[];
  enrich(s,{});
  const add=(a,n)=>{ if (!img.isMapped(a)) return;let e=a;while (e<a+n && img.isMapped(e)) e++;parts.push([a,e]); };
  const follow=(a,n,level)=>{
    add(a,n);
    if (level) for (let k=0;k<Math.min(n,96) && img.isMapped(a+k+3);k+=4) { const q=img.u32(a+k);if (q>0x400000 && img.isMapped(q)) follow(q,64,level-1); }
  };
  for (const o of s.project.objects) {
    if (o.descVA) follow(o.descVA,64,1);
    if (o.infoVA) {
      follow(o.infoVA,160,2);
      const pool=img.u32(o.infoVA+0x34);
      if (img.isMapped(pool)) for (let k=0;k<1500 && img.isMapped(pool+k*4+3);k++) { add(pool+k*4,4);const q=img.u32(pool+k*4);if (img.isMapped(q)) follow(q,256,2); }
    }
    if (o.pcodeMethodsVA) add(o.pcodeMethodsVA,4*Math.min(4096,o.pcodeMethodCount||0));
    for (const m of o.methods||[]) if (m.targetVA) add(m.targetVA,32);
    for (const c of o.controls) for (const e of c.events) if (e.stubVA) add(e.stubVA,32);
  }
  const procs=[...s.pcode.values()].map(({insns,rows,...rest})=>{ add(rest.va,rest.size+96);return rest; }), native=[];
  if (!procs.length) for (const f of s.an.funcs) {
    const code=disassembleFunction(s.an,f), rest=[];
    for (const u of code.unreached) for (let va=u.start,o=img.offsetOf(va);va<u.end;) { const i=decode(img.bytes,o,va);rest.push(i);va+=i.len;o+=i.len; }
    const insns=[...code.insns,...rest].map(i=>({...i,first:img.u8(i.va)}));
    native.push({va:f.va,insns});
    for (const i of insns) for (const op of i.ops) {
      if (op.t==='i' && op.v>0x400000 && img.isMapped(op.v)) follow(op.v,192,1);
      if (op.t==='m' && !op.base && op.disp>0x400000 && img.isMapped(op.disp)) add(op.disp,op.idx?512:16);
    }
  }
  const merged=[];
  for (const [a,e] of parts.sort((x,y)=>x[0]-y[0])) { const l=merged.at(-1);if (l && a<=l[1]+16) l[1]=Math.max(l[1],e);else merged.push([a,e]); }
  const memory=merged.map(([a,e])=>[a.toString(16),Buffer.from(Array.from({length:e-a},(_,k)=>img.isMapped(a+k)?img.u8(a+k):0)).toString('hex')]);
  const an=Object.fromEntries(['funcs','iatNames','thunks','declareStubs','globals','strings','xrefs','labels'].map(k=>[k,s.an[k]]));
  const forms=[...s.forms].map(([index,f])=>({index,frm:f.frm,errors:f.errors,codepage:f.codepage,controls:f.controls.map(c=>({name:c.name,className:c.className,arrayIndex:c.arrayIndex}))}));
  const typeLibrary=img.resources.some(r=>String(r.type).toUpperCase()==='TYPELIB') ? loadTypeLibFromFile(img.bytes) : null;
  return lines({name,isPCode:s.project.isPCode,imageBase:img.imageBase,sections:native.length?img.sections:[],project:s.project,an,forms,procs,native,memory,typeLibrary});
}
if (process.argv[1] && fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2), check=args.includes('--check'), [from,to]=args.filter(a=>a!=='--check');
  if (!to) throw Error('usage: export.mjs <samples> <out> [--check]');
  const {programs}=JSON.parse(fs.readFileSync(new URL('./programs.json',import.meta.url)));
  fs.mkdirSync(to,{recursive:true});
  for (const p of programs) {
    const bytes=fs.readFileSync(path.join(from,p.name,p.binary));
    if (createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==p.blob) throw Error('Unexpected content: '+p.name);
    const text=record(p.name,bytes), stored=new URL('./exports/'+p.name+'.json',import.meta.url);
    fs.writeFileSync(path.join(to,p.name+'.json'),text);
    if (check && (!fs.existsSync(stored) || fs.readFileSync(stored,'utf8')!==text)) { console.log('Another export: '+p.name+'. Copy it to test/corpus/exports and run node test/corpus/replay.mjs --update');process.exitCode=1; }
  }
}

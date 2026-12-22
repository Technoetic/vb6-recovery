// Rebuilds the analysis of a sample program from test/corpus/exports. No executable is read or written:
// an export holds the project tables, the bytes of the P-Code procedures and their constants, or the
// decoded instructions of native code. See test/corpus/README.md.
import fs from 'node:fs';
import path from 'node:path';
import Module,{createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {checkEngine} from '../../lib/files.mjs';
import {recoverProject} from '../../lib/recover.mjs';

const bundle=fileURLToPath(new URL('../../vendor/vblens.cjs',import.meta.url)), folder=new URL('../corpus/exports/',import.meta.url);
export const programs=fs.readdirSync(folder).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort();

// The loaded copy of the engine asks here first. lib/engine.mjs finds it in the module cache.
let listing=new Map(), library=null;
const recorded={
  decode:va=>listing.get(va) || (listing.size ? {va,len:1,mn:'(bad)',ops:[],bad:true} : null),
  library:()=>library,
};
function hook() {
  const require=createRequire(bundle);
  if (require.cache[bundle]) { if (!globalThis.vb6Recorded) throw Error('Load test/support/replay.mjs before the engine is used'); return; }
  globalThis.vb6Recorded=recorded;
  let text=fs.readFileSync(bundle,'utf8');
  for (const [at,ask] of [['function decode(bytes, offset, va, maxLen = 15) {','decode(va)'],['function loadTypeLibFromFile(bytes) {','library()']]) {
    if (text.split(at).length!==2) throw Error('Not found in the engine: '+at);
    text=text.replace(at,()=>at+'\n  const recorded = globalThis.vb6Recorded.'+ask+'; if (recorded) return recorded;');
  }
  const m=new Module(bundle);
  m.filename=bundle;m.paths=Module._nodeModulePaths(path.dirname(bundle));
  require.cache[bundle]=m;m._compile(text,bundle);m.loaded=true;
}
const revive=v=>{
  if (!v || typeof v!=='object') return v;
  if (Array.isArray(v)) return v.map(revive);
  const keys=Object.keys(v);
  if (keys.length===1 && keys[0]==='map') return new Map(v.map.map(([k,x])=>[k,revive(x)]));
  if (keys.length===1 && keys[0]==='set') return new Set(v.set.map(revive));
  return Object.fromEntries(keys.map(k=>[k,revive(v[k])]));
};
export async function session(name) {
  hook();
  const {Image,Session}=(await import('../../lib/engine.mjs')).engine();
  const j=JSON.parse(fs.readFileSync(new URL(name+'.json',folder),'utf8'));
  const parts=j.memory.map(([a,h])=>[parseInt(a,16),Buffer.from(h,'hex')]), native=j.native.length>0;
  const lo=Math.min(...(native?j.sections.map(q=>q.va):parts.map(p=>p[0])));
  const hi=Math.max(...(native?j.sections.map(q=>q.va+Math.max(q.vsize,q.rawSize)):parts.map(p=>p[0]+p[1].length+64)));
  const bytes=new Uint8Array(hi-lo), known=new Uint8Array(hi-lo);
  const put=(a,b)=>{ bytes.set(b,a-lo);known.fill(1,a-lo,a-lo+b.length); };
  for (const [a,b] of parts) if (a>=lo) put(a,b.subarray(0,hi-a));
  listing=new Map();library=j.typeLibrary?revive(j.typeLibrary):null;
  for (const f of j.native) for (const i of f.insns) { listing.set(i.va,i);const b=Buffer.alloc(i.len,1);b[0]=i.first;put(i.va,b); }
  const img=Object.create(Image.prototype);
  Object.assign(img,{bytes,dv:new DataView(bytes.buffer),imageBase:j.imageBase,sizeOfImage:hi-j.imageBase+0x1000,entryPoint:0,
    sections:native ? j.sections.map(q=>({...q,rawOffset:q.va-lo})) : [{name:'.text',va:lo,vsize:hi-lo,rawOffset:0,rawSize:hi-lo,characteristics:0x60000020,executable:true}],
    imports:[],importsByIat:new Map(),resources:library?[{type:'TYPELIB',name:'1'}]:[],dataDirs:[],isDll:/\.(?:dll|ocx)$/.test(name)});
  if (!native) img.offsetOf=va=>{ const o=(va>>>0)-lo;return o>=0 && o<known.length && known[o] ? o : -1; };
  const an=revive(j.an);
  for (const [va,n] of an.iatNames) img.importsByIat.set(va,{dll:'MSVBVM60.DLL',name:n,ordinal:null,iatVA:va});
  const project=revive(j.project);
  Object.assign(an,{img,project,funcByVA:new Map(an.funcs.map(f=>[f.va,f])),globalTypes:new Map(),globalIfaces:new Map(),objectRanges:[],stats:{instructions:0,ms:0}});
  for (const f of an.funcs) f.aliases??=[];
  const s=Object.create(Session.prototype);
  Object.assign(s,{img,project,an,name,decompCache:new Map(),comments:new Map(),fileHash:'',
    forms:new Map(j.forms.map(f=>[f.index,{...f,controls:f.controls.map(c=>({props:[],pictures:[],children:[],...c}))}])),
    pcode:new Map(j.procs.map(p=>[p.va,{insns:[],rows:[],...p}]))});
  return {s,cp:'cp1252'};
}
export async function replay(name, dir) {
  return recoverProject(await session(name),{engine:checkEngine(),input:'0'.repeat(64),size:0},dir,
    {libs:[],libraryDirs:[],system:false,resources:false,encoding:'auto'});
}

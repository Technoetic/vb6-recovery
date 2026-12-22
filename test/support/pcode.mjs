// Writes P-Code instructions by name into memory and reads the procedure back.
// The memory holds one module with one procedure and is no program.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readPCode} from '../../lib/pcode.mjs';

export const {columns,tables}=JSON.parse(readFileSync(new URL('../../vendor/pcode-opcodes.json',import.meta.url),'utf8'));
const at=Object.fromEntries(columns.map((name,i)=>[name,i]));
const opcodes=new Map();
tables.forEach((rows,lead)=>rows.forEach((row,op)=>{
  if (row && row[at.size] && !opcodes.has(row[at.mnemonic])) opcodes.set(row[at.mnemonic],{lead,op,size:+row[at.size],format:(row[at.operand_format]||'').match(/%\w/g)||[]});
}));

export const base=0x400000, code=0x401000, pool=0x402000, data=0x403000, rtmi=0x404000;
// Writes instructions as [mnemonic, operand, ...]. A jump names a label, and a
// string of its own in the list places that label.
export function assemble(list) {
  const labels=new Map(), out=[], fixes=[];
  const put=(v,n)=>{ for (let i=0;i<n;i++) out.push(Math.floor(v/2**(8*i))&255); };
  for (const item of list) {
    if (typeof item==='string') { labels.set(item,out.length);continue; }
    if (Array.isArray(item[0])) { out.push(...item[0]);continue; }
    const [mn,...args]=item, o=opcodes.get(mn);
    assert.ok(o,'No instruction '+mn);
    if (o.lead) out.push(0xFA+o.lead);
    out.push(o.op);
    const size=out.length;
    if (o.size<0) put(0,2);
    const start=out.length;
    for (const spec of o.format) {
      const v=args.shift();
      if (spec==='%l') { if (typeof v==='string') fixes.push([out.length,v]);put(typeof v==='string'?0:v,2); }
      else if (spec==='%L') for (const l of v) { fixes.push([out.length,l]);put(0,2); }
      else if (spec==='%N') for (const x of v) put(x,2);
      else if (spec==='%D') for (const x of v) put(x>>>0,4);
      else if (spec==='%F') for (const x of v) put(x&0xFFFF,2);
      else if (spec==='%x' || spec==='%v') { put(v,2);put(args.shift(),2); }
      else put(spec==='%4'?v>>>0:v&(spec==='%1'?0xFF:0xFFFF),{'%1':1,'%4':4}[spec]||2);
    }
    if (o.size<0) { out[size]=(out.length-start)&255;out[size+1]=(out.length-start)>>8; }
    else assert.equal(out.length-size+1,o.size,mn);
  }
  for (const [where,label] of fixes) { const v=labels.get(label);assert.notEqual(v,undefined,label);out[where]=v&255;out[where+1]=v>>8; }
  return Uint8Array.from(out);
}

// Memory with one module and one procedure. pool entries: a text, {va}, {dll,name}.
export function session(list, {strings=[],signature,name='Work',argBytes=4,kind='Module',fill}={}) {
  const mem=Buffer.alloc(0x8000), o=va=>va-base, imports=new Map(), bytes=assemble(list);
  const img={
    imageBase:base,sizeOfImage:mem.length,importsByIat:imports,
    sections:[{va:base,vsize:0x3000,characteristics:0x60000020},{va:data,vsize:0x1000,characteristics:0xC0000040}],
    isMapped:va=>va>=base && va<base+mem.length, offsetOf:va=>va>=base && va<base+mem.length ? va-base : -1,
    u8:va=>mem.readUInt8(o(va)),u16:va=>mem.readUInt16LE(o(va)),i16:va=>mem.readInt16LE(o(va)),u32:va=>mem.readUInt32LE(o(va)),
    guid:()=>'{00000000-0000-0000-0000-000000000000}',
    cstr:(va,n=260)=>{ const s=o(va), end=mem.indexOf(0,s);return end<0||end-s>n?null:mem.toString('latin1',s,end); },
    cwstr:va=>{ let t='';for (let s=o(va);mem.readUInt16LE(s);s+=2) t+=String.fromCharCode(mem.readUInt16LE(s));return t; },
    bytes:(va,n)=>mem.subarray(o(va),o(va)+n), slice:(va,n)=>mem.subarray(o(va),o(va)+n),
  };
  mem.set(bytes,o(code));
  let next=0x402800;
  strings.forEach((s,i)=>{
    if (typeof s==='string') {
      mem.writeUInt32LE(2*s.length,o(next));mem.write(s,o(next+4),'utf16le');
      mem.writeUInt32LE(next+4,o(pool+4*i));next+=8+2*s.length+(4-(2*s.length)%4)%4;
    } else mem.writeUInt32LE(s.va,o(pool+4*i));
    if (s.bytes) mem.set(s.bytes,o(s.va));
    // An import is reached through a jump: FF 25 and the address of its slot.
    if (s.runtime) { mem.writeUInt16LE(0x25FF,o(s.va));mem.writeUInt32LE(s.va+0x40,o(s.va+2));imports.set(s.va+0x40,{dll:'MSVBVM60.DLL',name:s.runtime}); }
  });
  const proc={va:code,size:bytes.length,rtmi,argBytes,frameSize:0x40,constPool:pool,obj:0,name,kind:'method'};
  const module={index:0,name:'Main',kind,infoVA:0x405000,optInfoVA:0,controls:[],methodNames:[],pcodeMethodCount:0,pcodeMethodsVA:0,modulePublicVA:data,publicBytesVA:0x405100,staticBytesVA:0,moduleStaticVA:0};
  mem.writeUInt16LE(12,o(0x405100));mem.writeUInt16LE(0x40,o(0x405102));
  // For descriptors that only some tests need.
  fill?.({u8:(va,...v)=>v.forEach((x,k)=>mem.writeUInt8(x&255,o(va)+k)),u16:(va,...v)=>v.forEach((x,k)=>mem.writeUInt16LE(x&0xFFFF,o(va)+2*k)),
    u32:(va,...v)=>v.forEach((x,k)=>mem.writeUInt32LE(x>>>0,o(va)+4*k))});
  const f={va:code,name,kind:'method',obj:0,argBytes,signature};
  const s={img,project:{projectName:'Demo',objects:[module],components:[],declares:[]},forms:new Map(),pcode:new Map([[code,proc]]),
    an:{funcByVA:new Map([[code,f]]),declareStubs:new Map(),funcs:[f]}};
  return {s,f};
}
export function read(list, options) {
  const {s,f}=session(list,options), {doc,flow}=readPCode({s,cp:'cp1252'},f);
  const lines=doc.lines.filter(l=>l.kind!=='decl');
  return {doc,flow,s,text:lines.map(l=>'  '.repeat(Math.max(0,l.indent-1))+l.text),decl:doc.lines.filter(l=>l.kind==='decl').map(l=>l.text),
    issues:doc.lines.flatMap(l=>l.issues||[])};
}
export const runtime=(name,va=0x402700)=>({va,runtime:name});

// A second object beside the one that holds the procedure: a class whose
// members the procedure calls, with the records a compiled file keeps for them.
import {readPCode} from '../../lib/pcode.mjs';
import {assemble,pool,session} from './pcode.mjs';

const info=0x406000, optional=0x406040, own=0x406100, prototypes=0x406200, vtable=0x406300;
const stub=k=>0x406400+0x10*k, descriptor=k=>0x406500+0x20*k, prototype=k=>0x406600+0x30*k, body=k=>0x406800+0x40*k;
// The operand of a call names the slot, counted from the start of the vtable.
export const slotOf=k=>0x1C+4*k;
// members: {name, kind, result, types, argBytes, code}. The types are the codes
// of the file with the result last. Without types there is no prototype.
export function beside(list, members, {strings=[],kind='Class',more,...options}={}) {
  const fill=w=>{
    w.u32(info+0xC,own);w.u32(own+0x18,prototypes);w.u16(optional+0x28,members.length);w.u32(optional+0x30,vtable);
    members.forEach((m,k)=>{
      w.u32(vtable+4*k,stub(k));w.u8(stub(k),0xBA);w.u32(stub(k)+1,descriptor(k));w.u8(body(k),...assemble(m.code||[['ExitProcHresult']]));
      if (!m.types) return;
      w.u32(prototypes+4*k,prototype(k));w.u8(prototype(k),m.types.length<<2|(m.kind||0),m.result?1:0);w.u16(prototype(k)+2,slotOf(k));
      w.u32(prototype(k)+0xC,k+1);w.u8(prototype(k)+0x20,0x1E,...m.types);
    });
    more?.(w);
  };
  const {s,f}=session([...list,['ExitProc']],{strings:[{va:info},...strings],fill,...options});
  s.project.objects.push({...s.project.objects[0],index:1,name:'Table',kind,infoVA:info,optInfoVA:optional,modulePublicVA:0,publicBytesVA:0,methodNames:members.map(m=>m.name),pcodeMethodCount:members.length,pcodeMethodsVA:vtable});
  members.forEach((m,k)=>{
    s.pcode.set(body(k),{va:body(k),size:assemble(m.code||[['ExitProcHresult']]).length,rtmi:descriptor(k),argBytes:m.argBytes,constPool:pool,obj:1,name:m.name,kind:'method'});
    s.an.funcByVA.set(body(k),{va:body(k),name:m.name});
  });
  return {s,f,read:()=>{ const {doc}=readPCode({s,cp:'cp1252'},f), lines=doc.lines.filter(l=>l.kind!=='decl');
    return {doc,text:lines.map(l=>l.text),marks:lines.map(l=>[l.text,...l.issues||[]])}; }};
}

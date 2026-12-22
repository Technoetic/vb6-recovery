// P-Code bytes to instructions. The table says, for every opcode, its length,
// its operands and what its handler does to the two stacks.
import {readFileSync} from 'node:fs';

const table=JSON.parse(readFileSync(new URL('../vendor/pcode-opcodes.json',import.meta.url),'utf8'));
const field=Object.fromEntries(table.columns.map((name,i)=>[name,i]));
const opcodes=table.tables.map(rows=>rows.map(r=>r && Object.freeze({
  size:+r[field.size], mn:r[field.mnemonic], format:r[field.operand_format]?.match(/%\w/g)||[],
  pops:+r[field.pops], pushes:+r[field.pushes], fpuPops:+r[field.fpu_pops], fpuPush:r[field.fpu_push],
  extra:r[field.stack]||'', popped:r[field.popped]?String(r[field.popped]).split(' '):[],
  object:r[field.object]||'', movement:r[field.movement]||'', category:r[field.category]||'',
})));
export const opcode=(lead,op)=>opcodes[lead]?.[op]||null;

const known=info=>info && info.size!==0 && info.mn && !/^(?:InvalidExcode|Unknown|Unimplemented|Lead\d)$/.test(info.mn);

// The walk is linear: the compiler leaves no data between instructions. Every
// procedure ends with an exit instruction, also after End, Stop or a jump; up to
// three alignment bytes with any content follow it.
export function decode(bytes, base=0) {
  const insns=[], errors=[], dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let pos=0, furthest=0, padding=0;
  while (pos<bytes.length) {
    const off=pos;
    if (bytes.length-pos<4 && furthest<pos && insns.at(-1)?.info?.category==='return') { padding=bytes.length-pos;break; }
    let lead=0, op=bytes[pos++];
    if (op>=0xFB) { lead=op-0xFA; op=bytes[pos++]; }
    const info=op===undefined?null:opcode(lead,op);
    const name=((lead?(lead+0xFA).toString(16):'')+(op??0).toString(16).padStart(2,'0')).toUpperCase();
    if (!known(info)) {
      errors.push(`Unknown instruction ${name} at offset 0x${off.toString(16)}.`);
      insns.push({va:base+off,off,len:pos-off,mn:'Op_'+name,ops:[],info:null});
      // The length is unknown, so nothing after this byte can be trusted.
      if (pos<bytes.length) insns.push({va:base+pos,off:pos,len:bytes.length-pos,mn:'Undecoded',ops:[],info:null});
      return {insns,errors};
    }
    let end=pos+info.size-1;
    if (info.size<0) {
      if (pos+2>bytes.length) end=Infinity;
      else { end=pos+2+dv.getUint16(pos,true); pos+=2; }
    }
    if (end>bytes.length) {
      errors.push(`${info.mn} at offset 0x${off.toString(16)} runs past the end of the procedure.`);
      insns.push({va:base+off,off,len:bytes.length-off,mn:info.mn,ops:[],info:null});
      return {insns,errors};
    }
    const ops=[], u16=()=>{const v=dv.getUint16(pos,true);pos+=2;return v;};
    let short=false;
    const start=pos;
    for (const spec of info.format) {
      const k=spec[1], width={1:1,2:2,4:4,a:2,s:2,c:2,l:2,v:4,x:4}[k]??0;
      if (pos+width>end) { short=true;break; }
      switch (k) {
        case '1': ops.push({k,v:bytes[pos++]});break;
        case '2': ops.push({k,v:dv.getInt16(pos,true)});pos+=2;break;
        case '4': ops.push({k,v:dv.getInt32(pos,true)});pos+=4;break;
        case 'a': ops.push({k,v:dv.getInt16(pos,true)});pos+=2;break;
        case 's': case 'c': ops.push({k,v:u16()});break;
        case 'l': { const v=u16();if (v<0xFFFE) furthest=Math.max(furthest,v);ops.push({k,v,target:v<0xFFFE?base+v:-1});break; }
        case 'v': case 'x': ops.push({k,v:u16(),v2:u16()});break;
        case 'N': case 'F': case 'L': case 'D': {
          const list=[];
          while (pos+(k==='D'?4:2)<=end) {
            if (k==='N') list.push(u16());
            else if (k==='F') { list.push(dv.getInt16(pos,true));pos+=2; }
            else if (k==='L') { const v=u16();furthest=Math.max(furthest,v);list.push(base+v); }
            else { list.push(dv.getInt32(pos,true));pos+=4; }
          }
          ops.push({k,list});
          break;
        }
      }
    }
    if (short || (info.format.length && pos!==end)) errors.push(`${info.mn} at offset 0x${off.toString(16)} has operands of another length.`);
    insns.push({va:base+off,off,len:end-off,mn:info.mn,ops,info,...(info.size<0&&!info.format.length?{payload:bytes.slice(start,end)}:{})});
    pos=end;
  }
  return {insns,errors,padding};
}

export const slotName = v => (v<0?'var_':'arg_')+Math.abs(v).toString(16).toUpperCase();
export function operandText(ops) {
  return ops.map(o=>o.list?o.list.map(v=>o.k==='F'?slotName(v):'0x'+(v>>>0).toString(16).toUpperCase()).join(' ')
    :o.k==='a'?slotName(o.v):o.k==='l'?(o.target<0?'0x'+o.v.toString(16).toUpperCase():'0x'+o.target.toString(16).toUpperCase())
    :o.k==='s'||o.k==='c'?'pool['+o.v+']':o.k==='v'||o.k==='x'?'0x'+o.v.toString(16).toUpperCase()+' '+o.v2:String(o.v)).join(', ');
}

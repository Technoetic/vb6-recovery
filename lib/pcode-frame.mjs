// What a procedure's descriptor says about its frame: which slots are the
// programmer's variables, which are temporaries, and the types it releases.
const kinds={1:'String',2:'Variant',3:'Object'};
const vartypes={2:'Integer',3:'Long',4:'Single',5:'Double',6:'Currency',7:'Date',8:'String',9:'Object',11:'Boolean',12:'Variant',13:'Object',14:'record',15:'Object',17:'Byte'};
export const vartype=v=>vartypes[v&0xFFF]||'';

// The same list exists for a frame and for the data of a module or an instance.
export function cleanup(img, va) {
  const slots=new Map();
  if (!va || img.offsetOf(va)<0) return {slots,result:false};
  const size=img.u16(va), total=img.u16(va+6), end=va+size;
  const result=!!(img.u32(va+8)&0x01000000);
  if (size<12 || img.offsetOf(end-1)<0) return {slots,result:false};
  let at=va+12;
  for (let i=0;i<total && at+4<=end;i++) {
    const off=(img.u16(at)<<16)>>16, kind=img.u8(at+2), more=img.u8(at+3), entry={kind:kind&15,first:i===0};
    // Bit 5 adds the code range in which the variable needs its cleanup. An
    // array has room for it either way.
    at+=4+(more&0x20||(kind&15)===5?4:0);
    const record=p=>{ const type=img.u32(p);return img.offsetOf(type+3)>=0 ? img.u16(type+2) : 0; };
    if (kinds[kind&15]) entry.type=kinds[kind&15];
    else if ((kind&15)===6) entry.type='enumerator';
    else if ((kind&15)===9) { entry.type='record';entry.bytes=record(at);at+=20; }
    else if ((kind&15)===5 && more&1) {
      const rec=(img.u8(at)&15)===9;
      entry.array='dynamic';entry.type=rec?'record':kinds[img.u8(at)&15]||'';at+=rec?24:2;
    } else if ((kind&15)===5) {
      const rec=(img.u8(at)&15)===9 && (img.u16(at+26)&0x12)===0x12, h=at+(rec?24:8), dims=img.u16(h), features=img.u16(h+2);
      if (!dims || dims>60 || h+16+8*dims>end) break;
      entry.array='fixed';entry.size=img.u32(h+4);entry.header=h;
      entry.bounds=Array.from({length:dims},(_,k)=>{
        const p=h+16+8*k;return [img.u32(p+4)|0,(img.u32(p+4)+img.u32(p)-1)|0];
      }).reverse();
      at=h+16+8*dims;
      if (features&0x80) { entry.type=vartype(img.u32(at));at+=4; }
      else if (features&0x40) { entry.type='Object';at+=4; }
      else entry.type=rec||features&0x20?'record':features&0x100?'String':features&0x800?'Variant':features&0x600?'Object':'';
    } else break;
    slots.set(off,entry);
  }
  return {slots,result};
}
export function frameOf(img, proc) {
  const none={slots:new Map(),result:false};
  if (!proc.rtmi || img.offsetOf(proc.rtmi+0x18)<0) return {locals:none.slots,temps:none.slots,returns:false,lines:new Map()};
  const own=cleanup(img,proc.rtmi+0x18), temp=cleanup(img,proc.rtmi+img.u16(proc.rtmi+10));
  const lines=new Map(), offset=(img.u16(proc.rtmi+14)<<16)>>16;
  if (offset>0 && img.offsetOf(proc.rtmi+offset+1)>=0) {
    const table=proc.rtmi+offset, count=img.u16(table);
    if (img.offsetOf(table+1+4*count)>=0) for (let i=0;i<count;i++) lines.set(img.u16(table+2+4*i),img.u16(table+4+4*i));
  }
  return {locals:own.slots,temps:temp.slots,returns:own.result,lines};
}

const twins={Integer:'Boolean',Boolean:'Integer',Double:'Date',Date:'Double'};
// Votes from the instructions that load, store and use a variable. The width
// of a move alone says little; a typed operation says more. A type that rests
// on the width alone is not sure: two bytes hold an Integer or a Boolean.
export class Variable {
  constructor(name, more={}) { Object.assign(this,{name,votes:new Map(),strong:new Set(),must:new Map(),known:'',cls:null,array:null,asNew:''},more); }
  vote(type, weight=1) {
    if (!type) return;
    this.votes.set(type,(this.votes.get(type)||0)+weight);
    if (weight>=1) this.strong.add(type);
  }
  // Evidence that decides between types of one width: 3 is proof, 1 is likely.
  prove(type, weight=3) {
    if (!type || (this.must.get(type)||0)>=weight) return false;
    this.must.set(type,weight);
    return true;
  }
  add(other) {
    for (const [t,w] of other.must) this.prove(t,w);
    for (const [t,w] of other.votes) this.votes.set(t,(this.votes.get(t)||0)+w);
    for (const t of other.strong) this.strong.add(t);
  }
  sure() {
    if (this.known) return true;
    const t=this.type(), w=this.must.get(t), other=twins[t];
    return w ? (this.must.get(other)||0)<w && (w>2 || !this.strong.has(other)) : this.strong.has(t);
  }
  type() {
    if (this.known) return this.known;
    let best='', most=0;
    for (const [t,w] of this.must.size?this.must:this.votes) if (w>most) { best=t;most=w; }
    return best;
  }
}

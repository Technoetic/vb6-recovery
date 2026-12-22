// Builds the project's own parser fixture in memory: several objects, a few
// imports and hand-written procedure bodies. It is not a program. There is no
// entry point, no executable section, no subsystem and no real runtime behind
// the import names. Do not write one outside a temporary folder.
import {engine} from '../../lib/engine.mjs';

const BASE=0x400000;
// File offset equals RVA, so an address in a failed test is easy to look up.
const area={read:[0x1000,0x9000],code:[0x9000,0xf000],write:[0xf000,0x10000]};
const registers=['eax','ecx','edx','ebx','esp','ebp','esi','edi'];
const reg=name=>{
  const n=registers.indexOf(name);
  if (n<0) throw new Error('Unknown register '+name);
  return n;
};
const conditions={o:0,no:1,b:2,ae:3,e:4,ne:5,be:6,a:7,s:8,ns:9,l:12,ge:13,le:14,g:15};
const byte=n=>n&0xff;
const dword=n=>[byte(n),byte(n>>>8),byte(n>>>16),byte(n>>>24)];
export const word=n=>[byte(n),byte(n>>>8)];

// Just enough x86 to write a body by hand. Every jump uses its long form, so a
// length never depends on a distance. An operand is an address or a label name.
export class Code {
  constructor(image) {
    this.image=image;
    this.bytes=[];
    this.labels=new Map();
    this.fixes=[];
  }
  raw(...bytes) {this.bytes.push(...bytes);return this;}
  label(name) {
    if (this.labels.has(name)) throw new Error('Label used twice: '+name);
    this.labels.set(name,this.bytes.length);
    return this;
  }
  value(v) {
    if (typeof v==='string') {this.fixes.push({at:this.bytes.length,name:v,relative:false});v=0;}
    return this.raw(...dword(v));
  }
  relative(name) {
    this.fixes.push({at:this.bytes.length,name,relative:true});
    return this.raw(0,0,0,0);
  }
  slot(op,middle,offset) {
    return offset>=-128 && offset<128 ? this.raw(op,0x45|middle<<3,byte(offset))
      : this.raw(op,0x85|middle<<3,...dword(offset));
  }
  // The frame VB writes: saved stack pointer at ebp-14, error record at ebp-10.
  enter(record,size=0x60) {
    this.raw(0x55,0x8b,0xec,0x81,0xec,...dword(size),0x53,0x56,0x57).slot(0x89,4,-0x14);
    return record?this.set(-0x10,record):this;
  }
  leave(argumentBytes=0) {return this.raw(0x5f,0x5e,0x5b,0x8b,0xe5,0x5d,0xc2,...word(argumentBytes));}
  set(offset,v) {return this.slot(0xc7,0,offset).value(v);}
  store(offset,r) {return this.slot(0x89,reg(r),offset);}
  load(r,offset) {return this.slot(0x8b,reg(r),offset);}
  address(r,offset) {return this.slot(0x8d,reg(r),offset);}
  global(r,at) {return this.raw(0x8b,5|reg(r)<<3).value(at);}
  follow(r,from) {return this.raw(0x8b,reg(r)<<3|reg(from));}
  move(r,v) {return this.raw(0xb8+reg(r)).value(v);}
  push(v) {return registers.includes(v)?this.raw(0x50+reg(v)):this.raw(0x68).value(v);}
  compare(offset,n) {return this.slot(0x83,7,offset).raw(byte(n));}
  against(r,n) {return this.raw(0x83,0xf8|reg(r),byte(n));}
  jump(to,condition) {
    return condition?this.raw(0x0f,0x80|conditions[condition]).relative(to):this.raw(0xe9).relative(to);
  }
  runtime(name) {return this.raw(0xff,0x15).value(this.image.imported(name));}
  virtual(r,offset) {return this.raw(0xff,0x90|reg(r)).value(offset);}
  drop(n) {return this.raw(0x83,0xc4,byte(n));}
  jumpTable(r,at) {return this.raw(0xff,0x24,0x85|reg(r)<<3).value(at);}
  onError(n) {return this.push(n).runtime('__vbaOnError');}
  // One call through the object kept in a global cell, the way VB writes it.
  method(cell,offset) {
    return this.global('esi',cell).follow('edx','esi').push('esi').virtual('edx',offset);
  }
}

export class ImageBuilder {
  constructor({title='ReviewDemo',lcid=1042,pcode=false}={}) {
    this.data=Buffer.alloc(area.write[1]);
    this.next=Object.fromEntries(Object.entries(area).map(([k,[start]])=>[k,start]));
    this.pcode=pcode;
    this.title=title;
    this.lcid=lcid;
    this.objects=[];
    this.imports=[];
    this.later=[];
    this.where=new Map();
    // One slot per name, handed out in order of first use.
    this.table=this.reserve(128*4);
  }
  reserve(size,where='read',align=4) {
    const at=Math.ceil(this.next[where]/align)*align;
    if (at+size>area[where][1]) throw new Error('Fixture area is full: '+where);
    this.next[where]=at+size;
    return BASE+at;
  }
  put(va,bytes) {this.data.set(bytes,va-BASE);return va;}
  number(va,n) {this.data.writeUInt32LE(n>>>0,va-BASE);return va;}
  short(va,n) {this.data.writeUInt16LE(n,va-BASE);return va;}
  ansi(text) {
    const bytes=Buffer.from(text+'\0','latin1');
    return this.put(this.reserve(bytes.length),bytes);
  }
  // A literal carries its byte length in front, as a BSTR does.
  text(value) {
    const bytes=Buffer.from(value+'\0','utf16le');
    const at=this.reserve(bytes.length+4)+4;
    this.number(at-4,bytes.length-2);
    return this.put(at,bytes);
  }
  numbers(values) {
    const at=this.reserve(values.length*4);
    values.forEach((v,i)=>this.number(at+i*4,v));
    return at;
  }
  guid(text) {
    const h=text.replace(/[{}-]/g,'');
    const b=Buffer.from(h,'hex');
    return this.put(this.reserve(16),[b[3],b[2],b[1],b[0],b[5],b[4],b[7],b[6],...b.subarray(8)]);
  }
  cell() {return this.reserve(4,'write');}
  imported(name) {
    let i=this.imports.indexOf(name);
    if (i<0) i=this.imports.push(name)-1;
    if (i>126) throw new Error('Too many imports');
    return this.table+i*4;
  }
  // The jump through the import table that interpreted code calls.
  thunk(name) {return this.put(this.reserve(6,'code',16),[0xff,0x25,...dword(this.imported(name))]);}
  // A list of code addresses, filled in once the procedure has a place.
  targets(procedure,labels) {
    const at=this.reserve(labels.length*4);
    this.later.push(()=>labels.forEach((l,i)=>this.number(at+i*4,this.at(procedure,l))));
    return at;
  }
  // The native error record with its handler table directly behind it.
  errorRecord(procedure,{slot=0x10,exit,locals,temporaries,handlers=[]}) {
    const at=this.reserve(24+4+handlers.length*8);
    this.later.push(()=>{
      const place=l=>l?this.at(procedure,l):0;
      this.short(at,(exit?1:0)|(locals?2:0)|(temporaries?4:0)|(handlers.length?0x10:0));
      this.short(at+2,slot);
      [exit,locals,temporaries].forEach((l,i)=>this.number(at+4+i*4,place(l)));
      this.number(at+0x10,handlers.length?at+24:0);
      this.number(at+24,handlers.length);
      handlers.forEach((l,i)=>{this.number(at+28+i*8,i+1);this.number(at+32+i*8,place(l));});
    });
    return at;
  }
  // Address of a procedure, or of a label inside it. Known after build().
  at(procedure,label) {
    const p=this.where.get(procedure);
    if (!p || (label && !p.labels.has(label))) throw new Error('Unknown place '+procedure+'/'+label);
    return p.va+(label?p.labels.get(label):0);
  }
  // methods: [{key, name, body}]. A null entry leaves an empty slot. name is
  // null when the file would not hold one. body is bytes or code=>code.
  // controls: [{name, className, id, events: {Click: body}}].
  object({name,kind='Module',methods=[],controls=[],constants=[]}) {
    const o={name,kind,methods,controls,constants,info:this.reserve(0x38+0x40)};
    this.objects.push(o);
    return o;
  }
  body(key,body) {
    if (this.where.has(key)) throw new Error('Procedure key used twice: '+key);
    const code=typeof body==='function'?body(new Code(this)):new Code(this).raw(...body);
    const at=this.reserve(code.bytes.length,'code',16);
    code.fixes.forEach(({at:offset,name,relative})=>{
      if (!code.labels.has(name)) throw new Error('Unknown label '+name);
      const to=at+code.labels.get(name);
      code.bytes.splice(offset,4,...dword(relative?to-(at+offset+4):to));
    });
    this.where.set(key,{va:at,labels:code.labels});
    return this.put(at,code.bytes);
  }
  procedure(o,key,body) {
    if (!this.pcode) {
      const target=this.body(key,body);
      const stub=this.reserve(5);
      return this.put(stub,[0xe9,...dword(target-(stub+5))]);
    }
    // P-Code ends where its descriptor starts.
    const {bytes=body,argumentBytes=0,frame=32}=body;
    const at=this.reserve(bytes.length+0x20);
    const record=at+Math.ceil(bytes.length/4)*4;
    const start=this.put(record-bytes.length,bytes);
    this.number(record,o.info);
    [argumentBytes,frame,bytes.length].forEach((n,i)=>this.short(record+4+i*2,n));
    this.where.set(key,{va:start,labels:new Map()});
    return record;
  }
  build() {
    // The compiler writes code in object order. Module attribution relies on it.
    for (const o of this.objects) {
      const stubs=o.methods.map(m=>m?this.procedure(o,m.key||m.name,m.body):0);
      const table=this.numbers(stubs.length?stubs:[0]);
      if (o.constants.length) {
        this.short(o.info+0x28,o.constants.length);
        this.number(o.info+0x34,this.numbers(o.constants));
      }
      if (this.pcode) {
        this.short(o.info+0x20,stubs.length);
        this.number(o.info+0x24,table);
      }
      if (o.kind==='Module') continue;
      const extra=o.info+0x38;
      if (!this.pcode) {
        this.short(extra+0x28,stubs.length);
        this.number(extra+0x30,table);
      }
      const list=this.reserve(Math.max(1,o.controls.length)*0x28);
      this.number(extra+0x20,o.controls.length);
      this.number(extra+0x24,list);
      o.controls.forEach((c,i)=>this.control(o,c,list+i*0x28));
    }
    this.finish();
    return this.data;
  }
  control(o,{name,className,id,events={}},at) {
    const known=engine().classByName(className);
    if (!known?.eventsGuid) throw new Error('No event interface for '+className);
    const table=this.reserve(0x18+known.events.length*4);
    for (const [event,body] of Object.entries(events)) {
      const slot=known.events.indexOf(event);
      if (slot<0) throw new Error('Unknown event '+event);
      this.number(table+0x18+slot*4,this.procedure(o,name+'_'+event,body));
    }
    this.short(at+2,known.events.length);
    this.number(at+8,this.guid(known.eventsGuid));
    this.short(at+0x0c,id);
    this.number(at+0x18,table);
    this.number(at+0x20,this.ansi(name));
  }
  finish() {
    const names=this.imports.map(n=>{
      const at=this.reserve(n.length+3,'read',2);
      this.put(at+2,Buffer.from(n,'latin1'));
      return at-BASE;
    });
    names.forEach((n,i)=>this.number(this.table+i*4,n));
    const descriptor=this.reserve(40);
    if (names.length) {
      this.number(descriptor+12,this.ansi('MSVBVM60.DLL')-BASE);
      this.number(descriptor+16,this.table-BASE);
    }
    const header=this.reserve(0x80+65), info=this.reserve(0x240), table=this.reserve(0x54);
    const list=this.reserve(this.objects.length*0x30);
    this.put(header,Buffer.from('VB5!'));
    this.number(header+0x24,this.lcid);
    this.number(header+0x30,info);
    this.number(header+0x64,0x80);
    this.put(header+0x80,Buffer.from(this.title.slice(0,64),'latin1'));
    this.number(info,500);
    this.number(info+4,table);
    this.number(info+0x0c,BASE+area.code[0]);
    this.number(info+0x10,BASE+this.next.code);
    this.number(info+0x20,this.pcode?0:BASE+area.code[0]);
    this.short(table+0x2a,this.objects.length);
    this.short(table+0x2c,this.objects.length);
    this.number(table+0x30,list);
    this.objects.forEach((o,i)=>{
      const at=list+i*0x30;
      this.number(at,o.info);
      if (o.kind==='Module') {
        // The first module owns the writable cells.
        if (o===this.objects.find(q=>q.kind==='Module')) this.number(at+0x10,BASE+area.write[0]);
      }
      this.number(at+0x18,this.ansi(o.name));
      this.number(at+0x1c,o.methods.length);
      this.number(at+0x20,this.numbers(o.methods.length?o.methods.map(m=>m?.name?this.ansi(m.name):0):[0]));
      this.number(at+0x28,{Module:0,Class:2,Form:0x82}[o.kind]);
    });
    for (const fill of this.later) fill();
    this.portable(descriptor);
  }
  portable(descriptor) {
    const d=this.data, p=0x80, optional=p+24, sections=optional+224;
    d.write('MZ',0,'latin1');
    d.writeUInt32LE(p,60);
    d.write('PE',p,'latin1');
    d.writeUInt16LE(0x14c,p+4);
    d.writeUInt16LE(2,p+6);
    d.writeUInt16LE(224,p+20);
    d.writeUInt16LE(0x10b,optional);
    d.writeUInt32LE(BASE,optional+28);
    d.writeUInt32LE(d.length,optional+56);
    d.writeUInt32LE(16,optional+92);
    if (this.imports.length) {
      d.writeUInt32LE(descriptor-BASE,optional+104);
      d.writeUInt32LE(40,optional+108);
    }
    // Neither section is executable, so no loader could start anything here.
    [['.sample',area.read[0],area.write[0],0x40000040],['.data',...area.write,0xc0000040]].forEach(([name,from,to,flags],i)=>{
      const at=sections+i*40;
      d.write(name,at,'latin1');
      [to-from,from,to-from,from].forEach((n,k)=>d.writeUInt32LE(n,at+8+k*4));
      d.writeUInt32LE(flags>>>0,at+36);
    });
  }
}

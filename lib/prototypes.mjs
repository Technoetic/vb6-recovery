import {readFileSync} from 'node:fs';
import {addr} from './files.mjs';
import {cleanLibrary,decodeName,engine,sourceName} from './engine.mjs';

// Declarations recovered from the file itself.
//
// f.signature = {
//   kind: 'Sub' | 'Function' | 'Property Get' | 'Property Let' | 'Property Set',
//   scope: 'Public' | 'Private' | 'Friend',
//   params: [{name, type, byRef, optional, paramArray, default, offset}],
//   returns: type name or '',
//   basis: 'type-record' | 'event-interface' | 'frame',
//   note: what the file does not record, or undefined,
// }
// An empty type means that the file does not name it.
const kinds=['Sub','Property Get','Property Let','Property Set'];
const scalars={3:'Boolean',5:'Byte',6:'Integer',8:'Long',0xa:'Single',0xb:'Double',0xc:'Date',0xd:'Currency',
  0xf:'Variant',0x10:'String',0x1a:'Long',0x1b:'Object'};
const described=new Set([0x11,0x13,0x14,0x1c,0x1d]);
const interfaces={
  '{A4C46780-499F-101B-BB78-00AA00383CBB}':'Collection',
  '{BEF6E003-A874-101A-8BBA-00AA00300CAB}':'StdFont',
  '{7BF80981-BF32-101A-8BBB-00AA00300CAB}':'StdPicture',
  '{00000000-0000-0000-C000-000000000046}':'IUnknown',
  '{41A7D760-6018-11CF-9016-00AA0068841E}':'DataObject',
  '{CBB76011-C508-11D1-A3E3-00A0C90AEA82}':'AsyncProperty',
  '{C4D651F2-7697-11D1-A1E9-00A0C90F2731}':'EventInfo',
};
// First user slot of each object's vtable. The engine gives three designers the Form value.
const bases={Class:0x1c,Form:0x6f8,MDIForm:0x6f8,UserControl:0x7a4,UserDocument:0x770,PropertyPage:0x710};
const reserved=new Set(('And As Boolean ByRef Byte ByVal Call Case Const Currency Date Declare Dim Do Double Each Else ElseIf '+
  'Empty End Enum Eqv Erase Event Exit False For Friend Function Get GoSub GoTo If Imp Implements In Integer Is Let Like Long '+
  'Loop LSet Me Mod New Next Not Nothing Null On Option Optional Or ParamArray Preserve Print Private Property Public '+
  'RaiseEvent ReDim Rem Resume Return RSet Select Set Single Static Stop String Sub Then To True Type Until Variant '+
  'Wend While With WithEvents Xor').toUpperCase().split(' '));
const identifier=n=>typeof n==='string' && n.length<256 && /^\p{L}[\p{L}\p{N}_]*$/u.test(n);
const usable=n=>identifier(n) && !reserved.has(n.toUpperCase());
const slot=n=>'arg_'+n.toString(16).toUpperCase();
const slotsOf=p=>p.byRef||p.array ? 1 : /^(?:Double|Date|Currency)$/.test(p.type) ? 2 : p.type==='Variant' ? 4 : 1;

// Event slots of the designers. The engine numbers them without the gaps.
const designer=['Click','DblClick','GotFocus','KeyDown','KeyPress','KeyUp','LostFocus','MouseDown','MouseMove','MouseUp',
  'Paint','Initialize','Terminate','OLEDragOver','OLEDragDrop','OLEGiveFeedback','OLEStartDrag','OLESetData','OLECompleteDrag'];
const storage=['WriteProperties','ReadProperties','InitProperties','AsyncReadComplete','EnterFocus','ExitFocus','Show','Hide'];
const at=(start,names)=>Object.fromEntries(names.map((n,i)=>[start+i,n]));
const eventSlots={
  MDIForm:at(12,designer),
  UserControl:{...at(0,['DragDrop','DragOver']),7:'Resize',...at(12,designer),...at(31,storage),
    ...at(39,['AmbientChanged','AccessKeyPress','AsyncReadProgress','GetDataMember','HitTest'])},
  UserDocument:{...at(0,['DragDrop','DragOver']),7:'Resize',...at(12,designer),...at(31,storage),39:'Scroll',41:'AsyncReadProgress'},
  PropertyPage:{...at(0,['DragDrop','DragOver']),...at(12,designer),...at(31,['ApplyChanges','SelectionChanged','EditProperty'])},
};
// Slots 0-8 of a hosted control belong to its container.
const container={0:['GotFocus',[]],1:['LostFocus',[]],
  6:['DragDrop',['Source As Control**','X As Single*','Y As Single*']],
  7:['DragOver',['Source As Control**','X As Single*','Y As Single*','State As Integer*']],
  8:['Validate',['Cancel As Boolean*']]};

// OLE_XPOS_PIXELS to OLE_YSIZE_HIMETRIC are Long, but the container converts a
// value passed ByVal and VB declares the handler's parameter As Single.
const coordinate=/^\{6650430[2-9]-BE0F-101A-8BBB-00AA00300CAB\}$/i;

const caches=new WeakMap();
function cache(s, cp) {
  let c=caches.get(s);
  if (!c) caches.set(s,c={cp,types:new Map()});
  if (cp) c.cp=cp;
  return c;
}

function interfaceName(s, va) {
  const {img}=s;
  if (!mapped(img,va,12) || !mapped(img,img.u32(va+4),16)) return '';
  const iid=img.guid(img.u32(va+4)).toUpperCase();
  if (interfaces[iid]) return interfaces[iid];
  const {VB_CLASSES_BY_NAME,INTERFACES_BY_GUID}=engine();
  const found=Object.values(VB_CLASSES_BY_NAME).filter(c=>c.ifaceGuid?.toUpperCase()===iid);
  const cls=found.find(c=>c.lib==='VB')||found[0];
  if (cls) return cls.lib==='VB' ? cls.name : cls.lib+'.'+cls.name;
  const face=INTERFACES_BY_GUID[iid], name=face?.name.replace(/^_/,'');
  if (!usable(name)) return '';
  const lib=img.u32(va), text=mapped(img,lib,0x28) && mapped(img,img.u32(lib+0x14),1) ? img.cstr(img.u32(lib+0x14),64) : '';
  return identifier(text) ? text+'.'+name : name;
}

const mapped=(img,a,n)=>a>0 && img.isMapped(a) && img.isMapped(a+n-1);
// One type-list record. Returns null when any field does not fit.
export function readRecord(s, va, cp='cp1252') {
  const {img}=s;
  if (!mapped(img,va,0x21)) return null;
  const head=img.u8(va), flags=img.u8(va+1), offset=img.u16(va+2), memid=img.u32(va+0xc);
  const count=head>>2, returnsValue=!!(flags&1), paramArray=flags>>2===0x3f;
  const event=!(memid>>>16);
  if (flags&2 || img.u16(va+6) || img.u8(va+0x20)!==(event?0:0x1e) || count<+returnsValue) return null;
  if (event ? !memid || offset!==0xffff || head&3 || returnsValue
    : ![0x6003,0x6803].includes(memid>>>16) || (memid>>>16===0x6803)!==!!(head&3) || offset&2) return null;
  const types=[];
  for (let i=0,at=0x21;i<count;i++) {
    if (!mapped(img,va+at,1)) return null;
    const code=img.u8(va+at), base=code&0x1f;
    at++;
    const t={byRef:!!(code&0x20),array:!!(code&0x40),optional:!!(code&0x80),type:scalars[base]||''};
    if (described.has(base)) {
      at=(at+3)&~3;
      if (!mapped(img,va+at,4)) return null;
      const to=img.u32(va+at);
      at+=4;
      if (base===0x13) {
        const o=s.project.objects.find(q=>q.infoVA===to);
        if (!o) return null;
        const name=caches.get(s)?.names?.get(o.index) ?? sourceName(s,o.name,cp);
        t.type=usable(name) ? name : '';
      } else if (base===0x14) t.type=recordName(s,to);
      else if (base!==0x11) t.type=interfaceName(s,to);
      if (!t.type) t.code=base;
    } else if (!t.type) return null;
    else if (t.array) at=(at+3)&~3;
    types.push(t);
  }
  const result=returnsValue ? types.pop() : null;
  if (result && (!result.byRef || result.optional)) return null;
  const list=img.u32(va+0x10);
  if (types.length && !mapped(img,list,4*types.length)) return null;
  const names=types.map((_,i)=>{ const p=img.u32(list+4*i); return mapped(img,p,1) ? decodeName(img.cstr(p,256),cp) : ''; });
  if (names.some(n=>n && !identifier(n))) return null;
  const kind=!(head&3) && returnsValue ? 'Function' : kinds[head&3];
  if ((kind==='Property Get')!==returnsValue && head&3 || /Let|Set/.test(kind) && !types.length) return null;
  const last=types.at(-1);
  if (paramArray && !(last?.array && last.type==='Variant')) return null;
  let place=0xc;
  const params=types.map((t,i)=>{
    const p={name:names[i],type:t.type+(t.array?'()':''),byRef:t.byRef,optional:t.optional && !(paramArray && t===last),
      paramArray:paramArray && t===last,default:undefined,offset:place};
    if (t.code) p.code=t.code;
    place+=4*slotsOf(t);
    return p;
  });
  // The last value of a property procedure is often unnamed.
  if (/Let|Set/.test(kind) && !params.at(-1).name && !names.some(n=>/^RHS$/i.test(n))) params.at(-1).name='RHS';
  if (!defaults(img,img.u32(va+8),params,flags)) return null;
  const missing=[...params.filter(p=>!p.type).map(p=>p.name||slot(p.offset)),...result && !result.type ? ['the result'] : []];
  return {kind,params,returns:result ? result.type+(result.array?'()':'') : '',basis:'type-record',va,
    offset:event ? -1 : offset&~3,exposed:!!(offset&1),target:img.u16(va+4),memid,bytes:place-8+(result?4:0),
    ...missing.length ? {note:'type not recorded: '+missing.join(', ')} : {}};
}

const literal=n=>{ const t=String(n); return Number.isInteger(n) || /[.e]/i.test(t) ? t : ''; };
const vbDouble=(n,suffix)=>Number.isFinite(n) ? literal(n).toUpperCase()+(Number.isInteger(n) && !/E/i.test(literal(n)) ? suffix : '') : '';
// Read the stored defaults and hand them to the optional parameters in order.
// A parameter without a stored value keeps `default` undefined.
function defaults(img, header, params, flags) {
  const open=params.filter(p=>p.optional);
  if (!header) return true;
  if (!open.length || !mapped(img,header,8)) return false;
  const size=img.u32(header), from=img.u32(header+4);
  if (!size || size>65536 || !mapped(img,from,size)) return false;
  const values=[];
  for (let at=0;at+2<=size;) {
    const vt=img.u16(from+at), p=from+at+2, room=size-at-2;
    if (!vt && room<4) break;
    const width={2:2,3:4,4:4,5:8,6:8,7:8,8:2,10:4,11:2,17:2}[vt];
    if (!width || width>room) return false;
    at+=2+width;
    let text;
    if (vt===8) {
      const n=2*img.u16(p);
      if (n>room-2) return false;
      const raw=Buffer.from(Array.from({length:n},(_,i)=>img.u8(p+2+i))).toString('utf16le');
      text=/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(raw) ? '' : '"'+raw.replaceAll('"','""')+'"';
      at+=n;
    } else if (vt===2) text=String(img.i16(p));
    else if (vt===3) text=String(img.i32(p));
    else if (vt===11) text=img.u16(p) ? 'True' : 'False';
    else if (vt===17) text=String(img.u8(p));
    else if (vt===4||vt===5||vt===7) {
      const b=Buffer.from(Array.from({length:width},(_,i)=>img.u8(p+i)));
      text=vt===4 ? vbDouble(Number(b.readFloatLE().toPrecision(7)),'!') : vbDouble(b.readDoubleLE(),'#');
      if (vt===7 && text) text='CDate('+text+')';
    } else if (vt===6) {
      const v=(BigInt(img.i32(p+4))<<32n)+BigInt(img.u32(p)), abs=v<0n?-v:v;
      text=(v<0n?'-':'')+abs/10000n+(abs%10000n ? '.'+String(abs%10000n).padStart(4,'0').replace(/0+$/,'') : '')+'@';
    } else text='';
    values.push({vt,text});
  }
  const type={2:'Integer',3:'Long',4:'Single',5:'Double',6:'Currency',7:'Date',8:'String',11:'Boolean',17:'Byte'};
  const fits=(p,v)=>p.type===type[v.vt] || p.type==='Variant';
  // The header counts the Variants that have no stored value.
  const chosen=values.length===open.length ? open :
    open.length-values.length===flags>>2 ? open.filter(p=>p.type!=='Variant') : [];
  if (chosen.length!==values.length || !chosen.every((p,i)=>fits(p,values[i]))) {
    for (const p of open) p.unknownDefault=true;
    return true;
  }
  chosen.forEach((p,i)=>{ if (values[i].text) p.default=values[i].text; else p.unknownDefault=true; });
  return true;
}

// An ActiveX project carries its own type library. It names events and records.
function library(s) {
  const c=cache(s);
  if (c.library===undefined) {
    c.library=null;
    if (s.img.resources?.some(r=>String(r.type).toUpperCase()==='TYPELIB')) {
      try { c.library=cleanLibrary(s,engine().loadTypeLibFromFile(s.img.bytes),c.cp); } catch { /* names stay unknown */ }
    }
  }
  return c.library;
}
function recordName(s, va) {
  const {img}=s;
  if (!mapped(img,va,0x14) || !mapped(img,img.u32(va+4),16)) return '';
  const id=img.guid(img.u32(va+4)).toUpperCase();
  const name=library(s)?.types.find(t=>t.guid?.toUpperCase()===id)?.name;
  return usable(name) ? name : '';
}

const descriptor=(s,o)=>{
  const {img}=s;
  const p=o.kind!=='Module' && mapped(img,o.infoVA,0x38) ? img.u32(o.infoVA+0xc) : 0;
  return mapped(img,p,0x40) && img.u32(p+4)===o.infoVA ? p : 0;
};
// Records by position in the object's method table.
function methodRecords(s, o, cp) {
  const {img}=s, p=descriptor(s,o), n=o.methodCount;
  if (!p || !(n>0 && n<65536)) return [];
  const list=img.u32(p+0x18);
  if (!mapped(img,list,4*n)) return [];
  const base=bases[o.kind] ?? o.vtableBase, seen=new Set();
  return Array.from({length:n},(_,i)=>{
    const va=img.u32(list+4*i);
    const r=va ? readRecord(s,va,cp) : null;
    if (!va) return null;
    const position=r && r.offset>=base ? (r.offset-base)/4 : -1;
    if (position<0 || o.methodTableCount && position>=o.methodTableCount || seen.has(position)) return {bad:true};
    seen.add(position);
    return {...r,position,name:o.methodNames[i],scope:r.exposed && r.target===0xffff ? 'Public' : 'Private'};
  });
}

export function eventNames(s) {
  const c=cache(s);
  if (c.events) return c.events;
  const {img}=s, out=c.events=new Map(), sources=new Map();
  for (const o of s.project.objects) {
    const p=descriptor(s,o), n=p ? img.u16(p+0x12) : 0, list=p ? img.u32(p+0x24) : 0;
    if (!n || n>4096 || !mapped(img,list,4*n)) continue;
    const own=new Map();
    for (let i=0;i<n;i++) {
      const r=readRecord(s,img.u32(list+4*i),c.cp);
      if (r && r.offset<0 && r.memid<=n && !own.has(r.memid)) own.set(r.memid,{name:'',params:r.params,basis:'',va:r.va,note:r.note});
    }
    out.set(o.index,own);
    const count=img.u32(o.infoVA+0x48), ids=img.u32(o.infoVA+0x4c);
    for (let i=0;i<count && i<16 && mapped(img,ids+4*i,4);i++) {
      const id=img.u32(ids+4*i);
      if (mapped(img,id,16)) sources.set(img.guid(id).toUpperCase(),o);
    }
  }
  const put=(o,number,name,basis)=>{
    const e=o && out.get(o.index)?.get(number);
    if (!e || !usable(name) || e.basis==='conflict') return;
    if (!e.name) Object.assign(e,{name,basis});
    else if (e.name.toUpperCase()!==name.toUpperCase()) Object.assign(e,{name:'',basis:'conflict'});
  };
  const types=library(s)?.types || [];
  for (const t of types.filter(t=>t.kind==='coclass')) {
    const o=s.project.objects.find(o=>o.name.toUpperCase()===t.name.toUpperCase());
    const source=t.impls.find(i=>(i.flags&3)===3);
    const face=source && types.find(q=>q.guid && q.guid===source.guid);
    for (const f of face?.funcs || []) {
      put(o,f.memid,f.name,'type-library');
      const params=out.get(o?.index)?.get(f.memid)?.params;
      if (params?.length===f.params.length) params.forEach((p,i)=>{
        if (p.byRef) return;
        if (coordinate.test(f.params[i].type)) p.converted='Single';
        else if (p.type==='Long' && f.params[i].type==='Imported') p.alias=true;
      });
    }
  }
  // A handler of "WithEvents x As Class" is named x_Event, and its record keeps
  // the slot of the event it handles. The first event has slot 0x1C.
  for (const o of s.project.objects) for (const r of methodRecords(s,o,c.cp)) {
    if (!r || r.bad || r.target===0xffff || r.kind!=='Sub' || !r.name) continue;
    const ctl=o.controls.filter(k=>r.name.toUpperCase().startsWith(k.name.toUpperCase()+'_'))
      .sort((a,b)=>b.name.length-a.name.length)[0];
    const source=ctl && sources.get(ctl.eventGuid.toUpperCase()), number=(r.target-0x18)/4;
    const e=source && out.get(source.index)?.get(number);
    if (e && same(e.params,r.params)) put(source,number,r.name.slice(ctl.name.length+1),'handler-name');
  }
  return out;
}
const same=(a,b)=>a.length===b.length && a.every((p,i)=>p.type===b[i].type && p.byRef===b[i].byRef);

// Event parameters in the engine's tables: "Name As Type", where "*" marks a pointer.
function eventSignature(list, lib, bytes) {
  let place=0xc;
  const params=list.map(text=>{
    const [,name,raw]=text.match(/^(\S+) As (.*?)$/) || [,'',''];
    const stars=raw.length-raw.replace(/\*+$/,'').length;
    let type=raw.replace(/\*+$/,''), array='';
    if (type.endsWith('()')) { type=type.slice(0,-2); array='()'; }
    const plain=/^(?:Boolean|Byte|Integer|Long|Single|Double|Date|Currency|Variant|String|Object)$/.test(type);
    // An object is a pointer already, so one star still means ByVal.
    const byRef=!!array || stars>(plain?0:1);
    if (type==='Imported' && stars===2 && name==='PropBag') type='PropertyBag';
    else if (coordinate.test(type) && !byRef) type='Single';
    else if (type.startsWith('{')) type=interfaces[type.toUpperCase()] || '';
    else if (type==='Imported') type='';
    else if (!plain && type!=='Control' && lib && lib!=='VB') type=lib+'.'+type;
    const p={name:usable(name)?name:'',type:type+array,byRef,optional:false,paramArray:false,default:undefined,offset:place};
    place+=4*slotsOf({...p,array});
    return p;
  });
  if (bytes!==place-8) return null;
  const missing=params.filter(p=>!p.type).map(p=>p.name||slot(p.offset));
  return {kind:'Sub',scope:'Private',params,returns:'',basis:'event-interface',
    ...missing.length ? {note:'type not recorded: '+missing.join(', ')} : {}};
}
const indexed=(s,f,c)=>c.isArray || !!s.forms.get(f.obj)?.controls.some(q=>q.name.toUpperCase()===c.name.toUpperCase() && q.arrayIndex!=null);

function rename(s, o, f, name) {
  if (!usable(name) || f.name===name) return;
  f.name=name;
  f.fullName=o.name+'.'+name;
  const code=s.pcode.get(f.va);
  if (code) Object.assign(code,{name,fullName:f.fullName});
}
const taken=(s,f,name)=>s.an.funcs.some(q=>q!==f && q.obj===f.obj && q.name.toUpperCase()===name.toUpperCase());

function bindHandler(s, o, f) {
  const c=o.controls.find(c=>c.name===f.ctl);
  if (!c) return;
  const event=c.events.find(e=>e.name===f.event);
  const set=name=>{
    const full=(eventSlots[c.className] ? c.className : c.name)+'_'+name;
    if (f.name!==full && taken(s,f,full)) return false;
    rename(s,o,f,full);
    if (event) event.name=name;
    f.event=name;
    const code=s.pcode.get(f.va);
    if (code) code.event=name;
    return true;
  };
  const slots=c.libName==='VB' ? eventSlots[c.className] : undefined;
  if (slots && slots[event?.slot] && slots[event.slot]!==f.event) set(slots[event.slot]);
  const index=indexed(s,f,c) ? ['Index As Integer*'] : [];
  if (f.eventParams) {
    // enrich() already put the index in front of a list from a type library.
    const list=f.eventParams[0]==='Index As Integer' ? ['Index As Integer*',...f.eventParams.slice(1)] : f.eventParams;
    f.signature=eventSignature(list,c.libName || library3(s,c),f.argBytes) || undefined;
    return;
  }
  const source=s.project.objects.find(q=>q.kind==='UserControl' && q.name===c.className);
  if (source && event && event.slot<9 && container[event.slot]) {
    const [name,list]=container[event.slot], sig=eventSignature([...index,...list],'',f.argBytes);
    if (sig && set(name)) f.signature=sig;
    return;
  }
  if (source && event && event.slot>=9) {
    const e=eventNames(s).get(source.index)?.get(event.slot-8);
    if (!e) return;
    const shift=index.length*4, bytes=e.params.reduce((n,p)=>n+4*slotsOf({...p,array:p.type.endsWith('()')}),4+shift);
    if (bytes!==f.argBytes) return;
    if (e.name) set(e.name);
    const alias=e.params.filter(p=>p.alias).map(p=>p.name).join(', ');
    f.signature={kind:'Sub',scope:'Private',returns:'',basis:'event-interface',
      note:[e.note,alias && 'an unread alias of Long: '+alias].filter(Boolean).join('; ')||undefined,
      params:[...index.length ? [{name:'Index',type:'Integer',byRef:true,optional:false,paramArray:false,default:undefined,offset:0xc}] : [],
        ...e.params.map(p=>({...p,type:p.converted||p.type,offset:p.offset+shift}))]};
    return;
  }
  const {VB_CLASSES_BY_NAME}=engine();
  const cls=VB_CLASSES_BY_NAME[c.className], list=cls?.eventParams[cls.events.indexOf(f.event)];
  if (list) f.signature=eventSignature([...index,...list],cls.lib,f.argBytes) || undefined;
}
// The library of a bound control when its event id belongs to the project.
function library3(s, c) {
  return s.project.components.find(k=>k.raw?.includes(c.eventGuid))?.libName?.split('.')[0] || '';
}

let opcodes;
const table=()=>opcodes ??= JSON.parse(readFileSync(new URL('../vendor/pcode-opcodes.json',import.meta.url),'utf8')).tables;
// Visit [address of the operands, mnemonic, operand format]. Up to three bytes of
// padding follow the last exit. A malformed procedure ends the walk with false.
function walk(img, p, visit) {
  const end=p.va+p.size;
  let exited=false;
  for (let a=p.va;a<end;) {
    if (exited && end-a<4) return true;
    const lead=img.u8(a)>=0xfb ? 1 : 0, row=table()[lead ? img.u8(a)-0xfa : 0]?.[img.u8(a+lead)];
    if (!row || !row[0]) return false;
    exited=row[1].startsWith('ExitProc');
    visit(a+lead+1,row[1],row[2]);
    a+=lead+(row[0]<0 ? 3+img.u16(a+lead+1) : row[0]);
  }
  return true;
}
// The procedure descriptor behind a method, thunk or pool entry.
function entry(img, va, known) {
  if (known.has(va)) return known.get(va);
  if (!mapped(img,va,16)) return undefined;
  for (let i=0;i<12;i++) if (img.u8(va+i)===0xba && known.has(img.u32(va+i+1))) return known.get(img.u32(va+i+1));
  return undefined;
}
// What the exit instruction and the callers prove about a procedure without a record.
function frames(s, known) {
  const {img}=s, facts=new Map(), callers=new Map(), result=new Set();
  for (const p of s.pcode.values()) {
    const exits=new Set();
    const complete=walk(img,p,(at,name,format)=>{
      // [ebp-0x88] holds the result of a Long, String or object function.
      if (/^%a/.test(format) && img.i16(at)===-0x88) result.add(p.va);
      if (name.startsWith('ExitProc')) {
        const frame=name.startsWith('ExitProcFrame')?2:0;
        const pointer=/CbHresult$/.test(name) ? img.i16(at+frame) : 0;
        const size=/CbHresult$/.test(name) ? img.u16(at+frame+2) : /Cb(?:Stack)?$/.test(name) ? img.u16(at+frame) : 0;
        exits.add([name,size,pointer].join('/'));
      } else if (/^ImpAdCall(?!Hresult|NonVirt)/.test(name)) {
        const pool=p.constPool+4*img.u16(at+(name==='ImpAdCallCbFrame'?2:0));
        const target=mapped(img,pool,4) ? entry(img,img.u32(pool),known) : undefined;
        if (target===undefined) return;
        if (!callers.has(target)) callers.set(target,new Set());
        callers.get(target).add(name);
      }
    });
    if (complete && exits.size===1) facts.set(p.va,[...exits][0].split('/'));
  }
  return {facts,callers,result};
}
const words=n=>n+(n===1?' byte':' bytes');
function frameSignature(s, f, o, {facts,callers,result}) {
  const fact=facts.get(f.va);
  if (!fact || f.argBytes%4 || f.argBytes<4) return undefined;
  const exit=fact[0], size=+fact[1], object=o && o.kind!=='Module';
  let first=0xc, last=f.argBytes+4, kind='Function', returns='', note;
  if (object) {
    if (/CbHresult$/.test(exit)) {
      if (+fact[2]!==last) return undefined;
      last-=4;
      returns={1:'Byte',16:'Variant'}[size]||'';
      if (exit.startsWith('ExitProcFrame')) returns='';
      note=returns ? undefined : 'result of '+words(size)+', type not recorded';
    } else if (exit==='ExitProcHresult') kind='Sub';
    else return undefined;
  } else if (exit==='ExitProc') {
    const used=[...callers.get(f.va)||[]];
    if (used.length && used.every(n=>n==='ImpAdCallFPR4') || f.kind==='main') kind='Sub';
    else if (used.some(n=>n!=='ImpAdCallFPR4')) note='result of 4 bytes, type not recorded';
    else {
      kind=result.has(f.va) ? 'Function' : 'Sub';
      note='no call shows whether it returns a value';
    }
  } else if (/^ExitProc(?:Frame)?Cb$/.test(exit)) {
    // [ebp+0xC] is the hidden result pointer.
    first=0x10;
    returns=exit==='ExitProcCb' && size===16 ? 'Variant' : '';
    note=returns ? undefined : 'result of '+words(size)+', type not recorded';
  } else {
    returns={ExitProcUI1:'Byte',ExitProcR4:'Single',ExitProcCy:'Currency',ExitProcStr:'String'}[exit]||'';
    note=returns ? undefined : {ExitProcI2:'result is Integer or Boolean',ExitProcR8:'result is Double or Date'}[exit]||'result type not recorded';
  }
  const params=[];
  for (let at=first;at<=last;at+=4) params.push({name:slot(at),type:'',byRef:true,optional:false,paramArray:false,default:undefined,offset:at});
  if (params.length) note=[note,'parameter types not recorded'].filter(Boolean).join('; ');
  return {kind,scope:object?'Private':'Public',params,returns,basis:'frame',note};
}

export function applyPrototypes(s, groups, cp) {
  // Class names in declarations must match the names of the written files.
  cache(s,cp).names=new Map(groups.map(g=>[g.o.index,g.name]));
  const {img,project}=s;
  const known=new Map([...s.pcode.values()].map(p=>[p.rtmi,p.va]));
  for (const o of project.objects) {
    if (o.kind==='Module') continue;
    const base=bases[o.kind], delta=base===undefined || !o.vtableBase ? 0 : base-o.vtableBase;
    if (delta) {
      o.vtableBase=base;
      for (const m of [...o.methods||[],...o.accessors||[]]) m.vtableOffset+=delta;
      for (const f of s.an.funcs) if (f.obj===o.index && f.vtableOffset!==undefined) f.vtableOffset+=delta;
    }
    const records=methodRecords(s,o,cp), good=records.filter(r=>r && !r.bad);
    // Native method tables hold public procedures first, while names and
    // records keep the source order. Only the vtable offset joins them.
    const native=!s.pcode.size, slots=new Map((o.methods||[]).map(m=>[m.tableIndex,m]));
    const consistent=native && good.length && good.length===records.filter(Boolean).length && good.every(r=>slots.has(r.position));
    if (consistent) {
      const named=new Map(good.map(r=>[r.position,r])), wrong=new Set(o.methodNames.filter(Boolean).map(n=>o.name+'.'+n));
      for (const m of o.methods) {
        const r=named.get(m.tableIndex), f=s.an.funcByVA.get(m.targetVA);
        m.name=r?.name||null;
        if (!f || f.obj!==o.index) continue;
        if (f.aliases) f.aliases=f.aliases.filter(a=>!wrong.has(a));
        if (!r?.name && f.kind==='method' && f.methodIndex===m.index && wrong.has(o.name+'.'+f.name)) {
          const name='Proc_'+o.index+'_'+m.index+'_'+m.targetVA.toString(16).toUpperCase();
          rename(s,o,f,name);
        }
      }
    }
    records.forEach((r,i)=>{
      if (!r || r.bad) return;
      let f;
      if (native) f=consistent ? s.an.funcByVA.get(slots.get(r.position).targetVA) : undefined;
      else if (i<o.pcodeMethodCount && mapped(img,o.pcodeMethodsVA+4*i,4)) f=s.an.funcByVA.get(entry(img,img.u32(o.pcodeMethodsVA+4*i),known));
      if (!f || f.obj!==o.index || f.signature || f.argBytes && f.argBytes!==r.bytes) return;
      const {kind,scope,params,returns,basis,note,va}=r;
      f.signature={kind,scope,params,returns,basis,note,va};
      if (!r.name || !usable(r.name)) return;
      const before=f.name;
      rename(s,o,f,r.name);
      if (f.kind==='event') {
        // An implemented member or a WithEvents handler that the engine numbered.
        const c=o.controls.find(c=>c.name===f.ctl);
        if (!c || !r.name.toUpperCase().startsWith(c.name.toUpperCase()+'_')) return;
        const member=r.name.slice(c.name.length+1), e=c.events.find(e=>e.name===f.event);
        if (e) e.name=member;
        f.event=member;
        const code=s.pcode.get(f.va);
        if (code) code.event=member;
        if (before!==f.name && project.objects.some(q=>q.kind==='Class' && q.name.toUpperCase()===c.className.toUpperCase())) {
          f.kind='method';
          if (code) code.kind='method';
        }
      }
    });
  }
  if (project.subMainVA) {
    const f=s.an.funcByVA.get(entry(img,project.subMainVA,known)), o=project.objects[f?.obj];
    if (o?.kind==='Module' && /^Proc_/.test(f.name) && !taken(s,f,'Main')) {
      rename(s,o,f,'Main');
      f.kind='main';
    }
  }
  for (const f of s.an.funcs) if (!f.signature && f.kind==='event' && project.objects[f.obj]) bindHandler(s,project.objects[f.obj],f);
  const facts=s.pcode.size ? frames(s,known) : null;
  if (facts) for (const f of s.an.funcs) if (!f.signature && s.pcode.has(f.va)) f.signature=frameSignature(s,f,project.objects[f.obj],facts);

  const rows=[];
  for (const f of s.an.funcs) if (f.signature) {
    const q=f.signature;
    rows.push([addr(f.va),q.kind,q.basis==='frame' ? '' : q.scope,f.name,parameters(f),q.returns,basisOf(q)]);
  }
  for (const [index,events] of eventNames(s)) for (const [number,e] of events) {
    rows.push(['','Event','Public',project.objects[index].name+'.'+(e.name||'Event_'+number),parameters({signature:e}),'',
      basisOf({basis:'type-record',va:e.va,note:[e.note,e.name?'name from '+e.basis:'name not recorded'].filter(Boolean).join('; ')})]);
  }
  return rows;
}
const basisOf=q=>[q.basis+(q.va?' at '+addr(q.va):''),q.note].filter(Boolean).join('; ');

// Declared names, or the frame names where a declared name cannot be used.
function shownNames(f) {
  const params=f.signature.params, count=new Map();
  for (const p of params) count.set(p.name.toUpperCase(),(count.get(p.name.toUpperCase())||0)+1);
  const own=f.name?.toUpperCase();
  return params.map(p=>usable(p.name) && count.get(p.name.toUpperCase())===1 && p.name.toUpperCase()!==own ? p.name : slot(p.offset));
}
function parameters(f) {
  const names=shownNames(f);
  return f.signature.params.map((p,i)=>{
    const array=p.type.endsWith('()');
    return (p.optional?'Optional ':'')+(p.paramArray?'ParamArray ':p.byRef?'':'ByVal ')+names[i]+(array?'()':'')+
      (p.type ? ' As '+(array?p.type.slice(0,-2):p.type) : '')+(p.default!==undefined ? ' = '+p.default : '');
  }).join(', ');
}
// The declaration line to show for a procedure, or null to keep the engine's.
// A parameter or a result without a type is a gap; a type taken from the code is not.
// q.open lists the ones that the code leaves open between several types.
export const incomplete=q=>q.params.some(p=>!p.type || p.unknownDefault) || /^(?:Function|Property Get)$/.test(q.kind) && !q.returns;
export function declarationFor(f) {
  const q=f.signature;
  if (!q || !usable(f.name)) return null;
  const kept=!incomplete(q) ? q.basis==='frame' && ['types inferred from the code',...q.open||[]].join('; ') :
    q.note || q.params.some(p=>p.unknownDefault) && 'a default value was not read';
  return {
    header:q.scope+' '+q.kind+' '+f.name+'('+parameters(f)+')'+(q.returns?' As '+q.returns:'')+(kept?" ' "+kept:''),
    footer:'End '+q.kind.split(' ')[0],
  };
}
// The Event statements of one object, in source order.
export function eventDeclarations(s, index) {
  return [...eventNames(s).get(index)||[]].sort((a,b)=>a[0]-b[0]).map(([number,e])=>
    'Public Event '+(e.name||'Event_'+number)+'('+parameters({signature:e})+')'+
    [e.note,e.name?'':'name not recorded'].filter(Boolean).map((n,i)=>(i?'; ':" ' ")+n).join(''));
}
// Map from the engine's frame name ("arg_C") to a declared parameter name.
export function parameterNames(f) {
  const out=new Map();
  if (!f.signature || f.signature.basis==='frame') return out;
  shownNames(f).forEach((name,i)=>{
    const key=slot(f.signature.params[i].offset);
    if (name!==key) out.set(key,name);
  });
  return out;
}

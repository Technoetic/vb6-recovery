import {createRequire} from 'node:module';
import {cleanName,engine,memberName,sourceName} from './engine.mjs';
import {builtins,extender,runtimeFunction,wellKnown} from './pcode-names.mjs';

// What a P-Code operand refers to: constant-pool entries, types, vtable members,
// dispatch ids and runtime exports. Everything comes from the file's own records
// or from published type tables; what neither names is reported as unknown.
//
// A member is {name, kind, params, returns, returnType, hasResult, slots, ...}.
//   params   [{name,type,byRef,optional,slots}], the new value last for let and set,
//            or null when the file records no prototype (Private and Friend)
//   returns  the Type of an object result, returnType  its type as text ('' unknown)
//   slots    stack slots the call takes without Me, the result address included
//   direct   the result is pushed, there is no result address (control getters)

const cache=new WeakMap();
export function callsFor(s,cp='') {
  let c=cache.get(s);
  if (!c) cache.set(s,c=build(s,cp));
  return c;
}

const typeCodes={3:'Boolean',5:'Byte',6:'Integer',8:'Long',0xa:'Single',0xb:'Double',0xc:'Date',0xd:'Currency',0xe:'Decimal',
  0xf:'Variant',0x10:'String',0x1a:'Long',0x1b:'Object'};
const wide=t=>t==='Variant'||t==='Decimal'?4:['Double','Date','Currency'].includes(t)?2:1;
const slotSum=(params,hasResult)=>params.reduce((n,p)=>n+p.slots,0)+(hasResult?1:0);
const zero='{00000000-0000-0000-0000-000000000000}';
const globalNames=new Set(['VBGlobal','App','Screen','Printer','Clipboard','Licenses']);
const designer={Form:'_Form',MDIForm:'_MDIForm',UserControl:'_UserControl',UserDocument:'_UserDocument',PropertyPage:'_PropertyPage'};
let opcodes;

function build(s,cp) {
  const {img,project,an}=s, e=engine();
  const mapped=(a,n=1)=>a>0 && img.isMapped(a) && img.isMapped(a+n-1);
  const u8=a=>mapped(a)?img.u8(a):-1, u16=a=>mapped(a,2)?img.u16(a):-1, u32=a=>mapped(a,4)?img.u32(a)>>>0:0;
  const guidAt=a=>mapped(a,16)?img.guid(a).toUpperCase():'';
  const text=a=>{ if (!mapped(a)) return ''; const t=img.cstr(a,260)||''; return cp?sourceName(s,t,cp):cleanName(s,t); };
  const valid=t=>/^[\p{L}_][\p{L}\p{N}_]*$/u.test(t) ? t : '';
  const objects=project.objects, byInfo=new Map(objects.map(o=>[o.infoVA,o]));
  const byRtmi=new Map([...s.pcode.values()].map(p=>[p.rtmi,p]));
  const facts=new Map(), warnings=[];

  // The runtime function behind a stub "jmp [import]".
  const imported=va=>{
    if (u16(va)!==0x25ff) return null;
    const i=img.importsByIat.get(u32(va+2));
    if (!i) return null;
    const name=i.name ?? (i.ordinal!=null?e.runtimeOrdinalName(i.dll,i.ordinal):undefined);
    return name ? {name,dll:i.dll} : null;
  };
  // The P-Code procedure behind an entry stub, or a pointer to its descriptor.
  const procedure=va=>{
    if (!mapped(va,6)) return null;
    for (const at of [0,2,9]) {
      if (u8(va+at)!==0xba) continue;
      if (at===2 && u16(va)!==0xc033 || at===9 && (u8(va)!==0xb8 || u16(va+7)!==0xc033)) continue;
      const p=byRtmi.get(u32(va+at+1));
      if (p) return p;
    }
    return byRtmi.get(va)||null;
  };
  // A Friend call names the slot's own address check: mov eax,0; cmp ax,..; mov edx,descriptor.
  const nameOf=(p,o,index)=>{
    const given=o.methodNames?.[index];
    const now=an.funcByVA?.get(p.va)?.name ?? p.name;
    return given && /_Event\d+$/.test(now) ? given : now || given;
  };

  // ---- types ----
  const own=new Map();         // interface or class identifier -> project object
  for (const o of objects) {
    if (!o.optInfoVA) continue;
    const q=o.optInfoVA, add=g=>{ if (g && g!==zero && !own.has(g)) own.set(g,o); };
    const count=u32(q+0x10), list=u32(q+0x1c);
    for (let k=0;k<Math.min(count,16);k++) add(guidAt(u32(list+4*k)));
    // A designer's full interface is named in the header of its form data.
    if (designer[o.kind] && o.formDataVA) add(guidAt(o.formDataVA+0x15));
    add((o.objectGuid||'').toUpperCase());
  }
  const components=new Map();
  for (const c of project.components||[]) for (const g of [c.guid,c.raw?.[8]]) if (g && g!==zero) components.set(g.toUpperCase(),c);
  const classOf=guid=>{
    const byClass=e.VB_CLASSES_BY_CLSID[guid];
    if (byClass) return byClass;
    return Object.values(e.VB_CLASSES_BY_NAME).find(c=>c.ifaceGuid===guid);
  };
  const known=new Map();
  const typeOfGuid=guid=>{
    if (!guid) return null;
    const g=guid.toUpperCase();
    if (!known.has(g)) known.set(g,resolveGuid(g));
    return known.get(g);
  };
  function resolveGuid(g) {
    if (own.has(g)) return {kind:'object',index:own.get(g).index};
    for (const [name,b] of Object.entries(builtins)) if (g===b.guid || b.clsid && g===b.clsid) return {kind:'builtin',name,guid:b.guid};
    const cls=classOf(g);
    const iface=e.INTERFACES_BY_GUID[cls?.ifaceGuid||g] || e.INTERFACES_BY_GUID[g];
    const plain=iface ? iface.name.replace(/^_/,'') : '';
    if (globalNames.has(plain)) return {kind:'builtin',name:plain,guid:iface.guid};
    if (iface) return {kind:'interface',guid:iface.guid,name:iface.name};
    if (cls) return {kind:'interface',guid:g,name:cls.name};
    if (wellKnown.has(g)) return {kind:'interface',guid:g,name:wellKnown.get(g)};
    const c=components.get(g);
    return {kind:'interface',guid:g,name:c?c.libName||c.name:''};
  }
  // Class names of controls: "VB.TextBox", "MSComctlLib.ListView", "Project1.Gauge".
  const projectClass=name=>{
    const c=(project.components||[]).find(k=>k.libName===name);
    const o=c && own.get(c.guid.toUpperCase());
    if (o) return o;
    const [lib,last]=name.split('.');
    return last && lib===project.projectName ? objects.find(k=>k.name===last && k.kind!=='Module') : undefined;
  };
  const engineClass=name=>{
    const parts=name.split('.'), last=parts.at(-1), lib=parts.length>1?parts[0]:'';
    const c=(project.components||[]).find(k=>k.libName===name);
    const exact=c && e.VB_CLASSES_BY_CLSID[c.guid.toUpperCase()];
    if (exact) return exact;
    const hit=e.classByName(name)||e.classByName(last);
    return hit && (!lib || !hit.lib || hit.lib===lib) ? hit : undefined;
  };
  const interfaceOf=type=>{
    if (!type) return undefined;
    if (type.kind==='control') return type.array ? undefined : e.INTERFACES_BY_GUID[engineClass(type.className)?.ifaceGuid];
    return type.guid ? e.INTERFACES_BY_GUID[type.guid] : undefined;
  };
  const typeName=type=>{
    if (!type) return '';
    if (type.kind==='object') return objects[type.index]?.name||'';
    if (type.kind==='control') return type.array ? 'Object' : type.className.replace(/^VB\./,'');
    if (type.kind==='builtin') return type.name==='ControlArray' ? 'Object' : type.name==='VBGlobal' ? '' : type.name;
    if (type.kind!=='interface') return '';
    const cls=classOf(type.guid);
    if (cls) return cls.lib && cls.lib!=='VB' ? cls.lib+'.'+cls.name : cls.name;
    return type.name.replace(/^_(?=[A-Z])/,'');
  };

  // ---- declared types ----
  // One entry of a type list: flags in the byte, then for some codes a pointer.
  function typeAt(a) {
    const code=u8(a);
    if (code<0) return null;
    const base=code&0x1f, array=!!(code&0x40), linked=[0x11,0x13,0x14,0x1c,0x1d].includes(base);
    let next=a+1, type=null, name=typeCodes[base]||'';
    if (array || linked) next=(next+3)&~3;
    if (linked) {
      const d=u32(next); next+=4;
      if (base===0x13) type=byInfo.has(d) ? {kind:'object',index:byInfo.get(d).index} : null;
      else if (base>=0x1c) type=typeOfGuid(guidAt(u32(d+4)));
      name=typeName(type) || (base>=0x1c||base===0x13 ? 'Object' : '');
    }
    return {next,type,name:array?name+'()':name,byRef:!!(code&0x20),optional:!!(code&0x80),array,record:base===0x14||base===0x11,
      slots:code&0x60 ? 1 : wide(name)};
  }
  // A declared prototype: the parameters, then the result.
  function prototype(d) {
    if (!mapped(d,0x21)) return null;
    const count=u8(d)>>2, flags=u8(d+1), hasResult=!!(flags&1), names=u32(d+0x10);
    const list=[];
    let at=d+0x21;
    for (let k=0;k<count;k++) {
      const t=typeAt(at);
      if (!t) return null;
      list.push(t); at=t.next;
    }
    const back=hasResult?list.pop():null;
    const params=list.map((t,k)=>({name:valid(text(u32(names+4*k))),type:t.name,byRef:t.byRef,optional:t.optional,slots:t.slots,ref:t.type}));
    return {kind:['method','get','let','set'][u8(d)&3],offset:u16(d+2)&~1,memid:u32(d+0xc),params,hasResult,
      returns:back?.type||null,returnType:back?.name||'',slots:slotSum(params,hasResult)};
  }
  // Without a prototype, the closing opcode still says whether there is a result.
  function closing(p) {
    opcodes??=createRequire(import.meta.url)('../vendor/pcode-opcodes.json').tables;
    let a=p.va, last=null;
    const end=p.va+p.size;
    while (a<end) {
      const lead=u8(a)>=0xfb ? u8(a)-0xfa : 0, start=a+(lead?1:0), op=opcodes[lead]?.[u8(start)];
      if (!op?.[0]) break;
      if (/^ExitProc/.test(op[1])) last={name:op[1],at:start+1};
      a=op[0]===-1 ? start+3+u16(start+1) : start+op[0];
    }
    return last?.name==='ExitProcCbHresult' ? {hasResult:true,bytes:u16(last.at+2)} :
      last ? {hasResult:!/^ExitProc(?:Hresult)?$/.test(last.name),bytes:0} : null;
  }

  // ---- project objects ----
  function factsFor(index) {
    if (facts.has(index)) return facts.get(index);
    const o=objects[index], f={slots:new Map(),ids:new Map(),size:0};
    facts.set(index,f);
    if (!o || !o.optInfoVA) return f;
    const q=o.optInfoVA, inherited=Math.max(0,u16(q+0x2a)), base=0x1c+4*inherited;
    const priv=u32(o.infoVA+0xc), protos=u32(priv+0x18), members=u32(priv+0x20);
    const methods=[];
    for (let k=0;k<Math.min(o.pcodeMethodCount||0,65535);k++) {
      const p=procedure(u32(o.pcodeMethodsVA+4*k));
      if (p) methods.push({index:k,p,d:mapped(protos)?u32(protos+4*k):0});
    }
    const byProc=new Map(methods.map(m=>[m.p.rtmi,m]));
    const method=m=>{
      if (m.member) return m.member;
      const t=m.d ? prototype(m.d) : null, slots=Math.max(0,m.p.argBytes/4-1);
      let r;
      if (t) r={kind:t.kind,params:t.params,returns:t.returns,returnType:t.returnType,hasResult:t.hasResult,slots:t.slots};
      else {
        const end=closing(m.p), sig=an.funcByVA?.get(m.p.va)?.signature;
        r={kind:{'Property Get':'get','Property Let':'let','Property Set':'set'}[sig?.kind]||'method',params:null,returns:null,
          returnType:sig?.returns||'',hasResult:end?.hasResult??false,resultBytes:end?.bytes||0,slots};
      }
      if (t && t.slots!==slots) warnings.push({va:m.p.va,reason:'argument-size',declared:t.slots,recorded:slots});
      m.member={...r,va:m.p.va,memid:t?.memid};
      // Names can be corrected later in a session, so they are read when asked for.
      Object.defineProperty(m.member,'name',{enumerable:true,get:()=>nameOf(m.p,o,m.index)});
      return m.member;
    };
    // Public variables: name, first accessor slot, instance offset, type.
    const variables=new Map();
    const count=Math.max(0,u16(priv+0x10));
    for (let k=0;k<Math.min(count,4096);k++) {
      const d=u32(members+4*k);
      if (!d || u32(d+0xc)===0xffffffff) continue;
      const v={name:valid(text(u32(d))),memid:u32(d+0xc),field:u32(d+0x14),type:typeAt(d+0x18)};
      if (v.name) variables.set(v.field,v);
    }
    // An accessor's offset leaves out the first four bytes the event record counts.
    const events=new Map(o.controls.map(c=>[c.fieldOffset-4,c]));
    const accessor=stub=>{
      let field=-1, jump=0;
      if (u32(stub)===0x04244481) { field=u32(stub+4); if (u8(stub+8)===0xb9) jump=u32(stub+9); }
      else if (u32(stub)===0x24048158) { field=u32(stub+4); if (u8(stub+18)===0x50 && u8(stub+19)===0xb9) jump=u32(stub+20); }
      const f=jump && imported(jump), k=f && /^(Get|Put|Set)Mem(\w+)$/.exec(f.name);
      if (!k) return null;
      const kind={Get:'get',Put:'let',Set:'set'}[k[1]], v=variables.get(field), c=k[2]==='Event'?events.get(field):undefined;
      const suffix={1:'Byte',8:'',2:'',4:'',Str:'String',Var:'Variant'}[k[2]]??'Object';
      const type=v?.type?.type||(c?eventClass(c.eventGuid):null), name=v?.name||(c?valid(c.name):'')||'field_'+field.toString(16).toUpperCase();
      const as=v?.type?.name||typeName(type)||suffix;
      const params=kind==='get'?[]:[{name:'Value',type:as,byRef:false,optional:false,slots:k[2]==='8'?2:1}];
      return {name,kind,params,returns:kind==='get'?type:null,returnType:kind==='get'?as:'',hasResult:kind==='get',slots:kind==='get'?1:params[0].slots,
        field,variable:true,public:!!v,events:k[2]==='Event',asNew:k[2]==='NewObj',memid:v?.memid};
    };
    const links=Math.max(0,u16(q+0x28)), table=u32(q+0x30);
    for (let k=0;k<links;k++) {
      const stub=u32(table+4*k);
      if (!stub) continue;
      const p=procedure(stub), at=base+4*k;
      if (p && byProc.has(p.rtmi)) f.slots.set(at,byProc.get(p.rtmi));
      else { const a=accessor(stub); if (a) f.slots.set(at,{member:a}); }
    }
    f.method=method;
    for (const m of [...methods,...[...f.slots.values()].filter(v=>v.member?.variable)]) {
      const id=m.member?.memid ?? (m.d ? prototype(m.d)?.memid : undefined);
      if (id===undefined) continue;
      if (!f.ids.has(id)) f.ids.set(id,[]);
      f.ids.get(id).push(m);
    }
    // Between the built-in members and the object's own there are 256 control getters.
    if (designer[o.kind] && inherited>=256+7) { f.size=base-0x400; f.iface=designer[o.kind]; f.controls=controls(o); }
    return f;
  }
  const eventClass=guid=>{
    const g=(guid||'').toUpperCase();
    for (const o of objects) {
      if (!o.optInfoVA) continue;
      const count=u32(o.optInfoVA+0x18), list=u32(o.optInfoVA+0x14);
      for (let k=0;k<Math.min(count,16);k++) if (g && guidAt(u32(list+4*k))===g) return {kind:'object',index:o.index};
    }
    const cls=e.VB_CLASSES_BY_EVENT_GUID[g];
    return cls?.ifaceGuid ? typeOfGuid(cls.ifaceGuid) : null;
  };
  // Controls by the index their getter has. A control without handlers has no
  // record of its own, then only the form data names its index.
  function controls(o) {
    const out=new Map(), form=s.forms.get(o.index)?.controls||[];
    const same=(a,b)=>a.toUpperCase()===b.toUpperCase();
    const add=(id,name,fallback,isArray)=>{
      if (!(id>0) || id>255 || out.has(id)) return;
      const parts=form.filter(c=>same(c.name,name));
      const classes=new Set(parts.map(c=>c.className));
      const className=classes.size===1 ? [...classes][0] : classes.size ? '' : fallback;
      const array=isArray || parts.length>1 || parts.some(c=>(c.arrayIndex??c.index)!=null);
      out.set(id,{name:parts[0]?.name||name,type:{kind:'control',className:className||'',object:o.index,control:id,...(array?{array:true}:{})}});
    };
    for (const c of o.controls) if (c.ctlIndex!==0xffff) add(c.ctlIndex,c.name,/^\{/.test(c.className)?'':'VB.'+c.className,c.isArray);
    // The first record is the designer itself.
    for (const c of form.slice(1)) if (c.cId!=null) add(c.cId,c.name,'',false);
    return out;
  }

  // ---- members ----
  const pick=(list,kind)=>{
    if (!list?.length) return null;
    if (kind) return list.find(m=>m.kind===kind) || (kind==='get'||kind==='method' ? list.find(m=>m.kind==='get'||m.kind==='method') : null) ||
      (kind==='set'||kind==='let' ? list.find(m=>m.kind==='let'||m.kind==='set') : null) || null;
    return list.find(m=>m.kind==='get'||m.kind==='method') || list[0];
  };
  const builtinMember=(m,extra={})=>{
    if (!m) return null;
    const hasResult=!!m.returnType, params=m.params.map(p=>({...p,slots:p.byRef?1:wide(p.type)}));
    return {name:m.name,kind:m.kind,params,returns:null,returnType:m.returnType,hasResult,slots:slotSum(params,hasResult),
      ...extra};
  };
  // Published type tables write a parameter as "Name:Type*?".
  const external=(text)=>{
    const at=text.indexOf(':'), name=text.slice(0,at), optional=text.endsWith('?'), raw=text.slice(at+1).replace(/\?$/,'');
    const stars=/\**$/.exec(raw)[0].length, base=raw.slice(0,raw.length-stars);
    const scalar=/^(?:Boolean|Byte|Integer|Long|Single|Double|Date|Currency|String|Variant|Object|IUnknown)$/.test(base);
    return {name:valid(name),base,stars,scalar,optional,byRef:scalar?stars>0:stars>1,slots:stars?1:wide(base)};
  };
  const objectType=(base,lib,member='')=>{
    if (/^\{/.test(base)) return typeOfGuid(base);
    if (/^(?:Form|Control|Object|IUnknown|Variant)$/.test(base)) return base==='Form'||base==='Control' ? typeOfGuid(e.INTERFACES_BY_NAME[base==='Form'?'_Form':base]?.guid) : null;
    if (/Picture|Icon|Image|Palette|LoadRes/i.test(member) && base==='Imported') return typeOfGuid('{7BF80981-BF32-101A-8BBB-00AA00300CAB}');
    const hit=e.INTERFACES_BY_NAME[(lib?lib+'::':'')+base] || e.INTERFACES_BY_NAME[base] || e.INTERFACES_BY_NAME['_'+base];
    return hit?.guid ? typeOfGuid(hit.guid) : null;
  };
  const shown=(p,type)=>typeName(type) || (p.scalar ? p.base : /^(?:Form|Control)$/.test(p.base) ? p.base : p.base==='Imported' || /^\{/.test(p.base) || p.stars ? 'Object' : 'Long');
  function externalMember(m,iface) {
    const all=m.params.map(external), last=all.at(-1);
    let hasResult=false, sure=true, back=null;
    if (m.ret!=='HRESULT') {
      // Methods of the old interfaces return their value itself.
      hasResult=m.ret!=='Void' && m.ret!=='';
      if (hasResult) back=external(':'+m.ret+'*');
    } else if (last && last.stars) {
      if (m.kind==='get') hasResult=true;
      else if (m.kind==='method') {
        // The tables do not mark result addresses. Unnamed, double and p-prefixed ones are.
        hasResult=last.stars>1 || !last.name || last.name===m.name || /^(?:ret|return|p(?!v(?:Index|Item)$)[a-z]*(?=[A-Z]))/i.test(last.name) && !/^p(?:osition|icture|ath|rompt|rogid|roperty|ropbag)/i.test(last.name);
        sure=hasResult || /^(?:index|key|s?propertyname|pv(?:index|item))\d*$/i.test(last.name);
      }
      if (hasResult) back=all.pop();
    }
    const lib=iface.lib||'';
    const params=all.map(p=>{ const ref=p.scalar?null:objectType(p.base,lib,m.name); return {name:p.name,type:shown(p,ref),byRef:p.byRef,optional:p.optional,slots:p.slots,ref}; });
    const returns=back && !/^(?:Boolean|Byte|Integer|Long|Single|Double|Date|Currency|String|Variant)$/.test(back.base) ? objectType(back.base,lib,m.name) : null;
    const direct=m.ret!=='HRESULT' && hasResult;
    return {name:m.name,kind:m.kind,params,returns,returnType:back?shown(back,returns):'',hasResult,slots:slotSum(params,hasResult&&!direct),
      ...(direct?{direct:true}:{}),...(sure?{}:{unsure:true})};
  }
  // Forms is typed Object in the type library; the property name says more.
  const special={Forms:{kind:'builtin',name:'Forms'},Printers:{kind:'builtin',name:'Printers'},Controls:{kind:'builtin',name:'Controls'}};
  function interfaceMember(iface,offset,kind) {
    const level=[];
    for (let i=iface,k=0;i && k<8;k++) {
      if (i.byOffset?.has(offset)) { level.push(...i.byOffset.get(offset)); break; }
      i=e.INTERFACES_BY_NAME[i.lib+'::'+i.base]||e.INTERFACES_BY_NAME[i.base];
    }
    if (!level.length) return null;
    const visible=level.filter(m=>!m.name.startsWith('_'));
    let list=visible.length?visible:level;
    // Let and Set of an object property share a slot; assigning an object is Set.
    if (!kind && list.every(m=>m.kind==='let'||m.kind==='set')) list=[...list].sort((a,b)=>a.kind==='set'?-1:b.kind==='set'?1:0);
    const m=externalMember(pick(list,kind)||list[0],iface);
    if (!m.returns && m.returnType==='Object' && Object.hasOwn(special,m.name)) m.returns=special[m.name];
    return m;
  }
  function member(type,offset,kind) {
    if (!type) return null;
    if (type.kind==='control' && type.array || type.kind==='builtin' && type.name==='ControlArray') {
      const m=builtinMember(builtins.ControlArray.vtable.get(offset));
      if (m?.name==='Item' && type.kind==='control') { const {array,...one}=type; m.returns=one; m.returnType=typeName(one)||'Object'; }
      return m;
    }
    if (type.kind==='builtin' && Object.hasOwn(builtins,type.name)) return builtinMember(builtins[type.name].vtable.get(offset));
    if (type.kind==='control') {
      const o=projectClass(type.className);
      if (o) return member({kind:'object',index:o.index},offset,kind);
    }
    if (type.kind==='object') {
      const f=factsFor(type.index), slot=f.slots.get(offset);
      if (slot) return slot.member?.variable ? slot.member : f.method(slot);
      if (f.size && offset<f.size) return interfaceMember(e.INTERFACES_BY_NAME[f.iface],offset,kind);
      const c=f.size && offset<f.size+0x400 && (offset-f.size)%4===0 ? f.controls.get((offset-f.size)/4) : null;
      return c ? {name:c.name,kind:'get',params:[],returns:c.type,returnType:typeName(c.type)||'Object',hasResult:true,slots:0,direct:true} : null;
    }
    const iface=interfaceOf(type);
    return iface ? interfaceMember(iface,offset,kind) : null;
  }
  // kind narrows a dispatch id that a property's Get, Let and Set share.
  function dispatch(type,dispid,kind) {
    if (!type) return null;
    const id=dispid>>>0;
    const hosted=type.kind==='control' && !/^VB\./.test(type.className);
    if (extender.has(id) && (hosted || type.kind==='object' && objects[type.index]?.kind==='UserControl')) {
      const x=extender.get(id), assign=x.property && (kind==='let'||kind==='set');
      const m=builtinMember(assign ? {...x,kind,params:[{name:'Value',type:x.returnType,byRef:false,optional:false}],returnType:''} : x,{extender:true});
      return m;
    }
    const index=type.kind==='object' ? type.index : type.kind==='control' && !type.array ? projectClass(type.className)?.index : undefined;
    if (index!==undefined) {
      const f=factsFor(index), list=(f.ids.get(id)||[]).map(m=>m.member?.variable?m.member:f.method(m));
      const m=pick(list,kind);
      if (m) return m;
    }
    if (type.kind==='control' && type.array) return null;
    const cls=type.kind==='control' ? engineClass(type.className) : type.guid ? classOf(type.guid) : index!==undefined ? e.classByName(objects[index].kind) : undefined;
    const d=cls?.dispids?.[String(dispid|0)];
    if (!d) return null;
    // The class table has no invocation kind; the interface of the same class does.
    const iface=e.INTERFACES_BY_GUID[cls.ifaceGuid], found=[];
    for (const l of iface?.byOffset?.values()||[]) for (const m of l) if (m.name===d.name) found.push(m);
    const hit=pick(found,kind);
    const declared=/^(?:HRESULT|Void|)$/.test(d.type) ? null : external(':'+d.type);
    if (hit && (!kind || hit.kind===kind || kind==='get' || kind==='method')) {
      const m=externalMember(hit,iface);
      if (!m.returnType && declared && m.kind==='get') { m.returnType=shown(declared,null); m.hasResult=true; }
      return m;
    }
    const assign=kind==='let'||kind==='set';
    const returns=declared && !declared.scalar ? objectType(declared.base,cls.lib,d.name) : null;
    const result=declared && !assign ? shown(declared,returns) : '';
    return {name:d.name,kind:assign?kind:declared?'get':'method',params:null,returns:assign?null:returns,returnType:result,hasResult:!!result,slots:null};
  }

  // ---- constant pool ----
  const writable=va=>{ const x=img.sections.find(q=>va>=q.va && va<q.va+q.vsize); return !!x && (x.characteristics&0x80000000)!==0; };
  function globalAt(va) {
    for (const o of objects) {
      if (o.modulePublicVA) {
        const size=u16(o.publicBytesVA+2);
        if (va>=o.modulePublicVA && size>0 && va<o.modulePublicVA+size) return {kind:'global',va,module:o.index};
        const more=o.moduleStaticVA ? u16(o.staticBytesVA+2) : 0;
        if (more>0 && va>=o.moduleStaticVA && va<o.moduleStaticVA+more) return {kind:'global',va,module:o.index,static:true};
      } else if (o.optInfoVA && va===u32(o.infoVA+0x1c)+8) return {kind:'global',va,type:{kind:'object',index:o.index},predeclared:true};
    }
    return {kind:'global',va};
  }
  const wide16=va=>{
    let t='';
    for (let k=0;k<1024;k++) { const c=u16(va+2*k); if (c<0) return null; if (!c) return t; if (c<32) return null; t+=String.fromCharCode(c); }
    return null;
  };
  const likelyGuid=va=>{
    const g=guidAt(va);
    if (!g) return '';
    if (own.has(g) || components.has(g) || wellKnown.has(g) || e.INTERFACES_BY_GUID[g] || e.VB_CLASSES_BY_CLSID[g] ||
      Object.values(builtins).some(b=>b.guid===g || b.clsid===g)) return g;
    const variant=u8(va+8)>>5, version=u8(va+7)>>4;
    return variant>=4 && variant<=5 && version>=1 && version<=5 ? g : '';
  };
  const creation=va=>{
    // {flags, class id, interface id, licence}; bit 0 is set in a project object instead.
    if (u32(va)>3 || u32(va)&1) return null;
    const cls=u32(va+4), id=u32(va+8);
    if (!mapped(cls,16) || !mapped(id,16)) return null;
    const type=typeOfGuid(guidAt(id));
    return type?.kind==='interface' && !type.name ? {kind:'class',type:typeOfGuid(guidAt(cls))||type} : {kind:'class',type};
  };
  // role says what the opcode expects of the entry: 'string', 'name' or 'guid'.
  // The bytes alone cannot always tell a short name from an identifier.
  function pool(proc,index,role) {
    const base=proc?.constPool, slot=base+4*index;
    if (!base || !mapped(slot,4)) return {kind:'unknown',va:0};
    const va=u32(slot);
    if (!va) return {kind:'unknown',va};
    if (role==='guid') { const guid=guidAt(va); return guid ? {kind:'guid',guid,type:typeOfGuid(guid)} : {kind:'unknown',va}; }
    if (role==='name') { const t=wide16(va), text=memberName(s,t); return t===null ? {kind:'unknown',va} : {kind:'string',text}; }
    if (role==='string') { const t=e.probeString(img,va); return t ? {kind:'string',text:t.text} : {kind:'unknown',va}; }
    const direct=byInfo.get(va);
    if (direct) return {kind:'class',type:direct.kind==='Module' ? {kind:'module',index:direct.index} : {kind:'object',index:direct.index}};
    if (!mapped(va) || writable(va)) {
      const g=globalAt(va);
      return g.type || g.module!==undefined || writable(va) || va>=img.imageBase && va<img.imageBase+img.sizeOfImage ? g : {kind:'unknown',va};
    }
    const p=procedure(va);
    if (p) return {kind:'procedure',va:p.va};
    const run=imported(va);
    if (run) return /^msvbvm/i.test(run.dll) ? {kind:'runtime',name:run.name} : {kind:'declare',name:run.name,lib:run.dll};
    let d=an.declareStubs?.get(va);
    if (!d && u8(va)===0xa1 && u8(va+5)===0x0b && u8(va+11)===0x68) d=project.declares.find(x=>x.entryVA===u32(va+12));
    if (d) return {kind:'declare',name:d.func,lib:d.lib};
    const made=creation(va);
    if (made) return made;
    const guid=likelyGuid(va), str=e.probeString(img,va);
    if (str?.text) return {kind:'string',text:str.text};
    if (guid || guidAt(va)===zero) return {kind:'guid',guid:guid||zero,type:typeOfGuid(guid||zero)};
    if (str) return {kind:'string',text:''};
    const name=wide16(va);
    if (name) return {kind:'string',text:name,unprefixed:true};
    return {kind:'data',va};
  }

  // ---- events a class raises ----
  // The file keeps no list of event names. A handler elsewhere in the project does
  // name the event: "Variable_Event" in the class that holds the WithEvents variable.
  const eventNames=new Map();
  function namesOfEvents(o) {
    if (eventNames.has(o.index)) return eventNames.get(o.index);
    const out=new Map();
    eventNames.set(o.index,out);
    const mine=new Set();
    // A user control's own events follow the nine that every hosted control has.
    const first=o.kind==='UserControl'?9:0, ids=raised(o).map(d=>d.memid);
    if (o.optInfoVA) for (let k=0,l=u32(o.optInfoVA+0x14);k<Math.min(u32(o.optInfoVA+0x18),16);k++) mine.add(guidAt(u32(l+4*k)));
    mine.delete('');
    for (const h of objects) for (const c of h.controls||[]) {
      if (!mine.has((c.eventGuid||'').toUpperCase()) || !c.eventTableVA) continue;
      // Four IDispatch entries come before the handlers.
      for (let k=first;k<Math.min(c.eventCount,1024);k++) {
        const id=ids[k-first];
        if (id===undefined) break;
        const p=procedure(u32(c.eventTableVA+0x28+4*k));
        const f=p && p.obj===h.index ? factsFor(h.index) : null;
        if (!f) continue;
        let given='';
        for (let i=0;i<(h.pcodeMethodCount||0);i++) if (procedure(u32(h.pcodeMethodsVA+4*i))===p) given=h.methodNames?.[i]||'';
        const start=c.name+'_';
        const name=given.toUpperCase().startsWith(start.toUpperCase()) ? valid(given.slice(start.length)) : '';
        if (name && !out.has(id)) out.set(id,name);
      }
    }
    return out;
  }
  // The prototypes of the events a class declares, in declaration order.
  function raised(o) {
    const priv=u32(o.infoVA+0xc), count=Math.max(0,u16(priv+0x12)), list=u32(priv+0x24), out=[];
    for (let k=0;k<Math.min(count,1024);k++) { const d=prototype(u32(list+4*k)); if (!d) break; out.push(d); }
    return out;
  }
  function event(proc,id) {
    const o=objects[proc?.obj];
    if (!o || o.kind==='Module') return null;
    const t=raised(o).find(d=>d.memid===id), name=namesOfEvents(o).get(id);
    return {name:name||'Event_'+id,named:!!name,declared:!!t,params:t?t.params:null};
  }

  const errType={kind:'builtin',name:'ErrObject',guid:builtins.ErrObject.guid};
  return {
    pool, member, dispatch, typeOfGuid, typeName, event, warnings,
    me(proc) {
      const o=objects[proc?.obj];
      return !o ? null : o.kind==='Module' ? {kind:'module',index:o.index} : {kind:'object',index:o.index};
    },
    // What the code of a form, a control or a page can name without an object: the members of its window.
    windowNames:kind=>[...e.INTERFACES_BY_GUID[e.classByName(kind)?.ifaceGuid]?.byOffset?.values()||[]].flat().map(m=>m.name),
    runtime(name,argBytes) {
      const f=runtimeFunction(name,argBytes);
      return f && f.returns==='ErrObject' ? {...f,type:errType} : f;
    },
    typeAt, prototype,
    // What "Implements" names: the interface of the record, not a source of events.
    implemented(c) {
      const g=(c.eventGuid||'').toUpperCase();
      return !g || eventClass(g) || !own.has(g) ? null : typeOfGuid(g);
    },
  };
}

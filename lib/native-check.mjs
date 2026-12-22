// A second reading of native code. It never looks at how the engine worked: it
// follows registers, pushes and frame slots on its own, reads the printed text
// and marks the lines that the instructions contradict. What it cannot decide
// stays unmarked, so a line without a mark is not proven.
import {calledName,flat,whole} from './arguments.mjs';
import {masked} from './review.mjs';

const reg=o=>o?.t==='r'?whole(o.r):undefined;
const jumps={je:'=',jz:'=',jne:'<>',jnz:'<>',jl:'<',jb:'<',jle:'<=',jbe:'<=',jg:'>',ja:'>',jge:'>=',jae:'>='};
const sets={sete:'=',setne:'<>',setl:'<',setb:'<',setle:'<=',setbe:'<=',setg:'>',seta:'>',setge:'>=',setae:'>='};
const opposite={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>',Is:'IsNot',IsNot:'Is'};
const turned={'=':'=','<>':'<>','<':'>','>':'<','<=':'>=','>=':'<=',Is:'Is',IsNot:'IsNot'};
const order={Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>='};
const missing=0x80020004;
const errors=/^__vba(?:ErrorOverflow|HresultCheck(?:Obj|Nonvirt)?|GenerateBoundsError|FailedFriend|FPException)$/;
const slotName=off=>off>=8?'arg_'+off.toString(16).toUpperCase():off<0?'var_'+(-off).toString(16).toUpperCase():undefined;
const not=e=>e && (e.op==='and'||e.op==='or'?{op:e.op==='and'?'or':'and',l:not(e.l),r:not(e.r)}:{...e,op:opposite[e.op]});

// ---- machine code
// Arguments that a helper takes off the stack, when their number is fixed.
const takes=n=>/^__vba(?:VarTst|StrCmp|StrTextCmp|StrComp|ObjIs|ObjSet|StrCat|VarNot|VarNeg|CastObj)/.test(n)?2:
  /^__vba(?:VarCmp|Var(?:Add|Sub|Mul|Div|Idiv|Mod|Pow|And|Or|Xor|Eqv|Imp|Cat|Like)$)/.test(n)?3:
  /^__vba(?:BoolVar(?:Null)?|LenBstrB?|(?:I2|I4|R4|R8|Str|UI1|Cy|Date|Bool)\w*)$/.test(n)?1:
  /^__vba(?:VarMove|VarCopy|VarDup|StrMove|StrCopy|FreeStr|FreeVar|FreeObj|ErrorOverflow|ExitProc)$/.test(n)?0:undefined;
const copies=/^__vba(?:Var(?:Move|Copy|Dup)|Str(?:Move|Copy))$/;
// The constant of an And, Or or Xor as the source can hold it. On one byte of a wider value an And leaves
// the other bits alone, so and al, 0FCh is And -4 for a Long and And 252 for a Byte. The register was filled
// with 1, 2 or 4 bytes; without that knowledge both are possible. A byte in memory can be the second, third
// or fourth one of a variable that begins at a multiple of four.
const signed=v=>(v<<16)>>16;
function maskValues(mn,x,v,filled,place) {
  if (x.sz===4) return [v|0,v>>>0];
  const shift=x.t==='r' && /^[abcd]h$/.test(x.r)?8:0, bits=(v&(x.sz===1?255:65535))<<shift, whole=bits|~((x.sz===1?255:65535)<<shift);
  if (x.sz===2) return [bits,signed(bits),...mn==='and'?[whole]:[]];
  const own=shift && mn==='and'?[]:[bits], long=mn==='and'?whole:bits;
  if (place) {const to=8*place, all=(v&255)<<to|(mn==='and'?~(255<<to):0);return [bits,all,signed(all)];}
  if (filled===2) return mn==='test'?[long,signed(long)]:[signed(long)];
  return filled===4?[long]:filled?[...own,...mn==='and'?[whole]:[]]:[...own,long,signed(long)];
}

export function readCode(s,f,flow) {
  const {img,an}=s, blocks=flow.blocks, map=new Map(blocks.map(b=>[b.start,b])), pred=new Map(), exits=new Map();
  const out={branches:new Map(),calls:[],stores:[],floats:[],strings:[],outer:[],immediates:new Set(),loaded:new Set(),bytes:[],masks:[],shifts:new Set([0]),inner:new Map(),map,pred,fails:new Set(),framed:false};
  for (const b of blocks) for (const n of b.succ) (pred.get(n)||pred.set(n,[]).get(n)).push(b.start);
  const first=blocks.find(b=>b.start===f.va)||blocks[0], head=first?.insns.slice(0,2)||[];
  const framed=head[0]?.mn==='push' && reg(head[0].ops[0])==='ebp' && head[1]?.mn==='mov' && reg(head[1].ops[0])==='ebp';
  out.framed=framed;
  const writes=new Map();
  for (const b of blocks) for (const i of b.insns) {
    const r=reg(i.ops?.[0]);
    if (r && !/^(?:push|pop|cmp|test|call)$/.test(i.mn)) writes.set(r,(writes.get(r)||0)+1);
  }
  const mapped=(v,n)=>img.isMapped(v) && img.isMapped(v+n-1);
  const text=v=>an.strings?.get(v);
  const constant=v=>{const t=text(v>>>0);return t?{c:v|0,s:t.text}:{c:v|0};};
  const float=(o)=>{
    if (!flat(o) || !mapped(o.disp>>>0,o.sz)) return;
    const at=o.disp>>>0;
    return o.sz===8?img.f64(at):o.sz===4?img.f32(at):undefined;
  };
  for (const b of blocks) {
    const known=(pred.get(b.start)||[]).map(p=>exits.get(p));
    let st={r:{},m:new Map(),p:[],sp:b===first?0:undefined,x:[]};
    if (b!==first && known.length) {
      const seen=known.filter(Boolean), one=seen[0];
      if (one) {
        for (const r of Object.keys(one.r)) {
          if (seen.length<known.length && writes.get(r)>1) continue;
          if (seen.every(q=>q.r[r]===one.r[r] || (q.r[r]?.c!==undefined && q.r[r].c===one.r[r]?.c) || (q.r[r]?.iat && q.r[r].iat===one.r[r]?.iat))) st.r[r]=one.r[r];
        }
        st.sp=seen.every(q=>q.sp===one.sp)?one.sp:undefined;
        if (known.length===1) {st.m=new Map(one.m.size>256?[]:one.m);st.p=[...one.p];st.flags=one.flags;}
      }
    }
    const offset=o=>o.idx||o.index||o.seg||!Number.isInteger(o.disp)?undefined:
      o.base==='ebp' && framed?o.disp:o.base==='esp' && !framed && st.sp!==undefined?o.disp+st.sp+4:undefined;
    const read=o=>{
      if (o?.t==='i') return constant(o.v);
      const r=reg(o);
      if (r==='esp') return {stack:true};
      if (r) return /^[abcd]h$/.test(o.r)?st.r[r]?.sw && {sw:st.r[r].sw}:st.r[r];
      if (o?.t!=='m') return;
      if (flat(o)) {const n=an.iatNames.get(o.disp>>>0);return n?{iat:n}:{g:o.disp>>>0};}
      const off=offset(o);
      if (off===undefined) return;
      return {...st.m.get(off),n:framed||off>=8?slotName(off):undefined};
    };
    // The address of a Variant stands for the value the code put there.
    const variant=v=>{
      if (v?.a===undefined) return v;
      const at=st.m.get(v.a), body=st.m.get(v.a+8), tag=at?.c===undefined?undefined:at.c&~0x8000, name=slotName(v.a);
      if (at?.b) return {n:name,b:at.b};
      if (tag===undefined || body===undefined) return {n:name,a:v.a};
      if (body.c===undefined || (tag===8 && body.s===undefined)) return {n:name,a:v.a};
      if (tag===8) return {n:name,a:v.a,tag,s:body.s,va:body.at};
      if (tag===5 || tag===7) {
        const hi=st.m.get(v.a+12);
        if (hi?.c===undefined) return {n:name,a:v.a};
        const d=new DataView(new ArrayBuffer(8));d.setInt32(0,body.c,true);d.setInt32(4,hi.c,true);
        return {n:name,a:v.a,tag,f:d.getFloat64(0,true),va:body.at};
      }
      return /^(?:2|3|10|11|17)$/.test(tag)?{n:name,a:v.a,tag,c:body.c,va:body.at}:{n:name,a:v.a};
    };
    const relation=(op)=>{
      const q=st.flags;
      if (!q) return;
      if (q.mask!==undefined) {
        const on={1:'<',0x40:'=',0x41:'<='}[q.mask];
        return on && (op==='<>'?{op:on,l:q.l,r:q.r}:op==='='?{op:opposite[on],l:q.l,r:q.r}:undefined);
      }
      if (q.zero && q.l?.three) return {op,l:q.l.three[0],r:q.l.three[1]};
      if (q.zero && q.l?.b && /^(?:=|<>)$/.test(op)) return op==='<>'?q.l.b:not(q.l.b);
      return {op,l:q.l,r:q.r};
    };
    const last=b.insns.at(-1);
    let fail=false, sign;
    const filled={};
    for (const i of b.insns) {
      const [x,y]=i.ops||[], r=reg(x), mn=i.mn;
      if (/^(?:and|or|xor|test)$/.test(mn) && y?.t==='i') out.masks.push({va:i.va,values:maskValues(mn,x,y.v,r && filled[r],x.t==='m' && x.sz===1?(flat(x)?x.disp>>>0:offset(x)??0)&3:0)});
      // The sign of a byte is its highest bit: test ah, ah with js asks for bit 15 of the value.
      if (x?.sz===1 && /^(?:cmp|test)$/.test(mn)) sign=x.t==='r'?(/h$/.test(x.r)?1:0):(flat(x)?x.disp>>>0:offset(x)??0)&3;
      else if (i===last && sign!==undefined && /^jn?(?:s|l|ge)$/.test(mn)) out.masks.push({va:i.va,values:[128<<8*sign]});
      else if (mn[0]!=='j') sign=undefined;
      if (mn==='call') filled.eax=filled.ecx=filled.edx=undefined;
      else if (r && !/^(?:push|cmp|test)$/.test(mn)) {
        const n=x.r[0]==='e'?4:/[lh]$/.test(x.r)?1:2;
        if (/^mov/.test(mn)) filled[r]=mn!=='mov'?y.sz:y.t==='r'?(filled[reg(y)]<n?filled[reg(y)]:filled[reg(y)] && n):y.t==='m' && n===4 && offset(y)!==undefined?undefined:n;
        else if (n>1 || !/^(?:and|or|xor|add|sub|inc|dec|not|neg|sh\w|sa\w)$/.test(mn)) filled[r]=mn==='pop'?undefined:n;
      }
      for (const o of i.ops||[]) if (o.t==='i') {if (mn==='mov') out.loaded.add(o.v|0);if (mn!=='mov' || x.t!=='m' || x.sz!==1) out.immediates.add(o.v|0);const v=text(o.v>>>0);if (v?.text) out.strings.push({va:i.va,s:v.text});}
      for (const o of i.ops||[]) if (o.t==='m' && (o.sz===2 || o.sz===4) && !/^(?:push|call|jmp|lea|f\w+)$/.test(mn)) {
        const at=flat(o)?'g'+(o.disp>>>0):offset(o)===undefined?undefined:'f'+offset(o);
        if (at) for (let k=1;k<o.sz;k++) {const n=at[0]+(+at.slice(1)+k);if (o===x && !/^(?:cmp|test)$/.test(mn) || !out.inner.has(n)) out.inner.set(n,o===x && !/^(?:cmp|test)$/.test(mn));}
      }
      if (mn==='push') {
        st.p.push({v:x.t==='m' && x.sz===8?undefined:read(x),va:i.va});
        if (st.sp!==undefined) st.sp-=4;
      } else if (mn==='pop') {
        st.p.pop();if (r) st.r[r]=undefined;
        if (st.sp!==undefined) st.sp+=4;
      } else if (mn==='mov' || mn==='movsx' || mn==='movzx') {
        const v=read(y);
        if (r) st.r[r]=v && !/^[abcd]h$/.test(x.r)?v:undefined;
        else if (x?.t==='m') {
          const off=offset(x);
          if (x.sz===1 && v?.c!==undefined) out.bytes.push({va:i.va,v:v.c&255});
          if (off!==undefined) {
            st.m.set(off,{...v,n:undefined,from:v?.n,at:i.va});
            out.stores.push({va:i.va,off,v,direct:true,entry:b===first,block:b.start});
          } else if (x.seg!=='fs' && x.base!=='esp' && !(x.base==='ebp' && framed)) out.outer.push({va:i.va,x,base:st.r[x.base],v,block:b.start});
        }
      } else if (mn==='lea') {
        const off=y && offset(y);
        if (r) st.r[r]=off===undefined?undefined:{a:off};
      } else if (mn==='cmp' || mn==='test') {
        const l=read(x);
        if (mn==='test' && l?.sw && y?.t==='i') st.flags={mask:y.v&0xff,l:l.sw[0],r:l.sw[1]};
        else if (mn==='test') st.flags=reg(x) && reg(x)===reg(y) && x.r===y.r?{l,r:{c:0,imm:true},zero:true}:undefined;
        else {const q=read(y);st.flags={l,r:y.t==='i'?{...q,imm:true}:q,zero:q?.c===0};}
      } else if (/^set/.test(mn)) {
        const e=sets[mn] && relation(sets[mn]);
        if (r) st.r[r]=e?{b:e}:undefined;
      } else if ((mn==='xor'||mn==='sub') && r && r===reg(y)) {st.r[r]={c:0};st.flags=undefined;
      } else if (mn==='neg' && r) {
        const v=st.r[r];
        // neg sets the carry for anything but zero, and sbb turns it into an answer.
        st.r[r]=v?.b?{b:v.b,half:true}:v?.c!==undefined?{c:-v.c|0}:{carry:{op:'<>',l:v,r:{c:0}}};
        st.flags={l:v?.b?{b:v.b}:undefined,r:{c:0},zero:true};
      } else if (mn==='sbb' && r && r===reg(y)) {
        const v=st.r[r];
        st.r[r]=v?.half?{b:v.b,full:true}:v?.carry?{b:v.carry,full:true}:undefined;st.flags=undefined;
      } else if (mn==='inc' && r) {
        const v=st.r[r];
        st.r[r]=v?.full?{b:not(v.b)}:v?.c!==undefined?{c:v.c+1|0}:undefined;st.flags=undefined;
      } else if (mn==='not' && r) {
        const v=st.r[r];
        st.r[r]=v?.b?{b:not(v.b)}:undefined;
      } else if ((mn==='and'||mn==='or') && r) {
        const v=st.r[r], w=read(y);
        st.r[r]=mn==='or' && y?.t==='i' && (x.sz===2?signed(y.v):y.v|0)===-1?{c:-1}:v?.b && w?.b?{b:{op:mn,l:v.b,r:w.b}}:undefined;
        st.flags={l:st.r[r],r:{c:0},zero:true};
      } else if (mn==='fnstsw') st.r.eax={sw:st.sw};
      else if (/^f/.test(mn)) {
        const v=x?.t==='m'?{...read(x),g:undefined,f:/^fi/.test(mn)?undefined:float(x)}:undefined;
        if (v?.f!==undefined && Number.isFinite(v.f)) out.floats.push({va:i.va,f:v.f,mn,sz:x.sz});
        if (/^f(?:ld|ild)$/.test(mn)) st.x.push(v);
        else if (/^fld1$/.test(mn)) st.x.push({f:1});
        else if (/^fldz$/.test(mn)) st.x.push({f:0});
        else if (/^fu?comp?$/.test(mn)) {
          st.sw=[st.x.at(-1),x?.t==='m'?v:undefined];
          if (mn.endsWith('p')) st.x.pop();
        } else if (/^fi?st/.test(mn)) {
          const top=st.x.at(-1), off=x?.t==='m'?offset(x):undefined;
          if (off!==undefined) {
            for (let k=0;k<x.sz;k+=4) st.m.delete(off+k);
            out.stores.push({va:i.va,off,v:top,direct:true,real:true,block:b.start});
          } else if (x?.t==='m' && !(x.base==='esp') && !(x.base==='ebp' && framed)) out.outer.push({va:i.va,x,block:b.start});
          if (mn.endsWith('p')) st.x.pop();
        } else if (/^f(?:add|sub|mul|div)r?$|^f(?:chs|abs|sqrt|rndint)$/.test(mn)) {if (st.x.length) st.x[st.x.length-1]=undefined;}
        else if (mn!=='fnclex' && mn!=='fwait') st.x=[];
      } else if (mn==='call') {
        const name=calledName(an,x,()=>st.r[r]?.iat);
        const proc=x.t==='j' && !name?an.funcByVA.get(x.v):undefined;
        const args=st.p.map(p=>variant(p.v));
        out.calls.push({va:i.va,name,proc,target:x.t==='j'?x.v:undefined,member:x.t==='m' && !flat(x),disp:x.disp||0,args,block:b.start});
        if (name && errors.test(name)) fail=true;
        if (name && copies.test(name)) {
          const to=st.r.ecx, from=st.r.edx;
          if (to?.a!==undefined) out.stores.push({va:i.va,off:to.a,v:/Var/.test(name)?variant(from):from,name,block:b.start});
          else out.outer.push({va:i.va,name,to,block:b.start});
        } else if (/^__vbaObjSet/.test(name||'')) {
          const to=st.p.at(-1)?.v;
          if (to?.a!==undefined) out.stores.push({va:i.va,off:to.a,v:st.p.at(-2)?.v,name,block:b.start});
          else out.outer.push({va:i.va,name,to,block:b.start});
        }
        const n=name?takes(name):undefined, own=n?args.splice(args.length-n):[];
        let result, m;
        if (own.length===2 && (m=/^__vbaVarTst(..)$/.exec(name))) result={b:{op:order[m[1]],l:own[0],r:own[1]}};
        else if (own.length===2 && /^__vbaStr(?:Text)?Cmp$/.test(name)) result={three:own};
        else if (own.length===2 && name==='__vbaObjIs') result={b:{op:'Is',l:own[0],r:own[1]}};
        else if (own.length===3 && (m=/^__vbaVarCmp(..)$/.exec(name))) result={b:{op:order[m[1]],l:own[0],r:own[1]},a:own[2]?.a};
        else if (own.length===3 && (m=/^__vbaVar(And|Or)$/.exec(name)) && own[0]?.b && own[1]?.b) result={b:{op:m[1].toLowerCase(),l:own[0].b,r:own[1].b},a:own[2]?.a};
        else if (own.length===2 && name==='__vbaVarNot' && own[0]?.b) result={b:not(own[0].b),a:own[1]?.a};
        else if (own.length===1 && /^__vbaBoolVar(?:Null)?$/.test(name) && own[0]?.b) result={b:own[0].b};
        // Releasing a temporary leaves the other slots as they are.
        const frees=/^__vbaFree(?:Str|Obj|Var)(?:List)?$/.test(name||'');
        if (n===undefined) {st.p=[];if (!frees) st.m.clear();if (!framed) st.sp=undefined;}
        else {
          st.p.length=Math.max(0,st.p.length-n);
          if (st.sp!==undefined) st.sp+=4*n;
          if (n===3 && result?.a!==undefined) st.m.set(result.a,{b:result.b});
          else if (!result && !frees) st.m.clear();
        }
        st.r={ebx:st.r.ebx,esi:st.r.esi,edi:st.r.edi,ebp:st.r.ebp,eax:result||{call:i.va}};
        st.flags=undefined;st.x=[];
      } else if (!/^(?:j|nop|wait|fwait|cld)/.test(mn)) {
        if (r==='esp' && y?.t==='i' && st.sp!==undefined) st.sp+=mn==='add'?y.v:mn==='sub'?-y.v:NaN;
        else if (r==='esp') st.sp=undefined;
        if (r) st.r[r]=undefined;
        // A division by a constant is a multiplication by a scaled one.
        if (/^i?mul$/.test(mn) && !y) out.scaled=true;
        if (mn==='sar' && y?.t==='i') out.shifts.add(y.v);
        if (/^(?:mul|imul|div|idiv|cdq|cwd)$/.test(mn)) {st.r.edx=undefined;if (!y) st.r.eax=undefined;}
        else if (!r && x?.t==='m') {const off=offset(x);if (off!==undefined) {st.m.delete(off);out.stores.push({va:i.va,off,direct:true,block:b.start});}}
        if (/^(?:rep|movs|stos|lods|scas|cmps)/.test(mn)) {st.r={ebx:st.r.ebx};st.m.clear();}
        st.flags=undefined;
      }
      if (i===last && jumps[mn] && b.succ.length===2) {
        const e=relation(jumps[mn]), to=(x?.v??-1)>>>0;
        if (b.succ.includes(to)) out.branches.set(i.va,{va:i.va,e,taken:to,next:b.succ.find(q=>q!==to)??to,block:b.start,own:b.insns.length>1});
      }
    }
    if (st.sp!==undefined && Number.isNaN(st.sp)) st.sp=undefined;
    if (fail) out.fails.add(b.start);
    exits.set(b.start,st);
  }
  return out;
}

// ---- printed text
const level={Imp:1,Eqv:2,Xor:3,Or:4,And:5,'=':7,'<>':7,'<':7,'>':7,'<=':7,'>=':7,Like:7,Is:7,'&':8,'+':9,'-':9,Mod:10,'\\':11,'*':12,'/':12,'^':14};
const word=/\s*(?:("(?:[^"]|"")*")|(#[\d\s.:/-]+(?:[ap]m)?#)|(&[HO][0-9A-F]+)&?|((?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?)([#!@&%]?)|([\p{L}_][\p{L}\p{N}_]*\$?)|(<=|>=|<>|[-+*/\\^&=<>(),.?{}\[\]:]))/yiu;
export function expression(text) {
  const list=[];
  word.lastIndex=0;
  while (word.lastIndex<text.length) {
    const m=word.exec(text);
    if (!m) {if (text.slice(list.end||0).trim()==='') break;return;}
    list.end=word.lastIndex;
    if (m[1]) list.push({k:'str',v:m[1].slice(1,-1).replaceAll('""','"')});
    else if (m[2]) list.push({k:'date',v:m[2]});
    else if (m[3]) list.push({k:'num',v:/^&H/i.test(m[3])?parseInt(m[3].slice(2),16)|0:parseInt(m[3].slice(2),8)|0});
    else if (m[4]) list.push({k:'num',v:Number(m[4]),t:m[5]});
    else if (m[6]) list.push({k:'id',v:m[6]});
    else list.push({k:'op',v:m[7]});
    if (list.length>4000) return;
  }
  let at=0, depth=0;
  const op=()=>{const t=list[at];return t && (t.k==='op' || (t.k==='id' && level[t.v]))?t.v:undefined;};
  const is=v=>list[at]?.k==='op' && list[at].v===v;
  function group() {
    const args=[];
    at++;
    while (at<list.length && !is(')')) {
      if (is(',')) {at++;continue;}
      const e=binary(0);
      if (!e) return;
      args.push(e);
      if (list[at]?.k==='id' && /^To$/i.test(list[at].v)) at++;
    }
    if (!is(')')) return;
    at++;
    return args;
  }
  function primary() {
    const t=list[at];
    let e;
    if (!t) return;
    if (t.k==='op') {
      if (t.v==='-') {at++;const q=binary(13);return q && (q.k==='num'?{...q,v:-q.v}:{k:'neg',e:q});}
      if (t.v!=='(') return;
      const q=group();
      if (q?.length!==1) return;
      e=q[0];
    } else {
      at++;
      if (t.k==='id' && t.v==='Not') {const q=binary(6);return q && {k:'not',e:q};}
      if (t.k==='id' && t.v==='New') {at++;return {k:'new'};}
      e=t.k==='id'?/^(?:True|False)$/.test(t.v)?{k:'num',v:t.v==='True'?-1:0,bool:true}:{k:'id',v:t.v}:t;
    }
    for (;;) {
      if (is('(')) {const args=group();if (!args) return;e={k:'call',f:e,args};}
      else if (is('.')) {at++;if (list[at]?.k!=='id') return;e={k:'member',o:e,v:list[at++].v};}
      else return e;
    }
  }
  function binary(min) {
    if (++depth>200) {depth--;return;}
    let l=primary();
    for (let o=op();l && o && level[o]>min;o=op()) {
      at++;
      const r=binary(level[o]);
      l=r && {k:'bin',op:o,l,r};
    }
    depth--;
    return l;
  }
  const e=binary(0);
  return at===list.length?e:undefined;
}

// ---- comparison of a printed condition with a jump
const bits=new DataView(new ArrayBuffer(8));
function halves(v) {
  bits.setFloat64(0,v,true);
  const out=[bits.getInt32(0,true),bits.getInt32(4,true)];
  bits.setFloat32(0,v,true);out.push(bits.getInt32(0,true));
  const cy=Math.round(v*10000);
  return [...out,cy|0,Math.floor(cy/4294967296)|0];
}
// 1 the same value, -1 two different constants, 0 not known.
function same(e,v) {
  if (!e || !v) return 0;
  if (e.k==='num') {
    if (v.f!==undefined) return e.v===v.f || Math.fround(e.v)===Math.fround(v.f)?1:-1;
    if (v.s!==undefined || v.n) return v.c===e.v?1:0;
    if (v.c===undefined) return 0;
    if ((v.c|0)===(e.v|0) && Number.isInteger(e.v)) return 1;
    if (Number.isInteger(e.v) && (v.c&0xffff)===(e.v&0xffff) && Math.abs(e.v)<65536 && Math.abs(v.c)<65536) return 1;
    return e.t || !Number.isInteger(e.v)?(halves(e.v).includes(v.c|0)?1:0):-1;
  }
  if (e.k==='str') return v.s===undefined?0:v.s===e.v?1:-1;
  if (e.k==='id') return v.n===e.v?1:0;
  return 0;
}
// A comparison in the text as {op,l,r}; anything else counts as "is not zero".
function atom(e) {
  if (e.k==='bin' && turned[e.op]) {
    const call=e.l.k==='call' && /^Str(?:Text)?Cmp$/.test(e.l.f.v||'') && e.l.args.length===2 && e.r.v===0?e.l:undefined;
    return call?{op:e.op,l:call.args[0],r:call.args[1]}:{op:e.op,l:e.l,r:e.r};
  }
  return {op:'<>',l:e,r:{k:'num',v:0,bool:true},plain:true};
}
// 'same', 'not', 'bad' or undefined when the operands leave it open.
export function compare(t,e) {
  if (!e || !e.op || e.op==='and' || e.op==='or') return;
  const known=[];
  const straight=[same(t.l,e.l),same(t.r,e.r)], cross=[same(t.l,e.r),same(t.r,e.l)];
  // One side is the same variable and the other a different constant.
  const clash=(a,b)=>a.includes(-1) && a.includes(1) && !b.includes(1);
  if (clash(straight,cross) || clash(cross,straight)) return 'bad';
  // Nothing to compare: the text names a value that the code did not show here.
  if (!straight.includes(1) && !cross.includes(1) && (t.plain || !e.l || !e.r)) return;
  // An answer that a call or an earlier comparison left behind is tested against
  // zero. That says nothing about the operands it came from. Neither does a
  // register or slot whose origin was lost and which the text does not name.
  if (e.r?.c===0 && straight[0]!==1 && cross[1]!==1) {
    if (!t.plain && t.r.v!==0 && cross[0]!==1) return;
    if (!e.l || (e.l.n && !e.l.call && e.l.c===undefined)) return;
  }
  // A constant inside the instruction has to appear as it is.
  if (e.r?.imm && straight[1]!==1 && cross[0]!==1 && (straight[1]===-1 || cross[0]===-1)) return 'bad';
  const add=(pair,op)=>{
    if (pair.includes(-1)) return;
    known.push({n:pair[0]+pair[1],v:t.op===op?'same':t.op===opposite[op]?'not':'bad'});
  };
  add(straight,e.op);add(cross,turned[e.op]);
  if (!known.length) return t.plain?undefined:'bad';
  if (known.length===2) {
    const [a,b]=known;
    if (a.v===b.v) return a.v;
    if (a.n===b.n) return;
    return a.n>b.n?a.v:b.v;
  }
  return known[0].v;
}
// How many operands of a printed condition occur in one of the code.
function agree(t,e) {
  if (t.k==='not') return agree(t.e,e);
  if (!e || e.op==='and' || e.op==='or' || (t.k==='bin' && (t.op==='And' || t.op==='Or'))) return 0;
  const a=atom(t), hits=(l,r)=>(same(a.l,l)===1)+(same(a.r,r)===1);
  return Math.max(hits(e.l,e.r),hits(e.r,e.l));
}
// The whole condition against a value the code computed without jumping.
function tree(t,e,neg=false) {
  if (t.k==='not') return tree(t.e,e,!neg);
  if (t.k==='bin' && (t.op==='And'||t.op==='Or')) {
    if (e?.op!=='and' && e?.op!=='or') return;
    const pair=(l,r)=>{
      const a=tree(t.l,l,neg), b=tree(t.r,r,neg);
      if (!a || !b) return;
      if (a==='bad' || b==='bad' || a!==b) return 'bad';
      // Both halves agree in sign, so the connective must agree as well.
      return (((t.op==='And')!==neg)===(a==='same')?'and':'or')===e.op?a:'bad';
    };
    // The compiler may take the upper limit of a range first. The order in
    // which more operands agree is the one to judge.
    const v=pair(e.l,e.r), n=agree(t.l,e.l)+agree(t.r,e.r), z=agree(t.l,e.r)+agree(t.r,e.l);
    return z>n || (z===n && v!=='same' && v!=='not')?pair(e.r,e.l):v;
  }
  const v=compare(atom(t),e);
  return v==='same'||v==='not'?(neg?(v==='same'?'not':'same'):v):v;
}

// ---- the way through the code from one decision to the next
function reader(code,flow,lines) {
  const printed=new Set(lines.filter(l=>l.va && l.kind!=='label').map(l=>flow.byVA.get(l.va)));
  // Overflow, bounds and HRESULT checks are not decisions of the source.
  const beside=b=>b.succ.length===2 && b.succ.find((n,k)=>code.fails.has(n) && !code.fails.has(b.succ[1-k]));
  // Gives false when a statement was printed for a block on the way or the
  // procedure ends before another decision.
  const decision=id=>{
    for (let k=0;k<24;k++) {
      const b=code.map.get(id);
      if (!b) return;
      const skip=beside(b);
      if (skip) {id=b.succ.find(n=>n!==skip);continue;}
      const hit=b.succ.length===2 && code.branches.get(b.insns.at(-1)?.va);
      if (hit) return hit;
      if (printed.has(id) || !b.succ.length) return false;
      if (b.succ.length!==1) return;
      id=b.succ[0];
    }
  };
  // Steps from one block to another, without passing the decision itself.
  // undefined: too far to say; Infinity: no way.
  const steps=(from,to,without)=>{
    const seen=new Set([without,from]), line=[[from,0]];
    if (from===to) return 0;
    if (from===without) return Infinity;
    for (let k=0;k<line.length;k++) {
      const [id,n]=line[k];
      if (line.length>48) return;
      for (const q of code.map.get(id)?.succ||[]) {
        if (q===to) return n+1;
        if (!seen.has(q)) {seen.add(q);line.push([q,n+1]);}
      }
    }
    return Infinity;
  };
  return {decision,steps,at:va=>code.branches.get(va)||(flow.byVA.has(va)?decision(flow.byVA.get(va)):undefined)};
}

// Lay the printed condition over the jumps. Returns the blocks that the code
// enters when it holds and when it does not, 'bad' when the two disagree.
function lay(way,cond,branch) {
  const todo=[{t:cond,T:'yes',F:'no',at:branch}], out={yes:[],no:[]};
  for (let k=0;todo.length;k++) {
    const {t,T,F,at}=todo.pop(), v=at.e && tree(t,at.e);
    if (v==='bad') return 'bad';
    if (!v) {
      if (k>4000) return;
      if (t.k==='not') todo.push({t:t.e,T:F,F:T,at});
      else if (t.k==='bin' && t.op==='And') todo.push({t:t.l,T:{t:t.r,T,F},F,at});
      else if (t.k==='bin' && t.op==='Or') todo.push({t:t.l,T,F:{t:t.r,T,F},at});
      else return;
      continue;
    }
    const pair=v==='same'?[at.taken,at.next]:[at.next,at.taken];
    for (const [to,id] of [[T,pair[0]],[F,pair[1]]]) {
      if (typeof to==='string') {if (!out[to].includes(id)) out[to].push(id);continue;}
      const next=way.decision(id);
      if (!next) return next===false?'bad':undefined;
      todo.push({...to,at:next});
    }
  }
  return out;
}

// True when an operand of the printed condition is one of this decision.
function touches(t,e) {
  if (!e || !t) return false;
  if (e.op==='and' || e.op==='or') return touches(t,e.l) || touches(t,e.r);
  if (t.k==='not') return touches(t.e,e);
  if (t.k==='bin' && (t.op==='And' || t.op==='Or')) return touches(t.l,e);
  const a=atom(t);
  return !a.plain && [same(a.l,e.l),same(a.l,e.r),same(a.r,e.l)].includes(1);
}

// Case 1, 4 To 9, Is > 100 as one condition on the value of Select Case.
function choice(subject,text) {
  const list=expression('f('+text.replace(/\bIs\s*(?=[<>=])/g,'Is_ ')+')')?.args;
  const bin=(op,l,r)=>({k:'bin',op,l,r});
  const parts=text.replace(/"(?:[^"]|"")*"/g,q=>'_'.repeat(q.length));
  if (!subject || !list || /[()]/.test(parts)) return;
  let out, k=0;
  for (const part of parts.split(',')) {
    const item=list[k++];
    const e=/\sTo\s/.test(part)?bin('And',bin('>=',subject,item),bin('<=',subject,list[k++])):
      item.k==='bin' && item.l.v==='Is_'?bin(item.op,subject,item.r):bin('=',subject,item);
    out=out?bin('Or',out,e):e;
  }
  return k===list.length?out:undefined;
}

const ends=/^(?:Exit\s|GoTo\b|End$|Return$|Resume\b)/;
// Every decision of the text with the first address on each side of it.
function decisions(lines) {
  const out=[], open=[];
  let waiting=[];
  const drop=q=>{waiting=waiting.filter(w=>w.q!==q);};
  const wait=(q,side)=>waiting.push({q,side});
  const add=(line,text,not)=>{
    const cond=expression(text), q={line,cond:cond && not?{k:'not',e:cond}:cond};
    out.push(q);return q;
  };
  lines.forEach((l,id)=>{
    const text=l.text.trim();
    if (l.kind==='decl' || l.kind==='comment' || !text) return;
    let m;
    if (/^(?:ElseIf|Case)\b/.test(text)) {
      const top=open.at(-1), q=/^Case/.test(text)?top?.now:top;
      if (q) {drop(q);wait(q,'no');}
    }
    if (l.va && !/^(?:Do|Loop|Else|End If|Wend)\b/.test(text)) {for (const w of waiting) w.q[w.side]??=l.va;waiting=[];}
    if ((m=/^(Else)?If\s+(.+?)\s+Then(?:\s+(\S.*))?$/s.exec(text))) {
      const q=add(id,m[2]);
      if (m[1]) open.pop();
      if (m[3]) {q.jump=ends.test(m[3]);if (q.jump) wait(q,'no');return;}
      open.push(q);wait(q,'yes');
    } else if ((m=/^Case\s+(.+)$/s.exec(text)) && open.at(-1)?.subject!==undefined) {
      const top=open.at(-1);
      if (m[1]==='Else') top.now=undefined;
      else {top.now={line:id,cond:choice(top.subject,m[1])};out.push(top.now);wait(top.now,'yes');}
    } else if (/^Else$/.test(text)) {
      const q=open.at(-1);
      if (q) {drop(q);wait(q,'no');}
    } else if (/^End If$/.test(text)) {
      const q=open.pop();
      if (q) {drop(q);if (q.jump) wait(q,'no');}
    } else if ((m=/^(?:Do\s+(While|Until)|(While))\s+(.+)$/s.exec(text))) {
      const q=add(id,m[3],m[1]==='Until');
      open.push(q);wait(q,'yes');
    } else if (/^(?:Do|For\s.*|Select Case\s.*|With\s.*)$/s.test(text)) {
      const q={line:id}, on=/^Select Case\s+(.+)$/s.exec(text);
      if (on) q.subject=expression(on[1])||null;
      open.push(q);if (text==='Do') wait(q,'yes');
    } else if (/^(?:Loop|Next|End Select|End With|Wend)\b/.test(text)) {
      const top=open.pop();
      // What follows the last statement of a loop is its first one.
      if (/^(?:Loop|Wend)\b/.test(text)) {for (const w of waiting) if (w.q!==top && top?.yes) w.q[w.side]??=top.yes;waiting=waiting.filter(w=>w.q===top);}
      if ((m=/^Loop\s+(While|Until)\s+(.+)$/s.exec(text))) add(id,m[2],m[1]==='Until').yes=top?.yes;
      if (top) drop(top);
      if (top?.now) {drop(top.now);wait(top.now,'no');}
    } else if (!l.va && ends.test(text)) for (const w of [...waiting]) if (w.side==='yes') {w.q.jump=true;drop(w.q);}
  });
  return out;
}

// ---- calls and values that the text has to show
// Runtime functions whose Visual Basic name differs from the exported one.
const names=Object.fromEntries(`LeftChar Left,RightChar Right,MidChar Mid,LeftTrim LTrim,RightTrim RTrim,UpperCase UCase,LowerCase LCase,
InStrChar InStr,StrConvVar2 StrConv,VarFromFormat Format,BstrFromFormat Format,CurrentDir CurDir,R8ValFromBstr Val,AnsiValue Asc,CharValue AscW,
BstrFromAnsi Chr,VarBstrFromAnsi Chr,BstrFromChar ChrW,VarBstrFromChar ChrW,BstrFromByte ChrB,GetPresentDate Now,GetTimer Timer,KillFiles Kill,
MakeDir MkDir,RemoveDir RmDir,ChangeDir ChDir,ChangeDrive ChDrive,GetFileAttr GetAttr,SetFileAttr SetAttr,EndOfFile EOF,FileLength LOF,
FileLocation Loc,FileSeek Seek,CreateObject2 CreateObject,RandomNext Rnd,GetMonthOfYear Month,GetDayOfMonth Day,GetYear Year,GetHourOfDay Hour,
GetMinuteOfHour Minute,GetSecondOfMinute Second,GetDayOfWeek Weekday,PackDate DateSerial,PackTime TimeSerial,GetDateValue DateValue,
GetTimeValue TimeValue,ImmediateIf IIf,CVErrFrom CVErr,GetErl Erl,ErrObj Err,CompareBstr StrComp`.split(/,\s*/).map(q=>q.trim().split(' ')));
const direct=new Set(`MsgBox InputBox Trim Space String Replace Split Join StrReverse Filter InStrRev FormatNumber FormatCurrency FormatDateTime
FormatPercent MonthName WeekdayName Dir IsNumeric IsDate IsArray IsEmpty IsNull IsObject IsMissing IsError RGB QBColor Shell DoEvents Beep FreeFile
FileCopy FileLen FileDateTime GetObject CreateObject Command Environ GetSetting SaveSetting DeleteSetting GetAllSettings SendKeys AppActivate
Randomize TypeName VarType DateAdd DateDiff DatePart Sqr Log Exp Sin Cos Tan Atn Round CallByName Choose Switch Partition LoadResString LoadResData
LoadResPicture Array`.toUpperCase().split(/\s+/));
const statements={__vbaRaiseEvent:'RaiseEvent',__vbaError:'Error',__vbaFileOpen:'Open',__vbaFileClose:'Close',__vbaErase:'Erase',__vbaEnd:'End',
  __vbaLenBstr:'Len',__vbaInStr:'InStr',__vbaVarForInit:'For',__vbaPrintFile:'Print',__vbaLineInputStr:'Input'};
function shown(name) {
  if (statements[name]) return statements[name].toUpperCase();
  const m=/^rtc(\w+)$/.exec(name||'');
  if (!m) return;
  const short=m[1].replace(/(?:Var|Bstr)$/,''), word=names[m[1]]||names[short];
  return word?word.toUpperCase():direct.has(m[1].toUpperCase())?m[1].toUpperCase():direct.has(short.toUpperCase())?short.toUpperCase():undefined;
}
// Calling these a second time changes what the program does.
const acts=new Set('MSGBOX INPUTBOX RND SHELL DOEVENTS DIR CREATEOBJECT KILL FILECOPY SENDKEYS SAVESETTING DELETESETTING CALLBYNAME RAISEEVENT'.split(' '));
const identifiers=/[\p{L}_][\p{L}\p{N}_]*/gu;

function callsShown(code,s,f,lines,texts,near,mark) {
  const need=new Map();
  for (const c of code.calls) {
    const word=c.proc && c.proc.va!==f.va?c.proc.name.toUpperCase():shown(c.name);
    if (word) (need.get(word)||need.set(word,{calls:[],seen:[],own:!!c.proc}).get(word)).calls.push(c.va);
  }
  if (!need.size) return;
  const once=new Set();
  lines.forEach((l,id)=>{
    if (l.kind==='decl' || !texts[id].code) return;
    for (const m of texts[id].code.matchAll(identifiers)) {
      const q=need.get(m[0].toUpperCase());
      if (!q) continue;
      const key=l.va+'|'+m.index+'|'+l.text;
      if (l.va && once.has(key)) continue;
      once.add(key);q.seen.push({va:texts[id].va,id});
    }
  });
  for (const [word,q] of need) {
    q.calls.sort((a,b)=>a-b);q.seen.sort((a,b)=>a.va-b.va);
    const left=[];
    let k=0, spare=[];
    for (const w of q.seen) {
      while (k<q.calls.length && q.calls[k]<=w.va) left.push(q.calls[k++]);
      if (left.length) left.pop();else spare.push(w);
    }
    left.push(...q.calls.slice(k));
    left.splice(0,Math.min(left.length,spare.length));
    if (q.calls.length>q.seen.length) for (const va of left) mark(near(va),'lost-call '+word);
    else if (q.seen.length>q.calls.length && (q.own || acts.has(word))) for (const w of spare.slice(0,q.seen.length-q.calls.length)) mark(w.id,'extra-call '+word);
  }
  // The order of the calls in one line. A procedure may change what the next one reads.
  const turns=[...need].flatMap(([word,q])=>q.own || acts.has(word)?q.calls.map(va=>[va,word]):[]).sort((a,b)=>a[0]-b[0]);
  if (turns.length>1) lines.forEach((l,id)=>{
    const said=l.kind==='decl'?[]:finished(texts[id].code,w=>need.has(w) && (need.get(w).own || acts.has(w)));
    if (said.length<2 || new Set(said).size<said.length) return;
    const made=turns.filter(([va])=>va<=texts[id].va).slice(-said.length).map(([,word])=>word);
    if (said.every(w=>made.includes(w)) && said.some((w,i)=>w!==made[i])) mark(id,'call-order');
  });
}
// The names in the order in which VB ends the calls: a call ends after its arguments,
// also in a statement that writes them without parentheses. What stands left of an
// assignment is stored last and left out.
function finished(code,wanted) {
  const ends=[], open=[];
  let start=0, last='', word='';
  if (!/^\s*(?:If|ElseIf|Do|Loop|While|Until|Select|Case|For|Call|Print|Put|Write)\b/i.test(code)) {
    let depth=0;
    for (let i=0;i<code.length && !start;i++) {
      if (code[i]==='(') depth++;else if (code[i]===')') depth--;
      else if (code[i]==='=' && !depth) start=i+1;
    }
  }
  const statement=start?undefined:/^\s*(?:[\p{L}\p{N}_.]*\.)?([\p{L}_][\p{L}\p{N}_]*)(?=\s|$)/u.exec(code);
  const head=statement?statement[0].length-statement[1].length:-1;
  for (const m of code.slice(start).matchAll(/[\p{L}_][\p{L}\p{N}_]*|[()]/gu)) {
    if (m[0]==='(') {open.push(word);word='';}
    else if (m[0]===')') {const done=open.pop();if (done) ends.push(done);}
    else {
      word=wanted(m[0].toUpperCase())?m[0].toUpperCase():'';
      if (!word || code[start+m.index+m[0].length]==='(') continue;
      if (m.index===head) last=word;else ends.push(word);
      word='';
    }
  }
  return last?[...ends,last]:ends;
}

const number=/(?<![\p{L}\p{N}_.])(?:&H([0-9A-F]+)|((?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?)|(True|False)(?![\p{L}\p{N}_]))/giu;
function numbers(code,out=new Set()) {
  for (const m of code.matchAll(number)) out.add(m[1]?Math.abs(parseInt(m[1],16)|0):m[2]?Number(m[2]):m[3].toLowerCase()==='true'?1:0);
  return out;
}
const has=(set,v)=>set.has(Math.abs(v)) || set.has(Math.abs(Math.fround(v))) || set.has(Number(Math.abs(Math.fround(v)).toPrecision(7)));
// Parts of a string constant as the engine prints them between control characters.
const pieces=text=>text.split(/[\x00-\x1f"]+/).filter(Boolean);

function valuesShown(code,lines,texts,at,near,after,mark) {
  const words=new Set(), strings=new Set(), all=new Set();
  // A step of one is not printed.
  // A question mark further on may stand for the missing value.
  const hole=lines.reduce((n,l,id)=>texts[id].code.includes('?')?Math.max(n,texts[id].va):n,0);
  const lost=(va,why)=>{if (va>hole) mark(after(va),why);};
  const silent=lines.some((l,id)=>/^\s*For\s(?!.*\sStep\s)/i.test(texts[id].code));
  lines.forEach((l,id)=>{
    if (l.kind==='decl') return;
    const q=texts[id];
    for (const m of q.code.matchAll(identifiers)) words.add(m[0].toUpperCase());
    for (const x of q.literals) for (const p of pieces(x.text)) strings.add(p);
    numbers(q.code,all);
  });
  const text=v=>pieces(v).every(p=>strings.has(p) || words.has(p.toUpperCase()));
  for (const c of code.calls) {
    if (/^__vba(?:Free|Ary|Hresult|Str(?:Copy|Move)|Var(?:Copy|Dup|Move)|ObjSet|New|LateMem|LateId)/.test(c.name||'')) continue;
    const ids=at.get(c.va);
    for (const v of c.args) if (v?.tag!==undefined) {
      const value=v.f??v.c, omitted=v.tag===10 && v.c===(missing|0);
      if (!ids) {if (!omitted && v.tag!==10 && !(v.s===undefined?has(all,value):text(v.s))) lost(c.va,'lost-value '+(v.s??value));continue;}
      if (value===1 && c.name==='__vbaVarForInit' && !ids.some(id=>/\sStep\s/.test(texts[id].code))) continue;
      const names=new Set(ids.flatMap(id=>[...texts[id].code.matchAll(identifiers)].map(m=>m[0])));
      if (omitted) {if (names.has(v.n)) for (const id of ids) mark(id,'omitted '+v.n);continue;}
      if (names.has(v.n) || names.has(slotName(v.a+8))) continue;
      const fits=v.s!==undefined?pieces(v.s).every(p=>ids.some(id=>texts[id].literals.some(x=>pieces(x.text).includes(p)))):
        has(ids.reduce((n,id)=>numbers(texts[id].code,n),new Set()),value);
      if (!fits) for (const id of ids) mark(id,'argument '+(v.s??value));
    }
  }
  for (const q of code.strings) if (!text(q.s)) lost(q.va,'lost-text '+q.s);
  for (const q of code.floats) if (!has(all,q.f) && !(silent && q.f===1)) lost(q.va,'lost-number '+q.f);
}

// Each call through a vtable is one member in the text, apart from AddRef and
// Release. Forms reach their controls through hidden calls of this kind, and
// so do App, Screen and the like, so only modules and classes are compared.
const ownNames=new WeakMap();
function membersShown(code,s,f,lines,texts,near,mark) {
  const o=s.project?.objects?.[f.obj];
  if (!o || o.controls?.length || !/^(?:Module|Class)$/.test(o.kind)) return;
  const calls=code.calls.filter(c=>c.member && c.disp>8);
  if (!calls.length) return;
  if (!ownNames.has(s)) {
    const all=new Map();
    for (const q of s.an.funcs) (all.get(q.obj)||all.set(q.obj,new Set()).get(q.obj)).add(q.name.toUpperCase());
    ownNames.set(s,all);
  }
  const own=ownNames.get(s).get(f.obj)||new Set(), seen=[], once=new Set();
  for (const [id,l] of lines.entries()) {
    const body=texts[id].code;
    if (l.kind==='decl' || !body || (l.va && once.has(l.va+'|'+l.text))) continue;
    once.add(l.va+'|'+l.text);
    if (/!|\b(?:App|Screen|Printers?|Clipboard|Forms|Load\w*|Unload|SavePicture|Global)\b/i.test(body)) return;
    for (const m of body.matchAll(/([.\s(]?)([\p{L}_][\p{L}\p{N}_]*)/gu))
      if ((m[1]==='.' && !/^field_/.test(m[2])) || (m[1]!=='.' && (own.has(m[2].toUpperCase()) || /^method_/.test(m[2])))) seen.push(texts[id].va);
  }
  if (seen.length>=calls.length) return;
  seen.sort((a,b)=>a-b);
  const open=[], at=calls.map(c=>c.va).sort((a,b)=>a-b);
  let k=0;
  for (const va of seen) {while (k<at.length && at[k]<=va) open.push(at[k++]);open.pop();}
  for (const va of [...open,...at.slice(k)].slice(0,calls.length-seen.length)) mark(near(va),'lost-member at '+va.toString(16));
}

// Visual Basic checks its own sums for overflow and nothing else, so each jo
// belongs to one operator of the source. The same holds for the coprocessor
// and for the helpers of Variant, Currency and string values.
const quiet=/^(?:mov|lea|push|pop|nop|movsx|movzx|not|set\w+|cdq|cwd|jmp|f\w+)$/;
const kinds={fadd:'+',faddp:'+',fiadd:'+',fsub:'+',fsubr:'+',fsubp:'+',fsubrp:'+',fisub:'+',fmul:'*',fmulp:'*',fimul:'*'};
const joins=/^__vba(?:Var|Cy|Str)(Add|Sub|Mul|Cat)$/;
export function operations(code) {
  const out=[], opens=b=>{for (const i of b?.insns||[]) {if (i.mn==='jo') return true;if (!quiet.test(i.mn) || i.mn==='jmp') return false;}return false;};
  for (const b of code.map.values()) {
    let last;
    for (const i of b.insns) {
      const [x,y]=i.ops||[];
      if (i.mn==='jo') {if (last) out.push(last);last=undefined;}
      else if (/^(?:add|sub|inc|dec|imul|neg)$/.test(i.mn)) last=reg(x)==='esp'?undefined:{va:i.va,kind:i.mn==='imul'?'*':i.mn==='add' && y && reg(x) && reg(x)===reg(y)?'+*':'+'};
      else if (!quiet.test(i.mn)) last=undefined;
      // x + x prints as x * 2.
      if (kinds[i.mn]) out.push({va:i.va,kind:i.mn==='fadd' && x?.t!=='m'?'+*':kinds[i.mn]});
    }
    if (last && b.succ.length && b.succ.every(n=>opens(code.map.get(n)))) out.push(last);
  }
  for (const c of code.calls) {const m=joins.exec(c.name||'');if (m) out.push({va:c.va,kind:m[1]==='Cat'?'&':m[1]==='Mul'?'*':'+'});}
  return out.sort((a,b)=>a.va-b.va);
}
function operatorsShown(code,lines,texts,near,mark) {
  const need=operations(code), seen=[], once=new Set();
  if (!need.length) return;
  lines.forEach((l,id)=>{
    const body=texts[id].code;
    if (l.kind==='decl' || l.kind==='label' || !body.trim()) return;
    const key=l.va+'|'+l.text;
    if (l.va && once.has(key)) return;
    once.add(key);
    const va=texts[id].va;
    if (/^\s*Next\b/.test(body)) {seen.push({va,kind:'+'});return;}
    for (const m of body.matchAll(/(?<![\d.]E)[-+](?!\d)|(?<=[\w)\]"\s]\s)[-+]|\*|&(?!H[0-9A-F])(?<=\s&)/gi)) seen.push({va,kind:m[0]==='-'?'+':m[0]});
  });
  seen.sort((a,b)=>a.va-b.va);
  const open=[], fits=(a,b)=>a===b || (a==='+*' && b!=='&');
  let k=0;
  for (const w of seen) {
    while (k<need.length && need[k].va<=w.va) open.push(need[k++]);
    for (let n=open.length-1;n>=0 && n>=open.length-64;n--) if (fits(open[n].kind,w.kind)) {open.splice(n,1);break;}
  }
  const left=new Map();
  for (const q of [...open,...need.slice(k)]) (left.get(q.kind)||left.set(q.kind,[]).get(q.kind)).push(q.va);
  const total=(list,kind)=>list.reduce((n,q)=>n+(q.kind===kind),0);
  for (const [kind,list] of left) {
    const lost=kind==='+*'?list.length:total(need,kind)-total(seen,kind);
    if (lost>0) for (const va of list.slice(0,lost)) mark(near(va),'lost-operator '+kind+' at '+va.toString(16));
  }
}

// Values that instructions build without holding them: small factors from
// scaled addresses and shifts, masks, and one more or less in a comparison.
const small=new Set([0,1,2,3,4,5,6,7,8,9,10,16,32,64,128,255,256,512,1024,10000,32767,32768,65535,65536]);
function inventedShown(code,lines,texts,at,mark) {
  const held=new Set(), list=[...code.immediates];
  const keep=v=>{if (Number.isFinite(v)) {held.add(Math.abs(v));held.add(Math.abs(Math.fround(v)));held.add(Number(Math.abs(Math.fround(v)).toPrecision(7)));}};
  list.forEach((v,k)=>{
    for (const n of [v,v+1,v-1,v&0xffff,v<<16>>16,v&0xff,v/10000]) keep(n);
    bits.setInt32(0,v,true);keep(bits.getFloat32(0,true));
    for (const lo of new Set([0,list[k-1]??0,list[k+1]??0])) {bits.setInt32(0,lo,true);bits.setInt32(4,v,true);keep(bits.getFloat64(0,true));}
  });
  for (const q of code.floats) {keep(q.f);keep(1/q.f);}
  if (code.scaled) for (const v of list) for (const n of code.shifts) if (v>>>0>0xffff) keep(Math.round(2**(32+n)/(v>>>0)));
  // A Byte holds exactly the value of its store, without a sign.
  for (const q of code.bytes) {
    keep(q.v);
    for (const id of at.get(q.va)||[]) {
      const m=/=\s*(-?)(?:(\d+)[&%]?|(True))\s*$/i.exec(texts[id].code);
      if (m && (m[3]?255:m[1]?-m[2]:+m[2])!==q.v) mark(id,'byte '+q.v);
    }
  }
  const known=new Set(code.strings.flatMap(q=>pieces(q.s)));
  // The bits of a mask have to be right to the last one: a neighbour of the constant is no evidence for it.
  const masks=new Set([255,65280,65535]);
  for (const q of code.masks) for (const v of q.values) {masks.add(v);keep(v);}
  for (const v of code.loaded) for (const n of [v,v>>>0,signed(v),v&65535,v&255]) masks.add(n);
  lines.forEach((l,id)=>{
    // A class id in the place of a type name is not Visual Basic.
    const body=texts[id].code.replace(/\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}/gi,()=>{if (l.kind!=='decl') mark(id,'class id');return '';});
    if (!l.va || l.kind==='decl' || l.kind==='label' || !body.trim() || /^\s*(?:\d|On\s|Resume|GoTo|Exit)/i.test(body)) return;
    for (const m of body.matchAll(/\b(?:And|Or|Xor)\s+(-?)(?:&H([0-9A-F]+)|(\d+))[&%]?(?=\)|,|\s*$|\s+(?:And|Or|Xor|Then)\b)/g)) {
      const v=(m[1]?-1:1)*(m[2]?parseInt(m[2],16)|0:+m[3]);
      if (!masks.has(v)) mark(id,'mask '+v);
    }
    // One byte out of the middle: the code reads it at its place, the text divides.
    const plain=body.replace(/( And (?:65280\) \\ 256|16711680\) \\ 65536|-16777216\) \\ 16777216))(?!\d)/g,'');
    for (const v of numbers(plain)) if (!small.has(v) && !held.has(v) && !(code.scaled && v<0x10000)) mark(id,'invented '+v);
    for (const x of texts[id].literals) if (code.strings.length && pieces(x.text).some(p=>!known.has(p))) mark(id,'invented "'+x.text+'"');
  });
}

// A statement that the text runs twice on one path although the code holds it once.
function repeats(lines,texts,mark) {
  const seen=new Map(), above=(a,b)=>{for (let q=b,k=0;q && k<256;q=q.up,k++) if (q===a) return true;return false;};
  let here={up:null};
  const open=[];
  lines.forEach((l,id)=>{
    const body=texts[id].code.trim();
    if (l.kind==='decl' || !body) return;
    if (l.kind==='label' || /^\w+:$/.test(body)) {here={up:here.up};return;}
    if (/^(?:ElseIf|Else|Case)\b/.test(body)) {here={up:open.at(-1)||null};return;}
    if (/^(?:End (?:If|Select|With)|Loop|Next|Wend)\b/.test(body)) {here=open.pop()||{up:null};return;}
    const first=l.va && /^(?:Set\s+)?[\w.()]+\s*=|^[A-Za-z_][\w.]*(?:\s|$)/.test(body) && !/^(?:If|For|Do|While|Select|With|Exit|GoTo|GoSub|Return|On|Resume)\b/.test(body);
    if (first) {
      const key=l.va+'|'+l.text.trim(), before=seen.get(key);
      if (before && above(before,here)) mark(id,'printed twice');else seen.set(key,here);
    }
    if (/^(?:If\b.*\bThen|For\b.*|Do\b.*|While\b.*|Select Case\b.*|With\b.*)$/.test(body)) {open.push(here);here={up:here};}
    else if (ends.test(body)) here={up:here.up};
  });
}

// A variable that the text reads needs its assignments, and nothing that
// outlives the procedure may change without a line.
function storesShown(code,flow,lines,texts,at,near,after,mark) {
  const uses=new Map(), sets=new Map();
  lines.forEach((l,id)=>{
    if (l.kind==='decl' || l.kind==='label') return;
    for (const m of texts[id].code.matchAll(identifiers)) if (/^(?:var|arg)_/.test(m[0])) {
      const list=uses.get(m[0])||uses.set(m[0],[]).get(m[0]);
      if (list.at(-1)!==id) list.push(id);
    }
    const m=/^\s*(?:(?:Set|For(?:\s+Each)?|ReDim(?:\s+Preserve)?|Erase|Next)\s+)?((?:var|arg)_[0-9A-F]+)\b/.exec(texts[id].code);
    if (m) sets.set(id,m[1]);
  });
  const kept=new Set(), tags=new Set();
  for (const q of code.stores) kept.add(q.off);
  for (const q of code.stores) if (q.direct && q.v?.c!==undefined && (q.v.c&~0x8000)>=0 && (q.v.c&~0x8000)<0x4100 && kept.has(q.off+8)) for (const k of [0,4,8,12]) tags.add(q.off+k);
  const shown=(va,name)=>[...at.get(va)||[],after(va)].some(id=>sets.get(id)===name);
  for (const q of code.stores) {
    const name=slotName(q.off), list=uses.get(name);
    if (!list || (q.entry && !q.name && q.v?.c===0) || (q.direct && (tags.has(q.off) || !code.framed))) continue;
    if (shown(q.va,name)) continue;
    const v=q.v, next=after(q.va);
    if (q.name && (v?.c===0 && /ObjSet/.test(q.name))) continue;
    // A constant that went straight into the next statement.
    if (v?.s!==undefined?pieces(v.s).every(p=>texts[next].literals.some(x=>pieces(x.text).includes(p))):
      (v?.f??v?.c)!==undefined && has(numbers(texts[next].code),v.f??v.c)) continue;
    let lo=0, hi=list.length;
    while (lo<hi) {const m=lo+hi>>1;if (texts[list[m]].va<q.va) lo=m+1;else hi=m;}
    // Nobody misses a value that is replaced before anything reads it.
    const id=list[lo], body=id===undefined?'':texts[id].code;
    if (sets.get(id)===name && body.indexOf(name)===body.lastIndexOf(name) && /^\s*(?:Set\s+)?\w+\s*=/.test(body)) continue;
    if (id!==undefined) mark(id,'lost-store '+name+' at '+q.va.toString(16));
  }
  const pairs=new Set(code.outer.filter(q=>q.x && at.has(q.va)).map(q=>q.block+'/'+q.x.base+'/'+q.x.disp));
  for (const q of code.outer) {
    if (at.has(q.va) || code.map.get(q.block).tail || !code.map.get(q.block).succ.length) continue;
    if (q.name?!q.to:!(flat(q.x) || q.base?.n==='arg_8') || q.x.idx) continue;
    if (q.x && [-12,-8,-4,4,8,12].some(k=>pairs.has(q.block+'/'+q.x.base+'/'+((q.x.disp||0)+k)))) continue;
    mark(near(q.va),'lost-effect at '+q.va.toString(16));
  }
}

// A name for a place inside a wider variable shows two variables where the code has one. A parameter begins
// at every fourth byte. An And, Or or Xor on a second byte is the compiler's short form for the whole value.
// A read of four bytes can also fetch an Integer with its neighbour, so alone it proves less than a store.
// Behind a dot the number counts from the start of a record, or of a variable that is passed by reference.
const placed=/(?<![\p{L}\p{N}_.])(?:Me\.)?(arg|var|global|m)_([0-9A-F]+)(?![\p{L}\p{N}_])(\s+(?:And|Or|Xor)\s+-?\d)?/gu;
function partsShown(code,lines,texts,mark) {
  lines.forEach((l,id)=>{
    if (l.kind==='decl' || l.kind==='label') return;
    for (const [,kind,hex,bits] of texts[id].code.matchAll(placed)) {
      const n=parseInt(hex,16), inner=kind==='m'?undefined:code.inner.get(kind==='global'?'g'+n:'f'+(kind==='var'?-n:n));
      if ((kind==='arg' && n&3) || (bits && n&1) || inner || (bits && inner===false)) mark(id,'part of a variable');
    }
    for (const [,hex] of texts[id].code.matchAll(/\.field_([0-9A-F]+)\s+(?:And|Or|Xor)\s+-?[\d&]/g)) if (parseInt(hex,16)&3) mark(id,'part of a variable');
  });
}

export function checkLines(s,f,doc,flow) {
  const lines=doc.lines, marks=new Map();
  if (flow.isPCode || !flow.blocks.length || !lines.length) return marks;
  const mark=(id,why)=>{if (id!=null && id>=0) (marks.get(id)||marks.set(id,[]).get(id)).push(why);};
  const code=readCode(s,f,flow), way=reader(code,flow,lines);
  // What it shows about the data of the modules holds for the other procedures, too.
  doc.inner=[...code.inner].filter(q=>q[0][0]==='g');
  for (const q of decisions(lines)) if (q.cond) {
    const first=way.at(lines[q.line].va);
    if (!first) continue;
    let fit, bad=false;
    for (const b of [first,way.decision(first.next),way.decision(first.taken)]) {
      if (!b) continue;
      const r=lay(way,q.cond,b);
      if (r==='bad') {
        bad||=b===first;
        if (b===first && touches(q.cond,b.e)) break;
        continue;
      }
      fit=r && {...r,b};
      if (r || b===first) break;
    }
    if (!fit) {if (bad) mark(q.line,'condition');continue;}
    const {yes,no,b}=fit;
    // An empty If has one place for both answers. A condition of several parts never does.
    if (yes.some(k=>no.includes(k)) && (yes[0]!==no[0] || yes.length+no.length>2)) {mark(q.line,'condition');continue;}
    const near=(set,to)=>{const n=set.map(k=>way.steps(k,to,b.block));return n.includes(undefined)?undefined:Math.min(...n);};
    for (const [side,right,wrong] of [['yes',yes,no],['no',no,yes]]) {
      const to=q[side] && flow.byVA.get(q[side]);
      if (to===undefined || (to===b.block && side==='yes')) continue;
      const a=near(right,to), z=near(wrong,to);
      if (a!==undefined && z!==undefined && z<a) {mark(q.line,'direction');break;}
    }
  }
  const texts=lines.map(l=>{const literals=[];return {code:l.kind==='comment'?'':masked(l.text,literals),literals};});
  let before=f.va;
  lines.forEach((l,id)=>{texts[id].va=before=l.va||before;});
  const list=lines.map((l,id)=>({va:l.va,id})).filter(q=>q.va && lines[q.id].kind!=='decl' && lines[q.id].kind!=='label').sort((a,b)=>a.va-b.va || a.id-b.id);
  // The printed line nearest before an address, or the first one after it.
  const near=va=>{
    let lo=0, hi=list.length;
    while (lo<hi) {const m=lo+hi>>1;if (list[m].va<=va) lo=m+1;else hi=m;}
    return (list[lo-1]||list[lo])?.id;
  };
  // A line carries the address of its last instruction, so what a statement
  // uses lies before the first line that follows.
  const after=va=>{
    let lo=0, hi=list.length;
    while (lo<hi) {const m=lo+hi>>1;if (list[m].va<va) lo=m+1;else hi=m;}
    return (list[lo]||list[lo-1])?.id;
  };
  const at=new Map();
  for (const q of list) (at.get(q.va)||at.set(q.va,[]).get(q.va)).push(q.id);
  callsShown(code,s,f,lines,texts,near,mark);
  valuesShown(code,lines,texts,at,near,after,mark);
  storesShown(code,flow,lines,texts,at,near,after,mark);
  inventedShown(code,lines,texts,at,mark);
  operatorsShown(code,lines,texts,near,mark);
  membersShown(code,s,f,lines,texts,near,mark);
  partsShown(code,lines,texts,mark);
  repeats(lines,texts,mark);
  // A question mark already says that something is missing.
  for (const id of [...marks.keys()]) if (texts[id].code.includes('?')) marks.delete(id);else flag(lines[id]);
  return marks;
}
const flag=l=>{if (l) l.issues=[...new Set([...l.issues||[],'unproven-line'])];};
// A fault in this reading must not cost the body. The first statement then
// says that the procedure was not checked.
export function secondReading(s,f,doc,flow) {
  try {return checkLines(s,f,doc,flow);}
  catch {flag(doc.lines.find(l=>l.kind!=='decl' && l.text.trim()));return new Map();}
}

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { addr, checkEngine, hash, need, oneLine, readLimited, localPath, safePart } from './files.mjs';

let core;
export function engine() {
  if (!core) {
    checkEngine();
    core = createRequire(import.meta.url)('../vendor/vblens.cjs');
  }
  return core;
}

const codepages = {
  cp949:'euc-kr', cp932:'shift_jis', cp936:'gbk', cp950:'big5',
  cp1250:'windows-1250', cp1251:'windows-1251', cp1252:'windows-1252',
  cp1253:'windows-1253', cp1254:'windows-1254', cp1255:'windows-1255',
  cp1256:'windows-1256', cp1257:'windows-1257', cp1258:'windows-1258', cp874:'windows-874',
};
export const charsets = Object.keys(codepages);
export function codepage(lcid, requested, guesses = []) {
  if (requested && requested !== 'auto') {
    need(charsets.includes(requested), 'OPTION','Unknown code page.');
    return requested;
  }
  const lang = lcid & 0xffff;
  const locale = {
    1042: 'cp949', 1041: 'cp932', 2052: 'cp936', 4100: 'cp936', 1028: 'cp950',
    3076: 'cp950', 1049: 'cp1251', 1058: 'cp1251', 1045: 'cp1250', 1029: 'cp1250',
    1032: 'cp1253', 1055: 'cp1254', 1037: 'cp1255', 1025: 'cp1256',
    1061: 'cp1257', 1066: 'cp1258', 1054: 'cp874',
  }[lang];
  if (locale) return locale;
  const counts = new Map();
  for (const g of guesses) {
    const name = charsets.find(c => codepages[c] === g);
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0] || 'cp1252';
}
// Text that came out of decodeName. A few code pages map a letter to a byte
// that is a different Latin-1 letter, so a second pass must leave it alone.
const settled = new Set();
export function decodeName(str, cp) {
  const t = String(str ?? '');
  if (settled.has(cp+'\0'+t)) return t;
  if (!/[\x80-\xff]/.test(t) || /[^\x00-\xff]/.test(t)) return t;
  const buf = Buffer.from(t,'latin1');
  const {codec} = engine();
  const decoded = codec.decode(buf,cp), again = codec.encode(decoded,cp);
  // Some letters have two codes, such as U+5341 in cp950. The other one is as good.
  if (decoded.includes('\ufffd') || !buf.equals(again)
    && !(buf.length===again.length && codec.decode(again,cp)===decoded)) return t;
  if (decoded !== t && !/[^\x00-\xff]/.test(decoded)) settled.add(cp+'\0'+decoded);
  return decoded;
}

// A name of the file stands in the source without quotes. Only the characters of
// a VB name may stand there: any other one would end the name and start code.
// This follows the code page, because the second byte of a letter can be a sign.
// Names are keys in many tables, so different names get different replacements.
const books=new WeakMap();
function book(s) {
  if (!books.has(s)) books.set(s,{taken:new Set(),number:new Map(),last:new Map(),words:new Set(),rows:new Map(),barred:new Set()});
  return books.get(s);
}
// It starts with a letter: 1End reads as the line number 1 and the statement End, and _ continues the line.
// Libraries have real names with a _ in front, such as _Connection. Those stay.
const signs=/[^\p{L}\p{N}\p{M}_]/gu, first=/^(?!\p{L})(?=.)/u, hidden=/^_[\p{N}\p{M}_]*\p{L}/u;
const plain=(t,library)=>{ const n=t.toWellFormed().replace(signs,'_');return library && hidden.test(n) ? n : n.replace(first,'n'); };
// VB accepts none of these as the name of a procedure. A call of a procedure named End would read as the
// statement that ends the program. A control may have such a name, and so may a member of another library.
const keywords=new Set(('And As ByRef ByVal Call Case Close Const Declare Dim Do Each Else ElseIf Empty End EndIf Enum Eqv Erase Event Exit False For Friend '+
  'Function Get Global GoSub GoTo If Imp Implements In Input Is Let Like Lock Loop LSet Me Mod New Next Not Nothing Null On Open Option Optional Or ParamArray '+
  'Preserve Print Private Public Put RaiseEvent ReDim Rem Resume Return RSet Seek Select Set Shared Static Stop Sub Then To True Type TypeOf Unlock Until Wend '+
  'While With WithEvents Write Xor').toUpperCase().split(' '));
export function cleanName(s, text, library=false) {
  const {taken,number,words,rows,barred}=book(s);
  const {last}=book(s);
  const t=String(text ?? ''), base=plain(t,library)+(barred.has(t.toUpperCase()) ? '_' : '');
  if (base===t) return t;
  // The form parser has already put _ for control characters. Both spellings are one name.
  const key=t.replace(/[\x00-\x1f\x7f]/g,'_').toUpperCase(), full=base.toUpperCase(), id=key+'\0'+full;
  if (!number.has(id)) {
    let end='';
    if (key!==full) for (let n=last.get(full)??2; taken.has((base+end).toUpperCase()); n++) { end='_'+n;last.set(full,n); }
    number.set(id,end);
    taken.add((base+end).toUpperCase());
  }
  const name=base+number.get(id);
  words.add(name.toUpperCase());
  rows.set(t,name);
  return name;
}
// Class and library names: "Lib.Class" or the identifier of a class.
export const cleanPath = (s, text) => /^\{[0-9A-F-]{36}\}$/i.test(text) ? text : text.split('.').map(x=>cleanName(s,x,true)).join('.');
export const sourceName = (s, str, cp, library) => cleanName(s,decodeName(str,cp),library);
export const changedNames = s => [...book(s).rows];
export const holdsChanged = (s, text) => {
  const {words}=book(s);
  return words.size>0 && (String(text ?? '').match(/[\p{L}\p{N}\p{M}_]+/gu)||[]).some(w=>words.has(w.toUpperCase()));
};
function cleanForm(s, form) {
  const heads=new Map((form?.controls || []).map(c=>[c.className+' '+c.name,c]));
  for (const c of heads.values()) heads.set(c.className+' '+c.name,cleanPath(s,c.className || '')+' '+cleanName(s,c.name));
  // A class name with a blank ends where the list of controls says so.
  if (form?.frm) form.frm=form.frm.replace(/^([ \t]*Begin )([^\r\n]+)$/gm,(_,a,b)=>a+(heads.get(b) ??
    b.replace(/^(\S+) (.+)$/s,(_,c,d)=>cleanPath(s,c)+' '+cleanName(s,d))));
  for (const c of form?.controls || []) { c.name=cleanName(s,c.name); if (c.className) c.className=cleanPath(s,c.className); }
  return form;
}
// The engine prints the name of a late bound member as the file holds it. The
// literals of the procedure tell which text is a name: it follows a dot, or := follows it.
// VB writes a member that starts with _ in brackets, as in [_NewEnum].
export const memberName = (s, text) => hidden.test(text) && plain(text,true)===text ? '['+text+']' : cleanName(s,text);
// A name of nothing but name characters is a whole word there, and the dot of a number is none.
const word=/[\p{L}\p{N}\p{M}_]/u, number=/(?:^|[^\p{L}\p{N}\p{M}_])\d+\.$/u;
export const literalsOf = (s, flow) => new Set(flow.blocks.flatMap(b=>b.insns.flatMap(i=>(i.ops || []).map(o=>engine().probeString(s.img,(o.v ?? o.disp ?? 0)>>>0)?.text))));
// The odd texts of a procedure by their first character, the longest first. All lines of the procedure share them.
const oddTexts=new WeakMap();
function oddOf(literals) {
  if (!oddTexts.has(literals)) oddTexts.set(literals,Map.groupBy([...literals].filter(t=>t && plain(t)!==t).sort((a,b)=>b.length-a.length),t=>t[0]));
  return oddTexts.get(literals);
}
export function cleanMembers(s, literals, line, body=true) {
  if (!line.includes('.') && !line.includes(':=')) return line;
  const odd=oddOf(literals), empty=literals.has('');
  if (!odd.size && !empty && !(body && line.includes('._'))) return line;
  const whole=(t,i)=>t.search(signs)>=0 || !word.test(line[i+t.length] ?? ' '), named=line.includes(':=');
  let out='', comment=false;
  for (let i=0;i<line.length;) {
    const member=line[i-1]==='.' && !number.test(line.slice(Math.max(0,i-300),i));
    const hit=(member || named) && odd.get(line[i])?.find(t=>line.startsWith(t,i) && (member || line.startsWith(':=',i+t.length) && !word.test(line[i-1] ?? ' ')) && whole(t,i));
    if (hit) { out+=memberName(s,hit);i+=hit.length;continue; }
    const own=body && member && line[i]==='_' && !comment && /^[\p{L}\p{N}\p{M}_]+/u.exec(line.slice(i))[0];
    if (own) { out+=memberName(s,own);i+=own.length;continue; }
    if (line[i]==="'") comment=true;
    if (empty && member && !comment && /[\s(,)]/.test(line[i])) out+='?';
    if (line[i]!=='"') { out+=line[i++];continue; }
    const text=/^"(?:[^"]|"")*"?/.exec(line.slice(i))[0];
    out+=text;i+=text.length;
  }
  return empty && !comment && /[\p{L}\p{N}_)]\.$/u.test(line) && !number.test(line.slice(-300)) ? out+'?' : out;
}
// A handler is named after its control, also when the control got another name.
function cleanMember(s, controls, text) {
  const of=controls.filter(c=>text.toUpperCase().startsWith(c.toUpperCase()+'_')).sort((a,b)=>b.length-a.length)[0];
  if (of===undefined || cleanName(s,of)===of) return cleanName(s,text);
  const name=cleanName(s,text.slice(0,of.length))+'_'+cleanName(s,text.slice(of.length+1));
  book(s).words.add(name.toUpperCase());
  return name;
}
// The name of an object as the file holds it.
const storedNames=new WeakMap();
export const storedName = o => storedNames.get(o) ?? o.name;
export function cleanNames(s) {
  const p=s.project, {taken,barred}=book(s), clean=(o,...keys)=>{ for (const k of keys) if (typeof o[k]==='string') o[k]=cleanPath(s,o[k]); };
  // A name that stays as it is comes first. No other name may take its place.
  const all=[...p.objects.flatMap(o=>[o.name,...o.methodNames||[],...(o.methods||[]).map(m=>m.name),...o.controls.map(c=>c.name)]),
    ...(p.declares||[]).map(d=>d.func),...[...s.forms.values()].flatMap(f=>f.controls.map(c=>c.name))];
  const procedures=[...p.objects.flatMap(o=>[...o.methodNames||[],...(o.methods||[]).map(m=>m.name)]),...(p.declares||[]).map(d=>d.func)];
  for (const n of procedures) if (keywords.has((n||'').toUpperCase())) barred.add(n.toUpperCase());
  for (const n of all) if (n && plain(n)===n && !barred.has(n.toUpperCase())) taken.add(n.toUpperCase());
  if (typeof p.projectName==='string') p.projectName=cleanName(s,p.projectName);
  const owners=new Map();
  for (const o of p.objects) {
    const controls=o.controls.map(c=>c.name), before=o.name;
    owners.set(o.index,{controls,before});
    o.name=cleanName(s,before);
    if (o.name!==before && !rawNames.has(o)) rawNames.set(o,before);
    if (!storedNames.has(o)) storedNames.set(o,before);
    if (o.methodNames) o.methodNames=o.methodNames.map(n=>n==null ? n : cleanMember(s,controls,n));
    for (const m of o.methods || []) if (m.name) m.name=cleanMember(s,controls,m.name);
    for (const c of o.controls) {
      c.name=cleanName(s,c.name);
      clean(c,'className','libName');
      for (const e of c.events || []) if (e.name) e.name=cleanName(s,e.name);
    }
  }
  for (const c of p.components || []) clean(c,'libName','name');
  for (const d of p.declares || []) if (cleanName(s,d.func)!==(d.func||'')) { d.symbol??=d.func; d.func=cleanName(s,d.func); }
  for (const f of new Set([...s.an.funcs,...s.pcode.values()])) {
    const {controls=[],before}=owners.get(f.obj)||{};
    const name=f.name, path=v=>v.split('.').map(x=>cleanName(s,x)).join('.');
    if (name) f.name=cleanMember(s,f.ctl?[f.ctl,...controls]:controls,name);
    if (f.ctl) f.ctl=cleanName(s,f.ctl);
    if (f.event) f.event=cleanName(s,f.event);
    if (f.fullName) f.fullName=f.fullName===before+'.'+name ? p.objects[f.obj].name+'.'+f.name : path(f.fullName);
    if (f.aliases) f.aliases=f.aliases.map(path);
  }
  for (const [k,v] of s.an.globals || []) s.an.globals.set(k,v.split('.').map(x=>cleanName(s,x)).join('.'));
  for (const form of s.forms.values()) cleanForm(s,form);
}
// The names of a type library. Its parameters are "Name As Type" or "Name:Type", and a type can end with * or ().
const cleanType = (s, t) => t.replace(/^(\{[0-9A-F-]{36}\}|[^*()?]*)([*()?]*)(.*)$/is,(_,a,b,c)=>cleanPath(s,a)+b+(c ? cleanName(s,c,true) : ''));
const cleanParameter = (s, t) => {
  const [,name,by,type]=/^(.*?)( As |:)(.*)$/s.exec(t) || [,t,'',''];
  return cleanName(s,name,true)+by+cleanType(s,type);
};
export function cleanLibrary(s, tl, cp) {
  tl.name=sourceName(s,tl.name,cp,true);
  for (const t of tl.types) {
    t.name=sourceName(s,t.name,cp,true);
    for (const i of t.impls || []) i.name=sourceName(s,i.name,cp,true);
    for (const f of t.funcs || []) {
      f.name=sourceName(s,f.name,cp,true);
      if (f.ret) f.ret=cleanType(s,f.ret);
      for (const p of f.params || []) { p.name=sourceName(s,p.name,cp,true); p.type=cleanType(s,p.type); }
    }
  }
  return tl;
}
function cleanClass(s, k) {
  for (const key of ['name','lib','iface','base']) if (typeof k[key]==='string') k[key]=cleanPath(s,k[key]);
  if (k.events) k.events=k.events.map(n=>cleanName(s,n,true));
  if (k.eventParams) k.eventParams=k.eventParams.map(l=>l.map(p=>cleanParameter(s,p)));
  for (const d of Object.values(k.dispids || {})) { d.name=cleanName(s,d.name,true); d.type=cleanType(s,d.type || ''); }
  for (const m of [...Object.values(k.members || {}),...[...k.byOffset?.values() || []].flat()]) {
    m.name=cleanName(s,m.name,true);
    if (m.ret) m.ret=cleanType(s,m.ret);
    if (m.params) m.params=m.params.map(p=>k.byOffset ? cleanParameter(s,p) : cleanType(s,p));
  }
  return k;
}

// The engine reads names as Latin-1. Decode them once, before any procedure is
// decompiled, so that headers, bodies and tables agree. The form parser compares
// the object name with raw bytes and still needs the first form.
const rawNames = new WeakMap();
const asStored = o => rawNames.has(o) ? {...o,name:rawNames.get(o)} : o;
function decodeForm(form, cp) {
  for (const c of form?.controls || []) c.name = decodeName(c.name,cp);
  if (form?.frm) form.frm = form.frm.replace(/^(\s*Begin \S+ )([^\r\n]+)$/gm,(_,a,b)=>a+decodeName(b,cp));
  return form;
}
export function decodeNames(s, cp) {
  const fix = (o,...keys) => { for (const k of keys) if (typeof o[k]==='string') o[k] = decodeName(o[k],cp); };
  const p = s.project;
  fix(p,'projectName');
  for (const o of p.objects) {
    const before = o.name;
    fix(o,'name');
    if (o.name !== before) rawNames.set(o,before);
    if (o.methodNames) o.methodNames = o.methodNames.map(n=>n==null ? n : decodeName(n,cp));
    for (const m of o.methods || []) fix(m,'name');
    for (const c of o.controls) fix(c,'name','className','libName');
  }
  const parts = v => v.split(/(\.)/).map(x=>decodeName(x,cp)).join('');
  for (const f of [...s.an.funcs,...s.pcode.values()]) {
    fix(f,'name','ctl');
    if (f.fullName) f.fullName = parts(f.fullName);
    if (f.aliases) f.aliases = f.aliases.map(parts);
  }
  for (const [k,v] of s.an.globals || []) s.an.globals.set(k,decodeName(v,cp));
  for (const form of s.forms.values()) decodeForm(form,cp);
  cleanNames(s);
}
export function retryForm(s, g, cp, t, parse = engine().parseForm) {
  const original=g.form;
  if (!original?.errors?.length && !original?.controls.some(q=>q.partial)) return;
  const partial=f=>f.controls.filter(c=>c.partial).length;
  const oldPartial=partial(original);
  for (const trial of [1,2,4,3,5,6,7]) {
    let next;
    try {
      next=cleanForm(s,decodeForm(parse(s.img,s.project,asStored(g.o),original.codepage||codepages[cp],undefined,trial),cp));
    } catch {continue;}
    if (!next?.frm || next.errors.length>=original.errors.length && partial(next)>=oldPartial) continue;
    if (next.errors.length>original.errors.length || partial(next)>oldPartial ||
        next.controls.length<original.controls.length) continue;
    const intact=original.controls.every((c,i)=>c.name.toUpperCase()===next.controls[i].name.toUpperCase() &&
      c.typeCode===next.controls[i].typeCode && c.cId===next.controls[i].cId);
    if (!intact) continue;
    g.form=next;
    s.forms.set(g.o.index,next);
    t.forms(g.file,trial,original.controls.length,next.controls.length,original.errors.length,next.errors.length,oldPartial,partial(next));
    return;
  }
}

export function repairForm(s,g,cp,raw,t,preamble) {
  const {codec,parseForm}=engine();
  const proposed=raw.slice();
  if (!g.form) return proposed;
  if (g.form.frm.includes('\ufffd')) {
    // Do not let a guessed code page replace high bytes with fabricated text.
    const dec=new TextDecoder(codepages[cp]);
    const fromBytes=(bytes)=>{
      const original=dec.decode(bytes);
      if (!original.includes('\ufffd')) return original;
      const value=codec.decode(Buffer.from(bytes),cp);
      return !value.includes('\ufffd') && codec.encode(value,cp).equals(Buffer.from(bytes)) ? value : original;
    };
    try {
      const patched=cleanForm(s,decodeForm(parseForm(s.img,s.project,asStored(g.o),codepages[cp],fromBytes),cp));
      const lines=preamble(s,{...g,form:patched});
      if (lines.length===raw.length && patched.controls.length===g.form.controls.length) {
        for (let i=0;i<lines.length;i++) {
          if (raw[i].includes('\ufffd') && !lines[i].includes('\ufffd') &&
            raw[i].split('=')[0]===lines[i].split('=')[0]) proposed[i]=lines[i];
        }
      }
    } catch { /* UTF-8 evidence and encoding warnings are retained */ }
  }
  return proposed.map((s,i)=>{
    const line=s.replace(/^(\s*Name\s*=\s*")([^"]+)(".*)$/i,(_,a,b,c)=>{
      const decoded=decodeName(b,cp);
      return /^[\p{L}\p{N} ._-]+$/u.test(decoded) ? a+decoded+c : a+b+c;
    });
    if (line!==raw[i]) t.changes('',g.file,i+1,i+1,'','form-codepage',hash(raw[i]),hash(line));
    return line;
  });
}

export function encodeReview(source, cp) {
  const {codec} = engine();
  // The same text as in the UTF-8 file, which cannot hold half a surrogate pair.
  const text = source.toWellFormed();
  const bytes = codec.encode(text,cp);
  const back = codec.decode(bytes,cp);
  const losses = [];
  if (back !== text) {
    const a = text.split('\r\n'), b = back.split('\r\n');
    for (let n=0; n<a.length; n++) if (a[n] !== b[n]) losses.push(n+1);
  }
  return { bytes, losses };
}

// Refuse unchecked offsets before invoking an upstream parser on untrusted data.
export function preflight(bytes) {
  need(bytes.length >= 256 && bytes.readUInt16LE(0) === 0x5a4d, 'FORMAT','Expected a 32-bit VB5/6 PE file.');
  const p = bytes.readUInt32LE(60);
  need(p >= 64 && p + 120 <= bytes.length && bytes.readUInt32LE(p) === 0x4550, 'FORMAT','Invalid PE header.');
  const count = bytes.readUInt16LE(p+6), opt = bytes.readUInt16LE(p+20);
  need(bytes.readUInt16LE(p+4) === 0x14c && bytes.readUInt16LE(p+24) === 0x10b, 'FORMAT','Only 32-bit x86 Visual Basic 5/6 is supported.');
  const start = p + 24 + opt;
  need(count > 0 && count <= 96 && opt >= 96 && start + count*40 <= bytes.length, 'FORMAT','Invalid PE section table.');
  let total = 0;
  for (let i=start; i<start+count*40; i+=40) {
    const size = bytes.readUInt32LE(i+16), from = bytes.readUInt32LE(i+20);
    total += size;
    need(!size || (from > 0 && from + size <= bytes.length && total <= bytes.length*2), 'FORMAT','Invalid section extents.');
  }
  const {Image,findVBHeader} = engine();
  const img = new Image(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength));
  const h = findVBHeader(img);
  need(h && img.isMapped(h+103), 'NOT_VB','No intact classic VB5/6 header. VB.NET and packed images are outside this workflow.');
  const info = img.u32(h + 0x30), ot = img.u32(info+4);
  const objects = img.u32(ot+0x30), n = img.u16(ot+0x2a);
  need(img.isMapped(info) && img.isMapped(ot) && n > 0 && n <= 4096 && img.isMapped(objects)
    && img.isMapped(objects+n*48-1), 'FORMAT','Incomplete VB project or object descriptors.');
  // The engine walks the code range address by address, so a wrong end costs minutes.
  need(img.u32(info+0x10) <= img.imageBase + img.sizeOfImage, 'FORMAT','The code range ends outside the image.');
  let methods=0, controls=0;
  for (let k=0; k<n; k++) {
    const d = objects + k*48;
    const oi = img.u32(d);
    const methodCount = img.u32(d+0x1c);
    need(methodCount < 65536, 'LIMIT','Excessive VB table dimensions.');
    if (img.u32(d+0x20)) methods += methodCount;
    if (!oi || !img.isMapped(oi)) continue;
    methods += img.u16(oi+0x20);
    if (img.u32(d+0x28)&2) {
      methods += img.u16(oi+0x60);
      const c = img.u32(oi+0x58);
      if (c<10000) controls += c;
    }
    need(methods <= 500000 && controls <= 100000, 'LIMIT','Excessive VB table dimensions.');
  }
  return {n};
}

export function openProject(bytes, opts={}) {
  const {n} = preflight(bytes);
  const {Session,parseForm} = engine();
  const s = new Session(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),'input.bin');
  const project = s.project;
  need(project.objects.length === n && project.objects.every((o,k)=>o.index === k),
    'FORMAT','At least one VB object was unreadable. Refusing to misattribute its procedures.');
  need(s.an.funcs.length <= 100000 && new Set(s.an.funcs.map(f=>f.va)).size === s.an.funcs.length,
    'LIMIT','Ambiguous or excessive procedure records.');
  const cp = codepage(project.lcid,opts.encoding,[...s.forms.values()].map(q=>q.codepage));
  if (opts.encoding && opts.encoding !== 'auto') {
    for (const obj of project.objects) if (obj.formDataVA) {
      s.forms.set(obj.index,parseForm(s.img,project,obj,codepages[cp]));
    }
  }
  decodeNames(s,cp);
  return {s, cp};
}

function environment(name) {
  const key=Object.keys(process.env).find(k=>k.toLowerCase()===name.toLowerCase());
  return key ? process.env[key] : undefined;
}
export function systemLibraries(enabled) {
  if (!enabled || process.platform !== 'win32') return [];
  const base = environment('CommonProgramFiles(x86)') || environment('CommonProgramFiles');
  if (!base || !/^[a-z]:[\\/]/i.test(base)) return [];
  const file = path.join(base, 'System', 'ado', 'msado15.dll');
  return fs.existsSync(file) ? [file] : [];
}

function componentFiles(s, opts) {
  const roots = (opts.libraryDirs||[]).map(d=>[localPath(d),'component-directory']);
  const windows=environment('SystemRoot');
  if (opts.system && process.platform==='win32' && windows && /^[A-Za-z]:[\\/]/.test(windows)) {
    roots.push([path.join(windows, 'SysWOW64'),'windows-control']);
    if (process.arch==='ia32' || !fs.existsSync(path.join(windows,'SysWOW64'))) {
      roots.push([path.join(windows,'System32'),'windows-control']);
    }
  }
  if (!roots.length) return [];
  const allowed=new Map();
  for (const c of s.project.components) {
    // Restrict the input to a filename and a matching registered class/library
    // GUID. Never resolve a target-supplied directory, URL, or search path.
    const leaf=c.file||'';
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,90}\.ocx$/i.test(leaf) || !safePart(leaf) || !c.guid) continue;
    const key=leaf.toLowerCase();
    if (!allowed.has(key)) allowed.set(key,{leaf,ids:new Set()});
    allowed.get(key).ids.add(c.guid.toUpperCase());
  }
  need(allowed.size<=256,'LIMIT','Too many external control names.');
  const hits=[];
  for (const [folder,kind] of roots) {
    if (!fs.existsSync(folder)) {
      need(kind==='windows-control','LIBRARY','Library directory not found.');
      continue;
    }
    need(fs.lstatSync(folder).isDirectory(),'LIBRARY','Use an ordinary library directory.');
    const alias=process.platform==='win32'?null:
      new Map(fs.readdirSync(folder).filter(s=>allowed.has(s.toLowerCase())).map(s=>[s.toLowerCase(),s]));
    for (const [key,{leaf,ids}] of allowed) {
      const file=path.join(folder,alias?.get(key)||leaf);
      if (fs.existsSync(file)) hits.push([file,kind,ids,key]);
    }
  }
  return hits;
}

// Stack slots of four bytes that an event's parameters take.
export const argumentSlots = params => params.reduce((n,p)=>
  n + (/ As (?:Double|Currency|Date)$/i.test(p) ? 2 : / As Variant$/i.test(p) ? 4 : 1),0);

// Some VB controls prepend nine container slots to the outgoing interface.
// Accept that layout only when the component, event GUID, form and native
// argument count independently point to the same uniquely named procedure.
export function bindEvents(s, classes) {
  const bound=new Map();
  for (const desc of s.project.components) {
    const matches=classes.filter(c=>c.clsid && c.clsid.toUpperCase()===desc.guid.toUpperCase());
    if (matches.length!==1) continue;
    for (const id of desc.raw) {
      if (!/^\{[0-9A-F-]{36}\}$/i.test(id)) continue;
      const key=id.toUpperCase();
      if (bound.has(key)) bound.set(key,null);
      else bound.set(key,{desc,type:matches[0]});
    }
  }
  const evidence=[];
  const taken=new Set(s.an.funcs.map(f=>f.obj+'/'+f.name.toUpperCase()));
  const handlers=new Map(s.an.funcs.filter(f=>s.pcode.has(f.va) && f.event).map(f=>[[f.obj,f.ctl,f.event].join('/'),f]));
  for (const obj of s.project.objects) {
    const form=s.forms.get(obj.index);
    if (!form) continue;
    for (const c of obj.controls) {
      if (!c.eventGuid) continue;
      const choice=bound.get(c.eventGuid.toUpperCase());
      if (!choice) continue;
      const {desc,type}=choice;
      const shift=c.eventCount-type.events.length;
      if (shift!==9 && shift!==0) continue;
      const controls=form.controls.filter(e=>e.name.toUpperCase()===c.name.toUpperCase());
      if (!controls.length || !controls.every(k=>[desc.name,type.name,c.className].some(n=>
        n && k.className.split('.').at(-1).toUpperCase()===n.split('.').at(-1).toUpperCase()))) continue;
      const indexed=controls.some(c=>c.arrayIndex!=null);
      for (const event of c.events) {
        // P-Code handlers have no native target. Their slot is in the generated name.
        const f=s.an.funcByVA.get(event.targetVA) ||
          handlers.get([obj.index,c.name,'Event'+event.slot].join('/'));
        if (!f || f.kind!=='event' || f.ctl!==c.name || f.obj!==obj.index || !/_Event\d+$/i.test(f.name)) continue;
        const slot=event.slot-shift;
        const name=type.events[slot], args=type.eventParams[slot];
        if (!name || !args) continue;
        const proposed=c.name+'_'+name;
        const signature=indexed?['Index As Integer',...args]:args;
        const actual=f.argBytes/4-1;
        const key=obj.index+'/'+proposed.toUpperCase();
        let verdict='bound';
        if (argumentSlots(signature)!==actual) verdict='arity-mismatch';
        else if (taken.has(key)) verdict='duplicate';
        else if (!/^[\p{L}][\p{L}\p{N}_]{0,254}$/u.test(proposed)) verdict='invalid-name';
        evidence.push([addr(f.va),desc.guid,event.slot,shift,actual,argumentSlots(signature),proposed,verdict]);
        if (verdict!=='bound') continue;
        event.name=name;
        c.isArray=indexed;
        f.event=name;
        f.name=proposed;
        f.fullName=obj.name+'.'+proposed;
        const code=s.pcode.get(f.va);
        if (code) Object.assign(code,{name:proposed,fullName:f.fullName,event:name});
        const paramNames=signature.map(v=>v.split(' ')[0].toUpperCase());
        if (paramNames.every(v=>/^[A-Z][A-Z0-9_]*$/.test(v)) && new Set(paramNames).size===signature.length) {
          f.eventParams=signature;
        }
        taken.add(key);
      }
    }
  }
  return evidence;
}

export function enrich(s, opts) {
  const { loadTypeLibFromFile } = engine();
  const original = new Map(s.an.funcs.map(f=>[f.va,{name:f.name,fullName:f.fullName}]));
  const libs=[], classes=[], seen = new Set();
  const files = [...(opts.libs || []).map(file=>[file,'explicit']),
    ...systemLibraries(opts.system).map(file=>[file,'windows-ado']), ...componentFiles(s,opts)];
  const bound=new Set();
  let total=0;
  for (const [file,source,expected,key] of files) {
    if (key && bound.has(key)) continue;
    let data;
    try { data = readLimited(file, 64*1024*1024); }
    catch (e) {
      if (source==='explicit') throw e;
      libs.push({source,status:'unavailable'}); continue;
    }
    total+=data.length;
    need(total<=512*1024*1024,'LIMIT','Type library input exceeds the combined limit.');
    const sha256 = hash(data);
    if (seen.has(sha256)) continue;
    const bytes = new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
    let tl;
    try {tl=loadTypeLibFromFile(bytes);} catch {}
    if (!tl || !tl.types.length || (source === 'windows-ado' && tl.name.toUpperCase() !== 'ADODB')) {
      need(source !== 'explicit','LIBRARY','Cannot read the supplied MSFT type library as data.');
      libs.push({source,sha256,status:'unreadable'}); continue;
    }
    const ids = new Set(tl.types.map(t=>t.guid?.toUpperCase()).filter(Boolean));
    if (tl.guid) ids.add(tl.guid.toUpperCase());
    if (expected) {
      const allowed=new Set(tl.types.filter(t=>t.kind==='coclass' && t.guid).map(t=>t.guid.toUpperCase()));
      if (tl.guid) allowed.add(tl.guid.toUpperCase());
      if (![...expected].some(id=>allowed.has(id))) {
        libs.push({source,sha256,status:'guid-mismatch'});continue;
      }
      bound.add(key);
    }
    seen.add(sha256);
    const matched = s.project.components.filter(c=>c.guid && ids.has(c.guid.toUpperCase())).length;
    classes.push(...engine().controlClassesFromTypeLib(tl).map(k=>cleanClass(s,k)));
    s.loadTypeLib(bytes);
    // The engine keeps the names of the library in its own tables.
    const {INTERFACES_BY_GUID,INTERFACES_BY_NAME,VB_CLASSES_BY_CLSID,VB_CLASSES_BY_EVENT_GUID,VB_CLASSES_BY_NAME}=engine();
    for (const k of new Set([INTERFACES_BY_GUID,INTERFACES_BY_NAME,VB_CLASSES_BY_CLSID,VB_CLASSES_BY_EVENT_GUID,VB_CLASSES_BY_NAME]
      .flatMap(m=>Object.values(m)))) if (k.lib===tl.name) cleanClass(s,k);
    cleanNames(s);
    libs.push({source,sha256,name:oneLine(tl.name),guid:tl.guid,version:tl.version,
      types:tl.types.length,matchedComponents:matched,componentIds:s.project.components.filter(c=>c.guid && ids.has(c.guid.toUpperCase())).map(c=>c.guid.toUpperCase()),status:'parsed'});
  }
  for (const k of classes) {
    k.controls=s.project.components.filter(c=>c.guid && k.clsid && c.guid.toUpperCase()===k.clsid.toUpperCase())
      .flatMap(c=>c.raw);
  }
  // The engine carries the event lists of common controls. Use one only for a
  // component with the same class id that no supplied library describes.
  const known=new Set(classes.map(c=>c.clsid?.toUpperCase()));
  const bundled=new Set(s.project.components.map(c=>c.guid?.toUpperCase()).filter(id=>id && !known.has(id))
    .map(id=>engine().VB_CLASSES_BY_CLSID[id]).filter(c=>c && c.lib!=='VB'));
  const bindings=bindEvents(s,[...classes,...bundled]);
  // A guessed event name must not shadow another procedure in its module.
  const names = new Map();
  for (const f of s.an.funcs) {
    const key=f.obj + '/' + f.name.toUpperCase();
    names.set(key,(names.get(key)||0)+1);
  }
  const renames = [];
  for (const f of s.an.funcs) {
    const old=original.get(f.va);
    if (old.name===f.name) continue;
    const ambiguous=names.get(f.obj + '/' + f.name.toUpperCase())>1 || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(f.name);
    renames.push([addr(f.va),old.name,f.name,ambiguous?'rejected':'library']);
    if (ambiguous) Object.assign(f, old);
  }
  return {libs,renames,bindings,classes};
}

// Bind control names to a single class before using its DISPIDs. Local
// aliases are deliberately dropped as soon as another write is observed.
export function controlsFor(group,classes) {
  const table=new Map();
  if (!group.form) return table;
  const installed=engine();
  const names=new Map();
  for (const ctrl of group.form.controls) {
    const key=ctrl.name.toUpperCase(), cls=ctrl.className.split('.').at(-1).toUpperCase();
    if (!names.has(key)) names.set(key,new Set());
    names.get(key).add(cls);
  }
  for (const c of group.o.controls) {
    const name=c.name.toUpperCase();
    const existing=names.get(name);
    if (!existing || existing.size!==1) continue;
    const found=classes.filter(k=>k.clsid && k.controls?.includes(c.eventGuid) && existing.has(k.name.toUpperCase()));
    const builtin=installed.classByName(c.className);
    const chosen=found.length===1?found[0]:found.length===0 && builtin && builtin.eventsGuid &&
      c.eventGuid===builtin.eventsGuid && existing.has(builtin.name.toUpperCase())?builtin:null;
    if (!chosen) continue;
    if (table.has(name) && table.get(name)!==chosen) table.set(name,null);
    else table.set(name,chosen);
  }
  return table;
}

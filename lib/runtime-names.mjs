// Names that a procedure of the project and a function of the runtime share, in native code.
import {engine} from './engine.mjs';
import {runtimeCalls} from './native-module.mjs';
import {masked} from './review.mjs';

// The Visual Basic name of a runtime function, without the $ or the = that the engine prints behind it.
function runtimeWord(name) {
  const [,word,wide='']=/^__vba(?:(InStrB?|StrComp|Mid(?=Stmt)|Len(?=Bstr|Var))\w*?)(B?)$/.exec(name)||[];
  return (word ? word+(word==='Len' ? wide : '') : /^rtc/.test(name) ? engine().vbRuntimeName(name).replace(/\$?(?: =)?$/,'') : '').toUpperCase();
}
const procedures=new WeakMap();
function namesSeenBy(s, f) {
  if (!procedures.has(s)) {
    const own=new Map(), open=new Set();
    for (const q of [...s.an.funcs||[],...s.pcode?.values()||[]]) {
      const word=(q.name||'').toUpperCase();
      (own.get(q.obj)||own.set(q.obj,new Set()).get(q.obj)).add(word);
      if (s.project?.objects[q.obj]?.kind==='Module') open.add(word);
    }
    procedures.set(s,{own,open,words:new Set([...s.an.iatNames?.values()||[]].map(runtimeWord).filter(Boolean))});
  }
  const {own,open,words}=procedures.get(s);
  const controls=new Set([...s.forms?.get?.(f.obj)?.controls||[],...s.project?.objects[f.obj]?.controls||[]].map(c=>(c.name||'').toUpperCase()));
  return [...words].flatMap(word=>open.has(word) || own.get(f.obj)?.has(word) ? [{word}] : controls.has(word) ? [{word,control:true}] : []);
}
// VB looks for a name in the module and in the standard modules before it looks in its runtime.
// So the runtime function needs VBA. in front when a procedure or a control has its name. The calls of the
// procedure tell which of the two a line means. A line that they do not explain gets a mark.
const outsideVBA=/^(?:LOADRES\w+|SPC|TAB)$/;
export function nameRuntime(s, f, flow, lines) {
  const words=namesSeenBy(s,f);
  if (!words.length) return;
  const {an}=s, calls=runtimeCalls(s,flow).map(([va,name])=>({va,word:runtimeWord(name),runtime:true,sets:/^rtcSet(?:Date|Time)/.test(name)}));
  const slots=new Map((s.project.objects[f.obj]?.methods||[]).map(m=>[m.vtableOffset,an.funcByVA.get(m.targetVA)?.name ?? m.name]));
  for (const b of flow.blocks) for (const i of b.insns) if (i.mn==='call') {
    const o=i.ops?.[0], name=o?.t==='j' ? an.funcByVA.get(o.v)?.name : o?.t==='m' && o.base ? slots.get(o.disp||0) : '';
    if (name) calls.push({va:i.va,word:name.toUpperCase()});
  }
  const code=lines.filter(l=>l.kind!=='decl' && l.kind!=='comment' && l.kind!=='label');
  const places=[...new Set(code.map(l=>l.va).filter(Boolean))].sort((a,b)=>a-b);
  for (const {word,control} of words) {
    // Only a call that sets the clock of the computer gives a value to Date or Time of the runtime.
    // In a procedure with such a call and that name, the text does not show which one is meant.
    const clock=calls.some(c=>c.sets && c.word===word), result=(f.name||'').toUpperCase()===word;
    const target=(text,i)=>/^\s*(?:Set\s+)?$/i.test(text.slice(0,i)) && /^\$?\s*=/.test(text.slice(i+word.length));
    const found=new RegExp('(?<![\\p{L}\\p{N}\\p{M}_.!])'+word+'(?![\\p{L}\\p{N}\\p{M}_])(?!\\$?:=)','giu'), uses=[];
    for (const l of code) {
      const text=masked(l.text);
      const at=[...text.matchAll(found)].map(m=>m.index).filter(i=>!/\b(?:RaiseEvent|AddressOf|GoTo|GoSub|Resume)\s+$/i.test(text.slice(0,i)) &&
        // A value goes to the result of the procedure, to a property or to the clock. Behind a control stands its member.
        (clock || !target(text,i)) && !(control && /^(?:\(\d+\))?[.!]/.test(text.slice(i+word.length))));
      if (at.length) uses.push({l,at,statement:word==='MID' && !text.slice(0,at[0]).trim(),open:clock && result && target(text,at[0])});
    }
    if (!uses.length) continue;
    const mine=calls.filter(c=>c.word===word), runtime=mine.filter(c=>c.runtime).length;
    if (!runtime && (mine.length || control)) continue;
    // Both are called: a line means one of them when all calls up to its address are of one kind and as many as it shows.
    const only=va=>{
      const before=places.findLast(p=>p<va)??0, here=mine.filter(c=>c.va>before && c.va<=va), kinds=new Set(here.map(c=>!!c.runtime));
      const shown=new Map(uses.filter(u=>u.l.va===va).map(u=>[u.l.text,u.at.length]));
      return va && kinds.size===1 && here.length===[...shown.values()].reduce((a,b)=>a+b,0) ? here[0].runtime ? 'runtime' : 'own' : '';
    };
    const told=uses.map(u=>u.open ? '' : !control && runtime===mine.length ? runtime ? 'runtime' : '' : only(u.l.va));
    uses.forEach(({l,at,statement},k)=>{
      if (told[k]==='own') return;
      if (!told[k] || statement || outsideVBA.test(word)) { l.issues=[...new Set([...l.issues||[],'unproven-line'])];return; }
      l.printed??=l.text;
      for (const i of at.toReversed()) l.text=l.text.slice(0,i)+'VBA.'+l.text.slice(i);
    });
  }
}

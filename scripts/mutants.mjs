// Breaks the source on purpose, one small change at a time, and expects the
// tests to notice. Works on temporary copies, never on this folder.
//   node scripts/mutants.mjs [--workers N] [--part 1/4] [text to select mutants by file or replacement]
// Every file in scripts/mutants/ adds a list of the same form as the one below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const limit=90000;
const args=process.argv.slice(2);
function option(name,form) {
  const at=args.indexOf(name);
  if (at<0) return null;
  const [,value]=args.splice(at,2), hit=form.exec(value??'');
  if (!hit) usage();
  return hit.slice(1).map(Number);
}
function usage() {
  console.error('Use: node scripts/mutants.mjs [--workers 1 to 99] [--part 1/4] [text]');
  process.exit(2);
}
const [workers]=option('--workers',/^([1-9]\d?)$/)??[Math.min(16,Math.max(1,os.availableParallelism()-2))];
const [part,parts]=option('--part',/^([1-9]\d?)\/([1-9]\d?)$/)??[1,1];
if (part>parts || args.length>1 || args[0]?.startsWith('--')) usage();

// file: [exact text (must occur once), replacement, test files, platform if only that one can tell]
const list={
  'lib/review.mjs':[
    ["issues.push([id,'duplicate-label']);","",'evidence recovery'],
    ["if (renamed && !body[renamed.id].manual) {","if (false) {",'unwind recovery evidence'],
    ["if (guess!=null) issues.push([guess,'error-handler']);","",'unwind recovery evidence'],
    ["if (site.reason) issues.push([id,'error-handler']);","",'recovery evidence unwind'],
    ["insert(first,String(n));","",'unwind recovery'],
    ["if (first<0 || quiet || ","if (first<0 || ",'unwind recovery evidence'],
    ["if (r.basis==='single-type-alias') issues.push([r.id,'inferred-member']);","",'evidence recovery'],
    ["let origin=labels.get(key)?","let origin=labels.has(key)?",'evidence'],
    ["if (origin==='unresolved') issues.push([id,handler?'error-handler':'branch-target']);","",'recovery evidence'],
    ["if (site.label && !known) issues.push([id,'branch-target']);","",'recovery evidence unwind'],
    ["need(hash(line.raw) === edit.before && ","need(",'recovery'],
    ["=== edit.before && addr(line.va)===edit.va","=== edit.before",'recovery'],
    ["issues.push([line.id,'recovered-edit']);","",'recovery'],
    ["if (holes) found.push('unknown-argument');","",'recovery'],
    ["found.push('register')","found.push()",'recovery'],
    ["if (c===\"'\" || (start","if ((start",'evidence'],
    ["obj.input===inputHash && ","",'recovery'],
    ["|| (writes.has(key) && writes.get(key)!==cls)","",'evidence'],
    ["(flow.calls.get(l.va)!==index || index<28 || index%4)","(index<28 || index%4)",'evidence'],
  ],
  'lib/flow.mjs':[
    ["Connection:{BeginTrans:68,CommitTrans:72,RollbackTrans:76}","Connection:{BeginTrans:68,CommitTrans:72,RollbackTrans:72}",'evidence recovery'],
    ["if (event.storage!==start.storage) continue;","",'evidence recovery'],
    ["stack=stack.slice(0,-1);","",'recovery evidence paths'],
    ["next=b.succ.slice(0,1);","next=b.succ;",'evidence paths'],
    ["if (roots.length<incoming.size) outcomes.add('possible-cycle');","",'evidence paths'],
    ["else if (b.tail==='local-return' && stack.length)","else if (false)",'evidence paths'],
    ["e.storage=evidence.storage;","",'evidence recovery'],
    ["if (offsetProof(e,flow.calls.get(e.va))!=='name-and-offset') continue;","",'evidence recovery'],
    ["event===start || event.va<start.va || ","event===start || ",'evidence recovery'],
    ["ends.add(addr(event.va));","",'evidence recovery'],
    ["site.text=m[1]?'On Error Resume Next':'Resume Next';","site.text=m[1]?'Resume Next':'On Error Resume Next';",'recovery unwind evidence'],
    ["if (n===0) site.text='On Error GoTo 0';","if (n===0) site.text='On Error Resume Next';",'recovery unwind evidence'],
    ["else if (n===-2) site.text='Resume';","else if (n===-2) site.text='Resume Next';",'recovery unwind evidence'],
    ["(site.kind==='handler'?'On Error GoTo ':'Resume ')","(site.kind==='handler'?'Resume ':'On Error GoTo ')",'recovery unwind evidence'],
    ["if (!/^(?:reuse|insert)$/.test(w.status)) site.reason=w.status;","",'recovery unwind evidence'],
    ["return at===doc.lines.length?found:undefined;","return found;",'unwind recovery evidence'],
  ],
  'lib/gaps.mjs':[
    [" || bytes[j]===0xcc","",'gaps flags'],
    ["if (fill+base.tableBytes===size)","if (fill===size)",'gaps unwind'],
    ["if (/^__vbaFree/.test(runtime)) frees++;","",'gaps unwind'],
    ["parts.add(row.map+row.index)","parts.add(row.map)",'gaps recovery'],
    ["else if (!['fill-pattern','table-and-fill'].includes(r.kind)) counts.unmapped++;","",'gaps flags'],
    ["if (code.has(i.va) && !entries.has(i.va)) return false;","",'unwind gaps recovery'],
    ["if (record && !open && !fill) return false;","",'unwind gaps recovery'],
    ["if (!isRelease(names[k]) && !own) return false;","",'unwind gaps recovery'],
    ["return calls>0;","return true;",'unwind gaps recovery'],
  ],
  'lib/recover.mjs':[
    ["flow.frames=splitFrames(s,f,flow,doc);","",'recovery frames'],
    ["flow.controls=g.controls;","",'recovery'],
    ["if (failed) flag('decompile-failed');","",'recovery'],
    ["if (doc.errors.length) flag('decode-warning');","",'flags'],
    ["if (duplicate) flag('duplicate-name');","",'recovery'],
    ["if (f.attributionGuess) flag('owner-guess');","",'recovery'],
    ["if (g.o.index<0) flag('missing-owner');","",'recovery'],
    ["if (!executable && !provenEmpty(flow,s.an)) flag('empty-body');","",'flags'],
    ["!executable && !provenEmpty(flow,s.an)","!executable",'flags empty'],
    ["if (ranges.unmapped) flag('unmapped-range');","",'flags'],
    ["if (ranges.cleanup) flag('cleanup-range');","",'flags'],
    ["review.push(name+':');","",'recovery'],
    ["row.issues.push('encoding-loss');","",'recovery'],
    ["flag('lost-branch',lineNos[id],addr(jump));","",'recovery'],
    ["flag('inferred-declaration')","void 0",'flags'],
    ["if (declared && (incomplete(f.signature) || f.signature.open?.length)) flag('incomplete-declaration');\n  else if","if",'flags'],
    ["if (proof==='offset-conflict') flag(","if (false) flag(",'recovery'],
    ["if (outcomes.some(k=>!['commit','rollback'].includes(k)))","if (false)",'recovery'],
    ["new Set([...found,...l.issues||[],","new Set([...found,",'recovery'],
    ["g.proposals.set(line,","g.proposals.set(0,",'recovery'],
    ["if (scan<losses.length && losses[scan]<=row.end)","if (scan<losses.length)",'recovery'],
    ["findings(masked(l.raw)).holes","findings(masked(l.text)).holes",'recovery'],
    ["flow.names=failed?new Map():parameterNames(f);","flow.names=new Map();",'flags'],
    ["review.push(declared?oneLine(declared.footer):footer);","review.push(footer);",'flags changes'],
    ["if (review.at(-1)!==footer) {","if (false) {",'changes'],
  ],
  'lib/unwind.mjs':[
    ["if (found.length>1) return no('ambiguous-record');","",'unwind'],
    ["if (stray) return no('field-conflict');","",'unwind'],
    ["if (!aligned(img,flow,lengths,edges,a)) return no('not-an-instruction');","",'unwind'],
    ["if (!inside(a)) return no('outside-procedure');","",'unwind'],
    ["if (!flags || flags>0xff) return no('unknown-flags');","",'unwind'],
    ["if (block.insns[n].mn==='call' && /^e[acd]x$/.test(op.r)) return null;","",'unwind'],
    ["if (new Set(handlers.map(h=>h.number)).size!==n || handlers.some(h=>h.number<1 || h.number>n)) return no('handler-table');","",'unwind'],
    ["target:img.u32(handlerTable+8+8*k)","target:img.u32(handlerTable+4+8*k)",'unwind'],
    ["for (let k=1;k<=n;k++) resume.push(","for (let k=1;k<n;k++) resume.push(",'unwind'],
    ["if (op.t==='i') return op.v|0;","if (op.t==='i') return op.v>>>0;",'unwind'],
    ["(b.v|0)===-1 ? -1 : null;","(b.v|0)===-1 ? 1 : null;",'unwind'],
    ["&& b?.t==='r' && b.r===r) return 0;","&& b?.t==='r' && b.r===r) return 1;",'unwind'],
    ["if (!lines[k] || lines[k]===lines[k-1]) continue;","if (!lines[k]) continue;",'unwind'],
    ["if (clear) numbers.set(va,lines[k]);","if (clear) numbers.set(va,lines[k-1]);",'unwind'],
    ["stores.set(val.v,stores.has(val.v)?null:i.va);","stores.set(val.v,i.va);",'unwind'],
  ],
  'lib/prototypes.mjs':[
    ["const kinds=['Sub','Property Get','Property Let','Property Set'];","const kinds=['Sub','Property Get','Property Set','Property Let'];",'prototypes'],
    ["6:'Integer',8:'Long'","6:'Long',8:'Long'",'prototypes'],
    ["byRef:t.byRef,optional:t.optional &&","byRef:!t.byRef,optional:t.optional &&",'prototypes'],
    ["place+=4*slotsOf(t);","place+=4;",'prototypes'],
    ["(p.optional?'Optional ':'')","''",'prototypes'],
    ["p.byRef?'':'ByVal ')+names[i]","'')+names[i]",'prototypes'],
    ["(p.default!==undefined ? ' = '+p.default : '')","''",'prototypes'],
    ["text=img.u16(p) ? 'True' : 'False';","text=img.u16(p) ? 'False' : 'True';",'prototypes'],
    ["for (const p of open) p.unknownDefault=true;","",'prototypes'],
    ["f.signature || f.argBytes && f.argBytes!==r.bytes) return;","f.signature) return;",'prototypes'],
    ["count.get(p.name.toUpperCase())===1","count.get(p.name.toUpperCase())>=1",'prototypes'],
    ["text=(v<0n?'-':'')+abs/10000n","text=abs/10000n",'prototypes'],
    ["returns={ExitProcUI1:'Byte',ExitProcR4:'Single'","returns={ExitProcUI1:'Byte',ExitProcR4:'Double'",'prototypes'],
    ["if (e && same(e.params,r.params))","if (e)",'prototypes'],
    ["if (names.some(n=>n && !identifier(n))) return null;","",'prototypes'],
    ["if (bytes!==place-8) return null;","",'prototypes'],
  ],
  'lib/verify.mjs':[
    ["if (listed.has(rel) && listed.get(rel)!==sha) changed.push(rel);","",'verify'],
    ["check(r.tables[name]===count,","check(true,",'verify'],
    ["check(idx.procedures.filter(review).length===r.flagged &&","check(true &&",'verify'],
    ["hash(range.join('\\r\\n'))===row.hash && ","",'verify'],
    ["check(encoded.bytes.equals(wait(()=>fs.readFileSync(path.join(dir,'vb6-'+r.codepage,file)))),","check(encoded.bytes,",'verify'],
    ["if (zipped) check(archive(","if (false) check(archive(",'verify'],
    ["check(before.report.input===after.report.input,","check(true,",'verify'],
    ["check(zipped || r.zip!==true,","check(true,",'verify'],
    ["if (!ended) try {","if (false) try {",'verify','win32'],
    ["lines[row.start-2]===\"' \"+row.id && ","",'verify'],
    ["flags[delta>0?'up':delta<0?'down':'same']++;","flags[delta>0?'down':delta<0?'up':'same']++;",'verify'],
    ["if (levelOf(kind)>1) counts.set(","if (levelOf(kind)>0) counts.set(",'verify'],
  ],
  'lib/files.mjs':[
    ["s = s.replace(formula,\"$1'\");","",'report recovery evidence'],
    ["(^|;)(?=[\\s\"']*[","(^)(?=[\\s\"']*[",'evidence'],
    ["[\\s\"']*[=+","[\\s\"]*[=+",'evidence'],
    ["Atomics.wait(clock,0,0,waits[used++]);","throw e;",'paths verify','win32'],
    ["    removeParents();\n    need(!long","    need(!long",'paths','win32'],
    ["i < waits.length && !signal?.aborted","i < waits.length",'paths','win32'],
    ["\"'\":'&#39;'","\"'\":\"'\"",'report recovery evidence'],
    ["'<':'&lt;'","'<':'<'",'report recovery evidence'],
    [".padStart(8, '0')","",'recovery'],
    ["\\u202a-\\u202e","",'report evidence paths recovery'],
    ["&& !device.test(name)","",'recovery evidence paths'],
    ["while (seen.has(value.toUpperCase()))","while (seen.has(value))",'recovery evidence paths'],
    ["return /[\",]/.test(s) ? '\"' + s.replaceAll('\"','\"\"') + '\"' : s;","return s;",'evidence'],
    ["signal) {\n      finished = true;","signal) {",'paths'],
    ["keep() { finished = true; },","keep() {},",'cli','win32'],
    ["need(!present(target),'EXISTS'","need(true,'EXISTS'",'paths'],
    ["if (!file.toLowerCase().startsWith(base)) continue;","",'paths'],
  ],
  'lib/native-check.mjs':[
    [":{carry:{op:'<>',l:v,r:{c:0}}};",":undefined;",'native-check'],
    ["if (!frees) st.m.clear();","st.m.clear();",'native-check'],
    [" && (t.plain || !e.l || !e.r)) return;"," && false) return;",'native-check'],
    ["if (!e.l || (e.l.n && !e.l.call && e.l.c===undefined)) return;","",'native-check'],
    ["jl:'<',jb:'<',jle","jl:'<=',jb:'<',jle",'native-check'],
    ["'<':'>=','>=':'<'","'<':'>','>=':'<'",'native-check'],
    ["const turned={'=':'=','<>':'<>','<':'>'","const turned={'=':'=','<>':'<>','<':'<'",'native-check'],
    ["if (clash(straight,cross) || clash(cross,straight)) return 'bad';","",'native-check'],
    ["if (e.r?.imm && straight[1]!==1 && cross[0]!==1 && (straight[1]===-1 || cross[0]===-1)) return 'bad';","",'native-check'],
    ["?'and':'or')===e.op?a:'bad';","?'and':'or')?a:'bad';",'native-check'],
    ["if (b===first && touches(q.cond,b.e)) break;","",'native-check'],
    ["if (a!==undefined && z!==undefined && z<a) {mark(q.line,'direction');break;}","",'native-check'],
    ["if (q.calls.length>q.seen.length) for (const va of left) mark(near(va),'lost-call '+word);\n    else if","if",'native-check'],
    ["(q.own || acts.has(word))","false",'native-check'],
    ["if (!fits) for (const id of ids) mark(id,'argument '+(v.s??value));","",'native-check'],
    ["for (const q of code.strings) if (!text(q.s)) lost(q.va,'lost-text '+q.s);","",'native-check'],
    ["for (const q of code.floats) if (!has(all,q.f) && !(silent && q.f===1)) lost(q.va,'lost-number '+q.f);","",'native-check'],
    ["if (seen.length>=calls.length) return;","return;",'native-check'],
    ["if (lost>0) for (const va of list.slice(0,lost))","if (false) for (const va of list.slice(0,lost))",'native-check'],
    ["for (const v of numbers(plain)) if (!small.has(v)","for (const v of numbers(plain)) if (false && !small.has(v)",'native-check'],
    ["if (code.strings.length && pieces(x.text).some(p=>!known.has(p)))","if (false)",'native-check'],
    ["if (before && above(before,here)) mark(id,'printed twice');else seen.set(key,here);","",'native-check'],
    ["if (id!==undefined) mark(id,'lost-store '+name+' at '+q.va.toString(16));","",'native-check'],
    ["mark(near(q.va),'lost-effect at '+q.va.toString(16));","",'native-check'],
    ["if (texts[id].code.includes('?')) marks.delete(id);else flag(lines[id]);","flag(lines[id]);",'native-check'],
    ["if (texts[id].code.includes('?')) marks.delete(id);else flag(lines[id]);","",'native-check flags'],
    ["catch {flag(doc.lines.find(l=>l.kind!=='decl' && l.text.trim()));return new Map();}","catch {return new Map();}",'native-check'],
  ],
  'lib/report.mjs':[
    ["<span>${h(line)}</span>","<span>${line}</span>",'report'],
    ["<pre>${h(alternative.edit.text)}</pre>","<pre>${alternative.edit.text}</pre>",'report recovery'],
    [".replace(/[<>&\\u2028\\u2029]/g,c=>'\\\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))","",'report'],
    ["script-src ${source};","script-src 'unsafe-inline';",'report'],
    ["const sign=kinds.length?","const sign=false?",'report'],
    ["${starts.has(n)?' enter':''}","",'report'],
    ["const size=a.issues.filter(k=>data.flags[k].level>1).length;","const size=a.issues.length;",'report'],
    ["(focus==='flag'?r.issues.some(k=>data.flags[k].level>1):","(focus==='flag'?r.issues.length:",'report'],
    ["if (focus==='holes') filtered.sort((a,b)=>b.unknown-a.unknown);","if (focus==='holes') filtered.sort((a,b)=>a.unknown-b.unknown);",'report'],
    ["(!round || r.rounds.includes(round))","true",'report'],
  ],
  'lib/worker.mjs':[
    ["workerData.opts.debug ? String(err?.stack) : undefined","String(err?.stack)",'paths'],
    ["known?.code ?? 'ANALYSIS'","'ANALYSIS'",'cli'],
    ["seal(stage,opts.zip,r.sums);","seal(stage,false,r.sums);",'paths'],
    ["zip:checked.zip,","",'paths'],
    ["if (stage+pct===previous) return;","",'paths'],
  ],
  'lib/pcode.mjs':[
    ["resultSlots={1:-0x86,2:-0x86,","resultSlots={1:-0x86,2:-0x88,",'pcode-edges'],
    ["ExitProcCy:[-0x8C,'Currency']","ExitProcCy:[-0x88,'Currency']",'pcode-edges'],
    ["b.succ=[...to,...(next?[next]:[])];b.tail='gosub';","b.succ=[...(next?[next]:[]),...to];b.tail='gosub';",'pcode-lines pcode'],
    ["else b.succ=[...to,...(next?[next]:[])];","else b.succ=to;",'pcode-lines pcode'],
    ["{ exits++;b.tail='return'; }","{ b.tail='return'; }",'pcode-lines pcode'],
    ["if (elsewhere) break;","",'pcode-edges'],
    ["|| to===resultSlot || copies.has(to)) break;",") break;",'pcode-edges'],
    ["errors:errors.map(e=>'decode-warning: '+e)","errors:[]",'pcode-lines pcode'],
    ["if (read<0) rejected.add(off);","",'pcode-edges'],
    ["if (read>=0) rejected.add(off);read=j;continue;","read=j;continue;",'pcode-edges'],
    ["${p.byRef?'':'ByVal '}","",'pcode-edges'],
    ["word=returns && kind==='Sub'?'Function':kind;","word=kind;",'pcode-edges'],
    ["if (returns) resultSlot=end.maybe;","",'pcode-lines pcode'],
  ],
  'lib/pcode-decode.mjs':[
    ["case '2': ops.push({k,v:dv.getInt16(pos,true)});","case '2': ops.push({k,v:dv.getUint16(pos,true)});",'pcode-lines pcode'],
    ["case 'a': ops.push({k,v:dv.getInt16(pos,true)});","case 'a': ops.push({k,v:dv.getUint16(pos,true)});",'pcode-lines pcode'],
    ["case '4': ops.push({k,v:dv.getInt32(pos,true)});","case '4': ops.push({k,v:dv.getUint32(pos,true)});",'pcode-lines pcode'],
    ["target:v<0xFFFE?base+v:-1","target:base+v",'pcode-edges'],
    ["lead=op-0xFA;","lead=op-0xFB;",'pcode-lines pcode'],
    ["furthest<pos && insns.at(-1)","insns.at(-1)",'pcode-kept'],
    ["if (short || (info.format.length && pos!==end)) errors.push(","if (false) errors.push(",'pcode-edges'],
    ["list.push(base+v); }","list.push(v); }",'pcode-lines pcode'],
  ],
  'lib/pcode-frame.mjs':[
    ["const off=(img.u16(at)<<16)>>16","const off=img.u16(at)",'pcode-edges'],
    ["more&0x20||(kind&15)===5?4:0","(kind&15)===5?4:0",'pcode-edges'],
    ["more&0x20||(kind&15)===5?4:0","more&0x20?4:0",'pcode'],
    ["(img.u32(p+4)+img.u32(p)-1)|0","(img.u32(p+4)+img.u32(p))|0",'pcode-lines pcode'],
    ["}).reverse();","});",'pcode-edges'],
    ["lines.set(img.u16(table+2+4*i),img.u16(table+4+4*i))","lines.set(img.u16(table+4+4*i),img.u16(table+2+4*i))",'pcode-edges'],
    ["kinds={1:'String',2:'Variant'","kinds={1:'Variant',2:'String'",'pcode-lines pcode'],
    ["vartypes={2:'Integer',3:'Long'","vartypes={2:'Long',3:'Integer'",'pcode-lines pcode'],
    ["if (this.known) return this.known;","",'pcode-edges'],
  ],
  'lib/options.mjs':[
    ["if (!text.length) return","if (text.length) return",'pcode-types'],
    ["if (binary.length) return","if (false) return",'pcode-types'],
  ],
  'lib/pcode-expr.mjs':[
    ["small?x+'&':x","x",'pcode-types'],
    ["if (n.t==='Single') return x+'!';","",'pcode-types'],
    ["if (compare) { l=valued(l);r=valued(r); }","",'pcode-types'],
    [" || n.e.v.param?.byRef","",'pcode-types'],
    ["'<':'>='","'<':'>'",'pcode-lines pcode pcode-structure'],
    ["shown(b,p+1)","shown(b,p)",'pcode-lines pcode'],
    ["case 'un': return wrap(n.op+shown(operand(n),13),12);","case 'un': return wrap(n.op+shown(operand(n)),12);",'pcode-lines pcode'],
    ["case 'not': return wrap('Not '+shown(operand(n),6),5);","case 'not': return wrap('Not '+shown(operand(n)),5);",'pcode-lines pcode pcode-expression-text'],
    ["if (e.k==='not' && typeOf(e.e)==='Boolean')","if (e.k==='not')",'pcode-edges'],
    ["if (isNumber(t)) return shown({k:'bin',op:'='","if (isNumber(t)) return shown({k:'bin',op:'<>'",'pcode-lines pcode'],
    ["BigInt(lo>>>0)","BigInt(lo)",'pcode-lines pcode'],
    ["const whole=Math.trunc(v)","const whole=Math.floor(v)",'pcode-lines pcode pcode-expression-text'],
    ["implicit:(rank[from]||9)<(rank[to]||0) || to==='Variant' || from==='Variant'","implicit:true",'pcode-edges'],
    ["p.replace(/\"/g,'\"\"')","p",'pcode-lines pcode'],
    ["And:4,Or:3","And:3,Or:4",'pcode-lines pcode'],
    ["h<12?'AM':'PM'","h<=12?'AM':'PM'",'pcode-lines pcode'],
    ["h%12||12","h%12",'pcode-lines pcode'],
  ],
  'lib/pcode-eval.mjs':[
    ["if (ctx.options.mixed && textCompare(mn)) flag('unproven-line');","",'pcode-types'],
    ["bare(n).n===0 && !ctx.options.text","bare(n).n===0",'pcode-types'],
    ["if (v && !ctx.whole(v)) doubts.add('unproven-line');","",'pcode-types'],
    ["if (t==='Currency') want(n,t,3);","",'pcode-types'],
    ["let [b,a]=operands().map(e=>e.n);","let [a,b]=operands().map(e=>e.n);",'pcode-lines pcode'],
    ["const [hi,lo,x]=operands()","const [lo,hi,x]=operands()",'pcode-lines pcode'],
    ["zero(lo)&&!ctx.options.base?show(hi):show(lo)+' To '+show(hi)","show(hi)",'pcode-lines pcode'],
    ["popSlots(2*Math.max(1,dims)).map(e=>received(e.n)).reverse();","popSlots(2*Math.max(1,dims)).map(e=>received(e.n));",'pcode-lines pcode'],
    ["case 'an': { const a=pop().n,i=popSlots(op('2')).map(e=>e.n).reverse();","case 'an': { const a=pop().n,i=popSlots(op('2')).map(e=>e.n);",'pcode-edges'],
    [", args=popSlots(4*count).map(e=>e.n).reverse();",", args=popSlots(4*count).map(e=>e.n);",'pcode-lines pcode'],
    ["jumpWhenTrue=/^BranchT/.test(mn)","jumpWhenTrue=/^BranchF/.test(mn)",'pcode-lines pcode'],
    ["[limit,counter,from]=list","[from,counter,limit]=list",'pcode-lines pcode'],
    ["step:()=>step?show(received(step)):''","step:()=>''",'pcode-lines pcode'],
    ["const [len,num,path]=operands()","const [num,len,path]=operands()",'pcode-lines pcode'],
    ["const [to,from]=operands()","const [from,to]=operands()",'pcode-lines pcode'],
    ["const [pos,num]=operands()","const [num,pos]=operands()",'pcode-lines pcode'],
    ["2:'Output',4:'Random',8:'Append'","8:'Output',4:'Random',2:'Append'",'pcode-lines pcode'],
    ["verb=v&1?'Unlock':'Lock'","verb=v&1?'Lock':'Unlock'",'pcode-edges'],
    ["const [mode,b,a,from]=operands()","const [mode,a,b,from]=operands()",'pcode-lines pcode'],
    ["const [mode,b,a]=operands()","const [mode,a,b]=operands()",'pcode-lines pcode'],
    ["const [value,len,from,dst]=operands()","const [value,from,len,dst]=operands()",'pcode-lines pcode'],
    ["untranslated();","",'pcode-edges'],
    ["if (c || read) add({op:'stmt',va:p.va,text:read||c,issues:read?[...p.issues,'unproven-line']:p.issues});","",'pcode-edges'],
    ["if (hasCall(value) && reads(off,at)>1) {","if (false) {",'pcode-edges'],
    ["if (reads(slot,at)>1 && hasCall(c)) {","if (false) {",'pcode-edges'],
    ["const v=slotNode(ctx.copies.get(off)??off);","const v=slotNode(off);",'pcode-edges'],
    ["return (set?'Set ':'')+show(dst)","return show(dst)",'pcode-edges'],
    ["|| show(value)!==String(p.default) && !(value.k==='lit' && typeof value.n==='number' && value.n===given)) break;",") break;",'pcode-edges'],
    ["{set:/StAd$/.test(mn)}","{set:false}",'pcode-edges'],
    ["emit(()=>'Erase '+show(e.n));","",'pcode-lines pcode'],
    ["mode:v===0xFFFF?'next':v===0xFFFE?'0':'goto'","mode:v===0xFFFF?'0':v===0xFFFE?'next':'goto'",'pcode-lines pcode'],
    ["mode:v===0xFFFF?'next':v===0xFFFE?'retry':'label'","mode:v===0xFFFF?'retry':v===0xFFFE?'next':'label'",'pcode-edges'],
    ["gosub:mn==='OnGosub'","gosub:false",'pcode-lines pcode'],
    ["sep=end===0?',':end===1?';':''","sep=end===0?';':end===1?',':''",'pcode-edges'],
    ["bytes===1?(v<<24)>>24:v","v",'pcode-lines pcode'],
    ["else e=unary('-',n,t==='Single'?'Double':t);","else e=n;",'pcode-lines pcode pcode-eval-types'],
    ["case 'a1': { const a=pop().n,i=pop().n;","case 'a1': { const i=pop().n,a=pop().n;",'pcode-lines pcode'],
    ["arr.items[op[1].v]=value;","arr.items.push(value);",'pcode-edges'],
    ["const right=/rset/.test(name);","const right=false;",'pcode-edges'],
    ["case 1: return lit('Null','Variant');","case 1: return lit('Empty','Variant');",'pcode-lines pcode'],
    ["data==='0'?'False':'True'","data==='0'?'True':'False'",'pcode-lines pcode'],
    ["value=args.pop()||hole();","value=args.shift()||hole();",'pcode-edges'],
  ],
  'lib/pcode-calls.mjs':[
    ["['method','get','let','set'][u8(d)&3]","['method','get','set','let'][u8(d)&3]",'pcode-calls'],
    ["byRef:!!(code&0x20),optional:!!(code&0x80)","byRef:!!(code&0x80),optional:!!(code&0x20)",'pcode-calls'],
    ["t==='Variant'||t==='Decimal'?4:","t==='Decimal'?4:",'pcode-edges'],
    ["for (const at of [0,2,9])","for (const at of [2,9])",'pcode-calls'],
    ["const back=hasResult?list.pop():null;","const back=hasResult?list.shift():null;",'pcode-edges'],
    ["f.controls.get((offset-f.size)/4)","f.controls.get((offset-f.size)/4-1)",'pcode-calls'],
    ["{Get:'get',Put:'let',Set:'set'}[k[1]]","{Get:'get',Put:'set',Set:'let'}[k[1]]",'pcode-calls'],
  ],
  'lib/pcode-structure.mjs':[
    ["nodes.push({op:'if',i,cond:it.not,then:","nodes.push({op:'if',i,cond:it.cond,then:",'pcode-structure'],
    ["' Until '+it.cond : ' While '+it.not","' While '+it.cond : ' While '+it.not",'pcode-structure'],
    ["' Until '+back.not : ' While '+back.cond","' While '+back.not : ' While '+back.cond",'pcode-structure'],
    ["return tests[0][1]+' To '+tests[1][1];","return tests[1][1]+' To '+tests[0][1];",'pcode-structure pcode-lines'],
    ["'Is '+tests[0].join(' ')","tests[0][1]",'pcode-structure pcode-lines'],
    ["if (p===undefined) issues.push('branch-target');","",'pcode-structure pcode'],
    ["line.kind='comment'; issues.push('untranslated-instruction');","line.kind='comment';",'pcode-structure pcode pcode-lines'],
    ["ok=[...used.get(tmp)].every(i=>known.has(i));","ok=true;",'pcode-structure'],
    ["if (refs[t].some(r=>!tests.has(r))) return null;","",'pcode-structure'],
    ["fine=!(to>k+1 || (to===k+1 && (p!==i || list[k].op==='if')));","fine=true;",'pcode-edges'],
    ["else if (it.number!==undefined) nodes.push({op:'line',i,text:''});","",'pcode-structure pcode'],
    ["If ${it.cond} Then ${j.text}","If ${it.not} Then ${j.text}",'pcode-structure pcode'],
    ["+(it.step ? ' Step '+it.step : '')","",'pcode-structure pcode pcode-lines'],
  ],
  'lib/native-flow.mjs':[
    ["for (let i=0;i<=n;i++) {","for (let i=0;i<n;i++) {",'paths native recovery'],
    ["const slot=proof.map?img.u8(proof.map+i):i;","const slot=i;",'paths native recovery'],
    ["subject.key===v.key && subject.offset===v.offset","subject.key===v.key",'paths native'],
    ["next=shift(value(a),-1)","next=value(a)",'paths native'],
    ["address(push.ops[0])===b.succ[1]) b.tail='gosub';","address(push.ops[0])===b.succ[1]) ;",'paths evidence native'],
    ["if (!cleanup.has(b.succ[0])) calls.push(last.va);","calls.push(last.va);",'paths frames recovery'],
    ["values.every(v=>v && v.cell===values[0]?.cell)","values.some(v=>v && v.cell===values[0]?.cell)",'paths native recovery'],
    ["regs.clear();locals.clear();pushed=undefined;","",'paths native recovery'],
    ["jumps.size>count(","jumps.size<count(",'paths native recovery'],
  ],
  'lib/decompile.mjs':[
    ["if (s.pcode.has(f.va)) return readPCode(ctx,f);","",'flags recovery'],
    ["secondReading(s,f,doc,flow);","",'flags'],
    ["events?.get(+n)?.name?head+events.get(+n).name:all","all",'native recovery accuracy'],
  ],
};

const lists=[list], more=path.join(root,'scripts','mutants');
for (const name of fs.existsSync(more)?fs.readdirSync(more).filter(n=>n.endsWith('.mjs')).sort():[]) {
  lists.push((await import(pathToFileURL(path.join(more,name)).href)).default);
}
const all=lists.flatMap(l=>Object.entries(l)).flatMap(([file,rows])=>rows.map(([find,put,tests,platform])=>
  ({file,find,put,platform,tests:tests.split(' ').map(t=>'test/'+t+'.test.mjs')})));
const show=m=>m.file+': '+m.find+'  ->  '+(m.put||'(removed)');

const stale=[];
for (const m of all) {
  const found=fs.existsSync(root+m.file)?fs.readFileSync(root+m.file,'utf8').split(m.find).length-1:0;
  const missing=m.tests.filter(t=>!fs.existsSync(root+t));
  m.fits=found===1 && !missing.length;
  if (found!==1) stale.push('  found '+found+' times, expected once: '+m.file+': '+m.find);
  if (missing.length) stale.push('  no such test file: '+missing.join(', '));
}
if (stale.length) console.error(['The list no longer fits the source:',...new Set(stale)].join('\n'));
const chosen=all.filter(m=>m.fits && (m.file+' '+m.find+' '+m.put).includes(args[0]??''));
const here=chosen.filter(m=>!m.platform || m.platform===process.platform);
const mutants=here.filter((_,i)=>i%parts===part-1);
if (chosen.length>here.length) console.log((chosen.length-here.length)+' mutants need another system and are left out');
if (!mutants.length) {
  console.error('No usable mutant contains that text.');
  process.exit(1);
}

const base=fs.mkdtempSync(path.join(os.tmpdir(),'vb6-mutants-'));
// A test that is stopped halfway can leave a folder that nobody may write to.
function remove(dir) {
  const clear=()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  try { clear(); } catch (e) {
    if (e.code!=='EACCES') throw e;
    const open=d=>{ fs.chmodSync(d,0o755);for (const x of fs.readdirSync(d,{withFileTypes:true})) if (x.isDirectory()) open(path.join(d,x.name)); };
    open(dir);clear();
  }
}
const skip=new Set(['.git','node_modules','dist']);
const copies=Array.from({length:Math.min(workers,mutants.length)},(_,i)=>{
  const dir=path.join(base,'copy '+i);
  for (const name of fs.readdirSync(root)) if (!skip.has(name)) {
    fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
  }
  return dir;
});
// Resolves to 'passed' when every test in the file passed. The first failure
// ends the run; a known defect marked "todo" is not a failure. A run that takes
// too long is neither: it says nothing about what the tests notice.
function check(dir,test) {
  return new Promise((done,fail)=>{
    const temp=path.join(base,'temp-'+copies.indexOf(dir));
    remove(temp);
    fs.mkdirSync(temp);
    const env={...process.env,TEMP:temp,TMP:temp,TMPDIR:temp};
    delete env.NODE_TEST_CONTEXT;
    const child=spawn(process.execPath,['--test-reporter=tap',test],
      {cwd:dir,env,stdio:['ignore','pipe','ignore'],windowsHide:true});
    let text='', failed=false, late=false;
    const timer=setTimeout(()=>{late=true;child.kill();},limit);
    child.stdout.setEncoding('utf8').on('data',s=>{
      text+=s;
      if (failed || !/^ *not ok (?!.*# TODO).*\n/m.test(text)) return;
      failed=true;child.kill();
    });
    child.on('error',fail);
    child.on('close',code=>{clearTimeout(timer);done(failed?'failed':late?'late':code===0?'passed':'failed');});
  });
}
async function run(dir,tests) {
  let late=false;
  for (const test of tests) {
    const state=await check(dir,test);
    if (state==='failed') return state;
    late||=state==='late';
  }
  return late?'late':'passed';
}
async function attempt(dir,m) {
  const file=path.join(dir,m.file), before=fs.readFileSync(file,'utf8');
  fs.writeFileSync(file,before.replace(m.find,()=>m.put));
  try { return await run(dir,m.tests); } finally { fs.writeFileSync(file,before); }
}
async function pool(jobs,work) {
  let next=0;
  await Promise.all(copies.map(async dir=>{while(next<jobs.length) await work(dir,jobs[next++]);}));
}

const began=Date.now(), survivors=[], broken=[], late=[];
try {
  // A test that fails without any change would "kill" everything.
  await pool([...new Set(mutants.flatMap(m=>m.tests))],async(dir,test)=>{
    const state=await run(dir,[test]);
    if (state!=='passed') broken.push(test+(state==='late'?' (time limit)':''));
  });
  if (!broken.length) {
    const again=[];
    const sort=(m,state,rest)=>{if (state==='passed') survivors.push(m);else if (state==='late') rest.push(m);};
    await pool(mutants,async(dir,m)=>sort(m,await attempt(dir,m),again));
    // A busy computer can be the reason, so each of these runs once more alone.
    for (const m of again) sort(m,await attempt(copies[0],m),late);
  }
} finally { remove(base); }

if (broken.length) console.error('Fails without any change: '+broken.join(', '));
else {
  for (const m of survivors) console.error('SURVIVED '+show(m));
  for (const m of late) console.error('TIME LIMIT '+show(m));
  console.log((mutants.length-survivors.length-late.length)+' of '+mutants.length+' mutants killed'
    +(late.length?', '+late.length+' ran into the time limit':'')+' in '+Math.round((Date.now()-began)/1000)+' s');
}
process.exitCode=stale.length||broken.length||survivors.length||late.length?1:0;

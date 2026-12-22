// Second reading, error records, transactions and jump tables of native code.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/native-check.mjs':[
    ["if (said.every(w=>made.includes(w)) && said.some((w,i)=>w!==made[i])) mark(id,'call-order');","",'native-compare'],
    ["return last?[...ends,last]:ends;","return last?[last,...ends]:ends;",'native-compare'],
    ["setb:'<',setle","setb:'<=',setle",'native-compare'],
    ["|UI1|Cy|Date|Bool)\\w*)$/.test(n)?1:","|UI1|Cy|Date|Bool)\\w*)$/.test(n)?2:",'native-compare'],
    ["else if (own.length===2 && name==='__vbaObjIs') result={b:{op:'Is',l:own[0],r:own[1]}};","",'native-compare'],
    ["if (yes.some(k=>no.includes(k)) && (yes[0]!==no[0] || yes.length+no.length>2)) {mark(q.line,'condition');continue;}","",'native-compare'],
    ["mark(id,'class id');","",'native-compare'],
    ["if (names.has(v.n)) for (const id of ids) mark(id,'omitted '+v.n);","",'native-compare'],
    ["if (/^(?:ElseIf|Else|Case)\\b/.test(body)) {here={up:open.at(-1)||null};return;}","",'native-compare'],
  ],
  'lib/unwind.mjs':[
    ["next?.mn==='jmp' && n<8;n++","next?.mn==='jmp' && n<1;n++",'transaction-tables'],
    ["if (resume.length && resume.length!==n) return no('line-table');","",'transaction-tables'],
    [" || img.u32(resumeTable+4+4*n)!==0) return",") return",'transaction-tables'],
    ["if (from?.t==='i' && from.v!==0) return false;","",'transaction-tables'],
  ],
  'lib/flow.mjs':[
    ["const own=()=>{while (doc.lines[at]?.added) at++;};","const own=()=>{};",'unwind'],
    ["(a.printed??a.text)===b.text","a.text===b.text",'unwind'],
    ["CommitTrans:104,Rollback:108}","CommitTrans:104,Rollback:112}",'transaction-tables'],
    ["CommitTrans:76,Rollback:84}","CommitTrans:76,Rollback:80}",'transaction-tables'],
    ["if (/^j(?!mp)/.test(i.mn) || i.bad) return false;","",'transaction-tables'],
    ["entry={at:x.from,to,type}","entry={at:to,to:x.from,type}",'transaction-tables'],
  ],
  'lib/native-flow.mjs':[
    ["if (fallback===block.start || !starts.has(fallback) || !p.succ.includes(fallback)) return [];","",'transaction-tables'],
    [" || table.cell!==obj.cell ||\n      table.origins.join()!==obj.origins.join()) return;",") return;",'transaction-tables'],
    ["jumps.add(last.va);","0;",'transaction-tables'],
  ],
  'lib/arguments.mjs':[
    [" || (value!==null && w.value!==value)) return;",") return;",'transaction-tables'],
    ["if (blocks[0].start===id || !pred.has(id)) return;","if (!pred.has(id)) return;",'transaction-tables'],
  ],
  'lib/frames.mjs':[
    ["cleanup.ops[1]?.v!==16","false",'transaction-tables'],
  ],
  'lib/alternatives.mjs':[
    ["after.holes>=before.holes || ","",'transaction-tables'],
    ["if (variants.length!==1 || variants[0].kind","if (variants[0].kind",'transaction-tables'],
  ],
  'lib/rounds.mjs':[
    ["every(k=>structural[k]","some(k=>structural[k]",'transaction-tables'],
  ],
  'lib/gaps.mjs':[
    ["for (let d=0;d<i.len;d++) if (table.has(start+k+d)) return {...base,kind:'partial'};","",'transaction-tables'],
  ],
};

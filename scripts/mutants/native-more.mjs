// More of the second reading of native code, the names from type libraries, the
// totals of a run and the comparison of two results.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/native-check.mjs':[
    ["(m=/^__vbaVarCmp(..)$/.exec(name))) result={b:{op:order[m[1]],l:own[0],r:own[1]}","(m=/^__vbaVarCmp(..)$/.exec(name))) result={b:{op:order[m[1]],l:own[1],r:own[0]}",'native-reading'],
    ["st.sw=[st.x.at(-1),x?.t==='m'?v:undefined];","st.sw=[x?.t==='m'?v:undefined,st.x.at(-1)];",'native-reading'],
    ["0x41:'<='}[q.mask]","0x41:'<'}[q.mask]",'native-reading'],
    ["fmul:'*',fmulp:'*'","fmul:'+',fmulp:'+'",'native-reading'],
    ["m[1]==='Mul'?'*':'+'","'+'",'native-reading'],
    ["mn==='add'?y.v:mn==='sub'?-y.v:NaN","mn==='add'?-y.v:mn==='sub'?y.v:NaN",'native-reading'],
    ["if (st.sp!==undefined) st.sp+=4*n;","",'native-reading'],
    ["if (!framed) st.sp=undefined;","",'native-reading'],
    ["if (name && errors.test(name)) fail=true;","",'native-reading'],
    ["if (shown(q.va,name)) continue;","",'native-reading'],
    ["if (value===1 && c.name==='__vbaVarForInit' && !ids.some(id=>/\\sStep\\s/.test(texts[id].code))) continue;","",'native-reading'],
    ["if (tag===5 || tag===7) {","if (tag===5) {",'native-reading'],
  ],
  'lib/engine.mjs':[
    ["else if (taken.has(key)) verdict='duplicate';","",'library-binding'],
    ["if (![...expected].some(id=>allowed.has(id))) {","if (false) {",'library-binding'],
    ["(?:Double|Currency|Date)$/i.test(p) ? 2 :","(?:Double|Currency)$/i.test(p) ? 2 :",'library-binding'],
    ["next.controls.length<original.controls.length) continue;","false) continue;",'library-binding'],
    [" && total <= bytes.length*2","",'library-binding'],
  ],
  'lib/recover.mjs':[
    ["/^Property/.test(f.signature?.kind||'')?f.signature.kind:''","''",'run-totals'],
    ["kinds.includes('') || ","",'run-totals'],
    ["kinds.indexOf(property(f))!==kinds.lastIndexOf(property(f))","false",'run-totals'],
    ["/Decompilation failed:/i.test(l.text))) failed=true;","/Decompilation failed:/i.test(l.text))) failed=false;",'run-totals'],
    ["/ As (?:Double|Object)\\b/","/ As (?:Object)\\b/",'run-totals'],
    ["(?:Double|Object)\\b/.test(header)","(?:Double)\\b/.test(header)",'run-totals'],
    ["form.controls.filter(c=>c.partial).length,0)","0,0)",'run-totals'],
  ],
  'lib/worker.mjs':[
    ["partialControls:r.partialControls,","",'run-totals'],
  ],
  'bin/vb6-recovery.mjs':[
    [" || result.partialControls","",'run-totals'],
  ],
  'lib/verify.mjs':[
    ["prev.hash!==r.hash||","",'run-totals'],
  ],
  'lib/unwind.mjs':[
    [" || handlers.some(h=>h.number<1 || h.number>n)","",'unwind'],
  ],
  'lib/frames.mjs':[
    ["      if (words.length===4) break;\n","",'frames'],
  ],
  'lib/native-module.mjs':[
    ["if (l.kind==='decl' && / '/.test(l.text)) ","if (false) ",'native-module'],
    ["l.kind==='decl' && / '/.test(l.text)","l.kind==='decl'",'native-module'],
  ],
  'lib/flow.mjs':[
    ["types.has(key) && types.get(key)!==type?'':type","type",'transaction-types'],
    ["(m[1].toUpperCase()==='ADODB')!==(type==='Connection')?undefined:type","type",'transaction-types'],
  ],
};

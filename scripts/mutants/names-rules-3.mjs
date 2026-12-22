// Rules about names in native code and in messages, and the tests that hold them.
export default {
  'lib/engine.mjs':[
    ["line.startsWith(':=',i+t.length) && !word.test(line[i-1] ?? ' ')","line.startsWith(':=',i+t.length)",'text-as-code'],
    ["if (!oddTexts.has(literals)) oddTexts.set(","oddTexts.set(",'text-as-code'],
  ],
  'lib/decompile.mjs':[
    ["    nameRuntime(s,f,flow,doc.lines);\n","",'text-as-code'],
  ],
  'lib/runtime-names.mjs':[
    ["if (s.project?.objects[q.obj]?.kind==='Module') open.add(word);","",'text-as-code'],
    ["open.has(word) || own.get(f.obj)?.has(word) ?","open.has(word) ?",'text-as-code'],
    ["controls.has(word) ? [{word,control:true}] : []","[]",'text-as-code'],
    ["controls.has(word) ? [{word,control:true}] : []","controls.has(word) ? [{word}] : []",'text-as-code'],
    ["(clock || !target(text,i)) && ","",'text-as-code'],
    ["(clock || !target(text,i)) && ","!target(text,i) && ",'text-as-code'],
    [",open:clock && result && target(text,at[0])","",'text-as-code'],
    [",open:clock && result && target(text,at[0])",",open:clock && target(text,at[0])",'text-as-code'],
    [" && !(control && /^(?:\\(\\d+\\))?[.!]/.test(text.slice(i+word.length)))","",'text-as-code'],
    ["if (!runtime && (mine.length || control)) continue;","if (!runtime && mine.length) continue;",'text-as-code'],
    [".replace(/\\$?(?: =)?$/,'')","",'text-as-code'],
    ["if (told[k]==='own') return;","",'text-as-code'],
    ["kinds.size===1 && here.length","here.length",'text-as-code'],
    [" || outsideVBA.test(word)","",'text-as-code'],
  ],
  'bin/vb6-recovery.mjs':[
    ["need(e.code!=='INPUT','INPUT',","need(true,'INPUT',",'exit-codes'],
  ],
  'lib/alternatives.mjs':[
    ["    nameRuntime(s,f,flow,fresh.lines);\n","",'text-as-code'],
  ],
};

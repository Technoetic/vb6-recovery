// Changes that would let a name of the analysed file stand as code again.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/engine.mjs':[
    ["if (own) { out+=memberName(s,own);i+=own.length;continue; }","",'text-as-code'],
    ["? '['+text+']' : cleanName(s,text);","? text : cleanName(s,text);",'text-as-code pcode-bindings'],
    ["const own=body && member","const own=member",'text-as-code'],
    ["const signs=/[^\\p{L}\\p{N}\\p{M}_]/gu","const signs=/[^\\P{Cc}]/gu",'text-as-code'],
    ["for (let n=last.get(full)??2; taken.has(","for (let n=last.get(full)??2; false && taken.has(",'text-as-code'],
    ["  for (const form of s.forms.values()) cleanForm(s,form);\n","",'text-as-code'],
    ["(heads.get(b) ??\n    ","(",'text-as-code'],
    ["d.symbol??=d.func; d.func=cleanName(s,d.func);","d.symbol??=d.func;",'text-as-code'],
    ["for (const c of p.components || []) clean(c,'libName','name');","",'text-as-code'],
    ["if (hit) { out+=memberName(s,hit);","if (hit) { out+=hit;",'text-as-code'],
    ["  words.add(name.toUpperCase());\n  rows.set(t,name);","  rows.set(t,name);",'text-as-code'],
    ["library && hidden.test(n) ? n : n.replace(first,'n')","n",'text-as-code'],
    ["library && hidden.test(n) ? n : ","",'text-as-code'],
    ["last.get(full)??2","2",'text-as-code'],
    ["!number.test(line.slice(Math.max(0,i-300),i))","true",'text-as-code'],
    [" && whole(t,i));",");",'text-as-code'],
    ["!comment && /[\\p{L}","/[\\p{L}",'text-as-code'],
    ["out+'?' : out;","out : out;",'text-as-code'],
    ["if (!storedNames.has(o)) storedNames.set(o,before);","",'text-as-code'],
  ],
  'lib/inventory.mjs':[
    ["for (g.name=base;","for (g.name=names()(base);",'text-as-code'],
    ["seen.has(g.name.toUpperCase()) || n>1","n>1",'text-as-code'],
    ["g.file,storedName(o),","g.file,o.name,",'text-as-code'],
    ["decodeName(p.projectName,cp) || ","names()(decodeName(p.projectName,cp)) || ",'text-as-code'],
  ],
  'lib/alternatives.mjs':[
    ["text:cleanMembers(s,literals,line.text)","text:line.text",'text-as-code'],
  ],
  'bin/vb6-recovery.mjs':[
    ["need(e.code!=='ENOENT','ENOENT','The file given to '+option+' was not found.');","",'exit-codes'],
    [",...opts.libs.map(file=>['--type-lib',file,64*1024*1024])","",'exit-codes'],
  ],
  'lib/decompile.mjs':[
    ["{ l.printed??=l.text;l.text=text; }","{ l.text=text; }",'handler-places'],
    ["if (text!==l.text) {","if (false) {",'text-as-code'],
  ],
  'lib/pcode-calls.mjs':[
    ["text=memberName(s,t); return","text=t; return",'text-as-code'],
  ],
  'lib/recover.mjs':[
    ["if (renamed) note(","if (false) note(",'text-as-code'],
    ["g.name!==g.o.name ? 'duplicate-name' : ''","false ? 'duplicate-name' : ''",'text-as-code'],
    ["if ([f.name,f.ctl,review[start-1]].some(x=>holdsChanged(s,x))) flag('embedded-control');","",'text-as-code'],
    ["for (const [stored,name] of changedNames(s)) t.diagnostics(","for (const [stored,name] of []) t.diagnostics(",'text-as-code'],
  ],
  'lib/pcode-expr.mjs':[
    ["const bracketed=name=>name.startsWith('_') ? '['+name+']' : name;","const bracketed=name=>name;",'text-as-code'],
  ],
};

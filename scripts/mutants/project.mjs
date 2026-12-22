// Changes to the project file, the review copy and the accuracy check.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/recover.mjs':[
    ["if (rec.missingNumbers) flag('missing-line-number');","",'edit-guards'],
    ["flag('generated-event');","void 0;",'edit-guards'],
    ["const review=repairForm(s,g,cp,candidate,t,preamble);","const review=candidate.slice();",'code-pages'],
    ["      retryForm(s,g,cp,t);\n","",'code-pages'],
    ["kind:text.includes(\" ' \")?'inferred-declaration':''","kind:''",'edit-guards'],
    ["flag(kind,lineNos[id],","flag(kind,lineNos[id]+1,",'edit-guards'],
  ],
  'lib/engine.mjs':[
    ["1041: 'cp932', 2052: 'cp936'","1041: 'cp936', 2052: 'cp932'",'code-pages'],
    ["\n    && !(buf.length===again.length && codec.decode(again,cp)===decoded)) return t;",") return t;",'code-pages'],
    [" || !buf.equals(again)\n    && !(buf.length===again.length && codec.decode(again,cp)===decoded)) return t;",") return t;",'code-pages'],
    ["if (!intact) continue;","",'native'],
    ["if (ambiguous) Object.assign(f, old);","",'edit-guards'],
    ["if (!existing || existing.size!==1) continue;","if (!existing) continue;",'edit-guards'],
    ["if (table.has(name) && table.get(name)!==chosen) table.set(name,null);\n    else ","",'edit-guards'],
    ["need(img.u32(info+0x10) <= img.imageBase + img.sizeOfImage, 'FORMAT','The code range ends outside the image.');","",'edit-guards'],
  ],
  'lib/review.mjs':[
    ["issues.push([id+1,'error-handler']);",";",'edit-guards'],
    ["issues.push([id,'embedded-control']);",";",'edit-guards'],
    ["obj.engine===coreHash &&","",'edit-guards'],
    ["need(!local.has(e.line),'EDIT','Duplicate edit for the same line.');","",'edit-guards'],
  ],
  'lib/inventory.mjs':[
    ["if (p.subMainVA) lines","if (false) lines",'project-files'],
    ["(groups.some(g=>g.o.kind==='UserControl')?'Control':'OleDll')","'OleDll'",'project-files'],
    ["? 'OleExe' : 'Exe'","? 'Exe' : 'Exe'",'project-files'],
    ["if (g.o.kind==='Module' && g.o.index>=0) {","if (false) {",'project-files'],
    ["UserControl:'ctl'","UserControl:'frm'",'project-files'],
  ],
  'lib/prototypes.mjs':[
    ["UserControl:0x7a4,","UserControl:0x7a8,",'code-pages'],
    ["6:['DragDrop',['Source As Control**','X As Single*','Y As Single*']]","6:['DragDrop',['Source As Control**','Y As Single*','X As Single*']]",'code-pages'],
    ["else if (coordinate.test(type) && !byRef) type='Single';","",'code-pages'],
    ["first=0x10;","first=0xc;",'code-pages'],
  ],
  'test/corpus/measure.mjs':[
    ["if (bad.length) process.exitCode=1; else","if (bad.length) process.exitCode=0; else",'accuracy-gate'],
    ["if (absent.length) bad.push(","if (false) bad.push(",'accuracy-gate'],
    ["if (t.signatures.silentDifferent>f.maxSilentSignatures)","if (false)",'accuracy-gate'],
    ["if (t.signatures.overall.exact<f.minSignatures)","if (false)",'accuracy-gate'],
    ["if (t.variables.exact<f.minVariables)","if (false)",'accuracy-gate'],
    ["if (f.statements!==undefined && t.statements!==f.statements)","if (false)",'accuracy-gate'],
    ["if (opt.check) {","if (false) {",'accuracy-gate'],
  ],
  'test/corpus/recover-all.mjs':[
    ["if (blob(fs.readFileSync(file))!==id) throw","if (false) throw",'accuracy-gate'],
  ],
};

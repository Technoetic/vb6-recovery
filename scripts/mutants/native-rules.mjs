// Unreached ranges, declaration records, operations of native code, file rules and the launcher.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/gaps.mjs':[
    ["if (row.map!=null) parts.add(row.map+row.index);","if (row.map!=null) parts.add(row.map);",'gap-kinds'],
    ["for (const r of ['eax','ecx','edx']) held.delete(r);","",'gap-kinds'],
    ["if (code.has(i.va) && !entries.has(i.va)) return false;","",'gap-kinds'],
    ["a.base && !a.idx && a.disp===8;","a.base && !a.idx;",'gap-kinds'],
    ["if (/^(?:ret|jmp$)/.test(i.mn)) open=false;","",'gap-kinds'],
    ["if (size>65536 || budget.remaining<=0)","if (size>=65536 || budget.remaining<=0)",'gap-kinds'],
    ["if (r.kind==='cleanup') counts.cleanup++;","if (r.kind==='cleanup') counts.unmapped++;",'gap-kinds'],
  ],
  'lib/prototypes.mjs':[
    ["const scalars={3:'Boolean',5:'Byte',6:'Integer'","const scalars={3:'Boolean',5:'Integer',6:'Byte'",'prototype-records'],
    ["'{BEF6E003-A874-101A-8BBA-00AA00300CAB}':'StdFont'","'{BEF6E003-A874-101A-8BBA-00AA00300CAB}':'StdPicture'",'prototype-records'],
    ["/^(?:Double|Date|Currency)$/.test(p.type) ? 2","/^(?:Double|Currency)$/.test(p.type) ? 2",'prototype-records'],
    ["else if (t.array) at=(at+3)&~3;","",'prototype-records'],
    ["else if (vt===17) text=String(img.u8(p));","",'prototype-records'],
    ["if (vt===7 && text) text='CDate('+text+')';","",'prototype-records'],
    ["p.type===type[v.vt] || p.type==='Variant'","true",'prototype-records'],
    ["open.length-values.length===flags>>2 ?","open.length>values.length ?",'prototype-records'],
    ["params.at(-1).name='RHS';","params.at(-1).name='Value';",'prototype-records'],
  ],
  'lib/native-check.mjs':[
    ["RightChar Right,MidChar Mid","RightChar Left,MidChar Mid",'native-operations'],
    ["PackDate DateSerial,PackTime TimeSerial","PackDate TimeSerial,PackTime DateSerial",'native-operations'],
    ["FileLength LOF,","FileLength Loc,",'native-operations'],
    ["__vbaFileOpen:'Open',__vbaFileClose:'Close'","__vbaFileOpen:'Close',__vbaFileClose:'Open'",'native-operations'],
    ["const level={Imp:1,Eqv:2,","const level={Imp:2,Eqv:1,",'native-operations'],
    ["Mod:10,'\\\\':11,","Mod:11,'\\\\':10,",'native-operations'],
    ["kind:m[1]==='Cat'?'&':m[1]==='Mul'?'*':'+'","kind:m[1]==='Cat'?'&':'+'",'native-operations'],
    ["last=reg(x)==='esp'?undefined:","last=",'native-operations'],
    ["RND SHELL DOEVENTS DIR","SHELL DOEVENTS DIR",'native-operations'],
    ["if (x.sz===1 && v?.c!==undefined) out.bytes.push({va:i.va,v:v.c&255});","",'native-check'],
    ["out.bytes.push({va:i.va,v:v.c&255});","out.bytes.push({va:i.va,v:v.c<<24>>24});",'native-check'],
    ["(m[3]?255:m[1]?-m[2]:+m[2])!==q.v","(m[3]?255:+m[2])!==q.v",'native-check'],
    ["(m[3]?255:m[1]","(m[3]?1:m[1]",'native-check'],
  ],
  'lib/files.mjs':[
    ["|lpt[0-9¹²³])(?:","|lpt[0-9])(?:",'file-rules'],
    ["const nameLimit = 238;","const nameLimit = 239;",'file-rules'],
    ["need(parts.length < 10, 'VERIFY'","need(parts.length < 11, 'VERIFY'",'file-rules'],
    ["used >= waits.length) throw e;","used >= waits.length-1) throw e;",'file-rules','win32'],
    ["need(this.total <= 1024 ** 3,","need(this.total < 1024 ** 3,",'file-rules'],
  ],
  'Recover.cmd':[
    ['if "!VB6_REST!"=="!VB6_QUOTE!" goto choose','rem','launcher-quote','win32'],
  ],
};

// The binding of library events, second readings of a form, jump tables, the
// object behind a call, transaction paths, the inventory and the rows of a run.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/engine.mjs':[
    ["const signature=indexed?['Index As Integer',...args]:args;","const signature=args;",'event-binding'],
    ["if (matches.length!==1) continue;","if (!matches.length) continue;",'event-binding'],
    ["if (bound.has(key)) bound.set(key,null);\n      else ","",'event-binding'],
    ["if (shift!==9 && shift!==0) continue;","if (shift<0) continue;",'event-binding'],
    ["|| f.ctl!==c.name || f.obj!==obj.index ||","|| f.obj!==obj.index ||",'event-binding'],
    ["c.isArray=indexed;","",'event-binding'],
    ["if (!intact) continue;","",'form-retry'],
    [" || partial(next)>oldPartial ||\n"," ||\n",'form-retry'],
    ["c.typeCode===next.controls[i].typeCode && ","",'form-retry'],
    ["raw[i].split('=')[0]===lines[i].split('=')[0]","true",'form-retry'],
    ["if (seen.has(sha256)) continue;","",'library-search'],
    ["(source === 'windows-ado' && tl.name.toUpperCase() !== 'ADODB')","false",'library-search','win32'],
    ["existing.size!==1","!existing.size",'event-binding'],
  ],
  'lib/recover.mjs':[
    ["for (const k of l.issues||[]) flag(k,line,va);\n      continue;","continue;",'result-rows'],
    ["  insert(rec.body.length);\n","",'result-rows'],
    ["for (const [id,...entry] of rec.branches) t.labels(key,lineNos[id],...entry);","",'result-rows'],
    ["need(rows.length===s.an.funcs.length,'COVERAGE','Procedure inventory mismatch.');","",'result-rows'],
    ["seenTopics.add(topic); t.usage","t.usage",'result-rows'],
  ],
  'lib/native-flow.mjs':[
    ["table.origins.join()!==obj.origins.join()","false",'native-tables'],
    ["regs.clear();locals.clear();pushed=undefined;","",'native-tables'],
    ["if (slot>n || ","if (",'native-tables'],
    ["n>=1024","n>1024",'native-tables'],
    ["guard?.mn!=='ja'","!/^j/.test(guard?.mn)",'native-tables'],
    ["parents.length>8","parents.length>9",'native-tables'],
    ["0xc2:'return',0xc3:'local-return'","0xc2:'local-return',0xc3:'return'",'native-tables'],
  ],
  'lib/flow.mjs':[
    ["if (event.storage!==start.storage) continue;","",'transaction-paths'],
    ["if (stack.length>=16)","if (stack.length>16)",'transaction-paths'],
    ["if (roots.length<incoming.size) outcomes.add('possible-cycle');","",'transaction-paths'],
    ["hits.sort((x,y)=>x.at-y.at || x.to-y.to)","hits.sort((x,y)=>x.at-y.at)",'transaction-paths'],
    ["if (index<use.index) continue;","",'transaction-paths'],
  ],
  'lib/alternatives.mjs':[
    ["this.predsOf(b.start).length===1 &&","",'inventory-rows'],
    ["child<=b.start || ","",'inventory-rows'],
    ["alt.length>4000","alt.length>4001",'inventory-rows'],
  ],
  'lib/inventory.mjs':[
    ["PropertyPage:'pag',UserDocument:'dob'","PropertyPage:'dob',UserDocument:'pag'",'inventory-rows'],
    ["g.funcs.sort((a,b)=>a.va-b.va);","",'inventory-rows'],
    ["const target=e.targetVA||pc.get(c.name+'\\0'+e.name);","const target=e.targetVA;",'inventory-rows'],
  ],
  'lib/arguments.mjs':[
    ["si:'esi',di:'edi'","si:'edi',di:'esi'",'inventory-rows'],
    ["(value!==null && w.value!==value)","false",'inventory-rows'],
  ],
};

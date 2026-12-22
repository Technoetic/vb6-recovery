import { addr, hash, oneLine, need } from './files.mjs';

// Return code at the original offsets. Exclude comments, quoted text, escaped
// quotes and date literals. VB "Rem" only starts a comment at statement start.
// Pass an array to collect the string constants with their offsets.
export function masked(line,literals) {
  let result='', start=true;
  for (let i=0;i<line.length;) {
    const c=line[i];
    if (c==="'" || (start && /^rem(?:\s|$)/i.test(line.slice(i,i+4)))) return result + ' '.repeat(line.length-i);
    if (c==='"') {
      const begin=i++;
      while (i<line.length) {
        if (line[i++]!=='"') continue;
        if (line[i]!=='"') break;
        i++;
      }
      literals?.push({index:begin,text:line.slice(begin+1,i).replace(/"$/,'').replaceAll('""','"')});
      result += ' '.repeat(i-begin); start=false; continue;
    }
    if (c==='#') {
      const date=line.slice(i,i+64).match(/^#[\d\s.:/-]+(?:[ap]m)?#/i);
      if (date) { result += ' '.repeat(date[0].length);i+=date[0].length;start=false;continue; }
    }
    if (!/\s/.test(c)) start=c===':';
    result+=c;i++;
  }
  return result;
}
export const topics=[
  ['errors',/\b(?:On\s+Error|Resume|Err\s*\.)/i],
  ['database',/\b(?:BeginTrans|CommitTrans|RollbackTrans|Rollback|Recordset|Execute|AddNew|UpdateBatch|ADODB)\b/i],
  ['control',/\b(?:Index|Controls|Load|Unload|Cell|TextMatrix|Row|Col|Rows|Cols)\b/i],
  ['branch',/\b(?:GoTo|GoSub|Select\s+Case|Case|ElseIf|Exit\s+(?:Sub|Function))\b/i],
  ['strings',/(?:\s&\s|\b(?:CStr|Trim|Replace|InStr|Split|Join)\b|(?<![.\w])(?:VBA\.)?(?:Left|Right|Mid)\$?\s*\()/i],
  ['arguments',/\b(?:ByVal|ByRef|ParamArray|Optional|AddressOf)\b/i],
  ['members',/\b(?:Me|Parent|Form|Screen|ActiveControl)\./i],
  ['arrays',/\b(?:LBound|UBound|ReDim|Preserve|Erase|Array)\b/i],
  ['events',/\b(?:RaiseEvent|DoEvents|WithEvents|Cancel|KeyCode|KeyAscii)\b/i],
  ['external',/\b(?:CreateObject|GetObject|Declare|Shell|Lib|CallByName|New)\b/i],
  ['messages',/\b(?:MsgBox|InputBox|StatusBar|Panels|ToolTipText)\b/i],
  ['dates',/\b(?:Year|Month|Day|Weekday|Now|Time|Date|DateAdd|DateDiff|DatePart|DateSerial|CDate)\b/i],
  ['arithmetic',/\b(?:Round|Fix|Int|Abs|IIf|Mod|CInt|CLng|CDbl|CCur)\b|\s[+*/\\-]\s/i],
  ['layout',/\b(?:Top|Left(?!\$?\s*\()|SetFocus|Show|vbModal|Printer|PrintForm|ScaleWidth|Move)\b/i],
  ['fields',/\b(?:Fields|RecordCount|EOF|BOF|MoveFirst|MoveNext|Field|Value|Cells)\b/i],
  ['format',/\b(?:Format|FormatNumber|FormatDateTime|Caption|Text|NumberFormat)\b/i],
  ['export',/\b(?:Print|PrintOut|Write|Open|Output|SaveAs|Line\s+Input)\b|(?<![.\w])Close\s+#?\s*\w/i],
  ['loops',/\b(?:For|Next|Loop|While|Wend|Until|Exit\s+Do)\b/i],
  ['office',/\b(?:Excel|Worksheets?|Sheets|Charts?|SeriesCollection|Range|UsedRange|Workbook|Workbooks)\b/i],
  ['variants',/\b(?:Variant|VarType|TypeName|IsNull|IsEmpty|IsMissing|IsObject|CVErr)\b/i],
  ['timing',/\b(?:Timer|Interval|Sleep|Wait|DateDiff|TimeValue)\b/i],
  ['properties',/\b(?:Property\s+(?:Get|Let|Set)|Enabled|Visible|Checked|ListIndex)\b/i],
];
export function findings(code) {
  const found=[];
  let holes=0;
  for (const m of code.matchAll(/(^|[\s,(=])\?(?=[\s,).]|$)/g)) {
    holes++;
    if (holes>4096) break;
  }
  if (holes) found.push('unknown-argument');
  // Zero has no members: an object is missing before the dot.
  if (code.includes('?') && (code.match(/\?/g)||[]).length>holes || /(?<![\p{L}\p{N}_.#&])0\.[\p{L}_?]/u.test(code)) found.push('unresolved-expression');
  if (/\b(?:st[0-7]|reg_\w+|e(?:ax|bx|cx|dx|bp|sp|si|di))\b/i.test(code)) found.push('register');
  if (/\b(?:(?:DispID|Method|Mem|Property|Slot)_[\dA-F]+|LateMem\w*)\b/i.test(code)) found.push('dispatch');
  if (/\b(?:__vba\w+|rtc[A-Z]\w*|__imp_\w+|__missing\w*|cond_[a-z]+|ForNextCheck|mulhi)\b/.test(code)) found.push('engine-helper');
  return {found,holes};
}

// A recorded line number goes before the first printed line of its statement.
// It stays out of the source when that line is missing or printed twice, and
// when the statement before it left no line: the engine may have moved it here.
// Returns how many numbers are missing from the text.
function numberLines(body,flow,insert,branches,issues) {
  const {numbers,unplaced=[],exits,statements=[]}=flow;
  if (!numbers) return 0;
  let missing=0;
  const row=(id,va,n,basis)=>branches.push([id,va?addr(va):'','line-number',n,basis]);
  const last=body.reduce((n,l)=>Math.max(n,l.va||0),0)+1;
  for (const [va,n] of numbers) {
    const end=statements.find(a=>a>va)||last;
    const own=l=>l.va>=va && l.va<end && l.kind!=='decl' && l.text.trim();
    const first=body.findIndex(own), final=body.findLastIndex(own);
    // The first statement is the procedure entry and prints nothing.
    const before=statements.findLast(a=>a<va), quiet=before && before!==statements[0] &&
      !body.some(l=>l.va>=before && l.va<va && l.text.trim());
    if (first<0 || quiet || body.slice(first,final).some(l=>l.va && !own(l))) {row(null,va,n,'not-placed');missing++;continue;}
    insert(first,String(n));
    row(first,va,n,'line-table');
  }
  // The table has the number of an Exit under the next statement, after the label.
  // On either line it compiles to the same record. It goes on the Exit, with a flag.
  const left=new Map([...exits||[]].map(([jump,{number,next}])=>[number,{jump,next}]));
  for (const n of unplaced) {
    const {jump,next}=left.get(n)||{};
    const at=jump ? body.flatMap((l,id)=>l.va===jump && l.kind!=='label' && /^Exit (?:Sub|Function|Property)$/.test(l.text.trim())?[id]:[]) : [];
    const after=at.length===1 ? body.findIndex((l,id)=>id>at[0] && l.kind!=='label' && l.text.trim()) : -1;
    if (after<0 || body[at[0]].manual || body[after].va<next) {row(null,0,n,'not-placed');missing++;continue;}
    insert(at[0],String(n));
    issues.push([at[0],'unproven-line']);
    row(at[0],jump,n,'exit-or-next-statement');
  }
  return missing;
}

// Guarded rewrites only. The source file and every old/new line digest stay
// available even when a generated label can be proven from a local address.
export function restore(lines, flow, edits = new Map()) {
  const labels=new Map(), branches=[];
  const issues=[], changes=[], inserts=new Map();
  const body=lines.map((l,id)=>{
    const text=oneLine(l.text.replace(/\t/g,'    '));
    if (text!==l.text.replace(/\t/g,'    ')) issues.push([id,'embedded-control']);
    const code=masked(edits.get(id+1)?.text??text);
    const label=code.match(/^\s*([A-Za-z_]\w*)\s*:/);
    if (label) {
      const k=label[1].toUpperCase();
      if (labels.has(k)) {labels.set(k,null);issues.push([id,'duplicate-label']);}
      else labels.set(k,{text:label[1],va:l.va});
    }
    // The engine keeps a comment where it could not write a statement.
    const missing=/^\s*'\s*(?:asm:|Decompilation failed)/i.test(text);
    return {...l,id,raw:text,text,manual:edits.has(id+1),
      ...missing?{issues:[...new Set([...l.issues||[],'untranslated-instruction'])]}:{}};
  });
  const handlers=flow.handlers;
  const insert=(at,name)=>{
    inserts.set(at,[...inserts.get(at)||[],name]);
    labels.set(name.toUpperCase(),{text:name});
  };
  if (handlers) {
    for (const [at,list] of handlers.inserts) for (const name of list) insert(at,name);
    const {renamed,guess}=handlers;
    if (renamed && !body[renamed.id].manual) {
      const line=body[renamed.id];
      labels.delete('ERRORHANDLER');
      labels.set(renamed.label.toUpperCase(),{text:renamed.label,va:line.va});
      line.renamed=renamed.label;
    }
    if (guess!=null) issues.push([guess,'error-handler']);
  }
  const missingNumbers=numberLines(body,flow,insert,branches,issues);
  const replacements=new Map(), args=[];
  const members=flow.controls?.size?memberEvidence(body,flow.controls,flow):[];
  for (const r of members) {
    if (!replacements.has(r.id)) replacements.set(r.id,[]);
    replacements.get(r.id).push([r.start,r.size,r.name,r.basis]);
    if (r.basis==='single-type-alias') issues.push([r.id,'inferred-member']);
  }
  const declared=flow.names?.size?flow.names:null;
  for (const line of body) {
    const {id,va,raw}=line;
    const code=masked(edits.get(id+1)?.text??raw);
    if (declared && !line.manual) for (const m of code.matchAll(/(?<![\p{L}\p{N}_.])arg_[0-9A-F]+\b/gu)) {
      const name=declared.get(m[0]);
      if (!name) continue;
      if (!replacements.has(id)) replacements.set(id,[]);
      replacements.get(id).push([m.index,m[0].length,name,'parameter-name']);
    }
    const frame=flow.frames?.get(va);
    if (frame && !line.manual && /^\s*\?\.Value\s*=\s*\?\.\?\s*$/i.test(raw)) {
      replacements.set(id,[[0,raw.length,frame.value,frame.rule]]);
      args.push({...frame,id});
      continue;
    }
    const replace=(...edit)=>{
      if (!replacements.has(id)) replacements.set(id,[]);
      replacements.get(id).push(edit);
    };
    if (line.renamed) replace(0,raw.length,line.renamed+':','handler-label');
    const site=line.manual?undefined:handlers?.sites.get(id);
    if (site) {
      if (site.text && site.text!==raw.trim()) replace(raw.length-raw.trimStart().length,raw.trim().length,site.text,site.label?'handler-table':'handler-number');
      if (site.reason) issues.push([id,'error-handler']);
      const known=site.label && labels.get(site.label.toUpperCase());
      if (site.label && !known) issues.push([id,'branch-target']);
      if (site.label || site.reason) branches.push([id,addr(va),site.kind,site.label||'',
        site.reason||(site.kind==='handler'?'handler-table':'call-continuation')]);
      // Nothing runs after Resume, so a statement there was printed out of order.
      const after=site.kind==='Resume' && body[id+1];
      if (after && after.kind!=='label' && after.indent===line.indent && after.text.trim() &&
          !/^\s*(?:End|Else|ElseIf|Case|Loop|Next|Wend|Exit)\b/i.test(after.text)) issues.push([id+1,'error-handler']);
      continue;
    }
    for (const m of code.matchAll(/\b(GoTo|GoSub|Resume)\s+(&H[0-9A-F]+|0x[0-9A-F]+|[A-Za-z_]\w*|\d+)\b/gi)) {
      const dest=m[2], key=dest.toUpperCase();
      if (key==='NEXT' || dest==='0' || key==='RESUME') continue;
      const handler=/\bOn\s+Error\s+$/i.test(code.slice(0,m.index));
      let origin=labels.get(key)?'label':'unresolved', label=dest;
      if (origin==='unresolved' && !line.manual && !handler) {
        // The engine writes an address label before it renames the target.
        const va=/^Label_[0-9A-F]{1,8}$/i.test(dest)?parseInt(dest.slice(6),16):
          key==='ERRORHANDLER' && handlers?.renamed?body[handlers.renamed.id].va:0;
        const known=va && [...labels.values()].find(v=>v?.va===va);
        if (known) {
          label=known.text; origin='label-address';
          replace(m.index+m[0].length-dest.length,dest.length,label,'label-address');
        }
      }
      if (origin==='unresolved') issues.push([id,handler?'error-handler':'branch-target']);
      branches.push([id,addr(va),handler?'handler':m[1],label,origin]);
    }
  }
  for (const line of body) {
    const rules=new Set();
    for (const [pos,len,value,kind] of (replacements.get(line.id)||[]).sort((a,b)=>b[0]-a[0])) {
      line.text=line.text.slice(0,pos)+value+line.text.slice(pos+len);
      rules.add(kind);
    }
    const edit=edits.get(line.id+1);
    if (edit) {
      need(hash(line.raw) === edit.before && addr(line.va)===edit.va,'EDIT','Review edit does not match this source line and address.');
      line.text=edit.text;
      rules.clear(); rules.add('manual-review');
      issues.push([line.id,'recovered-edit']);
      edits.delete(line.id+1);
    }
    if (line.raw!==line.text) changes.push([line.id,[...rules].join('+'),hash(line.raw),hash(line.text)]);
  }
  need(!edits.size,'EDIT','An edit named a missing body line.');
  return {body,branches,issues,changes,inserts,members,arguments:args,missingNumbers};
}

export function editsFor(data, inputHash, coreHash) {
  const index=new Map();
  if (!data) return index;
  let obj;
  try {obj=JSON.parse(data);} catch {}
  need(obj?.schema==='vb6-recovery/edits/1' && obj.input===inputHash && obj.engine===coreHash &&
    Array.isArray(obj.edits) && obj.edits.length<=20000,'EDIT','Expected an input- and engine-bound edits file.');
  for (const e of obj.edits) {
    need(e && /^0x[0-9A-F]{8}$/.test(e.procedure) && /^(?:0x[0-9A-F]{8})?$/.test(e.va) &&
      Number.isInteger(e.line) && e.line>=1 && typeof e.text==='string' && e.text.length<=4000 &&
      e.text===oneLine(e.text) && /^[0-9a-f]{64}$/.test(e.before),'EDIT','Invalid edit record.');
    if (!index.has(e.procedure)) index.set(e.procedure,new Map());
    const local=index.get(e.procedure);
    need(!local.has(e.line),'EDIT','Duplicate edit for the same line.');
    local.set(e.line,e);
  }
  return index;
}

// Variables that a statement may point at another object: the control variable
// of For Each, and anything handed to a call without a member of its own.
function reassigned(code) {
  const each=code.match(/^\s*For\s+Each\s+(var_[0-9A-F]+)\b/i);
  if (each) return [each[1].toUpperCase()];
  if (/^\s*(?:Dim|Static|ReDim)\b/i.test(code)) return [];
  const out=[];
  for (const m of code.matchAll(/(?<![\p{L}\p{N}_.])var_[0-9A-F]+\b(?!\s*(?:\.|\())/giu)) {
    const before=code.slice(0,m.index), after=code.slice(m.index+m[0].length);
    if (/^\s*(?:Set\s+)?$/i.test(before) && /^\s*=/.test(after)) continue;
    if (/^\s*(?:Set\s+)?[^=(]+=\s*$/i.test(before) && !after.trim()) continue;
    if (/^\s+Is\b/i.test(after) || /\bIs\s+$/i.test(before)) continue;
    out.push(m[0].toUpperCase());
  }
  return out;
}

export function memberEvidence(lines,controls,flow) {
  const aliases=new Map(), writes=new Map(), rows=[];
  const matches=/(?<![\p{L}\p{N}_.])((?:Me\.)?)([\p{L}_][\p{L}\p{N}_]*)(?:\(\s*\d+\s*\))?\.(DispID|Method)_([0-9A-F]{1,8})\b/giu;
  for (const l of lines) {
    const code=l.manual?'':masked(l.raw);
    for (const name of reassigned(code)) writes.set(name,null);
    const set=code.match(/^\s*(Set\s+)?(var_[0-9A-F]+)\s*=\s*(.*?)\s*$/i);
    if (!set) continue;
    const key=set[2].toUpperCase();
    if (/^Nothing$/i.test(set[3])) continue;
    const source=set[1] && set[3].match(/^Me\.([\p{L}_][\p{L}\p{N}_]*)(?:\(\s*\d+\s*\))?$/iu);
    const cls=source && controls.get(source[1].toUpperCase());
    if (writes.get(key)===null) continue;
    if (!cls || (writes.has(key) && writes.get(key)!==cls)) writes.set(key,null);
    else writes.set(key,cls);
  }
  for (const l of lines) {
    const code=l.manual?'':masked(l.raw);
    for (const m of code.matchAll(matches)) {
      const key=m[2].toUpperCase();
      const cls=m[1]?controls.get(key):aliases.get(key);
      if (!cls) continue;
      const index=parseInt(m[4],16);
      const dispatch=m[3].toLowerCase()==='dispid';
      const info=dispatch?(cls.dispids[index]??cls.dispids[index|0]):cls.members?.[index];
      if (!info || !/^[A-Za-z_][A-Za-z0-9_]{0,254}$/.test(info.name) || /^(_?unknown|Method_|DispID_)/i.test(info.name)) continue;
      if (!dispatch && (flow.calls.get(l.va)!==index || index<28 || index%4)) continue;
      const size=m[3].length+1+m[4].length;
      const start=m.index+m[0].length-size;
      rows.push({id:l.id,start,size,slot:m[3]+'_'+m[4],name:info.name,type:cls.name,
        basis:m[1]?'control-member':'single-type-alias'});
    }
    if (l.manual) aliases.clear();
    const assign=code.match(/^\s*(Set\s+)?(var_[0-9A-F]+)\s*=\s*(.*)$/i);
    if (assign) {
      const k=assign[2].toUpperCase();
      if (!assign[1] || !writes.get(k) || /^\s*Nothing\s*$/i.test(assign[3])) aliases.delete(k);
      else aliases.set(k,writes.get(k));
    }
  }
  return rows;
}

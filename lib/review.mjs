import {zeroArgumentFix} from './arguments.mjs';
import { addr, hash, oneLine, need } from './files.mjs';

// Return code at the original offsets. Exclude comments, quoted text, escaped
// quotes and date literals. VB "Rem" only starts a comment at statement start.
export function masked(line) {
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
  ['database',/\b(?:BeginTrans|CommitTrans|RollbackTrans|Recordset|Execute|AddNew|UpdateBatch|ADODB)\b/i],
  ['control',/\b(?:Index|Controls|Load|Unload|Cell|TextMatrix|Row|Col|Rows|Cols)\b/i],
  ['branch',/\b(?:GoTo|GoSub|Select\s+Case|Case|ElseIf|Exit\s+(?:Sub|Function))\b/i],
  ['strings',/(?:\s&\s|\b(?:CStr|Trim|Left|Right|Mid|Replace|InStr|Split|Join)\b)/i],
  ['arguments',/\b(?:ByVal|ByRef|ParamArray|Optional|AddressOf)\b/i],
  ['members',/\b(?:Me|Parent|Form|Screen|ActiveControl)\./i],
  ['arrays',/\b(?:LBound|UBound|ReDim|Preserve|Erase|Array)\b/i],
  ['events',/\b(?:RaiseEvent|DoEvents|WithEvents|Cancel|KeyCode|KeyAscii)\b/i],
  ['external',/\b(?:CreateObject|GetObject|Declare|Shell|Lib|CallByName|New)\b/i],
  ['messages',/\b(?:MsgBox|InputBox|StatusBar|Panels|ToolTipText)\b/i],
  ['dates',/\b(?:Year|Month|Day|Weekday|Now|Time|Date|DateAdd|DateDiff|DatePart|DateSerial|CDate)\b/i],
  ['arithmetic',/\b(?:Round|Fix|Int|Abs|IIf|Mod|CInt|CLng|CDbl|CCur)\b|\s[+*/\\-]\s/i],
  ['layout',/\b(?:Top|Left|SetFocus|Show|vbModal|Printer|PrintForm|ScaleWidth|Move)\b/i],
  ['fields',/\b(?:Fields|RecordCount|EOF|BOF|MoveFirst|MoveNext|Field|Value|Cells)\b/i],
  ['format',/\b(?:Format|FormatNumber|FormatDateTime|Caption|Text|NumberFormat)\b/i],
  ['export',/\b(?:Print|PrintOut|Write|Open|Close|Output|SaveAs|Line\s+Input)\b/i],
  ['loops',/\b(?:For|Next|Loop|While|Wend|Until|Exit\s+Do)\b/i],
  ['office',/\b(?:Excel|Worksheets?|Sheets|Charts?|SeriesCollection|Range|UsedRange|Workbook|Workbooks)\b/i],
  ['variants',/\b(?:Variant|VarType|TypeName|IsNull|IsEmpty|IsMissing|IsObject|CVErr)\b/i],
  ['timing',/\b(?:Timer|Interval|Sleep|Wait|DateDiff|TimeValue)\b/i],
  ['properties',/\b(?:Property|Get|Let|Set|Enabled|Visible|Checked|ListIndex)\b/i],
];
export const flags = {
  'decompile-failed': 'The engine could not produce this body.',
  'decode-warning': 'The decoder reported a problem.',
  'unknown-argument': 'A question mark occupies a value or argument position.',
  'unresolved-expression': 'An unresolved expression remains outside quoted text.',
  'register': 'A low-level register survives in the expression.',
  'dispatch': 'A late-bound member or interface slot lacks a confirmed name.',
  'branch-target': 'A branch or handler target has no unique local label.',
  'duplicate-label': 'Two labels use the same identifier.',
  'error-handler': 'The error destination requires a separate source or table check.',
  'empty-body': 'An empty source body still needs a check against the instruction record.',
  'engine-helper': 'A compiler or runtime helper remains visible.',
  'unmapped-range': 'A decoded range was not covered by the control-flow walk.',
  'owner-guess': 'Container attribution was inferred from layout.',
  'missing-owner': 'This procedure has no matched object.',
  'duplicate-name': 'A name is not unique within the owning object.',
  'transaction-review': 'An explicit path ends or changes context before a matching action.',
  'transaction-offset': 'The displayed transaction name and the call offset disagree.',
  'encoding-loss': 'A legacy encoding cannot represent this line. Use the UTF-8 copy.',
  'generated-event': 'An event slot still has a generic name.',
  'embedded-control': 'A decoded line contained embedded control characters.',
  'recovered-edit': 'An input-bound manual edit needs independent review.',
};
export function findings(code) {
  const found=[];
  let holes=0;
  for (const m of code.matchAll(/(^|[\s,(=])\?(?=[\s,).]|$)/g)) {
    holes++;
    if (holes>4096) break;
  }
  if (holes) found.push('unknown-argument');
  if (code.includes('?') && (code.match(/\?/g)||[]).length>holes) found.push('unresolved-expression');
  if (/\b(?:st[0-7]|reg_\w+|e(?:ax|bx|cx|dx|bp|sp|si|di))\b/i.test(code)) found.push('register');
  if (/\b(?:(?:DispID|Method|Mem|Property|Slot)_[\dA-F]+|LateMem\w*)\b/i.test(code)) found.push('dispatch');
  if (/\b(?:__vba\w+|rtc[A-Z]\w*|__imp_\w+|__missing\w*)\b/.test(code)) found.push('engine-helper');
  return {found,holes};
}
export function heading(label, va) {
  const clean=oneLine(label);
  return clean.trim() || 'At_' + addr(va).slice(2);
}

// Guarded rewrites only. The source file and every old/new line digest stay
// available even when a generated label can be proven from a local address.
export function restore(lines, flow, obj, edits = new Map()) {
  const labels=new Map(), firstAt=new Map(), branches=[];
  const issues=[], changes=[], inserts=new Map();
  const body=lines.map((l,id)=>{
    const text=oneLine(l.text.replace(/\t/g,'    '));
    if (text!==l.text.replace(/\t/g,'    ')) issues.push([id,'embedded-control']);
    if (l.va && !firstAt.has(l.va) && l.kind!=='decl') firstAt.set(l.va,id);
    const code=masked(edits.get(id+1)?.text??text);
    const label=code.match(/^\s*([A-Za-z_]\w*)\s*:/);
    if (label) {
      const k=label[1].toUpperCase();
      if (labels.has(k)) {labels.set(k,null);issues.push([id,'duplicate-label']);}
      else labels.set(k,{text:label[1],va:l.va});
    }
    return {...l,id,raw:text,text,manual:edits.has(id+1)};
  });
  const methods=new Map();
  for (const m of obj?.methods||[]) if (m.name && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(m.name)) {
    methods.set(m.vtableOffset,methods.has(m.vtableOffset)?null:m);
  }
  const replacements=new Map(), args=[];
  const members=flow.controls?.size?memberEvidence(body,flow.controls,flow):[];
  for (const r of members) {
    if (!replacements.has(r.id)) replacements.set(r.id,[]);
    replacements.get(r.id).push([r.start,r.size,r.name,r.basis]);
  }
  for (const line of body) {
    const {id,va,raw}=line;
    const code=masked(edits.get(id+1)?.text??raw);
    const frame=flow.frames?.get(va);
    if (frame && !line.manual && /^\s*\?\.Value\s*=\s*\?\.\?\s*$/i.test(raw)) {
      replacements.set(id,[[0,raw.length,frame.value,frame.rule]]);
      args.push({...frame,id});
      continue;
    }
    const fix=zeroArgumentFix(code,flow.nullary?.get(va));
    if (fix && !edits.has(id+1) && raw.slice(fix.start,fix.start+fix.size)===code.slice(fix.start,fix.start+fix.size)) {
      if (!replacements.has(id)) replacements.set(id,[]);
      replacements.get(id).push([fix.start,fix.size,fix.value,fix.rule]);
      args.push({...fix,id});
    }
    for (const m of code.matchAll(/\b(GoTo|GoSub|Resume)\s+(&H[0-9A-F]+|0x[0-9A-F]+|[A-Za-z_]\w*|\d+)\b/gi)) {
      const dest=m[2], key=dest.toUpperCase();
      if (key==='NEXT' || dest==='0' || key==='RESUME') continue;
      const off=m.index+m[0].length-dest.length;
      const explicit=/^(?:0x|&h)[0-9a-f]{1,8}$/i.test(dest);
      const target=explicit ? parseInt(dest.slice(2),16) : 0;
      const handler=/\bOn\s+Error\s+$/i.test(code.slice(0,m.index));
      let origin='unresolved', label=dest;
      if (labels.get(key)) origin='label';
      else if (!line.manual && handler && key==='ERRORHANDLER' && flow.handler?.label &&
               (flow.handler.status==='reuse'||!labels.has(flow.handler.label.toUpperCase()))) {
        const h=flow.handler;
        label=h.label; origin='handler-descriptor';
        if (h.status==='insert') inserts.set(h.index,label);
        if (!replacements.has(id)) replacements.set(id,[]);
        replacements.get(id).push([off,dest.length,label,'handler-descriptor']);
      }
      else if (!line.manual && !handler && explicit && target && firstAt.has(target) && flow.targets.has(target)) {
        const known = [...labels.values()].find(v=>v && v.va===target);
        label=known?.text || ('Recovered_'+addr(target).slice(2));
        const collision=labels.has(label.toUpperCase()) && !known;
        if (!collision) {
          origin='local-cfg';
          if (!known) inserts.set(firstAt.get(target),label);
          if (!replacements.has(id)) replacements.set(id,[]);
          replacements.get(id).push([off,dest.length,label,'local-target']);
        }
      }
      if (origin==='unresolved') issues.push([id,handler?'error-handler':'branch-target']);
      branches.push([id,addr(va),handler?'handler':m[1],label,origin]);
    }
    if (line.manual) continue;
    for (const match of code.matchAll(/\bMe\.Method_([0-9a-f]{1,8})\b/gi)) {
      const slot=parseInt(match[1],16), named=methods.get(slot);
      if (!named || flow.calls.get(va)!==slot) continue;
      if (!replacements.has(id)) replacements.set(id,[]);
      replacements.get(id).push([match.index+3,match[0].length-3,named.name,'local-vtable']);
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
  return {body,branches,issues,changes,inserts,members,arguments:args};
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

export function memberEvidence(lines,controls,flow) {
  const aliases=new Map(), writes=new Map(), rows=[];
  const matches=/(?<![\p{L}\p{N}_.])((?:Me\.)?)([\p{L}_][\p{L}\p{N}_]*)(?:\(\s*\d+\s*\))?\.(DispID|Method)_([0-9A-F]{1,8})\b/giu;
  for (const l of lines) {
    const code=l.manual?'':masked(l.raw);
    const set=code.match(/^\s*(Set\s+)?(var_[0-9A-F]+)\s*=\s*(.*?)\s*$/i);
    if (!set) continue;
    const key=set[2].toUpperCase();
    if (/^Nothing$/i.test(set[3])) continue;
    const source=set[1] && set[3].match(/^Me\.([\p{L}_][\p{L}\p{N}_]*)(?:\(\s*\d+\s*\))?$/iu);
    const cls=source && controls.get(source[1].toUpperCase());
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

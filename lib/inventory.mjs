import path from 'node:path';
import { addr, hash, names, oneLine, quote } from './files.mjs';
import { decodeName, encodeReview, storedName } from './engine.mjs';
import { eventDeclarations } from './prototypes.mjs';
import { optionsOf } from './pcode.mjs';

export const schemas = {
  rounds:'round mode subject subjectKo candidates selectors tables',
  objects:'object kind file originalName descriptor methods controls procedures formErrors partialControls',
  procedures:'procedure file start end name kind mode instructions blocks findings unknownArguments hash',
  lines:'procedure file rawLine reviewLine bodyLine va block kind before',
  blocks:'procedure start last kind instructionCount offset length targets tail',
  switches:'procedure jump compare guard fallback index byteMap slot pointer target',
  receivers:'procedure va storage mode loads vtableLoad receiverPush',
  routes:'procedure begin outcome last blocks path',
  gaps:'procedure start end offset bytes sha256 kind candidateBytes tableBytes candidateInstructions',
  gapInstructions:'procedure rangeStart va offset length mnemonic runtime',
  calls:'procedure site target class',
  members:'object category name slot target field',
  resolved:'procedure file line va slot member type basis',
  bindings:'procedure classGuid eventSlot shift actualArguments libraryArguments proposed verdict',
  events:'object control array slot name stub handler',
  controls:'object name class library controlId array fieldOffset events',
  layout:'object control class index left top width height partial properties',
  pictures:'object control property mime file bytes sha256',
  declarations:'entry library member',
  forms:'file variant controlsBefore controlsAfter errorsBefore errorsAfter partialBefore partialAfter',
  components:'index guid library filename matchedLibrary',
  libraryNames:'procedure before after result',
  issues:'procedure file line va kind',
  changes:'procedure file rawLine reviewLine va rule before after',
  alternatives:'procedure file reviewLine va predecessor basis beforeCount afterCount bodyLine before proposedText',
  arguments:'procedure file line va countSite member cleanupBytes headerWords basis',
  handlers:'procedure loadSite descriptor flags number target label verdict',
  labels:'procedure line va kind destination basis',
  transactions:'procedure file line va block receiver action slot evidence storage',
  paths:'procedure begin line receiver possibleNext nextAddresses visitedStates storage observed',
  encoding:'file line codepage',
  prototypes:'procedure kind scope name parameters returns basis',
  signatures:'procedure argumentBytes eventArguments aliases inferredOwner',
  usage:'procedure line va topic',
  manualChecks:'procedure file line reason beforeAction expectedEvidence',
  diagnostics:'source object message',
};

export function tables(out) {
  return Object.fromEntries(Object.entries(schemas).map(([key,cols])=>[key,out.table(key,cols.split(' '))]));
}
const extensions = {Form:'frm',MDIForm:'frm',UserControl:'ctl',Class:'cls',Module:'bas',PropertyPage:'pag',UserDocument:'dob',Designer:'dsr'};
const formKinds=new Set(['Form','MDIForm','UserControl','UserDocument','PropertyPage']);
export function groupObjects(s, cp) {
  const take=names(), held=new Set(s.project.objects.map(o=>o.name.toUpperCase())), seen=new Set();
  const groups=s.project.objects.map(o=>({o,funcs:[]}));
  const extra={o:{name:'Unassigned',kind:'Module',controls:[],index:-1,methods:[]},funcs:[]};
  for (const f of s.an.funcs) (groups[f.obj]||extra).funcs.push(f);
  if (extra.funcs.length) groups.push(extra);
  for (const g of groups) {
    const {o}=g;
    // Only the file name follows the rules of Windows. The source keeps the name that other modules call.
    const base=decodeName(o.name,cp) || 'Object_'+o.index;
    let n=1;
    for (g.name=base; seen.has(g.name.toUpperCase()) || n>1 && held.has(g.name.toUpperCase());) g.name=base+'_'+(++n);
    seen.add(g.name.toUpperCase());
    g.file=take(g.name,'Object_'+o.index)+'.'+(extensions[o.kind]||'bas');
    g.form=s.forms.get(o.index);
    g.funcs.sort((a,b)=>a.va-b.va);
  }
  return groups;
}
export function projectLines(s, groups, cp) {
  const p=s.project;
  // An ActiveX EXE has no mark in the file header, but it carries a type library.
  const type=s.img.isDll ? (groups.some(g=>g.o.kind==='UserControl')?'Control':'OleDll')
    : s.img.resources?.some(r=>String(r.type).toUpperCase()==='TYPELIB') ? 'OleExe' : 'Exe';
  const lines=['Type='+type];
  for (const g of groups) {
    const k=g.o.kind;
    if (k==='Form' || k==='MDIForm') lines.push('Form='+g.file);
    else if (formKinds.has(k) || k==='Designer') lines.push(k+'='+g.file);
    else lines.push((k==='Class'?'Class':'Module')+'='+g.name+'; '+g.file);
  }
  // Never embed input paths, executable commands, or unverified COM references.
  const projectName=decodeName(p.projectName,cp) || 'RecoveredProject';
  lines.push('Name="'+quote(projectName)+'"');
  if (p.subMainVA) lines.push('Startup="Sub Main"');
  return lines;
}
export function preamble(s, g) {
  const lines=[];
  if (formKinds.has(g.o.kind)) {
    const form=g.form?.frm;
    if (form) {
      for (const raw of form.split(/\r\n?|\n/)) {
        if (!/^\s*(?:Attribute\s+VB_Name|Object)\s*=/i.test(raw)) lines.push(oneLine(raw));
      }
    } else {
      const cls=/^(?:UserControl|MDIForm|UserDocument|PropertyPage)$/.test(g.o.kind) ? g.o.kind : 'Form';
      lines.push('VERSION 5.00','Begin VB.'+cls+' '+g.name,'End');
    }
  } else if (g.o.kind==='Class') {
    lines.push('VERSION 1.0 CLASS','BEGIN',"  MultiUse = -1  'True",'END');
  }
  lines.push('Attribute VB_Name = "'+quote(g.name)+'"',"' Recovered for static review. Signatures, types and behavior require validation.");
  // VB accepts an Option statement only in front of every declaration.
  if (g.o.index>=0 && s.pcode?.size) lines.push(...optionsOf(s,g.o.index).lines);
  if (g.o.index>=0) lines.push(...eventDeclarations(s,g.o.index).map(oneLine));
  if (g.o.kind==='Module' && g.o.index>=0) {
    const list=s.declaresFor(g.o.index);
    for (const decl of list) lines.push("' Unverified signature: "+oneLine(decl));
    if (list.length && s.pcode?.size) lines.push("' In the calls ByVal marks a value. An argument without it passes an address (ByRef).");
  }
  return lines;
}
export function writeProject(out,t, file, raw, review, cp) {
  const rawText=raw.join('\r\n')+'\r\n', text=review.join('\r\n')+'\r\n';
  const {bytes,losses}=encodeReview(text,cp);
  out.put('raw-utf8/'+file,rawText);
  out.put('review-utf8/'+file,text);
  out.put('vb6-'+cp+'/'+file,bytes);
  for (const n of losses) t.encoding(file,n,cp);
  return losses;
}
export function objectInventory(s,g,t,out,savePictures) {
  const {o,form}=g;
  t.objects(o.index,o.kind,g.file,storedName(o),addr(o.descVA),o.methodCount,o.controls.length,g.funcs.length,
    form?.errors.length || 0,form?.controls.filter(c=>c.partial).length||0);
  for (const v of o.methods || []) t.members(o.index,'method',v.name,v.vtableOffset,addr(v.targetVA),'');
  for (const v of o.accessors || []) t.members(o.index,v.kind,'',v.vtableOffset,'',v.field);
  const pc=new Map();
  for (const f of g.funcs) if (f.ctl && f.event) pc.set(f.ctl+'\0'+f.event,f.va);
  for (const c of o.controls) {
    t.controls(o.index,c.name,c.className,c.libName,c.ctlIndex,+c.isArray,c.fieldOffset,c.events.length);
    for (const e of c.events) {
      const target=e.targetVA||pc.get(c.name+'\0'+e.name);
      t.events(o.index,c.name,+c.isArray,e.slot,e.name,addr(e.stubVA),addr(target));
    }
  }
  let ix=0;
  for (const c of form?.controls||[]) {
    t.layout(o.index,c.name,c.className,c.arrayIndex,c.left,c.top,c.width,c.height,!!c.partial,c.props.length);
    for (const pic of c.pictures) {
      // An opaque resource is never embedded in the report or launched.
      const rel='resources/'+o.index+'-'+(++ix)+'.bin';
      if (savePictures && pic.bytes.length) out.put(rel,pic.bytes);
      t.pictures(o.index,c.name,pic.prop,pic.mime,savePictures&&pic.bytes.length?rel:'',pic.bytes.length,hash(pic.bytes));
    }
  }
}
export function dependencyInventory(s,library,t) {
  for (const d of s.project.declares) t.declarations(addr(d.entryVA),path.win32.basename(d.lib||''),d.func);
  for (const c of s.project.components) {
    const matched=library.libs.filter(l=>c.guid && l.componentIds?.includes(c.guid.toUpperCase())).map(l=>l.name);
    t.components(c.index,c.guid,c.libName,path.win32.basename(c.file||''),matched.join('|'));
  }
  for (const row of library.bindings) t.bindings(...row);
  for (const row of library.renames) t.libraryNames(...row);
}

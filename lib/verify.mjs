import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { engine, encodeReview, charsets } from './engine.mjs';
import { busy, fault, fileProblem, filesIn, hash, json, localPath, need, oneLine, patience, Problem, safePart } from './files.mjs';
import { levelOf } from './flags.mjs';

function check(ok,reason) {need(ok,'VERIFY',reason);}
function parse(text,name) {
  try { return JSON.parse(text); } catch { check(false,name+' is not valid JSON.'); }
}
const some = list => list.slice(0,5).map(oneLine).join(', ')+(list.length>5?' and '+(list.length-5)+' more':'');
// Each seal or check waits a limited time for files that another program holds.
let wait=patience();
const text=file=>wait(()=>fs.readFileSync(file,'utf8'));
function chunks(file,apply) {
  const fd=wait(()=>fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)));
  try {
    const size=fs.fstatSync(fd).size;
    check(size<=1024**3,'Unexpected file size.');
    const buf=Buffer.alloc(128*1024);
    for(let pos=0;pos<size;) {
      const n=wait(()=>fs.readSync(fd,buf,0,Math.min(buf.length,size-pos),pos));
      check(n>0,'Unexpected end of file.');
      apply(buf.subarray(0,n));
      pos+=n;
    }
  } finally {fs.closeSync(fd);}
}
function digest(file, onChunk) {
  const sha=createHash('sha256');
  chunks(file,b=>{sha.update(b);onChunk?.(b);});
  return sha.digest('hex');
}
function writeAll(fd,chunk) {
  let i=0;
  while(i<chunk.length) {
    const n=fs.writeSync(fd,chunk,i,chunk.length-i);
    check(n>0,'Archive write failed.');i+=n;
  }
}
// Recreate the ZIP when checking it, avoiding extraction of an untrusted path.
function archive(dir, files, save) {
  const { Zip, ZipDeflate }=engine();
  const target=path.join(dir,'recovery.zip');
  const fd=save?fs.openSync(target,'wx',0o600):null;
  const sha=createHash('sha256');
  let ended=false;
  try {
    const zip=new Zip((err,bytes,final)=>{
      if (err) throw err;
      if (save) writeAll(fd,bytes);
      sha.update(bytes); ended=final;
    });
    for (const rel of files) {
      const stream=new ZipDeflate(rel,{level:4});
      stream.mtime=new Date(2000,0,1,0,0,0);
      zip.add(stream);
      chunks(path.join(dir,rel),b=>stream.push(b.slice(),false));
      stream.push(new Uint8Array(),true);
    }
    zip.end();
    check(ended,'ZIP finalization failed.');
    return sha.digest('hex');
  } catch (err) {
    ended=false;
    throw err;
  } finally {
    if (fd!==null) {
      fs.closeSync(fd);
      // Half an archive is worse than none.
      if (!ended) try {fs.rmSync(target,{force:true});} catch {}
    }
  }
}

// With the sums of what was written, the list needs no file that another program
// may hold, and the check that follows finds every later change.
export function seal(dir, zip=false, sums) {
  wait=patience();
  if (zip && !sums) {
    const run=path.join(dir,'run.json');
    fs.writeFileSync(run,json({...JSON.parse(text(run)),zip:true}));
  }
  const files=sums?[...sums.keys()].sort():filesIn(dir);
  const list=files.map(rel=>(sums?.get(rel)??digest(path.join(dir,rel)))+'  '+rel+'\n').join('');
  fs.writeFileSync(path.join(dir,'SHA256SUMS'),list,{flag:'wx',mode:0o600});
  if (zip) archive(dir,[...files,'SHA256SUMS'],true);
}

function validateInventory(dir,r,idx) {
  const read=f=>text(path.join(dir,f));
  const unique=new Set();
  check(/^vb6-recovery\/run\/[12]$/.test(r.schema) && /^[a-f0-9]{64}$/.test(r.input) &&
    charsets.includes(r.codepage) && r.executed===false && r.compiled===false &&
    r.originalSourceCompared===false && r.behaviorTested===false,'Invalid run metadata.');
  check(Array.isArray(idx.objects) && Array.isArray(idx.procedures) &&
    idx.procedures.length===r.procedures && idx.procedures.length===r.tables.procedures &&
    idx.objects.length===r.tables.objects && idx.objects.filter(o=>o.index!==-1).length===r.objects,
    'Procedure or object totals do not agree.');
  check(r.tables.paths===(r.actions.BeginTrans||0) && r.tables.transactions===Object.values(r.actions).reduce((a,b)=>a+b,0),
    'Transaction totals do not agree.');
  const sum=key=>idx.procedures.reduce((n,q)=>n+q[key],0);
  check(sum('tx')===r.tables.transactions && sum('blocks')===r.tables.blocks &&
    sum('calls')===r.tables.calls && sum('instructions')===r.instructions &&
    sum('alternatives')===r.tables.alternatives && r.tables.receivers<=r.tables.transactions &&
    idx.procedures.filter(p=>p.issues.includes('decompile-failed')).length===r.failed,
    'Inventory and evidence counts differ.');
  const byFile=new Map(), used=new Set();
  // v0.1.0 wrote 28 views under run/1.
  check(Array.isArray(r.candidatesByRound) && r.candidatesByRound.length===r.tables.rounds &&
    (r.schema.endsWith('/1') ? r.tables.rounds===28 : r.tables.rounds>0) && r.candidatesByRound.every((n,i)=>
    idx.procedures.filter(q=>q.rounds.includes(i+1)).length===n),'Review counts do not agree.');
  check(r.formErrors===idx.objects.reduce((n,o)=>n+o.formErrors,0) &&
    r.tables.issues===Object.values(r.findings).reduce((a,b)=>a+b,0),'Issue or form error totals do not agree.');
  for (const row of idx.procedures) {
    check(/^0x[0-9A-F]{8}$/.test(row.id) && !unique.has(row.id),'Duplicate or invalid procedure address.');
    unique.add(row.id);
    if (!byFile.has(row.file)) byFile.set(row.file,[]);
    byFile.get(row.file).push(row);
  }
  const vbp=read('review-utf8/Project.vbp');
  let losses=0, count=0;
  for (const o of [...idx.objects,{count:0,file:'Project.vbp'}]) {
    const file=o.file;
    check(safePart(file) && !used.has(file.toUpperCase()),'Duplicate or unsafe project file.');
    used.add(file.toUpperCase());
    if (file!=='Project.vbp') {
      check(vbp.includes('='+file+'\r\n')||vbp.includes('; '+file+'\r\n'),'Project entry not found.');
    }
    const review=read('review-utf8/'+file);
    const raw=read('raw-utf8/'+file).split('\r\n');
    const lines=review.split('\r\n');
    const encoded=encodeReview(review,r.codepage);
    check(encoded.bytes.equals(wait(()=>fs.readFileSync(path.join(dir,'vb6-'+r.codepage,file)))),'Legacy encoding does not match UTF-8: '+file);
    losses+=encoded.losses.length;
    const pages=byFile.get(file)||[];
    check(pages.length===o.count,'Procedure count mismatch in '+file);
    let prev=0, prevRaw=0;
    const html=file==='Project.vbp'?'':read('viewer/'+file+'.html');
    let cursor=0;
    for (const row of pages) {
      check(Number.isInteger(row.start) && Number.isInteger(row.end) && Number.isInteger(row.rawStart) && Number.isInteger(row.rawEnd)
        && row.start>prev && row.end>row.start && row.end<lines.length && row.rawStart>prevRaw && row.rawEnd>row.rawStart && row.rawEnd<raw.length,
        'Invalid procedure line range: '+row.id);
      const range=lines.slice(row.start-1,row.end);
      check(lines[row.start-2]==="' "+row.id && raw[row.rawStart-2]==="' "+row.id
        && hash(range.join('\r\n'))===row.hash && hash(raw.slice(row.rawStart-1,row.rawEnd).join('\r\n'))===row.rawHash,
        'Procedure digest or address mismatch: '+row.id);
      cursor=html.indexOf('id="L'+row.start+'"',cursor);
      check(cursor>=0,'Missing viewer line anchor: '+row.id);
      prev=row.end;prevRaw=row.rawEnd;count++;
    }
  }
  check(losses===r.tables.encoding && count===r.procedures,'Project coverage or encoding counts do not agree.');
  // Results made before levels existed count every flag.
  const review=q=>q.issues.some(k=>(r.flagLevels?.[k]??2)>1);
  check(idx.procedures.filter(review).length===r.flagged && (r.noted===undefined ||
    idx.procedures.filter(q=>q.issues.length && !review(q)).length===r.noted) && idx.procedures.reduce((v,q)=>v+q.unknown,0)===r.unknownArguments,
    'Issue totals do not agree.');
}

export function verify(folder,waits) {
  wait=patience(waits);
  try {return checkFolder(folder);}
  catch (err) {
    if (err instanceof Problem) throw err;
    // A file that vanished or a value of the wrong type is a changed result.
    // A locked or unreadable file says nothing about the content.
    const io=fileProblem(err);
    if (io && !['ENOENT','ENOTDIR'].includes(io.code)) {
      const name=busy(err) && err.path ? path.relative(localPath(folder),err.path) : '';
      throw name && !name.startsWith('..') ? new Problem(io.code,io.message+' ('+oneLine(name.replaceAll('\\','/'))+')') : io;
    }
    check(false,'The recovery records do not have the expected form ('+fault(err)+').');
  }
}
function manifest(text) {
  const rows=text.split('\n');
  check(rows.pop()==='','SHA256SUMS is cut off.');
  const list=new Map();
  rows.forEach((row,i)=>{
    const hit=/^([0-9a-f]{64})  (.+)$/.exec(row);
    check(hit && !list.has(hit[2]),'SHA256SUMS line '+(i+1)+' is unreadable or repeated.');
    list.set(hit[2],hit[1]);
  });
  return list;
}
function checkFolder(folder) {
  const dir=localPath(folder);
  try {fs.lstatSync(dir);}
  catch (err) {
    if (err.code==='ENOENT'||err.code==='ENOTDIR') throw new Problem('ENOENT','Recovery folder not found.');
    throw err;
  }
  const empty=[], files=filesIn(dir,empty), zipped=files.includes('recovery.zip');
  const names=files.filter(f=>f!=='SHA256SUMS' && f!=='recovery.zip');
  const read=(rel,max=96*1024**2)=>{
    const file=path.join(dir,rel);
    check(files.includes(rel),'Missing: '+rel);
    check(fs.statSync(file).size<=max,'Too large: '+rel);
    return text(file);
  };
  const listed=manifest(read('SHA256SUMS',16*1024**2));
  const here=new Set(names);
  const missing=[...listed.keys()].filter(f=>!here.has(f)), added=[...names.filter(f=>!listed.has(f)),...empty];
  const changed=[], rowCounts=new Map();
  let total=0;
  for (const rel of names) {
    const file=path.join(dir,rel);
    total+=fs.statSync(file).size;
    check(total<=1024**3,'Oversized recovery tree.');
    const csv=rel.match(/^evidence\/(\w+)\.csv$/);
    let count=-1;
    const sha=digest(file,csv?b=>{for(let j=0;j<b.length;j++)if (b[j]===10) count++;}:null);
    if (csv) rowCounts.set(csv[1],count);
    if (listed.has(rel) && listed.get(rel)!==sha) changed.push(rel);
  }
  const differences=[['Changed',changed],['Missing',missing],['Added',added]].filter(([,list])=>list.length)
    .map(([label,list])=>label+' ('+list.length+'): '+some(list));
  check(!differences.length,'The files differ from SHA256SUMS. '+differences.join('. ')+'.');
  check([...listed.keys()].every((f,i)=>f===names[i]),'SHA256SUMS lists the files in a different order.');
  const r=parse(read('run.json',16*1024**2),'run.json');
  check(r?.tables && typeof r.tables==='object' && r.actions && typeof r.actions==='object','Missing run tables.');
  // Results of earlier versions do not say whether there was one.
  check(zipped || r.zip!==true,'Missing: recovery.zip. This result was made with a ZIP. The other files match SHA256SUMS.');
  for (const [name,count] of rowCounts) check(r.tables[name]===count,'Evidence row count mismatch: '+name);
  check(Object.keys(r.tables).length===rowCounts.size && ['procedures','objects','lines','calls','transactions','paths','issues'].every(k=>rowCounts.has(k)),'Incomplete evidence tables.');
  check(files.includes('index.html')&&files.includes('.gitignore'),'Missing: index.html or .gitignore');
  const idx=parse(read('inventory.json'),'inventory.json');
  check(idx && Array.isArray(idx.objects) && Array.isArray(idx.procedures),'Invalid inventory.');
  validateInventory(dir,r,idx);
  if (zipped) check(archive(dir,[...names,'SHA256SUMS'],false)===digest(path.join(dir,'recovery.zip')),'recovery.zip differs from the verified files.');
  return {ok:true,files:names.length,zip:zipped,report:r,inventory:idx};
}
// Rows of evidence/issues.csv that need review, per procedure. Both sides use
// the levels of this version, so a result that has none can be compared too.
function reviewRows(folder) {
  const counts=new Map();
  const rows=text(path.join(localPath(folder),'evidence','issues.csv')).split('\r\n').slice(1,-1);
  for (const row of rows) {
    const id=row.slice(0,row.indexOf(',')), kind=row.slice(row.lastIndexOf(',')+1);
    if (levelOf(kind)>1) counts.set(id,(counts.get(id)||0)+1);
  }
  return counts;
}
function side(label,folder) {
  try {return verify(folder);}
  catch (err) {throw err instanceof Problem ? new Problem(err.code,'('+label+' folder) '+err.message) : err;}
}
export function compare(a,b) {
  const before=side('First',a), after=side('Second',b);
  check(before.report.input===after.report.input,'Only compare passes over the same input hash.');
  const old=new Map(before.inventory.procedures.map(r=>[r.id,r]));
  const was=reviewRows(a), now=reviewRows(b);
  const flags={up:0,down:0,same:0};
  const changed=[], added=[];
  for (const r of after.inventory.procedures) {
    const prev=old.get(r.id);
    if (!prev) {added.push(r.id);continue;}
    const delta=(now.get(r.id)||0)-(was.get(r.id)||0);
    flags[delta>0?'up':delta<0?'down':'same']++;
    if (prev.hash!==r.hash||prev.issues.join()!==r.issues.join()||prev.file!==r.file)
      changed.push({id:r.id,unknownDelta:r.unknown-prev.unknown,flagsDelta:r.issues.length-prev.issues.length,reviewRowsDelta:delta});
    old.delete(r.id);
  }
  const flagged=v=>v.inventory.procedures.filter(q=>q.issues.some(k=>levelOf(k)>1)).length;
  return {ok:true,versions:[before.report.version,after.report.version],added,removed:[...old.keys()],changed,flags,
    unknownDelta:after.report.unknownArguments-before.report.unknownArguments,
    flaggedDelta:flagged(after)-flagged(before)};
}

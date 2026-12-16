import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { engine, encodeReview, charsets } from './engine.mjs';
import { filesIn, hash, localPath, need, safePart } from './files.mjs';

function check(ok,reason) {need(ok,'VERIFY',reason);}
function parse(text) {
  try { return JSON.parse(text); } catch { check(false,'Invalid JSON document.'); }
}
function chunks(file,apply) {
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try {
    const size=fs.fstatSync(fd).size;
    check(size<=1024**3,'Unexpected file size.');
    const buf=Buffer.alloc(128*1024);
    for(let pos=0;pos<size;) {
      const n=fs.readSync(fd,buf,0,Math.min(buf.length,size-pos),pos);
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
  const fd=save?fs.openSync(path.join(dir,'recovery.zip'),'wx',0o600):null;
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
  } finally {if(fd!==null)fs.closeSync(fd);}
}

export function seal(dir, zip=false) {
  const files=filesIn(dir);
  const list=files.map(rel=>digest(path.join(dir,rel))+'  '+rel+'\n').join('');
  fs.writeFileSync(path.join(dir,'SHA256SUMS'),list,{flag:'wx',mode:0o600});
  if (zip) archive(dir,[...files,'SHA256SUMS'],true);
}

function validateInventory(dir,r,idx) {
  const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
  const unique=new Set();
  check(r.schema==='vb6-recovery/run/1' && /^[a-f0-9]{64}$/.test(r.input) &&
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
  check(r.tables.rounds===28 && r.candidatesByRound?.length===28 && r.candidatesByRound.every((n,i)=>
    idx.procedures.filter(q=>q.rounds.includes(i+1)).length===n),'Review counts do not agree.');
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
    const text=read('review-utf8/'+file);
    const raw=read('raw-utf8/'+file).split('\r\n');
    const lines=text.split('\r\n');
    const encoded=encodeReview(text,r.codepage);
    check(encoded.bytes.equals(fs.readFileSync(path.join(dir,'vb6-'+r.codepage,file))),'Legacy encoding does not match UTF-8.');
    losses+=encoded.losses.length;
    const pages=byFile.get(file)||[];
    check(pages.length===o.count,'Procedure count mismatch within a file.');
    let prev=0, prevRaw=0;
    const html=file==='Project.vbp'?'':read('viewer/'+file+'.html');
    let cursor=0;
    for (const row of pages) {
      check(Number.isInteger(row.start) && Number.isInteger(row.end) && Number.isInteger(row.rawStart) && Number.isInteger(row.rawEnd)
        && row.start>prev && row.end>row.start && row.end<lines.length && row.rawStart>prevRaw && row.rawEnd>row.rawStart && row.rawEnd<raw.length,
        'Invalid procedure line range.');
      const range=lines.slice(row.start-1,row.end);
      check(lines[row.start-2]==="' "+row.id && raw[row.rawStart-2]==="' "+row.id
        && hash(range.join('\r\n'))===row.hash && hash(raw.slice(row.rawStart-1,row.rawEnd).join('\r\n'))===row.rawHash,
        'Procedure digest or address mismatch.');
      cursor=html.indexOf('id="L'+row.start+'"',cursor);
      check(cursor>=0,'Missing viewer line anchor.');
      prev=row.end;prevRaw=row.rawEnd;count++;
    }
  }
  check(losses===r.tables.encoding && count===r.procedures,'Project coverage or encoding counts do not agree.');
  check(idx.procedures.filter(q=>q.issues.length).length===r.flagged && idx.procedures.reduce((v,q)=>v+q.unknown,0)===r.unknownArguments,
    'Issue totals do not agree.');
}

export function verify(folder) {
  try {return checkFolder(folder);}
  catch (err) {
    if (err?.code==='VERIFY' || err?.code==='PATH' || err?.code==='ENGINE') throw err;
    check(false,'Unable to verify the supplied recovery tree.');
  }
}
function checkFolder(folder) {
  const dir=localPath(folder);
  const files=filesIn(dir), zipped=files.includes('recovery.zip');
  const names=files.filter(f=>f!=='SHA256SUMS' && f!=='recovery.zip');
  const read=(rel,max=96*1024**2)=>{
    const file=path.join(dir,rel);
    check(files.includes(rel)&&fs.statSync(file).size<=max,'Missing or oversized manifest.');
    return fs.readFileSync(file,'utf8');
  };
  const entries=read('SHA256SUMS',16*1024**2).split('\n');
  check(entries.pop()==='' && entries.length===names.length,'File list changed.');
  const r=parse(read('run.json',16*1024**2));
  check(r?.tables && typeof r.tables==='object' && r.actions && typeof r.actions==='object','Missing run tables.');
  let total=0;
  const counted=new Set();
  for (let i=0;i<names.length;i++) {
    const rel=names[i], file=path.join(dir,rel);
    total+=fs.statSync(file).size;
    check(total<=1024**3,'Oversized recovery tree.');
    const csv=rel.match(/^evidence\/(\w+)\.csv$/);
    let count=-1;
    const sha=digest(file,csv?b=>{for(let j=0;j<b.length;j++)if (b[j]===10) count++;}:null);
    check(entries[i]===sha+'  '+rel,'Digest mismatch or unexpected file.');
    if (csv) {
      counted.add(csv[1]);
      check(r.tables[csv[1]]===count,'Evidence row count mismatch.');
    }
  }
  check(Object.keys(r.tables).length===counted.size && ['procedures','objects','lines','calls','transactions','paths','issues'].every(k=>counted.has(k)),'Incomplete evidence tables.');
  check(files.includes('index.html')&&files.includes('.gitignore'),'Recovery output incomplete.');
  const idx=parse(read('inventory.json'));
  check(idx && Array.isArray(idx.objects) && Array.isArray(idx.procedures),'Invalid inventory.');
  validateInventory(dir,r,idx);
  if (zipped) check(archive(dir,[...names,'SHA256SUMS'],false)===digest(path.join(dir,'recovery.zip')),'Archive differs from the verified files.');
  return {ok:true,files:names.length,zip:zipped,report:r,inventory:idx};
}
export function compare(a,b) {
  const before=verify(a), after=verify(b);
  check(before.report.input===after.report.input,'Only compare passes over the same input hash.');
  const old=new Map(before.inventory.procedures.map(r=>[r.id,r]));
  const changed=[], added=[];
  for (const r of after.inventory.procedures) {
    const prev=old.get(r.id);
    if (!prev) added.push(r.id);
    else if (prev.hash!==r.hash||prev.issues.join()!==r.issues.join()||prev.file!==r.file)
      changed.push({id:r.id,unknownDelta:r.unknown-prev.unknown,flagsDelta:r.issues.length-prev.issues.length});
    old.delete(r.id);
  }
  return {ok:true,added,removed:[...old.keys()],changed,
    unknownDelta:after.report.unknownArguments-before.report.unknownArguments,
    flaggedDelta:after.report.flagged-before.report.flagged};
}

// Runs the recovery on an image that exists only in memory and reads the result
// back from the folder it wrote.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {after} from 'node:test';
import {checkEngine,hash} from '../../lib/files.mjs';
import {openProject} from '../../lib/engine.mjs';
import {recoverProject} from '../../lib/recover.mjs';
import {seal,verify} from '../../lib/verify.mjs';

export function workspace(prefix) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  after(()=>{
    assert.equal(path.dirname(folder),path.resolve(os.tmpdir()));
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:3});
  });
  return folder;
}

export function csv(text) {
  const rows=[];
  let row=[], cell='', quoted=false;
  const body=text.replace(/^\ufeff/,'');
  for (let i=0;i<body.length;i++) {
    const c=body[i];
    if (quoted) {
      if (c!=='"') cell+=c;
      else if (body[i+1]==='"') {cell+=c;i++;}
      else quoted=false;
    } else if (c==='"') quoted=true;
    else if (c===',') {row.push(cell);cell='';}
    else if (c==='\n') {row.push(cell);rows.push(row);row=[];cell='';}
    else if (c!=='\r') cell+=c;
  }
  const [header,...data]=rows;
  return data.map(r=>Object.fromEntries(header.map((k,i)=>[k,r[i]])));
}

// prepare(session) runs before recovery, for facts the fixture cannot hold in
// bytes (a decoded form) or for a deliberate failure in one procedure.
export function recoverImage(folder,name,bytes,options={},prepare) {
  const dir=path.join(folder,name);
  fs.mkdirSync(dir);
  const opts={system:false,libs:[],libraryDirs:[],resources:true,encoding:'auto',...options};
  const project=openProject(bytes,opts);
  prepare?.(project.s);
  const report=recoverProject(project,{engine:checkEngine(),input:hash(bytes),size:bytes.length},dir,opts);
  seal(dir,false);
  const checked=verify(dir);
  assert.equal(checked.ok,true);
  const read=file=>fs.readFileSync(path.join(dir,file),'utf8');
  const cache=new Map();
  const result={
    dir,report,read,rows:checked.inventory.procedures,
    table(key) {
      if (!cache.has(key)) cache.set(key,csv(read('evidence/'+key+'.csv')));
      return cache.get(key);
    },
    row(name) {
      const hits=result.rows.filter(r=>r.name===name);
      assert.equal(hits.length,1,'One procedure named '+name);
      return hits[0];
    },
    // The lines between the declaration and its End statement, without indent.
    body(name,kind='review') {
      const r=typeof name==='string'?result.row(name):name;
      const [start,end]=kind==='review'?[r.start,r.end]:[r.rawStart,r.rawEnd];
      return read(kind+'-utf8/'+r.file).split('\r\n').slice(start,end-1).map(l=>l.trim()).filter(Boolean);
    },
    line(file,n) {return read('review-utf8/'+file).split('\r\n')[n-1];},
    flags(name) {return result.row(name).issues;},
  };
  return result;
}

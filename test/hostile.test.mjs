import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {example} from '../lib/example.mjs';
import {verify} from '../lib/verify.mjs';
import {pool,run} from './support/cli.mjs';
import {workspace} from './support/run.mjs';
import {conflicting,loose,pcode,repairs} from './support/samples.mjs';

const folder=workspace('vb6-hostile-');

// A small generator with a fixed seed: a failing case comes back on every run.
function random(seed) {
  let a=seed>>>0;
  return n=>{
    a=(a+0x6D2B79F5)>>>0;
    let t=Math.imul(a^(a>>>15),a|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)%n;
  };
}
const seeds=[['native',example('native')],['pcode',example('pcode')],['repairs',repairs().bytes],
  ['calls',pcode({direct:false}).bytes],['conflicting',conflicting().bytes],['loose',loose(6).bytes]].map(([k,b])=>[k,Buffer.from(b)]);

// Each kind of damage on each image. VB6_HOSTILE=5 makes five times as many cases.
const times=Math.max(1,Number(process.env.VB6_HOSTILE)||1);
function cases() {
  const list=[], add=(name,bytes)=>list.push({name,bytes});
  for (const [name,bytes] of seeds) {
    const pick=random(0x5EED+bytes.length);
    // Cut in the headers, at the usual block sizes and anywhere else.
    if (name==='native') for (const n of [0,2,64,512,1024]) add(name+' cut to '+n,bytes.subarray(0,n));
    for (let i=0;i<2*times;i++) { const n=pick(bytes.length);add(name+' cut to '+n,bytes.subarray(0,n)); }
    // Damage only where the image has data, or most flips would hit padding.
    const used=[];
    for (let i=0;i<bytes.length;i++) if (bytes[i]) used.push(i);
    for (let i=0;i<4*times;i++) {
      const copy=Buffer.from(bytes), count=1<<pick(7), marks=[];
      for (let k=0;k<count;k++) { const at=used[pick(used.length)], bit=pick(8);copy[at]^=1<<bit;marks.push(at.toString(16)+'.'+bit); }
      add(name+' with flipped bits '+marks.slice(0,8).join(' '),copy);
    }
    // Whole fields with extreme values: counts, offsets and addresses.
    for (let i=0;i<3*times;i++) {
      const copy=Buffer.from(bytes), at=used[pick(used.length)]&~3, value=[0xFFFFFFFF,0x7FFFFFFF,0x80000000,0,0x00400000,0x10000][pick(6)];
      copy.writeUInt32LE(value,Math.min(at,copy.length-4));
      add(name+' with '+value.toString(16)+' at '+at.toString(16),copy);
    }
  }
  const pick=random(0xBAD);
  for (let i=0;i<4*times;i++) {
    const noise=Buffer.from({length:pick(6000)},()=>pick(256));
    if (i%2 && noise.length>64) { noise.write('MZ',0,'latin1');noise.writeUInt32LE(pick(noise.length),60); }
    add('noise '+i,noise);
  }
  return list;
}

// Codes that say "this input is no good". An unreadable worker or a time limit
// would mean that the input broke the program instead.
const answers=new Set(['FORMAT','NOT_VB','ANALYSIS','LIMIT','INPUT']);
const tally={};
let checked=0;

test('Damaged files end in a documented way and leave nothing behind',async()=>{
  const list=cases(), failures=[];
  assert.ok(list.length>=58*times,'only '+list.length+' cases');
  await pool(list,async({name,bytes},i)=>{
    const home=path.join(folder,'case-'+i), input=path.join(home,'input.bin'), out=path.join(home,'out');
    fs.mkdirSync(home);
    fs.writeFileSync(input,bytes);
    const {status,signal,stdout,stderr}=await run([input,'--no-system-libs','--json','--out',out],{cwd:home,timeout:20000});
    const left=fs.readdirSync(home).filter(n=>n!=='input.bin').sort();
    const complain=why=>failures.push(name+': '+why+'\n'+(stderr||stdout).slice(0,600));
    let answer;
    try { answer=JSON.parse(status===1||status===3?stderr:stdout); } catch { answer=null; }
    const key=status+(answer?.code?' '+answer.code:'');
    (tally[key]??=[]).push(name);
    if (signal || ![0,1,3,4].includes(status)) complain('ended with '+(signal||status));
    else if (!answer) complain('status '+status+' without a readable answer');
    else if (status===0 || status===4) {
      if (left.join()!=='out') complain('left '+left.join(', '));
      else {
        // The program checked its own work. A second look must agree.
        checked++;
        try { verify(out); } catch (err) { complain('does not verify: '+err.message); }
      }
    } else {
      if (left.length) complain('left '+left.join(', '));
      if (!answers.has(answer.code)) complain('code '+answer.code);
    }
    fs.rmSync(home,{recursive:true,force:true,maxRetries:3});
  },Math.min(8,Math.max(2,os.availableParallelism())));
  if (process.env.VB6_TALLY) console.error(Object.entries(tally).map(([k,v])=>k+': '+v.length).join('\n'));
  assert.equal(failures.length,0,failures.length+' of '+list.length+' failed\n'+failures.slice(0,10).join('\n'));
  assert.ok(checked>=12,'only '+checked+' results to verify');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyGap,gapEvidence,tableAddresses} from '../lib/gaps.mjs';
import {addr,hash} from '../lib/files.mjs';

// Bytes that no path of a procedure reaches, at a place of their own.
const base=0x401000, slots={__vbaFreeStr:0x402000,__vbaFreeVar:0x402004,__vbaAryUnlock:0x402008,rtcMsgBox:0x40200c,__vbaStrCat:0x402010,Sleep:0x402014};
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const thunk=0x401800, far=(name,k='15')=>'ff'+k+le(slots[name]), load=(reg,name)=>'8b'+{eax:'05',ecx:'0d',esi:'35',edi:'3d'}[reg]+le(slots[name]);
const free=far('__vbaFreeStr'), other=far('rtcMsgBox'), lea='8d4df8', ret='c3';
function session(hex) {
  const bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  return {size:bytes.length,s:{img:{bytes,offsetOf:a=>a>=base && a<base+bytes.length?a-base:-1},
    an:{iatNames:new Map(Object.entries(slots).map(([k,v])=>[v,k])),thunks:new Map([[thunk,'__vbaFreeStr'],[thunk+8,'rtcMsgBox']])}}};
}
function read(hex,{record,table=new Set(),remaining=100,from=0,to}={}) {
  const {s,size}=session(hex), budget={remaining};
  const r=classifyGap(s,{start:base+from,end:base+(to??size)},table,budget,record);
  return {...r,used:remaining-budget.remaining};
}
const kind=(hex,more)=>read(hex,more).kind;
const near=(at,to)=>'e8'+le(to-(base+at+5));

test('without an error record only releases between loads and pushes are cleanup',()=>{
  for (const [code,why] of [
    [lea+free+ret,'lea'],['8b4df8'+free,'mov from memory'],['ff75f8'+far('__vbaFreeVar'),'push from memory'],['6a02'+far('__vbaAryUnlock')+'83c408','add esp'],
    [free+'eb00','jmp'],[free+'7500','a conditional jump'],[free+'90cc','fill'],[load('esi','__vbaFreeStr')+lea+'ffd6'+lea+'ffd6','a register'],[near(0,thunk),'a thunk']])
    assert.equal(kind(code),'cleanup',why);
  for (const [code,why] of [
    ['894df8'+free,'mov to memory'],['83c008'+free,'add eax'],['8345f808'+free,'add to memory'],['33c0'+free,'xor'],[free+other,'another call'],[free+far('__vbaStrCat'),'another helper'],
    [free+far('Sleep'),'a function that is no part of the runtime'],[free+near(6,thunk+8),'a thunk of another call'],[free+'ff5008','a call through an object'],
    [load('eax','__vbaFreeStr')+'ffd0ffd0','a register that the first call overwrites']])
    assert.equal(kind(code),'runtime-free',why);
  assert.equal(kind(lea+ret),'linear-candidate','no call at all');
});

test('a range is named after what it holds',()=>{
  assert.equal(kind(other+ret),'linear-candidate');
  assert.equal(kind('7500'+other),'branch-fragment');
  assert.equal(kind('eb00'+other),'branch-fragment');
  assert.equal(kind('eb00'+other+free),'runtime-free');
  for (const fill of ['00','90','cc','0090cc']) assert.equal(kind(fill),'fill-pattern',fill);
  assert.equal(kind('9091'),'linear-candidate');
  // A read that does not end where the range ends, or reads into a table.
  for (const cut of ['8d4d','90ff15'+le(slots.__vbaFreeStr).slice(0,6)]) assert.equal(kind(cut),'partial',cut);
  assert.equal(kind(lea+free,{table:new Set([base+2])}),'partial');
});

test('a register keeps a helper until something else is written to it',()=>{
  const names=hex=>read(hex).decoded.filter(r=>r[3]==='call').map(r=>r[4]);
  const esi=load('esi','__vbaFreeStr'), call='ffd6';
  assert.deepEqual(names(esi+call+call),['__vbaFreeStr','__vbaFreeStr'],'esi outlives a call');
  assert.deepEqual(names(esi+load('edi','rtcMsgBox')+'ffd7'+call),['rtcMsgBox','__vbaFreeStr']);
  for (const keeps of ['56','3bf0','85f6','8bc6']) assert.deepEqual(names(esi+keeps+call),['__vbaFreeStr'],keeps);
  for (const loses of ['8bf0','5e','33f6','8d75f8','8b75f8','83c604','be01000000',load('esi','Sleep')]) assert.deepEqual(names(esi+loses+call),[''],loses);
  assert.deepEqual(names(load('eax','__vbaFreeStr')+'ffd0ffd0'),['__vbaFreeStr','']);
  assert.deepEqual(names(load('ecx','__vbaFreeStr')+free+'ffd1'),['__vbaFreeStr','']);
});

test('with an error record the range has to begin at one of its addresses',()=>{
  const at=(o={})=>({record:{exit:0,locals:0,temps:0,handlers:[],resume:[],...o}});
  const add='83c008', own='ff5008';
  for (const place of ['exit','locals','temps']) {
    assert.equal(kind(add+free,at({[place]:base})),'cleanup',place);
    assert.equal(kind('90cc'+add+free,at({[place]:base+2})),'cleanup',place+' after fill');
    assert.equal(kind(add+free,at({[place]:base+3})),'runtime-free',place+' too late');
  }
  assert.equal(kind(add+free,at()),'runtime-free','no address at all');
  assert.equal(kind(add+ret,at({exit:base})),'linear-candidate','no call');
  assert.equal(kind(add+free+other,at({exit:base})),'runtime-free','another call');
  // The procedure gives back its own object behind the exit address only.
  assert.equal(kind(free+own,at({exit:base})),'cleanup');
  assert.equal(kind(own,at({exit:base})),'cleanup');
  assert.equal(kind(free+own,at({locals:base})),'runtime-free');
  assert.equal(kind(free+own+free,at({locals:base,exit:base+9})),'runtime-free');
  for (const no of ['ff5004','ff500c','ff1408','ff540808',far('Sleep')]) assert.equal(kind(free+no,at({exit:base})),'runtime-free',no);
  // After the end of one part the next one needs an address again. A conditional jump ends nothing.
  for (const end of [ret,'c20400','eb00']) {
    const next=6+end.length/2;
    assert.equal(kind(free+end+add+free,at({exit:base})),'runtime-free',end);
    assert.equal(kind(free+end+add+free,at({exit:base,temps:base+next})),'cleanup',end);
    assert.equal(kind(free+end+'9090',at({exit:base})),'cleanup',end+' fill');
  }
  assert.equal(kind(free+'7500'+add+free,at({exit:base})),'cleanup');
  // A handler or a statement is source code, unless the record also names it as cleanup.
  for (const code of [{handlers:[{target:base+6}]},{resume:[base+6]}]) {
    assert.equal(kind(free+free,at({exit:base,...code})),'runtime-free');
    assert.equal(kind(free+free,at({exit:base,locals:base+6,...code})),'cleanup');
  }
});

test('the size, the place and the hash of a range are those of its bytes',()=>{
  const hex='90'+lea+free+ret, bytes=Buffer.from(hex,'hex'), r=read(hex,{from:1});
  assert.deepEqual([r.offset,r.size,r.sha256,r.covered,r.tableBytes,r.used],[1,10,hash(bytes.subarray(1)),10,0,3]);
  assert.deepEqual(r.decoded,[[addr(base+1),1,3,'lea',''],[addr(base+4),4,6,'call','__vbaFreeStr'],[addr(base+10),10,1,'ret','']]);
  for (const gap of [{from:-1},{to:12},{to:0}]) assert.deepEqual([kind(hex,gap),read(hex,gap).offset,read(hex,gap).sha256],['unavailable','',''],JSON.stringify(gap));
  // An image whose sections do not lie side by side in the file.
  const {s}=session(hex);
  s.img.offsetOf=a=>a-base+(a>base+4?1:0);
  assert.equal(classifyGap(s,{start:base,end:base+8},new Set(),{remaining:9}).kind,'unavailable');
});

test('the bytes of a jump table are counted and never decoded',()=>{
  const table=new Set([0,1,2,3].map(n=>base+n));
  assert.deepEqual(['00000000','deadbeef'].map(t=>kind(t+'9090',{table})),['table-and-fill','table-and-fill']);
  const r=read('ffffffff'+lea+free,{table});
  assert.deepEqual([r.kind,r.tableBytes,r.covered,r.decoded.length],['runtime-free',4,9,2],'never cleanup');
  assert.deepEqual([...tableAddresses([{map:0x500,index:3,pointer:0x600},{index:9,pointer:0x700}])].sort((a,b)=>a-b),
    [0x503,0x600,0x601,0x602,0x603,0x700,0x701,0x702,0x703]);
});

test('a long range and an empty budget end the reading',()=>{
  const nops=n=>'40'+'90'.repeat(n-1);
  assert.equal(kind(nops(65536),{remaining:70000}),'linear-candidate');
  const long=read(nops(65537),{remaining:70000});
  assert.deepEqual([long.kind,long.size,long.used,long.sha256.length],['limit',65537,0,64]);
  const code='404040';
  assert.deepEqual([kind(code,{remaining:3}),kind(code,{remaining:2}),kind(code,{remaining:0})],['linear-candidate','limit','limit']);
  assert.deepEqual([read(code,{remaining:2}).covered,read(code,{remaining:2}).used],[2,2]);
});

test('each range is written down and counted once',()=>{
  const hex=lea+free+other+'9090'+'00000000'+'40', {s}=session(hex), rows=[], more=[];
  const t={gaps:(...r)=>rows.push(r),gapInstructions:(...r)=>more.push(r)};
  const range=(a,b)=>({start:base+a,end:base+b});
  const flow={switches:[{index:0,pointer:base+17}],gaps:[range(0,9),range(9,15),range(15,17),range(15,21),range(21,22)]};
  assert.deepEqual(gapEvidence('p',s,flow,t,{remaining:9}),{unmapped:2,cleanup:1});
  assert.deepEqual(rows.map(r=>[r[0],r[1],r[2],r[3],r[4],r[6],r[7],r[8],r[9]]),[
    ['p',addr(base),addr(base+9),0,9,'cleanup',9,0,2],['p',addr(base+9),addr(base+15),9,6,'linear-candidate',6,0,1],
    ['p',addr(base+15),addr(base+17),15,2,'fill-pattern',0,0,0],['p',addr(base+15),addr(base+21),15,6,'table-and-fill',0,4,0],
    ['p',addr(base+21),addr(base+22),21,1,'linear-candidate',1,0,1]]);
  assert.deepEqual(more.map(r=>r.slice(0,3)),[['p',addr(base),addr(base)],['p',addr(base),addr(base+3)],['p',addr(base+9),addr(base+9)],['p',addr(base+21),addr(base+21)]]);
  // The error record of the procedure decides, too.
  assert.deepEqual(gapEvidence('p',s,{switches:[],gaps:[range(0,9)],unwind:{exit:base+3,locals:0,temps:0,handlers:[],resume:[]}},t,{remaining:9}),{unmapped:1,cleanup:0});
});

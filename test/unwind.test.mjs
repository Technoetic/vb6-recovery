import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from '../lib/example.mjs';
import {openProject} from '../lib/engine.mjs';
import {addr,hash} from '../lib/files.mjs';
import {handlerProof,inspect} from '../lib/flow.mjs';
import {restore} from '../lib/review.mjs';
import {gapEvidence} from '../lib/gaps.mjs';
import {declareTemporaries} from '../lib/native-module.mjs';
import {unwindRecord,pushedNumber,lineNumbers} from '../lib/unwind.mjs';

// A small assembler for the parser fixture: strings are labels, functions
// are resolved once every label has an address.
const base=0x400980, tables=0x401000;
const imports={onError:0x401300,resume:0x401304,exit:0x401308,freeStr:0x40130c,msgBox:0x401310,erl:0x401314};
const names={onError:'__vbaOnError',resume:'__vbaResume',exit:'__vbaExitProc',freeStr:'__vbaFreeStr',msgBox:'__vbaError',erl:'rtcGetErl'};
const le=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24&255];
const call=name=>[0xff,0x15,...le(imports[name])];
const push=n=>[0x6a,n&255];
const statement=n=>[0xc7,0x45,0xfc,...le(n)];
const error=n=>[0x68,...le(n),...call('msgBox')];
const jmp=to=>({size:5,emit:(va,label)=>[0xe9,...le(label(to)-va-5)]});
const prologue=slot=>[0x55,0x8b,0xec,0xc7,0x45,256-slot,...le(tables)];
const leave=[...call('exit'),0x8b,0xe5,0x5d,0xc3];

function build(code,record) {
  const labels=new Map();
  let va=base;
  for (const part of code) {
    if (typeof part==='string') labels.set(part,va);
    else va+=part.size??part.length;
  }
  const end=va, label=name=>{assert.ok(labels.has(name),name);return labels.get(name);};
  const data=example('native');
  va=base;
  for (const part of code) if (typeof part!=='string') {
    const bytes=part.emit?part.emit(va,label):part;
    Buffer.from(bytes).copy(data,va-0x400000);
    va+=bytes.length;
  }
  assert.ok(end<tables);
  data.writeUInt32LE(end,0x300+0x10);
  record?.(label,(at,n)=>data.writeUInt32LE(n>>>0,tables-0x400000+at),(at,n)=>data.writeUInt16LE(n,tables-0x400000+at));
  const {s}=openProject(data);
  for (const [k,at] of Object.entries(imports)) s.an.iatNames.set(at,names[k]);
  const f=s.an.funcs[0], doc=s.decompile(f.va), flow=inspect(s,f);
  return {s,f,doc,flow,label,record:unwindRecord(s.img,f,flow)};
}
function review(p) {
  p.flow.handlers=handlerProof(p.s,p.f,p.doc,p.flow);
  const r=restore(p.doc.lines,p.flow), out=[];
  r.body.forEach((l,id)=>{for (const n of r.inserts.get(id)||[]) out.push(n+':'); if (l.text) out.push(l.text);});
  for (const n of r.inserts.get(r.body.length)||[]) out.push(n+':');
  return {...r,out,flags:r.issues.map(([,k])=>k).sort()};
}
const header=(u32,u16,flags,slot,{exit=0,locals=0,temps=0,handlers=0,resume=0,lines=0}={})=>{
  u16(0,flags);u16(2,slot);
  [exit,locals,temps,handlers,resume,lines].forEach((v,k)=>{if (v || k<5) u32(4+4*k,v);});
};
const handlerTable=(u32,at,...targets)=>{u32(at,targets.length);targets.forEach((v,k)=>{u32(at+4+8*k,k+1);u32(at+8+8*k,v);});};

// Two handlers stored in the opposite order of their numbers.
const two=[prologue(0x10),push(1),call('onError'),error(10),push(2),call('onError'),error(20),jmp('out'),
  'second',error(2),jmp('out'),'first',error(1),'out',leave];
const twoRecord=(label,u32,u16)=>{
  header(u32,u16,0x10,0x10,{handlers:tables+0x18});
  handlerTable(u32,0x18,label('first'),label('second'));
};
const name=va=>'Label_'+va.toString(16).toUpperCase();

test('each On Error line gets the handler that the table gives for its number',()=>{
  const p=build(two,twoRecord);
  assert.equal(p.record.reason,'');
  assert.deepEqual(p.record.record.handlers,[{number:1,target:p.label('first')},{number:2,target:p.label('second')}]);
  const r=review(p), first=name(p.label('first')), second=name(p.label('second'));
  assert.deepEqual(r.out.filter(l=>/^On Error/.test(l)),['On Error GoTo '+first,'On Error GoTo '+second]);
  assert.equal(r.out[r.out.indexOf(first+':')+1],'Error 1');
  assert.equal(r.out[r.out.indexOf(second+':')+1],'Error 2');
  assert.ok(!r.out.some(l=>/ErrorHandler/.test(l)));
  assert.deepEqual(r.flags,[]);
  assert.deepEqual(p.flow.handlers.rows.map(q=>[q[3],q[5]]),[[1,first],[2,second]]);
  assert.ok(p.flow.handlers.rows.every(q=>/^(?:reuse|insert)$/.test(q[6])));
  assert.deepEqual(r.branches.map(q=>q.at(-1)),['handler-table','handler-table']);
});

test('a line added or rewritten after the printing does not hide the place of a handler',()=>{
  const plain=review(build(two,twoRecord)).out;
  const p=build(two,twoRecord), line=p.doc.lines.find(l=>l.text==='Error 10');
  Object.assign(line,{printed:line.text,text:'Error tmp1'});
  // Without the labels their places have to come from a second printing.
  p.doc.lines=p.doc.lines.filter(l=>l.kind!=='label');
  declareTemporaries(p.doc);
  const r=review(p);
  assert.match(r.out[0],/^Dim tmp1 As Variant/);
  assert.deepEqual(r.out.filter(l=>!/tmp1/.test(l)),plain.filter(l=>l!=='Error 10'));
  assert.deepEqual(p.flow.handlers.rows.map(q=>q[6]),['insert','insert']);
  assert.deepEqual(r.flags,[]);
});

test('a label that the engine only guessed takes the name of its address',()=>{
  const p=build(two,twoRecord), first=name(p.label('first'));
  // The engine writes ErrorHandler when it did not accept the record itself.
  p.doc.lines=p.doc.lines.map(l=>l.text===first+':'?{...l,text:'ErrorHandler:'}:l);
  const r=review(p);
  assert.ok(r.out.includes('On Error GoTo '+first) && r.out.includes(first+':'));
  assert.ok(!r.out.some(l=>/ErrorHandler/.test(l)));
  assert.deepEqual(r.flags,[]);
  assert.deepEqual(r.changes.map(q=>q[1]).sort(),['handler-label','handler-table','handler-table']);
});

test('On Error GoTo 0 stays what it is',()=>{
  const p=build([prologue(0x10),push(1),call('onError'),error(1),push(0),call('onError'),error(2),leave,'handler',error(3),leave],(label,u32,u16)=>{
    header(u32,u16,0x10,0x10,{handlers:tables+0x18});
    handlerTable(u32,0x18,label('handler'));
  });
  const r=review(p);
  assert.equal(r.out[r.out.indexOf('Error 2')-1],'On Error GoTo 0');
  assert.deepEqual(r.flags,[]);
});

test('without a valid table the engine name stays and both lines are flagged',()=>{
  const none=review(build(two));
  assert.ok(none.out.includes('On Error GoTo ErrorHandler'));
  assert.ok(none.flags.includes('error-handler'));
  for (const [what,change] of [
    ['handler-table',u32=>u32(0x18,0)],
    ['handler-table',u32=>u32(0x24,1)],
    // The numbers are 1 and 3, although there are two.
    ['handler-table',u32=>u32(0x24,3)],
    ['outside-procedure',u32=>u32(0x20,base-4)],
    ['not-an-instruction',(u32,label)=>u32(0x20,label('first')+1)],
    ['field-conflict',u32=>u32(4,base)],
    ['unknown-flags',(u32,label,u16)=>u16(0,0x110)],
    ['no-record',(u32,label,u16)=>u16(2,0x14)],
  ]) {
    const p=build(two,(label,u32,u16)=>{twoRecord(label,u32,u16);change(u32,label,u16);});
    assert.equal(p.record.record,null);
    assert.equal(p.record.reason,what);
    const r=review(p);
    // Both On Error lines, and the label when the engine guessed one.
    const guess=r.out.includes('ErrorHandler:')?1:0;
    assert.equal(r.flags.filter(k=>k==='error-handler').length,2+guess,what);
    assert.equal(r.out.filter(l=>l==='On Error GoTo ErrorHandler').length,2);
    assert.deepEqual(p.flow.handlers.rows.map(q=>q.at(-1)),[what,what]);
  }
});

test('two records in one prologue prove nothing',()=>{
  // The second one lies at the slot that goes with line numbers.
  const other=tables+0x80, code=[prologue(0x10),[0xc7,0x45,256-0x14,...le(other)],...two.slice(1)];
  const p=build(code,(label,u32,u16)=>{twoRecord(label,u32,u16);u16(0x80,0x10);u16(0x82,0x14);});
  assert.deepEqual([p.record.record,p.record.reason],[null,'ambiguous-record']);
  assert.ok(review(p).flags.includes('error-handler'));
});

test('a record lists every statement that Resume can return to',()=>{
  const p=build([prologue(0x10),push(1),call('onError'),'one',error(1),'two',error(2),leave,'handler',error(3),push(-1),call('resume'),leave],(label,u32,u16)=>{
    header(u32,u16,0x30,0x10,{handlers:tables+0x18,resume:tables+0x40});
    handlerTable(u32,0x18,label('handler'));
    [3,label('one'),label('two'),label('handler'),0].forEach((v,k)=>u32(0x40+4*k,v));
  });
  assert.equal(p.record.reason,'');
  assert.deepEqual(p.record.record.resume,['one','two','handler'].map(p.label));
});

test('a damaged list of statements or line numbers makes the whole record unproven',()=>{
  // Three statements, a zero behind the last one, and a number for each of them.
  const read=change=>build([prologue(0x14),push(1),call('onError'),'one',error(1),'two',error(2),leave,'handler',error(3),leave],(label,u32,u16)=>{
    header(u32,u16,0x70,0x14,{handlers:tables+0x20,resume:tables+0x40,lines:tables+0x60});
    handlerTable(u32,0x20,label('handler'));
    [3,label('one'),label('two'),label('handler'),0].forEach((v,k)=>u32(0x40+4*k,v));
    [3,0,10,20,30].forEach((n,k)=>u16(0x60+2*k,n));
    change?.(u32,u16);
  }).record;
  assert.deepEqual([read().reason,read().record.lines],['',[0,10,20,30]]);
  for (const [reason,change] of [
    ['resume-table',u32=>u32(0x50,base)],
    ['resume-table',u32=>u32(0x40,2)],
    ['line-table',(u32,u16)=>u16(0x60,2)],
    ['line-table',(u32,u16)=>u16(0x60,4)],
  ]) assert.deepEqual([read(change).record,read(change).reason],[null,reason]);
});

test('a number outside the table is flagged and a register is followed to one constant',()=>{
  const p=build([prologue(0x10),push(3),call('onError'),error(9),'out',leave,'first',error(1),leave],(label,u32,u16)=>{
    header(u32,u16,0x10,0x10,{handlers:tables+0x18});
    handlerTable(u32,0x18,label('first'));
  });
  const r=review(p);
  assert.ok(r.flags.includes('error-handler'));
  assert.equal(p.flow.handlers.sites.values().next().value.reason,'number-not-in-table');
  assert.equal(p.flow.handlers.rows[0].at(-1),'not-used');
  const at=insns=>({blocks:[{start:1,succ:[],insns}],byVA:new Map(insns.map(i=>[i.va,1])),gaps:[]});
  const reg=r=>({t:'r',r,sz:4}), i=(va,mn,...ops)=>({va,mn,ops,len:1});
  const go=i(9,'call',{t:'m',disp:1});
  assert.equal(pushedNumber(at([i(1,'mov',reg('esi'),{t:'i',v:2}),i(2,'call',{t:'j',v:5}),i(3,'push',reg('esi')),go]),9),2);
  assert.equal(pushedNumber(at([i(1,'mov',reg('eax'),{t:'i',v:2}),i(2,'call',{t:'j',v:5}),i(3,'push',reg('eax')),go]),9),null);
  assert.equal(pushedNumber(at([i(1,'or',reg('edi'),{t:'i',v:0xffffffff}),i(3,'push',reg('edi')),go]),9),-1);
  assert.equal(pushedNumber(at([i(1,'push',{t:'i',v:2}),i(2,'call',{t:'j',v:5}),go]),9),null);
  assert.equal(pushedNumber(at([i(1,'xor',reg('esi'),reg('esi')),i(3,'push',reg('esi')),go]),9),0);
});

test('Resume follows the number of its call: again, next, or the code after it',()=>{
  const p=build([prologue(0x10),push(1),call('onError'),error(1),jmp('back'),
    'handler',error(2),push(0),call('resume'),'back',error(3),leave],(label,u32,u16)=>{
    header(u32,u16,0x10,0x10,{handlers:tables+0x18});
    handlerTable(u32,0x18,label('handler'));
  });
  const r=review(p), back=name(p.label('back'));
  assert.ok(r.out.includes('Resume '+back));
  assert.equal(r.out[r.out.indexOf(back+':')+1],'Error 3');
  assert.ok(r.out.includes('On Error GoTo ErrorHandler') && r.out.includes('ErrorHandler:'));
  // The engine may repeat the shared tail after Resume, where nothing runs.
  const at=r.body.findIndex(l=>l.text==='Resume '+back), extra=r.body[at+1]?.text;
  assert.deepEqual(r.issues,extra?[[at+1,'error-handler']]:[]);
  for (const [n,text] of [[-2,'Resume'],[-1,'Resume Next']]) {
    const q=build([prologue(0x10),push(1),call('onError'),error(1),leave,'handler',error(2),push(n),call('resume'),leave],
      (label,u32,u16)=>{header(u32,u16,0x10,0x10,{handlers:tables+0x18});handlerTable(u32,0x18,label('handler'));});
    const v=review(q);
    assert.ok(v.out.includes(text));
    assert.deepEqual(v.flags,[]);
  }
});

test('a handler without statements is a label at the end of the procedure',()=>{
  const p=build([prologue(0x10),push(1),call('onError'),error(1),'out',leave],(label,u32,u16)=>{
    header(u32,u16,0x10,0x10,{handlers:tables+0x18});
    handlerTable(u32,0x18,label('out'));
  });
  const r=review(p);
  assert.equal(r.out.at(-1),name(p.label('out'))+':');
  assert.ok(r.out.includes('On Error GoTo '+name(p.label('out'))));
  assert.deepEqual(r.flags,[]);
});

test('a target without a proven place in the body stays flagged',()=>{
  const p=build(two,twoRecord);
  p.doc.lines=p.doc.lines.filter(l=>l.kind!=='label').map(l=>l.text==='Error 10'?{...l,text:'Error 11'}:l);
  const r=review(p);
  assert.deepEqual(r.flags,['branch-target','branch-target','error-handler','error-handler']);
  assert.deepEqual(p.flow.handlers.rows.map(q=>q.at(-1)),['unconfirmed-body','unconfirmed-body']);
  // The same when the body goes on after the point where the second printing ends.
  const q=build(two,twoRecord);
  q.doc.lines=[...q.doc.lines.filter(l=>l.kind!=='label'),{text:'Error 3',va:q.label('out'),indent:1}];
  assert.ok(review(q).flags.includes('error-handler'));
  assert.deepEqual(q.flow.handlers.rows.map(w=>w.at(-1)),['unconfirmed-body','unconfirmed-body']);
});

test('line numbers are printed when one statement can own them',()=>{
  const code=[prologue(0x14),statement(1),statement(2),push(1),call('onError'),statement(3),error(7),leave,
    'handler',statement(4),error(8),leave];
  const p=build(code,(label,u32,u16)=>{
    header(u32,u16,0x50,0x14,{handlers:tables+0x20,lines:tables+0x60});
    handlerTable(u32,0x20,label('handler'));
    [4,0,0,10,20,30].forEach((n,k)=>u16(0x60+2*k,n));
  });
  const r=review(p);
  assert.equal(r.out[r.out.indexOf('10:')+1],'On Error GoTo ErrorHandler');
  assert.equal(r.out[r.out.indexOf('20:')+1],'Error 7');
  // 30 may belong to the Exit before the handler.
  assert.ok(!r.out.includes('30:'));
  assert.deepEqual(p.flow.unplaced,[30]);
  assert.equal(r.missingNumbers,1);
  assert.deepEqual(r.branches.filter(q=>q[2]==='line-number').map(q=>q.slice(3)),[[10,'line-table'],[20,'line-table'],[30,'not-placed']]);
});

test('a number is left out when the statement before it has no line of its own',()=>{
  const flow={targets:new Set(),calls:new Map(),numbers:new Map([[10,1],[20,2],[30,3]]),statements:[5,10,20,30]};
  const run=(...vas)=>restore(vas.map(va=>({va,text:'x = '+va})),flow).inserts;
  assert.deepEqual([...run(12,21,33)],[[0,['1']],[1,['2']],[2,['3']]]);
  assert.deepEqual([...run(12,33)],[[0,['1']]]);
  assert.deepEqual([...run(12,21,12,33)],[[1,['2']],[3,['3']]]);
});

test('the number of an Exit goes on its line, with a flag',()=>{
  const store=(va,n)=>({va,len:7,mn:'mov',ops:[{t:'m',base:'ebp',disp:-4},{t:'i',v:n}]});
  const code={blocks:[{insns:[store(1,1),store(8,2),{va:15,len:2,mn:'jmp',ops:[{t:'j',v:30}]},store(17,3)]}]};
  const got=lineNumbers({slot:0x14,resume:[],lines:[0,0,10,30]},code);
  assert.deepEqual([[...got.numbers],got.unplaced,[...got.exits]],[[[8,10]],[30],[[15,{number:30,next:17}]]]);
  const review=(lines,edits)=>{
    const r=restore(lines,{targets:new Set(),calls:new Map(),...got},edits);
    return [[...r.inserts],r.missingNumbers,r.issues];
  }, run=(...lines)=>review(lines);
  const first={va:12,text:'x = 1'}, exit={va:15,text:'Exit Sub'}, label={va:17,text:'Handler:',kind:'label'}, after={va:24,text:'x = 2'};
  assert.deepEqual(run(first,exit,label,after),[[[0,['10']],[1,['30']]],0,[[1,'unproven-line']]]);
  // no line for that jump, or two of them: the number has no place
  assert.deepEqual(run(first,label,after),[[[0,['10']]],1,[]]);
  assert.deepEqual(run(first,exit,exit,label,after),[[[0,['10']]],1,[]]);
  // the line after the Exit is older code, or somebody replaced the Exit
  assert.deepEqual(run(first,exit,{va:13,text:'x = 2'}),[[[0,['10']]],1,[]]);
  assert.deepEqual(review([first,exit,label,after],new Map([[2,{text:'x = 5',before:hash('Exit Sub'),va:addr(15)}]])),[[[0,['10']]],1,[[1,'recovered-edit']]]);
});

test('with a resume table a number needs its label and its code at one address',()=>{
  const flow={blocks:[]};
  const got=lineNumbers({slot:0x14,resume:[1,5,5,9,9,12],lines:[0,0,100,100,110,110,120]},flow);
  assert.deepEqual([...got.numbers],[[5,100],[9,110]]);
  assert.deepEqual(got.unplaced,[120]);
});

test('a statement number stored at two places has no address of its own',()=>{
  const store=(va,n)=>({va,len:7,mn:'mov',ops:[{t:'m',base:'ebp',disp:-4},{t:'i',v:n}]});
  const numbers=(...insns)=>lineNumbers({slot:0x14,resume:[],lines:[0,10,20]},{blocks:[{insns:[{va:4,len:1,mn:'nop',ops:[]},...insns]}]});
  assert.deepEqual([...numbers(store(5,1),store(12,2)).numbers],[[5,10],[12,20]]);
  const twice=numbers(store(5,1),store(12,2),store(19,2));
  assert.deepEqual([[...twice.numbers],twice.unplaced],[[[5,10]],[20]]);
});

test('ranges that only release values are cleanup, with or without a record',()=>{
  const code=extra=>[prologue(4),error(1),leave,'locals',[0x8d,0x4d,0xe8],call('freeStr'),...extra,[0xc3]];
  const count=p=>{
    const kinds=[];
    p.flow.handlers=handlerProof(p.s,p.f,p.doc,p.flow);
    p.flow.gaps=[{start:p.label('locals'),end:p.f.end}];
    const n=gapEvidence('0x0',p.s,p.flow,{gaps:(...r)=>kinds.push(r[6]),gapInstructions(){}},{remaining:1000});
    return [n.unmapped,n.cleanup,...kinds];
  };
  assert.deepEqual(count(build(code([]))),[0,1,'cleanup']);
  assert.deepEqual(count(build(code([error(5)]))),[1,0,'runtime-free']);
  assert.deepEqual(count(build(code([[0xc7,0x45,0xf0,1,0,0,0]]))),[1,0,'runtime-free']);
  const record=(label,u32,u16)=>header(u32,u16,2,4,{locals:label('locals')});
  const tail=[[0xc7,0x45,0xf0,1,0,0,0]];
  assert.deepEqual(count(build(code(tail),record)),[0,1,'cleanup']);
  assert.deepEqual(count(build(code([[0xc3],error(5)]),record)),[1,0,'runtime-free']);
  assert.deepEqual(count(build(code([[0xc3],[0x8d,0x4d,0xe8],call('freeStr')]),record)),[1,0,'runtime-free']);
  // An error handler inside the range is code of the source, whatever it calls.
  const guarded=(label,u32,u16)=>{header(u32,u16,0x12,4,{locals:label('locals'),handlers:tables+0x18});handlerTable(u32,0x18,label('handler'));};
  assert.deepEqual(count(build(code(['handler',[0x8d,0x4d,0xe8],call('freeStr')]),guarded)),[1,0,'runtime-free']);
});

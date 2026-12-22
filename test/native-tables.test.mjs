// Jump tables, the end of each block and the object behind a virtual call, one
// condition at a time. All addresses lie in a small image that is only a table.
import test from 'node:test';
import assert from 'node:assert/strict';
import {lostBranches,nativeGraph,receiverAt,switchCases} from '../lib/native-flow.mjs';

const r=name=>({t:'r',r:name,sz:4}), imm=v=>({t:'i',v}), j=v=>({t:'j',v});
const mem=(base,disp=0,sz=4,idx)=>({t:'m',base,disp,sz,idx,sc:idx?4:undefined});
const i=(va,mn,...ops)=>({va,mn,ops,len:1}), block=(start,insns,...succ)=>({start,insns,succ});
const data={characteristics:0x80000000}, code={characteristics:0x20000000};
const words={300:10,304:12,308:14,312:10};
const image=(more={})=>({isMapped:n=>n>=200 && n<340,offsetOf:n=>n-100,u8:n=>({200:1,201:0,202:1})[n]||0,u32:n=>words[n]||0,
  sectionOf:n=>n>=400 && n<500?data:n>=600 && n<700?code:undefined,...more});
const img=image(), starts=new Set([1,3,10,12,14]);

// cmp eax,2; ja 14; jmp [300+4*eax], with every part exchangeable.
function cases({table=mem(null,300,4,'eax'),mn='jmp',before=[],pre=[],cmp=[r('eax'),imm(2)],compare='cmp',guard='ja',to=14,next=3,succ=[],at=img,known=starts,parents,gap=0}={}) {
  const p=block(1,[...pre,i(1,compare,...cmp),i(2,guard,j(to))],to,next);
  const list=[...before,i(3+before.length,mn,table)].map(q=>({...q,va:q.va+gap}));
  return switchCases(at,known,block(3,list,...succ),parents?parents(p):[p]);
}
test('a jump table gives one row for each value up to the bound',()=>{
  const rows=cases();
  assert.deepEqual(rows,[[0,10],[1,12],[2,14]].map(([index,target])=>({jump:3,compare:1,guard:2,fallback:14,index,map:null,slot:index,pointer:300+4*index,target})));
  assert.deepEqual(cases({cmp:[r('eax'),imm(0)]}).map(q=>q.target),[10],'the value 0 alone');
  assert.deepEqual(cases({cmp:[r('eax'),imm(3)]}).map(q=>q.target),[10,12,14,10]);
  // The bound can lie in a register that was loaded just before.
  assert.deepEqual(cases({pre:[i(0,'mov',r('ecx'),imm(1))],cmp:[r('eax'),r('ecx')]}).map(q=>q.target),[10,12]);
});
test('a jump table is not read when one part does not fit',()=>{
  for (const [what,parts] of Object.entries({
    'the block goes on somewhere already':{succ:[10]},
    'it is a call':{mn:'call'},
    'the table has a base register':{table:mem('ebx',300,4,'eax')},
    'the table has no index':{table:mem(null,300,4)},
    'the entries have two bytes':{table:{...mem(null,300,4,'eax'),sc:2}},
    'the table has no address':{table:{...mem(null,300,4,'eax'),disp:undefined}},
    'nothing leads to the jump':{parents:()=>[]},
    'two blocks lead to the jump':{parents:p=>[p,p]},
    'the test has one way only':{parents:p=>[{...p,succ:[14]}]},
    'the test is signed':{guard:'jg'},
    'the test is one less':{guard:'jae'},
    'no comparison':{compare:'test'},
    'code between the comparison and the test':{parents:p=>[{...p,insns:[p.insns[0],{...p.insns[1],va:2.5}]}]},
    'code between the test and the jump':{gap:4},
    'too much code before the jump':{before:[i(3,'nop'),i(4,'nop'),i(5,'nop')]},
    'the test leads back to the jump':{to:3,next:14},
    'the test leads out of the procedure':{to:99},
    'the test leads to no successor':{parents:p=>[{...p,succ:[10,3]}]},
    'the bound is negative':{cmp:[r('eax'),imm(-1)]},
    'the bound is no number':{cmp:[r('eax'),mem('ebp',-8)]},
    'the bound comes from memory':{pre:[i(0,'mov',r('ecx'),mem('ebp',-8))],cmp:[r('eax'),r('ecx')]},
    'the bound is loaded into another register':{pre:[i(0,'mov',r('edx'),imm(1))],cmp:[r('eax'),r('ecx')]},
    'the bound is computed':{pre:[i(0,'add',r('ecx'),imm(1))],cmp:[r('eax'),r('ecx')]},
    'code between the bound and the comparison':{pre:[i(-3,'mov',r('ecx'),imm(1))],cmp:[r('eax'),r('ecx')]},
    'another register is compared':{cmp:[r('ecx'),imm(2)]},
    'one entry leads nowhere':{known:new Set([1,3,10,14])},
    'the table ends too early':{at:image({isMapped:n=>n>=200 && n<311})},
    'an entry lies in two pieces of the file':{at:image({offsetOf:n=>n<310?n-100:n})},
  })) assert.deepEqual(cases(parts),[],what);
  // The largest bound is 1023.
  const wide=image({isMapped:()=>true,u32:()=>10});
  assert.deepEqual([1023,1024].map(n=>cases({at:wide,cmp:[r('eax'),imm(n)]}).length),[1024,0]);
});
test('a byte table between the value and the jump table is read, and nothing that only looks like it',()=>{
  const through=(more={},src=mem('eax',200,1),dst='cl',clear=[r('ecx'),r('ecx')])=>
    cases({before:[i(3,'xor',...clear),i(4,'mov',r(dst),src)],table:mem(null,300,4,'ecx'),...more});
  assert.deepEqual(through().map(q=>[q.index,q.map,q.slot,q.pointer,q.target]),[[0,200,1,304,12],[1,200,0,300,10],[2,200,1,304,12]]);
  for (const [what,rows] of Object.entries({
    'four bytes are read':through({},mem('eax',200,4)),
    'no table address':through({},mem('eax',0,1)),
    'the table address stands alone':through({},mem(undefined,200,1)),
    'two registers':through({},mem('eax',200,1,'edx')),
    'the value was compared in another register':through({},mem('ebx',200,1)),
    'the register is read after it was cleared':through({},mem('ecx',200,1)),
    'another byte is written':through({},mem('eax',200,1),'dl'),
    'the upper byte is written':through({},mem('eax',200,1),'ch'),
    'another register is cleared':through({},mem('eax',200,1),'cl',[r('edx'),r('edx')]),
    'the register is not cleared':through({},mem('eax',200,1),'cl',[r('ecx'),r('edx')]),
    'the byte table ends too early':through({at:image({isMapped:n=>n>=202 && n<340})}),
    'a byte is larger than the last case':through({at:image({u8:()=>3})}),
  })) assert.deepEqual(rows,[],what);
});
test('the value may be copied, lowered and loaded again on the way to the table',()=>{
  const local=mem('ebp',-32), load=(va,to,from=local)=>i(va,'mov',r(to),from);
  const both=(pre,before,index='eax',cmp='eax')=>cases({pre,before,cmp:[r(cmp),imm(2)],table:mem(null,300,4,index)}).length;
  assert.equal(both([],[load(3,'ecx',r('eax'))],'ecx'),3,'copied');
  assert.equal(both([load(0,'eax')],[load(3,'ecx')],'ecx'),3,'loaded again');
  assert.equal(both([load(-1,'eax'),i(0,'dec',r('eax'))],[load(3,'ecx'),i(4,'dec',r('ecx'))],'ecx'),3,'lowered twice in the same way');
  assert.equal(both([load(0,'edx'),i(0.5,'lea',r('eax'),mem('edx',-2))],[load(3,'ecx'),i(4,'lea',r('eax'),mem('ecx',-2))]),3,'lowered by an address');
  assert.equal(both([load(0,'edx'),i(0.5,'lea',r('eax'),mem('edx',-2))],[load(3,'ecx'),i(4,'lea',r('eax'),mem('ecx',2))]),0,'raised instead');
  assert.equal(both([load(0,'eax')],[load(3,'ecx',mem('ebp',-36))],'ecx'),0,'another variable');
  assert.equal(both([load(0,'eax')],[load(3,'ecx',mem('ebp',-32,2))],'ecx'),0,'only half of it');
  assert.equal(both([load(0,'eax')],[load(3,'ecx',mem('esi',-32))],'ecx'),0,'not a local variable');
  assert.equal(both([],[i(3,'dec',r('eax'))]),0,'lowered after the comparison');
  assert.equal(both([],[i(3,'add',r('eax'),imm(0))]),0,'an instruction that is not followed');
  assert.equal(both([load(-1,'eax'),i(0,'shl',r('eax'),imm(1))],[load(3,'ecx')],'ecx'),0,'computed before the comparison');
  assert.equal(both([load(0,'ebp',r('eax'))],[],'ebp','ebp'),0,'the frame register');
  assert.equal(both([i(0,'lea',r('eax'),mem('edx',0,4,'ecx'))],[i(3,'lea',r('ebx'),mem('edx',0,4,'ecx'))],'ebx'),0,'a sum of two registers');
});

test('the last instruction of a block says how the block ends',()=>{
  const ends={0xc2:'return',0xc3:'local-return',0x90:'padding',0xe9:'external',0xeb:'external',0xcc:'trap',0xf4:'unresolved',0x74:'unresolved'};
  for (const [opcode,tail] of Object.entries(ends)) {
    const b=block(1,[i(1,'x')]);
    nativeGraph(image({u8:()=>+opcode}),[b]);
    assert.equal(b.tail,tail,opcode);
  }
  // FF is a call or a jump over a pointer. Behind such a call the block ends without a return.
  const last=mn=>{const b=block(1,[i(1,mn,mem(null,500))]);nativeGraph(image({u8:()=>0xff}),[b]);return b.tail;};
  assert.deepEqual([last('call'),last('jmp')],['end-call','unresolved']);
  const open=block(1,[i(1,'jmp',j(3))],3), none=block(5,[]);
  nativeGraph(image({u8:()=>0xc3}),[open,none]);
  assert.deepEqual([open.tail,none.tail],[undefined,undefined]);
});
test('a jump over a table links the block to every case once, and the test block to it',()=>{
  const table=block(3,[i(3,'jmp',mem(null,300,4,'eax'))]), test=block(1,[i(1,'cmp',r('eax'),imm(3)),i(2,'ja',j(14))],14,3);
  const targets=[10,12,14].map(k=>block(k,[i(k,'ret')])), all=[test,table,...targets];
  const {switches,parents}=nativeGraph(image({u8:()=>0xc3}),all);
  assert.deepEqual([switches.length,table.succ,table.tail],[4,[10,12,14],'switch']);
  assert.deepEqual([...parents].map(([id,list])=>[id,list.map(b=>b.start)]).sort((a,b)=>a[0]-b[0]),[[3,[1]],[10,[3]],[12,[3]],[14,[1,3]]]);
});
test('GoSub is a pushed address of the second way and a jump to the first',()=>{
  const tail=(insns,...succ)=>{const b=block(1,insns,...succ);nativeGraph(img,[b]);return b.tail;};
  const push=i(1,'push',imm(14)), jump=i(2,'jmp',j(10));
  assert.equal(tail([push,jump],10,14),'gosub');
  assert.equal(tail([push,jump],14,10),undefined,'the ways exchanged');
  assert.equal(tail([i(1,'push',imm(12)),jump],10,14),undefined,'another address pushed');
  assert.equal(tail([i(1,'push',r('eax')),jump],10,14),undefined,'a register pushed');
  assert.equal(tail([i(1,'mov',imm(14)),jump],10,14),undefined,'nothing pushed');
  assert.equal(tail([push,{...jump,va:3}],10,14),undefined,'code in between');
  assert.equal(tail([push,i(2,'je',j(10))],10,14),undefined,'a jump on a condition');
  assert.equal(tail([jump],10,14),undefined,'the jump alone');
});
test('a jump over a table that could not be read is a lost branch, any other open end is not',()=>{
  const lost=(b,...text)=>lostBranches({blocks:[b],switches:[]},text);
  const jump=(...ops)=>({...block(1,[i(7,'jmp',...ops)]),tail:'unresolved'});
  assert.deepEqual(lost(jump(mem(null,300,4,'eax'))),[7]);
  assert.deepEqual(lost(jump(mem(null,300))),[],'a jump over a pointer');
  assert.deepEqual(lost(jump(r('eax'))),[],'a jump to a register');
  assert.deepEqual(lost({...jump(mem(null,300,4,'eax')),tail:'switch'}),[],'known by its rows');
  assert.deepEqual(lost({...block(1,[i(7,'call',mem(null,300,4,'eax'))]),tail:'unresolved'}),[],'a call');
  assert.deepEqual(lostBranches({isPCode:true,blocks:[jump(mem(null,300,4,'eax'))],switches:[{jump:3}]},[]),[]);
  // Two tables and one Select Case: one of them is missing, and nobody can say which.
  const two={blocks:[],switches:[{jump:3},{jump:3},{jump:9}]};
  assert.deepEqual(lostBranches(two,['Select Case a']),[3,9]);
  assert.deepEqual(lostBranches(two,['Select Case a','On b GoTo One']),[]);
  // A bare return is no subroutine of the source.
  const sub=(...insns)=>[{...block(1,[i(2,'push',imm(14)),i(3,'jmp',j(8))],8,14),tail:'gosub'},block(8,insns),block(14,[i(14,'ret')])];
  assert.deepEqual(lostBranches({blocks:sub(i(8,'ret')),switches:[]},[]),[]);
  assert.deepEqual(lostBranches({blocks:sub(i(8,'nop'),i(9,'ret')),switches:[]},[]),[3]);
});

// mov esi,[400]; mov edx,[esi]; push esi; call [edx+68]
const load=(va,to,from)=>i(va,'mov',r(to),from), cell=mem(null,400);
const right=[load(1,'esi',cell),load(2,'edx',mem('esi')),i(3,'push',r('esi')),i(4,'call',mem('edx',68))];
const at=(insns,parents=[],pic=img)=>receiverAt(pic,block(1,insns),insns.at(-1).va,parents);
const swap=(n,...more)=>right.toSpliced(n,1,...more);
test('the object of a call is known by the one place it was read from',()=>{
  assert.deepEqual(at(right),{storage:400,mode:'direct',loads:[1],vtable:2,push:3});
  // Comparing changes no register.
  for (const mn of ['test','cmp','nop']) assert.equal(at(right.toSpliced(2,0,i(2.5,mn,r('esi'),r('esi'))))?.storage,400,mn);
  assert.equal(at([load(1,'esi',cell),i(1.5,'mov',mem('ebp',-20),r('esi')),load(1.6,'eax',mem('ebp',-20)),load(2,'edx',mem('eax')),i(3,'push',r('eax')),i(4,'call',mem('edx',68))])?.storage,400,'over a local variable');
  for (const [what,insns] of Object.entries({
    'the call goes to a register':swap(3,i(4,'call',r('edx'))),
    'the call has an index':swap(3,i(4,'call',mem('edx',68,4,'eax'))),
    'the call goes over an import':swap(3,i(4,'call',mem(undefined,68))),
    'it is a jump':swap(3,i(4,'jmp',mem('edx',68))),
    'nothing is pushed':swap(2,i(3,'nop')),
    'the variable is pushed directly':swap(2,i(3,'push',cell)),
    'a number is pushed':swap(2,i(3,'push',imm(400))),
    'the table was not read from the object':swap(1,load(2,'edx',mem('esi',4))),
    'the table is the object':swap(1,load(2,'edx',r('esi'))),
    'an address is taken, not a value':swap(0,i(1,'lea',r('esi'),cell)),
    'two bytes are read':swap(0,load(1,'esi',mem(null,400,2))),
    'the object is read again from the same place':swap(2,load(2.5,'ecx',cell),i(3,'push',r('ecx'))),
    'the object comes from another place':swap(2,load(2.5,'ecx',mem(null,404)),i(3,'push',r('ecx'))),
    'the register is written by something not followed':right.toSpliced(1,0,i(1.5,'add',r('esi'),imm(4))),
    'a call lies between':right.toSpliced(3,0,i(3.5,'call',mem(null,500))),
    'something is stored behind a pointer':right.toSpliced(3,0,i(3.5,'mov',mem('ecx',4),r('eax'))),
    'the place is no variable':swap(0,load(1,'esi',mem(null,600))),
    'the place is in no section':swap(0,load(1,'esi',mem(null,800))),
    'the place is not on a word':swap(0,load(1,'esi',mem(null,402))),
    'the place has an index':swap(0,load(1,'esi',mem(null,400,4,'eax'))),
    'the load is too far away':right.toSpliced(3,0,...Array.from({length:21},(_,k)=>i(3+k/50,'nop'))),
  })) assert.equal(at(insns),undefined,what);
  assert.equal(receiverAt(img,block(1,right),9,[]),undefined,'no such address');
  // The last four bytes must lie in the same section.
  assert.equal(at(right,[],image({sectionOf:n=>n===403?{characteristics:0x80000000}:data})),undefined);
});
test('a pointer to the variable must be the same on every way into the block',()=>{
  const body=[load(5,'eax',mem('ebp',-40)),load(6,'ecx',mem('eax')),load(7,'edx',mem('ecx')),i(8,'push',r('ecx')),i(9,'call',mem('edx',72))];
  const way=(...insns)=>block(0,insns), store=(va,v,more)=>i(va,'mov',{...mem('ebp',-40),...more},imm(v));
  const read=(...ways)=>at(body,ways);
  assert.deepEqual(read(way(store(3,400)),way(store(1,400))),{storage:400,mode:'indirect',loads:[1,3],vtable:7,push:8});
  assert.equal(read(way(store(1,404),store(2,400),i(3,'mov',mem('ebp',-44),imm(404)))).storage,400,'the last store counts');
  assert.equal(at(body.toSpliced(3,1,i(8,'push',r('eax'))),[way(store(1,400))]),undefined,'the pointer is pushed, not the object');
  for (const [what,ways] of Object.entries({
    'no way in':[],
    'nine ways in':Array(9).fill(way(store(1,400))),
    'one way stores nothing':[way(store(1,400)),way()],
    'one way stores another address':[way(store(1,400)),way(store(1,404))],
    'a call after the store':[way(store(1,400),i(2,'call',mem(null,500)))],
    'two bytes are stored':[way(store(1,400,{sz:2}))],
    'a register is stored':[way(i(1,'mov',mem('ebp',-40),r('eax')))],
    'the variable is changed, not set':[way(store(1,400),i(2,'add',mem('ebp',-40),imm(4)))],
    'the address is no variable':[way(store(1,600))],
    'the store is too far away':[way(store(1,400),...Array.from({length:10},(_,k)=>i(2+k,'nop')))],
  })) assert.equal(read(...ways),undefined,what);
  assert.equal(read(...Array(8).fill(way(store(1,400)))).loads.length,8);
});

// How a transaction can end, which calls a procedure makes, and which text
// names a transaction. The flow graphs are written by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import {addr} from '../lib/files.mjs';
import {directCalls,linkReceivers,offsetProof,pathRows,receiverTypes,sqlTransactions,transactionType,transactions} from '../lib/flow.mjs';

const op=(va,mn='nop',...ops)=>({va,mn,ops,len:1}), block=(start,insns,...succ)=>({start,insns,succ});
const event=(va,action,receiver='cn',more)=>({va,action,receiver,line:va,...more});
const begin=event(1,'BeginTrans');
function rows(blocks,events,calls=[]) {
  const list=events.map(e=>({...e}));
  return pathRows({blocks,byVA:new Map(blocks.flatMap(b=>b.insns.map(q=>[q.va,b.start]))),calls:new Map(calls)},list);
}
const outcomes=(blocks,events,calls)=>rows(blocks,events,calls)[0].outcomes;
const ret=va=>block(va,[op(va,'ret')]);

test('each way from BeginTrans ends in one of the known ways',()=>{
  const next=block(1,[op(1)],2), at=(b,...events)=>outcomes([next,b],[begin,...events]);
  assert.deepEqual(at(block(2,[op(2)]),event(2,'CommitTrans')),['commit']);
  for (const verb of ['Rollback','RollbackTrans']) assert.deepEqual(at(block(2,[op(2)]),event(2,verb)),['rollback'],verb);
  assert.deepEqual(at(block(2,[op(2)]),event(2,'BeginTrans')),['another-begin']);
  for (const mn of ['ret','retn','retf','RET','ExitProc','ExitProcHresult']) assert.deepEqual(at(block(2,[op(2,mn)])),['exit-without-end'],mn);
  for (const mn of ['jmp','call','retry']) assert.deepEqual(at(block(2,[op(2,mn)])),['unresolved-exit'],mn);
  assert.deepEqual(at(block(2,[])),['unresolved-exit']);
  assert.deepEqual(outcomes([next],[begin]),['unknown-target']);
  // Without a place of its own or a receiver nothing can be followed.
  assert.deepEqual(outcomes([ret(2)],[begin]),['unmapped']);
  assert.deepEqual(outcomes([block(1,[op(1)])],[event(1,'BeginTrans','')]),['unmapped']);
  assert.deepEqual(outcomes([block(1,[op(1)])],[event(1,'BeginTrans','cn',{type:'Connection'})],[[1,72]]),['unmapped']);
});

test('a row tells the ends, the number of states and one shortest route to each end',()=>{
  // 1 -> 2 or 3; 2 -> 4; 3 commits; 4 rolls back or, after 5, returns.
  const blocks=[block(1,[op(1)],2,3),block(2,[op(2)],4),block(3,[op(3)]),block(4,[op(4)],5,6),block(5,[op(5)]),ret(6)];
  const [row]=rows(blocks,[begin,event(3,'CommitTrans'),event(5,'Rollback')]);
  assert.deepEqual([row.outcomes,row.ends,row.visited],[['commit','exit-without-end','rollback'],[addr(3),addr(5)],6]);
  assert.deepEqual(row.witnesses,[{kind:'CommitTrans',at:3,route:[1,3]},{kind:'Rollback',at:5,route:[1,2,4,5]},{kind:'return',at:6,route:[1,2,4,6]}]);
  const tail=rows([block(1,[op(1)],2),{...block(2,[op(2,'jmp')]),tail:'external'}],[begin])[0];
  assert.deepEqual([tail.outcomes,tail.witnesses],[['unresolved-exit'],[{kind:'external',at:2,route:[1,2]}]]);
  assert.deepEqual(rows([block(1,[op(1)],2),block(2,[op(2,'jmp')])],[begin])[0].witnesses,[{kind:'unresolved',at:2,route:[1,2]}]);
});

test('in the block of BeginTrans only what comes after it counts, and what is before it after a loop',()=>{
  const line=(n,action,more)=>event(1,action,'cn',{line:n,...more});
  const same=block(1,[op(1),op(2),op(3)]);
  assert.deepEqual(outcomes([same],[event(2,'BeginTrans'),event(1,'CommitTrans')]),['unresolved-exit']);
  assert.deepEqual(outcomes([same],[event(2,'BeginTrans'),event(3,'CommitTrans')]),['commit']);
  // Two statements at one address are told apart by their lines.
  assert.deepEqual(outcomes([same],[line(5,'BeginTrans'),line(4,'CommitTrans')]),['unresolved-exit']);
  assert.deepEqual(outcomes([same],[line(5,'BeginTrans'),line(6,'CommitTrans')]),['commit']);
  const loop=block(1,[op(1),op(2)],1);
  assert.deepEqual(outcomes([loop],[event(2,'BeginTrans'),event(1,'CommitTrans')]),['commit']);
  const again=rows([loop],[begin])[0];
  assert.deepEqual([again.outcomes,again.witnesses],[['another-begin'],[{kind:'repeat',at:1,route:[1,1]}]]);
  // The first of two calls in one block decides, whatever their order in the list.
  assert.deepEqual(outcomes([block(1,[op(1)],2),block(2,[op(2),op(3)])],[begin,event(3,'CommitTrans'),event(2,'Rollback')]),['rollback']);
});

test('a loop is possible only where the way comes back',()=>{
  const flag=(...blocks)=>outcomes(blocks,[begin]);
  assert.deepEqual(flag(block(1,[op(1)],2,3),block(2,[op(2)],4),block(3,[op(3)],4),ret(4)),['exit-without-end'],'two ways meet');
  assert.deepEqual(flag(block(1,[op(1)],2),block(2,[op(2)],3,4),block(3,[op(3)],2),ret(4)),['exit-without-end','possible-cycle']);
  assert.deepEqual(flag(block(1,[op(1)],2),block(2,[op(2)],2)),['possible-cycle']);
  assert.deepEqual(outcomes([block(1,[op(1)],2),block(2,[op(2)],1)],[begin]),['another-begin'],'back over BeginTrans');
});

test('another object says nothing, an unknown one makes the result uncertain',()=>{
  const at=(first,second)=>outcomes([block(1,[op(1)],2),ret(2)],[{...begin,...first},event(2,'CommitTrans','cn',second)]);
  assert.deepEqual(at({},{receiver:'CN'}),['commit'],'letter case');
  assert.deepEqual(at({},{receiver:'other'}),['exit-without-end']);
  assert.deepEqual(at({},{receiver:''}),['exit-without-end','uncertain-receiver']);
  assert.deepEqual(at({storage:400},{storage:400,receiver:'other'}),['commit'],'one storage place, two names');
  assert.deepEqual(at({storage:400},{storage:404}),['exit-without-end'],'one name, two storage places');
  assert.deepEqual(at({storage:400},{storage:400,receiver:''}),['commit']);
  assert.deepEqual(at({storage:400},{}),['commit','uncertain-receiver']);
  assert.deepEqual(at({},{storage:400}),['commit','uncertain-receiver']);
  assert.deepEqual(at({storage:400},{receiver:'other'}),['exit-without-end','uncertain-receiver']);
  assert.deepEqual(at({storage:400,receiver:''},{}),['exit-without-end','uncertain-receiver']);
  const wrong=outcomes([block(1,[op(1)],2),ret(2)],[begin,event(2,'CommitTrans','cn',{type:'Connection'})],[[2,76]]);
  assert.deepEqual(wrong,['exit-without-end','uncertain-receiver']);
});

test('a GoSub goes to its lines and back, sixteen deep at most',()=>{
  const sub=(start,to,back)=>({...block(start,[op(start,'jmp')],to,back),tail:'gosub'}), back=va=>({...ret(va),tail:'local-return'});
  const both=rows([sub(1,5,2),ret(2),back(5)],[begin])[0];
  assert.deepEqual(both.witnesses,[{kind:'return',at:2,route:[1,5,2]}]);
  // The lines are entered from two places, and each return goes to its own.
  const twice=rows([sub(1,5,2),sub(2,5,3),ret(3),back(5)],[begin])[0];
  assert.deepEqual([twice.outcomes,twice.witnesses[0].route],[['exit-without-end'],[1,5,2,5,3]]);
  // A return without a GoSub leaves the procedure.
  assert.deepEqual(rows([block(1,[op(1)],5),back(5)],[begin])[0].witnesses,[{kind:'local-return',at:5,route:[1,5]}]);
  const chain=n=>rows([...Array.from({length:n},(_,k)=>sub(k+1,k+2,100+k)),back(n+1),...Array.from({length:n},(_,k)=>k?back(100+k):ret(100))],[begin])[0];
  assert.deepEqual(chain(16).outcomes,['exit-without-end']);
  const deep=chain(17);
  assert.deepEqual([deep.outcomes,deep.witnesses],[['limit'],[{kind:'limit',at:17,route:Array.from({length:17},(_,k)=>k+1)}]]);
});

test('calls are listed by place, with the kind of what they reach',()=>{
  const funcs=new Map([[10,{}],[20,{}]]), call=(from,func,kind='call')=>({from,func,kind});
  const an={funcByVA:funcs,declareStubs:new Map([[30,{}]]),iatNames:new Map([[40,'x']]),
    xrefs:new Map([[50,[call(11,10)]],[20,[call(15,10),call(11,10),call(12,99),call(13,10,'jump')]],[30,[call(12,10)]],[40,[call(14,10),call(21,20)]]])};
  assert.deepEqual([...directCalls({an})],[
    [10,[{at:11,to:20,type:'procedure'},{at:11,to:50,type:'other'},{at:12,to:30,type:'declare'},{at:14,to:40,type:'import'},{at:15,to:20,type:'procedure'}]],
    [20,[{at:21,to:40,type:'import'}]]]);
});

test('a declared type decides which table applies, and two declarations of one name decide nothing',()=>{
  for (const [name,type] of [['Connection','Connection'],['ADODB.Connection','Connection'],['_Connection','Connection'],['connection15','Connection'],['ADODB._Connection','Connection'],
    ['Workspace','Workspace'],['DAO.Workspace','Workspace'],['dao.dbengine','DBEngine'],['Database','Database'],
    ['DAO.Connection',undefined],['ADODB.Workspace',undefined],['ADODB.Database',undefined],['rdoConnection',undefined],['Recordset',undefined],['Lib.Connection',undefined],['',undefined],[undefined,undefined]])
    assert.equal(transactionType(name),type,name);
  const types=(...lines)=>Object.fromEntries(receiverTypes(lines.map(text=>({text}))));
  assert.deepEqual(types('Dim cn As ADODB.Connection'),{CN:'Connection'});
  assert.deepEqual(types('  Static ws As New DAO.Workspace, db As Database'),{WS:'Workspace',DB:'Database'});
  assert.deepEqual(types('Private a As Connection','Public b As Long'),{A:'Connection',B:''});
  assert.deepEqual(types('Dim a As Connection','Dim A As Database'),{A:''});
  assert.deepEqual(types('Dim a As Connection','Dim a As ADODB.Connection'),{A:'Connection'});
  assert.deepEqual(types('x = a As Connection','Set a = b'),{});
});

test('the object in front of the verb is the receiver, and only a verb behind a dot counts',()=>{
  const read=(code,types)=>transactions(code,types).map(h=>[h.receiver,h.action,h.type]);
  assert.deepEqual(read('cn.BeginTrans'),[['cn','BeginTrans',undefined]]);
  assert.deepEqual(read('Me.cn.committrans',new Map([['ME.CN','Connection']])),[['Me.cn','CommitTrans','Connection']]);
  assert.deepEqual(read('a.BeginTrans: b(2).RollbackTrans'),[['a','BeginTrans',undefined],['b(2)','RollbackTrans',undefined]]);
  assert.deepEqual(read('DBEngine.Workspaces(0).Rollback'),[['DBEngine.Workspaces(0)','Rollback','Workspace']]);
  assert.deepEqual(read('DBEngine.BeginTrans'),[['DBEngine','BeginTrans','DBEngine']]);
  assert.deepEqual(read('Workspaces(i).BeginTrans'),[['','BeginTrans',undefined]]);
  assert.deepEqual(read('MyDBEngine.BeginTrans'),[['MyDBEngine','BeginTrans',undefined]]);
  assert.deepEqual([read('BeginTrans'),read('x.BeginTransfer'),read('x.Commit')],[[],[],[]]);
});

test('the slot of a call proves the verb, contradicts it or says nothing',()=>{
  const proof=(action,slot,type)=>offsetProof({action,type},slot);
  assert.deepEqual([proof('BeginTrans'),proof('BeginTrans',undefined,'Connection')],['name-only','name-only']);
  assert.deepEqual([proof('BeginTrans',68,'Connection'),proof('BeginTrans',72,'Connection'),proof('Rollback',76,'Connection')],['name-and-offset','offset-conflict','offset-conflict']);
  assert.deepEqual([68,72,100,112,76].map(n=>proof('BeginTrans',n)),[...Array(4).fill('name-and-offset'),'type-unknown']);
});

test('transactions in SQL text need a statement that sends it',()=>{
  const read=(text,code='cn.Execute        ',index=11)=>sqlTransactions(code,[{index,text}]).map(h=>h.action);
  for (const [text,...actions] of [['BEGIN TRAN','sql-begin'],['begin transaction','sql-begin'],['COMMIT','sql-commit'],['x; COMMIT','sql-commit'],['COMMIT WORK','sql-commit'],['x COMMIT TRAN','sql-commit'],
    ['ROLLBACK','sql-rollback'],['x;rollback','sql-rollback'],['x ROLLBACK TRANSACTION','sql-rollback'],['SAVE TRAN a','sql-save'],['save transaction a','sql-save'],['BEGIN TRAN x COMMIT TRAN','sql-begin','sql-commit'],
    ['BEGIN'],['x COMMIT'],['x ROLLBACK'],['SAVE'],['BEGIN TRANSFER'],['SELECT 1']]) assert.deepEqual(read(text),actions,text);
  assert.deepEqual(sqlTransactions('Me.cn.Execute    ',[{index:14,text:'COMMIT'}]),[{receiver:'Me.cn',action:'sql-commit',proof:'text-only'}]);
  assert.deepEqual([read('COMMIT','rs.Open     '),read('COMMIT','cm.CommandText = ',17)],[['sql-commit'],['sql-commit']]);
  assert.deepEqual([read('COMMIT','x = '),read('COMMIT','cm.CommandText'),read('COMMIT','         .Execute',0)],[[],[],[]]);
});

test('the storage of an object is taken only from a call whose slot fits its name',()=>{
  const r=name=>({t:'r',r:name,sz:4}), mem=(base,disp=0)=>({t:'m',base,disp,sz:4});
  const insns=[op(1,'mov',r('esi'),mem(undefined,400)),op(2,'mov',r('edx'),mem('esi')),op(3,'push',r('esi')),op(4,'call',mem('edx',68))];
  const img={sectionOf:()=>insns.own??={characteristics:0x80000000}}, blocks=[block(1,insns)];
  const link=(more={},flow={})=>{
    const e={...event(4,'BeginTrans'),...more};
    return [linkReceivers(img,{blocks,byVA:new Map(insns.map(q=>[q.va,1])),calls:new Map([[4,68]]),parents:new Map(),...flow},[e]),e.storage];
  };
  assert.deepEqual(link(),[[{va:4,storage:400,mode:'direct',loads:[1],vtable:2,push:3}],400]);
  assert.deepEqual(link({action:'CommitTrans'}),[[],undefined],'another slot');
  assert.deepEqual(link({type:'Workspace'}),[[],undefined],'another type');
  assert.deepEqual(link({},{isPCode:true}),[[],undefined]);
  assert.deepEqual(link({},{byVA:new Map()}),[[],undefined]);
  assert.deepEqual(link({},{calls:new Map()}),[[],undefined]);
  assert.deepEqual(link({va:3},{calls:new Map([[3,68]])}),[[],undefined],'no call at this place');
});

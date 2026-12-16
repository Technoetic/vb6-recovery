import test from 'node:test';
import assert from 'node:assert/strict';
import {addr,hash,names,pretty,csvCell,oneLine,safePart,localPath} from '../lib/files.mjs';
import {masked,findings,restore,editsFor,memberEvidence} from '../lib/review.mjs';
import {transactions,pathRows,handlerDescriptor} from '../lib/flow.mjs';
import {assignRounds,rounds} from '../lib/rounds.mjs';

test('names, CSV and HTML cannot turn a decoded identifier into an active field',()=>{
  const take=names();
  assert.deepEqual(['../Tx','CON','con','LPT1','14','한글','a','A'].map(n=>take(n)),
    ['___Tx','_CON','_con_2','_LPT1','_14','한글','a','A_2']);
  for (const s of ['CON.a','PRN','COM2','LPT¹','aux .txt','..','d.jpg:sec','a/b','a\\b','a ']) assert.equal(safePart(s),false);
  assert.throws(()=>localPath('\\\\invalid\\share\\item'),{code:'PATH'});
  assert.equal(safePart('문서.frm'),true);
  assert.equal(csvCell('  =A1'),"'  =A1");
  assert.equal(csvCell('@TEST'),"'@TEST");
  assert.equal(csvCell(-5),'-5');
  assert.equal(csvCell('a,b"'),'"a,b"""');
  assert.equal(oneLine('a\n\u202eb\u0000'), 'a  b ');
  assert.equal(pretty('</script>"'), '&lt;/script&gt;&quot;');
});

test('exclude escaped strings, dates, Rem, and comments without shifting offsets',()=>{
  const s='v = "a ""?"" db.BeginTrans" : db.CommitTrans : Rem db.RollbackTrans ?';
  const code=masked(s);
  assert.equal(code.length,s.length);
  assert.equal(code.indexOf('db.Commit'),s.indexOf('db.Commit'));
  assert.deepEqual(transactions(code),[{action:'CommitTrans',receiver:'db'}]);
  assert.deepEqual(findings(code),{found:[],holes:0});
  assert.equal(findings(masked('foo(?, "?", ?) \'.RollbackTrans ?')).holes,2);
  assert.equal(masked('dt = #1/12/2004#').trim(),'dt =');
  assert.equal(masked('Remember = 5'),'Remember = 5');
  assert.ok(findings('x = eax + __vbaThing(Me.DispID_4, ?)').found.includes('engine-helper'));
  assert.equal(findings('?, ?, ?').holes,3);
  assert.equal(transactions('Call BeginTrans() : obj.Method_44() : v.CommitTransX').length,0);
});

const flow=(targets=[],calls=[])=>({targets:new Set(targets),calls:new Map(calls)});
const lines=(...text)=>text.map((text,i)=>({va:i+1,text}));
test('explicit branches require an instruction target and a matching source address',()=>{
  const a=restore(lines('GoTo &H3','a = 1','b = 2'),flow([3]));
  assert.equal(a.body[0].text,'GoTo Recovered_00000003');
  assert.equal(a.inserts.get(2),'Recovered_00000003');
  assert.deepEqual(a.issues,[]);
  const b=restore(lines('GoTo &H3','a = 1','b = 2'),flow([2]));
  assert.equal(b.changes.length,0);
  assert.deepEqual(b.issues,[[0,'branch-target']]);
  const c=restore(lines('GoTo t','T:','t:','On Error GoTo 0','Resume Next'),flow());
  assert.equal(c.issues.length,2);
  assert.deepEqual(c.issues.map(x=>x[1]).sort(),['branch-target','duplicate-label']);
  assert.equal(restore(lines('GoTo 200'),flow([200])).changes.length,0);
});

test('native handler descriptor must be mapped, unique, and point to a block in this procedure',()=>{
  const f={va:10,end:40}, img={isMapped:a=>a>=100&&a<=235,u32:a=>({124:1,128:1,132:30,224:1,228:1,232:30})[a]};
  const store=(v,idx)=>({mn:'mov',va:12,ops:[{t:'m',base:'ebp',disp:-16,idx},{t:'i',v}]});
  const match=(...a)=>handlerDescriptor(img,f,[{start:10,insns:a},{start:30,insns:[]}]);
  assert.deepEqual(match(store(100)),{source:12,descriptor:100,target:30});
  assert.equal(match(store(100),store(200)),null);
  assert.equal(match(store(100,'edi')),null);
  assert.equal(match(store(1)),null);
  const src=lines('On Error GoTo ErrorHandler','DoEvents');
  const a=restore(src,{...flow(),handler:{status:'insert',index:1,label:'Label_A'}});
  assert.equal(a.body[0].text,'On Error GoTo Label_A');
  assert.equal(a.inserts.get(1),'Label_A');
  assert.equal(restore(src,flow()).issues[0][1],'error-handler');
});

test('local methods require a unique vtable slot matched to the call address',()=>{
  const src=lines('Me.Method_20()','s = "Me.Method_20()"');
  const m={vtableOffset:32,name:'Calculate'};
  assert.equal(restore(src,flow([],[[1,32]]),{methods:[m]}).body[0].text,'Me.Calculate()');
  assert.equal(restore(src,flow([],[[2,32]]),{methods:[m]}).changes.length,0);
  assert.equal(restore(src,flow([],[[1,32]]),{methods:[m,m]}).changes.length,0);
});

test('control aliases must have a unique class, a prior assignment and matching dispatch ID',()=>{
  const c={name:'Grid',dispids:{7:{name:'Cell'}},members:{32:{name:'Move'}}};
  const table=new Map([['GRID',c],['TEXT',{name:'Text',dispids:{7:{name:'Value'}}}]]);
  const src=lines('var_8.DispID_7','Set var_8 = Me.Grid(0)','var_8.DispID_7(1)','Set var_8 = Nothing',
    'var_8.DispID_7','Me.Grid.Method_20','Other.Me.Grid.DispID_7','s = "Me.Grid.DispID_7"');
  const record=restore(src,{...flow([],[[6,32]]),controls:table});
  assert.equal(record.body[2].text,'var_8.Cell(1)');
  assert.equal(record.body[5].text,'Me.Grid.Move');
  assert.deepEqual(record.members.map(r=>r.id),[2,5]);
  const ambiguous=[...src,{text:'Set var_8 = Me.Text'}].map((l,id)=>({raw:l.text,id}));
  assert.equal(memberEvidence(ambiguous,table,flow()).length,0);
});

const block=(start,...succ)=>({start,succ,insns:[{mn:succ.length?'jmp':'ret'}]});
const event=(va,action='BeginTrans',receiver='conn')=>({va,action,receiver,line:va});
function trace(blocks,events,slots=[]) {
  return pathRows({blocks,byVA:new Map(blocks.map(b=>[b.start,b.start])),calls:new Map(slots)},events)[0];
}
test('transaction paths separate receivers, distinguish reconvergence and stop at first matching action',()=>{
  const graph=[block(1,2,3),block(2,4),block(3,4),block(4,5),block(5)];
  const events=[event(1),event(2,'RollbackTrans','other'),event(4,'CommitTrans','Conn'),event(5,'RollbackTrans')];
  const a=trace(graph,events,[[1,68],[4,72]]);
  assert.equal(a.start.proof,'name-and-offset');
  assert.deepEqual(a.outcomes,['commit']);
  assert.deepEqual(a.ends,[addr(4)]);
  assert.deepEqual(trace(graph,[event(1),event(2,'RollbackTrans'),event(4,'CommitTrans')]).outcomes,['commit','rollback']);
  assert.deepEqual(trace(graph,[event(1),event(2,'CommitTrans')]).outcomes,['commit','exit-without-end']);
  assert.deepEqual(trace(graph,[event(1),event(4)]).outcomes,['another-begin']);
  assert.deepEqual(trace(graph,[event(1)],[[1,76]]).outcomes,['unmapped']);
  assert.deepEqual(trace(graph,[event(1),event(2,'CommitTrans')],[[2,76]]).outcomes,['exit-without-end','uncertain-receiver']);
});

test('transaction path cycles, missing receivers and partial control flow stay visible',()=>{
  const graph=[block(1,2),block(2,2,3),block(3)];
  assert.deepEqual(trace(graph,[event(1),event(3,'CommitTrans')]).outcomes,['commit','possible-cycle']);
  assert.deepEqual(trace(graph,[event(1,'BeginTrans','')]).outcomes,['unmapped']);
  assert.deepEqual(trace([block(1,99)],[event(1)]).outcomes,['unknown-target']);
  assert.deepEqual(trace(graph,[event(18)]).outcomes,['unmapped']);
  const two=[event(1),event(2,'CommitTrans')];
  const same=pathRows({blocks:[block(1)],byVA:new Map([[1,1],[2,1]]),calls:new Map()},two);
  assert.deepEqual(same[0].outcomes,['commit']);
});

test('manual changes are bound to input, engine, procedure, VA, body line and preimage',()=>{
  const entry={procedure:addr(1),line:1,va:addr(1),before:hash('v = ?'),text:'v = 42'};
  const obj={schema:'vb6-recovery/edits/1',input:hash('a'),engine:hash('b'),edits:[entry]};
  const edit=edits=>editsFor(JSON.stringify({...obj,edits}),obj.input,obj.engine).get(addr(1));
  assert.throws(()=>edit([entry,entry]),{code:'EDIT'});
  assert.throws(()=>edit([{...entry,text:'x\r\ny'}]),{code:'EDIT'});
  assert.throws(()=>editsFor(JSON.stringify(obj),obj.input,hash('c')),{code:'EDIT'});
  assert.throws(()=>restore(lines('v = 0'),flow(),null,edit([entry])),{code:'EDIT'});
  assert.throws(()=>restore(lines('v = ?'),flow(),null,edit([{...entry,va:addr(2)}])),{code:'EDIT'});
  const result=restore(lines('v = ?'),flow(),null,edit([entry]));
  assert.equal(result.body[0].raw,'v = ?');
  assert.equal(result.changes[0][1],'manual-review');
  assert.equal(result.issues[0][1],'recovered-edit');
});

test('28 review views are candidates and can overlap',()=>{
  const rows=[{issues:['unknown-argument'],topics:['dates','office'],calls:1,tx:0},{issues:[],topics:[],calls:0,tx:0}];
  const records=[];
  const counts=assignRounds(rows,(...r)=>records.push(r));
  assert.equal(rounds.length,28);
  assert.equal(records.length,28);
  assert.equal(counts[6],1);
  assert.equal(counts[23],1);
  assert.deepEqual(rows[1].rounds,[1,28]);
});

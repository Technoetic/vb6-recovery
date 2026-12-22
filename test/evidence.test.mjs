import test from 'node:test';
import assert from 'node:assert/strict';
import {addr,hash,names,pretty,csvCell,oneLine,safePart,localPath} from '../lib/files.mjs';
import {masked,findings,restore,editsFor,memberEvidence,topics} from '../lib/review.mjs';
import {transactions,sqlTransactions,receiverTypes,pathRows} from '../lib/flow.mjs';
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
  // Some spreadsheets split at semicolons, whatever quotes the comma needed.
  assert.equal(csvCell('x;=1+1'),"x;'=1+1");
  assert.equal(csvCell('a,x; @b;c'),'"a,x;\' @b;c"');
  assert.equal(csvCell('x;"=1+1";y'),'"x;\'""=1+1"";y"');
  assert.equal(csvCell('\u0085=1'),"' =1");
  assert.equal(csvCell('Provider=x;User=y'),'Provider=x;User=y');
  assert.equal(oneLine('a\n\u202eb\u0000'), 'a  b ');
  assert.equal(pretty('</script>"'), '&lt;/script&gt;&quot;');
});

test('an apostrophe that protects a CSV value can be taken away again',()=>{
  const plain=s=>s.replace(/(^|;)'(?=[\s"']*[=+\-@])/g,'$1');
  const letters=['=','+','-','@',';',"'",'"',' ','x',','];
  let state=7, checked=0;
  const next=n=>(state=(state*1103515245+12345)%2147483648)%n;
  for (let i=0;i<3000;i++) {
    const text=Array.from({length:1+next(9)},()=>letters[next(letters.length)]).join('');
    let cell=csvCell(text);
    if (/[",]/.test(text)) cell=cell.slice(1,-1).replaceAll('""','"');
    assert.equal(plain(cell),text);
    // No part between semicolons starts like a formula.
    for (const part of cell.split(';')) assert.doesNotMatch(part,/^[\s"]*[=+\-@]/,cell);
    if (cell!==text) checked++;
  }
  assert.ok(checked>1000);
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
  for (const name of ['eax','ebx','ecx','edx','ebp','esp','esi','edi']) assert.deepEqual(findings('x = '+name).found,['register'],name);
  assert.deepEqual(findings('0.Text = 5').found,['unresolved-expression'],'an object is missing');
  assert.deepEqual(findings('x = 0.5 + a0.Text + &H0.b').found,[]);
  assert.equal(transactions('Call BeginTrans() : obj.Method_44() : v.CommitTransX').length,0);
});

const flow=(targets=[],calls=[])=>({targets:new Set(targets),calls:new Map(calls)});
const lines=(...text)=>text.map((text,i)=>({va:i+1,text}));
test('a branch needs a label in the body; an address label follows a renamed one',()=>{
  const b=restore(lines('GoTo &H3','a = 1','GoTo 200'),flow([3]));
  assert.equal(b.changes.length,0);
  assert.deepEqual(b.issues,[[0,'branch-target'],[2,'branch-target']]);
  const c=restore(lines('GoTo t','T:','t:','On Error GoTo 0','Resume Next'),flow());
  assert.deepEqual(c.issues.map(x=>x[1]).sort(),['branch-target','duplicate-label']);
  const d=restore([{va:1,text:'GoTo Label_1F'},{va:31,text:'ErrorHandler:',kind:'label'}],flow());
  assert.equal(d.body[0].text,'GoTo ErrorHandler');
  assert.deepEqual(d.issues,[]);
  assert.equal(restore(lines('On Error GoTo ErrorHandler','DoEvents'),flow()).issues[0][1],'error-handler');
});

test('a place the engine could not translate is flagged',()=>{
  const r=restore([{va:1,text:"' asm: fnstsw"},{text:"' Decompilation failed: x"},{va:3,text:"' note: asm: x"}],flow());
  assert.deepEqual(r.body.map(l=>l.issues),[['untranslated-instruction'],['untranslated-instruction'],undefined]);
});

test('topics tell properties from functions and files from windows',()=>{
  const of=code=>topics.filter(([,re])=>re.test(code)).map(([k])=>k);
  assert.ok(of('Me.Left = 5').includes('layout') && !of('Me.Left = 5').includes('strings'));
  assert.ok(of('x = Left(s, 2)').includes('strings') && !of('x = Left(s, 2)').includes('layout'));
  assert.ok(!of('Set x = y').includes('properties'));
  assert.ok(of('Exit Property Set').includes('properties'));
  assert.ok(of('Close #1').includes('export') && !of('rs.Close').includes('export') && !of('Close').includes('export'));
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
  assert.deepEqual(record.issues,[[2,'inferred-member']]);
  const ambiguous=[...src,{text:'Set var_8 = Me.Text'}].map((l,id)=>({raw:l.text,id}));
  assert.equal(memberEvidence(ambiguous,table,flow()).length,0);
  // A loop variable, or a variable another call may change, has no fixed class.
  const count=(...more)=>memberEvidence(['Set var_8 = Me.Grid','var_8.DispID_7',...more].map((raw,id)=>({raw,id})),table,flow()).length;
  assert.equal(count(),1);
  assert.equal(count('Set var_C = var_8','If var_8 Is Nothing Then','Dim var_8 As Object'),1);
  for (const line of ['For Each var_8 In Me.Controls','Load2 var_8','x = Pick(1, var_8)','__vbaObjSet(var_8, 0)']) assert.equal(count(line),0,line);
});

test('after a line that somebody edited a variable no longer names the members of a control',()=>{
  const table=new Map([['GRID',{name:'Grid',dispids:{7:{name:'Cell'}}}]]);
  const text=['Set var_8 = Me.Grid','var_8.DispID_7','DoEvents','var_8.DispID_7'], change={text:'Set var_8 = Me.Text',before:hash('DoEvents'),va:addr(3)};
  const body=(...edits)=>restore(lines(...text),{...flow(),controls:table},new Map(edits)).body.map(l=>l.text);
  assert.deepEqual(body(),[text[0],'var_8.Cell',text[2],'var_8.Cell']);
  assert.deepEqual(body([3,change]),[text[0],'var_8.Cell',change.text,'var_8.DispID_7']);
});

test('a placeholder in a type library is no name for a member, so the number and its flag stay',()=>{
  const body=name=>restore(lines('Me.Grid.DispID_7'),{...flow(),controls:new Map([['GRID',{name:'Grid',dispids:{7:{name}}}]])}).body[0].text;
  assert.equal(body('Cell'),'Me.Grid.Cell');
  for (const name of ['Unknown7','_unknown','Method_1C','DispID_8']) assert.equal(body(name),'Me.Grid.DispID_7',name);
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
  const typed=(...a)=>({...event(...a),type:'Connection'});
  assert.deepEqual(trace(graph,[typed(1)],[[1,76]]).outcomes,['unmapped']);
  assert.deepEqual(trace(graph,[event(1),typed(2,'CommitTrans')],[[2,76]]).outcomes,['exit-without-end','uncertain-receiver']);
  // The same offsets on an object of unknown type are no contradiction.
  assert.equal(trace(graph,[event(1)],[[1,40]]).start.proof,'type-unknown');
});

test('transaction slots depend on the declared type of the receiver',()=>{
  const types=receiverTypes(lines('Dim ws As DAO.Workspace, cn As ADODB.Connection','Dim db As Database','Dim r As rdoConnection'));
  const at=(code,slot)=>trace([block(1)],[{...event(1),...transactions(code,types)[0]}],[[1,slot]])?.start.proof;
  assert.equal(at('ws.BeginTrans',72),'name-and-offset');
  assert.equal(at('ws.BeginTrans',68),'offset-conflict');
  assert.equal(at('cn.BeginTrans',68),'name-and-offset');
  assert.equal(at('cn.BeginTrans',72),'offset-conflict');
  assert.equal(at('db.BeginTrans',112),'name-and-offset');
  assert.equal(at('DBEngine.BeginTrans',100),'name-and-offset');
  assert.equal(at('DBEngine.Workspaces(0).BeginTrans',72),'name-and-offset');
  assert.equal(at('r.BeginTrans',80),'type-unknown');
  assert.deepEqual(transactions('ws.Rollback',types),[{receiver:'ws',action:'Rollback',type:'Workspace'}]);
  const graph=[block(1,2),block(2)];
  assert.deepEqual(trace(graph,[event(1),event(2,'Rollback')]).outcomes,['rollback']);
});

test('SQL text transactions are candidates only where a statement is sent',()=>{
  const of=text=>{const list=[];return sqlTransactions(masked(text,list),list);};
  assert.deepEqual(of('conn.Execute "BEGIN TRAN; SAVE TRANSACTION a"'),
    [{receiver:'conn',action:'sql-begin',proof:'text-only'},{receiver:'conn',action:'sql-save',proof:'text-only'}]);
  assert.deepEqual(of('cmd.CommandText = "commit"').map(e=>e.action),['sql-commit']);
  assert.deepEqual(of('rs.Open "UPDATE t SET a=1; ROLLBACK", conn').map(e=>e.action),['sql-rollback']);
  for (const none of ['MsgBox "BEGIN TRAN"','conn.Execute "SELECT commit_date"','conn.Execute sql \'"COMMIT"','x = "COMMIT" & rs.Open'])
    assert.equal(of(none).length,0,none);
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

test('an action before BeginTrans in the same block does not end the transaction',()=>{
  const flow={blocks:[block(1)],byVA:new Map([[1,1],[2,1]]),calls:new Map()};
  const [row]=pathRows(flow,[event(1,'CommitTrans'),event(2)]);
  assert.deepEqual([row.outcomes,row.ends],[['exit-without-end'],[]]);
});

test('manual changes are bound to input, engine, procedure, VA, body line and preimage',()=>{
  const entry={procedure:addr(1),line:1,va:addr(1),before:hash('v = ?'),text:'v = 42'};
  const obj={schema:'vb6-recovery/edits/1',input:hash('a'),engine:hash('b'),edits:[entry]};
  const edit=edits=>editsFor(JSON.stringify({...obj,edits}),obj.input,obj.engine).get(addr(1));
  assert.throws(()=>edit([entry,entry]),{code:'EDIT'});
  assert.throws(()=>edit([{...entry,text:'x\r\ny'}]),{code:'EDIT'});
  assert.throws(()=>editsFor(JSON.stringify(obj),obj.input,hash('c')),{code:'EDIT'});
  assert.throws(()=>restore(lines('v = 0'),flow(),edit([entry])),{code:'EDIT'});
  assert.throws(()=>restore(lines('v = ?'),flow(),edit([{...entry,va:addr(2)}])),{code:'EDIT'});
  const result=restore(lines('v = ?'),flow(),edit([entry]));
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

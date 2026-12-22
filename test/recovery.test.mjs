import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {addr,hash,pretty,root} from '../lib/files.mjs';
import {levelOf} from '../lib/flags.mjs';
import {pathRows} from '../lib/flow.mjs';
import {classifyGap,tableAddresses} from '../lib/gaps.mjs';
import {findings} from '../lib/review.mjs';
import {seal,verify} from '../lib/verify.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-recovery-test-');
let runs=0;
const run=(bytes,options,prepare)=>recoverImage(temp,'run-'+(++runs),bytes,options,prepare);
const has=(list,...wanted)=>wanted.every(k=>list.includes(k));

const fixed=samples.repairs();
const r=run(fixed.bytes,{},samples.entryForm);
const ledger=samples.transactions();
const tx=run(ledger.bytes);
const only=(rows,what)=>{assert.equal(rows.length,1,what);return rows[0];};
const evidence=(result,table,name)=>result.table(table).filter(x=>x.procedure===result.row(name).id);

test('every procedure keeps its address, name and file, and a nameless one stays findable',()=>{
  assert.deepEqual(r.rows.filter(x=>x.file==='Work.cls').map(x=>[x.id,x.name]),
    ['Reuse','Insert','Adrift','Joined','Split','Choice','Pick','Lossy'].map(n=>[addr(fixed.at(n)),n])
      .concat([[addr(fixed.at('Twin1')),'Twin'],[addr(fixed.at('Twin2')),'twin'],
        [addr(fixed.at('Unnamed')),'Proc_0_10_'+fixed.at('Unnamed').toString(16).toUpperCase()]]));
  assert.deepEqual(r.rows.filter(x=>x.file==='Entry.frm').map(x=>[x.name,x.kind]),[['Title_Change','event'],['Go_Click','event']]);
  assert.ok(r.rows.every(x=>x.mode==='native' && x.instructions>0));
  assert.match(r.read('review-utf8/Project.vbp'),/Class=Work; Work\.cls\r\nModule=Main; Main\.bas\r\nForm=Entry\.frm\r\n/);
});

test('every evidence line points at the same text in both copies, and every change is listed',()=>{
  for (const result of [r,tx]) {
    const files=new Map(), at=(kind,file,n)=>{
      const key=kind+'/'+file;
      if (!files.has(key)) files.set(key,result.read(key).split('\r\n'));
      return files.get(key)[n-1].trim();
    };
    const changed=new Map(result.table('changes').filter(c=>c.rawLine).map(c=>[c.file+':'+c.reviewLine,c]));
    let seen=0;
    for (const l of result.table('lines')) {
      const raw=at('raw-utf8',l.file,l.rawLine), review=at('review-utf8',l.file,l.reviewLine);
      assert.equal(hash(raw),l.before,l.file+':'+l.rawLine);
      const change=changed.get(l.file+':'+l.reviewLine);
      assert.equal(raw!==review,!!change,raw+' -> '+review);
      if (!change) continue;
      seen++;
      assert.deepEqual([change.before,change.after,change.rawLine],[hash(raw),hash(review),l.rawLine]);
    }
    assert.equal(seen,changed.size);
  }
  const owners=r.table('procedures');
  assert.deepEqual(owners.map(o=>o.hash),r.rows.map(o=>o.hash));
});

// The label may be spelled in any way, but it has to stand in front of the
// first handler statement and nowhere else.
function handler(result,name,first) {
  const body=result.body(name);
  const target=only(body.filter(l=>/^On Error GoTo/.test(l)),name).match(/^On Error GoTo (\w+)$/)[1];
  assert.notEqual(target,'ErrorHandler');
  only(body.filter(l=>l===target+':'),'label '+target);
  assert.equal(body[body.indexOf(target+':')+1],first);
  return target;
}
test('an error handler found in the table is linked to a label that already exists',()=>{
  const target=handler(r,'Reuse','If var_28 <> 3 Then');
  assert.ok(r.body('Reuse').includes('GoTo '+target));
  assert.ok(r.body('Reuse','raw').includes('On Error GoTo ErrorHandler'));
  const row=only(evidence(r,'handlers','Reuse'));
  assert.equal(row.target,addr(fixed.at('Reuse','handler')));
  assert.equal(row.verdict,'reuse');
  assert.ok(!r.flags('Reuse').includes('error-handler'));
});
test('a handler label is added when straight-line code continues into the handler',()=>{
  const target=handler(r,'Insert','Kill "inside"');
  assert.deepEqual(r.body('Insert'),['On Error GoTo '+target,'Kill "before"',target+':','Kill "inside"','Kill "last"']);
  assert.deepEqual(r.body('Insert','raw'),['On Error GoTo ErrorHandler','Kill "before"','Kill "inside"','Kill "last"']);
  const change=only(evidence(r,'changes','Insert').filter(c=>c.rule==='insert-label'));
  assert.equal(r.line(change.file,change.reviewLine),target+':');
  assert.equal(only(evidence(r,'handlers','Insert')).target,addr(fixed.at('Insert','handler')));
  assert.ok(!r.flags('Insert').includes('error-handler'));
});
test('a handler without a record is left alone and flagged',()=>{
  assert.deepEqual(r.body('Adrift'),['On Error GoTo ErrorHandler','Kill "unguarded"']);
  assert.deepEqual(r.flags('Adrift'),['error-handler']);
});

test('a record that points inside an instruction does not pass unflagged',()=>{
  const n=run(samples.misplaced().bytes);
  assert.ok(n.body('Inside').includes('Kill "body"'));
  assert.ok(n.flags('Inside').some(k=>levelOf(k)>1));
});

test('a late call without arguments shows none, whatever the clean-up after it',()=>{
  assert.ok(r.body('Joined','raw').includes('var_30 = var_20.DispID_1A'));
  assert.equal(evidence(r,'arguments','Joined').length,0);
  assert.ok(r.body('Split','raw').includes('?.Value = ?.?'));
  assert.ok(r.body('Split').includes('var_30 = var_20.DispID_1A'));
  assert.equal(only(evidence(r,'arguments','Split')).basis,'split-frame');
  for (const name of ['Joined','Split']) {
    assert.equal(r.row(name).unknown,0);
    // In Joined the type of a variable is open as well, and its Dim line says so.
    assert.deepEqual(r.flags(name),name==='Joined'?['dispatch','inferred-declaration']:['dispatch'],'the member name itself is still unknown');
  }
  assert.equal(r.row('Choice').unknown,1);
  assert.deepEqual([r.report.rawUnknownArguments,r.report.unknownArguments],[3,1]);
});

test('a better reading of a branch is offered, never applied',()=>{
  assert.ok(r.body('Choice').includes('Kill ?'));
  assert.deepEqual(r.flags('Choice'),['unknown-argument']);
  const row=only(r.table('alternatives'));
  assert.deepEqual([row.procedure,row.proposedText,row.basis,row.beforeCount,row.afterCount],
    [addr(fixed.at('Choice')),'Kill "gone"','conditional-frame','1','0']);
  assert.equal(r.line(row.file,row.reviewLine).trim(),'Kill ?');
  assert.equal(row.before,hash('Kill ?'));
  for (const kind of ['review-utf8/','raw-utf8/','vb6-cp949/']) assert.ok(!r.read(kind+'Work.cls').includes('"gone"'));
  assert.match(r.read('viewer/Work.cls.html'),/<pre>Kill &quot;gone&quot;<\/pre>/);
  assert.equal(evidence(r,'changes','Choice').length,0);
});

test('a jump table lists each case with its destination',()=>{
  const rows=evidence(r,'switches','Pick');
  assert.deepEqual(rows.map(x=>[x.index,x.target]),['zero','one','two'].map((k,i)=>[String(i),addr(fixed.at('Pick',k))]));
  assert.deepEqual([...new Set(rows.map(x=>x.fallback))],[addr(fixed.at('Pick','done'))]);
  const block=only(evidence(r,'blocks','Pick').filter(b=>b.tail==='switch'));
  assert.deepEqual(block.targets.split('|'),['zero','one','two'].map(k=>addr(fixed.at('Pick',k))));
  for (const k of ['zero','one','two']) assert.ok(r.body('Pick').includes('Kill "'+k+'"'));
});
test('a lost Select Case or GoSub is flagged',()=>{
  const lost=(result,name,statement)=>assert.ok(result.body(name).some(l=>statement.test(l)) ||
    result.flags(name).includes('lost-branch'),name);
  lost(r,'Pick',/^(?:Select Case|On var_20 GoTo)/);
  lost(tx,'Inner',/^GoSub/);
  assert.equal(levelOf('lost-branch'),3);
  assert.ok(![...r.rows,...tx.rows].some(q=>!['Pick','Inner'].includes(q.name) && q.issues.includes('lost-branch')));
});

test('a member of a control keeps its name after the control moved through a variable',()=>{
  assert.ok(r.body('Go_Click','raw').some(l=>/= var_24\.DispID_10001/.test(l)));
  assert.ok(r.body('Go_Click').includes('var_38 = var_24.Index'));
  const row=only(evidence(r,'resolved','Go_Click'));
  assert.deepEqual([row.slot,row.member,row.type,row.basis],['DispID_10001','Index','TextBox','single-type-alias']);
  assert.equal(r.line(row.file,row.line).trim(),'var_38 = var_24.Index');
  // Without the decoded form nothing ties the variable to a class.
  const bare=run(fixed.bytes);
  assert.equal(bare.table('resolved').length,0);
  assert.ok(bare.body('Go_Click').some(l=>l.includes('var_24.DispID_10001')));
  assert.ok(bare.flags('Go_Click').includes('dispatch'));
});

test('an argument without a stored name keeps its frame name',()=>{
  const n=run(samples.nameless().bytes);
  assert.match(n.body('Wipe').join('\n'),/^Kill \(?arg_C\)?$/);
  assert.deepEqual(n.body('Wipe'),n.body('Wipe','raw'));
});
test('text outside the code page is flagged on its line and kept in the UTF-8 copy',()=>{
  const row=only(r.table('encoding'));
  assert.equal(r.line(row.file,row.line).trim(),'Kill "한글 \u0e01"');
  assert.deepEqual(r.flags('Lossy'),['encoding-loss']);
  assert.equal(only(r.table('issues').filter(i=>i.kind==='encoding-loss')).line,row.line);
  assert.ok(!r.rows.some(x=>x.name!=='Lossy' && x.issues.includes('encoding-loss')));
  const thai=run(fixed.bytes,{encoding:'cp874'},samples.entryForm);
  assert.equal(thai.report.codepage,'cp874');
  assert.ok(thai.line('Work.cls',only(thai.table('encoding')).line).includes('한글'));
});

test('two procedures with one name are both kept and both flagged',()=>{
  assert.deepEqual([r.body('Twin'),r.body('twin')],[['Kill "one"'],['Kill "two"']]);
  assert.deepEqual(r.rows.filter(x=>x.issues.includes('duplicate-name')).map(x=>x.name),['Twin','twin']);
});

test('an owner that was guessed or not found is flagged',()=>{
  const guessed=run(samples.loose(2).bytes);
  assert.deepEqual(guessed.rows.map(x=>[x.file,x.issues]),
    [['Anchor.cls',[]],...['Module1.bas','Module2.bas'].map(f=>[f,['incomplete-declaration','owner-guess']])]);
  assert.deepEqual(run(samples.loose(1).bytes).rows.map(x=>x.issues),[[],['incomplete-declaration']]);
  const stray=run(samples.loose(0).bytes);
  assert.deepEqual(stray.rows.map(x=>[x.file,x.issues]).sort(),[['Anchor.cls',[]],['Unassigned.bas',['missing-owner']]]);
});

const offsets={BeginTrans:'68',CommitTrans:'72',RollbackTrans:'76'};
test('a transaction call is named with its receiver, table offset and storage cell',()=>{
  const cell=addr(ledger.cell);
  for (const [name,...actions] of [['Straight','BeginTrans','CommitTrans'],['Undo','BeginTrans','RollbackTrans']]) {
    const rows=evidence(tx,'transactions',name);
    assert.deepEqual(rows.map(x=>[x.action,x.slot,x.evidence,x.storage]),actions.map(a=>[a,offsets[a],'name-and-offset',cell]));
    for (const x of rows) assert.ok(tx.line(x.file,x.line).trim().endsWith(x.receiver+'.'+x.action));
    assert.equal(tx.row(name).tx,2);
  }
  const named=only(evidence(tx,'transactions','Named'));
  assert.deepEqual([named.receiver,named.slot,named.evidence,named.storage],['var_20','','name-only','']);
  assert.deepEqual(tx.report.actions,{BeginTrans:8,CommitTrans:6,RollbackTrans:3});
});
test('each path from BeginTrans says how it can end',()=>{
  const outcome=name=>only(evidence(tx,'paths',name)).possibleNext.split('|');
  assert.deepEqual(outcome('Straight'),['commit']);
  assert.deepEqual(outcome('Undo'),['rollback']);
  assert.deepEqual(outcome('Fork'),['commit','rollback']);
  assert.deepEqual(outcome('Forgot'),['commit','exit-without-end']);
  assert.deepEqual(outcome('Again'),['commit','possible-cycle']);
  assert.deepEqual(outcome('Wrong'),['exit-without-end'],'a commit on another cell does not count');
  assert.deepEqual(outcome('Inner'),['commit'],'the GoSub body runs before the code after it');
  const flagged=tx.rows.filter(x=>x.issues.includes('transaction-review')).map(x=>x.name);
  assert.deepEqual(flagged,['Forgot','Again','Wrong','Named']);
});
test('the evidence for a path is a route through real blocks',()=>{
  const route=(name,kind)=>only(evidence(tx,'routes',name).filter(x=>x.outcome===kind),name+' '+kind).path.split('|');
  const at=(name,label)=>addr(ledger.at(name,label));
  assert.deepEqual(route('Fork','RollbackTrans'),[at('Fork','ready'),at('Fork','bad')]);
  assert.deepEqual(route('Forgot','return'),[at('Forgot','ready'),at('Forgot','end')]);
  assert.deepEqual(route('Inner','CommitTrans'),[at('Inner','ready'),at('Inner','sub')]);
  assert.equal(only(evidence(tx,'blocks','Inner').filter(b=>b.tail==='gosub')).targets,at('Inner','sub')+'|'+at('Inner','back'));
  for (const x of tx.table('routes')) {
    const blocks=new Map(tx.table('blocks').filter(b=>b.procedure===x.procedure).map(b=>[b.start,b]));
    assert.ok(x.path.split('|').every(b=>blocks.has(b)));
  }
});
test('a transaction name that disagrees with the call offset is not trusted',()=>{
  // The declared type decides which offset belongs to the name.
  const c=run(samples.conflicting().bytes,{},s=>{
    const decompile=s.decompile.bind(s);
    s.decompile=va=>{const doc=decompile(va);doc.lines.unshift({text:'Dim Main_var_0 As ADODB.Connection',indent:1,kind:'decl'});return doc;};
  });
  assert.equal(only(c.table('transactions').filter(x=>x.action==='BeginTrans')).evidence,'offset-conflict');
  const plain=run(samples.conflicting().bytes);
  // Without a declared type, a name on a class of the project itself says nothing about a connection.
  assert.deepEqual(plain.table('transactions').map(x=>x.evidence),['type-unknown','type-unknown']);
  assert.equal(plain.table('receivers').length,0);
  assert.equal(only(c.table('paths')).possibleNext,'unmapped');
  assert.deepEqual(c.flags('Moved'),['transaction-offset','transaction-review']);
});

test('a broken procedure is flagged and does not touch its neighbours',()=>{
  const bad=ledger.at('Fork');
  const broken=run(ledger.bytes,{},s=>{
    const decompile=s.decompile.bind(s);
    s.decompile=va=>{if (va===bad) throw new Error('broken on purpose');return decompile(va);};
  });
  assert.equal(broken.report.failed,1);
  assert.equal(broken.rows.length,tx.rows.length);
  const id=addr(bad), row=broken.rows.find(x=>x.id===id);
  assert.ok(row.issues.includes('decompile-failed'));
  assert.ok(broken.line(row.file,row.start).includes(id.slice(2)));
  assert.match(broken.line(row.file,row.start+1),new RegExp("^\\s*' .*"+id));
  assert.ok(!broken.read('review-utf8/'+row.file).includes('broken on purpose'));
  assert.deepEqual(broken.rows.filter(x=>x!==row).map(x=>[x.id,x.hash,x.issues]),
    tx.rows.filter(x=>x.id!==id).map(x=>[x.id,x.hash,x.issues]));
});

function replay(name,change,input=hash(fixed.bytes)) {
  const row=only(r.table('alternatives'));
  const edit={procedure:row.procedure,line:Number(row.bodyLine),va:row.va,before:row.before,text:row.proposedText,...change};
  const file=path.join(temp,name+'.json');
  fs.writeFileSync(file,JSON.stringify({schema:'vb6-recovery/edits/1',input,engine:r.report.engine.sha256,edits:[edit]}));
  return run(fixed.bytes,{edits:file},samples.entryForm);
}
test('a proposed line can be replayed as an edit and is marked as such',()=>{
  const e=replay('right',{});
  assert.ok(e.body('Choice').includes('Kill "gone"'));
  assert.ok(e.body('Choice','raw').includes('Kill ?'));
  assert.deepEqual(e.flags('Choice'),['recovered-edit']);
  assert.equal(only(evidence(e,'changes','Choice')).rule,'manual-review');
  assert.deepEqual([e.report.rawUnknownArguments,e.report.unknownArguments],[3,0]);
  assert.equal(e.table('alternatives').length,0);
  const rest=x=>x.rows.filter(q=>q.name!=='Choice').map(q=>q.hash);
  assert.deepEqual(rest(e),rest(r));
});
test('an edit for another text, line, address, procedure or file is refused',()=>{
  const row=only(r.table('alternatives'));
  const line=Number(row.bodyLine);
  for (const [name,change,input] of [
    ['hash',{before:hash('Kill "?"')}],['line',{line:line+1}],['beyond',{line:line+100}],['address',{va:addr(1)}],
    ['procedure',{procedure:addr(fixed.at('Pick'))}],['nowhere',{procedure:addr(4)}],['input',{},hash('another file')],
  ]) assert.throws(()=>replay(name,change,input),{code:'EDIT'},name);
});

test('two runs over the same bytes write the same files',()=>{
  const again=run(fixed.bytes,{},samples.entryForm);
  const sums=r.read('SHA256SUMS');
  assert.equal(again.read('SHA256SUMS'),sums);
  assert.ok(sums.split('\n').length>40);
  assert.notEqual(run(ledger.bytes).read('SHA256SUMS'),sums);
});

const cli=(bytes,name)=>{
  const file=path.join(temp,name+'.bin');
  fs.writeFileSync(file,bytes);
  const p=spawnSync(process.execPath,[path.join(root,'bin','vb6-recovery.mjs'),file,'--no-system-libs','--strict','--json','--out',path.join(temp,name)],
    {cwd:temp,windowsHide:true,timeout:60000,encoding:'utf8'});
  const issues=p.stdout?JSON.parse(fs.readFileSync(path.join(temp,name,'inventory.json'),'utf8')).procedures.flatMap(q=>q.issues):[];
  return {status:p.status,issues,out:JSON.parse(p.stdout||p.stderr)};
};
test('--strict passes clean output and notes, and fails on anything that needs a second look',()=>{
  const good=cli(samples.clean().bytes,'clean');
  assert.deepEqual([good.status,good.issues,good.out.ok],[0,[],true]);
  const lost=cli(samples.clean({lossy:true}).bytes,'lossy');
  assert.deepEqual([lost.status,lost.issues,lost.out.ok],[4,['encoding-loss'],false]);
  const guess=cli(samples.loose(2).bytes,'guess');
  assert.deepEqual([guess.status,[...new Set(guess.issues)]],[4,['incomplete-declaration','owner-guess']]);
  assert.equal(levelOf('owner-guess'),2);
  const tidy=cli(samples.cleanup().bytes,'cleanup');
  assert.deepEqual([tidy.status,tidy.issues],[0,[]],'cleanup code named by the error record is not a gap');
});
test('a level 1 note is recorded but does not count as flagged',()=>{
  const noted=run(samples.clean().bytes,{},s=>{
    const decompile=s.decompile.bind(s);
    s.decompile=va=>{const doc=decompile(va);doc.lines[0].issues=['cleanup-range'];return doc;};
  });
  assert.deepEqual(noted.rows.map(x=>x.issues),[['cleanup-range'],['cleanup-range']]);
  assert.deepEqual([noted.report.flagged,noted.report.noted],[0,2]);
  assert.equal(noted.line(noted.table('issues')[0].file,noted.table('issues')[0].line).trim(),'Kill "one"');
});

test('a changed result is refused even when its checksums were written again',()=>{
  const {rows,report}=r, first=rows.find(x=>x.name==='Reuse');
  const change=(name,again,edit)=>{
    const dir=path.join(temp,'changed-'+name);
    fs.cpSync(r.dir,dir,{recursive:true});
    const at=file=>path.join(dir,file), sums=at('SHA256SUMS');
    edit((file,f)=>fs.writeFileSync(at(file),f(fs.readFileSync(at(file)))));
    if (again) {fs.unlinkSync(sums);seal(dir);}
    return ()=>verify(dir);
  };
  const text=f=>b=>Buffer.from(f(b.toString('utf8')));
  assert.equal(change('nothing',true,()=>{})().ok,true);
  for (const [name,again,edit] of [
    ['page',false,put=>put('index.html',text(s=>s+' '))],
    ['list',false,put=>put('SHA256SUMS',text(s=>s+hash('')+'  zzz\n'))],
    ['row',true,put=>put('evidence/usage.csv',text(s=>s.replace(/[^\n]+\n$/,'')))],
    ['flagged',true,put=>put('run.json',text(s=>s.replace('"flagged": '+report.flagged,'"flagged": '+(report.flagged-1))))],
    ['digest',true,put=>put('inventory.json',text(s=>s.replace(first.hash,hash('other'))))],
    ['copy',true,put=>put('vb6-'+report.codepage+'/'+first.file,b=>Buffer.concat([b,Buffer.from("' x")]))],
  ]) assert.throws(change(name,again,edit),{code:'VERIFY'},name);
});

test('register names, member numbers and helper names left in the text are flagged',()=>{
  for (const [code,kind] of [['var_14 = eax + 1','register'],['var_14 = st0','register'],['Me.Method_2FC','dispatch'],
    ['x.DispID_10001','dispatch'],['__vbaStrCopy a','engine-helper'],['If cond_high Then','engine-helper'],['Kill ?','unknown-argument'],['var_14 = a?b','unresolved-expression']]) {
    assert.deepEqual(findings(code).found,[kind],code);
  }
  assert.deepEqual(findings('var_14 = Total + 1'),{found:[],holes:0});
});
test('a GoSub return address is used once',()=>{
  const block=(start,succ,tail,mn)=>({start,succ,tail,insns:[{va:start,mn}]});
  const blocks=[block(1,[8,14],'gosub','jmp'),block(8,[],'local-return','ret'),block(14,[],'local-return','ret')];
  const begin={va:1,line:1,action:'BeginTrans',receiver:'A'};
  assert.deepEqual(pathRows({blocks,byVA:new Map(blocks.map(b=>[b.start,b.start])),calls:new Map()},[begin])[0].outcomes,['exit-without-end']);
});
test('padding and table bytes are told apart from code',()=>{
  const gap=(bytes,table=new Set())=>classifyGap({img:{offsetOf:a=>a<bytes.length?a:-1,bytes:Buffer.from(bytes)},
    an:{thunks:new Map(),iatNames:new Map()}},{start:0,end:bytes.length},table,{remaining:9}).kind;
  assert.equal(gap([0xcc,0x90,0,0xcc]),'fill-pattern');
  assert.equal(gap([0x55]),'linear-candidate');
  assert.deepEqual([...tableAddresses([{map:50,index:0,pointer:8},{map:50,index:2,pointer:8}])].sort((a,b)=>a-b),[8,9,10,11,50,52]);
  // The error record names the cleanup range, so it is read as part of the procedure.
  const tidy=run(samples.cleanup().bytes);
  assert.deepEqual([tidy.table('gaps').length,tidy.flags('Free')],[0,[]]);
});
test('text for a page is safe inside either kind of quote',()=>assert.equal(pretty(`<a b='c' d="e">&`),
  '&lt;a b=&#39;c&#39; d=&quot;e&quot;&gt;&amp;'));

test('interpreted procedures keep literals, branches and the calls they make',()=>{
  const sample=samples.pcode(), p=run(sample.bytes);
  assert.equal(p.report.mode,'pcode');
  assert.deepEqual(p.rows.map(x=>[x.name,x.mode,x.id]),['Answer','Remove','Decide','Clear'].map(n=>[n,'pcode',addr(sample.at(n))]));
  assert.deepEqual(p.body('Answer').filter(l=>!/^Dim /.test(l)),['var_14 = 42']);
  assert.deepEqual(p.body('Remove'),['Kill "left.txt"']);
  assert.deepEqual(p.body('Clear'),['Kill "right.txt"']);
  const text=p.body('Decide').filter(l=>!/^Dim /.test(l)).join('\n');
  assert.match(text,/^var_14 = 5\nvar_18 = 6\nIf var_14 = 5 Then\nKill "left\.txt"\nElse\nKill "right\.txt"\nEnd If$/);
  assert.equal(p.report.flagged,0);
  assert.equal(evidence(run(samples.pcode({direct:true}).bytes),'calls','Decide').length,2);
  assert.ok(evidence(p,'blocks','Decide').length>=4);
});
test('the overview counts agree with the tables',()=>{
  for (const result of [r,tx]) {
    const kinds={};
    for (const i of result.table('issues')) kinds[i.kind]=(kinds[i.kind]||0)+1;
    assert.deepEqual(kinds,Object.fromEntries(Object.entries(result.report.findings)));
    assert.equal(result.report.flagged,result.rows.filter(x=>x.issues.some(k=>levelOf(k)>1)).length);
    for (const [key,count] of Object.entries(result.report.tables)) assert.equal(result.table(key).length,count,key);
  }
  assert.ok(has(evidence(tx,'manualChecks','Fork').map(x=>x.reason),'database'));
  assert.ok(has(evidence(r,'usage','Insert').map(x=>x.topic),'errors'));
});

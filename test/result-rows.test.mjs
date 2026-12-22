// What one run writes down about each line: marks on comments, labels that were
// added, the table of labels, the checks to do by hand and the totals.
import test from 'node:test';
import assert from 'node:assert/strict';
import {addr,hash} from '../lib/files.mjs';
import {topics} from '../lib/review.mjs';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-rows-'), clean=samples.clean(), first=clean.at('First');
let runs=0;
const run=(bytes,prepare,options)=>recoverImage(temp,'run-'+(++runs),bytes,options,prepare);
// Recovers the small program with these lines as the body of its first procedure.
function printed(lines,change) {
  const r=run(clean.bytes,s=>{
    const read=s.decompile.bind(s);
    s.decompile=va=>{const doc=read(va);if (va===first) {doc.lines=lines.map((l,k)=>({va:first+k,indent:1,...l}));change?.(doc,s);}return doc;};
  });
  const of=table=>r.table(table).filter(q=>q.procedure===addr(first));
  return {...r,of,start:r.row('First').start,issues:of('issues').map(q=>[q.kind,q.line-r.row('First').start,q.va])};
}

test('a mark on a comment line is recorded at that line like any other',()=>{
  const r=printed([{text:'Kill "one"'},{text:"' note",kind:'comment',issues:['unproven-line']},{text:'x = ?',issues:['unknown-argument','register']}]);
  assert.deepEqual(r.issues,[['unproven-line',2,addr(first+1)],['unknown-argument',3,addr(first+2)],['register',3,addr(first+2)]]);
  assert.deepEqual(r.flags('First'),['register','unknown-argument','unproven-line']);
  assert.deepEqual(r.report.findings,{'unproven-line':1,'unknown-argument':1,register:1});
  assert.deepEqual([r.row('First').unknown,r.report.unknownArguments,r.report.rawUnknownArguments],[1,1,1]);
});

test('a body of comments, declarations and labels is empty, one statement is enough',()=>{
  const empty=(...lines)=>printed(lines).flags('First').includes('empty-body');
  assert.equal(empty({text:"' note",kind:'comment'}),true);
  assert.equal(empty({text:'Dim x As Long',kind:'decl'},{text:'Static y As Long'},{text:'Label_1:',kind:'label'},{text:'Other:'}),true);
  assert.equal(empty({text:"' note",kind:'comment'},{text:'x = 1'}),false);
});

test('each line has its number in both copies, its place and its kind',()=>{
  const r=printed([{text:'Label_1:',kind:'label'},{text:'If x Then'},{text:'y = 1',indent:2},{text:"' end",kind:'comment'}]);
  const row=r.row('First');
  assert.deepEqual(r.of('lines').map(l=>[l.rawLine-row.rawStart,l.reviewLine-row.start,l.bodyLine,l.va,l.kind,l.before]),
    ['Label_1:','If x Then','y = 1',"' end"].map((text,k)=>[k+1,k+1,k+1,addr(first+k),['label','statement','statement','comment'][k],hash(text)]).map(q=>[...q.slice(0,2),String(q[2]),...q.slice(3)]));
  const text=r.read('review-utf8/Tidy.cls').split('\r\n').slice(row.start,row.end-1);
  assert.deepEqual(text,['Label_1:','    If x Then','        y = 1',"    ' end"]);
  assert.equal(row.hash,hash(r.read('review-utf8/Tidy.cls').split('\r\n').slice(row.start-1,row.end).join('\r\n')));
  assert.equal(row.rawHash,hash(r.read('raw-utf8/Tidy.cls').split('\r\n').slice(row.rawStart-1,row.rawEnd).join('\r\n')));
});

test('the table of labels says where each jump goes and how that is known',()=>{
  const r=printed([{text:'GoTo One'},{text:'One:',kind:'label'},{text:'GoTo Two'},{text:'GoSub One'}]);
  assert.deepEqual(r.of('labels').map(l=>[l.line-r.start,l.va,l.kind,l.destination,l.basis]),
    [[1,addr(first),'GoTo','One','label'],[3,addr(first+2),'GoTo','Two','unresolved'],[4,addr(first+3),'GoSub','One','label']]);
  assert.ok(r.issues.some(q=>q[0]==='branch-target' && q[1]===3));
});

test('a handler without statements gets its label as the last line, and the change is listed',()=>{
  const b=new ImageBuilder({title:'Last'}), record=b.errorRecord('Quiet',{handlers:['out']});
  const say=(c,text)=>c.push(b.text(text)).runtime('rtcKillFiles');
  b.object({name:'Work',kind:'Class',methods:[{name:'Quiet',body:c=>say(c.enter(record).onError(1),'try').label('out').leave(4)}]});
  const r=run(b.build()), row=r.row('Quiet'), label='Label_'+b.at('Quiet','out').toString(16).toUpperCase();
  assert.equal(r.body('Quiet').at(-1),label+':');
  assert.equal(r.line('Work.cls',row.end-1),label+':');
  assert.deepEqual(r.table('changes').filter(c=>c.rule==='insert-label').map(c=>[c.procedure,c.rawLine,+c.reviewLine,c.va,c.before,c.after]),[[row.id,'',row.end-1,'','',hash(label+':')]]);
  assert.deepEqual(r.table('labels').map(l=>[l.kind,l.destination,l.basis]),[['handler',label,'handler-table']]);
  // The label and the line that names it are two edits.
  assert.equal(row.edits,2);
  assert.deepEqual(r.flags('Quiet'),[]);
});

test('a lost Select Case is marked at the line of its jump, not at the head of the body',()=>{
  const fixed=samples.repairs(), at=fixed.at('Pick'), jump=fixed.at('Pick','zero')-7;
  const r=run(fixed.bytes,s=>{
    samples.entryForm(s);
    const read=s.decompile.bind(s);
    s.decompile=va=>{const doc=read(va);if (va===at) doc.lines=[[at,'x = 1'],[jump,'y = 2'],[jump+1,'z = 3']].map(([va,text])=>({va,text,indent:1}));return doc;};
  });
  const row=r.row('Pick'), table=new Set(r.table('switches').filter(q=>q.procedure===row.id).map(q=>q.jump));
  assert.deepEqual([...table],[addr(jump)]);
  assert.deepEqual(r.table('issues').filter(q=>q.kind==='lost-branch').map(q=>[q.procedure,q.line-row.start,q.va]),[[row.id,2,addr(jump)]]);
});

test('a procedure that no table lists stops the run',()=>{
  assert.throws(()=>run(clean.bytes,s=>{
    const read=s.decompile.bind(s);
    s.decompile=va=>{if (s.an.funcs.length<3) s.an.funcs.push({...s.an.funcs[0],va:1});return read(va);};
  }),{code:'COVERAGE'});
  assert.throws(()=>printed([{text:'x'.repeat(65537)}]),{code:'LIMIT'});
  assert.equal(printed([{text:'x'.repeat(65536)}]).row('First').end>0,true);
});

test('every topic that needs a check by hand asks for the right one',()=>{
  // One statement of each topic, and a word of the check and of the evidence for it.
  const wanted={database:['rs.AddNew','isolated test double','Durable state'],arithmetic:['x = Round(y)','fractional','rounding'],arrays:['x = UBound(y)','upper bounds','dimensions'],
    dates:['x = Weekday(y)','leap-day','Calendar'],office:['Range = x','document','sheet'],loops:['Wend','zero, one and many iterations','last writes'],strings:['x = Trim(y)','padded, quoted','truncation'],
    control:['Unload x','first and last rows','cell coordinates'],events:['RaiseEvent x','single input change','cancellation'],variants:['x = VarType(y)','Null, Empty','coercion'],
    format:['x = FormatNumber(y)','locale','Separators'],timing:['x = Timer','boundary and timeout','cancellation'],export:['Close #1','without external side effects','finalization']};
  for (const [topic,[text,probe,expect]] of Object.entries(wanted)) {
    const r=printed([{text}]), rows=r.of('manualChecks');
    assert.deepEqual(rows.map(q=>[q.reason,+q.line]),[[topic,r.start]],topic);
    assert.ok(rows[0].beforeAction.includes(probe) && rows[0].expectedEvidence.includes(expect),topic+': '+rows[0].beforeAction+' / '+rows[0].expectedEvidence);
    assert.deepEqual(r.of('usage').map(u=>[u.topic,u.line-r.start,u.va]),[[topic,1,addr(first)]]);
    assert.deepEqual(r.row('First').topics,[topic]);
  }
  assert.ok(Object.keys(wanted).every(k=>topics.some(([t])=>t===k)));
  // A topic without a check is listed all the same, at its first line only.
  const jumps=printed([{text:'Resume'},{text:'Resume'}]);
  assert.deepEqual([jumps.of('manualChecks'),jumps.of('usage').map(u=>u.topic)],[[],['errors']]);
});

test('the words of a text or a comment are no topic and no transaction',()=>{
  const r=printed([{text:'x = "UBound(y) cn.BeginTrans"'},{text:"' Weekday",kind:'comment'}]);
  assert.deepEqual([r.row('First').topics,r.row('First').tx,r.of('transactions')],[[],0,[]]);
  const sent=printed([{text:'cn.Execute "BEGIN TRAN"'},{text:'x.CommitTrans'}]);
  assert.deepEqual(sent.of('transactions').map(q=>[q.line-sent.start,q.receiver,q.action,q.evidence]),[[2,'x','CommitTrans','name-only'],[1,'cn','sql-begin','text-only']]);
  assert.deepEqual([sent.row('First').tx,sent.report.actions],[2,{CommitTrans:1,'sql-begin':1}]);
});

test('an unread body keeps its place, its file and a line that says so',()=>{
  const r=run(clean.bytes,s=>{const read=s.decompile.bind(s);s.decompile=va=>{if (va===first) throw new RangeError('private');return read(va);};});
  const row=r.row('First');
  assert.deepEqual(r.body(row),["' Reconstruction unavailable at "+addr(first)]);
  assert.equal(r.line('Tidy.cls',row.start),'Private Sub Unreadable_'+addr(first).slice(2)+'()');
  assert.deepEqual([row.issues.includes('decompile-failed'),r.report.failed,row.instructions,row.blocks,row.mode],[true,1,0,0,'native']);
  assert.deepEqual(r.table('diagnostics').filter(d=>d.source==='body').map(d=>d.object),[addr(first)]);
  assert.equal(r.report.procedures,2);
});

test('the totals of a run are the sums of its procedures',()=>{
  const {report,rows,table}=run(samples.repairs().bytes,samples.entryForm);
  assert.equal(report.instructions,rows.reduce((n,q)=>n+q.instructions,0));
  assert.equal(report.unknownArguments,rows.reduce((n,q)=>n+q.unknown,0));
  assert.deepEqual(report.findings,table('issues').reduce((o,q)=>({...o,[q.kind]:(o[q.kind]||0)+1}),{}));
  assert.deepEqual(Object.keys(report.flagLevels),Object.keys(report.findings).sort());
  assert.deepEqual([report.executed,report.compiled,report.originalSourceCompared,report.behaviorTested],[false,false,false,false]);
  for (const q of rows) {
    assert.equal(q.calls,table('calls').filter(c=>c.procedure===q.id).length);
    assert.equal(q.alternatives,table('alternatives').filter(c=>c.procedure===q.id).length);
    assert.equal(q.blocks,table('blocks').filter(c=>c.procedure===q.id).length);
  }
});

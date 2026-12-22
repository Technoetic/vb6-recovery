import test from 'node:test';
import assert from 'node:assert/strict';
import {addr} from '../lib/files.mjs';
import {pathRows,receiverTypes,transactions} from '../lib/flow.mjs';
import {nativeGraph,receiverAt} from '../lib/native-flow.mjs';
import {frameEdges} from '../lib/frames.mjs';
import {chooseAlternative} from '../lib/alternatives.mjs';
import {assignRounds} from '../lib/rounds.mjs';
import {classifyGap} from '../lib/gaps.mjs';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';

const folder=workspace('vb6-tables-');
const say=(c,text)=>c.push(c.image.text(text)).runtime('rtcKillFiles');
const label=va=>'Label_'+va.toString(16).toUpperCase();
let count=0;
// Recovers one class with these methods. of(table, name) gives the evidence rows of one of them.
function recovered(b,methods,prepare) {
  b.object({name:'Work',kind:'Class',methods:Object.entries(methods).map(([name,body])=>({name,body}))});
  const r=recoverImage(folder,'image '+count++,b.build(),{},prepare);
  const of=(table,name)=>r.table(table).filter(q=>q.procedure===r.row(name).id);
  return {...r,of,verdicts:name=>of('handlers',name).map(q=>q.verdict),at:(...a)=>b.at(...a)};
}

test('each transaction verb belongs to one slot of the declared object',()=>{
  // Vtable offsets of the type libraries.
  const slots={
    'ADODB.Connection':{BeginTrans:0x44,CommitTrans:0x48,RollbackTrans:0x4c},
    'DAO.Workspace':{BeginTrans:0x48,CommitTrans:0x4c,Rollback:0x54},
    'DAO.DBEngine':{BeginTrans:0x64,CommitTrans:0x68,Rollback:0x6c},
    'DAO.Database':{BeginTrans:0x70,CommitTrans:0x74,Rollback:0x78},
  };
  const proof=(type,verb,slot)=>{
    const [hit]=transactions('x.'+verb,receiverTypes([{text:'Dim x As '+type}])), event={...hit,va:1,line:1};
    pathRows({blocks:[{start:1,succ:[],insns:[]}],byVA:new Map([[1,1]]),calls:new Map([[1,slot]])},[event]);
    return event.proof;
  };
  for (const [type,verbs] of Object.entries(slots)) for (const [verb,right] of Object.entries(verbs))
    for (let slot=0x1c;slot<=0x80;slot+=4) assert.equal(proof(type,verb,slot),slot===right?'name-and-offset':'offset-conflict',type+'.'+verb+' '+slot);
});

test('a call row says where the call is and where it goes',()=>{
  const b=new ImageBuilder({title:'Calls'});
  b.later.push(()=>b.number(b.at('First','call')+1,b.at('Second')-b.at('First','call')-5));
  const r=recovered(b,{First:c=>say(c.enter().load('eax',8).push('eax').label('call').raw(0xe8,0,0,0,0),'one').leave(4),Second:c=>say(c.enter(),'two').leave(4)});
  assert.deepEqual(r.of('calls','First').map(q=>[q.site,q.target,q.class]),[[addr(r.at('First','call')),addr(r.at('Second')),'procedure']]);
});

// Two numbered places and a handler, with the three tables that one record names.
function numbered(b,name,lines=[10,10,20,20],end=0) {
  const at=b.reserve(28), handlers=b.reserve(12), points=b.reserve(24), numbers=b.reserve(4+2*lines.length);
  b.short(at,0x70);b.short(at+2,0x14);
  [handlers,points,numbers].forEach((t,k)=>b.number(at+16+4*k,t));
  [1,1].forEach((n,k)=>b.number(handlers+4*k,n));
  b.number(points,4);b.number(points+20,end);
  [lines.length,0,...lines].forEach((n,k)=>b.short(numbers+2*k,n));
  b.later.push(()=>{
    b.number(handlers+8,b.at(name,'handler'));
    ['one','one','two','two'].forEach((l,k)=>b.number(points+4+4*k,b.at(name,l)));
  });
  return c=>{
    say(say(c.enter().set(-0x14,at).onError(1).label('one'),'first').label('two'),'second').leave(4);
    return say(c.label('handler'),'failed').leave(4);
  };
}
test('tables of resume points and line numbers count only when they fit each other',()=>{
  const b=new ImageBuilder({title:'Numbers'});
  const r=recovered(b,{Fits:numbered(b,'Fits'),Longer:numbered(b,'Longer',[10,10,20,20,30]),Shorter:numbered(b,'Shorter',[10,10,20]),Loose:numbered(b,'Loose',undefined,1)});
  const text=r.body('Fits');
  assert.equal(text[text.indexOf('10:')+1],'Kill "first"');
  assert.equal(text[text.indexOf('20:')+1],'Kill "second"');
  assert.deepEqual([r.verdicts('Fits'),r.flags('Fits').includes('error-handler')],[['reuse'],false]);
  for (const [name,reason] of [['Longer','line-table'],['Shorter','line-table'],['Loose','resume-table']]) {
    assert.deepEqual(r.verdicts(name),[reason],name);
    assert.ok(r.flags(name).includes('error-handler'),name);
    assert.ok(!r.body(name).some(l=>/^\d+:/.test(l)),name);
  }
});

test('Resume names the place behind a chain of jumps',()=>{
  const b=new ImageBuilder({title:'Chain'}), record=b.errorRecord('Back',{handlers:['handler']});
  const r=recovered(b,{Back:c=>{
    say(say(c.enter(record).onError(1),'try').label('back'),'after').leave(4);
    return say(c.label('handler'),'failed').push(0).runtime('__vbaResume').jump('one').label('two').jump('back').label('one').jump('two');
  }});
  assert.ok(r.body('Back').includes('Resume '+label(r.at('Back','back'))));
  assert.equal(r.flags('Back').includes('error-handler'),false);
});

test('a handler number held in a register needs the same value on every path',()=>{
  const b=new ImageBuilder({title:'Paths'}), record=name=>b.errorRecord(name,{handlers:['one','two']});
  const handlers=c=>say(say(c.leave(4).label('one'),'first').leave(4).label('two'),'other').leave(4);
  const choose=(name,left,right)=>c=>handlers(say(c.enter(record(name)).compare(-0x20,1).jump('second','e').move('esi',left).jump('set')
    .label('second').move('esi',right).label('set').push('esi').runtime('__vbaOnError'),'try'));
  const r=recovered(b,{Same:choose('Same',2,2),Differs:choose('Differs',1,2),
    // The first run comes from the caller with an unknown value, only the repeated one with 2.
    Entry:c=>handlers(say(c.label('top').enter(record('Entry')).push('esi').runtime('__vbaOnError'),'try').compare(-0x20,1).jump('end','e')
      .move('esi',2).jump('top').label('end'))});
  assert.ok(r.body('Same').includes('On Error GoTo '+label(r.at('Same','two'))));
  assert.ok(!r.flags('Same').includes('error-handler'));
  for (const name of ['Differs','Entry']) {
    assert.ok(r.flags(name).includes('error-handler'),name);
    assert.deepEqual(r.of('labels',name).filter(q=>q.kind==='handler').map(q=>q.basis),['number-unknown'],name);
  }
});

test('a label goes to the end only where nothing is decided on the way',()=>{
  const b=new ImageBuilder({title:'Ends'}), record=name=>b.errorRecord(name,{handlers:['out']});
  const free=c=>c.address('ecx',-0x30).runtime('__vbaFreeVar');
  const enter=(c,name)=>say(c.enter(record(name)).onError(1),'try').label('out');
  const r=recovered(b,{Straight:c=>free(enter(c,'Straight')).leave(4),Forked:c=>free(enter(c,'Forked').compare(-0x20,1).jump('end','e')).label('end').leave(4)},s=>{
    // The second printing then differs from the first, so only the code can place the label.
    const read=s.decompile;
    s.decompile=function(...a) {const doc=read.apply(this,a);return {...doc,lines:doc.lines.map(l=>({...l,text:l.text.replace('"try"','"tried"')}))};};
  });
  assert.deepEqual([r.verdicts('Straight'),r.body('Straight').at(-1)],[['insert'],label(r.at('Straight','out'))+':']);
  assert.deepEqual([r.verdicts('Forked'),r.flags('Forked').includes('error-handler')],[['unconfirmed-body'],true]);
});

test('a constant result is printed or the body is flagged as empty',()=>{
  const r=recovered(new ImageBuilder({title:'Empty'}),{Blank:c=>c.enter().leave(4),Five:c=>c.enter().move('eax',5).store(-0x18,'eax').leave(4)});
  assert.equal(r.flags('Blank').includes('empty-body'),false);
  assert.ok(r.flags('Five').includes('empty-body') || r.body('Five').some(l=>/= 5$/.test(l)));
});

test('a jump table that cannot be read is reported at its jump',()=>{
  const b=new ImageBuilder({title:'Tables'}), places=['zero','one','two'];
  const good=b.targets('Good',places), bad=b.reserve(12);
  b.later.push(()=>places.forEach((l,k)=>b.number(bad+4*k,k===1?0x401000:b.at('Bad',l))));
  const pick=table=>c=>{
    c.enter().compare(-0x20,2).jump('done','a').load('eax',-0x20).label('jump').jumpTable('eax',table);
    for (const k of places) say(c.label(k),k).jump('done');
    return c.label('done').leave(4);
  };
  const r=recovered(b,{Good:pick(good),Bad:pick(bad)});
  assert.deepEqual([r.of('switches','Good').length,r.flags('Good').includes('lost-branch')],[3,false]);
  assert.deepEqual([r.of('switches','Bad').length,r.of('issues','Bad').filter(q=>q.kind==='lost-branch').map(q=>q.va)],[0,[addr(r.at('Bad','jump'))]]);
});

const reg=r=>({t:'r',r,sz:4}), imm=v=>({t:'i',v}), mem=(base,disp=0,idx)=>({t:'m',base,disp,idx,sz:4,sc:idx?4:undefined});
const inst=(va,mn,...ops)=>({va,mn,ops,len:1}), block=(start,insns,...succ)=>({start,insns,succ});
const data={characteristics:0x80000000};
const img={u8:()=>0,u32:n=>({300:10,304:12,308:14})[n]||0,isMapped:n=>n>=300 && n<312,offsetOf:n=>n,sectionOf:n=>n>=400 && n<500?data:undefined};
test('Select Case needs a bounds check that leads to a place of the procedure',()=>{
  const graph=other=>{
    const table=block(3,[inst(3,'jmp',mem(null,300,'eax'))]);
    const {switches}=nativeGraph(img,[block(1,[inst(1,'cmp',reg('eax'),imm(2)),inst(2,'ja',{t:'j',v:other})],other,3),table,...[10,12,14].map(k=>block(k,[inst(k,'ret')]))]);
    return [switches.map(q=>[q.fallback,q.target]),table.tail];
  };
  assert.deepEqual(graph(14),[[[14,10],[14,12],[14,14]],'switch']);
  assert.deepEqual(graph(99),[[],'unresolved']);
});

test('the receiver of a call is the object whose vtable was read, read once',()=>{
  // mov esi,[400]; mov edx,[esi]; mov ecx,[cell]; push it; call [edx+44h]
  const storage=(cell,pushed)=>receiverAt(img,block(1,[inst(1,'mov',reg('esi'),mem(null,400)),inst(2,'mov',reg('edx'),mem('esi')),
    inst(3,'mov',reg('ecx'),mem(null,cell)),inst(4,'push',reg(pushed)),inst(5,'call',mem('edx',68))]),5,[])?.storage;
  assert.equal(storage(404,'esi'),400);
  assert.equal(storage(404,'ecx'),undefined,'another object');
  assert.equal(storage(400,'ecx'),undefined,'the variable may have changed between the two reads');
});

test('a late call takes its arguments over a jump only with exactly sixteen bytes to clear',()=>{
  const words=[imm(0),imm(7),reg('eax'),reg('ecx')].map((op,k)=>inst(k+1,'push',op));
  const size=n=>frameEdges({blocks:[block(1,[...words,inst(9,'je',{t:'j',v:14})],10,14),
    block(10,[inst(10,'call',{t:'m',disp:20}),inst(11,'add',reg('esp'),imm(n))])]},{iatNames:new Map([[20,'__vbaLateIdCallLd']])}).size;
  assert.deepEqual([12,16,20,32].map(size),[0,1,0,0]);
});

test('another reading is offered when it is the only one and leaves fewer gaps',()=>{
  const offer=(text,...others)=>chooseAlternative({text,raw:text,va:1,kind:'code'},others.map(text=>({kind:'code',text})))?.text;
  assert.equal(offer('Foo ?, ?','Foo a, ?'),'Foo a, ?');
  assert.equal(offer('Foo ?, ?','Foo ?, ?'),undefined);
  assert.equal(offer('Foo ?','Bar ?'),undefined);
  assert.equal(offer('Foo ?','Bar ?, ?'),undefined);
  assert.equal(offer('Foo ?','Foo a','Foo b'),undefined);
});

test('a filter of two terms takes the procedures that have both',()=>{
  const rows=[['members'],['branch'],['strings'],['members','branch'],['strings','members']].map(topics=>({issues:[],topics,calls:0,tx:0}));
  assignRounds(rows,()=>{});
  assert.deepEqual(rows.map(q=>[8,13].filter(n=>q.rounds.includes(n))),[[],[],[],[8],[13]]);
});

test('an instruction that would run into a jump table ends the reading of a gap',()=>{
  // test eax,eax; ret
  const {s}=openProject(example('native')), start=0x400980;
  const gap=(...table)=>{const r=classifyGap(s,{start,end:start+3},new Set(table),{remaining:20});return [r.kind,r.covered,r.tableBytes];};
  assert.deepEqual(gap(),['linear-candidate',3,0]);
  assert.deepEqual(gap(start+2),['linear-candidate',2,1]);
  assert.deepEqual(gap(start+1),['partial',0,1]);
});

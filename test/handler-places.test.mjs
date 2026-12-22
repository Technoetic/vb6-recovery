// What the lines On Error and Resume become when the number of their call, the
// handler table and the printed labels are known, or when one of them is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import {addr} from '../lib/files.mjs';
import {handlerProof} from '../lib/flow.mjs';
import {eventNames} from '../lib/prototypes.mjs';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';

const folder=workspace('vb6-places-'), label=va=>'Label_'+va.toString(16).toUpperCase();
const say=(c,text)=>c.push(c.image.text(text)).runtime('rtcKillFiles');
let count=0;
function recovered(b,methods,prepare) {
  b.object({name:'Work',kind:'Class',methods:Object.entries(methods).map(([name,body])=>({name,body}))});
  const r=recoverImage(folder,'image '+count++,b.build(),undefined,prepare);
  return {...r,of:(table,name)=>r.table(table).filter(q=>q.procedure===r.row(name).id),at:(...a)=>b.at(...a)};
}

test('each number of On Error has its own statement, and a row says which handler it is',()=>{
  const b=new ImageBuilder({title:'Numbers'}), record=name=>b.errorRecord(name,{handlers:['one','two']});
  const body=(name,...numbers)=>c=>{
    numbers.reduce((q,n,k)=>say(q.onError(n),'try '+k),c.enter(record(name))).leave(4);
    return say(say(c.label('one'),'first').leave(4).label('two'),'other').leave(4);
  };
  const r=recovered(b,{Both:body('Both',1,2),Off:body('Off',2,0),Skip:body('Skip',1,-1),Wrong:body('Wrong',3)});
  const lines=name=>r.body(name).filter(l=>/^On Error/.test(l)), place=(name,l)=>label(r.at(name,l));
  assert.deepEqual(lines('Both'),['On Error GoTo '+place('Both','one'),'On Error GoTo '+place('Both','two')]);
  assert.deepEqual(lines('Off'),['On Error GoTo '+place('Off','two'),'On Error GoTo 0']);
  assert.deepEqual(lines('Skip'),['On Error GoTo '+place('Skip','one'),'On Error Resume Next']);
  const rows=name=>r.of('handlers',name).map(h=>[+h.number,h.target,h.label,h.verdict]);
  assert.deepEqual(rows('Both').map(q=>q.slice(0,3)),['one','two'].map((l,k)=>[k+1,addr(r.at('Both',l)),place('Both',l)]));
  assert.deepEqual(rows('Off').map(q=>q.slice(2)),[['','not-used'],[place('Off','two'),rows('Off')[1][3]]]);
  assert.deepEqual(rows('Wrong').map(q=>q.slice(2)),[['','not-used'],['','not-used']]);
  assert.deepEqual(r.of('labels','Wrong').filter(q=>q.kind==='handler').map(q=>q.basis),['number-not-in-table']);
  for (const name of ['Both','Off','Skip']) assert.equal(r.flags(name).includes('error-handler'),false,name);
  assert.equal(r.flags('Wrong').includes('error-handler'),true);
});

test('a member whose name had to change does not hide the place of a handler',()=>{
  const b=new ImageBuilder({title:'Names'}), record=name=>b.errorRecord(name,{handlers:['handler']});
  // The handler is where straight-line code continues, so its label is found by printing the body again.
  const body=(name,member)=>c=>{
    c.enter(record(name)).onError(1).push(0).push(b.text(member)).load('eax',-0x20).push('eax').runtime('__vbaLateMemCall').drop(12);
    return say(say(c,'before').label('handler'),'inside').leave(4);
  };
  const r=recovered(b,{Plain:body('Plain','Reload'),Odd:body('Odd','Re load')});
  assert.match(r.body('Odd').join('\n'),/\.Re_load\b/);
  for (const name of ['Plain','Odd']) {
    assert.deepEqual(r.of('handlers',name).map(h=>h.verdict),['insert'],name);
    assert.deepEqual(r.body(name).slice(-3),['Kill "before"',label(r.at(name,'handler'))+':','Kill "inside"'],name);
    assert.equal(r.flags(name).includes('error-handler'),false,name);
  }
});

test('an event that got its name does not hide the place of a handler',()=>{
  const b=new ImageBuilder({title:'Events'}), record=name=>b.errorRecord(name,{handlers:['handler']});
  const body=(name,event)=>c=>{
    c.enter(record(name)).onError(1).push(0).push(event).push(0).runtime('__vbaRaiseEvent').drop(12);
    return say(say(c,'before').label('handler'),'inside').leave(4);
  };
  const r=recovered(b,{Named:body('Named',1),Plain:body('Plain',2)},s=>eventNames(s).set(s.an.funcs[0].obj,new Map([[1,{name:'Tick',params:[]}]])));
  for (const [name,event] of [['Named','Tick'],['Plain','Event_2']]) {
    assert.ok(r.body(name).includes('RaiseEvent '+event+'()'),r.body(name).join('\n'));
    assert.deepEqual(r.body(name).slice(-3),['Kill "before"',label(r.at(name,'handler'))+':','Kill "inside"'],name);
    assert.equal(r.flags(name).includes('error-handler'),false,name);
  }
});

test('Resume goes back, to the next statement or to the code behind its call',()=>{
  const b=new ImageBuilder({title:'Back'}), record=name=>b.errorRecord(name,{handlers:['handler']});
  const body=(name,n)=>c=>{
    say(say(c.enter(record(name)).onError(1),'try').label('back'),'after').leave(4);
    return say(c.label('handler'),'failed').push(n).runtime('__vbaResume').jump('back');
  };
  const r=recovered(b,{Same:body('Same',-2),Skip:body('Skip',-1),Place:body('Place',0),Wrong:body('Wrong',5)});
  const line=name=>r.body(name).filter(l=>/^Resume/.test(l));
  assert.deepEqual(['Same','Skip','Place'].map(n=>line(n)),[['Resume'],['Resume Next'],['Resume '+label(r.at('Place','back'))]]);
  assert.deepEqual(r.of('labels','Wrong').filter(q=>q.kind==='Resume').map(q=>q.basis),['number-not-in-table']);
  assert.equal(r.flags('Wrong').includes('error-handler'),true);
});

test('interpreted code, an unsure printing and a body without blocks have no proof',()=>{
  const doc={lines:[],errors:[]}, flow={blocks:[{start:1,insns:[],succ:[]}],byVA:new Map(),isPCode:false};
  assert.equal(handlerProof({},{},doc,{...flow,isPCode:true}),null);
  assert.equal(handlerProof({},{},{...doc,errors:['x']},flow),null);
  assert.equal(handlerProof({},{},doc,{...flow,blocks:[]}),null);
  const none=handlerProof({img:{}},{va:1,end:2},doc,{...flow});
  assert.deepEqual([none.record,none.reason,none.rows,none.renamed,[...none.sites],[...none.inserts]],[null,'no-record',[],null,[],[]]);
});

test('a line without a record keeps its text and says why, a guessed label is pointed out',()=>{
  const call=(va,n)=>[{va:va-1,mn:'push',ops:[{t:'i',v:n}],len:1},{va,mn:'call',ops:[{t:'m',disp:9}],len:1}];
  const insns=[...call(2,1),...call(4,-1),...call(6,0),...call(8,7)];
  const flow=()=>({blocks:[{start:1,insns,succ:[]}],byVA:new Map(insns.map(i=>[i.va,1])),isPCode:false,gaps:[]});
  const proof=(...lines)=>handlerProof({img:{}},{va:1,end:9},{errors:[],lines},flow());
  const on=(va,text='On Error GoTo ErrorHandler')=>({va,text}), guess={va:8,text:'ErrorHandler:',kind:'label'};
  const r=proof(on(2),on(4),on(6),guess,on(8));
  assert.deepEqual([...r.sites.values()].map(q=>[q.id,q.va,q.kind,q.number,q.text,q.reason]),[[0,2,'handler',1,undefined,'no-record'],[1,4,'handler',-1,'On Error Resume Next',undefined],
    [2,6,'handler',0,'On Error GoTo 0',undefined],[4,8,'handler',7,undefined,'no-record']]);
  assert.deepEqual(r.rows,[['','','',1,'','','no-record'],['','','',7,'','','no-record']]);
  assert.deepEqual([r.guess,r.renamed,r.record],[3,null,null]);
  // A number that no push shows: the texts that need none stay, the others are flagged.
  const open=proof({va:20,text:'On Error GoTo ErrorHandler'},{va:20,text:'On Error Resume Next'},{va:20,text:'On Error GoTo 0'},{va:0,text:'Resume'},{va:20,text:'Resume'});
  assert.deepEqual([...open.sites.values()].map(q=>[q.id,q.reason]),[[0,'number-unknown'],[4,'number-unknown']]);
  assert.equal(open.guess,null);
  // Only whole statements count.
  assert.equal(proof({va:2,text:'x = "On Error GoTo A"'},{va:2,text:'On Error GoTo A: x = 1'}).sites.size,0);
});

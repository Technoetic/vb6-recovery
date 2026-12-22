// The review filters: every name in a condition has to exist, and the ones about
// the form of a procedure have to find it in a real result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {flags} from '../lib/flags.mjs';
import {schemas} from '../lib/inventory.mjs';
import {parameterCount} from '../lib/recover.mjs';
import {topics} from '../lib/review.mjs';
import {matches,rounds} from '../lib/rounds.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-filters-');
let runs=0;
const run=(bytes,prepare)=>recoverImage(temp,'run-'+(++runs),bytes,{},prepare);
const fixed=run(samples.repairs().bytes,samples.entryForm);
const found=(r,id)=>r.rows.filter(q=>q.rounds.includes(id)).map(q=>q.name);

test('every name in a filter is a topic, a flag or a field of the row, and every table exists',()=>{
  const known=new Set(topics.map(([name])=>name)), row=fixed.rows[0];
  for (const {id,filter,evidence} of rounds) {
    for (const name of filter.flatMap(term=>term.split('+'))) {
      const where=id+' '+name;
      if (name==='*') assert.equal(matches({},name),true);
      else if (name.startsWith('!')) assert.ok(Object.hasOwn(flags,name.slice(1)),where);
      else if (!name.startsWith('@')) assert.ok(known.has(name),where);
      else {
        // The condition may ask for nothing that a row does not have.
        const asked=[];
        matches(new Proxy({topics:[]},{get:(q,key)=>{asked.push(key);return q[key];}}),name);
        assert.equal(asked.length,1,where);
        assert.ok(asked[0]!=='topics' && Object.hasOwn(row,asked[0]),where+' '+asked);
      }
    }
    for (const name of evidence) assert.ok(Object.hasOwn(schemas,name),id+' '+name);
  }
});

test('a procedure with parameters is in filter 07, one without is not',()=>{
  const {bytes,at}=samples.clean();
  const r=run(bytes,s=>{
    s.an.funcByVA.get(at('First')).signature={kind:'Sub',scope:'Public',returns:'',basis:'type-info',
      params:[{name:'a',type:'Long',byRef:false,offset:0xc},{name:'b',type:'String',byRef:true,offset:0x10}]};
  });
  assert.equal(r.line('Tidy.cls',r.row('First').start),'Public Sub First(ByVal a As Long, b As String)');
  assert.deepEqual(r.rows.map(q=>[q.name,q.parameters,q.rounds.includes(7)]),[['First',2,true],['Second',0,false]]);
});

test('the parameters are counted in the declaration as it is written',()=>{
  for (const [header,count] of [['Private Sub A()',0],["Private Sub A() ' (a, b)",0],['Private Sub A( )',0],['Private Sub A(a)',1],
    ['Private Function A(ByVal a As Long, b() As String) As Long()',2],['Private Function A() As Long()',0],
    ['Public Sub A(Optional ByVal a As String = "x, y", Optional b As Variant)',2],['Private Sub A(a() As Long)',1]]) assert.equal(parameterCount(header),count,header);
});

test('an event is in filter 11 and other procedures are not, whatever they say',()=>{
  assert.deepEqual(found(fixed,11),['Title_Change','Go_Click']);
});

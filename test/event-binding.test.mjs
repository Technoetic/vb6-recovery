// Which control, library event and handler belong together. One part that does
// not fit leaves the generated name as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bindEvents,controlsFor,engine} from '../lib/engine.mjs';
import {addr} from '../lib/files.mjs';

const guid=n=>`{${n}BCDEF01-1234-0000-0000-00000000000A}`, cls=guid(1), id=guid(2);
const dial={clsid:cls,name:'Dial',events:['Turned'],eventParams:[['By As Long']]}, part={guid:cls,name:'Dial',raw:[id]};
// One form with the control Dial and one handler. Every part can be exchanged.
function bind({control={},handler={},library={},shown=[{}],components=[part],classes,code,form=true}={}) {
  const c={name:'Dial',className:'Dial',eventCount:10,eventGuid:id,events:[{targetVA:code?0:1,slot:9}],...control};
  const f={va:1,ctl:'Dial',kind:'event',event:'Event9',name:'Dial_Event9',fullName:'Desk.Dial_Event9',obj:0,argBytes:8,...handler};
  const s={project:{objects:[{name:'Desk',index:0,controls:[c]}],components},pcode:new Map(code?[[1,code]]:[]),an:{funcs:[f],funcByVA:new Map([[1,f]])},
    forms:new Map(form?[[0,{controls:shown.map(q=>({name:'Dial',className:'Lib.Dial',...q}))}]]:[])};
  return {rows:bindEvents(s,classes||[{...dial,...library}]),f,c,code};
}

test('a handler takes the name of the library event in its slot',()=>{
  const {rows,f,c}=bind();
  assert.deepEqual(rows,[[addr(1),cls,9,9,1,1,'Dial_Turned','bound']]);
  assert.deepEqual([f.name,f.fullName,f.event,f.eventParams,c.events[0].name,c.isArray],['Dial_Turned','Desk.Dial_Turned','Turned',['By As Long'],'Turned',false]);
  for (const [what,parts] of Object.entries({
    'no container events in front':{control:{eventCount:1,events:[{targetVA:1,slot:0}]},handler:{name:'Dial_Event0'}},
    'an interface id in other letters':{control:{eventGuid:id.toLowerCase()}},
    'a class id in other letters':{library:{clsid:cls.toLowerCase()}},
    'a control name in other letters':{shown:[{name:'DIAL'}]},
    'a class name in other letters':{shown:[{className:'LIB.DIAL'}]},
    'only the component has the name of the class':{library:{name:'Other'},control:{className:'Other'}},
    'only the library has the name of the class':{components:[{...part,name:'Other'}],control:{className:'Other'}},
    'only the control has the name of the class':{components:[{...part,name:''}],library:{name:'Other'}},
    'two components with an interface each':{components:[{guid:guid(3),name:'Knob',raw:[guid(4)]},part],classes:[{...dial,clsid:guid(3),name:'Knob',events:['Pushed']},dial]},
  })) assert.equal(bind(parts).f.name,'Dial_Turned',what);
});

test('the second event of a library belongs to the second slot',()=>{
  const two={events:['Turned','Pushed'],eventParams:[['By As Long'],['Key As Integer']]};
  const at=slot=>bind({library:two,control:{eventCount:11,events:[{targetVA:1,slot}]}}).f;
  assert.deepEqual([9,10].map(n=>[at(n).name,at(n).eventParams]),[['Dial_Turned',['By As Long']],['Dial_Pushed',['Key As Integer']]]);
  assert.deepEqual([8,11].map(n=>at(n).name),['Dial_Event9','Dial_Event9']);
});

test('nothing is bound when one part does not fit',()=>{
  for (const [what,parts] of Object.entries({
    'the form was not read':{form:false},
    'the control names no interface':{control:{eventGuid:''}},
    'the interface is unknown':{control:{eventGuid:guid(5)}},
    'two classes have the id':{classes:[dial,{...dial,events:['Pushed']}]},
    'the class has no id':{library:{clsid:''}},
    'two components have the interface':{components:[part,{guid:guid(3),name:'Knob',raw:[id]}],classes:[dial,{...dial,clsid:guid(3),name:'Knob'}]},
    'one component has it twice':{components:[{...part,raw:[id,id]}]},
    'the interface is no id':{components:[{...part,raw:['events']}],control:{eventGuid:'events'}},
    'one container event too many':{control:{eventCount:11,events:[{targetVA:1,slot:10}]}},
    'one container event too few':{control:{eventCount:9,events:[{targetVA:1,slot:8}]}},
    'the form has no such control':{shown:[{name:'Knob'}]},
    'the form has another class under this name':{shown:[{className:'Lib.Knob'}]},
    'one control of the array has another class':{shown:[{arrayIndex:0},{arrayIndex:1,className:'Lib.Knob'}],handler:{argBytes:12}},
    'the procedure is no event':{handler:{kind:'method'}},
    'the procedure belongs to another control':{handler:{ctl:'Knob'}},
    'the procedure belongs to another object':{handler:{obj:1}},
    'the procedure has a name already':{handler:{name:'Dial_Known'}},
    'no procedure stands there':{control:{events:[{targetVA:7,slot:9}]}},
    'the library has no parameters for it':{library:{eventParams:[]}},
    'the library has no name for it':{library:{events:['']}},
  })) {
    const {rows,f,c}=bind(parts), name=parts.handler?.name||'Dial_Event9';
    assert.deepEqual([rows,f.name,f.eventParams,c.isArray],[[],name,undefined,undefined],what);
  }
});

test('the handler of a control array has an Index in front',()=>{
  const array=[{arrayIndex:0},{arrayIndex:3}];
  const right=bind({shown:array,handler:{argBytes:12}}), short=bind({shown:array}), single=bind({handler:{argBytes:12}});
  assert.deepEqual([right.f.name,right.f.eventParams,right.c.isArray],['Dial_Turned',['Index As Integer','By As Long'],true]);
  assert.deepEqual(right.rows[0].slice(4),[2,2,'Dial_Turned','bound']);
  assert.deepEqual([short.f.name,...short.rows[0].slice(4)],['Dial_Event9',1,2,'Dial_Turned','arity-mismatch']);
  assert.deepEqual([single.f.name,...single.rows[0].slice(4)],['Dial_Event9',2,1,'Dial_Turned','arity-mismatch']);
  // One control with the index 0 is an array, too.
  assert.equal(bind({shown:[{arrayIndex:0}],handler:{argBytes:12}}).c.isArray,true);
});

test('an interpreted handler is found by its generated name and its code is renamed, too',()=>{
  const {f,code}=bind({code:{name:'Dial_Event9',fullName:'Desk.Dial_Event9',event:'Event9'}});
  assert.equal(f.name,'Dial_Turned');
  assert.deepEqual(code,{name:'Dial_Turned',fullName:'Desk.Dial_Turned',event:'Turned'});
  assert.equal(bind({code:{},handler:{event:'Event8'}}).f.name,'Dial_Event9');
});

test('a name longer than VB allows is not given, and equal parameter names are not taken over',()=>{
  const long=n=>bind({library:{events:['T'.repeat(n-5)]}});
  assert.deepEqual([long(255).rows[0].at(-1),long(255).f.name.length],['bound',255]);
  assert.deepEqual([long(256).rows[0].at(-1),long(256).f.name],['invalid-name','Dial_Event9']);
  const twice=bind({library:{eventParams:[['By As Long','by As Long']]},handler:{argBytes:12}});
  assert.deepEqual([twice.f.name,twice.f.eventParams],['Dial_Turned',undefined]);
});

test('a control lends its member names only when its class is certain',()=>{
  const known={clsid:cls,name:'Dial',controls:[id]}, button=engine().classByName('CommandButton');
  const table=({shown=[['Dial','Lib.Dial']],controls=[['Dial','Dial',id]],classes=[known],form=true}={})=>
    [...controlsFor({form:form && {controls:shown.map(([name,className])=>({name,className}))},
      o:{controls:controls.map(([name,className,eventGuid])=>({name,className,eventGuid}))}},classes)];
  assert.deepEqual(table(),[['DIAL',known]]);
  assert.deepEqual(table({shown:[['dial','LIB.DIAL'],['DIAL','Lib.Dial']]}),[['DIAL',known]]);
  for (const [what,parts] of Object.entries({
    'the form was not read':{form:false},
    'the form has no such control':{shown:[['Knob','Lib.Dial']]},
    'the form has two classes under one name':{shown:[['Dial','Lib.Dial'],['Dial','Lib.Knob']]},
    'the class has another name':{shown:[['Dial','Lib.Knob']]},
    'the class has another interface':{controls:[['Dial','Dial',guid(5)]]},
    'two classes fit':{classes:[known,{...known}]},
    'the class has no id':{classes:[{...known,clsid:''}]},
    'the class was matched to no component':{classes:[{...known,controls:undefined}]},
  })) assert.deepEqual(table(parts),[],what);
  // A control of VB itself is known by its class name and its own event interface.
  const own={shown:[['Go','VB.CommandButton']],classes:[]};
  assert.deepEqual(table({...own,controls:[['Go','CommandButton',button.eventsGuid]]}),[['GO',button]]);
  assert.deepEqual(table({...own,controls:[['Go','CommandButton',id]]}),[]);
  assert.deepEqual(table({...own,shown:[['Go','VB.TextBox']],controls:[['Go','CommandButton',button.eventsGuid]]}),[]);
  // Two controls of one name and different classes leave the name without members.
  const other={clsid:guid(3),name:'Dial',controls:[guid(4)]};
  assert.deepEqual(table({classes:[known,other],controls:[['Dial','Dial',id],['Dial','Dial',guid(4)]]}),[['DIAL',null]]);
  assert.deepEqual(table({classes:[known,other],controls:[['Dial','Dial',id],['dial','Dial',id]]}),[['DIAL',known]]);
});

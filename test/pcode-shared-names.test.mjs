// Two procedures of the same name, and procedures named like a function of the VB
// runtime: the text of a call has to name the one that the instruction calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './support/pcode.mjs';
import {beside} from './support/objects.mjs';

const A=-0x9C;
// The procedure Work of the module Main calls Table.<callee>. others: [name, object], with
// object 0 for Main, 1 for Table and 2 for one more object of the given kind.
function called(callee, others=[], {kind='Module',third='Module',mine='Module',table='Table',controls=[]}={}) {
  const {s,read}=beside([['ImpAdCallFPR4',1,0]],[{name:callee,argBytes:0,code:[['ExitProc']]}],{kind,strings:[{va:0x406400}]});
  s.project.objects.push({...s.project.objects[0],index:2,name:'Third',kind:third});
  const own=[...s.an.funcByVA.values()].find(f=>f.name===callee);
  Object.assign(s.project.objects[0],{kind:mine,controls});
  s.project.objects[1].name=table;
  s.an.funcs.push(Object.assign(own,{obj:1}),...others.map(([name,obj],i)=>({va:0x409000+i,name,obj,kind:'method'})));
  return {s,own,text:()=>read().text};
}
test('a call names the module when VB would find another procedure of that name',()=>{
  assert.deepEqual(called('Go').text(),['Go']);
  assert.deepEqual(called('Go',[['Gone',0],['Stop1',2]]).text(),['Go']);
  // The calling module has one, whatever its case, or another standard module has.
  assert.deepEqual(called('Go',[['GO',0]]).text(),['Table.Go']);
  assert.deepEqual(called('Go',[['go',2]]).text(),['Table.Go']);
  const form=called('Go',[['Go',0]]);
  form.s.project.objects[0].kind='Form';
  assert.deepEqual(form.text(),['Table.Go']);
  // Get and Let of one property are two procedures of the same module.
  assert.deepEqual(called('Go',[['Go',1]]).text(),['Go']);
  // A module finds its own procedure first.
  const inside=called('Go',[['Go',2]]);
  inside.own.obj=inside.s.pcode.get(inside.own.va).obj=0;
  assert.deepEqual(inside.text(),['Go']);
  // The method of a class is only found on its object.
  assert.deepEqual(called('Go',[['Go',2]],{third:'Class'}).text(),['Go']);
});

test('a form finds its members and its controls before the procedure of a module',()=>{
  const text=(name,more)=>called(name,[],more).text();
  for (const name of ['Refresh','move','Hide']) assert.deepEqual(text(name,{mine:'Form'}),['Table.'+name]);
  assert.deepEqual(text('Refresh',{mine:'UserControl'}),['Table.Refresh']);
  for (const mine of ['Module','Class']) assert.deepEqual(text('Refresh',{mine}),['Refresh']);
  assert.deepEqual(text('Fine',{mine:'Form'}),['Fine']);
  const controls=[{name:'Total',className:'TextBox',id:2}];
  assert.deepEqual(text('Total',{mine:'Form',controls}),['Table.Total']);
  assert.deepEqual(text('Totals',{mine:'Form',controls}),['Totals']);
  // A module of that name is no procedure.
  assert.deepEqual(text('Go',{table:'go'}),['go.Go']);
});

test('a control hides a function of the runtime, a member of the form does not',()=>{
  const timer=[[['ImpAdCallFPR4',1,0],['FStFPR4',A]],[runtime('rtcGetTimer')]], trim=[[['LitStr',1],['ImpAdCallI2',2,4],['FStStr',A]],[' a ',runtime('rtcLeftCharBstr')]];
  const form=(list,strings,controls)=>{const {s,read}=beside(list,[],{strings});Object.assign(s.project.objects[0],{kind:'Form',controls});return read().text[0];};
  assert.equal(form(...timer,[{name:'Timer1',className:'Timer',id:2}]),'var_9C = Timer');
  assert.equal(form(...timer,[{name:'Timer',className:'Timer',id:2}]),'var_9C = VBA.Timer');
  assert.match(form(...trim,[]),/^var_9C = Left\$\(/);
});

test('a procedure that gets its name later counts from then on',()=>{
  const c=called('Go',[['Proc_1',2]]);
  assert.deepEqual(c.text(),['Go']);
  c.s.an.funcs.at(-1).name='Go';
  assert.deepEqual(c.text(),['Table.Go']);
  c.own.name='Run';
  assert.deepEqual(c.text(),['Run']);
});

const text=(list,strings,name,obj=0,third='Module')=>{
  const {s,f,read}=beside(list,[],{strings});
  s.project.objects.push({...s.project.objects[0],index:2,name:'Third',kind:third});
  if (name) s.an.funcs.push({va:0x409000,name,obj,kind:'method'});
  assert.ok(f);
  return read().text[0];
};
test('a function of the runtime is written with VBA. when a procedure in reach has its name',()=>{
  const kill=[[['LitStr',1],['ImpAdCallFPR4',2,4]],['two',runtime('rtcKillFiles')]];
  assert.equal(text(...kill),'Kill "two"');
  assert.equal(text(...kill,'Wipe'),'Kill "two"');
  for (const obj of [0,2]) assert.equal(text(...kill,'kill',obj),'VBA.Kill "two"');
  assert.equal(text(...kill,'Kill',2,'Class'),'Kill "two"');
  const trim=[[['LitStr',1],['ImpAdCallI2',2,4],['FStStr',A]],[' a ',runtime('rtcTrimBstr')]];
  assert.equal(text(...trim),'var_9C = Trim$(" a ")');
  assert.equal(text(...trim,'Trim'),'var_9C = VBA.Trim$(" a ")');
  // These have instructions of their own.
  const pair=[['LitI4',1],['LitStr',1],['LitStr',2],['LitI4',0]], store=['FStR4',A];
  assert.equal(text([...pair,['FnInStr4'],store],['a','b']),'var_9C = InStr("a", "b")');
  assert.equal(text([...pair,['FnInStr4'],store],['a','b'],'InStr'),'var_9C = VBA.InStr("a", "b")');
  assert.equal(text([...pair.slice(1),['FnStrComp3'],['FStI2',A]],['a','b'],'StrComp'),'var_9C = VBA.StrComp("a", "b")');
});

test('the clock is set like a variable',()=>{
  for (const [name,shown] of [['rtcSetDateBstr','Date$'],['rtcSetTimeBstr','Time$']]) {
    const set=[[['LitStr',1],['ImpAdCallFPR4',2,4]],['12:30',runtime(name)]];
    assert.equal(text(...set),shown+' = "12:30"');
    assert.equal(text(...set,shown.slice(0,4),2),'VBA.'+shown+' = "12:30"');
  }
  const value=name=>[[['LitVarI2',A,5],['ImpAdCallFPR4',1,4]],[runtime(name)]];
  assert.equal(text(...value('rtcSetDateVar')),'Date = 5');
  assert.equal(text(...value('rtcSetTimeVar')),'Time = 5');
});

test('Array keeps its name, as VBA.Array has other bounds under Option Base 1',()=>{
  const R=-0xD0, L=-0xE0, T=-0xC0, list=[['LitI4',0],['LitI4',0],['FLdRfVar',R],['Redim',1,12,16,0],['LitVarI2',T,5],['LitI4',0],['ILdRf',R],['Ary1StVar'],
    ['FLdRfVar',R],['FLdRfVar',L],['ImpAdCallFPR4',1,8],['FLdRfVar',R],['Erase'],['FLdRfVar',L],['FStVar',-0x100],['FFreeVar',[L,R]]];
  assert.equal(text(list,[runtime('rtcArray')],'Array'),'var_100 = Array(5)');
});

// Constants of type Single, tests of a Variant that can be Null, and calls that
// are shown in front of the statement they belong to.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, D=-0x98, T=-0xA0, V=-0xB0, W=-0xC0, X=-0xD0, Y=-0xE0;
const text=(list,options)=>read([...list,['ExitProc']],options).text;
const marks=(list,options)=>read([...list,['ExitProc']],options).doc.lines.filter(l=>l.kind!=='decl').map(l=>[l.text,...l.issues||[]]);
const single=x=>{ const b=Buffer.alloc(4);b.writeFloatLE(x);return ['LitR4FP',b.readInt32LE()]; };
const double=x=>{ const b=Buffer.alloc(8);b.writeDoubleLE(x);return ['LitR8FP',b.readInt32LE(),b.readInt32LE(4)]; };
const set=(n,slot)=>[['LitI4',n],['FStR4',slot]];

test('a Single constant in a Double calculation keeps its mark',()=>{
  const calc=(op,x)=>text([['FLdFPR8',D],single(x),[op],['FStFPR8',D]])[0];
  assert.equal(calc('MulR8',0.1),'var_98 = var_98 * 0.1!');
  assert.equal(calc('AddR8',0.07),'var_98 = var_98 + 0.07!');
  assert.equal(calc('SubR4',-0.1),'var_98 = var_98 - -0.1!');
  assert.equal(calc('DivR8',1.1),'var_98 = var_98 / 1.1!');
  // The digits say the same number, so no mark is needed.
  assert.equal(calc('MulR8',0.5),'var_98 = var_98 * 0.5');
  assert.equal(calc('MulR8',16777216),'var_98 = var_98 * 16777216');
  assert.equal(calc('DivR8',1e10),'var_98 = var_98 / 10000000000');
  assert.deepEqual(text([['FLdFPR8',D],double(0.1),['MulR8'],['FStFPR8',D]]),['var_98 = var_98 * 0.1']);
  assert.deepEqual(text([single(0.1),['FStFPR8',D]]),['var_98 = 0.1!']);
});

test('digits that seven places cannot tell apart are written out',()=>{
  assert.deepEqual(text([single(1.00000012),['FStFPR8',D]]),['var_98 = 1.0000001!']);
  assert.deepEqual(text([single(16777218),['FStFPR4',A],['FLdFPR4',A],['FStFPR8',D]])[0],'var_88 = 16777218');
});

test('a Single constant is marked in a comparison and as an argument',()=>{
  assert.equal(text([['FLdFPR8',D],single(0.1),['GtR4'],['BranchF','end'],...set(1,A),'end'])[0],'If var_98 > 0.1! Then');
  assert.equal(text([single(0.1),['CStrR4'],['FStStr',B]])[0],'var_8C = 0.1!');
  assert.deepEqual(text([single(0.1),['CVarR4',T],['FStVar',V]]),['var_B0 = 0.1!']);
  assert.deepEqual(text([single(0.1),['CCyR4'],['FStR8',D]]),['var_98 = 0.1!']);
});

test('a place that holds a Single takes the plain digits',()=>{
  assert.deepEqual(text([single(0.1),['FStFPR4',B]]),['var_8C = 0.1']);
  assert.deepEqual(text([single(0.1),['ImpAdStFPR4',0]],{strings:[{va:0x403004}]}),['global_403004 = 0.1']);
  assert.deepEqual(text([single(0.1),single(1),['FLdRfVar',B],['ForR4',T,'end'],['LitI4',1],['FStR4',D],'next',['FLdRfVar',B],['NextStepR4',T,'next'],'end'])[0]?.includes('!'),false);
});

test('a constant that is made a Single is written as one',()=>{
  assert.deepEqual(text([['FLdFPR8',D],double(0.1),['CR4R8'],['MulR8'],['FStFPR8',D]]),['var_98 = var_98 * 0.1!']);
  assert.deepEqual(text([double(0.1),['CR4R8'],['FStFPR4',B]]),['var_8C = 0.1']);
});

const over=[['FLdRfVar',V],['LitVarI2',W,3],['GtVarBool']];
test('a loop keeps the comparison of a Variant as it is',()=>{
  assert.deepEqual(text(['top',...over,['BranchT','out'],...set(1,B),['Branch','top'],'out',...set(2,D)]),
    ['Do Until var_B0 > 3','  var_8C = 1','Loop','var_98 = 2']);
  assert.deepEqual(text(['top',...over,['BranchF','out'],...set(1,B),['Branch','top'],'out',...set(2,D)]),
    ['Do While var_B0 > 3','  var_8C = 1','Loop','var_98 = 2']);
  assert.deepEqual(text(['top',...set(1,B),...over,['BranchF','top']]),['Do','  var_8C = 1','Loop Until var_B0 > 3']);
  assert.deepEqual(text(['top',...set(1,B),...over,['BranchT','top']]),['Do','  var_8C = 1','Loop While var_B0 > 3']);
});

test('the body of a turned test of a Variant stands in Else',()=>{
  assert.deepEqual(text([...over,['BranchT','end'],...set(1,B),'end',...set(2,D)]),
    ['If var_B0 > 3 Then','Else','  var_8C = 1','End If','var_98 = 2']);
  // With two branches a GoTo keeps their order.
  assert.deepEqual(text([...over,['BranchT','other'],...set(1,B),['Branch','end'],'other',...set(2,B),'end',...set(3,D)]).map(l=>l.replace(/Label_\w+/,'L')),
    ['If var_B0 > 3 Then GoTo L','var_8C = 1','GoTo L','L:','var_8C = 2','L:','var_98 = 3']);
  assert.deepEqual(text([...over,['BranchF','end'],...set(1,B),'end']),['If var_B0 > 3 Then','  var_8C = 1','End If']);
});

test('a jump for a failed test of a Variant is written in Else',()=>{
  const r=text(['top',...set(1,B),['Branch','in'],'back',...set(2,D),'in',...over,['BranchF','back'],...set(3,B)]);
  assert.equal(r.some(l=>/<=/.test(l)),false,r.join('\n'));
});

test('And, Or and Not of such tests are not turned either',()=>{
  const both=op=>[['FLdRfVar',V],['LitVarI2',W,3],['GtVar',X],['FLdRfVar',V],['LitVarI2',W,9],['LtVar',Y],[op,T],['CBoolVarNull']];
  assert.deepEqual(text([...both('AndVar'),['BranchT','end'],...set(1,B),'end']),['If var_B0 > 3 And var_B0 < 9 Then','Else','  var_8C = 1','End If']);
  assert.deepEqual(text([...both('OrVar'),['BranchT','end'],...set(1,B),'end']),['If var_B0 > 3 Or var_B0 < 9 Then','Else','  var_8C = 1','End If']);
  assert.deepEqual(text([['FLdRfVar',V],['LitVarI2',W,3],['GtVar',X],['NotVar',T],['CBoolVarNull'],['BranchT','end'],...set(1,B),'end'])[0],'If Not var_B0 > 3 Then');
});

test('one Variant is enough to keep a joined test as it is, on either side',()=>{
  const number=[['ILdRf',D],['LitI4',2],['GtI4']], joined=(...parts)=>text([...parts.flat(),['AndI4'],['BranchT','end'],...set(1,B),'end']);
  assert.deepEqual(joined(over,number),['If var_B0 > 3 And var_98 > 2 Then','Else','  var_8C = 1','End If']);
  assert.deepEqual(joined(number,over),['If var_98 > 2 And var_B0 > 3 Then','Else','  var_8C = 1','End If']);
  assert.deepEqual(joined(number,number),['If Not (var_98 > 2 And var_98 > 2) Then','  var_8C = 1','End If']);
});

test('typed numbers and texts are still turned round',()=>{
  assert.equal(text([['ILdRf',B],['LitI4',3],['GtI4'],['BranchT','end'],...set(1,D),'end'])[0],'If var_8C <= 3 Then');
  assert.equal(text([['ILdRf',B],['LitStr',0],['EqStr'],['BranchT','end'],...set(1,D),'end'],{strings:['x']})[0],'If var_8C <> "x" Then');
});

test('a call shown in front of its statement is marked when others ran before it',()=>{
  const early=[['FLdPr',A],['VCallFPR8',0x18],['CCyR4']], late=[['FLdRfVar',T],['FLdPr',A],['VCallFPR8',0x20]], end=[['FLdR8',T],['AddCy'],['CR8Cy'],['FStFPR8',D],['FLdFPR8',D],['FStFPR8',T]];
  const r=marks([...early,...late,...end]), at=r.findIndex(([l])=>/^var_88\.Method_20/.test(l));
  assert.ok(at>=0,JSON.stringify(r));
  assert.ok(r[at].includes('unproven-line'),JSON.stringify(r));
  // Alone in front of its statement it is in the right place.
  const alone=marks([['FLdFPR8',D],['CCyR4'],...late,...end]);
  assert.equal(alone.some(l=>l.includes('unproven-line')),false,JSON.stringify(alone));
});

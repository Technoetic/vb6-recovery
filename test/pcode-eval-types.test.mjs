// One row per instruction: the operator or function its name stands for and the
// types its name gives to the operands and to the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read} from './support/pcode.mjs';

const A=-0x88, D=-0x98, V=-0xB0, W=-0xC0;
const types={UI1:'Byte',I2:'Integer',I4:'Long',R4:'Single',R8:'Double',Cy:'Currency',Var:'Variant',Str:'String'};
const load={UI1:'FLdUI1',I2:'FLdI2',I4:'ILdRf',R4:'FLdFPR4',R8:'FLdFPR8',Cy:'FLdR8',Var:'FLdRfVar',Str:'ILdRf'};
const store={UI1:'FStUI1',I2:'FStI2',I4:'FStR4',R4:'FStFPR4',R8:'FStFPR8',Cy:'FStR8',Var:'FStVar',Str:'FStStr'};
// The line and the type of every variable; "or Date" behind a Double is no other type.
const facts=list=>{ const r=read([...list,['ExitProc']]);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);assert.deepEqual(r.doc.errors,[]);
  return [r.text.join('|'),Object.fromEntries(r.decl.map(l=>[l.match(/var_\w+/)[0],l.match(/ As (\w+)/)?.[1]||'']))]; };
const two=(mn,k,to)=>facts([[load[k],A],[load[k],D],k==='Var'?[mn+'Var',V]:[mn+(k==='R8'&&mn==='Pwr'?'R8R8':k)],[to,W]]);

test('an operator is the one its instruction names, for operands of the type it names',()=>{
  const rows={Add:['+','UI1 I2 I4 R4 R8 Cy Var'],Sub:['-','UI1 I2 I4 R4 Cy Var'],Mul:['*','UI1 I2 I4 R4 R8 Cy Var'],Div:['/','R8 Var'],IDv:['\\','UI1 I2 I4 Var'],
    Mod:['Mod','UI1 I2 I4 Var'],Pwr:['^','R8 Var'],Concat:['&','Str Var']};
  for (const [mn,[op,kinds]] of Object.entries(rows)) for (const k of kinds.split(' '))
    assert.deepEqual(two(mn,k,store[k]),['var_C0 = var_88 '+op+' var_98',{var_88:types[k],var_98:types[k],var_C0:types[k]}],mn+k);
});

test('a bitwise operator is the one its instruction names',()=>{
  // Two bytes may hold an Integer or a Boolean, so only the line counts here.
  const rows={And:'UI1 I4 Var',Or:'I2 I4 Var',Xor:'I4 Var',Eqv:'UI1 I4 Var',Imp:'UI1 I4 Var'};
  for (const [mn,kinds] of Object.entries(rows)) for (const k of kinds.split(' ')) assert.equal(two(mn,k,store[k])[0],'var_C0 = var_88 '+mn+' var_98',mn+k);
});

test('a comparison is the one its instruction names and gives a Boolean',()=>{
  const rows={Eq:'=',Ne:'<>',Lt:'<',Le:'<=',Gt:'>',Ge:'>='}, absent=['EqUI1','GtR8'];
  for (const [mn,op] of Object.entries(rows)) {
    for (const k of ['UI1','I2','I4','R4','R8','Cy','Str']) if (!absent.includes(mn+k)) assert.deepEqual(two(mn,k,'FStI2'),['var_C0 = var_88 '+op+' var_98',{var_88:types[k],var_98:types[k],var_C0:'Boolean'}],mn+k);
    // A Variant gives a Variant, because the result can be Null.
    assert.deepEqual(two(mn,'Var','FStVar'),['var_C0 = var_88 '+op+' var_98',{var_88:'Variant',var_98:'Variant',var_C0:'Variant'}],mn);
    const bool=facts([['FLdRfVar',A],['FLdRfVar',D],[mn+'VarBool'],['FStI2',W]]);
    assert.deepEqual(bool,['var_C0 = var_88 '+op+' var_98',{var_88:'Variant',var_98:'Variant',var_C0:'Boolean'}],mn);
    // The second operand of this form is a Double.
    assert.equal(facts([['FLdR8',A],['FLdFPR8',D],[mn+'CyR8'],['FStI2',W]])[0],'var_C0 = var_88 '+op+' var_98',mn);
  }
});

test('Like compares texts and Variants',()=>{
  for (const mn of ['Like','LikeText']) {
    assert.deepEqual(two(mn,'Str','FStI2'),['var_C0 = var_88 Like var_98',{var_88:'String',var_98:'String',var_C0:'Boolean'}]);
    assert.deepEqual(two(mn,'Var','FStVar'),['var_C0 = var_88 Like var_98',{var_88:'Variant',var_98:'Variant',var_C0:'Variant'}]);
  }
});

test('Between is a pair of comparisons with the lower limit first',()=>{
  for (const [k,mn,lit,lo,hi] of [['UI1','BetweenUI1',n=>['LitI2_Byte',n],'3','7'],['I2','BetweenI2',n=>['LitI2',n],'3','7'],['I4','BetweenI4',n=>['LitI4',n],'3','7'],['Cy','BetweenCy',n=>['LitCy4',n*10000],'3@','7@'],['Str','BetweenStr',n=>['LitStr',n===3?0:1],'"c"','"g"']]) {
    const r=read([[load[k],A],lit(3),lit(7),[mn],['FStI2',W],['ExitProc']],{strings:['c','g']});
    assert.deepEqual(r.text,[`var_C0 = var_88 >= ${lo} And var_88 <= ${hi}`],mn);
    assert.ok(r.decl.some(l=>l.startsWith('Dim var_88 As '+types[k])),r.decl.join());
  }
});

test('a function with an instruction of its own keeps its name and its type',()=>{
  const one=(mn,k,to)=>facts([[load[k],A],k==='Var'?[mn,V]:[mn],[to,W]]);
  const rows={Abs:'I2 I4 R4 Cy Var',Fix:'R8 Cy Var',Int:'R8 Cy Var'};
  for (const [name,kinds] of Object.entries(rows)) for (const k of kinds.split(' ')) assert.deepEqual(one('Fn'+name+k,k,store[k]),[`var_C0 = ${name}(var_88)`,{var_88:types[k],var_C0:types[k]}],name+k);
  for (const k of ['UI1','I4','R4','R8','Cy']) assert.deepEqual(one('FnSgn'+k,k,'FStI2'),['var_C0 = Sgn(var_88)',{var_88:types[k],var_C0:'Integer'}],k);
  for (const name of ['Len','LenB']) {
    assert.deepEqual(one('Fn'+name+'Str','Str','FStR4'),[`var_C0 = ${name}(var_88)`,{var_88:'String',var_C0:'Long'}]);
    assert.deepEqual(one('Fn'+name+'Var','Var','FStVar'),[`var_C0 = ${name}(var_88)`,{var_88:'Variant',var_C0:'Variant'}]);
  }
});

test('the minus sign and Not stand in front of their operand',()=>{
  const one=(mn,k)=>facts([[load[k],A],k==='Var'?[mn,V]:[mn],[store[k],W]]);
  for (const k of ['I2','I4','R4','R8']) assert.deepEqual(one('UMi'+k,k),['var_C0 = -var_88',{var_88:types[k],var_C0:types[k]}],k);
  for (const k of ['Cy','Var']) assert.equal(one('UMi'+k,k)[0],'var_C0 = -var_88',k);
  for (const k of ['UI1','I4','Var']) assert.equal(one('Not'+k,k)[0],'var_C0 = Not var_88',k);
  // A constant takes the sign itself.
  assert.equal(facts([['LitI4',5],['UMiI4'],['FStR4',W]])[0],'var_C0 = -5');
});

test('a conversion that a store makes by itself is not written, and names the type of its source',()=>{
  // instruction, load, store, type of the source, type of the target
  const rows=[['CI2I4','I4','I2'],['CI2Cy','Cy','I2'],['CI2UI1','UI1','I2'],['CI2Str','Str','I2'],['CI2Var','Var','I2'],['CI4UI1','UI1','I4'],['CI4Cy','Cy','I4'],['CI4Str','Str','I4'],['CI4Var','Var','I4'],
    ['CR4R4','R4','R4'],['CCyR4','R4','Cy'],['CCyVar','Var','Cy'],['CCyStr','Str','Cy'],['CStrUI1','UI1','Str'],['CStrI4','I4','Str'],['CStrR4','R4','Str'],['CStrCy','Cy','Str'],['CStrVar','Var','Str'],
    ['CUI1I4','I4','UI1'],['CUI1R4','R4','UI1'],['CUI1Cy','Cy','UI1'],['CUI1Var','Var','UI1'],['CUI1Str','Str','UI1']];
  for (const [mn,from,to] of rows) assert.deepEqual(facts([[load[from],A],[mn],[store[to],W]]),['var_C0 = var_88',{var_88:types[from],var_C0:types[to]}],mn);
  for (const [mn,from] of [['CBoolUI1','UI1'],['CBoolI4','I4'],['CBoolR4','R4'],['CBoolCy','Cy'],['CBoolVar','Var'],['CBoolStr','Str'],['CBoolVarNull','Var']])
    assert.deepEqual(facts([[load[from],A],[mn],['FStI2',W]]),['var_C0 = var_88',{var_88:types[from],var_C0:'Boolean'}],mn);
  assert.deepEqual(facts([['FLdFPR8',A],['CDateR8'],['FStFPR8',W]]),['var_C0 = var_88',{var_88:'Double',var_C0:'Date'}]);
  assert.deepEqual(facts([['FLdFPR8',A],['CStrDate'],['FStStr',W]]),['var_C0 = var_88',{var_88:'Date',var_C0:'String'}]);
});

test('a conversion function on a Variant is written with its name',()=>{
  const rows={Byte:'UI1',Int:'I2',Lng:'I4',Sng:'R4',Dbl:'R8',Cur:'Cy',Str:'Str'};
  for (const [name,k] of Object.entries(rows)) assert.deepEqual(facts([['FLdRfVar',A],['FnC'+name+'Var'],[store[k],W]])[0],`var_C0 = C${name}(var_88)`,name);
  assert.deepEqual(facts([['FLdRfVar',A],['FnCBoolVar'],['FStI2',W]]),['var_C0 = CBool(var_88)',{var_88:'',var_C0:'Boolean'}]);
  assert.deepEqual(facts([['FLdRfVar',A],['FnCDateVar'],['FStFPR8',W]]),['var_C0 = CDate(var_88)',{var_88:'',var_C0:'Date'}]);
});

test('a value that goes into a Variant keeps its type',()=>{
  for (const k of ['UI1','I2','I4','R4','R8','Cy','Str']) assert.deepEqual(facts([[load[k],A],['CVar'+k,V],['FStVar',W]]),['var_C0 = var_88',{var_88:types[k],var_C0:'Variant'}],k);
  assert.deepEqual(facts([['FLdI2',A],['CVarBoolI2',V],['FStVar',W]]),['var_C0 = var_88',{var_88:'Boolean',var_C0:'Variant'}]);
  assert.deepEqual(facts([['FLdFPR8',A],['CVarDate',V],['FStVar',W]]),['var_C0 = var_88',{var_88:'Date',var_C0:'Variant'}]);
  assert.deepEqual(facts([['ILdRf',A],['CVarAd',V],['FStVar',W]]),['var_C0 = var_88',{var_88:'Object',var_C0:'Variant'}]);
  // 4003h is the address of a Long, 6003h the address of an array of Longs.
  assert.equal(facts([['FLdRfVar',A],['CVarRef',V,0x4003],['FStVar',W]])[1].var_88,'Long');
  assert.notEqual(facts([['FLdRfVar',A],['CVarRef',V,0x6003],['FStVar',W]])[1].var_88,'Long');
  // An error value is made of the last two bytes.
  assert.equal(facts([['LitI4',0x800A07D0],['CVarErrI4',V],['FStVar',W]])[0],'var_C0 = CVErr(2000)');
});

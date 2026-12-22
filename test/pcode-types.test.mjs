import test from 'node:test';
import assert from 'node:assert/strict';
import {compareOption} from '../lib/options.mjs';
import {preamble} from '../lib/inventory.mjs';
import {declarationFor} from '../lib/prototypes.mjs';
import {readPCode} from '../lib/pcode.mjs';
import {read,runtime,session} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, V=-0x98, T=-0xB0, W=-0xC0;
const head=r=>preamble(r.s,{o:r.s.project.objects[0],name:'Main'}).slice(2);
const sub={kind:'Sub',scope:'Public',params:[],returns:'',basis:'record'};
const frame=(offsets,kind='Sub')=>({kind,scope:'Public',returns:'',basis:'frame',
  params:offsets.map(offset=>({name:'arg_'+offset.toString(16).toUpperCase(),type:'',byRef:true,optional:false,paramArray:false,default:undefined,offset}))});
const text=[['ILdRf',A],['ILdRf',B],['EqTextStr'],['FStI2',-0x92]], plain=[['ILdRf',A],['ILdRf',B],['LtStr'],['FStI2',-0x94]];
const quiet=s=>{ s.project.objects[0].methodNames=[];s.declaresFor=()=>[];return s; };

test('Option Compare follows the comparisons of the whole module', ()=>{
  assert.deepEqual(compareOption(),{line:'',flagged:[]});
  assert.deepEqual(compareOption({binary:[1]}),{line:'',flagged:[]});
  assert.deepEqual(compareOption({text:[1,2]}),{line:'Option Compare Text',flagged:[]});
  const both=compareOption({text:[1,2],binary:[3]});
  assert.match(both.line,/^' Option Compare is not settled/);
  assert.deepEqual(both.flagged,[1,2]);
  const lines=list=>{ const r=read([...list,['ExitProc']],{signature:sub});quiet(r.s);return [head(r),r.doc.lines.filter(l=>(l.issues||[]).includes('unproven-line')).map(l=>l.text)]; };
  assert.deepEqual(lines(text),[['Option Compare Text'],[]]);
  assert.deepEqual(lines(plain),[[],[]]);
  assert.deepEqual(lines([]),[[],[]]);
  const [first,flagged]=lines([...text,...plain]);
  assert.match(first[0],/^' Option Compare is not settled/);
  assert.deepEqual(flagged,['var_92 = var_88 = var_8C']);
});

test('a call names its compare mode where the module option would change it', ()=>{
  const find=[['LitI4',1],['ILdRf',A],['ILdRf',B],['LitI4',0],['FnInStr4'],['FStR4',-0x9C]];
  assert.deepEqual(read([...find,['ExitProc']]).text,['var_9C = InStr(var_88, var_8C)']);
  assert.equal(read([...text,...find,['ExitProc']]).text[1],'var_9C = InStr(1, var_88, var_8C, 0)');
});

test('a constant in a Variant keeps its type', ()=>{
  const single=Buffer.alloc(4);single.writeFloatLE(0.1);
  const put=[['LitVarI2',T,7],['LitVarI4',T,7],['LitVarI4',T,70000],['LitVarI4',T,-3],['LitVarI4',T,0x80000000],['LitVarI2',T,0x8000],['LitVarUI1',T,7],
    ['LitVarR4',T,single.readInt32LE()],['LitVarR8',T,0,0x401C0000],['LitVarR8',T,0,0x3FF80000],['LitVarCy',T,70000,0],['LitVar_TRUE',T]];
  const r=read([...put.flatMap(i=>[i,['FStVar',V]]),['ExitProc']]);
  assert.deepEqual(r.text.map(l=>l.replace('var_98 = ','')),['7','7&','70000','-3&','&H80000000','&H8000','CByte(7)','0.1!','7#','1.5','7@','True']);
  // A comparison asks for the value only.
  const c=read([['FLdRfVar',V],['LitVarI4',T,7],['EqVarBool'],['FStI2',-0x92],['ExitProc']]);
  assert.deepEqual(c.text,['var_92 = var_98 = 7']);
});

test('late-bound arguments keep the type of a constant', ()=>{
  const r=read([['LitVarI4',T,1],['PopAdLdVar'],['LitVarI2',W,2],['PopAdLdVar'],['FLdPr',A],['LateMemCall',0,2],['ExitProc']],{strings:['Add']});
  assert.deepEqual(r.text,['var_88.Add 1&, 2']);
});

test('Array that starts at 1 gives Option Base 1 and explicit lower bounds', ()=>{
  const call=[['LitI4',0],['LitI4',0],['FLdRfVar',-0xD0],['Redim',1,12,16,0],['LitVarI2',T,5],['LitI4',0],['ILdRf',-0xD0],['Ary1StVar'],
    ['FLdRfVar',-0xD0],['FLdRfVar',-0xE0],['ImpAdCallFPR4',0,8],['FLdRfVar',-0xD0],['Erase'],['FLdRfVar',-0xE0]];
  const list=rebase=>[...call,...rebase?[['ArrayRebase1Var']]:[],['FStVar',V],['LitI4',0],['LitI4',5],['FLdRfVar',A],['Redim',1,3,4,0],['FFreeVar',[-0xE0,-0xD0]],['ExitProc']];
  const one=read(list(true),{strings:[runtime('rtcArray')],signature:sub}), zero=read(list(false),{strings:[runtime('rtcArray')],signature:sub});
  assert.deepEqual(head({s:quiet(one.s)}),['Option Base 1']);
  assert.deepEqual(one.text,['var_98 = Array(5)','ReDim var_88(0 To 5)']);
  assert.deepEqual(head({s:quiet(zero.s)}),[]);
  assert.deepEqual(zero.text,['var_98 = Array(5)','ReDim var_88(5)']);
});

test('a header names the parameters whose type stays open', ()=>{
  const show=(list,offsets,kind)=>{ const signature=frame(offsets,kind), r=read(list,{signature});return [declarationFor(r.s.an.funcs[0]).header,signature.open]; };
  // Two bytes and eight bytes that are only copied.
  assert.deepEqual(show([['FLdI2',12],['FStI2',-0x92],['ExitProc']],[12]),
    ["Public Sub Work(ByVal arg_C As Integer) ' types inferred from the code; arg_C: Integer or Boolean",['arg_C: Integer or Boolean']]);
  assert.deepEqual(show([['FLdFPR8',12],['FStFPR8',V],['ExitProc']],[12,16])[1],['arg_C: Double or Date']);
  // Eight plain bytes that are stored are a Currency.
  assert.deepEqual(show([['FLdR8',12],['FStR8',V],['ExitProc']],[12,16]),["Public Sub Work(ByVal arg_C As Currency) ' types inferred from the code",[]]);
  // The limit of a loop has the type of its counter.
  const loop=[['LitI2_Byte',1],['CCyI2'],['FLdRfVar',V],['FLdR8',12],['ForCy',T,'after'],'body',['FLdRfVar',V],['NextStepCy',T,'body'],'after',['ExitProc']];
  assert.match(show(loop,[12,16])[0],/ByVal arg_C As Currency\) ' types inferred from the code$/);
  const days=[['FLdFPR8',12],['FLdRfVar',V],['FLdFPR8',12],['LitI2_Byte',10],['CR8I2'],['AddR8'],['CDateR8'],['ForR8',T,'after'],'body',['FLdRfVar',V],['NextStepR8',T,'body'],'after',['ExitProc']];
  assert.match(show(days,[12,16])[0],/ByVal arg_C As Date\) ' types inferred from the code$/);
  // An object nothing is called on can be of any class.
  assert.deepEqual(show([['ILdRf',12],['FStAd',B],['ILdRf',B],['FStAd',-0x90],['ExitProc']],[12])[1],['arg_C: Object, class not recorded']);
  // Arithmetic decides.
  assert.deepEqual(show([['FLdI2',12],['LitI2_Byte',2],['MulI2'],['FStI2',-0x92],['ExitProc']],[12])[1],[]);
});

test('the call of a Declare shows what goes by value', ()=>{
  const {s,f}=session([['LitI4',5],['FLdRfVar',B],['ImpAdCallFPR4',0,8],['ILdRf',12],['ILdRf',12],['ImpAdCallFPR4',0,8],['ExitProc']],{strings:[{va:0x402700}],signature:sub});
  s.an.declareStubs.set(0x402700,{func:'Copy',lib:'kernel32'});
  assert.deepEqual(readPCode({s,cp:'cp1252'},f).doc.lines.filter(l=>l.kind!=='decl').map(l=>l.text),['Copy var_8C, ByVal 5','Copy ByVal arg_C, ByVal arg_C']);
  // A ByRef parameter that is only passed on: its slot holds the address.
  const p=(name,byRef,offset)=>({name,type:'Long',byRef,optional:false,paramArray:false,default:undefined,offset});
  const on=session([['ILdRf',16],['ILdRf',12],['ImpAdCallFPR4',0,8],['ExitProc']],{strings:[{va:0x402700}],signature:{...sub,params:[p('n',true,12),p('m',false,16)]}});
  on.s.an.declareStubs.set(0x402700,{func:'Copy',lib:'kernel32'});
  assert.deepEqual(readPCode({s:on.s,cp:'cp1252'},on.f).doc.lines.map(l=>l.text),['Copy arg_C, ByVal arg_10']);
  s.project.objects[0].methodNames=[];
  s.declaresFor=()=>['Private Declare Function Copy Lib "kernel32" (...)'];
  assert.match(head({s}).at(-1),/^' In the calls ByVal marks a value\./);
});

test('Put and Get flag a variable that is not fully known', ()=>{
  const file=v=>[['LitI2_Byte',1],['FLdRfVar',v],['LitI4',12],['PutRec3']];
  const r=read([...file(V),['ExitProc']]);
  assert.deepEqual(r.text,['Put #1, , var_98']);
  assert.deepEqual(r.decl,["Dim var_98 ' record of 12 bytes"]);
  assert.ok(r.issues.includes('unproven-line'));
  const known=read([['LitI4',7],['FStR4',A],['LitI2_Byte',1],['FLdRfVar',A],['LitI4',4],['PutRec3'],['ExitProc']]);
  assert.deepEqual(known.text,['var_88 = 7','Put #1, , var_88']);
  assert.ok(!known.issues.includes('unproven-line'));
  const fixed=read([['LitI2_Byte',1],['FLdRfVar',V],['LitI4',8],['PutRecFxStr3'],['ExitProc']]);
  assert.deepEqual(fixed.decl,['Dim var_98 As String * 8']);
  assert.ok(!fixed.issues.includes('unproven-line'));
});

test('a local without a type says why', ()=>{
  const r=read([['FLdRfVar',V],['FLdRfVar',-0xA8],['CopyBytes',0],['ExitProc']]);
  assert.ok(r.decl.every(l=>/ ' /.test(l)),r.decl.join());
});

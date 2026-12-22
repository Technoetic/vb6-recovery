// A statement that becomes part of another line takes its mark along: a jump that
// turns into End If or ElseIf, a second test of a Case, a line number, a lower bound.
import test from 'node:test';
import assert from 'node:assert/strict';
import {structure} from '../lib/pcode-structure.mjs';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, T=-0xA0, V=-0xB0, R=-0xD0, L=-0xE0;
const marks=lines=>lines.filter(l=>l.kind!=='decl').map(l=>['  '.repeat(Math.max(0,l.indent-1))+l.text,...l.issues||[]]);
const shown=items=>marks(structure(items));
const s=(va,text,more)=>({op:'stmt',va,text,...more}), jmp=(va,to,more)=>({op:'goto',va,to,...more});
// Goes to another place when cond holds; the source line says the opposite.
const iff=(va,cond,not,to,more)=>({op:'if',va,cond,not,to,...more});
const mark={issues:['dispatch']};

test('the jump of an If that only leaves keeps its mark',()=>{
  const items=more=>[iff(1,'a','b',3),jmp(2,5,more),s(3,'x = 1'),s(4,'x = 2'),s(5,'y = 1')];
  assert.deepEqual(shown(items()),[['If a Then'],['  x = 1'],['  x = 2'],['End If'],['y = 1']]);
  assert.ok(shown(items({number:70})).some(([t])=>/^\s*70\b/.test(t)),JSON.stringify(shown(items({number:70}))));
  const kept=shown(items(mark));
  assert.equal(kept.filter(l=>l.includes('dispatch')).length,1,JSON.stringify(kept));
  assert.deepEqual(kept.filter(([t])=>/ = /.test(t)).map(([t])=>t.trim()),['x = 1','x = 2','y = 1']);
});

test('ElseIf is only written when the jump in front of it has no mark and no number',()=>{
  const items=more=>[iff(1,'p','a',4),s(2,'x = 1'),jmp(3,7,more),iff(4,'q','b',7),s(5,'x = 2'),s(7,'y = 1')];
  assert.deepEqual(shown(items()),[['If a Then'],['  x = 1'],['ElseIf b Then'],['  x = 2'],['End If'],['y = 1']]);
  const nested=(...head)=>[['If a Then'],['  x = 1'],head,['  If b Then'],['    x = 2'],['  End If'],['End If'],['y = 1']];
  assert.deepEqual(shown(items(mark)),nested('Else','dispatch'));
  assert.deepEqual(shown(items({number:70})),nested('70 Else'));
});

const choose=(second,end)=>[s(1,'var_9C = v'),iff(2,'var_9C = 1','var_9C <> 1',4),iff(3,'var_9C <> 2','var_9C = 2',6,second),s(4,'x = 1'),jmp(5,8,end),
  iff(6,'var_9C <> 3','var_9C = 3',8),s(7,'x = 2'),s(8,'y = 1')];
const cases=(first,...end)=>[['Select Case v'],['  Case 1, 2',...first],['    x = 1'],...end,['  Case 3'],['    x = 2'],['End Select'],['y = 1']];
test('every test of a Case passes its mark on to the one line',()=>{
  assert.deepEqual(shown(choose()),cases([]));
  assert.deepEqual(shown(choose(mark)),cases(['dispatch']));
});

test('the number on the jump behind a Case is printed',()=>{
  assert.deepEqual(shown(choose(undefined,{number:70})),cases([],['    70']));
});

test('a line number and its statement keep the marks of both',()=>{
  assert.deepEqual(shown([{op:'line',va:1,number:10,...mark},s(1,'x = 1',{issues:['unknown-argument']}),s(2,'y = 1')]),[['10 x = 1','dispatch','unknown-argument'],['y = 1']]);
});

test('a value that Option Base 1 would move is marked when it is no Array',()=>{
  const all=(list,options)=>marks(read([...list,['ExitProc']],options).doc.lines);
  assert.deepEqual(all([['LitVarI2',V,5],['ArrayRebase1Var'],['FStVar',T]]),[['var_A0 = 5','unproven-line']]);
});

test('Array without the shift is VBA.Array in a module with Option Base 1',()=>{
  // The compiler shifts the bounds of Array(...), never those of VBA.Array(...).
  const made=(n,to,shift)=>[['LitI4',0],['LitI4',0],['FLdRfVar',R],['Redim',1,12,16,0],['LitVarI2',T,n],['LitI4',0],['ILdRf',R],['Ary1StVar'],
    ['FLdRfVar',R],['FLdRfVar',L],['ImpAdCallFPR4',0,8],['FLdRfVar',R],['Erase'],['FLdRfVar',L],...(shift?[['ArrayRebase1Var']]:[]),['FStVar',to],['FFreeVar',[L,R]]];
  const r=read([...made(5,-0x100,true),...made(6,-0x110,false),['ExitProc']],{strings:[runtime('rtcArray')]});
  assert.deepEqual(r.text,['var_100 = Array(5)','var_110 = VBA.Array(6)']);
  assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);
});

test('GoSub comes back, so it does not end a Case',()=>{
  // Behind it the value is compared with 3 as well, which no Case after a Case does.
  const items=choose(), at=items.findIndex(i=>i.va===5);
  items[at]={op:'gosub',va:5,to:8};
  const lines=shown(items).map(([t])=>t.trim()), first=lines.findIndex(t=>t.startsWith('GoSub')), test=lines.findIndex(t=>/\b3\b/.test(t));
  assert.ok(first>=0 && test>first,lines.join('\n'));
  assert.ok(!lines.includes('Case 3') || lines.slice(first,test).some(t=>t==='End Select'),lines.join('\n'));
});

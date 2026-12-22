// A block keyword stands for exactly the jumps that form it. Each sequence here
// misses the shape of For, Select Case or If by one jump.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, E=-0x9C, T=-0xA0;
const lines=list=>read([...list,['ExitProc']]);
const store=(n,to)=>[['LitI4',n],['FStR4',to]];
const label=/^Label_[0-9A-F]+$/;

test('a For that leaves for another place than behind its Next is no For',()=>{
  const loop=exit=>[['LitI4',1],['FLdRfVar',A],['LitI4',3],['ForI4',T,exit],'body',['ILdRf',A],['FStR4',B],['FLdRfVar',A],['NextI4',T,'body'],'near',...store(7,B),'far',...store(8,C)];
  assert.deepEqual(lines(loop('near')).text,['For var_88 = 1 To 3','  var_8C = var_88','Next var_88','var_8C = 7','var_90 = 8']);
  // With no repetition this one skips var_8C = 7, which no For can say.
  const r=lines(loop('far'));
  assert.deepEqual(r.text,["' For var_88 = 1 To 3 (its Next was not found)",'var_8C = var_88',"' Next var_88 (its For was not found)",'var_8C = 7','var_90 = 8']);
  assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),['untranslated-instruction','untranslated-instruction']);
});

test('a test that jumps to another test is no part of a Case',()=>{
  const is=(n,mn,to)=>[['ILdRf',E],['LitI4',n],['EqI4'],[mn,to]];
  const choose=first=>[['ILdRf',A],['FStR4',E],...is(1,'BranchT',first),...is(2,'BranchT','body'),'third',...is(3,'BranchF','next'),'body',...store(1,B),'next',...store(2,C)];
  assert.deepEqual(lines(choose('body')).text,['Select Case var_88','  Case 1, 2, 3','    var_8C = 1','End Select','var_90 = 2']);
  // 1 is compared with 3 again and never reaches the body.
  const {text}=lines(choose('third'));
  assert.equal(text[0],'var_9C = var_88');
  assert.ok(!text.some(l=>/\bCase\b/.test(l)),text.join('\n'));
  assert.ok(text.includes('If var_9C = 3 Then'),text.join('\n'));
});

test('a jump to a label that the source must have is a GoTo',()=>{
  const skip=[['ILdRf',A],['BranchF','go'],['Branch','trap'],'go',...store(1,B),'trap',...store(2,B)];
  assert.deepEqual(lines(skip).text,['If var_88 = 0 Then','  var_8C = 1','End If','var_8C = 2']);
  const {text}=lines([['OnErrorGoto','trap'],...skip]), name=text[0].replace('On Error GoTo ','');
  assert.match(name,label);
  assert.deepEqual(text.slice(1),['If var_88 Then','  GoTo '+name,'End If','var_8C = 1',name+':','var_8C = 2']);
});

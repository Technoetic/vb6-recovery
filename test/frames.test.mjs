import test from 'node:test';
import assert from 'node:assert/strict';
import {frameEdges,splitFrames} from '../lib/frames.mjs';
import {alternatives,incomingEdges,chooseAlternative} from '../lib/alternatives.mjs';
import {writeViewer} from '../lib/report.mjs';
import {restore} from '../lib/review.mjs';

const imm=v=>({t:'i',v}), reg=r=>({t:'r',r,sz:4});
const inst=(va,mn,...ops)=>({va,mn,ops});
const int=inst(9,'je',{t:'j',v:14});
const at={start:10,insns:[inst(10,'call',{t:'m',disp:20}),inst(11,'add',reg('esp'),imm(16))],succ:[]};
const words=[imm(0),imm(7),reg('eax'),reg('ecx')].map((op,i)=>inst(i+1,'push',op));
const parent={start:1,insns:[...words,int],succ:[10,14]};
const find=(...blocks)=>frameEdges({blocks},{iatNames:new Map([[20,'__vbaLateIdCallLd']])});
test('split-frame recovery requires a complete header, one parent and the right import',()=>{
  assert.equal(find(parent,at).get(10).member,7);
  const missing={...parent,insns:parent.insns.slice(1)};
  assert.equal(find(missing,at).size,0);
  assert.equal(find(parent,at,{...parent,start:2}).size,0);
  assert.equal(find({...parent,insns:[inst(0,'push',imm(2)),...missing.insns]},at).size,0);
  // A push in front of the four words belongs to something else.
  assert.equal(find({...parent,insns:[inst(0,'push',imm(2)),...parent.insns]},at).get(10).member,7);
  assert.equal(find(parent,{...at,insns:[inst(10,'call',{t:'m',disp:23}),at.insns[1]]}).size,0);
  const frames=new Map([[10,{value:'var_14 = item.DispID_7',site:find(parent,at).get(10),rule:'split-frame'}]]);
  const line={text:'?.Value = ?.?',va:10,kind:'code'};
  const rec=restore([line],{frames,targets:new Set(),calls:new Map()});
  assert.equal(rec.body[0].text,frames.get(10).value);
  assert.equal(rec.body[0].raw,line.text);
  assert.equal(rec.changes[0][1],'split-frame');
});
test('a repaired late call is taken only when the second reading says just what its frame says',()=>{
  const read=(...texts)=>{
    class Printer {
      localsBottom=-100;
      predsOf() { return [1]; }
      dispName() { return ''; }
      slotName(n) { return 'var_'+(-n).toString(16).toUpperCase(); }
      execBlock(b,st) {
        if (b.start!==1) return;
        const frame=[{k:'sp',o:-20},{k:'v',n:'item'},{k:'c',v:7},{k:'c',v:0}];
        Object.assign(st,{esp:-40,slots:new Map(frame.map((v,i)=>[-40+4*i,v])),pushes:[-40]});
      }
      run() {
        for (const b of [parent,at]) this.execBlock(b,{esp:0,slots:new Map(),pushes:[]});
        return {header:'Sub A()',errors:[],lines:texts.map(text=>({va:10,kind:'code',text}))};
      }
    }
    const s={an:{iatNames:new Map([[20,'__vbaLateIdCallLd']])}}, doc={header:'Sub A()',errors:[],lines:[{va:10,text:'?.Value = ?.?'}]};
    return [...splitFrames(s,{va:1},{blocks:[parent,at]},doc,Printer)].map(([va,fix])=>[va,fix.value]);
  };
  for (const text of ['var_14 = item.DispID_7','var_14 = item.DispID_7()']) assert.deepEqual(read(text),[[10,text]]);
  for (const text of ['var_14 = item.DispID_8','var_14 = other.DispID_7','var_18 = item.DispID_7','var_14 = item.DispID_7(1)','?.Value = ?.?']) assert.deepEqual(read(text),[],text);
  assert.deepEqual(read('var_14 = item.DispID_7','var_14 = item.DispID_7'),[]);
});
test('unconfirmed reconstructions require a unique forward edge and a single readable candidate',()=>{
  const base={text:'x = ?',raw:'x = ?',va:10,kind:'code'};
  const suggestions=[{kind:'code',text:'x = ready'}];
  assert.equal(incomingEdges([parent,at]).get(10),1);
  assert.equal(incomingEdges([parent,at,{...parent,start:2}]).get(10),null);
  assert.equal(incomingEdges([{...parent,start:30},at]).get(10),null);
  assert.equal(chooseAlternative(base,suggestions).after,0);
  assert.equal(chooseAlternative(base,[...suggestions,...suggestions]),undefined);
  assert.equal(chooseAlternative(base,[{kind:'code',text:'x = eax'}]),undefined);
  assert.equal(chooseAlternative({...base,manual:true},suggestions),undefined);
  assert.equal(chooseAlternative(base,[{kind:'code',text:'x = 1\nEnd'}]),undefined);
});
test('a suggested edit stays outside the source and cannot end an HTML element',()=>{
  const proposals=new Map([[1,{parent:'0x12',edit:{text:'x = "</pre><img src=x>"'}}]]);
  let page='';
  writeViewer({put:(_,html)=>page=html},'Test.bas',['x = ?'],[],proposals);
  assert.match(page,/x = \?/);
  assert.match(page,/&lt;img src=x&gt;/);
  assert.doesNotMatch(page,/<img src=x>/);
  assert.match(page,/Review candidate/);
});

test('a core result without the session wrapper footer still yields an independent suggestion',()=>{
  class Alternate {
    succ=new Map([[1,[10,14]]]);
    predsOf() { return [1]; }
    execBlock(b,st) { if (b.start===1) st.slots.set(-12,42); }
    run() {
      const state=()=>({esp:-12,slots:new Map(),fpu:[],pushes:[]});
      this.execBlock(parent,state());
      const selected=state();
      this.execBlock(at,selected);
      return {header:'Sub F()',errors:[],lines:[{kind:'code',va:10,text:'x = '+selected.slots.get(-12)}]};
    }
  }
  const doc={header:'Sub F()',footer:'End Sub',errors:[]};
  const s={an:{},img:{isMapped:()=>false}};
  const flow={blocks:[parent,at],byVA:new Map([[10,10]])};
  const body=[{id:1,text:'x = ?',raw:'x = ?',va:10,kind:'code'}];
  const alt=alternatives(s,{},flow,doc,body,Alternate);
  assert.equal(alt.get(1).text,'x = 42');
  assert.equal(body[0].text,'x = ?');
});

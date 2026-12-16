import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeRegisters,zeroArgumentFix,zeroArgumentSites} from '../lib/arguments.mjs';
import {bindEvents,codepage,decodeName,encodeReview,preflight,openProject,retryForm} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {restore} from '../lib/review.mjs';

const reg=r=>({t:'r',r,sz:4});
const imm=v=>({t:'i',v});
const mem=disp=>({t:'m',disp});
const ins=(va,mn,...ops)=>({va,mn,ops});
const block=(start,insns,...succ)=>({start,insns,succ});
const imported=(va=1,r='esi',i=100)=>ins(va,'mov',reg(r),mem(i));
const an={iatNames:new Map([[100,'__vbaLateIdCallLd'],[104,'__vbaLateIdCall']]),thunks:new Map([[102,'__vbaLateIdCallLd']])};
const tail=(count=0,member=10,bytes=24,call=reg('esi'))=>[
  ins(10,'push',imm(count)),ins(11,'push',imm(member)),ins(12,'push',reg('ecx')),ins(13,'push',reg('eax')),
  ins(14,'call',call),ins(15,'add',reg('esp'),imm(bytes)),
];
const sites=(...blocks)=>zeroArgumentSites({blocks},an);
test('stack cleanup is not accepted as the sole measure of arity',()=>{
  const msg='x = ctl.DispID_A(?, ?)';
  const hints=sites(block(1,[imported(),...tail()]));
  const hit=hints.get(14);
  assert.equal(hit.bytes,24);
  const result=restore([{text:msg,va:14}],{nullary:hints,targets:new Set(),calls:new Map()});
  assert.equal(result.body[0].text,'x = ctl.DispID_A()');
  assert.equal(result.arguments[0].site.zero,10);
  for (const s of ['ctl.DispID_B(?, ?)','ctl.DispID_A(?)','ctl.DispID_A(1, ?)','ctl.DispID_A(?, ?) + ctl.DispID_A(?, ?)']) {
    assert.equal(zeroArgumentFix(s,hit),undefined);
  }
  assert.equal(sites(block(1,[imported(),...tail(1)])).size,0);
  assert.equal(sites(block(1,[imported(),...tail(0,10,16)])).size,0);
  assert.equal(sites(block(1,[...tail(0,10,24,mem(100))])).size,1);
  assert.equal(sites(block(1,[...tail(0,10,24,{t:'j',v:102})])).size,1);
  assert.equal(zeroArgumentSites({isPCode:true},an).size,0);
});

test('all predecessor paths must identify the same imported helper',()=>{
  const end=block(10,tail());
  const start=block(1,[imported()],3,6);
  const left=block(3,[ins(3,'movsx',reg('eax'),mem(32))],10);
  assert.equal(sites(start,left,block(6,[],10),end).size,1);
  for (const clash of [imported(6,'esi',104),ins(6,'pop',reg('esi')),ins(6,'mov',reg('si'),imm(1)),
    ins(6,'xchg',reg('ecx'),reg('esi')),ins(6,'rep movsd')]) {
    assert.equal(sites(start,left,block(6,[clash],10),end).size,0);
  }
  assert.equal(sites(block(1,[],3,6),block(3,[imported(3)],10),block(6,[],10),end).size,0);
  const get=runtimeRegisters([block(1,[],2),block(2,[imported(6)],2)],an.iatNames);
  assert.equal(get('esi',2,4),undefined);
});

function bind(arity=2,arrayIndex=0,shift=9,ambiguous=false) {
  const clsid='{10000000-1234-0000-0000-000000000000}';
  const eventGuid='{20000000-1234-0000-0000-000000000000}';
  const ctl={name:'Control',className:'Sheet',eventCount:1+shift,eventGuid,events:[{targetVA:1,slot:shift}]};
  const f={va:1,ctl:'Control',kind:'event',name:'Control_Event9',obj:0,argBytes:4*(1+arity)};
  const type={clsid,name:'Sheet',events:['Select'],eventParams:[['Cell As Long']]};
  const desc={guid:clsid,name:'Sheet',raw:[eventGuid]};
  const s={project:{objects:[{name:'FormA',index:0,controls:[ctl]}],components:ambiguous?[desc,desc]:[desc]},
    forms:new Map([[0,{controls:[{...ctl,arrayIndex}]}]]),pcode:new Map(),
    an:{funcs:[f],funcByVA:new Map([[1,f]])}};
  return {rows:bindEvents(s,[type]),f};
}
test('event mappings require a single layout, arity agreement and array index handling',()=>{
  const a=bind();
  assert.equal(a.rows[0].at(-1),'bound');
  assert.equal(a.f.name,'Control_Select');
  assert.deepEqual(a.f.eventParams,['Index As Integer','Cell As Long']);
  assert.equal(bind(1).rows[0].at(-1),'arity-mismatch');
  assert.equal(bind(1).f.name,'Control_Event9');
  assert.equal(bind(1,null,0).rows[0].at(-1),'bound');
  assert.equal(bind(2,0,4).rows.length,0);
  assert.equal(bind(2,0,9,true).rows.length,0);
});

test('form retries cannot remove or swap existing controls',()=>{
  const controls=[{name:'Check1',typeCode:5,cId:7,partial:true}];
  const original={controls,errors:['incomplete'],frm:'one'};
  const accepted={controls:[{...controls[0],partial:false}],errors:[],frm:'three'};
  const skip={controls:[{...controls[0],name:'Other',partial:false}],errors:[],frm:'two'};
  const parse=(_img,_p,_o,_cp,_decode,variant)=>variant===1?skip:accepted;
  const s={forms:new Map()},g={o:{index:0},form:original,file:'form.frm'};
  retryForm(s,g,'cp949',{forms:()=>assert.fail('Swapped control accepted')},()=>skip);
  assert.equal(g.form,original);
  const audit=[];
  retryForm(s,g,'cp949',{forms:(...r)=>audit.push(r)},parse);
  assert.equal(g.form,accepted);
  assert.equal(s.forms.get(0),accepted);
  assert.deepEqual(audit,[['form.frm',2,1,1,1,0,1,0]]);
});

test('CJK text round-trips when bytes are valid, with explicit loss lines otherwise',()=>{
  assert.equal(codepage(1042),'cp949');
  assert.equal(codepage(1042,'cp932'),'cp932');
  assert.equal(codepage(0,'auto',['shift_jis']),'cp932');
  const x=encodeReview('한글','cp949');
  assert.deepEqual(x.losses,[]);
  assert.equal(decodeName(x.bytes.toString('latin1'),'cp949'),'한글');
  assert.deepEqual(encodeReview('ASCII\r\n한글\r\n','cp1252').losses,[2]);
  assert.throws(()=>codepage(0,'guess'),{code:'OPTION'});
});

test('real core decompiles both synthetic parser fixtures with no loadable section',()=>{
  for (const mode of ['pcode','native']) {
    const data=example(mode);
    assert.equal(data.readUInt32LE(0x98+16),0);
    assert.equal(data.readUInt32LE(0x98+224+36)&0x20000000,0);
    const {s}=openProject(data);
    assert.equal(s.project.isPCode,mode==='pcode');
    assert.equal(s.an.funcs.length,1);
    assert.match(s.decompile(s.an.funcs[0].va).header,/Quantity/);
  }
});

test('invalid headers and incomplete tables stop before analysis',()=>{
  assert.throws(()=>preflight(Buffer.from('hello')),{code:'FORMAT'});
  for (const [off,val] of [[60,0xffffffff],[0x84,0x8664],[0x98,0x20b],[0x98+224+16,0xffffffff],[0x600+0x30,0xffffffff]]) {
    const buf=example();buf.writeUInt32LE(val,off);
    assert.throws(()=>preflight(buf),e=>['FORMAT','NOT_VB'].includes(e.code));
  }
  const other=example();other.fill(0,0x200,0x204);
  assert.throws(()=>preflight(other),{code:'NOT_VB'});
});

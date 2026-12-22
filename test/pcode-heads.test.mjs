// What surrounds the statements of a procedure: the result that its last
// instruction names, the heading, the declarations of variables, and the ways
// control can take through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {graph,moduleHead,sharedDeclarations,readPCode,optionsOf} from '../lib/pcode.mjs';
import {Variable} from '../lib/pcode-frame.mjs';
import {decode} from '../lib/pcode-decode.mjs';
import {assemble,code,data,read,rtmi,session} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, V=-0xB0;
const head=r=>[r.doc.header.replace('Public ',''),...r.text];

test('the last instruction names the type and the place of the result',()=>{
  const two=[['LitI2',7],['FStI2',-0x86]], one=[['LitI2_Byte',7],['FStUI1',-0x86]], four=[['LitI4',7],['FStR4',A]], eight=[['LitCy',15000,0],['FStR8',B]], any=[['LitVarI2',V,1],['FStVar',-0x94]];
  for (const [store,exit,type,value] of [[two,['ExitProcI2'],'Integer','7'],[one,['ExitProcUI1'],'Byte','7'],[eight,['ExitProcCy'],'Currency','1.5@'],[any,['ExitProcCb',16],'Variant','1'],[any,['ExitProcCbStack',16],'Variant','1'],
    [one,['ExitProcCbHresult',0xC,1],'Byte','7'],[two,['ExitProcCbHresult',0xC,2],'Integer','7'],[four,['ExitProcCbHresult',0xC,4],'Long','7'],[eight,['ExitProcCbHresult',0xC,8],'Currency','1.5@'],[any,['ExitProcCbHresult',0xC,16],'Variant','1']])
    for (const kind of ['Module','Class']) assert.deepEqual(head(read([...store,exit],{kind})),[`Function Work() As ${type}`,'Work = '+value],exit.join());
  assert.deepEqual(head(read([['LitStr',0],['FStStrCopy',A],['ExitProcStr']],{strings:['a']})),['Function Work() As String','Work = "a"']);
  assert.equal(head(read([['LitI4',7],['FStR4',A],['ExitProcR4']]))[0],'Function Work() As Single');
  // A record as the result lies where the instruction says.
  assert.deepEqual(head(read([['LitI4',7],['FStR4',-0x90],['LitI4',8],['FStR4',B],['ExitProcFrameCb',-0x90,8]])),['Function Work()','Work.m_0 = 7','Work.m_4 = 8']);
});

test('a plain exit has a result only in a module, and only when it is never read',()=>{
  const list=[['LitI4',7],['FStR4',A]], back=[['ILdRf',A],['FStR4',B]], first=(items,options)=>read(items,options).doc.header;
  assert.equal(first([...list,['ExitProc']]),'Public Function Work() As Long');
  assert.equal(first([...list,...back,['ExitProc']]),'Public Sub Work()');
  assert.equal(first([...list,['FLdRfVar',A],['FStR4',B],['ExitProc']]),'Public Sub Work()');
  assert.equal(first([...list,['ExitProc']],{kind:'Class'}),'Public Sub Work()');
  assert.equal(first([...list,['ExitProcHresult']]),'Public Sub Work()');
  assert.equal(first([['ExitProc']]),'Public Sub Work()');
});

test('a record of the procedure decides over what the code looks like',()=>{
  const list=[['LitI4',7],['FStR4',A]], of=(kind,exit,more={})=>{ const r=read([['ILdRf',B],['BranchF','x'],exit,'x',...list,exit],{signature:{kind,scope:'Private',params:[],returns:'',basis:'type-record',...more},kind:more.object||'Module'});
    return [r.doc.header,r.doc.footer,r.text.find(l=>/Exit/.test(l)).trim(),r.text.at(-1)]; };
  assert.deepEqual(of('Sub',['ExitProc']),['Private Sub Work()','End Sub','Exit Sub','var_88 = 7']);
  assert.deepEqual(of('Function',['ExitProc'],{returns:'Long'}),['Private Function Work() As Long','End Function','Exit Function','Work = 7']);
  assert.deepEqual(of('Property Get',['ExitProc'],{returns:'Long',scope:'Friend'}),['Friend Property Get Work() As Long','End Property','Exit Property','Work = 7']);
  assert.deepEqual(of('Property Let',['ExitProcHresult'],{object:'Class'}),['Private Property Let Work()','End Property','Exit Property','var_88 = 7']);
  assert.deepEqual(of('Property Set',['ExitProcHresult'],{object:'Class'}),['Private Property Set Work()','End Property','Exit Property','var_88 = 7']);
  assert.equal(read([['ExitProcCbHresult',0xC,4]],{signature:{kind:'Function',scope:'Public',params:[],returns:'Long()',basis:'type-record'},kind:'Class'}).doc.header,'Public Function Work() As Long()');
});

test('the heading shows how each parameter is passed',()=>{
  const params=[{name:'a',type:'Long',byRef:false,offset:8},{name:'b',type:'String',byRef:true,offset:0xC},{name:'c',type:'',byRef:true,offset:0x10}];
  assert.equal(read([['ExitProc']],{signature:{kind:'Sub',scope:'Public',params,returns:'',basis:'type-record'}}).doc.header,'Public Sub Work(ByVal arg_8 As Long, arg_C As String, arg_10)');
});

// A declaration for one variable of a module, with only what the test gives it.
const declared=(more,votes=[],before)=>{
  const {s}=session([['ExitProc']]), v=new Variable('global_403010',more);
  for (const [t,w] of votes) v.vote(t,w);
  before?.(s);
  return moduleHead(s,0,'cp1252',new Map([[0x403010,v]])).map(l=>l.replace('Public global_403010',''));
};
test('a declaration says the type and how sure it is',()=>{
  const list={kind:'builtin',name:'Collection'}, half=t=>declared({},[[t,0.5]])[0];
  assert.deepEqual(['Integer','Boolean','Double','Date','Currency','Long','String'].map(half),
    [" As Integer ' or Boolean"," As Boolean ' or Integer"," As Double ' or Date"," As Date ' or Double"," As Currency ' type not proven"," As Long ' type not proven"," As String ' type not proven"]);
  for (const [more,want] of [[{known:'Integer'},' As Integer'],[{}," ' type not recorded"],[{fixed:10},' As String * 10'],[{asNew:'Collection'},' As New Collection'],
    [{cls:list},' As Collection'],[{cls:list,guess:true}," As Collection ' or Object"],[{cls:list,guess:true,typed:true},' As Collection'],[{cls:list,guess:true,late:true,known:'Object'},' As Object'],[{cls:list,late:true,typed:true,known:'Object'},' As Collection'],
    [{known:'Object',loose:true}," As Object ' class not recorded"],[{known:'Object',loose:true,late:true},' As Object'],
    [{record:true,bytes:12}," ' record of 12 bytes"],[{record:true}," ' record, type not recorded"]]) assert.deepEqual(declared(more),[want],JSON.stringify(more));
  assert.deepEqual(declared({},[['Long',1]]),[' As Long']);
});

test('a declaration of an array gives its bounds and its elements',()=>{
  for (const [more,want] of [[{isArray:true,element:'Long'},'() As Long'],[{isArray:true,elementVote:'Long'},"() As Long ' type not proven"],[{isArray:true},"() ' element type not recorded"],
    [{array:{bounds:[[0,9]]},element:'Long'},'(9) As Long'],[{array:{bounds:[[0,9],[1,3]]},element:'String'},'(9, 1 To 3) As String'],[{array:{bounds:[[-1,9]]}},"(-1 To 9) ' element type not recorded"],
    [{records:true,elementBytes:8,isArray:true},"() ' elements of 8 bytes"],[{array:{bounds:[[0,3]],size:12}},"(3) ' elements of 12 bytes"]]) assert.deepEqual(declared(more),[want],JSON.stringify(more));
});

test('the fields that the code uses make a Type',()=>{
  const cells=(...list)=>new Map(list.map(([off,more,vote])=>{ const c=new Variable('m',more);if (vote) c.vote(vote,0.5);return [off,c]; }));
  const type=(bytes,...list)=>declared({record:true,bytes,cells:cells(...list)});
  const all=[[0,{known:'Byte'}],[2,{known:'Integer'}],[4,{known:'Long'}],[8,{known:'Double'}],[16,{known:'Variant'}],[32,{fixed:4,known:'String'}],[40,{known:'String'}]];
  assert.deepEqual(type(44,...all),["Public Type Record_1 ' 44 bytes, only the fields that the code uses",'    m_0 As Byte','    m_2 As Integer','    m_4 As Long','    m_8 As Double','    m_10 As Variant','    m_20 As String * 4','    m_28 As String','End Type',' As Record_1 \' record of 44 bytes']);
  // The fields stand in the order of their places, each with what is open about it.
  assert.deepEqual(type(16,[8,{},'Date'],[4,{},'Long'],[0,{},'Integer'],[2,{},'Boolean']).slice(1,5),["    m_0 As Integer ' or Boolean","    m_2 As Boolean ' or Integer","    m_4 As Long ' type not proven","    m_8 As Date ' or Double"]);
  // Fields that overlap, stand between two places, end behind the record or have no size give no Type.
  const none=bytes=>[` ' record of ${bytes} bytes`];
  assert.deepEqual(type(8,[0,{known:'Double'}],[4,{known:'Long'}]),none(8));
  assert.deepEqual(type(8,[2,{known:'Long'}]),none(8));
  assert.deepEqual(type(8,[1,{known:'Integer'}]),none(8));
  assert.deepEqual(type(8,[4,{known:'Double'}]),none(8));
  assert.deepEqual(type(8,[0,{known:'Table'}]),none(8));
  assert.deepEqual(type(8,[0,{isArray:true,known:'Long'}]),none(8));
  assert.equal(type(8,[0,{known:'Double'}]).length,4);
  assert.equal(type(12,[4,{known:'Double'}]).length,4);
});

test('the names of controls and other names are not declared again',()=>{
  const all=(name,more={})=>{ const {s}=session([['ExitProc']]);s.project.objects[0].controls=[{name:'global_403020'}];return moduleHead(s,0,'cp1252',new Map([[0x403010,new Variable(name,{known:'Long',...more})]])); };
  assert.deepEqual(all('global_403010'),['Public global_403010 As Long']);
  assert.deepEqual(all('m_10'),['Public m_10 As Long']);
  assert.deepEqual([all('global_403020'),all('Total'),all('global_403010x')],[[],[],[]]);
  assert.deepEqual(all('Total',{placed:true}),['Public Total As Long']);
});

test('variables of a module stand in the order of its data, once for each procedure that uses them',()=>{
  const {s,f}=session([['LitI4',7],['ImpAdStR4',1],['ImpAdLdI4',0],['FStR4',A],['ExitProcHresult']],{strings:[{va:data+0x10},{va:data+0x0C}]});
  readPCode({s,cp:'cp1252'},f);readPCode({s,cp:'cp1252'},f);
  const first=sharedDeclarations(s,0);
  assert.deepEqual(first.map(l=>l.match(/global_\w+/)[0]),['global_40300C','global_403010']);
  // Without reading the procedure before, the result is the same.
  const again=session([['LitI4',7],['ImpAdStR4',1],['ImpAdLdI4',0],['FStR4',A],['ExitProcHresult']],{strings:[{va:data+0x10},{va:data+0x0C}]});
  assert.deepEqual(sharedDeclarations(again.s,0),first);
  assert.deepEqual(sharedDeclarations(s,7),[]);
});

test('cleanup records name module data that no code uses',()=>{
  // Text at 0, an object at 8, a Variant at 10h, a fixed array of two Long rows at 20h.
  const {s}=session([['ExitProc']],{fill:w=>{ w.u16(0x405100,12+3*4,0x40,0,3);[[0,1],[8,3],[0x10,2]].forEach(([off,kind],k)=>{ w.u16(0x40510C+4*k,off);w.u8(0x40510E+4*k,kind,0); }); }});
  assert.deepEqual(sharedDeclarations(s,0),['Public global_403000 As String',"Public global_403008 As Object ' class not recorded",'Public global_403010 As Variant']);
});

test('control leaves each block the way its last instruction says',()=>{
  // Each block: its instructions, then the numbers of the blocks that can follow.
  const flow=list=>{ const g=graph(decode(assemble(list),code).insns,{va:code}), at=new Map(g.blocks.map((b,k)=>[b.start,k]));
    for (const b of g.blocks) for (const i of b.insns) assert.equal(g.byVA.get(i.va),b.start);
    return [...g.blocks.map(b=>[b.insns.map(i=>i.mn).join(' '),b.succ.map(v=>at.get(v)).join(' '),b.tail||'']),g.exits,[...g.targets].map(v=>at.get(v)).join(' ')]; };
  const step=[['LitI4',1],['FStR4',A]], text='LitI4 FStR4', out=['ExitProc','','return'];
  assert.deepEqual(flow([['ILdRf',A],['BranchF','x'],...step,'x',['ExitProc']]),[['ILdRf BranchF','2 1',''],[text,'2',''],out,1,'2']);
  assert.deepEqual(flow(['t',...step,['Branch','t'],['ExitProc']]),[[text+' Branch','0',''],out,1,'0']);
  assert.deepEqual(flow([['Gosub','s'],['ExitProc'],'s',...step,['Return']]),[['Gosub','2 1','gosub'],out,[text+' Return','','local-return'],1,'2']);
  assert.deepEqual(flow([['LitI2',1],['OnGoto',['a','b']],['ExitProc'],'a',...step,'b',['ExitProc']]),[['LitI2 OnGoto','2 3 1',''],out,[text,'3',''],out,2,'2 3']);
  assert.deepEqual(flow([['LitI2',1],['OnGosub',['a']],['ExitProc'],'a',['Return']]),[['LitI2 OnGosub','2 1',''],out,['Return','','local-return'],1,'2']);
  // A handler can start anywhere behind On Error. Resume with a label goes there, Resume Next (FFFE) and Resume (FFFF) name no place.
  assert.deepEqual(flow([['OnErrorGoto','h'],...step,['ExitProc'],'h',['Resume','r'],'r',['Resume',0xFFFE],['Resume',0xFFFF],['ExitProc']]),
    [['OnErrorGoto','2 1',''],[text+' ExitProc','','return'],['Resume','3',''],['Resume','',''],['Resume','',''],out,2,'2 3']);
  assert.deepEqual(flow([['OnErrorGoto',0xFFFF],['ExitProc']]),[['OnErrorGoto ExitProc','','return'],1,'']);
  for (const mn of ['End','Stop']) assert.deepEqual(flow([[mn],['ExitProc']])[0].slice(0,2),[mn,'']);
  // Both ways to one place count once; a jump out of the procedure leads nowhere.
  assert.deepEqual(flow([['ILdRf',A],['BranchF','x'],'x',['ExitProc']]),[['ILdRf BranchF','1',''],out,1,'1']);
  assert.deepEqual(flow([['Branch',0x500],['ExitProc']]),[['Branch','',''],out,1,'']);
  assert.deepEqual(flow([['ILdRf',A],['BranchT','x'],['ExitProc'],'x',['ExitProcI2']]),[['ILdRf BranchT','2 1',''],out,['ExitProcI2','','return'],2,'2']);
});

test('one module can have Option Base 1 and another not',()=>{
  const {s}=session([['LitI2',1],['ExitProc']]);
  assert.deepEqual(optionsOf(s,0),{text:false,mixed:false,base:false,lines:[]});
  assert.deepEqual(optionsOf(s,5),{text:false,mixed:false,base:false,lines:[]});
  const with1=session([['ArrayRebase1Var',V,V],['ExitProc']]);
  assert.deepEqual([optionsOf(with1.s,0),optionsOf(with1.s,1).base],[{text:false,mixed:false,base:true,lines:['Option Base 1']},false]);
  assert.equal(rtmi,0x404000);
});

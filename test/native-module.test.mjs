import test from 'node:test';
import assert from 'node:assert/strict';
import {declareTemporaries,markComparisons,merged,optionCompare} from '../lib/native-module.mjs';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';

const folder=workspace('vb6-native-module-');
const say=(c,text)=>c.push(c.image.text(text)).runtime('rtcKillFiles');
// Me.m_34 = 5: load the object, then write through it.
const field=(c,offset,value)=>c.load('eax',8).raw(0xc7,0x40,offset,value,0,0,0);
const cell=(c,at,value)=>c.raw(0xc7,5).value(at).raw(value,0,0,0);
const head=r=>file=>{
  const lines=r.read('review-utf8/'+file).split('\r\n');
  return lines.slice(lines.findIndex(l=>l.startsWith("' Recovered"))+1,lines.findIndex(l=>/^' 0x/.test(l))).filter(Boolean);
};
// What the engine says about the types is put into its answer by name. The
// file keeps no name for a procedure of a module; "*" stands for those.
const typed=answers=>s=>{
  const decompile=s.decompile.bind(s);
  s.decompile=va=>{const doc=decompile(va);doc.fields=answers[s.an.funcByVA.get(va).name]||answers['*']||[];return doc;};
};

test('evidence of all procedures adds up to one type or to none',()=>{
  const q=(type,sure=true,array=false)=>({type,sure,array});
  assert.deepEqual(merged([]),{type:'',sure:false,array:false});
  assert.deepEqual(merged([q('Integer',false),q('Boolean')]),{type:'Boolean',sure:true,array:false});
  assert.deepEqual(merged([q('Long',false),q('String')]),{type:'String',sure:true,array:false});
  assert.deepEqual(merged([q('Object'),q('Listener')]),{type:'Listener',sure:true,array:false});
  assert.deepEqual(merged([q('Integer',false),q('',false)]),{type:'Integer',sure:false,array:false});
  for (const clash of [[q('Long'),q('Single')],[q('Double',false),q('Long')],[q('Integer',false),q('Long',false)]]) {
    assert.equal(merged(clash).type,'');
    assert.equal(merged(clash).clash,true);
  }
  // The pointer of an array looks like a number; a proven number is no array.
  assert.deepEqual(merged([q('Long',false),q('Byte',true,true)]),{type:'Byte',sure:true,array:true});
  assert.deepEqual(merged([q('Long'),q('Byte',true,true)]),{type:'',sure:false,array:true,clash:true});
});

function project() {
  const b=new ImageBuilder({title:'Heads'}), [count,flag]=[b.cell(),b.cell()];
  b.object({name:'Main',methods:[{name:'First',body:c=>say(cell(cell(c.enter(),count,1),flag,1),'one').leave()}]});
  b.object({name:'Ring',kind:'Class',methods:[
    {name:'Draw',body:c=>say(field(field(c.enter(),0x34,5),0x38,6),'two').leave(4)},
    {name:'Clear',body:c=>say(field(cell(c.enter(),count,2),0x34,0),'three').leave(4)}]});
  return b.build();
}
test('every variable of a native module is declared once, by its owner, in front of the procedures',()=>{
  const r=recoverImage(folder,'heads',project(),{},typed({
    '*':[{name:'Main_var_0',type:'Long',sure:true}],
    Draw:[{name:'m_34',type:'Integer',sure:false},{name:'m_38',type:'Double',sure:true}],
    Clear:[{name:'m_34',type:'Integer',sure:false},{name:'m_38',type:'Long',sure:true}]}));
  assert.match(r.body('Draw').join('\n'),/^m_34 = 5\nm_38 = 6$/m);
  assert.deepEqual(head(r)('Main.bas'),["' Names like Main_var_0 are not the original ones.",
    'Public Main_var_0 As Long',"Private Main_var_4 As Variant ' type not known"]);
  assert.deepEqual(head(r)('Ring.cls'),["' Names like m_34 are not the original ones.",
    "Private m_34 As Integer ' or Boolean","Private m_38 As Variant ' type not known, the procedures disagree"]);
  // The flags belong to the lines of the head, not to a procedure.
  const rows=r.table('issues').filter(q=>/declaration$/.test(q.kind) && !q.procedure);
  assert.deepEqual(rows.map(q=>[q.file,r.line(q.file,+q.line).split(' ')[1],q.kind]),[
    ['Main.bas','Main_var_4','incomplete-declaration'],['Ring.cls','m_34','inferred-declaration'],['Ring.cls','m_38','incomplete-declaration']]);
  assert.equal(r.flags('Draw').some(k=>/declaration/.test(k) && k!=='inferred-declaration'),false);
});
test('without evidence a declaration says that the type is not known',()=>{
  const r=recoverImage(folder,'silent',project());
  assert.deepEqual(head(r)('Ring.cls').slice(1),["Private m_34 As Variant ' type not known","Private m_38 As Variant ' type not known"]);
  assert.equal(r.report.flaggedDeclarations,4);
});
test('the cleanup list of the file decides, a class name from the code completes it',()=>{
  const b=new ImageBuilder({title:'Records'}), [text,item,once]=[b.cell(),b.cell(),b.cell()];
  b.object({name:'Main',methods:[{name:'First',body:c=>say(cell(cell(c.enter(),text,1),item,1),'one').leave()}]});
  b.object({name:'Ring',kind:'Class',methods:[{name:'Draw',body:c=>say(cell(c.enter(),once,1),'two').leave(4)}]});
  // Size, size of the data, count and flags, then offset, kind (1 text, 3 object).
  const list=b.put(b.reserve(20),[20,0,16,0,0,0,2,0,0,0,0,0, 0,0,1,0, 4,0,3,0]);
  const r=recoverImage(folder,'records',b.build(),{},s=>{
    const [main,ring]=s.project.objects;
    main.publicBytesVA=list;
    // The static variable of a class method lies in a block of the class.
    ring.moduleStaticVA=once;
    s.an.globals.set(once,'Ring_var_0');
    typed({'*':[{name:'Main_var_0',type:'Long',sure:false},{name:'Main_var_4',type:'Ring',sure:true}],Draw:[{name:'Ring_var_0',type:'Byte',sure:true}]})(s);
  });
  assert.deepEqual(head(r)('Main.bas').slice(1),['Private Main_var_0 As String','Private Main_var_4 As Ring']);
  assert.deepEqual(head(r)('Ring.cls').slice(1),['Private Ring_var_0 As Byte']);
  assert.equal(r.report.flaggedDeclarations,0);
});

test('text comparisons give the module its option line, and a mixture flags the text ones',()=>{
  const compared=name=>(c,b)=>say(c.load('eax',-0x20).push('eax').push(b.text('a')).runtime(name).raw(0x85,0xc0).jump('skip','ne'),'same').label('skip');
  const make=(...names)=>{
    const b=new ImageBuilder({title:'Texts'});
    b.object({name:'Sorter',kind:'Class',methods:names.map((n,i)=>({name:'Test'+i,body:c=>compared(n)(c.enter(),b).leave(4)}))});
    b.object({name:'Main',methods:[{key:'Loose',body:c=>say(c.enter(),'module').leave()}]});
    return b.build();
  };
  const text=recoverImage(folder,'text',make('__vbaStrTextCmp','__vbaVarTextTstEq'));
  assert.deepEqual(head(text)('Sorter.cls'),['Option Compare Text']);
  assert.deepEqual(head(text)('Main.bas'),[]);
  const plain=recoverImage(folder,'binary',make('__vbaStrCmp'));
  assert.deepEqual(head(plain)('Sorter.cls'),[]);
  const both=recoverImage(folder,'mixed',make('__vbaStrTextCmp','__vbaStrCmp'));
  assert.deepEqual(head(both)('Sorter.cls'),[]);
  assert.ok(both.flags('Test0').includes('unproven-line'));
  assert.equal(both.table('issues').some(q=>q.kind==='unproven-line' && /If /.test(both.line(q.file,+q.line))),true);
  assert.deepEqual([[true,false],[true,true],[false,true],[false,false]].map(([text,binary])=>optionCompare({text,binary})),['Text','mixed','','']);
});
test('under Option Compare Text a search without a compare argument is marked',()=>{
  const doc={lines:[{text:'x = InStr(a, b)',va:1},{text:'y = InStr(1, a, b, vbTextCompare)',va:2},{text:'z = "InStr("',va:3}]};
  markComparisons(doc,'Text',[]);
  assert.deepEqual(doc.lines.map(l=>l.issues),[['unproven-line'],undefined,undefined]);
});

test('values that the engine only numbers are declared where they are used',()=>{
  const doc={lines:[{text:'tmp2 = tmp10 + 1',va:1,indent:1},{text:'Kill "tmp3"',va:2,indent:1}]};
  declareTemporaries(doc);
  assert.deepEqual(doc.lines.map(l=>l.text.split(" '")[0]),['Dim tmp2 As Variant','Dim tmp10 As Variant','','tmp2 = tmp10 + 1','Kill "tmp3"']);
  const mixed={lines:[{text:'Dim var_4 As Long',indent:1,kind:'decl'},{text:'',indent:1},{text:'tmp1 = var_4',va:1,indent:1}]};
  declareTemporaries(mixed);
  assert.equal(mixed.lines[1].text.startsWith('Dim tmp1 As Variant'),true);
  assert.deepEqual(mixed.lines[1].issues,['inferred-declaration']);
  assert.equal(mixed.lines[2].text,'');
});
test('a type that the code leaves open is noted at its Dim line',()=>{
  const doc={lines:[{text:"Dim var_4 As Double  ' or Date",kind:'decl'},{text:"Dim var_8 As Variant  ' type not known",kind:'decl',issues:['encoding-loss']},{text:'Dim var_C As Long',kind:'decl'},{text:"' a remark",kind:'comment'}]};
  declareTemporaries(doc);
  assert.deepEqual(doc.lines.map(l=>l.issues),[['inferred-declaration'],['encoding-loss','inferred-declaration'],undefined,undefined]);
});

// No text of the analysed file may become code of the recovered source. Every
// string of three projects is replaced by a text that would start a statement,
// one at a time and all at once, and the written files are read as VB splits them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {changedNames,cleanLibrary,cleanMembers,cleanName,decodeName,decodeNames,engine,holdsChanged,openProject} from '../lib/engine.mjs';
import {decompile} from '../lib/decompile.mjs';
import {call,show} from '../lib/pcode-expr.mjs';
import {recoverProject} from '../lib/recover.mjs';
import {checkEngine,quote} from '../lib/files.mjs';
import {ImageBuilder,word} from './support/image.mjs';
import {nameRuntime} from '../lib/runtime-names.mjs';
import {assemble} from './support/pcode.mjs';
import {csv,workspace} from './support/run.mjs';

const temp=workspace('vb6-text-');
const options={system:false,libs:[],libraryDirs:[],resources:true,encoding:'auto'};
const attacks=['Go: Zq9 "C:\\*.*" \'','Go\nZq9 1\n','Go\rZq9 1\r','Go\u0085Zq9 1\u0085','Go" : Zq9 1 : x = "','Go() : Zq9 : \'','Go.x Zq9, 1',
  "'\r\nZq9 1\r\n",'Rem\nZq9 1','Zq9 1','1End','1Rem','_'];
// These two characters do not fit into a byte, so only a wide text can hold them.
const wide=['Go\u2028Zq9 1\u2028','Go\u2029Zq9 1'];

// What is left of a line without its strings and its comment.
function code(line) {
  let out='', quoted=false;
  for (let i=0;i<line.length;i++) {
    if (line[i]==='"') { quoted=!quoted;out+=' '; }
    else if (quoted) continue;
    else if (line[i]==="'" || /^Rem\b/i.test(line.slice(i)) && /(?:^|:)\s*$/.test(out)) break;
    else out+=line[i];
  }
  return out;
}
// 1End reads as a line number and a statement, and _ continues the line.
const asWord=/(?<![\p{L}\p{N}\p{M}_])(?:Zq9|1End|1Rem|_)(?![\p{L}\p{N}\p{M}_])/u;
function escaped(dir) {
  const found=[];
  for (const copy of ['raw-utf8','review-utf8',...fs.readdirSync(dir).filter(n=>n.startsWith('vb6-'))]) {
    for (const file of fs.readdirSync(path.join(dir,copy))) {
      const old=copy.startsWith('vb6-'), text=fs.readFileSync(path.join(dir,copy,file),old?'latin1':'utf8');
      text.split(old?/\r\n|[\n\r]/:/\r\n|[\n\r\u0085\u2028\u2029]/).forEach((line,i)=>{
        if (asWord.test(code(line))) found.push(copy+'/'+file+':'+(i+1)+': '+line);
      });
    }
  }
  return found;
}

const kill=(c,b)=>c.push(b.text('note.txt')).runtime('rtcKillFiles');
// name() stands for every string that the file holds.
function native(name) {
  const b=new ImageBuilder({title:name('Shop'),lcid:1033});
  const steps=b.numbers([b.ansi(name('steps'))]);
  const record=b.put(b.reserve(0x24),[1<<2,0,...word(0x1d),0xff,0xff,0,0,0,0,0,0,0,0,3,0x60,...word(steps&0xffff),...word(steps>>>16),...Array(12).fill(0),0x1e,8]);
  const work=b.object({name:name('Work'),kind:'Class',methods:[{key:'Spin',name:name('Spin'),body:c=>c.leave(8)}]});
  b.number(work.info+0xc,b.numbers([0,work.info,0xffffffff,0,0,0,b.numbers([record]),0,0,0,0,0,0,0,0,0]));
  const late=(c,text)=>c.push(0).push(text).load('eax',-0x20).push('eax').runtime('__vbaLateMemCall').drop(12);
  b.object({name:name('Tidy'),kind:'Class',methods:[
    {key:'Start',name:name('Start'),body:c=>late(late(c.enter(),b.ansi(name('Refresh'))),b.text(name('Reload'))).leave(4)},
    {key:'Again',name:name('Again'),body:c=>kill(c.enter(),b).push(b.text(name('Title text'))).runtime('rtcKillFiles').leave(4)}]});
  const stub=b.put(b.reserve(16,'code',16),[0xa1,0,0,0,0,0xc3]);
  b.object({name:name('Main'),methods:[{key:'Loose',body:c=>c.enter().push(1).move('eax',stub).raw(0xff,0xd0).leave()}]});
  b.object({name:name('Entry'),kind:'Form',controls:[{name:name('Go'),className:'CommandButton',id:2,events:{Click:c=>kill(c.enter(),b).leave(4)}},
    {name:name('Grid'),className:'TextBox',id:3,events:{Change:c=>kill(c.enter(),b).leave(4)}}]});
  return {bytes:b.build(),stub};
}
function interpreted(name) {
  const b=new ImageBuilder({title:name('Shop'),lcid:1033,pcode:true});
  const entry=b.put(b.reserve(16,'code',16),[0xba,0,0,0,0,0xc3]);
  const run=assemble([['ImpAdCallFPR4',1,0],['ExitProc']]);
  const late=assemble([['FLdPr',-0x78],['LateMemCall',0,0],['LitVarI2',-0x88,5],['PopAdLdVar'],['FLdPr',-0x78],['LateMemSt',2],
    ['LitVarI2',-0x88,5],['PopAdLdVar'],['FLdPr',-0x78],['LateMemNamedCall',0,1,[3]],['LitStr',4],['FStStrCopy',-0x7c],['ExitProc']]);
  const constants=[b.text(name('Refresh')),entry,b.text(name('Size')),b.text(name('Key')),b.text(name('Title text'))];
  b.object({name:name('Main'),constants,methods:[{key:'Run',name:name('Run'),body:[...run]},{key:'Late',name:name('Late'),body:[...late]}]});
  b.object({name:name('Tidy'),kind:'Class',constants,methods:[{key:'Clear',name:name('Clear'),body:{bytes:[0x14],argumentBytes:4}}]});
  b.object({name:name('Entry'),kind:'Form',constants,methods:[{key:'Go_Click',name:name('Go')+'_Click',body:{bytes:[0x14],argumentBytes:4}}],controls:[{name:name('Go'),className:'CommandButton',id:2}]});
  b.later.push(()=>b.number(entry+1,b.at('Late')+late.length));
  return {bytes:b.build(),stub:0};
}
// The strings that these images have no place for: a form, Declare statements,
// a hosted control and the texts of the project.
function fill(s, name, stub) {
  const p=s.project, d={index:0,va:1,type:0,lib:name('user32'),func:name('Beep'),entryVA:1};
  Object.assign(p,{projectDescription:name('About'),projectHelpFile:name('shop.hlp'),projectExeName:name('shop')});
  p.declares.push(d);
  if (stub) { s.an.declareStubs.set(stub,d);s.an.xrefs.set(stub,s.an.funcs.map(f=>({from:f.va,func:f.va,kind:'call'}))); }
  p.components.push({index:0,va:1,guid:'{11111111-2222-3333-4444-555555555555}',file:name('dial.ocx'),libName:name('Dials')+'.'+name('Dial'),name:name('Dial'),raw:['{99999999-2222-3333-4444-555555555555}']});
  const o=p.objects.find(q=>q.kind==='Form'), one=t=>t.replace(/[\x00-\x1f\x7f]/g,'_');
  const controls=[['Entry','VB.Form'],['Go','VB.CommandButton'],['Grid','VB.TextBox'],['Knob',one(name('Dials')+'.'+name('Dial'))]]
    .map(([n,className],i)=>({name:one(name(n)),className,cId:i,typeCode:0,props:[],pictures:[],children:[]}));
  s.forms.set(o.index,{controls,errors:[],byId:new Map(),codepage:'windows-1252',
    frm:['VERSION 5.00',...controls.map((c,i)=>(i?'   ':'')+'Begin '+c.className+' '+c.name+(i?'\r\n   End':'')),'End',''].join('\r\n')});
}
let runs=0;
function run(build, name=n=>n) {
  const {bytes,stub}=build(name), {s,cp}=openProject(bytes,options), dir=path.join(temp,'run-'+(++runs));
  fill(s,name,stub);
  decodeNames(s,cp);
  fs.mkdirSync(dir);
  const report=recoverProject({s,cp},{engine:checkEngine(),input:'0'.repeat(64),size:bytes.length},dir,options);
  const read=file=>fs.readFileSync(path.join(dir,file),'utf8');
  return {s,dir,report,read,rows:JSON.parse(read('inventory.json')).procedures,table:key=>csv(read('evidence/'+key+'.csv'))};
}
function names(build) {
  const seen=new Set();
  run(build,n=>{ seen.add(n);return n; });
  return [...seen];
}

for (const [title,build] of [['native',native],['P-Code',interpreted]]) {
  test(title+': no string of the file stands as code, one at a time and all at once',()=>{
    const list=names(build);
    assert.ok(list.length>14,list.join());
    list.forEach((target,i)=>{
      for (const attack of [attacks[i%attacks.length],attacks[(i+3)%attacks.length],attacks.at(-1-i%3)]) {
        const r=run(build,n=>n===target?attack:n);
        assert.deepEqual(escaped(r.dir),[],target+' = '+JSON.stringify(attack));
      }
    });
    for (const attack of attacks) assert.deepEqual(escaped(run(build,()=>attack).dir),[],JSON.stringify(attack));
    for (const attack of wide) assert.deepEqual(escaped(run(build,n=>/^(?:Refresh|Reload|Size|Key|Title text)$/.test(n)?attack:n).dir),[],JSON.stringify(attack));
  });
}

test('letters of every code page stay as they are, other signs become _ and different names stay different',()=>{
  const s={}, {codec}=engine();
  for (const [cp,text] of [['cp949','계산기'],['cp932','表示'],['cp932','ソート'],['cp936','计算器'],['cp950','功能'],['cp1252','Größe'],['cp1251','Счёт'],['cp874','บัญชี']]) {
    const stored=codec.encode(text,cp).toString('latin1');
    assert.equal(cleanName(s,decodeName(stored,cp)),text,cp);
  }
  assert.deepEqual(changedNames(s),[]);
  assert.deepEqual(['a b','a-b','a b','A-B','a\nb'].map(n=>cleanName(s,n)),['a_b','a_b_2','a_b','A_B_2','a_b']);
  assert.ok(holdsChanged(s,'Call A_B(1)'));
  assert.ok(!holdsChanged(s,'Call a_c(1)'));
});

test('a changed name marks its procedures and has a row with the stored name',()=>{
  const r=run(native,n=>n==='Go'?attacks[0]:n), [row]=r.rows.filter(q=>q.name.startsWith('Go__Zq9'));
  assert.ok(row.issues.includes('embedded-control'),row.issues.join());
  assert.deepEqual(r.table('diagnostics').filter(d=>d.source==='name').map(d=>d.message),
    ["Go__Zq9__C________ stands for a name that VB does not allow: "+attacks[0]]);
  assert.equal(run(native).report.findings['embedded-control'],undefined);
  // The table of the used libraries and the form name the class of a control alike.
  const dial=run(native,n=>n==='Dials'?'My Dials':n);
  assert.ok(Object.values(dial.table('components')[0]).includes('My_Dials.Dial'),JSON.stringify(dial.table('components')));
  assert.match(dial.read('review-utf8/Entry.frm'),/Begin My_Dials\.Dial Knob/);
  const late=run(interpreted,n=>n==='Refresh'?attacks[0]:n);
  assert.ok(late.rows.find(q=>q.name==='Late').issues.includes('embedded-control'));
});

test('a procedure whose name is a statement of VB gets a _, a control and a member of another library keep it',()=>{
  const words={Go:'Loop',Spin:'stop',Beep:'Close',Refresh:'Close',Reload:'Print'}, r=run(native,n=>words[n]||n);
  const all=['raw-utf8','review-utf8'].map(d=>fs.readdirSync(path.join(r.dir,d)).map(f=>r.read(d+'/'+f)).join('\n'));
  for (const text of all) {
    assert.match(text,/Private Sub Loop_Click\(/);
    assert.match(text,/Public (?:Sub|Function) stop_\(/);
    assert.match(text,/^ +Begin VB\.CommandButton Loop\r?$/m);
    assert.ok(!/\bstop\(/i.test(text));
  }
  const [declared]=r.s.project.declares;
  assert.deepEqual([declared.func,declared.symbol],['Close_','Close']);
  assert.deepEqual(r.table('diagnostics').filter(d=>d.source==='name').map(d=>d.message.split(' ')[0]).sort(),['Close_','stop_']);
  // A control of the same name follows its procedure, and so does the name of its handler.
  const both=run(native,n=>n==='Go'||n==='Spin'?'End':n);
  assert.match(both.read('review-utf8/Entry.frm'),/Begin VB\.CommandButton End_\r?\n[^]*Private Sub End__Click\(/);
  // Behind a dot such a word is the name of a member.
  const late=run(native,n=>n==='Refresh'?'Close':n==='Reload'?'Print':n);
  assert.match(late.read('review-utf8/Tidy.cls'),/\.Close\b[^]*\.Print\b/);
  assert.deepEqual(late.table('diagnostics').filter(d=>d.source==='name'),[]);
});

test('a handler follows the control with the longest name that fits',()=>{
  // The name that the control would get belongs to a procedure already.
  const r=run(native,n=>n==='Grid'?'Go_A b':n==='Spin'?'Go_A_b':n);
  assert.match(r.read('review-utf8/Entry.frm'),/Begin VB\.TextBox Go_A_b_2\r?\n[^]*Private Sub Go_A_b_2_Change\(/);
});

test('the names of a type library follow the same rule, and those of the bundled ones already do',()=>{
  for (const attack of [...attacks,...wide]) {
    const tl=cleanLibrary({},{name:attack,types:[{name:attack,impls:[{name:attack}],funcs:[{name:attack,ret:attack,params:[{name:attack,type:attack}]}]}]},'cp1252');
    assert.ok(!/[^\p{L}\p{N}\p{M}_".:[\]{},*()?]/u.test(JSON.stringify(tl)),JSON.stringify(tl));
  }
  const s={};
  for (const k of Object.values(engine().INTERFACES_BY_NAME)) for (const l of k.byOffset.values()) for (const m of l) cleanName(s,m.name,true);
  assert.deepEqual(changedNames(s),[]);
  // Real libraries have names with a _ in front. A digit starts none.
  const named=n=>cleanLibrary({},{name:n,types:[{name:n,funcs:[]}]},'cp1252').types[0].name;
  assert.deepEqual(['_Connection','_9','9a','_'].map(named),['_Connection','n_9','n9a','n_']);
});

test('a name that does not start with a letter gets one, with the mark and the row of every changed name',()=>{
  assert.deepEqual(['1End','1Rem','_','_lopen','\u0e31a','End','n1End','','가1','é_'].map(n=>cleanName({},n)),['n1End','n1Rem','n_','n_lopen','n\u0e31a','End','n1End','','가1','é_']);
  for (const [stored,name] of [['1End','n1End'],['1Rem','n1Rem'],['_','n_']]) {
    const told=r=>r.table('diagnostics').filter(d=>d.source==='name').map(d=>d.message), row=[name+' stands for a name that VB does not allow: '+stored];
    const at=(r,n)=>r.rows.find(q=>q.name===n).issues.includes('embedded-control');
    const run1=run(native,n=>n==='Spin'?stored:n);
    assert.match(run1.read('review-utf8/Work.cls'),new RegExp('Public (?:Sub|Function) '+name+'\\('));
    assert.ok(at(run1,name));
    assert.deepEqual(told(run1),row);
    const control=run(native,n=>n==='Go'?stored:n);
    assert.match(control.read('review-utf8/Entry.frm'),new RegExp('Begin VB\\.CommandButton '+name+'\\r\\n[^]*Private Sub '+name+'_Click\\('));
    assert.ok(at(control,name+'_Click'));
    assert.deepEqual(told(control),row);
    const called=run(interpreted,n=>n==='Late'?stored:n);
    assert.match(called.read('review-utf8/Main.bas'),new RegExp('^ +'+name+'\\r?$','m'));
    assert.ok(at(called,'Run'));
    for (const [build,procedure] of [[native,'Start'],[interpreted,'Late']]) {
      const late=run(build,n=>n===(build===native?'Reload':'Refresh')?stored:n);
      assert.match(late.read('review-utf8/'+(build===native?'Tidy.cls':'Main.bas')),new RegExp('\\.'+name+'(?![\\p{L}\\p{N}_])','u'));
      assert.ok(at(late,procedure));
      assert.deepEqual(told(late),row);
    }
    const [d]=run(native,n=>n==='Beep'?stored:n).s.project.declares;
    assert.deepEqual([d.func,d.symbol],[name,stored]);
  }
});

test('only the file of a module gets another name for the sake of Windows or its length',()=>{
  const long='Module'+'x'.repeat(50);
  for (const [stored,file] of [['Resources','_Resources'],['Con','_Con'],['Aux','_Aux'],[long,long.slice(0,46)]]) {
    const r=run(interpreted,n=>n==='Main'?stored:n);
    assert.match(r.read('review-utf8/'+file+'.bas'),new RegExp('^Attribute VB_Name = "'+stored+'"\\r?$','m'));
    assert.ok(r.read('review-utf8/Project.vbp').split('\r\n').includes('Module='+stored+'; '+file+'.bas'));
    assert.deepEqual([r.table('objects')[0].originalName,r.report.findings['embedded-control'],r.report.flaggedDeclarations],[stored,undefined,0]);
    assert.equal(run(interpreted,n=>n==='Shop'?stored:n).read('review-utf8/Project.vbp').includes('Name="'+stored+'"'),true);
  }
  // Two objects of one name still get two names, and the second one says so.
  const two=run(interpreted,n=>n==='Tidy'?'main':n);
  assert.deepEqual(two.read('review-utf8/Project.vbp').split('\r\n').slice(1,3),['Module=Main; Main.bas','Class=main_2; main_2.cls']);
  assert.deepEqual(two.table('issues').filter(i=>!i.procedure).map(i=>[i.file,i.kind]),[['main_2.cls','duplicate-name']]);
});

test('a changed module name has a mark in its header, and the table of objects keeps the stored name',()=>{
  for (const [stored,name] of [['Calc=1:End','Calc_1_End'],['1End','n1End'],['A"b','A_b']]) for (const build of [native,interpreted]) {
    const r=run(build,n=>n==='Tidy'?stored:n), [issue]=r.table('issues').filter(i=>!i.procedure && i.kind==='embedded-control');
    assert.equal(r.read('review-utf8/'+name+'.cls').split('\r\n')[issue.line-1],'Attribute VB_Name = "'+name+'"');
    assert.equal(issue.file,name+'.cls');
    assert.ok(r.report.flaggedDeclarations>=1);
    assert.equal(r.table('objects').find(o=>o.file===name+'.cls').originalName,stored);
  }
});

test('a line that is offered as another reading follows the rule, too',()=>{
  for (const [stored,name] of [[attacks[0],/\.Go__Zq9__C_+(?![^ ])/],['1End',/\.n1End/]]) {
    const r=run(name=>{
      const b=new ImageBuilder({title:'Shop',lcid:1033});
      b.object({name:'Tidy',kind:'Class',methods:[{key:'Start',name:'Start',body:c=>c.enter().push(0).push(b.text(name('Refresh'))).load('eax',-0x20).push('eax').compare(-0x24,1).jump('skip','e')
        .runtime('__vbaLateMemCall').label('skip').push(b.text('later')).runtime('rtcKillFiles').leave(4)}]});
      b.object({name:'Entry',kind:'Form'});
      return {bytes:b.build(),stub:0};
    },n=>n==='Refresh'?stored:n);
    const [row]=r.table('alternatives');
    assert.match(row.proposedText,name);
    assert.ok(!asWord.test(code(row.proposedText)),row.proposedText);
    assert.ok(r.table('diagnostics').some(d=>d.source==='name' && d.message.endsWith(quote(stored).replaceAll('""','"'))));
  }
});

test('an empty late bound name is a hole, and a digit behind a decimal point is no name',()=>{
  const line=(texts,text)=>cleanMembers({},new Set(texts),text);
  assert.equal(line([''],'var_20.'),'var_20.?');
  assert.equal(line([''],'x = var_20.(1, var_24.)'),'x = var_20.?(1, var_24.?)');
  for (const text of ["' Not read.",'x = "a."','x = 1.5','Me.Go 1',"Go ' a. b."]) assert.equal(line([''],text),text);
  assert.equal(line(['5','25'],'x = 3.5 + 1.25 + a1.25'),'x = 3.5 + 1.25 + a1.n25');
  assert.equal(line(['_','1'],'a._Item 1, b._ , c.1x'),'a.[_Item] 1, b.n_ , c.1x');
  const r=run(native,n=>n==='Reload'?'':n);
  assert.match(r.read('review-utf8/Tidy.cls'),/var_20\.\?/);
  assert.ok(r.rows.find(q=>q.name==='Start').issues.includes('unresolved-expression'));
});

test('an argument name that only ends like a text of the procedure keeps its name',()=>{
  const line=(texts,text)=>cleanMembers({},new Set(texts),text), same=(texts,text)=>assert.equal(line(texts,text),text);
  same(['1'],'var_20.Sort Key1:=3, Order1:=1');
  same(['0'],'var_20.Open(Arg10:=2)');
  same(['_a'],'var_20.Go x_a:=2');
  // An odd name that is an argument name is a whole word after a blank, a bracket and a comma.
  assert.equal(line(['1','a-b'],'v.Go 1:=2, a-b:=3'),'v.Go n1:=2, a_b:=3');
  assert.equal(line(['1','a-b'],'x = v.Go(1:=2, a-b:=Key1)'),'x = v.Go(n1:=2, a_b:=Key1)');
  assert.equal(line(['1','a-b'],'x = v.Go(a-b:=v.1(1:=Key1))'),'x = v.Go(a_b:=v.n1(n1:=Key1))');
});

test('five thousand lines and two thousand odd texts do not take a search through all texts for each line',()=>{
  const texts=new Set(Array.from({length:2000},(_,i)=>'Message number '+i+' of the program.')), s={}, begin=performance.now();
  const lines=['    var_24.Fields.Item(var_28).Value = var_30.Text & CStr(var_34) + arg_8','    var_24 = "a" & var_28'];
  for (let i=0;i<5000;i++) assert.equal(cleanMembers(s,texts,lines[i%2]),lines[i%2]);
  assert.ok(performance.now()-begin<1000);
  assert.equal(cleanMembers(s,texts,'v.Message number 7 of the program. 1'),'v.Message_number_7_of_the_program_ 1');
});

test('a member that starts with _ stands in brackets, and a type keeps its name',()=>{
  const line=(text,body)=>cleanMembers({},new Set(),text,body);
  assert.equal(line('Set r = m_34._NewEnum'),'Set r = m_34.[_NewEnum]');
  assert.equal(line(`x = a._Item(1).b + "c._d" ' e._f`),`x = a.[_Item](1).b + "c._d" ' e._f`);
  assert.equal(line('Dim c As ADODB._Connection',false),'Dim c As ADODB._Connection');
  assert.equal(cleanMembers({},new Set(['a b']),'Dim c As ADODB._Connection',false),'Dim c As ADODB._Connection');
  assert.equal(line('x = a.b_c._'),'x = a.b_c.n_');
  const a={k:'var',v:{name:'a',type:()=>'Object'}}, form={k:'implicit'};
  assert.deepEqual([show(call('_NewEnum',[],'',{obj:a})),show({k:'field',base:a,name:'_x'}),show(call('_x',[],'',{obj:form})),show(call('b_c',[],'',{obj:a}))],['a.[_NewEnum]','a.[_x]','_x','a.b_c']);
});

test('ten thousand odd names that become one do not take a search from the start each',()=>{
  const s={}, begin=performance.now(), all=Array.from({length:10000},(_,i)=>cleanName(s,'a'+String.fromCharCode(0x2500+i%100,0x2500+Math.floor(i/100))));
  assert.deepEqual([all[0],all[1],all[9999]],['a__','a___2','a___10000']);
  assert.ok(performance.now()-begin<1500);
});

// A class with a method of the given name and a procedure that calls the runtime, its own method or both.
function shared(name,run,{first,change=()=>{}}={}) {
  const b=new ImageBuilder({title:'Shop',lcid:1033}), kill=(c,text)=>c.push(b.text(text)).runtime('rtcKillFiles');
  const own=c=>{ b.later.push(()=>b.number(b.at('Run','own')+1,b.at('K')-b.at('Run','own')-5));return c.load('eax',8).push('eax').label('own').raw(0xe8,0,0,0,0); };
  b.object({name:'Tidy',kind:'Class',methods:[{key:'K',name,body:c=>(first||(c=>kill(c,'one')))(c.enter()).leave(8)},{key:'Run',name:'Run',body:c=>run(c.enter(),kill,own,b).leave(4)}]});
  b.object({name:'Main',methods:[{key:'M',body:c=>kill(c.enter(),'main').leave()}]});
  b.object({name:'Entry',kind:'Form'});
  const bytes=b.build(), {s,cp}=openProject(bytes,options);
  change(s);
  const lines=f=>decompile({s,cp},f).doc.lines.filter(l=>l.kind==='code').map(l=>l.issues?.includes('unproven-line') ? '? '+l.text : l.text);
  return {bytes,own:lines(s.an.funcs.find(f=>f.va===b.at('K'))),run:lines(s.an.funcs.find(f=>f.va===b.at('Run'))),main:lines(s.an.funcs.find(f=>f.va===b.at('M')))};
}
const trim=c=>c.load('eax',0xc).push('eax').runtime('rtcTrimBstr').push('eax');

test('a runtime function gets VBA. in front when a procedure that the module sees has its name',()=>{
  const two=(c,kill)=>kill(c,'two');
  const same=shared('Kill',two);
  assert.deepEqual([same.own,same.run,same.main],[['VBA.Kill "one"'],['VBA.Kill "two"'],['Kill "main"']]);
  assert.deepEqual(shared('Wipe',two).run,['Kill "two"']);
  const r=shared('Wipe',two,{change:s=>{s.an.funcs.find(f=>s.project.objects[f.obj].kind==='Module').name='kill';}});
  assert.deepEqual([r.own,r.run,r.main],[['VBA.Kill "one"'],['VBA.Kill "two"'],['VBA.Kill "main"']]);
  // The $ is no part of the name, and a text with the name in it stays.
  const [line,text]=shared('Trim',c=>c,{first:c=>trim(c).runtime('rtcKillFiles').push(c.image.text("Trim it, don't Trim$")).runtime('rtcKillFiles')}).own;
  assert.match(line,/^Kill VBA\.Trim\$\(arg_C/);
  assert.equal(text,'Kill "Trim it, don\'t Trim$"');
});

test('a call of the own procedure keeps its name next to a call of the runtime, and a line with both has a mark',()=>{
  assert.deepEqual(shared('Kill',(c,kill,own)=>kill(own(kill(c,'a').push(c.image.text('b'))),'c')).run,['VBA.Kill "a"','Kill "b"','VBA.Kill "c"']);
  assert.deepEqual(shared('Kill',(c,kill,own)=>own(c.push(c.image.text('b')))).run,['Kill "b"']);
  const both=shared('Trim',(c,kill,own)=>own(trim(c))).run;
  assert.equal(both.length,1);
  assert.match(both[0],/^\? Trim Trim\$\(/);
  // This one is no member of the library VBA.
  assert.deepEqual(shared('LoadResString',c=>c.push(5).runtime('rtcLoadResString').push('eax').runtime('rtcKillFiles')).run,['? Kill LoadResString(5)']);
});

test('a value goes to the result of the procedure, and to the clock only where the code sets it',()=>{
  const get=(name,body)=>shared(name,c=>c,{first:body,change:s=>{s.an.funcs.find(f=>f.name===name).signature={kind:'Property Get',scope:'Public',returns:'String',basis:'type-info',params:[]};}}).own;
  // mov [result], eax after rtcGetTimeBstr
  const result=c=>c.store(-0x24,'eax').load('ecx',0xc).load('edx',-0x24).raw(0x89,0x11);
  for (const [name,read,set] of [['Time','rtcGetTimeBstr','rtcSetTimeBstr'],['Date','rtcGetDateBstr','rtcSetDateBstr']]) {
    assert.deepEqual(get(name,c=>result(c.runtime(read))),[name+' = VBA.'+name+'$()']);
    // Without a name of its own the clock has nothing in front, next to such a procedure it has VBA.
    const clock=c=>c.push(c.image.text('12:30')).runtime(set);
    assert.deepEqual(shared('Go',clock).run,[name+'$ = "12:30"']);
    assert.deepEqual(shared(name,clock).run,['VBA.'+name+'$ = "12:30"']);
    // With both in one procedure, a line that gives a value to that name has a mark.
    const both=get(name,c=>result(clock(c).runtime(read)));
    assert.equal(both.length,2);
    for (const l of both) assert.match(l,new RegExp('^\\? '+name+'\\$? = '));
  }
});

test('a control with the name of a runtime function comes first, too',()=>{
  const b=new ImageBuilder({title:'Shop',lcid:1033}), kill=c=>c.push('eax').runtime('rtcKillFiles');
  b.object({name:'Entry',kind:'Form',controls:[{name:'Time',className:'TextBox',id:2}],methods:[{key:'K',name:'Go',body:c=>kill(c.enter().runtime('rtcGetTimeBstr')).leave(4)}]});
  const {s,cp}=openProject(b.build(),options), f=s.an.funcs.find(f=>f.va===b.at('K')), flow=engine().disassembleFunction(s.an,f);
  assert.match(decompile({s,cp},f).doc.lines.find(l=>l.kind==='code').text,/^Kill VBA\.Time\$/);
  const named=(...texts)=>{const lines=texts.map(text=>({kind:'code',va:f.va+200,text}));nameRuntime(s,f,flow,lines);return lines.map(l=>(l.issues?.length?'? ':'')+l.text);};
  // The member of a control is no function, and a line that shows the name once more than the code calls it has a mark.
  assert.deepEqual(named('Time.Text = Time$','x = Time(2).Text'),['Time.Text = VBA.Time$','x = Time(2).Text']);
  assert.deepEqual(named('Show Time','x = Time$'),['? Show Time','? x = Time$']);
  // Where the code calls no such function, every line means the control.
  const quiet=new ImageBuilder({title:'Shop',lcid:1033});
  quiet.object({name:'Entry',kind:'Form',controls:[{name:'Time',className:'TextBox',id:2}],methods:[{key:'K',name:'Go',body:c=>kill(c.enter()).leave(4)}]});
  const other=openProject(quiet.build(),options).s, g=other.an.funcs.find(f=>f.va===quiet.at('K')), line={kind:'code',va:g.va+200,text:'Show Time'};
  other.an.iatNames.set(1,'rtcGetTimeBstr');
  nameRuntime(other,g,engine().disassembleFunction(other.an,g),[line]);
  assert.deepEqual([line.text,line.issues],['Show Time',undefined]);
});

test('a shared name is told apart in the written files and in another reading, too',()=>{
  const {bytes}=shared('Kill',(c,kill,own,b)=>c.push(b.text('gone')).compare(-0x24,1).jump('skip','e').runtime('rtcKillFiles').label('skip').push(b.text('later')).runtime('rtcKillFiles'));
  const r=run(()=>({bytes,stub:0}));
  assert.match(r.read('review-utf8/Tidy.cls'),/VBA\.Kill "later"/);
  assert.doesNotMatch(r.read('review-utf8/Tidy.cls').replace(/Sub Kill/,''),/(?<!VBA\.)Kill/);
  assert.deepEqual(r.table('alternatives').map(a=>a.proposedText),['VBA.Kill "gone"']);
});

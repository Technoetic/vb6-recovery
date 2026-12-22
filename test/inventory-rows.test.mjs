// The project lines, the head of each file and the rows about objects, controls,
// pictures and libraries, from records written by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import {alternatives,chooseAlternative,incomingEdges} from '../lib/alternatives.mjs';
import {calledName,flat,registerValues,runtimeRegisters,whole} from '../lib/arguments.mjs';
import {addr,hash} from '../lib/files.mjs';
import {dependencyInventory,groupObjects,objectInventory,preamble,projectLines,schemas,tables,writeProject} from '../lib/inventory.mjs';

const kinds={Form:'frm',MDIForm:'frm',UserControl:'ctl',Class:'cls',Module:'bas',PropertyPage:'pag',UserDocument:'dob',Designer:'dsr',Other:'bas'};
const object=(name,kind,index,more)=>({name,kind,index,controls:[],methods:[],...more});
// Collects what is written: one list for each table, and the files.
function sink() {
  const rows={}, files={}, t=new Proxy({},{get:(_,k)=>(...r)=>{(rows[k]??=[]).push(r);}});
  return {t,rows,files,out:{put:(name,data)=>{files[name]=data;}}};
}

test('every table has different columns and is made under its own name',()=>{
  const made=tables({table:(name,cols)=>[name,cols]});
  assert.deepEqual(Object.keys(made),Object.keys(schemas));
  for (const [name,[given,cols]] of Object.entries(made)) {
    assert.equal(given,name);
    assert.deepEqual([cols.join(' '),new Set(cols).size],[schemas[name],cols.length],name);
  }
});

test('each kind of object has its file type, and procedures are sorted by address',()=>{
  const objects=Object.keys(kinds).map((k,i)=>object('My'+k,k,i)), funcs=[[1,30],[1,10],[0,20],[99,5]].map(([obj,va])=>({obj,va}));
  const groups=groupObjects({project:{objects},forms:new Map([[1,'the form']]),an:{funcs}},'cp1252');
  assert.deepEqual(groups.map(g=>g.file),[...Object.entries(kinds).map(([k,e])=>'My'+k+'.'+e),'Unassigned.bas']);
  assert.deepEqual(groups.map(g=>g.funcs.map(f=>f.va)).slice(0,3),[[20],[10,30],[]]);
  assert.deepEqual([groups[1].form,groups[0].form,groups.at(-1).o.index,groups.at(-1).funcs.length],['the form',undefined,-1,1]);
  // Without a procedure that belongs nowhere there is no file for one.
  assert.equal(groupObjects({project:{objects},forms:new Map(),an:{funcs:funcs.slice(0,3)}},'cp1252').length,objects.length);
});

test('the project file names each kind in its own way',()=>{
  const groups=Object.keys(kinds).map(k=>({o:{kind:k},name:'My'+k,file:'My'+k+'.'+kinds[k]}));
  const lines=(s={},list=groups)=>projectLines({project:{projectName:'Shop'},img:{},...s},list,'cp1252');
  assert.deepEqual(lines(),['Type=Exe','Form=MyForm.frm','Form=MyMDIForm.frm','UserControl=MyUserControl.ctl','Class=MyClass; MyClass.cls','Module=MyModule; MyModule.bas',
    'PropertyPage=MyPropertyPage.pag','UserDocument=MyUserDocument.dob','Designer=MyDesigner.dsr','Module=MyOther; MyOther.bas','Name="Shop"']);
  const type=(img,list=[])=>lines({img},list)[0];
  assert.deepEqual([type({isDll:true}),type({isDll:true},groups),type({resources:[{type:'typelib'}]}),type({resources:[{type:3}]}),type({isDll:true,resources:[{type:'TYPELIB'}]})],
    ['Type=OleDll','Type=Control','Type=OleExe','Type=Exe','Type=OleDll']);
  assert.equal(lines({project:{projectName:'',subMainVA:9}}).at(-2),'Name="RecoveredProject"');
  assert.equal(lines({project:{projectName:'Shop',subMainVA:9}}).at(-1),'Startup="Sub Main"');
});

test('the head of a file: the form text or an empty form, the name, the note',()=>{
  const s={declaresFor:()=>['Declare Sub Beep()'],project:{objects:[]},pcode:new Map()}, note="' Recovered for static review. Signatures, types and behavior require validation.";
  const head=(kind,more={},index=-1)=>preamble(s,{o:{kind,index,controls:[],methods:[]},name:'A',...more});
  for (const kind of ['UserControl','MDIForm','UserDocument','PropertyPage','Form'])
    assert.deepEqual(head(kind),['VERSION 5.00','Begin VB.'+kind+' A','End','Attribute VB_Name = "A"',note],kind);
  assert.deepEqual(head('Class'),['VERSION 1.0 CLASS','BEGIN',"  MultiUse = -1  'True",'END','Attribute VB_Name = "A"',note]);
  for (const kind of ['Module','Designer']) assert.deepEqual(head(kind),['Attribute VB_Name = "A"',note],kind);
  // The name of the form and the references of its controls are not copied, whatever the line ends are.
  const frm='VERSION 5.00\r\nObject = "{1}#1.0#0"; "a.ocx"\rBegin VB.Form B\n  Attribute VB_Name = "B"\nObjects = 1\nEnd';
  assert.deepEqual(head('Form',{form:{frm}}),['VERSION 5.00','Begin VB.Form B','Objects = 1','End','Attribute VB_Name = "A"',note]);
});

test('a file is written in three forms, and a letter that is lost is counted by line',()=>{
  const {t,rows,files,out}=sink();
  assert.deepEqual(writeProject(out,t,'A.bas',['raw'],['one','\u0e01','three'],'cp1252'),[2]);
  assert.deepEqual([files['raw-utf8/A.bas'],files['review-utf8/A.bas'],Object.keys(files)],['raw\r\n','one\r\n\u0e01\r\nthree\r\n',['raw-utf8/A.bas','review-utf8/A.bas','vb6-cp1252/A.bas']]);
  assert.match(Buffer.from(files['vb6-cp1252/A.bas']).toString('latin1'),/^one\r\n[^\r]+\r\nthree\r\n$/);
  assert.deepEqual(rows,{encoding:[['A.bas',2,'cp1252']]});
});

test('an object is listed with its members, controls, events, layout and pictures',()=>{
  const bytes=Buffer.from('picture'), pic=(prop,bytes)=>({prop,mime:'image/gif',bytes});
  const control=(name,more)=>({name,className:'Label',arrayIndex:2,left:1,top:2,width:3,height:4,partial:false,props:['a','b'],pictures:[],...more});
  const o=object('A','Form',5,{descVA:0x10,methodCount:7,methods:[{name:'Go',vtableOffset:28,targetVA:0x20}],accessors:[{kind:'get',vtableOffset:32,field:'x'}],
    controls:[{name:'Dial',className:'Dial',libName:'Lib',ctlIndex:3,isArray:true,fieldOffset:52,events:[{slot:0,name:'Click',stubVA:0x30,targetVA:0x40},{slot:1,name:'Turn',stubVA:0},{slot:2,name:'Idle',stubVA:0x50}]},{name:'Lab',className:'Label',libName:'VB',ctlIndex:4,isArray:false,fieldOffset:56,events:[]}]});
  const g={o,file:'A.frm',funcs:[{ctl:'Dial',event:'Turn',va:0x60},{ctl:'Lab',event:'Idle',va:0x70},{va:0x80}],
    form:{errors:['x'],controls:[control('Dial',{partial:true,pictures:[pic('Icon',bytes),pic('Empty',Buffer.alloc(0))]}),control('Lab',{pictures:[pic('Picture',bytes)]})]}};
  const read=save=>{const q=sink();objectInventory({},g,q.t,q.out,save);return q;};
  const {rows,files}=read(true);
  assert.deepEqual(rows,{
    objects:[[5,'Form','A.frm','A',addr(0x10),7,2,3,1,1]],
    members:[[5,'method','Go',28,addr(0x20),''],[5,'get','',32,'','x']],
    controls:[[5,'Dial','Dial','Lib',3,1,52,3],[5,'Lab','Label','VB',4,0,56,0]],
    events:[[5,'Dial',1,0,'Click',addr(0x30),addr(0x40)],[5,'Dial',1,1,'Turn',addr(0),addr(0x60)],[5,'Dial',1,2,'Idle',addr(0x50),addr(undefined)]],
    layout:[[5,'Dial','Label',2,1,2,3,4,true,2],[5,'Lab','Label',2,1,2,3,4,false,2]],
    pictures:[[5,'Dial','Icon','image/gif','resources/5-1.bin',7,hash(bytes)],[5,'Dial','Empty','image/gif','',0,hash(Buffer.alloc(0))],[5,'Lab','Picture','image/gif','resources/5-3.bin',7,hash(bytes)]],
  });
  assert.deepEqual(files,{'resources/5-1.bin':bytes,'resources/5-3.bin':bytes});
  const without=read(false);
  assert.deepEqual([without.files,without.rows.pictures.map(p=>p[4])],[{},['','','']]);
});

test('a component is listed with every library that has its id, and paths are cut to the file name',()=>{
  const {t,rows}=sink(), c=(index,guid,file)=>({index,guid,libName:'L'+index,file});
  dependencyInventory({project:{declares:[{entryVA:1,lib:'C:\\x\\user32.dll',func:'Beep'},{entryVA:2,func:'None'}],components:[c(0,'{ab}','C:\\x\\a.ocx'),c(1,'{cd}'),c(2,'')]}},
    {libs:[{name:'One',componentIds:['{AB}']},{name:'Two',componentIds:['{CD}','{AB}']},{name:'Three'}],bindings:[['b']],renames:[['r']]},t);
  assert.deepEqual(rows,{declarations:[[addr(1),'user32.dll','Beep'],[addr(2),'','None']],components:[[0,'{ab}','L0','a.ocx','One|Two'],[1,'{cd}','L1','','Two'],[2,'','L2','','']],bindings:[['b']],libraryNames:[['r']]});
});

const r=name=>({t:'r',r:name}), i=(va,mn,...ops)=>({va,mn,ops}), block=(start,insns,...succ)=>({start,insns,succ}), slot=n=>({t:'m',disp:n});
test('every part of a register belongs to its full register',()=>{
  for (const full of ['eax','ebx','ecx','edx']) for (const part of [full,full.slice(1),full[1]+'l',full[1]+'h']) assert.equal(whole(part),full,part);
  for (const full of ['esi','edi','ebp','esp']) for (const part of [full,full.slice(1)]) assert.equal(whole(part),full,part);
  assert.equal(whole('st0'),'st0');
});
test('a call names its function over a thunk, a register or an address alone',()=>{
  const an={thunks:new Map([[5,'over a thunk']]),iatNames:new Map([[8,'imported'],[0xfffffff0,'high']])};
  assert.deepEqual([calledName(an,{t:'j',v:5}),calledName(an,slot(8)),calledName(an,slot(-16)),calledName(an,r('esi'),q=>'held in '+q),calledName(an,r('esi')),calledName(an,undefined)],
    ['over a thunk','imported','high','held in esi',undefined,undefined]);
  for (const more of [{base:'eax'},{idx:'eax'},{index:'eax'},{seg:'fs'},{disp:1.5},{t:'r'}]) {
    assert.equal(flat({...slot(8),...more}),false,JSON.stringify(more));
    if (more.t!=='r') assert.equal(calledName(an,{...slot(8),...more}),undefined);
  }
});
test('a function held in a register is known from the last write on every way',()=>{
  const iat=new Map([[8,'one'],[12,'two']]), load=(va,n,to='esi')=>i(va,'mov',r(to),slot(n));
  const held=(...insns)=>runtimeRegisters([block(1,insns)],iat)('esi',1,9);
  assert.deepEqual([held(load(2,8)),held(load(2,8),load(3,12)),held(load(2,8),load(9,12)),held(load(2,16)),held()],['one','two','one',null,undefined]);
  for (const mn of ['push','cmp','test','call','jmp','bt']) assert.equal(held(load(2,8),i(3,mn,r('esi'))),'one',mn);
  for (const mn of ['popa','rep movsd','movsd','cmpsb','lodsb','stosd','scasb','insb','outsb']) assert.equal(held(load(2,8),i(3,mn)),null,mn);
  assert.equal(held(load(2,8),i(3,'movsx',r('eax'),r('si'))),'one');
  assert.deepEqual([held(load(2,8),i(3,'xchg',r('eax'),r('esi'))),held(load(2,8),i(3,'xchg',r('eax'),r('edi'))),held(load(2,8),i(3,'pop',r('esi'))),held(load(2,8),i(3,'mov',r('esi'),r('eax')))],[null,'one',null,null]);
  // Only registers that a call keeps can hold a function.
  const get=runtimeRegisters([block(1,[load(2,8,'eax'),load(3,8,'ebx'),load(4,12,'edi')])],iat);
  assert.deepEqual(['eax','ebx','edi','ebp'].map(q=>get(q,1,9)),[undefined,'one','two',undefined]);
});
test('a register value needs one answer on all ways, and none is open',()=>{
  const read=(i,q)=>i.ops[0].r===q?i.ops[1]:undefined, set=(va,v)=>i(va,'mov',r('esi'),v);
  const value=(...blocks)=>registerValues(blocks,read)('esi',9,99), end=block(9,[]);
  assert.equal(value(block(1,[set(1,5)],2,3),block(2,[],9),block(3,[],9),end),5,'set before the fork');
  assert.equal(value(block(1,[],2,3),block(2,[set(2,5)],9),block(3,[set(3,5)],9),end),5,'the same on both ways');
  assert.equal(value(block(1,[],2,3),block(2,[set(2,5)],9),block(3,[set(3,6)],9),end),undefined,'two values');
  assert.equal(value(block(1,[],2,3),block(2,[set(2,5)],9),block(3,[set(3,null)],9),end),undefined,'one unknown write');
  assert.equal(value(block(1,[],2,9),block(2,[set(2,5)],9),end),undefined,'one way without a write');
  assert.equal(value(block(1,[set(1,5)],2),block(2,[],9),block(9,[],2)),5,'a loop');
  assert.equal(value(block(1,[set(1,5)]),end),undefined,'nothing leads there');
  const chain=n=>value(block(100,[set(100,5)],101),...Array.from({length:n},(_,k)=>block(101+k,[],k===n-1?9:102+k)),end);
  assert.deepEqual([chain(100),chain(600)],[5,undefined]);
});

test('a block has one way in only behind a fork that lies before it',()=>{
  const b=(start,...succ)=>block(start,[],...succ);
  assert.deepEqual([...incomingEdges([b(1,2,3),b(2,4),b(3,4),b(4)])],[[2,1],[3,1],[4,null]]);
  assert.deepEqual([...incomingEdges([b(1,2,3),b(3,2,1)])],[[2,null],[3,1],[1,null]]);
  assert.deepEqual([...incomingEdges([b(1,1,2)])],[[1,null],[2,1]]);
});
test('another reading must be code, short, clean and better',()=>{
  const line={text:'Foo ?',raw:'Foo ?',va:1,kind:'code'}, offer=(more,...texts)=>chooseAlternative({...line,...more},texts.map(q=>typeof q==='string'?{kind:'code',text:q}:q));
  assert.deepEqual(offer({},'Foo a'),{text:'Foo a',before:1,after:0});
  assert.deepEqual(offer({text:'Foo ?, ?',raw:'Foo ?, ?'},'Foo a, ?'),{text:'Foo a, ?',before:2,after:1});
  assert.equal(offer({},'Foo a.DispID_3')?.text,'Foo a.DispID_3','a member number is no new gap');
  assert.equal(offer({},'Foo '+'a'.repeat(3996)).text.length,4000);
  for (const [what,...q] of [['a label',{kind:'label'},'Foo a'],['no address',{va:0},'Foo a'],['edited by hand',{manual:true},'Foo a'],['changed already',{raw:'Bar ?'},'Foo a'],
    ['nothing missing',{text:'Foo b',raw:'Foo b'},'Foo a'],['a hole in a text',{text:'Foo "?"',raw:'Foo "?"'},'Foo a'],['no reading',{}],['two readings',{},'Foo a','Foo b'],['another kind',{},{kind:'label',text:'Foo a'}],
    ['too long',{},'Foo '+'a'.repeat(3997)],['two lines',{},'Foo a\nBar'],['nothing',{},' '],['a comment',{},"' Foo a"],['an old comment',{},'Rem Foo a'],['as many gaps',{},'Foo ?'],['a register',{},'Foo eax']]) assert.equal(offer(...q),undefined,what);
});
test('a second printing gives other readings only for a block behind a fork',()=>{
  // 1 forks to 2 and 3. The line at 2 has a gap; the second printing fills it.
  const flow={blocks:[block(1,[i(1,'je')],2,3),block(2,[i(2,'call')]),block(3,[i(3,'ret')])],byVA:new Map([[1,1],[2,2],[3,3]])};
  const doc={header:'Sub A()',footer:'End Sub',errors:[]}, hole=(id,va,more)=>({id,va,kind:'code',text:'Foo ?',raw:'Foo ?',...more});
  const offer=({body=[hole(4,2)],result={},order=[1,2,3],into={},preds={2:[1],3:[1]},ways=[2,3],flows={},docs={}}={})=>{
    const seen=[];
    class Printer {
      constructor(an,f,options) {this.given=[an,f,options.forms];this.succ=new Map([[1,ways]]);}
      predsOf(n) {return preds[n]||[];}
      execBlock(b,st) {seen.push([b.start,st.esp,[...st.slots||[]],st.pushes]);if (b.start===1) Object.assign(st,{esp:-8,slots:new Map([[-8,'a']]),fpu:[1],pushes:['a']});}
      run() {for (const n of order) this.execBlock(flow.blocks[n-1],{esp:0,slots:new Map(),fpu:[],pushes:[]});
        return {header:'Sub A()',footer:'End Sub',errors:[],lines:[{va:2,kind:'code',text:'Foo a'}],...result};}
    }
    return [[...alternatives({an:'an',forms:'forms'},'f',{...flow,...flows},{...doc,...docs},body,Printer)],seen];
  };
  const [found,seen]=offer();
  assert.deepEqual(found,[[4,{text:'Foo a',before:1,after:0,parent:1,rule:'conditional-frame'}]]);
  assert.deepEqual(seen,[[1,0,[],[]],[2,-8,[[-8,'a']],['a']],[3,-8,[[-8,'a']],['a']]],'the stack of the fork goes on in both ways');
  for (const [what,parts] of Object.entries({
    'interpreted code':{flows:{isPCode:true}},'the first printing had an error':{docs:{errors:['x']}},'no gap':{body:[hole(4,2,{text:'Foo b'})]},'edited by hand':{body:[hole(4,2,{manual:true})]},
    'two lines at one address':{body:[hole(4,2),hole(5,2)]},'the line is a label':{body:[hole(4,2,{kind:'label'})]},'the line lies before the fork':{body:[hole(4,1)]},
    'the second printing had an error':{result:{errors:['x']}},'another header':{result:{header:'Sub B()'}},'another footer':{result:{footer:'End Function'}},'the new line is a label':{result:{lines:[{va:2,kind:'label',text:'Foo a'}]}},
    'two new lines':{result:{lines:[{va:2,kind:'code',text:'Foo a'},{va:2,kind:'code',text:'Foo b'}]}},'the new line stands elsewhere':{result:{lines:[{va:3,kind:'code',text:'Foo a'}]}},
    'two ways lead in':{preds:{2:[1,3]}},'another way leads in':{preds:{2:[3]}},'the fork has one way':{ways:[2]},'the fork is printed later':{order:[2,1,3]},
  })) assert.deepEqual(offer(parts)[0],[],what);
  assert.equal(offer({result:{footer:undefined}})[0].length,1);
  // A failure costs the other readings only.
  assert.deepEqual([...alternatives({},'f',flow,doc,[hole(4,2)],class {constructor() {throw new Error('x');}})],[]);
});

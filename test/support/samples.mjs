// Hand-written projects for the end-to-end tests. Each body is the smallest one
// that makes a single recovery step necessary.
import {ImageBuilder,word} from './image.mjs';

export const slot={BeginTrans:0x44,CommitTrans:0x48,RollbackTrans:0x4c};
const nothing=c=>c.leave(4);
const say=(c,text)=>c.push(c.image.text(text)).runtime('rtcKillFiles');
const says=(c,...texts)=>texts.reduce(say,c);
const plain=(...texts)=>c=>says(c.enter(),...texts).leave(4);

// Ten empty slots put the three names at the offsets a connection object uses.
const connection=(empty=9)=>({name:'Link',kind:'Class',methods:[
  {name:'Connect',body:nothing},...Array(empty).fill(null),...Object.keys(slot).map(name=>({name,body:nothing}))]});

// The block break after __vbaNew2 is what an auto-instantiation check leaves.
const connect=(c,link,...cells)=>{
  c.enter();
  for (const cell of cells) c.push(cell).push(link.info).runtime('__vbaNew2');
  return c.jump('ready').label('ready');
};

export function repairs() {
  const b=new ImageBuilder({title:'Repairs'});
  const reuse=b.errorRecord('Reuse',{handlers:['handler']});
  const insert=b.errorRecord('Insert',{handlers:['handler']});
  const picks=b.targets('Pick',['zero','one','two']);
  const late=(c,bytes)=>c.push(0).push(0x1a).load('eax',-0x20).push('eax').address('ecx',-0x30).push('ecx')
    .runtime('__vbaLateIdCallLd').drop(bytes);
  b.object({name:'Work',kind:'Class',methods:[
    // The handler is also reached by ordinary jumps, so the engine labels it by address.
    {name:'Reuse',body:c=>{
      say(c.enter(reuse).onError(1).compare(-0x20,1).jump('handler','e'),'first');
      say(c.compare(-0x24,1).jump('handler','e'),'second').jump('end');
      say(c.label('handler').compare(-0x28,3).jump('after','e'),'failed');
      say(c.label('after'),'closing');
      return say(c.label('end'),'done').leave(4);
    }},
    // The handler is where straight-line code continues, so nothing jumps to it.
    {name:'Insert',body:c=>says(says(c.enter(insert).onError(1),'before').label('handler'),'inside','last').leave(4)},
    // No record says where the handler is.
    {name:'Adrift',body:c=>say(c.enter().onError(1),'unguarded').leave(4)},
    {name:'Joined',body:c=>late(say(c.enter().compare(-0x24,1).jump('call','e'),'extra').label('call'),24).leave(4)},
    {name:'Split',body:c=>c.enter().push(0).push(0x1a).load('eax',-0x20).push('eax').address('ecx',-0x30).push('ecx')
      .compare(-0x24,1).jump('skip','e').runtime('__vbaLateIdCallLd').drop(16).label('skip').leave(4)},
    {name:'Choice',body:c=>say(c.enter().push(b.text('gone')).compare(-0x24,1).jump('skip','e')
      .runtime('rtcKillFiles').label('skip'),'later').leave(4)},
    {name:'Pick',body:c=>{
      c.enter().compare(-0x20,2).jump('done','a').load('eax',-0x20).jumpTable('eax',picks);
      for (const k of ['zero','one','two']) say(c.label(k),k).jump('done');
      return c.label('done').leave(4);
    }},
    {name:'Lossy',body:plain('ascii','한글 \u0e01')},
    {name:'Twin',key:'Twin1',body:plain('one')},
    {name:'twin',key:'Twin2',body:plain('two')},
    {name:null,key:'Unnamed',body:plain('hidden name')},
  ]});
  b.object({name:'Main',methods:[{key:'Loose',body:plain('module')}]});
  // Set to a control in one block and used in the next one.
  b.object({name:'Entry',kind:'Form',controls:[
    {name:'Title',className:'TextBox',id:1,events:{Change:plain('changed')}},
    {name:'Go',className:'CommandButton',id:2,events:{Click:c=>{
      c.enter().load('esi',8).follow('edx','esi').push('esi').virtual('edx',0x2f8+4)
        .address('ecx',-0x24).push('eax').push('ecx').runtime('__vbaObjSet').compare(-0x28,1).jump('use','e');
      return say(c,'pressed').label('use').push(0).push(0x10001).load('eax',-0x24).push('eax')
        .address('ecx',-0x38).push('ecx').runtime('__vbaLateIdCallLd').drop(16).leave(4);
    }}},
  ]});
  return {bytes:b.build(),at:(...a)=>b.at(...a)};
}

// The parsed form behind the object "Entry". The builder writes no form data.
export function entryForm(session) {
  const {index}=session.project.objects.find(o=>o.name==='Entry');
  const controls=[['Entry','VB.Form'],['Title','VB.TextBox'],['Go','VB.CommandButton']]
    .map(([name,className],i)=>({name,className,cId:i,typeCode:0,props:[],pictures:[],children:[]}));
  session.forms.set(index,{controls,errors:[],byId:new Map(),
    frm:'VERSION 5.00\r\nBegin VB.Form Entry\r\n   Caption = "Entry"\r\nEnd\r\n'});
}

export function transactions() {
  const b=new ImageBuilder({title:'Ledger'});
  const [cell,other]=[b.cell(),b.cell()];
  const link=b.object(connection());
  const {BeginTrans:begin,CommitTrans:commit,RollbackTrans:rollback}=slot;
  const open=(...cells)=>c=>connect(c,link,...cells).method(cell,begin);
  const one=open(cell);
  b.object({name:'Ledger',kind:'Class',methods:[
    {name:'Straight',body:c=>one(c).method(cell,commit).leave(4)},
    {name:'Undo',body:c=>one(c).method(cell,rollback).leave(4)},
    {name:'Fork',body:c=>one(c).compare(-0x20,1).jump('bad','e').method(cell,commit).jump('end')
      .label('bad').method(cell,rollback).label('end').leave(4)},
    {name:'Forgot',body:c=>one(c).compare(-0x20,1).jump('end','e').method(cell,commit).label('end').leave(4)},
    {name:'Again',body:c=>say(one(c).label('top'),'step').compare(-0x20,1).jump('top','e').method(cell,commit).leave(4)},
    {name:'Inner',body:c=>one(c).push('back').jump('sub').label('back').method(cell,rollback).leave(4)
      .label('sub').method(cell,commit).raw(0xc3)},
    {name:'Wrong',body:c=>open(cell,other)(c).method(other,commit).leave(4)},
    {name:'Named',body:c=>c.enter().push(0).push(b.ansi('BeginTrans')).load('eax',-0x20).push('eax')
      .runtime('__vbaLateMemCall').drop(12).leave(4)},
  ]});
  b.object({name:'Main',methods:[{key:'Loose',body:plain('module')}]});
  return {bytes:b.build(),cell,at:(...a)=>b.at(...a)};
}

// The same calls against an interface that keeps the names 0x100 bytes further on.
export function conflicting() {
  const b=new ImageBuilder({title:'Conflict'});
  const cell=b.cell();
  const link=b.object(connection(9+64));
  b.object({name:'Ledger',kind:'Class',methods:[
    {name:'Moved',body:c=>connect(c,link,cell).method(cell,slot.BeginTrans+0x100).method(cell,slot.CommitTrans+0x100).leave(4)}]});
  b.object({name:'Main',methods:[{key:'Loose',body:plain('module')}]});
  return {bytes:b.build()};
}

// Nothing here needs a second look.
export function clean({lossy=false}={}) {
  const b=new ImageBuilder({title:'Clean'});
  b.object({name:'Tidy',kind:'Class',methods:[
    {name:'First',body:plain('one','two')},{name:'Second',body:plain(lossy?'\u0e01':'three')}]});
  return {bytes:b.build(),at:(...a)=>b.at(...a)};
}

// The handler address lies in the constant of a mov instruction.
export function misplaced() {
  const b=new ImageBuilder({title:'Misplaced'});
  const record=b.errorRecord('Inside',{handlers:['middle']});
  b.object({name:'Tidy',kind:'Class',methods:[{name:'Inside',body:c=>
    say(c.enter(record).onError(1).raw(0xb8,1,0).label('middle').raw(0,0),'body').leave(4)}]});
  return {bytes:b.build()};
}

// Uses an argument whose name is stored nowhere in the file.
export function nameless() {
  const b=new ImageBuilder({title:'Nameless'});
  b.object({name:'Tidy',kind:'Class',methods:[
    {name:'Wipe',body:c=>c.enter().load('eax',0xc).push('eax').runtime('rtcKillFiles').leave(8)}]});
  return {bytes:b.build()};
}

// One unreachable range that only releases a temporary, as the compiler leaves it.
export function cleanup() {
  const b=new ImageBuilder({title:'Cleanup'});
  const record=b.errorRecord('Free',{slot:8,temporaries:'free'});
  b.object({name:'Tidy',kind:'Class',methods:[{name:'Free',body:c=>
    say(c.enter().set(-8,record),'body').leave(4).label('free').address('ecx',-0x30).runtime('__vbaFreeVar').raw(0xc3)}]});
  return {bytes:b.build()};
}

export function loose(modules=2) {
  const b=new ImageBuilder({title:'Loose'});
  b.object({name:'Anchor',kind:'Class',methods:[{name:'Known',body:plain('known')}]});
  if (!modules) b.body('Stray',c=>say(c.enter(),'stray').leave());
  for (let i=1;i<=modules;i++) b.object({name:'Module'+i,methods:[{key:'Loose'+i,body:plain('module '+i)}]});
  return {bytes:b.build()};
}

// Names and literals that would end an attribute, an element or a script.
export const hostile={name:'"><img src=x onerror=alert(1)>',literal:'</script><script>alert(2)</script><!-- ${3} \'&'};
export function untrusted({lcid=1042}={}) {
  const b=new ImageBuilder({title:hostile.literal,lcid});
  b.object({name:'<b>Class</b>',kind:'Class',methods:[
    {name:hostile.name,body:plain(hostile.literal)},{name:'Plain',body:plain('safe')},
    {name:'Adrift',body:c=>say(c.enter().onError(1),'unguarded').leave(4)},
    {name:'Choice',body:c=>say(c.enter().push(b.text(hostile.literal)).compare(-0x24,1).jump('skip','e')
      .runtime('rtcKillFiles').label('skip'),'later').leave(4)}]});
  return {bytes:b.build()};
}

// The engine looks for import thunks in executable sections only, and there are
// none here. With direct, the constant names the import table entry itself.
export function pcode({direct=false}={}) {
  const b=new ImageBuilder({title:'Interpreted',pcode:true});
  const constants=[b.text('left.txt'),direct?b.imported('rtcKillFiles'):b.thunk('rtcKillFiles'),b.text('right.txt')];
  const literal=i=>[0x1b,...word(i)], kill=[0x0a,...word(1),...word(4)];
  const number=n=>[0xf3,...word(n)], store=offset=>[0x70,...word(offset)], load=offset=>[0x6b,...word(offset)];
  const end=[0x14];
  // var = 5, other = 6, If var = 5 Then Kill left Else Kill right
  const test=[...number(5),...store(-0x14),...number(6),...store(-0x18),...load(-0x14),...number(5),0xc6];
  const first=[...literal(0),...kill], second=[...literal(2),...kill];
  const otherwise=test.length+3+first.length+3;
  b.object({name:'Rates',constants,methods:[
    {name:'Answer',body:[...number(42),...store(-0x14),...end]},
    {name:'Remove',body:[...literal(0),...kill,...end]},
    {name:'Decide',body:[...test,0x1c,...word(otherwise),...first,0x1e,...word(otherwise+second.length),...second,...end]},
  ]});
  b.object({name:'Store',kind:'Class',constants,methods:[{name:'Clear',body:{bytes:[...literal(2),...kill,...end],argumentBytes:4}}]});
  return {bytes:b.build(),at:(...a)=>b.at(...a)};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {ImageBuilder} from './support/image.mjs';
import {recoverImage,workspace} from './support/run.mjs';

// The compiler shortens x Or &H2000 to an Or on the second byte of x. Written as a
// variable of its own, that byte would be a name that the source never had.
const folder=workspace('vb6-native-parts-'), slot=-0x18, byte=n=>n&255;
const length=(c,at)=>c.raw(0xff,0x35).value(at).runtime('__vbaLenBstr').store(slot,'eax');
const store=(c,at,r='eax')=>r==='eax'?c.raw(0xa3).value(at):c.raw(0x89,5|{ecx:1,edx:2}[r]<<3).value(at);
const events=(c,to)=>c.jump(to,'e').runtime('rtcDoEvents').label(to);
let number=0;
function recovered(write, more) {
  const b=new ImageBuilder({title:'Parts'}), cells=Array.from({length:6},()=>b.cell());
  b.object({name:'Main',methods:[{name:'First',body:c=>write(c.enter(),...cells).leave(4)},...more?.(cells)||[]]});
  return recoverImage(folder,'parts-'+number++,b.build());
}
const lines=(r,row=r.rows[0])=>r.body(row).filter(l=>!/^(?:Dim|')/.test(l));
const marked=(r,row=r.rows[0])=>r.table('issues').filter(q=>q.procedure===row.id && q.kind==='unproven-line').map(q=>r.line(q.file,+q.line).trim());

test('a byte in the middle of a local variable is written as a part of its value',()=>{
  const use=(c,part)=>c.raw(...part), after=(c,to)=>store(c.load('eax',slot),to);
  for (const [name,part,first] of [
    ['or byte [x+1], 20h',[0x80,0x4d,byte(slot+1),0x20],/ Or 8192$/],
    ['and byte [x+1], 0DFh',[0x80,0x65,byte(slot+1),0xdf],/ And -8193$/],
    ['xor byte [x+2], 1',[0x80,0x75,byte(slot+2),1],/ Xor 65536$/],
    ['or byte [x], 20h',[0x80,0x4d,byte(slot),0x20],/ Or 32$/]]) {
    const r=recovered((c,a,b)=>after(use(length(c,a),part),b)), text=lines(r).join('\n');
    assert.match(lines(r)[0],first,name);
    assert.doesNotMatch(text,/var_1[567]\b/,name);
    assert.deepEqual(marked(r),[],name);
  }
  for (const [name,part,shown] of [
    ['test byte [x+1], 80h',[0xf6,0x45,byte(slot+1),0x80],'If (var_18 And 32768) <> 0 Then'],
    ['test byte [x+3], 80h',[0xf6,0x45,byte(slot+3),0x80],'If (var_18 And &H80000000&) <> 0 Then'],
    ['cmp byte [x], 5',[0x80,0x7d,byte(slot),5],'If (var_18 And 255) <> 5 Then'],
    ['cmp byte [x+1], 5',[0x80,0x7d,byte(slot+1),5],'If (var_18 And 65280) \\ 256 <> 5 Then']]) {
    const r=recovered((c,a,b)=>after(events(use(length(c,a),part),'over'),b)), at=lines(r).find(l=>l.startsWith('If '));
    assert.equal(at.replace(/\(\((.*)\) (.*)\)/,'($1) $2'),shown,name);
    assert.deepEqual(marked(r),[],name);
  }
  // Copies of one byte: mov al, [x] and movzx eax, byte [x+1].
  assert.match(lines(recovered((c,a,b,d)=>after(length(c,a).raw(0x8a,0x45,byte(slot)).raw(0xa2).value(d),b))).join('\n'),/ = var_18 And 255$/m);
  assert.match(lines(recovered((c,a,b,d)=>after(store(length(c,a).raw(0x0f,0xb6,0x45,byte(slot+1)),d),b))).join('\n'),/ = \(var_18 And 65280\) \\ 256$/m);
});

test('a name for the middle of a wider variable is marked',()=>{
  const inside=(c,at,part,value)=>c.raw(0x80,0x0d).value(at+part).raw(value);
  // The same procedure stores four bytes at the place.
  let r=recovered((c,a)=>inside(c.raw(0xc7,5).value(a).raw(1,0,0,0),a,1,0x20));
  assert.equal(marked(r).length,1);
  assert.match(marked(r)[0],/ Or 32$/);
  // Another procedure does, and the part lies at an even address.
  r=recovered((c,a)=>inside(c,a,2,1),([a])=>[{name:'Second',body:c=>c.enter().raw(0xc7,5).value(a).raw(1,0,0,0).leave(4)}]);
  assert.match(marked(r)[0]||'',/ Or 1$/);
  assert.deepEqual(marked(r,r.rows[1]),[]);
  // It also makes a store to the part wrong.
  r=recovered((c,a)=>c.raw(0x66,0xc7,5).value(a+2).raw(7,0),([a])=>[{name:'Second',body:c=>c.enter().raw(0xc7,5).value(a).raw(1,0,0,0).leave(4)}]);
  assert.match(marked(r)[0]||'',/ = 7$/);
  // An Or on an odd address changes the second byte of something, whatever the rest shows.
  assert.match(marked(recovered((c,a)=>inside(c,a,1,0x20)))[0]||'',/ Or 32$/);
  // Without a wider use the place at an even address is a variable of its own.
  assert.deepEqual(marked(recovered((c,a)=>inside(c,a,2,1))),[]);
  // A read of four bytes fetches an Integer together with its neighbour, so a store to that one is no part.
  r=recovered((c,a,b)=>store(c.global('eax',a),b).raw(0x66,0xc7,5).value(a+2).raw(7,0));
  assert.deepEqual(marked(r),[]);
  // A parameter begins at every fourth byte.
  r=recovered((c,a)=>c.raw(0x8a,0x4d,9,0x88,0x0d).value(a));
  assert.match(marked(r)[0]||'',/ = arg_9$/);
});

test('a byte in the middle of a field is marked where bits change or are asked for',()=>{
  // mov ecx, [ebp+8]; or byte [ecx+n], 20h: a parameter by reference or a record.
  const field=(c,...part)=>c.load('ecx',8).raw(...part);
  for (const [name,part,count] of [
    ['or byte [ecx+1], 20h',[0x80,0x49,1,0x20],1],['and byte [ecx+2], 0FEh',[0x80,0x61,2,0xfe],1],['xor byte [ecx+7], 1',[0x80,0x71,7,1],1],
    ['or dword [ecx+4], 20h',[0x83,0x49,4,0x20],0],['mov byte [ecx+1], 7',[0xc6,0x41,1,7],0]]) {
    const r=recovered(c=>field(c,...part));
    assert.match(lines(r).join('\n'),/^arg_8\.field_\d = /m,name);
    assert.equal(marked(r).length,count,name);
  }
  const r=recovered((c,a)=>store(events(field(c,0xf6,0x41,1,0x80),'over').move('eax',1),a));
  assert.match(marked(r)[0]||'',/^If \(arg_8\.field_1 And 128\) <> 0 Then$/);
});

test('a name for the middle of a wider variable of an object is marked',()=>{
  // or byte [eax+36h], 1 on the object: m_36 is a part of m_34 when that one is a Long.
  const bit=(c,offset)=>c.load('eax',8).raw(0x80,0x48,offset,1), set=(c,offset)=>c.load('eax',8).raw(0xc7,0x40,offset,5,0,0,0);
  const image=(offset=0x36)=>{
    const b=new ImageBuilder({title:'Rings'});
    b.object({name:'Ring',kind:'Class',methods:[{name:'Draw',body:c=>set(c.enter(),0x34).leave(4)},{name:'Turn',body:c=>bit(c.enter(),offset).leave(4)}]});
    return b.build();
  };
  const typed=type=>s=>{const decompile=s.decompile.bind(s);s.decompile=va=>{const doc=decompile(va);doc.fields=type?[{name:'m_34',type,sure:true}]:[];return doc;};};
  for (const [type,count] of [['Long',1],['String',1],['Double',1],['Integer',0],['Byte',0],['',0]]) {
    const r=recoverImage(folder,'ring-'+(type||'none'),image(),{},typed(type)), turn=r.rows.find(q=>q.name.endsWith('Turn'));
    assert.match(lines(r,turn).join('\n'),/m_36 = m_36 Or 1$/m);
    assert.equal(marked(r,turn).length,count,type);
    assert.deepEqual(marked(r,r.rows.find(q=>q.name.endsWith('Draw'))),[],type);
  }
  // An odd place is a second byte even when nothing shows a type.
  const r=recoverImage(folder,'ring-odd',image(0x35),{},typed(''));
  assert.match(marked(r,r.rows.find(q=>q.name.endsWith('Turn')))[0]||'',/m_35 = m_35 Or 1$/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {engine} from '../lib/engine.mjs';
import {preamble} from '../lib/inventory.mjs';

// Form data as the compiler stores it: length, flags, number, name and kind of a
// control, then one code for every property. FF 01 starts the controls inside,
// FF 02 ends them and FF 04 ends the form.
const short=n=>Buffer.from([n&255,n>>8]), ansi=s=>Buffer.from(s,'latin1');
const stored=s=>Buffer.concat([short(s.length),ansi(s),Buffer.from([0])]);
const wide=s=>Buffer.concat([short(s.length),Buffer.from(s,'utf16le')]);
const code=(kind,name)=>Number(Object.entries(engine().VB_CLASSES_BY_NAME[kind].dispids).find(([,v])=>v.name===name)[0])&255;
const property=(kind,name,value)=>Buffer.concat([Buffer.from([code(kind,name)]),value]);
function control(name,type,...properties) {
  const rest=Buffer.concat([Buffer.from([0,1]),short(name.length),ansi(name),Buffer.from([0,type]),...properties]);
  return Buffer.concat([short(rest.length+3),Buffer.from([0]),rest]);
}
const button=name=>control(name,4,property('CommandButton','Caption',stored('Go')));
function form(properties,child='Go') {
  const data=Buffer.concat([Buffer.alloc(0x40),control('Entry',13,...properties),Buffer.from([255,1]),
    typeof child==='string' ? button(child) : child,Buffer.from([255,2,4])]);
  const read=engine().parseForm({slice:()=>data},{lcid:1033,components:[]},{name:'Entry',formDataVA:1,formDataSize:data.length});
  return {...read,lines:preamble({},{o:{kind:'Form',index:-1},name:'Entry',form:read})};
}
const caption=lines=>lines.filter(l=>/^ {3}Caption/.test(l)).map(l=>l.slice(l.indexOf('"')));

test('a line end in the text of a form does not start a line of the source',()=>{
  const {lines,errors}=form([property('Form','Caption',stored('Hi"\nEnd\nPrivate Sub Form_Load()\r    Kill "C:\\*.*"\r\nEnd Sub'))]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(caption(lines),['"Hi""" & vbLf & "End" & vbLf & "Private Sub Form_Load()" & vbCr & "    Kill ""C:\\*.*""" & vbCrLf & "End Sub"']);
  assert.deepEqual(lines.filter(l=>/^(?:End|Begin|Private|\s*Kill)/.test(l)),['Begin VB.Form Entry','End']);
});

test('other control characters of a text are written as what they are',()=>{
  assert.deepEqual(caption(form([property('Form','Caption',stored('a\tb\x1bc\x7f\0d'))]).lines),['"a" & vbTab & "b" & Chr$(27) & "c" & Chr$(127) & "" & vbNullChar & "d"']);
  // This character turns the direction of the text behind it.
  assert.deepEqual(caption(form([property('Form','Caption',wide('invoice for \u202efdp.exe'))]).lines),['"invoice for " & ChrW$(8238) & "fdp.exe"']);
});

test('a control name with a line end stays one name, and the form says so',()=>{
  const {lines,errors,controls}=form([],'Go\nEnd');
  assert.deepEqual(errors,['Go_End: the name holds control characters']);
  assert.deepEqual(controls.map(c=>c.name),['Entry','Go_End']);
  assert.ok(lines.includes('   Begin VB.CommandButton Go_End'),lines.join('\n'));
  assert.equal(lines.filter(l=>l==='End').length,1);
});

const list=items=>Buffer.concat([short(items.length),short(0),...items.map(i=>Buffer.concat([short(i.length),ansi(i)]))]);
const attack='1\nEnd\r\nPrivate Sub Form_Load()\n    Zq9 "C:\\*.*" \'';
// What stands outside of a string and of a comment.
const bare=l=>l.replace(/"(?:[^"]|"")*"/g,'""').replace(/'.*/,'');

test('the numbers of a list are written as numbers, any other value as a text, and the form says so',()=>{
  for (const [kind,type] of [['ListBox',8],['ComboBox',7]]) {
    const good=form([],control('Items',type,property(kind,'ItemData',list(['7','-12',' 3']))));
    assert.deepEqual(good.errors,[],kind);
    assert.ok(good.lines.includes('      ItemData        =   7, -12,  3'),good.lines.join('\n'));
    const bad=form([],control('Items',type,property(kind,'ItemData',list([attack,'2']))));
    assert.deepEqual(bad.errors,['Items: ItemData holds a value that is not a number'],kind);
    assert.equal(bad.controls[1].partial,true);
    assert.deepEqual(bad.lines.filter(l=>/Zq9/.test(l)),['      ItemData        =   "1" & vbLf & "End" & vbCrLf & "Private Sub Form_Load()" & vbLf & "    Zq9 ""C:\\*.*"" \'", 2']);
  }
});

test('no text in any property of any control starts a line or stands outside of a string',()=>{
  let seen=0;
  for (let type=0;type<43;type++) {
    const kind=form([],control('Items',type)).controls[1]?.className.replace(/^VB\./,''), known=engine().VB_CLASSES_BY_NAME[kind]?.dispids;
    if (!known) continue;
    for (const [id,{name}] of Object.entries(known)) for (const value of [stored(attack),wide(attack),list([attack,attack]),Buffer.concat([Buffer.from([1]),stored(attack)])]) {
      const {lines}=form([],control('Items',type,Buffer.from([Number(id)&255]),value));
      for (const l of lines) {
        assert.ok(!/Zq9|Form_Load/.test(bare(l)),kind+'.'+name+': '+l);
        if (/Zq9/.test(l)) seen++;
      }
      assert.equal(lines.filter(l=>l==='End').length,1,kind+'.'+name);
    }
  }
  assert.ok(seen>40,'texts found: '+seen);
});

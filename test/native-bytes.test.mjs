import test from 'node:test';
import assert from 'node:assert/strict';
import {engine,openProject} from '../lib/engine.mjs';
import {decompile} from '../lib/decompile.mjs';
import {checkLines} from '../lib/native-check.mjs';
import {example} from '../lib/example.mjs';

// A compiler writes x And &HFFFFFFFC as and al, 0FCh: the other three bytes stay. The
// constant of such an instruction depends on the value that its byte is a part of.
const code=0x980, facts=0xd00, cell=0x401100;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');}, hex=n=>Buffer.from([n&255]).toString('hex');
const from=le(cell+8), to=le(cell+12), slot='e8';
function open(body) {
  const image=example('native'), pe=image.readUInt32LE(0x3c), at=pe+24+image.readUInt16LE(pe+20);
  // Module variables get names when their section can be written.
  for (let k=0;k<image.readUInt16LE(pe+6);k++) image.writeUInt32LE((image.readUInt32LE(at+40*k+36)|0x80000000)>>>0,at+40*k+36);
  const bytes=Buffer.from(('558bec 83ec60'+body+'8be5 5d c20400').replace(/\s+/g,''),'hex');
  assert.ok(code+bytes.length<facts);
  bytes.copy(image,code);
  const ctx=openProject(image), {s}=ctx, f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4;s.project.objects[0].kind='Module';
  return {ctx,s,f};
}
const read=body=>{const {ctx,f}=open(body);return decompile(ctx,f).doc.lines.filter(l=>l.text);};
const code1=body=>read(body).filter(l=>l.kind!=='decl').map(l=>l.text.trim().replace('global_401108','x').replace('global_40110C','y'));

const widths={
  Long:{load:'a1'+from,store:'a3'+to,bits:32,values:[0,1,0x80,0xff,0x1234,0x8000,0x12345678,-1,-0x12345678,0x7fffffff]},
  Integer:{load:'66a1'+from,store:'66a3'+to,bits:16,values:[0,1,0x80,0xff,0x1234,0x7fff,-1,-0x8000,-0x1234]},
  Byte:{load:'a0'+from,store:'a2'+to,bits:8,values:[0,1,0x7f,0x80,0xf0,0xff]},
};
const constants=[0x01,0x0f,0x20,0x7f,0x80,0x9f,0xc0,0xf0,0xfc,0xfe], apply={And:(a,b)=>a&b,Or:(a,b)=>a|b,Xor:(a,b)=>a^b};
const forms={And:{al:'24',ah:'80e4'},Or:{al:'0c',ah:'80cc'},Xor:{al:'34',ah:'80f4'}};
const cut=(v,bits)=>bits===32?v|0:bits===16?(v<<16)>>16:v&255;

test('And, Or and Xor on one byte are written for the whole value',()=>{
  for (const [type,w] of Object.entries(widths)) for (const [op,parts] of Object.entries(forms)) for (const [part,opcode] of Object.entries(parts)) {
    if (type==='Byte' && part==='ah') continue;
    for (const c of constants) {
      const name=[type,op,part,c].join(' '), lines=read(w.load+opcode+hex(c)+w.store), text=lines.at(-1).text.trim(), m=/^global_40110C = global_401108 (\w+) (-?\d+)$/.exec(text);
      assert.equal(m?.[1],op,name+': '+text);
      assert.deepEqual(lines.at(-1).issues||[],[],name+': '+text);
      const shift=part==='ah'?8:0;
      for (const x of w.values) {
        const old=(x>>shift)&255, result=cut((x&~(255<<shift))|((apply[op](old,c)&255)<<shift),w.bits);
        assert.equal(cut(apply[op](x,+m[2]),w.bits),result,name+' with '+x+': '+text);
        if (type!=='Byte') assert.equal(apply[op](x,+m[2]),result,name+' leaves the range with '+x+': '+text);
      }
    }
  }
});

test('a test of one byte asks for the bits of that byte',()=>{
  const step='a3'+to;
  for (const [part,opcode] of [['al','a8'],['ah','f6c4']]) for (const c of constants) {
    const [line]=code1(widths.Long.load+opcode+hex(c)+'7405'+step), m=/^If \(x And (\d+)\) <> 0 Then$/.exec(line);
    assert.equal(m && +m[1],part==='ah'?c<<8:c,part+' '+c+': '+line);
  }
  // test al, al after a Long was loaded is x And &HFF, after a Byte was loaded the Byte itself
  assert.equal(code1(widths.Long.load+'84c0 7405'+step)[0],'If (x And 255) <> 0 Then');
  assert.equal(code1(widths.Byte.load+'84c0 7405 a2'+to)[0],'If x <> 0 Then');
  assert.equal(code1(widths.Long.load+'3cfc 7505'+step)[0],'If (x And 255) = 252 Then');
  assert.equal(code1(widths.Byte.load+'3cfc 7505 a2'+to)[0],'If x = 252 Then');
});

test('sums, products and quotients of bytes have no sign',()=>{
  const byte=body=>code1(widths.Byte.load+body+'a2'+to).at(-1);
  for (const c of [0x64,0x80,0xc8,0xff]) {
    assert.equal(byte('04'+hex(c)),'y = x + '+c);
    assert.equal(byte('2c'+hex(c)),'y = x - '+c);
    assert.equal(byte('b1'+hex(c)+'f6e1'),'y = x * '+c);
    assert.equal(byte('32e4 b1'+hex(c)+'f6f1'),'y = x \\ '+c);
    assert.equal(byte('32e4 b1'+hex(c)+'f6f1 8ac4'),'y = x Mod '+c);
  }
});

test('the low byte that a Long loses to xor al, al is a mask, and the second byte is read as one',()=>{
  const cleared=read(widths.Long.load+'32c0'+widths.Long.store).at(-1);
  assert.match(cleared.text,/= global_401108 And -256$/);
  assert.deepEqual(cleared.issues,['unproven-line'],'the register may also hold a Byte');
  assert.equal(code1(widths.Long.load+'2400'+widths.Long.store)[0],'y = x And -256');
  assert.equal(code1(widths.Long.load+'0cff'+widths.Long.store)[0],'y = x Or 255');
  assert.equal(code1(widths.Long.load+'8acc 880d'+to)[0],'y = (x And 65280) \\ 256');
  // Nothing shows whether this byte in memory is a whole variable.
  const open=read('8025'+from+'7f').at(-1);
  assert.deepEqual([open.text.trim(),open.issues],['global_401108 = global_401108 And 127',['unproven-line']]);
});

test('a part of a register keeps to the value that it belongs to',()=>{
  const third=le(cell+16), last=le(cell+20), long=widths.Long.load, wide='0fbf05'+from, byte='0fb605'+from, all=widths.Long.store;
  const text=body=>read(body).filter(l=>l.kind!=='decl').map(l=>(l.issues?.length?'? ':'')+l.text.trim().replace(/global_4011(08|0C|10|14)/g,(_,n)=>({'08':'x','0C':'y',10:'z',14:'w'})[n]));
  for (const [name,body,...shown] of [
    // A widened Integer: the bit of its sign belongs to 17 bits, any other one to one.
    ['or ah, 80h on an Integer',wide+'80cc80'+all,'? y = x Or 32768'],
    ['or ah, 40h on an Integer',wide+'80cc40'+all,'y = x Or 16384'],
    ['xor ax, 0FF00h, four bytes',wide+'6681f000ff'+all,'? y = x Xor -256'],
    ['xor ax, 0FF00h, two bytes',wide+'6681f000ff 66a3'+to,'y = x Xor -256'],
    ['neg ax, four bytes',wide+'66f7d8'+all,'? y = -x'],
    ['neg ax, two bytes',wide+'66f7d8 66a3'+to,'y = -x'],
    // An overflow of a byte does not reach the other three.
    ['add al, four bytes',byte+'04c0'+all,'? y = x + 192'],
    ['add al, one byte',byte+'04c0 a2'+to,'y = x + 192'],
    ['or ah, 20h on a Byte',byte+'80cc20'+all,'y = x Or 8192'],
    // div leaves the quotient in al and the remainder in ah, also after al is stored.
    ['div cl',widths.Byte.load+'32e4 b103 f6f1 a2'+to+'8825'+third,'y = x \\ 3','z = x Mod 3'],
    // A new byte in a register that held a Long.
    ['mov al over a Long, four bytes','a1'+third+'a3'+last+widths.Byte.load+all,'w = z','? y = x'],
    ['mov al over a Long, one byte','a1'+third+'a3'+last+widths.Byte.load+'a2'+to,'w = z','y = x'],
    // Copies of a part.
    ['movzx eax, al',long+'0fb6c0'+all,'y = x And 255'],
    ['movzx eax, ax',long+'0fb7c0'+all,'y = x And 65535'],
    ['movsx eax, al',long+'0fbec0'+all,'? y = x And 255'],
    ['movsx eax, ax',long+'0fbfc0'+all,'? y = x'],
    ['movsx of a Byte','0fbe05'+from+all,'? y = x'],
    ['shr al on a Long',long+'c0e804'+all,'? y = x \\ 16'],
    // setge al; dec eax: True becomes 0 and False -1.
    ['setge, dec','8b15'+from+'33c0 83fa05 0f9dc0 48 66a3'+to,'y = x < 5'],
    ['setge, neg','8b15'+from+'33c0 83fa05 0f9dc0 f7d8 66a3'+to,'y = x >= 5'],
  ]) assert.deepEqual(text(body),shown,name);
});

test('the sign of a byte is its highest bit',()=>{
  const long=widths.Long.load, step=widths.Long.store;
  const first=body=>{const l=read(body)[0];return (l.issues?.length?'? ':'')+l.text.trim().replace('global_401108','x');};
  for (const [name,body,shown] of [
    ['test al, al; jns',long+'84c0 7905','If (x And 128) <> 0 Then'],
    ['test al, al; js',long+'84c0 7805','If (x And 128) = 0 Then'],
    ['cmp al, 0; jns',long+'3c00 7905','If (x And 128) <> 0 Then'],
    ['test ah, ah; jns',long+'84e4 7905','If (x And 32768) <> 0 Then'],
    // VB has no signed byte, so another comparison with a sign has no text of its own.
    ['cmp al, 5; jge',long+'3c05 7d05','? If (x And 255) < 5 Then'],
    // The lower half of a Long.
    ['test ax, 8000h; je',long+'66a90080 7405','If (x And 32768) <> 0 Then'],
    ['cmp ax, 5; jne',long+'6683f805 7505','? If x = 5 Then'],
  ]) assert.equal(first(body+step),shown,name);
});

test('and [x], 0 and or [x], -1 store a value like mov',()=>{
  const use='8b45'+slot+'a3'+to, long='c745'+slot;
  for (const [short,plain] of [['8365'+slot+'00',long+le(0)],['834d'+slot+'ff',long+le(-1)],['668365'+slot+'00','66c745'+slot+'0000']])
    assert.deepEqual(read(short+use+use).map(l=>l.text),read(plain+use+use).map(l=>l.text),short);
  assert.deepEqual(code1('8325'+from+'00'),['x = 0']);
});

test('the second reading knows a mask to the last bit',()=>{
  for (const [type,op,c,wrong] of [['Long','24',0xfc,[252,-5,-3,4]],['Long','0c',0x20,[32*256,31,33,0]],['Long','80cc',0x20,[32,8191,8193]],['Long','80e4',0x0f,[15,4095,-61440]],['Byte','34',0xf0,[-16,239,241]],['Integer','24',0xf0,[240,-15]]]) {
    const w=widths[type], body=w.load+op+hex(c)+w.store, marks=change=>{
      const {s,f}=open(body), flow=engine().disassembleFunction(s.an,f), doc=s.decompile(f.va), line=doc.lines.find(l=>/ (?:And|Or|Xor) -?\d+$/.test(l.text));
      if (change!==undefined) line.text=line.text.replace(/-?\d+$/,change);
      checkLines(s,f,doc,flow);
      return line.issues||[];
    };
    assert.deepEqual(marks(),[],body);
    for (const v of wrong) assert.deepEqual(marks(String(v)),['unproven-line'],type+' '+op+' as '+v);
  }
});

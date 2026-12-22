import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures in the non-runnable parser image, as in engine.test.mjs.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['rtcDoEvents','__vbaHresultCheckObj','__vbaVarMove','__vbaVarAdd','__vbaVarTstGt','__vbaNew','__vbaObjSet','__vbaStrCopy','__vbaI4Var','__vbaI4ErrVar','__vbaOnError','__vbaFreeVar','__vbaFreeVarList'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
function procedure(hex,{args=1,kind='Module',data=[]}={}) {
  const image=example('native');
  const bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  for (const [at,...list] of data) list.forEach((n,i)=>image.writeInt32LE(n|0,at+4*i));
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;
  s.project.objects[0].kind=kind;
  const r=s.decompile(f.va);
  return {header:r.header,body:r.lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text)};
}
// push ebp; mov ebp,esp; sub esp,60h ... mov esp,ebp; pop ebp; ret 4*args
const enter='558bec 83ec60', leave=(args=1)=>'8be5 5d c2'+Buffer.from([4*args,0]).toString('hex');
const at=n=>Buffer.from([256-n]).toString('hex'); // disp8 of [ebp-n]
const set=(n,v)=>'c745'+at(n)+le(v);
const fill=(n,tag,v)=>set(n-8,v)+set(n,tag); // a Variant at [ebp-n]
const lea={eax:'8d45',ecx:'8d4d',edx:'8d55'}, push={eax:'50',ecx:'51',edx:'52'};
const arg=n=>lea.ecx+at(n)+push.ecx;
const free=(...list)=>[...list].reverse().map(arg).join('')+'6a'+Buffer.from([list.length]).toString('hex')+rt('__vbaFreeVarList')+'83c4'+Buffer.from([4*list.length+4]).toString('hex');
const omitted=0x80020004;
// The same frame with an error record, which names the code that frees the temporaries: [ebp-n] and below.
const framed='558bec 83ec18 68'+le(base+0x200)+'50 83ec60 535657 8965e8 c745ec'+le(base+facts);
const size=hex=>Buffer.from(hex.replace(/\s+/g,''),'hex').length;
function temporaries(hex,n,opt={}) {
  const body=framed+hex+'5f5e5b'+leave(opt.args);
  return procedure(body+lea.ecx+at(n)+rt('__vbaFreeVar')+'c3',{...opt,data:[[facts,0x140004,0,0,base+code+size(body),0,0]]});
}

test('omitted optional arguments vanish and a Variant argument is its value, not its tag',()=>{
  // arg_8.Add 1 through the vtable; the HRESULT check names the interface of Collection
  const r=procedure(enter+'8b4508'+fill(0x20,10,omitted)+fill(0x30,10,omitted)+fill(0x40,10,omitted)+fill(0x50,2,1)+
    arg(0x20)+arg(0x30)+arg(0x40)+arg(0x50)+'50 8b10 ff5220 85c0 7d11 6a20 68'+le(base+facts)+'ff7508 50'+rt('__vbaHresultCheckObj')+free(0x20,0x30,0x40,0x50)+leave(),
  {data:[[facts,0xa4c46780,0x101b499f,0xaa0078bb,0xbb3c3800]]});
  assert.equal(r.body.length,1,r.body.join('\n'));
  assert.match(r.body[0],/^arg_8\.\w+ 1$/);
});

test('Variant arithmetic does not show the temporary it passes through',()=>{
  // v = 5 : v = v + 2
  const r=temporaries(fill(0x50,2,5)+lea.edx+at(0x50)+lea.ecx+at(0x30)+rt('__vbaVarMove')+
    fill(0x50,2,2)+lea.eax+at(0x30)+'50'+arg(0x50)+lea.edx+at(0x40)+'52'+rt('__vbaVarAdd')+'8bd0'+lea.ecx+at(0x30)+rt('__vbaVarMove'),0x40);
  assert.deepEqual(r.body,['var_30 = 5','var_30 = var_30 + 2']);
});

test('a Variant comparison keeps the left operand on the left',()=>{
  // If v > 3 Then DoEvents
  const r=procedure(enter+rt('rtcDoEvents')+fill(0x50,0x8002,3)+lea.eax+at(0x20)+'50'+arg(0x50)+rt('__vbaVarTstGt')+'6685c0 7406'+rt('rtcDoEvents')+leave());
  assert.ok(r.body.includes('If var_20 > 3 Then'),r.body.join('\n'));
});

test('New names Collection from its class identifier',()=>{
  const r=procedure(enter+'68'+le(base+facts)+rt('__vbaNew')+'50'+arg(0x14)+rt('__vbaObjSet')+'ff7508'+rt('__vbaObjSet')+leave(),
    {data:[[facts,0,base+facts+16,base+facts+32,0,0xa4c4671c|0,0x101b499f,0xaa0078bb|0,0xbb3c3800|0,1]]});
  assert.ok(r.body.some(l=>/New Collection$/.test(l)),r.body.join('\n'));
});

test('the prologue copy of a ByVal String is the parameter',()=>{
  // mov edx,[ebp+8]; lea ecx,[ebp-14h]; call __vbaStrCopy; mov eax,[ebp-14h]
  const r=procedure(enter+'8b5508'+lea.ecx+at(0x14)+rt('__vbaStrCopy')+rt('rtcDoEvents')+'8b45'+at(0x14)+leave());
  assert.deepEqual(r.body,['DoEvents','Quantity = arg_8']);
});

test('CLng is printed for the helper of CLng, not for the conversion VB adds',()=>{
  const one=name=>procedure(enter+rt('rtcDoEvents')+lea.eax+at(0x20)+'50'+rt(name)+'8bf0'+rt('rtcDoEvents')+'8bc6'+leave()).body.at(-1);
  assert.equal(one('__vbaI4Var'),'Quantity = var_20');
  assert.equal(one('__vbaI4ErrVar'),'Quantity = CLng(var_20)');
});

test('a by-value Variant is told from pushed numbers by how it was written',()=>{
  // sub esp,10h; mov edx,esp; [edx] = {2, 7}; push 3; call itself(3, 7)
  const head=enter+rt('rtcDoEvents')+'83ec10 8bd4 c70202000000 c7420807000000 6a03', here=Buffer.from(head.replace(/\s+/g,''),'hex').length;
  const r=procedure(head+'e8'+le(-(here+5))+leave(5),{args:5});
  assert.ok(r.body.some(l=>/Quantity[ (]3, 7\)?$/.test(l)),r.body.join('\n'));
});

test('a call does not move past a statement that changes the handler',()=>{
  // n = f(1) : On Error GoTo 0 : Quantity = n, with n in esi
  const head=enter+rt('rtcDoEvents')+'6a01', here=Buffer.from(head.replace(/\s+/g,''),'hex').length;
  const r=procedure(head+'e8'+le(-(here+5))+'8bf0 6a00'+rt('__vbaOnError')+'8bc6'+leave());
  const f=r.body.findIndex(l=>/= Quantity\(1\)$/.test(l)), h=r.body.indexOf('On Error GoTo 0');
  assert.ok(f>=0&&f<h,r.body.join('\n'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {engine,openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';

// Hand-assembled procedures in the non-runnable parser image: the code lies in
// a section without the execute flag and the image has no entry point.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['__vbaOnError','__vbaR4ForNextCheck','__vbaRaiseEvent','rtcDoEvents','__vbaResume','__vbaGosub','__vbaGosubReturn'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
/** Decompile one procedure. data: [offset, dword...] rows written before the image is read. */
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
  return {header:r.header,body:r.lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text),lines:r.lines};
}

test('a value left in eax is the result of a module function',()=>{
  // mov eax,[esp+4]; add eax,1; ret 4
  const r=procedure('8b442404 83c001 c20400');
  assert.match(r.header,/^Public Function Quantity\(arg_8\) As Long$/);
  assert.deepEqual(r.body,['Quantity = arg_8 + 1']);
});

test('a value left in st(0) is the result of a module function',()=>{
  // fld dword [esp+4]; fadd dword [1.5]; ret 4
  const r=procedure('d9442404 d805'+le(base+facts)+'c20400',{data:[[facts,0x3fc00000]]});
  assert.match(r.header,/^Public Function Quantity\(ByVal arg_8 As Single\) As Single$/);
  assert.deepEqual(r.body,['Quantity = arg_8 + 1.5']);
});

test('an object method returns its value through the last pointer',()=>{
  // mov eax,[esp+8]; mov dword [eax],3; xor eax,eax; ret 8
  const r=procedure('8b442408 c70003000000 33c0 c20800',{args:2,kind:'Class'});
  assert.match(r.header,/^Public Function Quantity\(\) As Long$/);
  assert.deepEqual(r.body,['Quantity = 3']);
});

// push ebp; mov ebp,esp; sub esp,18h; push handler; push eax; sub esp,20h; push ebx,esi,edi;
// mov [ebp-18h],esp; mov [ebp-14h],record
const enter='558bec 83ec18 68'+le(base+0x200)+'50 83ec20 535657 8965e8 c745ec'+le(base+facts);
const leave='5f5e5b 8be5 5d c20400';
const line=n=>'c745fc'+le(n);

test('numbered statements after On Error Resume Next stay',()=>{
  const r=procedure(enter+line(1)+line(2)+'6aff'+rt('__vbaOnError')+
    line(3)+'8b4508 83c001 8945d8'+ // x = arg + 1
    line(4)+'8b45d8 6bc003 8945d8'+ // x = x * 3
    line(5)+'8b4dd8 894ddc 8b45dc'+leave,
  {data:[[facts,0x140040,0,0,0,0,0]]});
  assert.equal(r.body[0],'On Error Resume Next');
  assert.equal(r.body.length,4,r.body.join('\n'));
  assert.match(r.body[1],/^(\w+) = arg_8 \+ 1$/);
  assert.match(r.body[2],/^(\w+) = \1 \* 3$/);
  assert.match(r.body[3],/^Quantity = \w+$/);
  assert.match(r.header,/Function Quantity/);
});

test('a division stays before the handler that is switched on after it',()=>{
  // mov eax,10; cdq; idiv dword [ebp+8]; push 1; call __vbaOnError; mov eax,1
  const r=procedure(enter+rt('rtcDoEvents')+'b80a000000 99 f77d08 6a01'+rt('__vbaOnError')+'b801000000'+leave,{data:[[facts,0x140000,0,0,0,0,0]]});
  assert.deepEqual(r.body.slice(0,3),['DoEvents','tmp1 = 10 \\ arg_8','On Error GoTo ErrorHandler']);
  assert.equal(r.body[3],'Quantity = 1');
});

test('a loop that counts in a register is For ... Next and steps once',()=>{
  // xor eax,eax; mov ecx,1; cmp [esp+4],ecx; jl end
  // next: add eax,ecx; add ecx,1; cmp ecx,[esp+4]; jle next; end: ret 4
  const r=procedure('33c0 b901000000 394c2404 7c0b 03c1 83c101 3b4c2404 7ef5 c20400');
  assert.deepEqual(r.body.slice(0,3),['For i = 1 To arg_8','local1 = local1 + i','Next i']);
  assert.equal(r.body.at(-1),'Quantity = local1');
  // with the test turned round the loop is not a For of this step
  const other=procedure('33c0 b901000000 394c2404 7c0b 03c1 83c101 3b4c2404 7df5 c20400');
  assert.ok(!other.body.some(t=>/^For /.test(t)),other.body.join('\n'));
  assert.equal(other.body.filter(t=>/^(local\d+) = \1 \+ 1$/.test(t)).length,1);
});

test('the helper of a Single loop becomes the limit test',()=>{
  // sub esp,8; mov dword [esp],0; mov dword [esp+4],0
  // next: fld [esp+4]; fadd [esp]; fstp [esp+4]; fld [esp]; fadd [0.25]; fstp [esp]
  // push 0.25; push 2.0; push [esp+8]; call check; test eax,eax; jne next
  // fld [esp+4]; add esp,8; ret 4
  const body='d9442404 d80424 d95c2404 d90424 d805'+le(base+facts)+'d91c24 680000803e 6800000040 ff742408'+rt('__vbaR4ForNextCheck')+'85c0';
  const size=Buffer.from(body.replace(/ /g,''),'hex').length+2;
  const r=procedure('83ec08 c7042400000000 c744240400000000'+body+'75'+(256-size).toString(16)+'d9442404 83c408 c20400',{data:[[facts,0x3e800000]]});
  assert.deepEqual(r.body.slice(0,3),['For i = 0 To 2# Step 0.25','var_0 = var_0 + i','Next i']);
});

test('two dwords that the coprocessor reads as a Double print as one value',()=>{
  // sub esp,8; mov dword [esp],0; mov dword [esp+4],3FF80000h; fld qword [esp]; fadd qword [esp+0Ch]; add esp,8; ret 8
  const r=procedure('83ec08 c7042400000000 c74424040000f83f dd0424 dc44240c 83c408 c20800',{args:2});
  assert.match(r.header,/^Public Function Quantity\(ByVal arg_8 As Double\) As Double$/);
  assert.deepEqual(r.body,['Quantity = 1.5 + arg_8']);
});

test('RaiseEvent takes its arguments from the pushed Variants, last one lowest',()=>{
  // call DoEvents; sub esp,10h; Variant(Long 7); sub esp,10h; Variant(Double 2.5); push 2; push 9; push 0; call; add esp,2Ch; ret 4
  const r=procedure(rt('rtcDoEvents')+'83ec10 c7042403000000 c744240807000000 83ec10 c7042405000000 c744240800000000 c744240c00000440 6a02 6a09 6a00'+rt('__vbaRaiseEvent')+'83c42c c20400');
  assert.ok(r.body.includes('RaiseEvent Event_9(7&, 2.5)'),r.body.join('\n'));
});

test('GoSub names its label and Return ends the subroutine',()=>{
  // push ebp; mov ebp,esp; sub esp,30h; lea eax,[ebp-30h]; push eax; call gosub; test eax,eax; je sub
  // mov eax,[ebp+8]; mov esp,ebp; pop ebp; ret 4 ; sub: add dword [ebp+8],1; lea eax,[ebp-30h]; push eax; call return
  const r=procedure('558bec 83ec30 8d45d0 50'+rt('__vbaGosub')+'85c0 7409 8b4508 8be5 5d c20400 83450801 8d45d0 50'+rt('__vbaGosubReturn'));
  const [,label]=/^GoSub (Label_[0-9A-F]+)$/.exec(r.body[0]) || assert.fail(r.body.join('\n'));
  const at=r.body.indexOf(label+':');
  assert.ok(at>0,r.body.join('\n'));
  assert.deepEqual(r.body.slice(at+1),['arg_8 = arg_8 + 1','Return']);
});

test('a value read before its variable changes is kept',()=>{
  // mov ecx,[g]; mov dword [g],5; mov eax,ecx; ret 4
  const g=le(base+0x5000);
  const r=procedure('8b0d'+g+'c705'+g+'05000000 8bc1 c20400');
  const [first,second,last]=r.body;
  const [,kept,name]=/^(tmp\d+) = (\w+)$/.exec(first) || assert.fail(r.body.join('\n'));
  assert.equal(second,name+' = 5');
  assert.equal(last,'Quantity = '+kept);
});

test('calls and instructions with an effect never vanish',()=>{
  // call DoEvents; movsd; mov eax,1; ret 4
  const r=procedure(rt('rtcDoEvents')+'a5 b801000000 c20400');
  assert.equal(r.body[0],'DoEvents');
  assert.match(r.body[1],/^' asm: movsd/);
  assert.equal(r.body[2],'Quantity = 1');
});

test('a type library reference says with bit 16 whether it holds a GUID',()=>{
  // One class with three interfaces of another library; the low half of the flags only counts references.
  const guids=['11111111222233334444555555555555','66666666777788889999AAAAAAAAAAAA'];
  const type=Buffer.alloc(0x64), info=Buffer.alloc(36), refs=Buffer.alloc(48), ids=Buffer.alloc(48);
  type.writeUInt32LE(5,0);type.writeUInt16LE(3,0x4c);
  for (const at of [0x2c,0x34,0x3c]) type.writeInt32LE(-1,at);
  [[0x10001,0],[0x10002,24],[3,24]].forEach(([flags,id],i)=>{info.writeUInt32LE(flags,12*i);info.writeInt32LE(id,12*i+8);});
  [0,1,2].forEach(i=>{refs.writeInt32LE(12*i|1,16*i);refs.writeInt32LE(i<2?16*(i+1):-1,16*i+12);});
  guids.forEach((g,i)=>Buffer.from(g,'hex').copy(ids,24*i));
  const head=Buffer.alloc(0x54+4+15*16);
  head.writeUInt32LE(0x5446534d,0);head.writeUInt32LE(1,0x20);
  for (let i=0;i<15;i++) head.writeInt32LE(-1,0x58+16*i);
  let at=head.length;
  for (const [i,part] of [[0,type],[1,info],[3,refs],[5,ids]]) {head.writeInt32LE(at,0x58+16*i);head.writeInt32LE(part.length,0x5c+16*i);at+=part.length;}
  const [found]=engine().loadTypeLibFromFile(Buffer.concat([head,type,info,refs,ids])).types;
  assert.deepEqual(found.impls.map(i=>i.guid),['{11111111-2222-3333-4444-555555555555}','{66666666-7777-8888-9999-AAAAAAAAAAAA}','']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {openProject} from '../lib/engine.mjs';
import {example} from '../lib/example.mjs';
import {inferredHeader} from '../lib/recover.mjs';

// Hand-assembled procedures in the non-runnable parser image, as in engine.test.mjs.
const base=0x400000, code=0x980, facts=0xd00, slots=0xf00;
const le=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n|0);return b.toString('hex');};
const helpers=['__vbaStrCopy','__vbaVarDup','__vbaLenBstr','__vbaCyAdd','__vbaDateR8','__vbaCyI2'];
const rt=name=>'ff15'+le(base+slots+4*helpers.indexOf(name));
const size=hex=>hex.replace(/\s+/g,'').length/2;
/** Code that ends with a call to the procedure itself. */
const callSelf=before=>before+'e8'+le(-size(before)-5);
function procedure(hex,{args=1,kind='Module',data=[],signature}={}) {
  const image=example('native'), bytes=Buffer.from(hex.replace(/\s+/g,''),'hex');
  bytes.copy(image,code);
  for (const [at,...list] of data) list.forEach((n,i)=>image.writeInt32LE(n|0,at+4*i));
  const {s}=openProject(image);
  helpers.forEach((name,i)=>s.an.iatNames.set(base+slots+4*i,name));
  const f=s.an.funcs[0];
  f.end=f.va+bytes.length;f.argBytes=4*args;f.signature=signature;
  s.project.objects[0].kind=kind;
  const r=s.decompile(f.va);
  return {header:r.header,decl:r.lines.filter(l=>l.kind==='decl').map(l=>l.text),body:r.lines.filter(l=>l.text&&l.kind!=='decl').map(l=>l.text)};
}
const enter='558bec 83ec40', leave=(bytes=4)=>'8be5 5d c2'+Buffer.from([bytes,0]).toString('hex');

test('the copy that the callee makes of a ByVal argument is the parameter',()=>{
  // mov edx,[ebp+8]; lea ecx,[ebp-18h]; __vbaStrCopy; lea edx,[ebp+0Ch]; lea ecx,[ebp-28h]; __vbaVarDup; Len(copy)
  const r=procedure(enter+'8b5508 8d4de8'+rt('__vbaStrCopy')+'8d550c 8d4dd8'+rt('__vbaVarDup')+'8b45e8 50'+rt('__vbaLenBstr')+'40'+leave(20),{args:5}); // inc eax
  assert.equal(r.header,'Public Function Quantity(ByVal arg_8 As String, ByVal arg_C As Variant) As Long');
  assert.deepEqual(r.body,['Quantity = Len(arg_8) + 1']);
});

test('the type of a parameter follows from the instructions that decide it',()=>{
  const header=(hex,args)=>procedure(hex,{args}).header;
  // movsx eax,word [esp+4]
  assert.match(header('0fbf442404 c20400',1),/\(ByVal arg_8 As Integer\)/);
  // mov eax,[esp+4]; add eax,1; jo
  assert.match(header('8b442404 83c001 7003 c20400 c20400',1),/\(ByVal arg_8 As Long\)/);
  // the two dwords go to a Currency helper as one value
  assert.match(header(enter+'ff750c ff7508 6a00 6810270000'+rt('__vbaCyAdd')+leave(8),2),/\(ByVal arg_8 As Currency\)/);
  // mov eax,[esp+4]; fld qword [eax]: read through the address
  assert.match(header('8b442404 dd00 c20400',1),/\(arg_8 As Double\)/);
  // a test for zero fits a Boolean, a Long, a text and an object
  assert.match(header('33c0 837c240400 7405 b801000000 c20400',1),/\(arg_8\)/);
});

test('the operand that was called first is the left one of an integer sum',()=>{
  // Len(a) in esi; Len(b) in eax; add eax,esi
  const r=procedure(enter+'ff7508'+rt('__vbaLenBstr')+'8bf0 ff750c'+rt('__vbaLenBstr')+'03c6'+leave(8),{args:2});
  assert.deepEqual(r.body,['Quantity = Len(arg_8) + Len(arg_C)']);
  // fld dword [esp+4]; fadd st,st
  assert.deepEqual(procedure('d9442404 d8c0 c20400').body,['Quantity = arg_8 * 2']);
});

test('True and False that neg makes are the comparison itself',()=>{
  // fld [Me.m_34]; fcomp [0.5]; test ah,41h; jne; [out] = -1 / [out] = 0
  const store=n=>'8b4c2408'+n+'f7d8 668901 33c0 c20800';
  const r=procedure('8b442404 d94034 d81d'+le(base+facts)+'dfe0 f6c441 7513'+store('b801000000')+store('33c0'),{args:2,kind:'Class',data:[[facts,0x3f000000]]});
  assert.equal(r.header,'Public Function Quantity() As Boolean');
  assert.deepEqual(r.body,['Quantity = m_34 > 0.5']);
});

test('arguments are read as the declaration of the callee says',()=>{
  const signature={kind:'Sub',params:[{name:'a',type:'Single',offset:8},{name:'b',type:'Boolean',offset:12}],returns:''};
  // push -1; push 40200000h; call
  assert.deepEqual(procedure(callSelf('6aff 6800002040')+'c20800',{args:2,signature}).body,['Quantity 2.5, True']);
  // an integer that the coprocessor converts is the value itself, not the bits of a Single:
  // mov dword [ebp-18h],5; push ecx; fild dword [ebp-18h]; fstp dword [esp]; call
  const one={kind:'Sub',params:[{name:'a',type:'Single',offset:8}],returns:''};
  assert.match(procedure(callSelf(enter+'c745e805000000 51 db45e8 d91c24')+leave(),{signature:one}).body.at(-1),/^Quantity (5#?|var_18)$/);
  // an Integer 3 before a text and a Variant is no type tag
  const three={kind:'Sub',params:[{name:'a',type:'Integer',offset:8},{name:'b',type:'String',offset:12},{name:'c',type:'Variant',offset:16}],returns:''};
  // push 0; push 7; push 0; push 2 (Integer); push [esp+18h] (the text); push 3; call
  assert.deepEqual(procedure(callSelf('6a00 6a07 6a00 6a02 ff742418 6a03')+'c21800',{args:6,signature:three}).body,['Quantity 3, arg_C, 7']);
});

test('a member called on another object belongs to that object',()=>{
  // push 1; push [esp+0Ch]; call; xor eax,eax; ret 8
  const run=signature=>procedure(callSelf('6a01 ff74240c')+'33c0 c20800',{args:2,kind:'Class',signature}).body;
  const params=[{name:'n',type:'Long',offset:12}];
  assert.deepEqual(run({kind:'Sub',params,returns:''}),['arg_C.Quantity 1']);
  assert.deepEqual(run({kind:'Property Let',params,returns:''}),['arg_C.Quantity = 1']);
});

test('a variable that is read before the exit stays, with the final assignment',()=>{
  // x = a; If x > 5 Then x = 5; result = x
  const r=procedure(enter+'8b4508 8945e8 837de805 7e07 c745e805000000 8b45e8'+leave());
  assert.deepEqual(r.body,['var_18 = arg_8','If var_18 > 5 Then','var_18 = 5','End If','Quantity = var_18']);
});

test('a Currency argument is one value when the callee reads its two dwords as one',()=>{
  // push 0; push 15000; call; then what the callee does with its parameter
  const run=use=>procedure(callSelf(enter+'6a00 68983a0000')+use+leave(8),{args:2});
  // fild qword [ebp+8]; fstp st(0)
  const loaded=run('df6d08 ddd8');
  assert.match(loaded.header,/\(ByVal arg_8 As Currency\)/);
  assert.equal(loaded.body[0],'Quantity 1.5@');
  // CCur(0); cmp [ebp+0Ch],edx: the upper half meets the upper half of a Currency
  const compared=run('6a00'+rt('__vbaCyI2')+'39550c');
  assert.match(compared.header,/\(ByVal arg_8 As Currency\)/);
  assert.equal(compared.body[0],'Quantity 1.5@');
  // nothing in the callee joins the two dwords
  assert.equal(run('').body[0],'Quantity 15000, 0');
});

test('a variable passed to a ByRef Boolean is a Boolean',()=>{
  const signature=type=>({kind:'Sub',params:[{name:'a',type,byRef:true,offset:8}],returns:''});
  // lea eax,[ebp-18h]; push eax; call; cmp word [ebp-18h],0; je; the same call again
  const run=type=>procedure(callSelf(callSelf(enter+'8d45e8 50')+'66837de800 7409 8d45e8 50')+leave(),{signature:signature(type)});
  const flag=run('Boolean');
  assert.ok(flag.decl.includes('Dim var_18 As Boolean'));
  assert.ok(flag.body.includes('If var_18 Then'));
  const count=run('Integer');
  assert.ok(count.decl.includes('Dim var_18 As Integer'));
  assert.ok(count.body.includes('If var_18 <> 0 Then'));
});

test('a native header without a type record is marked',()=>{
  // Date and Double look alike in the code, and so do the classes.
  for (const h of ['Function F() As Double','Function F() As Object','Sub F(ByVal arg_8 As Double)','Sub F(arg_8 As Object, ByVal arg_C As Long)'])
    assert.deepEqual(inferredHeader('Public '+h),['incomplete-declaration'],h);
  assert.deepEqual(inferredHeader('Public Function F(ByVal arg_8 As Single) As String'),['inferred-declaration']);
  assert.deepEqual(inferredHeader('Public Function F() As Long'),['inferred-declaration']);
  assert.deepEqual(inferredHeader('Public Sub F(ByVal arg_8 As Long, arg_C)'),['incomplete-declaration']);
  assert.deepEqual(inferredHeader('Private Sub Main()'),[]);
});

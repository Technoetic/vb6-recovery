import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decode} from '../lib/pcode-decode.mjs';
import {readPCode,sharedDeclarations} from '../lib/pcode.mjs';
import {cleanup,Variable} from '../lib/pcode-frame.mjs';
import {session as build} from './support/pcode.mjs';

const {columns,tables}=JSON.parse(readFileSync(new URL('../vendor/pcode-opcodes.json',import.meta.url),'utf8'));
const at=Object.fromEntries(columns.map((name,i)=>[name,i]));
const opcodes=new Map();
tables.forEach((rows,lead)=>rows.forEach((row,op)=>{
  if (row && row[at.size] && !opcodes.has(row[at.mnemonic])) opcodes.set(row[at.mnemonic],{lead,op,size:+row[at.size],format:(row[at.operand_format]||'').match(/%\w/g)||[]});
}));

const base=0x400000, code=0x401000, pool=0x402000, data=0x403000, rtmi=0x404000;
// Writes instructions as [mnemonic, operand, ...]. A jump names a label, and a
// string of its own in the list places that label.
function assemble(list) {
  const labels=new Map(), out=[], fixes=[];
  const put=(v,n)=>{ for (let i=0;i<n;i++) out.push(Math.floor(v/2**(8*i))&255); };
  for (const item of list) {
    if (typeof item==='string') { labels.set(item,out.length);continue; }
    if (Array.isArray(item[0])) { out.push(...item[0]);continue; }
    const [mn,...args]=item, o=opcodes.get(mn);
    assert.ok(o,'No instruction '+mn);
    if (o.lead) out.push(0xFA+o.lead);
    out.push(o.op);
    const size=out.length;
    if (o.size<0) put(0,2);
    const start=out.length;
    for (const spec of o.format) {
      const v=args.shift();
      if (spec==='%l') { if (typeof v==='string') fixes.push([out.length,v]);put(typeof v==='string'?0:v,2); }
      else if (spec==='%L') for (const l of v) { fixes.push([out.length,l]);put(0,2); }
      else if (spec==='%N') for (const x of v) put(x,2);
      else if (spec==='%D') for (const x of v) put(x>>>0,4);
      else if (spec==='%F') for (const x of v) put(x&0xFFFF,2);
      else if (spec==='%x' || spec==='%v') { put(v,2);put(args.shift(),2); }
      else put(spec==='%4'?v>>>0:v&(spec==='%1'?0xFF:0xFFFF),{'%1':1,'%4':4}[spec]||2);
    }
    if (o.size<0) { out[size]=(out.length-start)&255;out[size+1]=(out.length-start)>>8; }
    else assert.equal(out.length-size+1,o.size,mn);
  }
  for (const [where,label] of fixes) { const v=labels.get(label);assert.notEqual(v,undefined,label);out[where]=v&255;out[where+1]=v>>8; }
  return Uint8Array.from(out);
}

// Memory with one module and one procedure. pool entries: a text, {va}, {dll,name}.
function session(list, {strings=[],signature,name='Work',argBytes=4}={}) {
  const mem=Buffer.alloc(0x8000), o=va=>va-base, imports=new Map(), bytes=assemble(list);
  const img={
    imageBase:base,sizeOfImage:mem.length,importsByIat:imports,
    sections:[{va:base,vsize:0x3000,characteristics:0x60000020},{va:data,vsize:0x1000,characteristics:0xC0000040}],
    isMapped:va=>va>=base && va<base+mem.length, offsetOf:va=>va>=base && va<base+mem.length ? va-base : -1,
    u8:va=>mem.readUInt8(o(va)),u16:va=>mem.readUInt16LE(o(va)),i16:va=>mem.readInt16LE(o(va)),u32:va=>mem.readUInt32LE(o(va)),
    guid:()=>'{00000000-0000-0000-0000-000000000000}',
    cstr:(va,n=260)=>{ const s=o(va), end=mem.indexOf(0,s);return end<0||end-s>n?null:mem.toString('latin1',s,end); },
    cwstr:va=>{ let t='';for (let s=o(va);mem.readUInt16LE(s);s+=2) t+=String.fromCharCode(mem.readUInt16LE(s));return t; },
    bytes:(va,n)=>mem.subarray(o(va),o(va)+n), slice:(va,n)=>mem.subarray(o(va),o(va)+n),
  };
  mem.set(bytes,o(code));
  let next=0x402800;
  strings.forEach((s,i)=>{
    if (typeof s==='string') {
      mem.writeUInt32LE(2*s.length,o(next));mem.write(s,o(next+4),'utf16le');
      mem.writeUInt32LE(next+4,o(pool+4*i));next+=8+2*s.length+(4-(2*s.length)%4)%4;
    } else mem.writeUInt32LE(s.va,o(pool+4*i));
    if (s.bytes) mem.set(s.bytes,o(s.va));
    // An import is reached through a jump: FF 25 and the address of its slot.
    if (s.runtime) { mem.writeUInt16LE(0x25FF,o(s.va));mem.writeUInt32LE(s.va+0x40,o(s.va+2));imports.set(s.va+0x40,{dll:'MSVBVM60.DLL',name:s.runtime}); }
  });
  const proc={va:code,size:bytes.length,rtmi,argBytes,frameSize:0x40,constPool:pool,obj:0,name,kind:'method'};
  const module={index:0,name:'Main',kind:'Module',infoVA:0x405000,optInfoVA:0,controls:[],methodNames:[],pcodeMethodCount:0,pcodeMethodsVA:0,modulePublicVA:data,publicBytesVA:0x405100,staticBytesVA:0,moduleStaticVA:0};
  mem.writeUInt16LE(12,o(0x405100));mem.writeUInt16LE(0x40,o(0x405102));
  const f={va:code,name,kind:'method',obj:0,argBytes,signature};
  const s={img,project:{projectName:'Demo',objects:[module],components:[],declares:[]},forms:new Map(),pcode:new Map([[code,proc]]),
    an:{funcByVA:new Map([[code,f]]),declareStubs:new Map(),funcs:[f]}};
  return {s,f};
}
function read(list, options) {
  const {s,f}=session(list,options), {doc,flow}=readPCode({s,cp:'cp1252'},f);
  const lines=doc.lines.filter(l=>l.kind!=='decl');
  return {doc,flow,s,text:lines.map(l=>'  '.repeat(Math.max(0,l.indent-1))+l.text),decl:doc.lines.filter(l=>l.kind==='decl').map(l=>l.text),
    issues:doc.lines.flatMap(l=>l.issues||[])};
}
const runtime=(name,va=0x402700)=>({va,runtime:name});
const A=-0x88, B=-0x8C, C=-0x90, D=-0x98;

test('assignments, precedence and conversions', ()=>{
  const r=read([['LitI4',7],['FStR4',A],['ILdRf',A],['LitI4',2],['AddI4'],['LitI4',3],['MulI4'],['FStR4',B],
    ['ILdRf',A],['ILdRf',B],['AddI4'],['FStR4',C],['ILdRf',C],['FStR4',A],['ExitProc']],{signature:{kind:'Sub',scope:'Public',params:[],returns:'',basis:'record'}});
  assert.deepEqual(r.text,['var_88 = 7','var_8C = (var_88 + 2) * 3','var_90 = var_88 + var_8C','var_88 = var_90']);
  assert.deepEqual(r.decl,['Dim var_88 As Long','Dim var_8C As Long','Dim var_90 As Long']);
  assert.equal(r.doc.header,'Public Sub Work()');
  assert.equal(r.doc.footer,'End Sub');
  assert.deepEqual(r.issues,[]);
});

test('text, concatenation and Boolean results', ()=>{
  const r=read([['LitStr',0],['FStStrCopy',B],['ILdRf',B],['LitStr',1],['ConcatStr'],['FStStr',B],['FFree1Str',-0xA0],
    ['ILdRf',B],['LitStr',0],['EqStr'],['FStI2',-0x92],['ExitProc']],{strings:['a"b','\r\n']});
  assert.deepEqual(r.text,['var_8C = "a""b"','var_8C = var_8C & vbCrLf','var_92 = var_8C = "a""b"']);
  assert.ok(r.decl.includes('Dim var_8C As String'));
  assert.ok(r.decl.includes('Dim var_92 As Boolean'));
});

test('If, Else, loops and the opposite of a condition', ()=>{
  const r=read([['ILdRf',A],['LitI4',5],['GtI4'],['BranchF','else'],['LitI4',1],['FStR4',B],['Branch','end'],
    'else',['LitI4',2],['FStR4',B],'end',
    'top',['ILdRf',A],['LitI4',9],['LtI4'],['BranchF','out'],['ILdRf',A],['LitI4',1],['AddI4'],['FStR4',A],['Branch','top'],'out',['ExitProc']]);
  assert.deepEqual(r.text,['If var_88 > 5 Then','  var_8C = 1','Else','  var_8C = 2','End If','Do While var_88 < 9','  var_88 = var_88 + 1','Loop']);
});

test('For and For Each with the edge for no repetition', ()=>{
  const r=read([['LitI4',1],['FLdRfVar',A],['LitI4',3],['ForI4',-0xA0,'after'],'body',['ILdRf',B],['ILdRf',A],['AddI4'],['FStR4',B],
    ['FLdRfVar',A],['NextI4',-0xA0,'body'],'after',['ExitProc']]);
  assert.deepEqual(r.text,['For var_88 = 1 To 3','  var_8C = var_8C + var_88','Next var_88']);
  const [first,body]=r.flow.blocks, after=r.flow.blocks.at(-1);
  assert.deepEqual(new Set(first.succ),new Set([body.start,after.start]));
  assert.deepEqual(new Set(body.succ),new Set([body.start,after.start]));
  const each=read([['FLdRfVar',B],['FLdRfVar',D],['ForEachCollVar',-0xB0,'after'],'body',['ILdRf',A],['LitI4',1],['AddI4'],['FStR4',A],
    ['FLdRfVar',D],['NextEachCollVar',-0xB0,'body'],'after',['ExitProc']]);
  assert.match(each.text[0],/^For Each var_98 In var_8C$/);
  assert.equal(each.text.at(-1),'Next var_98');
});

test('GoSub, Return and On jumps keep every successor', ()=>{
  const r=read([['Gosub','sub'],['FLdI2',-0x92],['OnGoto',['one','two']],['LitI4',0],['FStR4',A],['ExitProc'],
    'one',['LitI4',1],['FStR4',A],['ExitProc'],'two',['LitI4',2],['FStR4',A],['ExitProc'],'sub',['LitI4',3],['FStR4',B],['Return']]);
  assert.match(r.text[0],/^GoSub Label_[0-9A-F]+$/);
  assert.match(r.text[1],/^On var_92 GoTo Label_[0-9A-F]+, Label_[0-9A-F]+$/);
  assert.equal(r.text.at(-1),'Return');
  const [first,second]=r.flow.blocks;
  assert.equal(first.tail,'gosub');
  assert.equal(first.succ.length,2);
  assert.equal(first.succ[1],second.start);
  assert.equal(second.succ.length,3);
  assert.equal(r.flow.blocks.at(-1).tail,'local-return');
  assert.deepEqual(r.flow.blocks.at(-1).succ,[]);
  assert.equal(r.flow.exits,3);
});

test('error handling in all its forms', ()=>{
  const r=read([['OnErrorGoto','trap'],['OnErrorGoto',0xFFFF],['OnErrorGoto',0xFFFE],'back',['LitI4',1],['FStR4',A],['ExitProc'],
    'trap',['Resume',0xFFFE],['Resume',0xFFFF],['Resume','back']]);
  assert.match(r.text[0],/^On Error GoTo Label_/);
  assert.equal(r.text[1],'On Error Resume Next');
  assert.equal(r.text[2],'On Error GoTo 0');
  assert.ok(r.text.includes('Resume'));
  assert.ok(r.text.includes('Resume Next'));
  assert.match(r.text.at(-1),/^Resume Label_/);
});

test('arrays, ReDim and Erase', ()=>{
  const r=read([['LitI4',0],['LitI4',5],['FLdRfVar',A],['Redim',1,3,4,0],['LitI4',7],['LitI4',2],['ILdRf',A],['Ary1StI4'],
    ['LitI4',1],['LitI4',8],['FLdRfVar',A],['RedimPreserve',1,3,4,0],['FLdRfVar',A],['Erase'],['ExitProc']]);
  assert.deepEqual(r.text,['ReDim var_88(5)','var_88(2) = 7','ReDim Preserve var_88(1 To 8)','Erase var_88']);
  assert.deepEqual(r.decl,['Dim var_88() As Long']);
});

test('runtime functions, file statements and literals of every type', ()=>{
  const r=read([['LitStr',0],['ImpAdCallI2',1,4],['FStStr',B],['LitStr',2],['LitI2_Byte',1],['LitI2_Byte',255],['OpenFile',2],
    ['LitVar_Null',-0xB0],['FStVar',D-0x10],['LitVarCy',-0xB0,15000,0],['FStVar',D-0x10],['LitVarDate',-0xB0,0,0x40E1D5C0],['FStVar',D-0x10],['LitI2_Byte',1],['Close'],['End'],['ExitProc']],
    {strings:['x',runtime('rtcTrimBstr'),'out.txt']});
  assert.deepEqual(r.text,['var_8C = Trim$("x")','Open "out.txt" For Output As #1','var_A8 = Null','var_A8 = 1.5@','var_A8 = #1/1/2000#','Close #1','End']);
});

// These lengths were wrong in the table that earlier readers used. A wrong one
// moves every instruction behind it, so the marker at the end proves them.
test('lengths of the fourteen corrected instructions', ()=>{
  const marks=[['LitVar_Null',A],['LitVarCy',A,1,2],['LitVarDate',A,1,2],['NextEachVar',A,'here'],['NextEachCollVar',A,'here'],
    ['OnGoto',['here','here']],['OnGosub',['here']],
    ['LateMemNamedCall',0,2,[1]],['LateMemNamedCallLdVar',A,0,2,[1]],['LateMemNamedCallSt',0,2,[1]],['LateMemNamedStAd',0,2,[1]],
    ['LateIdNamedCall',9,2,[1]],['LateIdNamedCallLdVar',A,9,2,[1]],['LateIdNamedCallSt',9,2,[1,2]],['LateIdNamedStAd',9,2,[1]]];
  for (const mark of marks) {
    const d=decode(assemble(['here',mark,['LitI4',0x12345678],['ExitProc']]),code);
    assert.deepEqual(d.errors,[],mark[0]);
    assert.deepEqual(d.insns.map(i=>i.mn),[mark[0],'LitI4','ExitProc']);
    assert.equal(d.insns[1].ops[0].v,0x12345678,mark[0]);
  }
});

test('named arguments of late-bound calls', ()=>{
  const r=read([['LitVarI2',-0xB0,1],['PopAdLdVar'],['LitVarI2',-0xC0,2],['PopAdLdVar'],['FLdPr',A],['LateMemNamedCall',0,2,[1]],['ExitProc']],{strings:['Add','Key']});
  assert.deepEqual(r.text,['var_88.Add 1, Key:=2']);
});

test('nothing is dropped without a mark', ()=>{
  const missing=tables[1].findIndex(row=>!row || !row[at.size] || /^(?:InvalidExcode|Unknown|Unimplemented)$/.test(row[at.mnemonic]));
  assert.ok(missing>=0);
  const unknown=read([['LitI4',1],['FStR4',A],[[0xFB,missing]],['ExitProc']]);
  assert.match(unknown.doc.errors.join(' '),/Unknown instruction/);
  assert.ok(unknown.issues.includes('untranslated-instruction'));
  assert.equal(unknown.flow.blocks.at(-1).insns.at(-1).va+unknown.flow.blocks.at(-1).insns.at(-1).len,code+unknown.s.pcode.get(code).size);
  const left=read([['ILdRf',A],['ILdRf',B],['AddI4'],['ExitProc']]);
  assert.deepEqual(left.text,["' var_88 + var_8C"]);
  assert.ok(left.issues.includes('untranslated-instruction'));
  const cut=decode(Uint8Array.of(0xF5,1,0),code);
  assert.match(cut.errors.join(' '),/runs past the end/);
});

test('results take the name of the procedure and module data is declared once', ()=>{
  const r=read([['FMemLdR4',8,4],['LitI4',1],['AddI4'],['FMemStI4',8,4],['FMemLdR4',8,4],['FStR4',A],['ExitProc']],
    {signature:{kind:'Function',scope:'Public',params:[],returns:'Long',basis:'record'}});
  assert.deepEqual(r.text,['global_403004 = global_403004 + 1','Work = global_403004']);
  assert.equal(r.doc.header,'Public Function Work() As Long');
  assert.deepEqual(sharedDeclarations(r.s,0),['Public global_403004 As Long']);
});

test('a type that rests on the width of a move is marked', ()=>{
  const r=read([['FLdI2',-0x92],['FStI2',-0x94],['FLdI2',-0x94],['FMemStI2',8,8],['ExitProc']]);
  assert.deepEqual(r.decl,["Dim var_92 As Integer ' or Boolean","Dim var_94 As Integer ' or Boolean"]);
  assert.ok(r.issues.includes('inferred-declaration'));
  assert.deepEqual(sharedDeclarations(r.s,0),["Public global_403008 As Integer ' or Boolean"]);
  const v=new Variable('x');
  v.vote('Integer',0.5);
  assert.equal(v.sure(),false);
  v.vote('Integer',1);
  assert.equal(v.sure(),true);
});

// Two bytes hold an Integer or a Boolean and eight a Double or a Date. A copy
// needs no conversion between equal types, so what is known on one side counts
// for the other. Without any such evidence the declaration says so.
test('the type of a local follows the evidence that decides it', ()=>{
  const flag=read([['FLdI2',-0x92],['FStI2',-0x94],['LitI4',1],['LitI4',2],['EqI4'],['FStI2',-0x92],['ExitProc']]);
  assert.deepEqual(flag.decl,['Dim var_92 As Boolean','Dim var_94 As Boolean']);
  const number=read([['LitI2',7],['FStI2',-0x92],['FLdI2',-0x92],['FStI2',-0x94],['ExitProc']]);
  assert.deepEqual(number.decl,['Dim var_92 As Integer','Dim var_94 As Integer']);
  // CDateR8 is only there because the target is a Date.
  const day=read([['FLdFPR8',D],['CDateR8'],['FStFPR8',-0xA0],['FLdFPR8',-0xA0],['FStFPR8',-0xA8],['ExitProc']]);
  assert.ok(day.decl.includes('Dim var_A0 As Date'),day.decl.join());
  assert.ok(day.decl.includes('Dim var_A8 As Date'),day.decl.join());
  assert.deepEqual(day.issues.filter(k=>k!=='inferred-declaration'),[]);
  const open=read([['FLdFPR8',D],['FStFPR8',-0xA0],['ExitProc']]);
  assert.deepEqual(open.decl,["Dim var_98 As Double ' or Date","Dim var_A0 As Double ' or Date"]);
  assert.deepEqual(open.issues,['inferred-declaration','inferred-declaration']);
});

test('evidence of a type outranks the width of a move', ()=>{
  const v=new Variable('x');
  v.vote('Double',6);
  assert.equal(v.type(),'Double');
  v.prove('Date');
  assert.equal(v.type(),'Date');
  assert.equal(v.sure(),true);
  // Two proofs that contradict each other leave the type open.
  v.prove('Double');
  assert.equal(v.sure(),false);
  const w=new Variable('y');
  w.prove('Boolean',1);
  assert.equal(w.sure(),true);
  w.vote('Integer',2);
  assert.equal(w.sure(),false);
});

test('a ReDim whose element size is not that of its type is an array of records', ()=>{
  const r=read([['LitI4',0],['LitI4',5],['FLdRfVar',A],['Redim',1,5,20,0],['ExitProc']]);
  assert.deepEqual(r.decl,["Dim var_88() ' elements of 20 bytes"]);
  assert.deepEqual(r.issues,['inferred-declaration']);
});

// The cleanup list of the frame names a record of 16 bytes at var_98. Entry 9:
// offset, kind, flags and the address of the type, which has the size at +2.
const recordFrame=w=>{
  w.u16(rtmi+0x18,12+28);w.u16(rtmi+0x18+6,1);
  w.u16(rtmi+0x24,D&0xFFFF);w.u8(rtmi+0x26,9,0);w.u32(rtmi+0x28,0x405200);
  w.u16(0x405202,16);
};
test('a record gets a Type with the fields that the code uses', ()=>{
  const list=[['LitI4',7],['FStR4',D],['LitStr',0],['FStStrCopy',D+4],['LitI2',3],['FStI2',D+8],['ExitProc']];
  const {s,f}=build(list,{strings:['a'],fill:recordFrame}), {doc}=readPCode({s,cp:'cp1252'},f);
  assert.deepEqual(doc.lines.map(l=>l.text),["Dim var_98 As Record_1 ' record of 16 bytes",'var_98.m_0 = 7','var_98.m_4 = "a"','var_98.m_8 = 3']);
  assert.deepEqual(doc.lines[0].issues,['inferred-declaration']);
  assert.deepEqual(sharedDeclarations(s,0),["Private Type Record_1 ' 16 bytes, only the fields that the code uses",'    m_0 As Long','    m_4 As String','    m_8 As Integer','End Type']);
});

test('fields that overlap keep the record without a Type', ()=>{
  const list=[['LitI4',7],['FStR4',D],['LitI2',3],['FStI2',D+2],['ExitProc']];
  const {s,f}=build(list,{fill:recordFrame}), {doc}=readPCode({s,cp:'cp1252'},f);
  assert.equal(doc.lines[0].text,"Dim var_98 ' record of 16 bytes");
  assert.deepEqual(doc.lines[0].issues,['inferred-declaration']);
  assert.deepEqual(sharedDeclarations(s,0),[]);
});

test('the class of a stored object is a guess and says so', ()=>{
  const made=[['New',0],['FStAdFunc',A],['ExitProc']];
  const v=new Variable('x',{known:'Object',loose:true});
  assert.equal(v.type(),'Object');
  const r=read(made,{strings:[{va:0x402700}]});
  assert.ok(r.decl.length===0 || /'/.test(r.decl[0]),r.decl.join());
});

// One entry for a fixed array of Integer (1 To 10), one for a dynamic array and
// one for a String, as a module without error handling has them.
test('cleanup records of arrays with and without a code range', ()=>{
  const words=[0x46,0x28,1,3,0,0, 4,5, 0,0,0,0,0,0, 1,0x92,2,0,0,0,0,0,10,0,1,0,2,0, 0x1c,0x105,0,0,0, 0x20,1];
  const mem=Buffer.alloc(0x46);
  words.forEach((w,i)=>mem.writeUInt16LE(w,2*i));
  const img={offsetOf:va=>va>=0&&va<mem.length?va:-1,u8:a=>mem.readUInt8(a),u16:a=>mem.readUInt16LE(a),u32:a=>mem.readUInt32LE(a)};
  // Address 0 stands for "no list", so the list is read one byte further on.
  const moved={offsetOf:va=>img.offsetOf(va-1),u8:a=>img.u8(a-1),u16:a=>img.u16(a-1),u32:a=>img.u32(a-1)};
  const {slots}=cleanup(moved,1);
  assert.deepEqual([...slots.keys()],[4,0x1c,0x20]);
  assert.deepEqual(slots.get(4).bounds,[[1,10]]);
  assert.equal(slots.get(4).type,'Integer');
  assert.equal(slots.get(0x1c).array,'dynamic');
  assert.equal(slots.get(0x20).type,'String');
});

test('an expression without end is given up, not the procedure', ()=>{
  const deep=read([['ILdRf',A],...Array.from({length:2500},()=>['NotI4']),['FStR4',B],['LitI4',5],['FStR4',C],['ExitProc']]);
  assert.match(deep.text[0],/^var_8C = Not .*\?/);
  assert.equal(deep.text[1],'var_90 = 5');
  assert.ok(deep.issues.includes('unresolved-expression'));
  // Every temporary is used twice, so the text would double sixty times.
  const slot=i=>-0x100-4*i, twice=[['LitStr',0],['ILdRf',B],['ConcatStr'],['FStStr',slot(0)]];
  for (let i=0;i<60;i++) twice.push(['ILdRf',slot(i)],['ILdRf',slot(i)],['ConcatStr'],['FStStr',slot(i+1)]);
  const wide=read([...twice,['ILdRf',slot(60)],['FStStrCopy',C],['FFreeStr',Array.from({length:61},(_,i)=>slot(i))],['ExitProc']],{strings:['x']});
  assert.ok(wide.text.join('').length<60000);
  assert.ok(wide.issues.includes('unresolved-expression'));
});

test('a list of arguments with impossible bounds stays short', ()=>{
  for (const last of [0x7FFFFFFF,-5,3]) {
    const r=read([['LitI4',0],['LitI4',last],['FLdRfVar',-0xB0],['Redim',1,12,16,0],['LitI4',5],['LitI4',last],['ILdRf',-0xB0],['Ary1StI4'],['FFree1Str',-0xB0],['ExitProc']]);
    assert.ok(r.doc.lines.every(l=>l.text.length<2000));
  }
  assert.doesNotThrow(()=>read([['FLdRfVar',-0xB0],['Redim',1,12,16,0],['FFree1Str',-0xB0],['ExitProc']]));
});

test('damaged bytes end in text', ()=>{
  let seed=20261222;
  const next=n=>{ seed=(seed*1103515245+12345)&0x7fffffff;return seed%n; };
  const names=[...opcodes.keys()];
  for (let k=0;k<150;k++) {
    const bytes=Array.from({length:200},()=>next(256));
    const r=read([[bytes],['ExitProc']]);
    assert.ok(r.doc.lines.every(l=>l.text.length<70000));
    assert.equal(r.flow.isPCode,true);
  }
  assert.ok(names.length>500);
});

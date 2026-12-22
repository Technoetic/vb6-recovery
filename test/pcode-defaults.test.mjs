// The compiler writes out every by-value argument that the source left out. So
// an argument at its default is dropped again, and any other value has to stay,
// together with everything in front of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {read,runtime} from './support/pcode.mjs';

const A=-0x88, B=-0x8C, C=-0x90, R=-0xF0, V=-0x100;
const lines=(list,options)=>{ const r=read([...list,['ExitProc']],options);assert.deepEqual(r.issues.filter(k=>k!=='inferred-declaration'),[]);assert.deepEqual(r.doc.errors,[]);return r.text; };
const long=n=>['LitI4',n], word=n=>['LitI2',n], str=['LitStr',1];
const variant=k=>['LitVarI2',V-16*k,30+k], gap=k=>['LitVar_Missing',V-16*k];
const slots=n=>n.reduce((sum,i)=>sum+(i[0]==='LitCy'?2:1),0);
// Arguments go on the stack from the last to the first, the address of a Variant result on top.
const called=(out,args)=>[...args.slice().reverse(),...(out==='Variant'?[['FLdRfVar',R],['ImpAdCallFPR4',0,4*slots(args)+4],['FLdRfVar',R],['FStVar',C]]:
  out==='String'?[['ImpAdCallI4',0,4*slots(args)],['FStStr',B]]:out==='Double'?[['ImpAdCallFPR4',0,4*slots(args)],['FStFPR8',C]]:[['ImpAdCallI4',0,4*slots(args)],['FStR4',B]])];
const value=(name,out,args,before=[])=>lines([...before,...called(out,args)],{strings:[runtime(name),'a','b']}).at(-1).split(' = ')[1];

// Export, name in the source, result, the arguments that always stand there and
// their text, then the defaults as the language reference gives them. "i" takes two bytes.
const functions=[
  ['rtcVarFromFormatVar','Format','Variant',[variant(0),['LitVarStr',V-16,2]],'30, "b"',[1,1]],
  ['rtcBstrFromFormatVar','Format$','String',[variant(0),['LitVarStr',V-16,2]],'30, "b"',[1,1]],
  ['rtcDatePart','DatePart','Variant',[str,variant(0)],'"a", 30',[1,1]],
  ['rtcDateDiff','DateDiff','Variant',[str,variant(0),variant(1)],'"a", 30, 31',[1,1]],
  ['rtcGetDayOfWeek','Weekday','Variant',[variant(0)],'30',[1]],
  ['rtcWeekdayName','WeekdayName','String',[long(3)],'3',[0,0],'i'],
  ['rtcMonthName','MonthName','String',[long(3)],'3',[0],'i'],
  ['rtcInStrRev','InStrRev','Long',[str,['LitStr',2]],'"a", "b"',[-1,0]],
  ['rtcReplace','Replace','String',[str,['LitStr',2],str],'"a", "b", "a"',[1,-1,0]],
  ['rtcSplit','Split','Variant',[str,['LitVarStr',V,2]],'"a", "b"',[-1,0]],
  ['rtcFilter','Filter','Variant',[variant(0),str],'30, "a"',[-1,0],'i'],
  ['rtcStrConvVar2','StrConv','Variant',[variant(0),long(64)],'30, 64',[0]],
  ['rtcRound','Round','Variant',[variant(0)],'30',[0]],
  ['rtcShell','Shell','Double',[variant(0)],'30',[2],'i'],
  ['rtcFormatNumber','FormatNumber','String',[variant(0)],'30',[-1,-2,-2,-2]],
  ['rtcFormatCurrency','FormatCurrency','String',[variant(0)],'30',[-1,-2,-2,-2]],
  ['rtcFormatPercent','FormatPercent','String',[variant(0)],'30',[-1,-2,-2,-2]],
  ['rtcFormatDateTime','FormatDateTime','String',[variant(0)],'30',[0]],
];
for (const [name,vb,out,fixed,text,defaults,first] of functions) test(vb+' leaves out what stands at its default, and nothing else',()=>{
  const push=(n,k)=>first && !k ? word(n) : long(n), spelled=(n,k)=>k===0 && /^(?:WeekdayName|MonthName|Filter)$/.test(vb) ? [String(n),n?'True':'False'] : [String(n)];
  const call=list=>value(name,out,[...fixed,...list.map(push)]);
  assert.equal(call(defaults),`${vb}(${text})`);
  defaults.forEach((_,k)=>{
    const list=defaults.map((n,i)=>i===k?(n===-1?0:n===0?-1:n+1):n), shown=list.slice(0,k+1).map(spelled);
    const got=call(list);
    assert.ok(shown.reduce((all,forms)=>all.flatMap(t=>forms.map(f=>t+', '+f)),[text]).some(t=>got===`${vb}(${t})`),`${got} for ${list}`);
  });
});

test('MsgBox and the financial functions leave out what the source left out',()=>{
  const box=n=>value('rtcMsgBox','Long',[variant(0),long(n),gap(1),gap(2),gap(3)]);
  assert.deepEqual([box(0),box(1)],['MsgBox(30)','MsgBox(30, 1)']);
  const rate=['LitCy',0,0x3FF80000], per=['LitCy',0,0x40140000], all=(name,...more)=>value(name,'Double',[rate,per,rate,...more]);
  // These take Variants, so what is left out arrives as a missing one.
  for (const [name,vb] of [['rtcPMT','Pmt'],['rtcPV','PV'],['rtcFV','FV'],['rtcNPer','NPer']]) {
    assert.equal(all(name,gap(0),gap(1)),vb+'(1.5, 5, 1.5)');
    assert.equal(all(name,gap(0),variant(1)),vb+'(1.5, 5, 1.5, , 31)');
    assert.equal(all(name,variant(0),gap(1)),vb+'(1.5, 5, 1.5, 30)');
  }
  assert.equal(all('rtcRate',gap(0),gap(1),gap(2)),'Rate(1.5, 5, 1.5)');
  assert.equal(all('rtcRate',gap(0),gap(1),variant(2)),'Rate(1.5, 5, 1.5, , , 32)');
  for (const [name,vb] of [['rtcIPMT','IPmt'],['rtcPPMT','PPmt']]) assert.equal(all(name,per,gap(0),gap(1)),vb+'(1.5, 5, 1.5, 5)');
});

// One comparison that ignores case makes the module Option Compare Text.
const compareText=[str,['LitStr',2],['EqTextStr'],['BranchF','next'],long(1),['FStR4',A],'next'];
for (const [name,vb,out,fixed,text] of [
  ['rtcInStrRev','InStrRev','Long',[str,['LitStr',2],long(-1)],'"a", "b", -1'],
  ['rtcReplace','Replace','String',[str,['LitStr',2],str,long(1),long(-1)],'"a", "b", "a", 1, -1'],
  ['rtcSplit','Split','Variant',[str,['LitVarStr',V,2],long(-1)],'"a", "b", -1'],
  ['rtcFilter','Filter','Variant',[variant(0),str,word(-1)],'30, "a", '],
]) test(vb+' keeps vbBinaryCompare in a module that compares text',()=>{
  // Left out, the argument would mean the comparison of the module.
  const got=value(name,out,[...fixed,long(0)],compareText);
  if (vb==='Filter') assert.match(got,/^Filter\(30, "a", (?:-1|True), 0\)$/); else assert.equal(got,`${vb}(${text}, 0)`);
  assert.equal(value(name,out,[...fixed,long(0)]),`${vb}(${fixed.length===3 && vb!=='Filter'?text.replace(/, -1$/,''):text.replace(/, (?:1, -1)?$/,'')})`);
});

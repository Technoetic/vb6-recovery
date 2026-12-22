// What a run says about itself: names used twice, unread bodies, partial
// controls and the difference between two results.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {checkEngine,hash} from '../lib/files.mjs';
import {inferredHeader} from '../lib/recover.mjs';
import {compare} from '../lib/verify.mjs';
import {root} from './support/cli.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-totals-');
let runs=0;
const run=(bytes,prepare,options)=>recoverImage(temp,'run-'+(++runs),bytes,options,prepare);
const clean=samples.clean(), fixed=samples.repairs(), first=run(clean.bytes);

test('the halves of a property may share their name, two procedures may not',()=>{
  const flags=(...kinds)=>{
    const r=run(clean.bytes,s=>{
      ['First','Second'].forEach((name,i)=>{
        const f=s.an.funcByVA.get(clean.at(name));
        f.name=i?'TOTAL':'Total';
        if (kinds[i]) f.signature={kind:kinds[i],scope:'Public',params:[],returns:kinds[i]==='Property Get'?'Long':'',basis:'type-info'};
      });
    });
    return r.rows.map(q=>q.issues.includes('duplicate-name'));
  };
  assert.deepEqual(flags('Property Get','Property Let'),[false,false]);
  assert.deepEqual(flags('Property Let','Property Set'),[false,false]);
  assert.deepEqual(flags('Property Get','Property Get'),[true,true]);
  assert.deepEqual(flags('Sub','Function'),[true,true]);
  assert.deepEqual(flags('Sub','Property Get'),[true,true]);
  assert.deepEqual(flags(),[true,true]);
});

test('a type that the instructions cannot tell leaves the declaration incomplete',()=>{
  const all={'Private Sub A()':[],'Private Sub A(ByVal a As Long)':['inferred-declaration'],'Private Function A() As Long':['inferred-declaration'],
    // A Double may be a Date, and an Object any class.
    'Private Sub A(ByVal a As Double)':['incomplete-declaration'],'Private Sub A(a As Object)':['incomplete-declaration'],
    'Private Function A() As Double':['incomplete-declaration'],'Private Function A(ByVal a As Long) As Object':['incomplete-declaration'],
    'Private Sub A(ByVal a As Long, b)':['incomplete-declaration']};
  for (const [header,flags] of Object.entries(all)) assert.deepEqual(inferredHeader(header),flags,header);
});

test('a body that the engine gives up in the middle counts as failed',()=>{
  const broken=(errors,text)=>run(clean.bytes,s=>{
    const decompile=s.decompile.bind(s);
    s.decompile=va=>{
      const doc=decompile(va);
      if (va===clean.at('First')) {doc.lines=[{va,indent:1,text:'Kill "one"'},{va,indent:1,kind:'comment',text}];doc.errors=errors;}
      return doc;
    };
  });
  const failed=broken(['stack'],"' Decompilation failed: stack");
  assert.deepEqual([failed.report.failed,failed.report.findings['decompile-failed']],[1,1]);
  assert.ok(failed.flags('First').includes('decompile-failed'));
  assert.deepEqual(failed.flags('Second'),[]);
  // A warning alone does not make the body a failed one.
  const warned=broken(['stack'],"' not sure");
  assert.ok(warned.flags('First').includes('decode-warning'));
  assert.deepEqual([warned.report.failed,warned.flags('First').includes('decompile-failed')],[0,false]);
});

const partial=s=>{samples.entryForm(s);const [form]=s.forms.values();form.controls[1].partial=form.controls[2].partial=true;};
test('controls with unread properties are counted',()=>{
  assert.equal(run(fixed.bytes,samples.entryForm).report.partialControls,0);
  assert.equal(run(fixed.bytes,partial).report.partialControls,2);
});
test('4 under --strict: a control that was read in part',()=>{
  // A copy of the program in which the demo has a form with such a control.
  const app=(...s)=>path.join(temp,'app',...s);
  for (const name of ['bin','lib','vendor','package.json']) fs.cpSync(path.join(root,name),app(name),{recursive:true});
  fs.renameSync(app('lib','recover.mjs'),app('lib','recover-all.mjs'));
  const go=(controls,...more)=>{
    fs.writeFileSync(app('lib','recover.mjs'),`import {checkEngine,hash} from './files.mjs';
import {openProject} from './engine.mjs';
import {recoverProject} from './recover-all.mjs';
export function recover(bytes,dir,opts,progress) {
  const project=openProject(bytes,opts);
  project.s.forms.set(0,{controls:${JSON.stringify(controls)},errors:[],byId:new Map(),frm:'VERSION 5.00\\r\\nBegin VB.Form Entry\\r\\nEnd\\r\\n'});
  return recoverProject(project,{engine:checkEngine(),input:hash(bytes),size:bytes.length},dir,opts,progress);
}
`);
    const r=spawnSync(process.execPath,[app('bin','vb6-recovery.mjs'),'demo','--json','-o','out-'+(++runs),...more],{cwd:temp,windowsHide:true,encoding:'utf8'});
    assert.ok(r.stdout,r.stderr);
    const result=JSON.parse(r.stdout);
    return [r.status,result.ok,result.partialControls,result.flagged,result.flaggedDeclarations,result.formErrors,result.parserWarnings];
  };
  const control=partial=>[{name:'Entry',className:'VB.Form',cId:0,typeCode:0,props:[],pictures:[],children:[],partial}];
  assert.deepEqual(go(control(false),'--strict'),[0,true,0,0,0,0,0]);
  assert.deepEqual(go(control(true)),[0,true,1,0,0,0,0]);
  assert.deepEqual(go(control(true),'--strict'),[4,false,1,0,0,0,0]);
});

test('two results whose only difference is the text of one body are told apart',()=>{
  // Both carry an edit of the same line, so that their flags agree.
  const id=first.row('First').id, line=first.table('lines').find(l=>l.procedure===id);
  const edited=text=>{
    const edits=path.join(temp,'edits-'+(++runs)+'.json');
    fs.writeFileSync(edits,JSON.stringify({schema:'vb6-recovery/edits/1',input:hash(clean.bytes),engine:checkEngine().sha256,
      edits:[{procedure:id,line:+line.bodyLine,va:line.va,before:line.before,text}]}));
    return run(clean.bytes,undefined,{edits});
  };
  const one=edited('Kill "three"'), other=edited('Kill "four"'), again=edited('Kill "four"');
  assert.deepEqual(one.flags('First'),other.flags('First'));
  for (const [a,b] of [[one,other],[other,one]]) {
    const d=compare(a.dir,b.dir);
    assert.deepEqual(d.changed,[{id,unknownDelta:0,flagsDelta:0,reviewRowsDelta:0}]);
    assert.deepEqual([d.added,d.removed,d.flags,d.unknownDelta,d.flaggedDelta],[[],[],{up:0,down:0,same:2},0,0]);
  }
  assert.deepEqual(compare(other.dir,again.dir).changed,[]);
  assert.deepEqual(compare(first.dir,run(clean.bytes).dir).changed,[]);
});

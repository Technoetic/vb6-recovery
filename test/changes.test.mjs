import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from '../lib/example.mjs';
import {hash} from '../lib/files.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import * as samples from './support/samples.mjs';

const folder=workspace('vb6-changes-');
const everyLine=(r,name)=>{
  const files=[...new Set([...r.rows.map(q=>q.file),'Project.vbp'])], seen=new Set();
  for (const file of files) {
    const [raw,review]=['raw','review'].map(kind=>r.read(kind+'-utf8/'+file).split('\r\n'));
    const rows=r.table('changes').filter(c=>c.file===file);
    // Only the form text before the first procedure is replaced as a whole.
    const code=r.rows.filter(q=>q.file===file), head=code.length && rows.some(c=>/^form-/.test(c.rule));
    let from=head?code[0].rawStart-1:0, to=head?code[0].start-1:0;
    while (from<raw.length || to<review.length) {
      const inserted=rows.find(c=>c.rawLine==='' && Number(c.reviewLine)===to+1);
      if (inserted) {to++;seen.add(inserted.rule);continue;}
      if (raw[from]!==review[to]) {
        const row=rows.find(c=>Number(c.rawLine)===from+1 && Number(c.reviewLine)===to+1);
        assert.ok(row,`${name}/${file}:${to+1} changed without a row: ${raw[from]} -> ${review[to]}`);
        seen.add(row.rule);
      }
      from++;to++;
    }
  }
  return seen;
};
const property=(kind,more={})=>session=>{
  const f=session.an.funcs[0];
  f.signature={kind,scope:'Public',params:[],returns:kind==='Property Get'?'Long':'',basis:'type-record',va:0x401000,...more};
};

test('every line that differs from the first reading has a row in changes.csv',()=>{
  const all={
    repairs:[samples.repairs().bytes,samples.entryForm],repairsLatin:[samples.repairs().bytes,,{encoding:'cp1252'}],
    transactions:[samples.transactions().bytes],conflicting:[samples.conflicting().bytes],
    clean:[samples.clean({lossy:true}).bytes],misplaced:[samples.misplaced().bytes],nameless:[samples.nameless().bytes],
    cleanup:[samples.cleanup().bytes],loose:[samples.loose().bytes],stray:[samples.loose(0).bytes],untrusted:[samples.untrusted().bytes],
    pcode:[samples.pcode().bytes],direct:[samples.pcode({direct:true}).bytes],
    demo:[example('pcode')],demoNative:[example('native')],
    get:[example('native'),property('Property Get')],let:[example('native'),property('Property Let')],
    function:[example('pcode'),property('Function',{returns:'Long'})],
  };
  const seen=new Set();
  for (const [name,[bytes,prepare,options]] of Object.entries(all)) {
    for (const rule of everyLine(recoverImage(folder,name,bytes,options,prepare),name)) seen.add(rule);
  }
  for (const rule of ['declared-signature','insert-label','handler-table']) assert.ok(seen.has(rule),rule+' in '+[...seen]);
});

test('a Sub that becomes a Property lists its first and its last line',()=>{
  const r=recoverImage(folder,'property',example('native'),{},property('Property Get'));
  const [q]=r.rows, line=n=>r.line(q.file,n);
  assert.deepEqual([line(q.start),line(q.end)],['Public Property Get Quantity() As Long','End Property']);
  const rows=r.table('changes').filter(c=>c.rule==='declared-signature');
  assert.deepEqual(rows.map(c=>[Number(c.rawLine),Number(c.reviewLine)]),[[q.rawStart,q.start],[q.rawEnd,q.end]]);
  assert.deepEqual([rows[1].before,rows[1].after],[hash('End Sub'),hash('End Property')]);
  assert.equal(q.edits,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {flags,levelOf} from '../lib/flags.mjs';
import {writeIndex,writeViewer} from '../lib/report.mjs';
import {rounds} from '../lib/rounds.mjs';
import {recoverImage,workspace} from './support/run.mjs';
import {decodeEntities,openPage} from './support/page.mjs';
import * as samples from './support/samples.mjs';

const temp=workspace('vb6-report-test-');
const korean=recoverImage(temp,'ko',samples.untrusted().bytes);
const english=recoverImage(temp,'en',samples.untrusted({lcid:1033}).bytes);
const {name:badName,literal:badText}=samples.hostile;
const pages=result=>['index.html',...new Set(result.rows.map(r=>'viewer/'+r.file+'.html'))];

test('the policy allows one inline script by its digest and nothing from elsewhere',()=>{
  for (const result of [korean,english]) for (const file of pages(result)) {
    const html=result.read(file), {inline}=openPage(html);
    const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    const allowed=policy.match(/script-src ([^;]+)/)[1];
    const digest=code=>"'sha256-"+createHash('sha256').update(code).digest('base64')+"'";
    assert.equal(allowed,file==='index.html'?digest(inline[0]):"'none'",file);
    assert.equal(inline.length,file==='index.html'?1:0,file);
    for (const rule of ["default-src 'none'","base-uri 'none'","form-action 'none'","object-src 'none'"]) assert.ok(policy.includes(rule),rule);
    assert.ok(html.indexOf('Content-Security-Policy')<html.indexOf('<style>'));
    assert.doesNotMatch(html,/\s(?:src|href)="(?:https?:|\/\/|data:|javascript:)/i);
    assert.doesNotMatch(html,/<[^>]+\son\w+=/i);
  }
});

// The name keeps only the characters of a VB name and starts with a letter, so no page can show its markup.
const shownName='n'+badName.replace(/\W/g,'_');
test('names and literals from the input stay text on every page',()=>{
  for (const result of [korean,english]) {
    const row=result.rows[0];
    assert.equal(row.name,shownName);
    for (const file of pages(result)) {
      const html=result.read(file);
      assert.doesNotMatch(html,/<img|<b>|<script>alert|<!-- /);
      assert.equal(html.match(/<script/g)?.length??0,file==='index.html'?2:0);
    }
    const html=result.read('viewer/'+row.file+'.html');
    const line=n=>decodeEntities(html.match(new RegExp('id="L'+n+'"><a href="#L'+n+'">'+n+'</a><span>(.*?)</span>(?:<i [^>]*>[^<]*</i>)?</div>'))[1]);
    assert.ok(line(row.start).includes(shownName));
    assert.equal(line(row.start+1).trim(),'Kill "'+badText+'"');
    const {payload}=openPage(result.read('index.html'));
    assert.doesNotMatch(payload,/[<>&\u2028\u2029]/);
    assert.equal(JSON.parse(payload).rows[0].name,shownName);
  }
});

test('the pages escape what they print, also a text that nobody cleaned',()=>{
  const bad='</script><script>alert(1)</script>&\u2028\u2029<b title="x">', put=new Map(), out={put:(name,text)=>put.set(name,text)};
  writeIndex(out,{...korean.report,project:bad,codepage:bad},korean.rows.map(r=>({...r,name:bad})));
  writeViewer(out,bad,['x = 1 \' '+bad],[{...korean.rows[0],name:bad,start:1}]);
  assert.equal(put.size,2);
  for (const [name,html] of put) {
    assert.doesNotMatch(html,/<script>alert|<b title/,name.slice(0,12));
    assert.equal(html.match(/<\/script>/g)?.length??0,name==='index.html'?2:0);
  }
  const {payload}=openPage(put.get('index.html'));
  assert.doesNotMatch(payload,/[<>&\u2028\u2029]/);
  assert.equal(JSON.parse(payload).rows[0].name,bad);
});

test('the viewer shows every line once, marks each procedure and keeps a proposal apart',()=>{
  const row=korean.row('Choice'), file=row.file;
  const html=korean.read('viewer/'+file+'.html');
  const text=korean.read('review-utf8/'+file).split('\r\n').slice(0,-1);
  const shown=[...html.matchAll(/<div class="line( enter)?" id="L(\d+)"><a href="#L\d+">\d+<\/a><span>(.*?)<\/span>(?:<i class="m[123]">[a-z ·-]+<\/i>)?<\/div>/g)];
  assert.deepEqual(shown.map(m=>decodeEntities(m[3])),text);
  assert.deepEqual(shown.map(m=>Number(m[2])),text.map((_,i)=>i+1));
  assert.deepEqual(shown.filter(m=>m[1]).map(m=>Number(m[2])),korean.rows.filter(r=>r.file===file).map(r=>r.start));
  const boxes=html.match(/<details class="alt">/g);
  assert.equal(boxes.length,1);
  const [proposal,record]=[...html.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(m=>decodeEntities(m[1]));
  assert.equal(proposal,'Kill "'+badText+'"');
  assert.equal(JSON.parse(record).procedure,row.id);
  assert.ok(html.indexOf('class="alt"')>html.indexOf('id="L'+row.firstAlternative+'"'));
  assert.ok(html.indexOf('class="alt"')<html.indexOf('id="L'+(row.firstAlternative+1)+'"'));
});

test('a flagged line shows its flags in the viewer, in the colour of their level',()=>{
  const issues=korean.table('issues');
  assert.deepEqual(issues.map(i=>i.kind).sort(),['embedded-control','embedded-control','error-handler','unknown-argument']);
  for (const {file,line,kind} of issues) {
    const sign=korean.read('viewer/'+file+'.html').match(new RegExp('id="L'+line+'">.*</span><i class="m([123])">([^<]*)</i></div>'));
    assert.deepEqual([sign?.[2],Number(sign?.[1])],[kind,levelOf(kind)],file+':'+line);
  }
});

test('a line with several flags has the colour of the most serious one',()=>{
  const sign=(...kinds)=>{
    let html='';
    writeViewer({put:(name,text)=>{html=text;}},'Main.bas',['x = 1'],[],new Map(),new Map([[1,new Set(kinds)]]));
    return html.match(/id="L1">.*<\/span><i class="m([0-9]+)">([^<]*)<\/i><\/div>/).slice(1);
  };
  assert.deepEqual(sign('cleanup-range'),['1','cleanup-range']);
  assert.deepEqual(sign('unknown-argument','cleanup-range'),['3','cleanup-range · unknown-argument']);
  assert.deepEqual(sign('cleanup-range','error-handler'),['2','cleanup-range · error-handler']);
});

test('the summary gives each kind of loss its own number',()=>{
  for (const [result,names] of [[korean,['폼 파싱 오류','일부 속성 미확인','인코딩 손실 행','파서 경고']],
    [english,['Form errors','Partial controls','Encoding loss lines','Parser warnings']]]) {
    let html='';
    const report={...result.report,formErrors:3,partialControls:5,parserWarnings:9,tables:{...result.report.tables,encoding:7}};
    writeIndex({put:(name,text)=>{html=text;}},report,result.rows);
    assert.ok(html.includes('<p>'+names.map((name,i)=>name+' '+[3,5,7,9][i]).join(' · ')+'</p>'),names[0]);
  }
});

test('every link on the pages leads to a file or line that exists',()=>{
  for (const result of [korean,english]) {
    const html=result.read('index.html'), page=openPage(html).run();
    const fixed=[...html.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]);
    const drawn=page.rows().flatMap(r=>r.all('a')).map(a=>a.href);
    const evidence=rounds.flatMap(r=>{
      page.choose('round',String(r.id));
      return page.$('guidance').all('a').map(a=>a.href);
    });
    assert.ok(fixed.length>15 && drawn.length>result.rows.length && evidence.length>28);
    for (const link of [...fixed,...drawn,...evidence]) {
      const [file,anchor]=link.split('#');
      const target=decodeURIComponent(file);
      assert.ok(fs.existsSync(path.join(result.dir,target)),link);
      if (anchor) assert.ok(result.read(target).includes('id="'+anchor+'"'),link);
    }
    for (const file of pages(result).slice(1)) {
      const back=[...result.read(file).matchAll(/<a href="(\.\.[^"]+)"/g)].map(m=>path.join(result.dir,'viewer',decodeURIComponent(m[1])));
      assert.equal(back.length,2);
      assert.ok(back.every(f=>fs.existsSync(f)));
    }
  }
});

test('the list shows each procedure with its flags and separates notes from review',()=>{
  const page=openPage(korean.read('index.html')).run();
  const cells=page.rows().map(r=>r.children.map(c=>c.textContent));
  assert.equal(cells.length,korean.rows.length);
  assert.equal(cells[0][0],shownName);
  const byName=name=>cells.find(c=>c[0].startsWith(name));
  assert.match(byName('Plain').at(-1),/^표식 없음$/);
  assert.match(byName('Adrift').at(-1),/^검토 1error-handler$/);
  assert.match(byName('Choice').at(-1),/^검토 1unknown-argument$/);
  assert.equal(byName('Choice')[3],'1');
  const pick=(id,value)=>page.choose(id,value).rows().map(r=>r.children[0].textContent);
  assert.match(cells[0].at(-1),/^검토 1embedded-control/);
  assert.deepEqual(pick('view','flag').map(n=>n.slice(0,6)),[shownName.slice(0,6),'Adrift','Choice']);
  assert.deepEqual(pick('view','error-handler'),['Adrift']);
  assert.equal(pick('view','alts').length,1);
  pick('view','');
  assert.deepEqual(pick('query',korean.row('Plain').id.toLowerCase()),['Plain']);
  assert.equal(pick('query','no such procedure').length,0);
  assert.equal(page.$('empty').hidden,false);
  page.$('reset').onclick();
  assert.equal(page.rows().length,korean.rows.length);
});

test('a note is not counted as review, and the filters keep and order the right rows',()=>{
  // The first procedure gets a note. Two others get arguments that nobody knows.
  const noted=recoverImage(temp,'noted',samples.untrusted().bytes,{},s=>{
    // A changed name would be a reason for review of its own.
    for (const f of s.an.funcs) if (f.name===shownName) f.name='Noted';
    const decompile=s.decompile.bind(s), more={Plain:'Load ?',Choice:'Load ?, ?'};
    s.decompile=va=>{
      const doc=decompile(va), name=s.an.funcByVA.get(va).name;
      if (name==='Noted') {doc.lines[0].issues=['cleanup-range'];doc.header=doc.header.replace(/\(.*\)$/,'()');}
      if (more[name]) doc.lines.push({text:more[name],indent:1});
      return doc;
    };
  });
  assert.deepEqual(noted.rows.map(r=>r.unknown),[0,1,0,3]);
  const page=openPage(noted.read('index.html')).run(), pick=(id,value)=>page.choose(id,value).rows().map(r=>r.children[0].textContent.split('검토')[0]);
  assert.equal(page.rows()[0].children.at(-1).textContent,'참고cleanup-range');
  assert.deepEqual(pick('view','flag'),['Plain','Adrift','Choice']);
  assert.deepEqual(pick('view','holes'),['Choice','Plain'],'the most missing arguments first');
  pick('view','');
  const all=noted.rows.length, sizes=rounds.map(({id})=>{
    const wanted=noted.rows.filter(r=>r.rounds.includes(id)).map(r=>r.name);
    assert.deepEqual(pick('round',String(id)),wanted,'view '+id);
    return wanted.length;
  });
  assert.ok(sizes.includes(all) && sizes.some(n=>n<all));
});

test('flags are explained in the language of the page, with their level in the data',()=>{
  for (const [result,lang,title,other] of [[korean,'ko','복원 프로젝트 검토','Review the recovered project'],
    [english,'en','Review the recovered project','복원 프로젝트 검토']]) {
    const html=result.read('index.html'), page=openPage(html);
    assert.equal(page.lang,lang);
    assert.ok(html.includes('<h1>'+title+'</h1>') && !html.includes(other));
    const data=JSON.parse(page.payload);
    const found=Object.keys(result.report.findings);
    assert.deepEqual(found.sort(),['embedded-control','error-handler','unknown-argument']);
    for (const kind of found) {
      assert.ok(decodeEntities(html).includes(flags[kind][lang]),kind);
      assert.equal(data.flags[kind].level,levelOf(kind));
      assert.equal(result.report.flagLevels[kind],levelOf(kind));
    }
  }
  assert.equal(english.report.codepage,'cp1252');
  assert.doesNotMatch(english.read('index.html').replace(/<script[\s\S]*?<\/script>/g,''),/[가-힣]/);
});

test('every flag has a level and a text in both languages',()=>{
  for (const [kind,f] of Object.entries(flags)) {
    assert.ok([1,2,3].includes(f.level),kind);
    assert.match(f.en,/^[A-Z].*\.$/,kind);
    assert.match(f.ko,/[가-힣].*\.$/,kind);
  }
  assert.equal(levelOf('not-a-flag'),2);
});

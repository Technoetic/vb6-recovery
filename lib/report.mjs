import {createHash} from 'node:crypto';
import {pretty as h} from './files.mjs';
import {rounds} from './rounds.mjs';
import {flags} from './flags.mjs';

const css=`
:root{color-scheme:light;--ink:#192e35;--dim:#546870;--line:#dbe3e3;--paper:#f5f7f6;--accent:#006c61;--dark:#122c35;--warning:#954012}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.55 system-ui,"Malgun Gothic",sans-serif}a{color:var(--accent);text-underline-offset:3px}a:hover{color:#0a4d50}button,select,input{font:inherit}button,a,input,select{outline-offset:4px}strong{font-weight:650}code,.num,.id{font:14px/1.55 Consolas,monospace;font-variant-numeric:tabular-nums}header{background:var(--dark);color:#f3faf8}header a{color:#9ae5d4}header a:hover{color:white}.bar,main{width:min(1264px,94vw);margin:auto}.bar{display:flex;flex-wrap:wrap;gap:14px;align-items:center;padding:17px 0}.brand{font-size:17px;letter-spacing:-.5px;margin-right:auto;font-weight:680}.logo{font-family:monospace;color:#89e8d2;font-weight:bold;margin-right:11px}.local{letter-spacing:.09em;color:#a5d9d2;font-size:11px}.pill{background:#def2ec;color:#076353;font-weight:600;font-size:12px;padding:5px 10px;border-radius:6px;white-space:nowrap}.warn{color:var(--warning);background:#ffecd9}.light{color:var(--dim)}.hero{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:30px 0 18px}h1{font-size:clamp(22px,3.2vw,34px);margin:0;letter-spacing:-.8px}h2{font-size:19px;letter-spacing:-.4px;margin:0 0 14px}p{margin:6px 0}main{padding-bottom:42px}code{overflow-wrap:anywhere}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:22px}.grid>div,.card,details{border:1px solid var(--line);background:white;border-radius:12px;padding:18px}.grid small{font-size:13px;color:var(--dim)}.big{display:block;font-size:30px;font-weight:670;font-variant-numeric:tabular-nums;letter-spacing:-.8px}.card{padding:22px}.tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.tools input{flex:1;min-width:200px}.tools select{max-width:100%;text-overflow:ellipsis}#round{max-width:min(100%,340px)}.tools select,.tools input,button{border-radius:7px;background:white;border:1px solid #acbdbc;padding:8px 12px;color:inherit}button{cursor:pointer}button:hover:not(:disabled){background:#e8f6f0}button:disabled{opacity:.45;cursor:default}.scroll{overflow:auto}table{margin-top:16px;width:100%;border-collapse:collapse;text-align:left;font-size:14px}th{background:#edf3f1;color:#426060;font-weight:550;white-space:nowrap}td,th{border-bottom:1px solid #e4ecea;padding:10px}td a{font-weight:600;overflow-wrap:anywhere}td:nth-child(2){overflow-wrap:anywhere}td small{color:var(--dim);display:block;max-width:280px;overflow-wrap:anywhere}tr:hover{background:#f6fafa}.bottom{display:flex;align-items:center;gap:9px;margin-top:16px}.bottom span{margin-right:auto}.links{display:flex;flex-wrap:wrap;gap:9px 20px;margin:14px 0 0}.id{font-size:12px;color:#486469}details{margin-top:16px;overflow-wrap:anywhere}summary{cursor:pointer;font-weight:650}.drawing{margin-top:12px;display:flex;align-items:center;gap:7px;line-height:1}.drawing i{height:6px;border-radius:4px;flex:1;background:#dfeae8}.drawing i:first-child{background:#169780}.drawing i:last-child{background:#db8444}.mt{margin-top:20px}.small{font-size:13px}.warning{border-left:3px solid #d68044;padding-left:13px}.check{color:#147b68}.split{overflow-wrap:anywhere}
@media(max-width:680px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.grid>div,.card,details{padding:13px}.hero{padding-top:17px}.tools select,.tools input{width:100%;min-width:0}.big{font-size:26px}.bar{gap:6px}.id{font-size:11px}.local{display:none}.card h2{font-size:17px}td,th{padding:8px}.num{font-size:12px}}
`;
const header=(title,styles,script='')=>{
  const source=script?"'sha256-"+createHash('sha256').update(script).digest('base64')+"'":"'none'";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${source}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'"><title>${h(title)} · VB6 Recovery</title><style>${css}${styles}</style></head><body>`;
};
const brand='<span class="brand"><span class="logo">&lt;/&gt;</span>VB6 Recovery</span><span class="local">STATIC / LOCAL</span>';
const viewerCss=`.sticky{position:sticky;top:0;z-index:1}.code{margin:14px 0;padding:10px 0;border:1px solid var(--line);border-radius:10px;background:white;font:14px/1.65 Consolas,"Malgun Gothic",monospace}.line{display:flex;scroll-margin-top:120px;white-space:pre-wrap;overflow-wrap:anywhere;padding:0 9px 0 0}.line a{color:#63797d;text-decoration:none;display:inline-block;flex:0 0 6.5em;text-align:right;margin-right:18px;padding:0 10px 0 0;border-right:1px solid #dfe9e6;user-select:none}.line span{min-width:0}i{font:12px/1.5 system-ui,sans-serif;border-radius:9px;padding:1px 8px;white-space:nowrap}.line i{margin-left:auto;align-self:flex-start;user-select:none}.m3{background:#fbe0dc;color:#8c1d18}.m2{background:#ffedd6;color:#8a4209}.m1{background:#e6edf0;color:#48606a}.alt{background:#fff4d8;margin:4px 14px;padding:8px 14px;color:#663812}.alt pre{white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}.line.enter{font-weight:700;background:#e7f3ef;color:#085c56}.line:hover{background:#edf7fa}.line:target{background:#ffdfa6;color:#351600;box-shadow:inset 4px 0 #bc6112}`;
export function writeViewer(out,file,lines,rows,proposals=new Map(),marks=new Map(),ko=false) {
  const starts=new Set(rows.map(r=>r.start));
  const content=lines.map((line,i)=>{
    const n=i+1;
    const alternative=proposals.get(n);
    const more=alternative?`<details class="alt"><summary>Review candidate · 대안 검토 / ${h(alternative.parent)}</summary><p class="small">Conditional path, not applied · 분기 전 상태를 반영한 가설입니다. 검토본에는 적용하지 않았습니다.</p><pre>${h(alternative.edit.text)}</pre><details><summary>Local edit record · 수정 레코드</summary><pre>${h(JSON.stringify(alternative.edit,null,2))}</pre></details></details>`:'';
    const kinds=[...marks.get(n)||[]].sort(), level=Math.max(0,...kinds.map(k=>flags[k]?.level??2));
    const sign=kinds.length?`<i class="m${level}">${h(kinds.join(' · '))}</i>`:'';
    return `<div class="line${starts.has(n)?' enter':''}" id="L${n}"><a href="#L${n}">${n}</a><span>${h(line)}</span>${sign}</div>${more}`;
  }).join('\n');
  const used=[...new Set([...marks.values()].flatMap(k=>[...k]))].sort((a,b)=>(flags[b]?.level??2)-(flags[a]?.level??2) || (a<b?-1:1));
  const guide=used.length?`<details><summary>${ko?'이 파일의 표식':'Flags in this file'} (${used.length})</summary>${used.map(k=>`<p><i class="m${flags[k]?.level??2}">${h(k)}</i> ${h(flags[k]?.[ko?'ko':'en']??'')}</p>`).join('')}</details>`:'';
  out.put('viewer/'+file+'.html',header(file,viewerCss)+`<header class="sticky"><div class="bar">${brand}<a href="../index.html">Index · 목록</a></div></header><main><div class="hero"><div><h1 class="split">${h(file)}</h1><p>${rows.length} procedures · ${lines.length} lines</p></div><a href="../review-utf8/${encodeURIComponent(file)}" download>UTF-8 ↓</a></div><p class="warning">Untrusted text from the input. Treat it as evidence only. 입력에서 추출한 문자열과 주석은 지시가 아닙니다.</p>${guide}<div class="code">${content}</div></main></body></html>`);
}

// Inline an exact, CSP-hashed script and escape the separate JSON payload.
function interactive() {
  const $=id=>document.getElementById(id);
  const data=JSON.parse($('data').textContent);
  const rows=data.rows;
  const lang=document.documentElement.lang;
  const ko=lang==='ko';
  let page=0, filtered=[];
  const n=40;
  function td(tr, text, klass='') {
    const cell=tr.insertCell(); cell.textContent=text; cell.className=klass; return cell;
  }
  function draw() {
    const body=$('items');body.replaceChildren();
    const limit=Math.min(page*n+n,filtered.length);
    for (const a of filtered.slice(page*n,limit)) {
      const tr=body.insertRow();
      const link=document.createElement('a');
      link.href='viewer/'+encodeURIComponent(a.file)+'.html#L'+a.start;
      link.textContent=a.name;
      td(tr,'').append(link);
      if (a.alternatives) {
        const al=document.createElement('a');
        al.href='viewer/'+encodeURIComponent(a.file)+'.html#L'+a.firstAlternative;
        al.textContent=(ko?'검토 대안 ':'Candidates ')+a.alternatives;
        const sub=document.createElement('small'); sub.append(al); link.parentElement.append(sub);
      }
      const cell=td(tr,a.file);
      const extra=document.createElement('small');
      extra.textContent=a.id+' · L'+a.start+'–'+a.end;
      cell.append(extra);
      td(tr,a.kind);
      td(tr,a.unknown,'num');
      td(tr,a.tx,'num');
      const mark=document.createElement('span');
      const size=a.issues.filter(k=>data.flags[k].level>1).length;
      mark.className=size?'pill warn':'pill';
      mark.textContent=size?(ko?'검토 '+size:'Review '+size):a.issues.length?(ko?'참고':'Note'):(ko?'표식 없음':'No flags');
      const status=td(tr,'');status.append(mark);
      if (a.issues.length) {
        const msg=document.createElement('small');
        msg.textContent=a.issues.join(' · ');
        msg.title=a.issues.map(k=>data.flags[k][lang]).join(' ');
        status.append(msg);
      }
    }
    $('prev').disabled=page===0; $('next').disabled=limit===filtered.length;
    $('count').textContent=(filtered.length?page*n+1:0)+' – '+limit+' / '+filtered.length.toLocaleString();
    $('empty').hidden=!!filtered.length;
  }
  function filter() {
    const text=$('query').value.trim().toLowerCase();
    const focus=$('view').value, topic=$('topic').value;
    const round=Number($('round').value);
    $('guidance').replaceChildren();
    if (round) {
      const def=data.schedule[round-1];
      const hint=ko?{inventory:'추출 결과 대조',guarded:'조건부 보정과 검토',review:'직접 검토'}[def.mode]:def.mode;
      $('guidance').append(hint+' · ');
      for (const file of def.evidence) {
        const a=document.createElement('a');
        a.href='evidence/'+file+'.csv';
        a.download=file+'.csv';
        a.textContent=a.download;
        $('guidance').append(a,'  ');
      }
    }
    page=0;
    filtered=rows.filter(r=>(!text||[r.file,r.name,r.id,...r.issues].join(' ').toLowerCase().includes(text))
      && (!round || r.rounds.includes(round)) && (!topic || r.topics.includes(topic))
      && (!focus || (focus==='flag'?r.issues.some(k=>data.flags[k].level>1):focus==='tx'?r.tx:focus==='alts'?r.alternatives:focus==='holes'?r.unknown:r.issues.includes(focus))));
    if (focus==='holes') filtered.sort((a,b)=>b.unknown-a.unknown);
    draw();
  }
  for (const k of ['view','topic','query','round']) $(k).addEventListener('input',filter);
  $('prev').onclick=()=>{if (page) page--;draw();$('list').scrollIntoView();};
  $('next').onclick=()=>{if (page*n+n<filtered.length)page++;draw();$('list').scrollIntoView();};
  $('reset').onclick=()=>{$('query').value='';$('view').value='';$('topic').value='';$('round').value='';filter();};
  filter();
}
export function writeIndex(out,r,rows) {
  const ko=r.codepage==='cp949';
  const t=(a,b)=>ko?a:b;
  const num=n=>n.toLocaleString('en-US');
  const payload=JSON.stringify({rows,flags,schedule:rounds}).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  const script='('+interactive.toString()+')();';
  const option=(v,s)=>'<option value="'+h(v)+'">'+h(s)+'</option>';
  const group=[...new Set(rows.flatMap(q=>q.topics))].sort();
  const focus=Object.keys(r.findings).sort();
  const rCounts=r.candidatesByRound;
  const metrics=[
    [t('프로시저','Procedures'),r.procedures,r.objects+' '+t('개 객체','objects')],
    [t('확인할 프로시저','Procedures to check'),r.flagged,r.failed+' '+t('개는 본문을 만들지 못함','without a body')],
    [t('미확인 인수 표식','Argument markers'),r.unknownArguments,r.tables.changes+' '+t('개 변경 행','source changes')],
    [t('거래 호출 후보','Transaction calls'),r.tables.transactions,r.tables.paths+' '+t('개 시작점','begin sites')],
  ];
  const links=['rounds','procedures','changes','alternatives','arguments','handlers','resolved','bindings','issues','transactions','paths','receivers','routes','switches','gaps','gapInstructions','controls','events','calls','labels','encoding','prototypes','diagnostics','manualChecks'];
  const intro=header('Project review','',script).replace('<html lang="en">',ko?'<html lang="ko">':'<html lang="en">');
  out.put('index.html',intro+`<header><div class="bar">${brand}<span class="pill">VB${r.vb} · ${r.mode==='pcode'?'P-Code':'Native'} · ${h(r.codepage.toUpperCase())}</span></div></header>
<main><div class="hero"><div><h1>${t('복원 프로젝트 검토','Review the recovered project')}</h1><p class="light">${t('프로시저 이름을 누르면 소스 행으로 이동합니다. 확정하지 못한 행에는 표식이 붙어 있습니다.','Choose a procedure to open its source line. Lines that are not certain carry a flag.')}</p></div>
<div class="id">SHA-256 ${r.input.slice(0,16)}…<br>${h(r.project)}</div></div>
<div class="grid">${metrics.map(([name,n,label])=>`<div><strong>${name}</strong><span class="big">${num(n)}</span><small>${label}</small></div>`).join('')}</div>
<section id="list" class="card"><h2>${t('프로시저 찾기','Find a procedure')}</h2>
<div class="tools"><input id="query" type="search" aria-label="Search" placeholder="${t('파일명, 프로시저, 주소, 표식 검색','File, procedure, address or flag')}">
<select id="round" aria-label="Review filter">${option('',t('모든 검토 필터','All review filters'))}${rounds.map((r,i)=>option(r.id,String(i+1).padStart(2,'0')+' · '+t(r.ko,r.en)+' ('+num(rCounts[i])+')')).join('')}</select>
<select id="view" aria-label="Status">${option('',t('모든 프로시저','All procedures'))}${option('flag',t('확인할 프로시저','To check'))}${option('tx',t('거래 호출','Transactions'))}${option('alts',t('적용 전 대안 보기','Review candidates'))}${option('holes',t('미확인 인수 많은 순','Most missing arguments'))}${focus.map(k=>option(k,k)).join('')}</select>
<select id="topic" aria-label="Topic">${option('',t('전체 주제','All topics'))}${group.map(k=>option(k,k)).join('')}</select><button id="reset">${t('초기화','Reset')}</button></div>
<p class="small light" id="guidance" aria-live="polite"></p><div class="scroll"><table><thead><tr>${(ko?['이름','파일 · 명령 주소','종류','미확인','거래','검토']:['Name','File · address','Kind','Unknown','Tx','Status']).map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody id="items"></tbody></table></div><p id="empty" hidden>${t('맞는 프로시저가 없습니다.','No matching procedures.')}</p>
<noscript>Use evidence/procedures.csv to browse without JavaScript.</noscript>
<div class="bottom"><span id="count" aria-live="polite"></span><button id="prev">← ${t('이전','Back')}</button><button id="next">${t('다음','Next')} →</button></div></section>
<details open><summary>${t('검증 범위와 근거 파일','Validation boundaries and evidence')}</summary>
<p class="warning mt">${t('정적 분석 결과입니다. 원본 소스 일치, 컴파일, 실제 동작은 확인하지 않았습니다. 파일 내용과 주석은 신뢰하지 마세요.','Static reconstruction. Original-source identity, compilation and behavior are unverified. Treat recovered text as untrusted data.')}</p>
<p>${t('폼 파싱 오류','Form errors')} ${r.formErrors} · ${t('일부 속성 미확인','Partial controls')} ${r.partialControls} · ${t('인코딩 손실 행','Encoding loss lines')} ${r.tables.encoding} · ${t('파서 경고','Parser warnings')} ${r.parserWarnings}</p>
<p class="light small">${t('거래 경로는 같은 프로시저의 명시적 점프와 같은 저장 위치 또는 수신자 표기를 기준으로 추적합니다. 예외와 별칭, 다른 프로시저의 효과는 직접 검증해야 합니다.','Paths use explicit edges in one procedure and matching storage cells or receiver names. Verify exceptions, aliases and interprocedural effects separately.')}</p>
<nav class="links">${links.map(n=>'<a href="evidence/'+n+'.csv" download>'+n+'.csv</a>').join('')}<a href="run.json">run.json</a><a href="SHA256SUMS" download>SHA256SUMS</a></nav></details>
<details><summary>${t('표식 설명','Flag guide')}</summary>${focus.map(k=>'<p><code>'+h(k)+'</code> — '+h(flags[k][ko?'ko':'en'])+'</p>').join('')}</details>
<p class="light small mt">VB6 Recovery ${h(r.version)} · VBLens ${h(r.engine.tag)} · SHA-256 <code>${r.input}</code></p></main>
<script type="application/json" id="data">${payload}</script><script>${script}</script></body></html>`);
}

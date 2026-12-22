// Draws the README pictures and writes the accuracy table and every counted
// number from the code and from docs/accuracy.json, so that none is copied by
// hand. npm run check fails when a file is out of date.
//   node scripts/figures.mjs           write
//   node scripts/figures.mjs --check   only name the files that are out of date
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {root,version,pretty as h} from '../lib/files.mjs';
import {rounds} from '../lib/rounds.mjs';
import {schemas} from '../lib/inventory.mjs';
import {flags} from '../lib/flags.mjs';
import {notes} from './table-notes.mjs';

const at=file=>path.join(root,file);
const current=file=>fs.existsSync(at(file))?fs.readFileSync(at(file),'utf8').replace(/\r\n/g,'\n'):null;
const accuracy=JSON.parse(current('docs/accuracy.json'));
// The names of the programs compiled to native code end in -native.
const samples=JSON.parse(current('test/corpus/programs.json')).programs;
const nativeSamples=samples.filter(p=>p.name.endsWith('-native')).length;
const tables=Object.keys(schemas).length;
const sans='ui-sans-serif, system-ui, Segoe UI, Malgun Gothic, Arial, sans-serif';
const mono='ui-monospace, SFMono-Regular, Consolas, monospace';

function badge(label, value, left, right, color) {
  const mid=left+right/2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${left+right}" height="28" viewBox="0 0 ${left+right} 28" role="img" aria-labelledby="title">
  <title id="title">${h(label)} · ${h(value)}</title>
  <rect width="${left}" height="28" fill="#23273a"/>
  <rect x="${left}" width="${right}" height="28" fill="${color}"/>
  <g font-family="Verdana, DejaVu Sans, Malgun Gothic, sans-serif" font-size="11" font-weight="700" text-anchor="middle" letter-spacing=".7">
    <text x="${left/2}" y="18" fill="#ffffff" textLength="${left-20}" lengthAdjust="spacingAndGlyphs">${h(label)}</text>
    <text x="${mid}" y="18" fill="#000000" textLength="${right-20}" lengthAdjust="spacingAndGlyphs">${h(value)}</text>
  </g>
</svg>
`;
}

function hero() {
  const grid=[];
  for (let x=40;x<1040;x+=48) grid.push(`<line x1="${x}" y1="6" x2="${x}" y2="254" stroke="#172038" stroke-width="1"/>`);
  for (let y=40;y<260;y+=48) grid.push(`<line x1="6" y1="${y}" x2="1034" y2="${y}" stroke="#172038" stroke-width="1"/>`);
  let x=42;
  const chips=[
    ['0 RUNTIME DEPS','#00F5D4','#0B0F1A'],[tables+' CSV TABLES','#C8FF00','#0B0F1A'],
    [rounds.length+' REVIEW FILTERS','#FF2E93','#F8FAFC'],['3 AGENT HOSTS','#FFBB54','#0B0F1A'],['OFFLINE','#C084FC','#0B0F1A'],
  ].map(([text,fill,ink])=>{
    const w=26+text.length*9;
    const out=`<rect x="${x}" y="198" width="${w}" height="30" rx="6" fill="${fill}"/><text x="${x+w/2}" y="218" text-anchor="middle" fill="${ink}" font-family="${mono}" font-size="12" font-weight="700">${text}</text>`;
    x+=w+12;
    return out;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="260" viewBox="0 0 1040 260" role="img">
  <title>VB6 Recovery. Offline recovery of Visual Basic 5 and 6 programs, native x86 and P-Code</title>
  <defs><linearGradient id="bar" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#00F5D4"/><stop offset="50%" stop-color="#FF2E93"/><stop offset="100%" stop-color="#C8FF00"/></linearGradient></defs>
  <rect width="1040" height="260" rx="14" fill="#0B0F1A" stroke="#27304A" stroke-width="1.5"/>
  ${grid.join('\n  ')}
  <rect width="1040" height="6" rx="3" fill="url(#bar)"/>
  <circle cx="934" cy="134" r="76" fill="none" stroke="#00F5D4" stroke-width="2" stroke-opacity="0.35" stroke-dasharray="16 8"/>
  <circle cx="934" cy="134" r="52" fill="none" stroke="#FF2E93" stroke-width="3" stroke-opacity="0.6" stroke-dasharray="24 8"/>
  <circle cx="934" cy="134" r="28" fill="none" stroke="#C8FF00" stroke-width="3" stroke-opacity="0.85"/>
  <circle cx="934" cy="134" r="8" fill="#00F5D4"/>
  <text x="42" y="54" fill="#00F5D4" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.5">TECHNOETIC // CLASSIC VISUAL BASIC 5 &amp; 6</text>
  <text x="42" y="114" fill="#F8FAFC" font-family="${sans}" font-size="40" font-weight="800">VB6 RECOVERY</text>
  <text x="42" y="154" fill="#CBD5E1" font-family="${sans}" font-size="17">EXE · DLL · OCX in, reviewable source out. Native x86 and P-Code, without running the file</text>
  ${chips.join('\n  ')}
</svg>
`;
}

const parts=[['exact','#00A890','원본과 같음','Same as the source'],
  ['flagged','#C28512','다르지만 표식 있음','Different, flagged'],
  ['silent','#F0308C','다른데 표식 없음','Different, not flagged']];
const modes=[['pcode','P-Code'],['native','네이티브','Native']];
const share=(run,mode,key)=>run[mode][key]/run[mode].statements*100;
const percent=v=>(v>0 && v<0.1?'<0.1':v.toFixed(1))+'%';

function chart(lang) {
  const ko=lang==='ko', width=1012, left=196, full=width-left-34;
  const rows=modes.flatMap(([mode,a,b])=>accuracy.runs.map(run=>({run,mode,name:(ko?a:b||a)+' · v'+run.version})));
  const height=132+rows.length*44;
  const out=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`];
  const title=ko?`공개 VB6 프로그램 ${accuracy.programs}개의 원본 소스와 문장 단위로 대조`:`Compared with the sources of ${accuracy.programs} public VB6 programs, statement by statement`;
  out.push(`<title>${h(title)}: ${h(rows.map(r=>r.name+' '+parts.map(p=>(ko?p[2]:p[3])+' '+percent(share(r.run,r.mode,p[0]))).join(', ')).join('. '))}</title>`);
  out.push(`<rect width="${width}" height="${height}" rx="12" fill="#0B0F1A" stroke="#27304A" stroke-width="1.5"/>`);
  out.push(`<text x="26" y="40" fill="#F8FAFC" font-family="${sans}" font-size="19" font-weight="700">${h(title)}</text>`);
  let x=26;
  for (const [key,color,a,b] of parts) {
    const text=ko?a:b;
    out.push(`<rect x="${x}" y="62" width="14" height="14" rx="3" fill="${color}"/><text x="${x+22}" y="74" fill="#CBD5E1" font-family="${sans}" font-size="14">${h(text)}</text>`);
    x+=52+[...text].reduce((n,c)=>n+(c.charCodeAt(0)>255?14:7.4),0);
    void key;
  }
  rows.forEach((r,i)=>{
    const y=104+i*44+(i>=accuracy.runs.length?8:0);
    out.push(`<text x="${left-16}" y="${y+19}" text-anchor="end" fill="#F8FAFC" font-family="${sans}" font-size="14">${h(r.name)}</text>`);
    let from=left;
    for (const [key,color] of parts) {
      const v=share(r.run,r.mode,key), w=v/100*full;
      if (!r.run[r.mode][key]) continue;
      const drawn=Math.max(2,w-2);
      out.push(`<rect x="${from.toFixed(1)}" y="${y}" width="${drawn.toFixed(1)}" height="28" rx="${Math.min(4,drawn/2).toFixed(1)}" fill="${color}"/>`);
      if (w>58) out.push(`<text x="${(from+10).toFixed(1)}" y="${y+19}" fill="#FFFFFF" font-family="${sans}" font-size="14" font-weight="600">${percent(v)}</text>`);
      from+=w;
    }
  });
  out.push('</svg>','');
  return out.join('\n');
}

function filters(lang) {
  const ko=lang==='ko';
  const colors={inventory:'#38BDF8',guarded:'#C8FF00',review:'#FF2E93'};
  const names=ko?{inventory:'추출 결과 확인',guarded:'근거가 있을 때만 고침',review:'사람이 판단'}:
    {inventory:'Read from the file',guarded:'Changed only on evidence',review:'Needs a person'};
  const title=ko?rounds.length+'가지 검토 필터의 성격':'What the '+rounds.length+' review filters do';
  const out=[`<svg xmlns="http://www.w3.org/2000/svg" width="1012" height="230" viewBox="0 0 1012 230" role="img">`,
    `<title>${title}: ${Object.entries(names).map(([k,n])=>n+' '+rounds.filter(r=>r.mode===k).length).join(', ')}</title>`,
    '<rect width="1012" height="230" rx="12" fill="#0B0F1A" stroke="#27304A" stroke-width="1.5"/>',
    `<text x="26" y="38" fill="#F8FAFC" font-family="${sans}" font-size="19" font-weight="700">${ko?'한 번 추출한 결과를 보는 '+rounds.length+'가지 필터':rounds.length+' views of one extraction'}</text>`];
  let x=26;
  for (const [mode,name] of Object.entries(names)) {
    const text=name+' '+rounds.filter(r=>r.mode===mode).length;
    out.push(`<rect x="${x}" y="56" width="14" height="14" rx="3" fill="${colors[mode]}"/><text x="${x+22}" y="68" fill="#CBD5E1" font-family="${sans}" font-size="14">${text}</text>`);
    x+=60+[...text].reduce((n,c)=>n+(c.charCodeAt(0)>255?14:7.4),0);
  }
  rounds.forEach((r,i)=>{
    const cx=26+(i%14)*69, cy=90+Math.floor(i/14)*64;
    out.push(`<g><title>${r.id}. ${h(ko?r.ko:r.en)}</title><rect x="${cx}" y="${cy}" width="63" height="54" rx="8" fill="#131621" stroke="${colors[r.mode]}" stroke-width="1.5"/>`+
      `<text x="${cx+31.5}" y="${cy+34}" text-anchor="middle" fill="${colors[r.mode]}" font-family="${mono}" font-size="18" font-weight="700">${String(r.id).padStart(2,'0')}</text></g>`);
  });
  out.push('</svg>','');
  return out.join('\n');
}

const count=n=>n.toLocaleString('en-US');
// Variable types were not measured for every run, and older files do not say
// how many declarations are wrong without a flag. What is missing is not shown.
export function accuracyTable(lang,{runs}=accuracy) {
  const ko=lang==='ko', typed=runs.some(run=>modes.some(([mode])=>run[mode].variables));
  const head=ko?['코드','버전','원본 문장',...parts.map(p=>p[2]),'원본에 없는 줄','프로시저 선언 일치']:
    ['Code','Version','Source statements',...parts.map(p=>p[3]),'Lines not in the source','Procedure declarations equal'];
  if (typed) head.push(ko?'변수 형식 일치':'Variable types equal');
  const equal=part=>{
    if (!part) return '-';
    const total=part.total??part.exact+part.different+part.unknown, silent=part.silentDifferent??part.silent;
    if (![part.exact,total,silent??0].every(Number.isInteger)) throw Error('docs/accuracy.json: declarations or variables without a total');
    return count(part.exact)+' / '+count(total)+(silent==null?'':ko?' (표식 없이 다름 '+count(silent)+')':' ('+count(silent)+' differ without a flag)');
  };
  const lines=['| '+head.join(' | ')+' |','|---|---|'+'---:|'.repeat(head.length-2)];
  for (const [mode,a,b] of modes) for (const run of runs) {
    const m=run[mode];
    const cells=[ko?a:b||a,'v'+run.version,count(m.statements),
      ...parts.map(p=>count(m[p[0]])+' ('+percent(share(run,mode,p[0]))+')'),
      count(m.extra)+(ko?' (표식 없음 '+count(m.extraSilent)+')':' ('+count(m.extraSilent)+' not flagged)'),
      equal(m.signatures)];
    if (typed) cells.push(equal(m.variables));
    lines.push('| '+cells.join(' | ')+' |');
  }
  const pcode=samples.length-nativeSamples;
  return [...lines,'',ko?'변수 선언(`Dim`, 모듈 변수, `Type`)은 문장으로 세지 않'+
      (typed?'고, 변수의 형식만 마지막 열에서 따로 대조했습니다.':'았고, 변수의 형식이 맞는지도 이 표에 없습니다.')+
      ' 네이티브 수치는 프로그램 '+samples.length+'개 중 '+nativeSamples+'개에서, P-Code 수치는 '+pcode+'개에서 나왔습니다.':
    'Declarations of variables (`Dim`, module variables, `Type`) are not counted as statements, '+
      (typed?'and the last column compares the types of the variables only.':'and this table does not say whether the types of variables are right.')+
      ' The native figures come from '+nativeSamples+' of the '+samples.length+' programs, the P-Code figures from '+pcode+'.'].join('\n');
}
function flagTable(lang) {
  const ko=lang==='ko';
  return [ko?'| 단계 | 표식 | 뜻 |':'| Level | Flag | Meaning |','|---:|---|---|',
    ...Object.entries(flags).sort((a,b)=>b[1].level-a[1].level).map(([kind,f])=>`| ${f.level} | \`${kind}\` | ${ko?f.ko:f.en} |`)].join('\n');
}
function tableList(lang) {
  const missing=Object.keys(schemas).filter(k=>!notes[k]), extra=Object.keys(notes).filter(k=>!schemas[k]);
  if (missing.length || extra.length) throw Error('table-notes.mjs differs from the schemas: '+[...missing,...extra].join(', '));
  const ko=lang==='ko';
  return [ko?'| 표 | 내용 | 열 |':'| Table | Contents | Columns |','|---|---|---|',
    ...Object.entries(schemas).map(([key,cols])=>`| \`${key}\` | ${notes[key][ko?0:1]} | ${cols.split(' ').join(', ')} |`)].join('\n');
}
const blocks={accuracy:accuracyTable,flags:flagTable,tables:tableList};
const newest=accuracy.runs.at(-1);
export const counts={tables,filters:rounds.length,flags:Object.keys(flags).length,
  silent:modes.reduce((n,[mode])=>n+newest[mode].silent+newest[mode].extraSilent,0)};

// Every generated file with the text it has to have.
function generated(read) {
  const files=new Map([
    ['docs/art/badge-release.svg',badge('RELEASE','v'+version,80,70,'#00F5D4')],
    ['docs/art/hero.svg',hero()],
    ['docs/art/accuracy.svg',chart('ko')],
    ['docs/art/accuracy-en.svg',chart('en')],
    ['docs/art/review-filters.svg',filters('ko')],
    ['docs/art/review-filters-en.svg',filters('en')],
  ]);
  for (const [file,lang] of [['README.md','ko'],['docs/format.md','ko'],['docs/english.md','en'],['docs/english-format.md','en']]) {
    files.set(file,read(file).replace(/(<!-- (\w+):start -->\n)[\s\S]*?(<!-- \2:end -->)/g,(all,a,key,b)=>blocks[key]?a+blocks[key](lang)+'\n'+b:all)
      .replace(/<!-- count:(\w+) -->[^<]*<!-- \/count -->/g,(all,key)=>{
        if (counts[key]==null) throw Error('Unknown count in '+file+': '+key);
        return '<!-- count:'+key+' -->'+counts[key]+'<!-- /count -->';
      }));
  }
  return files;
}
export const outdated=(read=current)=>[...generated(read)].filter(([file,text])=>read(file)!==text).map(([file])=>file);

// The path may lead over a link, as in the temporary folder of macOS.
if (process.argv[1] && import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const files=generated(current), old=outdated();
  if (process.argv[2]==='--check') {
    for (const file of old) console.error('Out of date: '+file);
    if (old.length) process.exitCode=1; else console.log('Verified '+files.size+' files');
  } else {
    for (const file of old) fs.writeFileSync(at(file),files.get(file));
    console.log('Wrote '+old.length+' files');
  }
}

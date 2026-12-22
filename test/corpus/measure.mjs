// node test/corpus/measure.mjs <recovered-root> <sources-root> [--json FILE] [--program NAME] [--show N] [--check] [--summary FILE]
// Compares recovered trees with the original sources. See README.md.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseFile} from './vbtext.mjs';
import {compareProgram,add,finish} from './compare.mjs';
import {levelOf as currentLevel} from '../../lib/flags.mjs';

const CODE=/\.(bas|frm|cls|ctl|pag|dob)$/i;

export function readCsv(text) {
  const rows=[]; let row=[], cell='', quoted=false;
  text=text.replace(/^\uFEFF/,'');
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (quoted) { if (c==='"') { if (text[i+1]==='"') { cell+='"'; i++; } else quoted=false; } else cell+=c; }
    else if (c==='"') quoted=true;
    else if (c===',') { row.push(cell); cell=''; }
    else if (c==='\n') { row.push(cell.replace(/\r$/,'')); rows.push(row); row=[]; cell=''; }
    else cell+=c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head,...body]=rows;
  return body.map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??''])));
}
const read=(dir,utf8)=>fs.readdirSync(dir).filter(f=>CODE.test(f)).sort().map(f=>parseFile(utf8?fs.readFileSync(path.join(dir,f),'utf8'):new TextDecoder('windows-1252').decode(fs.readFileSync(path.join(dir,f))),f));

export function measureProgram(name,recoveredDir,sourceDir) {
  const run=JSON.parse(fs.readFileSync(path.join(recoveredDir,'run.json'),'utf8')), at=new Map();
  for (const r of readCsv(fs.readFileSync(path.join(recoveredDir,'evidence/issues.csv'),'utf8'))) { const k=r.file+'|'+r.line; if (!at.has(k)) at.set(k,[]); at.get(k).push(r.kind); }
  const recovered=read(path.join(recoveredDir,'review-utf8'),true);
  // The procedure list ties a header line to its address.
  const rows=new Map(readCsv(fs.readFileSync(path.join(recoveredDir,'evidence/procedures.csv'),'utf8')).map(r=>[r.file+'|'+r.start,r]));
  for (const o of recovered) for (const p of o.procs) p.va=parseInt(rows.get(o.file+'|'+p.line)?.procedure||'0',16);
  return compareProgram({name,mode:run.mode,recovered,source:read(sourceDir,false),flagsAt:(f,l)=>at.get(f+'|'+l)||[],levelOf:k=>run.flagLevels?.[k]??currentLevel(k)});
}

const percent=(a,b)=>b?(100*a/b).toFixed(1)+'%':'-';
const HEAD=['program','mode','procedures','statements','exact','renamed','equal','different','missing','invented','silent','signatures =/≠/?','variables =/≠/?','absent','own','silent'];
const line=(n,t)=>[n,t.mode,t.matched+'/'+t.procedures+(t.unmatchedRecovered?' +'+t.unmatchedRecovered:''),t.statements,t.exact,t.renamed,percent(t.equal,t.statements),t.different,t.missing,t.invented,t.silent,[t.signatures.overall.exact,t.signatures.overall.different,t.signatures.overall.unknown].join('/'),[t.variables.exact,t.variables.different,t.variables.unknown].join('/'),t.variables.absent,t.variables.own,t.variables.silentDifferent].map(String);
export function table(programs,modes,markdown) {
  const rows=[HEAD,...programs.map(p=>line(p.name,p.totals)),...Object.entries(modes).map(([m,t])=>line('ALL '+m,t))];
  if (markdown) return rows.map((r,i)=>'| '+r.join(' | ')+' |'+(i?'':'\n|'+' --- |'.repeat(r.length))).join('\n');
  const w=HEAD.map((_,i)=>Math.max(...rows.map(r=>r[i].length)));
  return rows.map(r=>r.map((c,i)=>i<2?c.padEnd(w[i]):c.padStart(w[i])).join('  ')).join('\n');
}

export function check(modes,floor) {
  const bad=[];
  for (const [mode,f] of Object.entries(floor.modes)) {
    const t=modes[mode]; if (!t) { bad.push(mode+': no program measured'); continue; }
    if (f.statements!==undefined && t.statements!==f.statements) bad.push(`${mode}: ${t.statements} source statements, expected ${f.statements}`);
    if (t.equalShare<f.minEqualShare) bad.push(`${mode}: equal share ${t.equalShare.toFixed(4)} is below ${f.minEqualShare}`);
    if (t.silent>f.maxSilent) bad.push(`${mode}: ${t.silent} silent differences, at most ${f.maxSilent} allowed`);
    if (t.signatures.overall.exact<f.minSignatures) bad.push(`${mode}: ${t.signatures.overall.exact} equal declarations, at least ${f.minSignatures} expected`);
    if (t.variables.exact<f.minVariables) bad.push(`${mode}: ${t.variables.exact} variables with the right type, at least ${f.minVariables} expected`);
    if (t.signatures.silentDifferent>f.maxSilentSignatures) bad.push(`${mode}: ${t.signatures.silentDifferent} silent signature differences, at most ${f.maxSilentSignatures} allowed`);
    if (t.variables.silentDifferent>f.maxSilentVariables) bad.push(`${mode}: ${t.variables.silentDifferent} variables with a silently wrong type, at most ${f.maxSilentVariables} allowed`);
  }
  return bad;
}

function main(argv) {
  const opt={}, pos=[];
  for (let i=0;i<argv.length;i++) {
    const a=argv[i];
    if (a==='--check') opt.check=true;
    else if (['--json','--program','--show','--summary'].includes(a)) { if (argv[++i]===undefined) throw Error(a+' needs a value'); (opt[a.slice(2)]??=[]).push(argv[i]); }
    else if (a.startsWith('--')) throw Error('Unknown option '+a);
    else pos.push(a);
  }
  if (pos.length!==2) throw Error('usage: measure.mjs <recovered-root> <sources-root> [--json FILE] [--program NAME] [--show N] [--check] [--summary FILE]');
  const [from,sources]=pos;
  const names=opt.program || fs.readdirSync(sources).filter(n=>fs.existsSync(path.join(sources,n)) && fs.statSync(path.join(sources,n)).isDirectory() && fs.readdirSync(path.join(sources,n)).some(f=>CODE.test(f))).sort();
  const programs=[], absent=[], modes={};
  for (const n of names) {
    if (!fs.existsSync(path.join(from,n,'run.json'))) { absent.push(n); continue; }
    const p=measureProgram(n,path.join(from,n),path.join(sources,n)); programs.push(p);
    modes[p.mode]=finish(add(modes[p.mode],p.totals));
  }
  if (!programs.length) throw Error('No recovered tree found below '+from);
  console.log(table(programs,modes));
  if (absent.length) console.log('\nNot measured (no recovered tree): '+absent.join(', '));
  for (const p of programs) for (const q of p.optionCompare) console.log(`\n${p.name}.${q.object}: Option Compare ${q.source} in the source, ${q.recovered} in the recovered file`);
  const show=Number(opt.show?.at(-1)||0);
  if (show) for (const p of programs) {
    const rows=p.rows.filter(r=>r.state!=='exact'&&r.state!=='renamed').sort((a,b)=>b.silent-a.silent);
    if (rows.length) console.log(`\n${p.name}: ${rows.length} differences, ${p.totals.silent} silent`);
    for (const r of rows.slice(0,show)) console.log(`  ${r.silent?'SILENT ':'flagged'} ${r.state.padEnd(9)} ${r.object}.${r.procedure} ${r.sourceLine?'src:'+r.sourceLine:''} ${r.line?r.file+':'+r.line:''} ${r.flags.join('|')}${r.reason?' ('+r.reason+')':''}\n      source    ${r.source}\n      recovered ${r.recovered}`);
    const types=p.variables.filter(v=>v.state==='different' || v.silent).sort((a,b)=>b.silent-a.silent);
    for (const v of types.slice(0,show)) console.log(`  ${v.silent?'SILENT ':'flagged'} type      ${[v.object,v.procedure,v.name].filter(Boolean).join('.')} ${v.file||''}:${v.line||''} ${v.flags.join('|')}\n      source    ${v.source}\n      recovered ${v.recovered} ${v.text}`);
  }
  const result={schema:'vb6-recovery/accuracy/1',modes,absent,programs};
  for (const f of opt.json||[]) fs.writeFileSync(f,JSON.stringify(result,null,1)+'\n');
  for (const f of opt.summary||[]) fs.appendFileSync(f,'### Recovered statements compared with the original source\n\n'+table(programs,modes,true)+'\n\nSilent: differs from the source and carries no flag of level 2 or 3. For the type of a variable, a remark in its declaration counts as a flag too. Absent: a variable of the source that has no counterpart. Own: a variable that only the recovered text has; it is silent when its type cannot hold what the text puts into it.\n');
  if (opt.check) {
    const bad=check(modes,JSON.parse(fs.readFileSync(new URL('./floor.json',import.meta.url))));
    if (absent.length) bad.push('no recovered tree for '+absent.join(', '));
    for (const b of bad) console.error('FLOOR '+b);
    if (bad.length) process.exitCode=1; else console.log('\nFloor respected.');
  }
}
// The path may lead over a link, as in the temporary folder of macOS.
if (process.argv[1] && import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href) { try { main(process.argv.slice(2)); } catch (e) { console.error(e.stack||e.message); process.exitCode=2; } }

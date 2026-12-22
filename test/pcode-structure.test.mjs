import test from 'node:test';
import assert from 'node:assert/strict';
import {structure,caseOf} from '../lib/pcode-structure.mjs';

const text=lines=>lines.map(l=>'  '.repeat(l.indent)+l.text).join('\n');
const label=va=>'Label_'+va.toString(16).toUpperCase();
function random(seed) {
  let s=seed>>>0;
  const next=()=>{ s=(s+0x6D2B79F5)>>>0; let t=Math.imul(s^s>>>15,1|s); t=(t+Math.imul(t^t>>>7,61|t))^t; return ((t^t>>>14)>>>0)/4294967296; };
  return Object.assign(next,{int:n=>Math.floor(next()*n),chance:p=>next()<p,pick:a=>a[Math.floor(next()*a.length)]});
}

// --- One machine runs both forms. A program is a list of simple steps, and
// every observable step is written to the trace.
const inverse={'=':'<>','<>':'=','<':'>=','>=':'<','>':'<=','<=':'>'};
function condition(source, env) {
  let t=source, flip=false;
  while (t.startsWith('Not ')) { t=t.slice(4).replace(/^\((.*)\)$/,'$1'); flip=!flip; }
  t=t.replace(/\bvar_[0-9A-F]+\b/g,v=>env[v]??v);
  const m=t.match(/^(\S+) (=|<>|<=|>=|<|>) (.+)$/);
  if (m && !t.includes(' And ') && ['<>','<','<='].includes(m[2])) { t=`${m[1]} ${inverse[m[2]]} ${m[3]}`; flip=!flip; }
  return {t,flip};
}
function run(steps, seed, limit=160) {
  const rng=random(seed), trace=[], env={}, stack=[];
  let pc=0, handler=null, failed=-1;
  for (let n=0;n<6000 && trace.length<limit;n++) {
    const s=steps[pc];
    if (!s || s.op==='end') { trace.push('end'); break; }
    pc++;
    const go=to=>{ if (typeof to==='number') pc=to; else { trace.push('missing '+to); pc=steps.length; } };
    if (s.op==='nop') continue;
    if (s.op==='goto') go(s.to);
    else if (s.op==='event') trace.push(s.text);
    else if (s.op==='stmt') {
      trace.push(s.text);
      const m=s.text.match(/^(var_[0-9A-F]+) = (.+)$/);
      if (m) env[m[1]]=m[2];
      if (/^End$/.test(s.text)) { trace.push('end'); break; }
      if (handler && rng.chance(0.15)) {
        trace.push('error');
        if (handler.next) continue;
        if (failed>=0) { trace.push('unhandled'); break; }
        failed=pc-1; go(handler.to);
      }
    } else if (s.op==='if') {
      const {t,flip}=condition(s.cond,env), yes=rng.chance(0.5);
      trace.push(t+(yes?' yes':' no'));
      if (yes!==flip) go(s.to);
    } else if (s.op==='choose') {
      const yes=rng.chance(s.p);
      trace.push(s.text+(yes?' yes':' no'));
      if (yes!==!!s.unless) go(s.to);
    } else if (s.op==='on') {
      const k=rng.int(s.targets.length+1);
      trace.push(s.text+' '+k);
      if (k<s.targets.length) { if (s.gosub) stack.push(pc); go(s.targets[k]); }
    } else if (s.op==='gosub') { trace.push('gosub'); stack.push(pc); go(s.to); if (stack.length>50) break; }
    else if (s.op==='return') { trace.push('return'); if (!stack.length) break; pc=stack.pop(); }
    else if (s.op==='onerror') { trace.push('onerror '+s.mode); handler=s.mode==='0'?null:s.mode==='next'?{next:true}:{to:s.to}; }
    else if (s.op==='resume') {
      trace.push('resume '+s.mode);
      if (failed<0) { trace.push('unhandled'); break; }
      const f=failed; failed=-1;
      if (s.mode==='retry') pc=f; else if (s.mode==='next') pc=f+1; else go(s.to);
    } else assert.fail('step '+s.op);
  }
  return trace;
}
function fromItems(items) {
  const at=new Map();
  items.forEach((it,i)=>{ if (!at.has(it.va)) at.set(it.va,i); });
  const to=va=>va===-1 ? items.length : at.get(va) ?? label(va);
  return items.map(it=>{
    switch (it.op) {
      case 'label': return {op:'nop'};
      case 'line': return {op:'event',text:'line '+it.number};
      case 'if': return {op:'if',cond:it.cond,to:to(it.to)};
      case 'goto': return {op:'goto',to:to(it.to)};
      case 'for': return {op:'choose',p:0.8,unless:true,text:`For ${it.counter} = ${it.from} To ${it.limit}${it.step?' Step '+it.step:''}`,to:to(it.exit)};
      case 'foreach': return {op:'choose',p:0.8,unless:true,text:`For Each ${it.item} In ${it.list}`,to:to(it.exit)};
      case 'next': return {op:'choose',p:0.5,text:'Next '+it.counter,to:to(it.body)};
      case 'nexteach': return {op:'choose',p:0.5,text:'Next '+it.item,to:to(it.body)};
      case 'on': return {op:'on',text:'on '+it.index,gosub:it.gosub,targets:it.targets.map(to)};
      case 'gosub': case 'onerror': case 'resume': return it.to===undefined ? it : {...it,to:to(it.to)};
      default: return it;
    }
  });
}
// Reads the printed lines the way VB does and checks the block syntax.
function fromLines(lines) {
  const steps=[], blocks=[], names=new Map(), shape=[], levels=[shape];
  const add=s=>steps.push(s)-1;
  const push=(b,node)=>{ blocks.push(b); if (node) { levels.at(-1).push(node); levels.push(node.at(-1)); } };
  const find=kind=>{ const b=blocks.findLast(q=>q.loop===kind); assert.ok(b,'Exit '+kind+' outside its loop'); return b; };
  let depth=1;
  const jumps=t=>{
    let m;
    if (t==='Exit Sub') return {op:'goto',to:{end:true}};
    if ((m=t.match(/^Exit (Do|For)$/))) return {op:'goto',to:find(m[1])};
    if ((m=t.match(/^GoTo (\w+)$/))) return {op:'goto',to:m[1]};
  };
  const opposite=t=>'Not '+(t.startsWith('Not ')?t:`(${t})`);
  for (const l of lines) {
    let t=l.text, m;
    if (l.kind==='label') {
      assert.equal(l.indent,0);
      const name=t.slice(0,-1);
      assert.ok(/^Label_[0-9A-F]+:$/.test(t) && !names.has(name),'label '+t);
      assert.ok(!(blocks.at(-1)?.kind==='Select' && !blocks.at(-1).open),'label before the first Case');
      names.set(name,steps.length); continue;
    }
    const top=blocks.at(-1);
    const closing=/^(?:\d+ )?(?:Else\b|ElseIf\b|End If|End Select|Loop\b|Next\b)/.test(t), isCase=/^(?:\d+ )?Case\b/.test(t);
    let want=depth;
    if (closing) want-=top?.kind==='Select' && top.open ? 2 : 1;
    else if (isCase && top.open) want--;
    assert.equal(l.indent,want,'indent of '+t+'\n'+text(lines));
    let number=null;
    if ((m=t.match(/^(\d+)(?: (.*))?$/))) { number=m[1]; t=m[2]??''; }
    const mark=()=>{ if (number!==null) add({op:'event',text:'line '+number}); };
    if ((m=t.match(/^If (.+) Then (.+)$/))) {
      mark(); const j=jumps(m[2]); assert.ok(j,t); add({op:'if',cond:m[1],to:j.to});
      levels.at(-1).push(['goto']);
    } else if ((m=t.match(/^If (.+) Then$/))) {
      mark(); const b={kind:'If',ends:[]}; b.miss=add({op:'if',cond:opposite(m[1])});
      push(b,['if',[]]); depth++;
    } else if ((m=t.match(/^ElseIf (.+) Then$/)) || t==='Else') {
      assert.ok(top.kind==='If' && !top.other);
      if (t==='Else') { mark(); number=null; }
      top.ends.push(add({op:'goto'}));
      steps[top.miss].to=steps.length; top.miss=undefined;
      levels.pop();
      const node=levels.at(-1).at(-1);
      node.push([]); levels.push(node.at(-1));
      if (m) { mark(); top.miss=add({op:'if',cond:opposite(m[1])}); } else { top.other=true; node[0]='ifelse'; }
    } else if (t==='End If') {
      assert.equal(top.kind,'If');
      if (top.miss!==undefined) steps[top.miss].to=steps.length;
      for (const e of top.ends) steps[e].to=steps.length;
      blocks.pop(); levels.pop(); depth--;
    } else if ((m=t.match(/^Do(?: (While|Until) (.+))?$/))) {
      const b={kind:'Do',loop:'Do',start:steps.length}; mark();
      push(b,[m[1]?'dotop':'do',[]]); depth++;
      if (m[1]) add({op:'if',cond:m[1]==='While'?opposite(m[2]):m[2],to:b});
    } else if ((m=t.match(/^Loop(?: (While|Until) (.+))?$/))) {
      assert.equal(top.kind,'Do'); mark();
      if (m[1]) { add({op:'if',cond:m[1]==='While'?m[2]:opposite(m[2]),to:top.start}); levels.at(-2).at(-1)[0]+='bottom'; }
      else add({op:'goto',to:top.start});
      top.after=steps.length; blocks.pop(); levels.pop(); depth--;
    } else if (/^For /.test(t)) {
      mark(); const b={kind:'For',loop:'For',name:t.match(/^For (?:Each )?(\S+)/)[1]};
      add({op:'choose',p:0.8,unless:true,text:t,to:b}); b.start=steps.length;
      push(b,['for',[]]); depth++;
    } else if ((m=t.match(/^Next (\S+)$/))) {
      assert.ok(top.kind==='For' && top.name===m[1]); mark();
      add({op:'choose',p:0.5,text:t,to:top.start});
      top.after=steps.length; blocks.pop(); levels.pop(); depth--;
    } else if ((m=t.match(/^Select Case (.+)$/))) {
      mark(); add({op:'stmt',text:m[1],select:true});
      push({kind:'Select',value:m[1],ends:[]},['select']); levels.pop(); depth++;
    } else if ((m=t.match(/^Case (.+)$/))) {
      assert.ok(top.kind==='Select' && !top.other);
      if (top.open) { top.ends.push(add({op:'goto'})); levels.pop(); } else { depth++; assert.equal(number,null); }
      for (const miss of top.miss??[]) steps[miss].to=steps.length;
      top.miss=[]; top.open=true; mark();
      const node=levels.at(-1).at(-1); node.push([]); levels.push(node.at(-1));
      if (m[1]==='Else') { top.other=true; node[0]='selectelse'; }
      else {
        const hits=[];
        for (const c of m[1].split(/, (?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
          const r=c.match(/^(.+) To (.+)$/), v=top.value;
          const cond=r ? `${v} >= ${r[1]} And ${v} <= ${r[2]}` : c.startsWith('Is ') ? `${v} ${c.slice(3)}` : `${v} = ${c}`;
          hits.push(add({op:'if',cond}));
        }
        top.miss.push(add({op:'goto'}));
        for (const h of hits) steps[h].to=steps.length;
      }
    } else if (t==='End Select') {
      assert.ok(top.kind==='Select' && top.open);
      for (const e of [...top.ends,...top.miss]) steps[e].to=steps.length;
      blocks.pop(); levels.pop(); depth-=2;
    } else {
      mark();
      const names=s=>s.split(', ');
      const j=jumps(t);
      if (j) add(j);
      else if ((m=t.match(/^GoSub (\w+)$/))) add({op:'gosub',to:m[1]});
      else if (t==='Return') add({op:'return'});
      else if ((m=t.match(/^On (?!Error )(\S+) (GoTo|GoSub) (Label.+)$/))) add({op:'on',text:'on '+m[1],gosub:m[2]==='GoSub',targets:names(m[3])});
      else if (t==='On Error Resume Next') add({op:'onerror',mode:'next'});
      else if (t==='On Error GoTo 0') add({op:'onerror',mode:'0'});
      else if ((m=t.match(/^On Error GoTo (\w+)$/))) add({op:'onerror',mode:'goto',to:m[1]});
      else if (t==='Resume') add({op:'resume',mode:'retry'});
      else if (t==='Resume Next') add({op:'resume',mode:'next'});
      else if ((m=t.match(/^Resume (\w+)$/))) add({op:'resume',mode:'label',to:m[1]});
      else if (t) { assert.ok(/^(?:s\d+|End|var_[0-9A-F]+ = \S+)$/.test(t),'unexpected line '+t); add({op:'stmt',text:t}); }
      if (t) levels.at(-1).push([/^(?:GoTo|Exit) /.test(t)?t.split(' ')[0]:'s']);
    }
  }
  assert.equal(blocks.length,0,'open block');
  const used=new Set();
  const place=to=>{
    if (typeof to==='string') { used.add(to); return names.get(to)??to; }
    return to?.end ? steps.length : typeof to==='object' ? to.after : to;
  };
  for (const s of steps) { if (s.to!==undefined) s.to=place(s.to); if (s.targets) s.targets=s.targets.map(place); }
  for (const n of names.keys()) assert.ok(used.has(n),'unused label '+n);
  return {steps,shape,missing:[...used].filter(n=>!names.has(n))};
}
function same(items, seed, rounds=4) {
  const lines=structure(items,{exitText:'Exit Sub'});
  let program;
  try { program=fromLines(lines); } catch (e) { e.message+=`\nseed ${seed}\n${JSON.stringify(items)}\n${text(lines)}`; throw e; }
  const known=new Set(items.map(i=>i.va));
  for (const l of lines) {
    const lost=[...l.text.matchAll(/ Label_([0-9A-F]+)/g)].some(m=>!known.has(parseInt(m[1],16)));
    assert.equal(!!l.issues?.includes('branch-target'),lost,l.text);
  }
  const a=fromItems(items);
  // A selector is an assignment in the items and a plain value in the lines.
  const clean=t=>t.map(x=>x.replace(/^var_[0-9A-F]+ = /,''));
  for (let r=0;r<rounds;r++) {
    const x=clean(run(a,seed*31+r)), y=clean(run(program.steps,seed*31+r));
    assert.ok(y.join('\n')===x.join('\n'),`trace differs, seed ${seed}\nwant ${x.join(' | ')}\ngot  ${y.join(' | ')}\n${JSON.stringify(items)}\n${text(lines)}`);
  }
  return {lines,...program};
}

// --- Random source programs, lowered as the VB6 P-Code compiler does it.
function program(rng, {handlers=false,numbers=false}={}) {
  let names=0, budget=6+rng.int(34), slot=0x90, hollow=0;
  const cond=()=>{
    const n=names++;
    return rng.pick([[`c${n} = 1`,`c${n} <> 1`],[`c${n} > 2`,`c${n} <= 2`],[`c${n}`,`Not c${n}`],[`Not (c${n})`,`c${n}`]]);
  };
  const block=(depth,loops,min=0)=>{
    const out=[];
    for (let n=min+rng.int(4);n>0 && budget>0;n--) out.push(node(depth,loops));
    return out;
  };
  const leaf=()=>['s','s'+names++];
  function node(depth, loops) {
    budget--;
    const k=depth>5 ? 0 : rng.int(12);
    if (k<4) return leaf();
    if (k===4 && loops.length) return ['exit',rng.pick(loops)];
    if (k===5) return ['exit','Sub'];
    if (k<8) {
      const arms=[[cond(),block(depth+1,loops)]];
      while (rng.chance(0.25)) arms.push([cond(),block(depth+1,loops)]);
      let other=rng.chance(0.5) ? block(depth+1,loops) : null;
      // Two empty branches that leave for one place read as GoTos, so a
      // program gets at most one If with such branches.
      const empty=arms.filter((a,i)=>!a[1].length && (i<arms.length-1 || other?.length));
      if (empty.length && hollow++) for (const a of empty) a[1].push(leaf());
      return ['if',arms,other];
    }
    if (k===8) return ['for',rng.chance(0.3),block(depth+1,[...new Set([...loops,'For'])])];
    if (k<11) return ['do',rng.pick(['top','bottom','']),cond(),block(depth+1,[...new Set([...loops,'Do'])])];
    const cases=Array.from({length:1+rng.int(4)},()=>[Array.from({length:1+rng.int(3)},()=>rng.pick(['1','"b, c"','To','<>','>','<='])),block(depth+1,loops)]);
    return ['select',cases,rng.chance(0.5) ? block(depth+1,loops) : null];
  }
  const tree=block(0,[],1);
  const items=[], place=()=>({va:-2}), fix=[];
  let va=0x401000;
  const put=(it,...where)=>{
    if (numbers && rng.chance(0.6) && it.free!==false) { items.push({op:'line',va,number:items.length*10+10}); if (rng.chance(0.5)) va+=2; }
    delete it.free;
    items.push({...it,va}); fix.push([items.at(-1),where]); va+=3+rng.int(9);
  };
  const set=p=>{ p.va=va; if (rng.chance(0.4)) items.push({op:'label',va}); };
  const jump=p=>put({op:'goto',free:false},['to',p]);
  const branch=([yes,no],p)=>put({op:'if',cond:yes,not:no},['to',p]);
  function lower(list, loops) {
    for (const n of list) {
      if (n[0]==='s') put({op:'stmt',text:n[1]});
      else if (n[0]==='exit') { if (n[1]==='Sub') put({op:'goto',to:-1}); else put({op:'goto'},['to',loops[n[1]]]); }
      else if (n[0]==='if') {
        const end=place();
        n[1].forEach(([c,body],i)=>{
          const next=place(), more=i<n[1].length-1 || n[2];
          branch([c[1],c[0]],next); lower(body,loops);
          if (more) jump(end);
          set(next);
        });
        if (n[2]) lower(n[2],loops);
        set(end);
      } else if (n[0]==='for') {
        const body=place(), end=place(), c='i'+names++;
        if (n[1]) put({op:'foreach',item:c,list:'v'+c},['exit',end]);
        else put({op:'for',counter:c,from:'1',limit:'9',step:rng.pick(['','-1'])},['exit',end]);
        set(body); lower(n[2],{...loops,For:end});
        put(n[1] ? {op:'nexteach',item:c} : {op:'next',counter:c},['body',body],['after',end]);
        set(end);
      } else if (n[0]==='do') {
        const start=place(), end=place();
        set(start);
        if (n[1]==='top') branch([n[2][1],n[2][0]],end);
        lower(n[3],{...loops,Do:end});
        if (n[1]==='bottom') branch(n[2],start); else jump(start);
        set(end);
      } else {
        const tmp='var_'+(rng.chance(0.2)?0x90:slot+=4).toString(16).toUpperCase(), end=place();
        put({op:'stmt',text:`${tmp} = e${names++}`});
        n[1].forEach(([tests,body],i)=>{
          const next=place(), hit=place(), more=i<n[1].length-1 || n[2];
          tests.forEach((t,j)=>{
            const pair=t==='To' ? [`${tmp} >= 4 And ${tmp} <= 9`,`Not (${tmp} >= 4 And ${tmp} <= 9)`] :
              inverse[t] ? [`${tmp} ${t} 7`,`${tmp} ${inverse[t]} 7`] : [`${tmp} = ${t}`,`${tmp} <> ${t}`];
            const it=j<tests.length-1 ? {op:'if',cond:pair[0],not:pair[1]} : {op:'if',cond:pair[1],not:pair[0]};
            put({...it,free:false},['to',j<tests.length-1 ? hit : next]);
          });
          set(hit); lower(body,loops);
          if (more) jump(end);
          set(next);
        });
        if (n[2]) lower(n[2],loops);
        set(end);
      }
    }
  }
  const handler=place();
  if (handlers) put({op:'onerror',mode:'goto'},['to',handler]);
  lower(tree,{});
  put({op:'goto',to:-1,free:false});
  if (handlers) {
    set(handler); put({op:'stmt',text:'s999'});
    put(rng.pick([{op:'resume',mode:'next'},{op:'resume',mode:'retry'},{op:'goto',to:-1}])); put({op:'goto',to:-1,free:false});
  }
  for (const [it,where] of fix) for (const [k,p] of where) it[k]=p.va;
  return {tree,items,handlers};
}
function shapeOf(list) {
  return list.map(n=>{
    if (n[0]==='s') return ['s'];
    if (n[0]==='exit') return ['Exit'];
    if (n[0]==='for') return ['for',shapeOf(n[2])];
    if (n[0]==='do') return [{top:'dotop',bottom:'dobottom','':'do'}[n[1]],shapeOf(n[3])];
    if (n[0]==='select') return [n[2]?'selectelse':'select',...n[1].map(c=>shapeOf(c[1])),...(n[2]?[shapeOf(n[2])]:[])];
    return [n[2]?'ifelse':'if',...n[1].map(a=>shapeOf(a[1])),...(n[2]?[shapeOf(n[2])]:[])];
  });
}
// Else with a single If inside and ElseIf compile alike, and so do an empty
// Then with an Else and the reversed test.
function plainShape(list) {
  return list.map(([kind,...parts])=>{
    parts=parts.map(plainShape);
    if (!/^if/.test(kind)) return [kind,...parts];
    let other=kind==='ifelse' ? parts.pop() : null;
    while (parts.length) {
      const then=parts.pop();
      const node=!then.length && other?.length ? ['if',other,null] : ['if',then,other];
      other=[node];
    }
    return other[0];
  });
}

test('structured programs come back with the same blocks, no GoTo and the same trace',()=>{
  for (let seed=1;seed<=4000;seed++) {
    const rng=random(seed), p=program(rng,{handlers:seed%4===0});
    const r=same(p.items,seed);
    const all=text(r.lines);
    assert.doesNotMatch(all,/(?<!On Error )GoTo/,`seed ${seed}\n${JSON.stringify(p.items)}\n${all}`);
    assert.doesNotMatch(all,/var_/,`seed ${seed}\n${all}`);
    if (!p.handlers) assert.deepEqual(plainShape(r.shape),plainShape(shapeOf(p.tree)),`seed ${seed}\n${JSON.stringify(p.items)}\n${all}`);
  }
});

// Anything may jump anywhere, into and out of every kind of block.
function scramble(rng) {
  const p=program(rng,{handlers:rng.chance(0.3),numbers:rng.chance(0.3)});
  const items=p.items.map(x=>({...x})), places=[...new Set(items.map(i=>i.va))];
  const anywhere=()=>rng.chance(0.04) ? 0x500000+rng.int(9) : rng.chance(0.04) ? -1 : rng.pick(places);
  for (const it of items) {
    if ((it.op==='goto' || it.op==='if') && rng.chance(0.12)) it.to=anywhere();
  }
  const extra=[], real=()=>rng.chance(0.04) ? 0x500000 : rng.pick(places);
  for (let n=1+rng.int(6);n>0;n--) {
    const c='x'+n;
    extra.push([rng.int(items.length+1),rng.pick([
      ()=>({op:'goto',to:anywhere()}),()=>({op:'if',cond:c,not:'Not '+c,to:anywhere()}),()=>({op:'if',cond:'Not '+c,not:c,to:anywhere()}),
      ()=>({op:'gosub',to:real()}),()=>({op:'return'}),()=>({op:'on',index:c,gosub:rng.chance(0.4),targets:[real(),real()]}),
      ()=>({op:'onerror',mode:'goto',to:real()}),()=>({op:'onerror',mode:'next'}),()=>({op:'onerror',mode:'0'}),
      ()=>({op:'resume',mode:'label',to:real()}),()=>({op:'resume',mode:'next'}),()=>({op:'resume',mode:'retry'}),
      ()=>({op:'line',number:9000+n}),()=>({op:'stmt',text:'End'}),
    ])()]);
  }
  extra.sort((a,b)=>b[0]-a[0]);
  // Nothing can stand between a For and its body, or a Next and what follows.
  const tied=i=>/^(?:for|next)/.test(p.items.slice(0,i).findLast(x=>x.op!=='label')?.op);
  for (const [i,it] of extra) if (!tied(i)) items.splice(i,0,{...it,va:i<items.length ? items[i].va-1 : items.at(-1).va+5});
  let last=0;
  for (const it of items) { if (it.op!=='label' && it.va<last) it.va=last; last=it.va; }
  return items;
}
test('unstructured programs keep their meaning',()=>{
  for (let seed=1;seed<=6000;seed++) same(scramble(random(seed+100000)),seed,3);
});
test('jumps that almost form a Select Case stay exact',()=>{
  // The second Case ends in a loop whose way out is the next Case.
  same(scramble(random(7035831)),35831,40);
  const v='var_90';
  same([{op:'stmt',va:1,text:v+' = e1'},{op:'if',va:2,cond:v+' = 1',not:v+' <> 1',to:5},{op:'if',va:3,cond:v+' <> 2',not:v+' = 2',to:4},
    {op:'if',va:4,cond:v+' <> 3',not:v+' = 3',to:6},{op:'stmt',va:5,text:'s1'},{op:'stmt',va:6,text:'s2'},{op:'goto',va:7,to:-1}],1,40);
});
test('numbered programs keep their numbers',()=>{
  for (let seed=1;seed<=2000;seed++) same(program(random(seed+200000),{numbers:true,handlers:seed%3===0}).items,seed,3);
});

// --- Exact layouts, with the jumps VB6 emits for them.
const s=(va,t)=>({op:'stmt',va,text:t}), jmp=(va,to)=>({op:'goto',va,to}), iff=(va,cond,not,to)=>({op:'if',va,cond,not,to});
const show=(items,options)=>text(structure(items,options)).split('\n').map(l=>l.replace(/^  /,''));
test('loop forms, Exit Do and While follow the position of the test',()=>{
  assert.deepEqual(show([
    iff(0x00,'i >= n','i < n',0x19),s(0x0A,'i = i + 1'),jmp(0x16,0x00),
    iff(0x19,'i','Not i',0x34),s(0x25,'i = 0'),jmp(0x31,0x19),
    s(0x34,'i = i + 2'),iff(0x40,'i < n','i >= n',0x34),
    s(0x4A,'i = i - 1'),iff(0x56,'Not b','b',0x4A),
    s(0x62,'s = s + 1'),iff(0x6E,'s < n','s >= n',0x7B),jmp(0x78,0x7E),jmp(0x7B,0x62),
    s(0x7E,'F = s'),jmp(0xA3,-1),
  ],{exitText:'Exit Function'}),[
    'Do While i < n','  i = i + 1','Loop',
    'Do Until i','  i = 0','Loop',
    'Do','  i = i + 2','Loop While i < n',
    'Do','  i = i - 1','Loop Until b',
    'Do','  s = s + 1','  If s >= n Then','    Exit Do','  End If','Loop','F = s']);
});
const select=tmp=>[
  s(0x0C,tmp+' = n'),iff(0x12,tmp+' <> 0',tmp+' = 0',0x26),s(0x1B,'a'),jmp(0x23,0xA8),
  iff(0x26,tmp+' = 1',tmp+' <> 1',0x41),iff(0x2F,tmp+' <> "x, y"',tmp+' = "x, y"',0x4C),s(0x41,'b'),jmp(0x49,0xA8),
  iff(0x4C,`${tmp} < 4 Or ${tmp} > 9`,`(${tmp} >= 4 And ${tmp} <= 9)`,0x77),s(0x58,'c'),jmp(0x60,0xA8),
  iff(0x77,tmp+' >= 0',tmp+' < 0',0xA0),s(0x95,'d'),jmp(0x9D,0xA8),s(0xA0,'e'),s(0xA8,'f'),jmp(0xAB,-1)];
test('Select Case absorbs its temporary only when nothing else reads it',()=>{
  const block=['Select Case n','  Case 0','    a','  Case 1, "x, y"','    b','  Case 4 To 9','    c','  Case Is < 0','    d','  Case Else','    e','End Select','f'];
  assert.deepEqual(show(select('var_A2')),block);
  assert.equal(show([...select('var_A2').slice(0,-1),s(0xAA,'g var_A2'),jmp(0xAB,-1)])[0],'var_A2 = n');
  // A label on a Case test cannot be printed.
  assert.equal(show([...select('var_A2').slice(0,-1),jmp(0xAA,0x26),jmp(0xAB,-1)])[0],'var_A2 = n');
  assert.equal(show(select('m_x'))[0],'m_x = n');
  const f={exitText:'Exit Function'};
  assert.equal(show(select('var_88'),f)[0],'var_88 = n');
  assert.equal(show(select('var_8C'),f)[0],'var_8C = n');
  assert.deepEqual(show(select('var_8C'),{...f,result:'var_88'}),block);
  assert.deepEqual(show(select('var_88')),block);
});
test('two comparisons are a range only when they are its lower and its upper end',()=>{
  const first=(a,b)=>show([s(1,'var_90 = k'),iff(2,`var_90 ${a[1]} 4 Or var_90 ${b[1]} 9`,`(var_90 ${a[0]} 4 And var_90 ${b[0]} 9)`,9),s(3,'a'),s(9,'b'),jmp(10,-1)]).slice(0,2);
  assert.deepEqual(first(['>=','<'],['<=','>']),['Select Case k','  Case 4 To 9']);
  for (const [a,b] of [[['>=','<'],['>=','<']],[['<=','>'],['<=','>']],[['>=','<'],['<','>=']],[['>','<='],['<=','>']],[['<=','>'],['>=','<']]]) assert.equal(first(a,b)[0],'var_90 = k',a[0]+' '+b[0]);
});
test('one Case, empty bodies and Exit inside a Case',()=>{
  const items=[s(1,'var_90 = k'),iff(2,'var_90 <> 1','var_90 = 1',9),s(3,'a'),s(9,'b'),jmp(10,-1)];
  assert.deepEqual(show(items),['Select Case k','  Case 1','    a','End Select','b']);
  assert.deepEqual(show([{op:'for',va:1,counter:'i',from:'1',limit:'3',step:'',exit:20},s(2,'var_90 = i'),
    iff(3,'var_90 <> 1','var_90 = 1',6),jmp(4,20),jmp(5,9),iff(6,'var_90 <> 2','var_90 = 2',9),
    {op:'next',va:9,counter:'i',body:2,after:20},jmp(20,-1)]),
    ['For i = 1 To 3','  Select Case i','    Case 1','      Exit For','    Case 2','  End Select','Next i']);
});
test('Case operands are read outside quotes and parentheses',()=>{
  const of=t=>caseOf(t,'var_A0');
  assert.equal(of('var_A0 = " And var_A0 <= 3"'),'" And var_A0 <= 3"');
  assert.equal(of('(var_A0 >= "c" And var_A0 <= "m")'),'"c" To "m"');
  assert.equal(of('var_A0 = (a > b)'),'(a > b)');
  assert.equal(of('var_A0 <> #1/2/2000 3:04:05 PM#'),'Is <> #1/2/2000 3:04:05 PM#');
  for (const t of ['var_A0 = a And b','var_A0 = a > b','var_A0 = Not a','var_A01 = 1','Not (var_A0 = 1)','var_A0 > 1 And var_A0 < 3','b = var_A0','var_A0 = (1']) assert.equal(of(t),null,t);
});
test('handler, GoSub, Resume and On GoTo targets keep their labels',()=>{
  assert.deepEqual(show([
    {op:'onerror',va:1,mode:'goto',to:0x30},{op:'gosub',va:2,to:0x20},{op:'on',va:3,index:'k',gosub:false,targets:[0x10,0x12]},s(4,'a'),
    {op:'label',va:0x10},s(0x10,'b'),{op:'label',va:0x12},s(0x12,'c'),jmp(0x13,-1),
    s(0x20,'d'),{op:'return',va:0x21},{op:'label',va:0x30},s(0x30,'e'),{op:'resume',va:0x31,mode:'label',to:0x12},jmp(0x32,-1),
  ]),['On Error GoTo Label_30','GoSub Label_20','On k GoTo Label_10, Label_12','a','Label_10:','b','Label_12:','c','Exit Sub',
    'Label_20:','d','Return','Label_30:','e','Resume Label_12']);
});
test('what cannot be written stays visible and flagged',()=>{
  const lost=structure([jmp(1,0x99),{op:'onerror',va:2,mode:'goto',to:0x98},{op:'next',va:3,counter:'i',body:1,after:4},jmp(4,-1)]);
  assert.deepEqual(lost.map(l=>[l.text,l.issues]),[['GoTo Label_99',['branch-target']],['On Error GoTo Label_98',['branch-target']],
    ["' Next i (its For was not found)",['untranslated-instruction']]]);
  const kept=structure([{...s(1,'x = ?'),issues:['unknown-argument']},{...iff(2,'a','b',4),issues:['dispatch']},s(3,'y'),jmp(4,-1)]);
  assert.deepEqual(kept.map(l=>l.issues),[['unknown-argument'],['dispatch'],undefined,undefined]);
});
test('separate tests that leave for one place read as GoTo, not as nested Else',()=>{
  assert.deepEqual(show([iff(1,'a','Not a',3),jmp(2,9),s(3,'x'),iff(4,'b','Not b',6),jmp(5,9),s(6,'y'),s(9,'z'),jmp(10,-1)]),
    ['If Not a Then','  GoTo Label_9','End If','x','If Not b Then','  GoTo Label_9','End If','y','Label_9:','z']);
});
test('line numbers stay in front of their statement',()=>{
  const n=(va,number)=>({op:'line',va,number});
  assert.deepEqual(show([n(1,10),s(1,'a'),n(3,20),iff(3,'c','d',9),n(5,30),s(5,'b'),n(9,40),{op:'for',va:9,counter:'i',from:'1',limit:'2',step:'',exit:15},
    s(10,'e'),n(11,50),{op:'next',va:11,counter:'i',body:10,after:15},n(15,60),jmp(15,-1)]),
    ['10 a','20 If d Then','  30 b','End If','40 For i = 1 To 2','  e','50 Next i','60']);
});
test('very deep nesting is cut instead of exhausting the stack',()=>{
  const items=[];
  for (let i=0;i<9000;i++) items.push(iff(i,'c','Not c',9000));
  items.push(jmp(9000,-1));
  const lines=structure(items);
  assert.ok(Math.max(...lines.map(l=>l.indent))<=1001);
  assert.ok(lines.some(l=>l.text==='If c Then GoTo Label_2328'));
});

// Turns the address-ordered items of one P-Code procedure into indented VB.
//
// Items are never reordered. A block is printed only where the jumps that form
// it mean exactly what the VB keyword means; every other jump stays a GoTo with
// a label. VB lets a GoTo enter a block, so a label inside one is still right.
// Places that VB cannot label (a Case test, an ElseIf condition) are only used
// when nothing else jumps to them.
//
// An If item has the text of its test and of the opposite. Where a Variant can be
// Null both fail, and `only` names the one of them that the code tests.

const NUL='\u0001';
// Deeper nesting stays GoTo, so that a hostile file cannot exhaust the stack.
const deepest=1000;
const labelOf=va=>'Label_'+(va>>>0).toString(16).toUpperCase();
const negated=text=>/^Not\b/i.test(text);
const word=/\bvar_[0-9A-F]+\b/gi;

// Same length as the input, with quoted, dated and parenthesised text blanked.
function outer(text) {
  let out='', depth=0;
  for (let i=0;i<text.length;) {
    const c=text[i];
    let n=1;
    if (c==='"') {
      for (n=1;i+n<text.length;) {
        if (text[i+n++]!=='"') continue;
        if (text[i+n]!=='"') break;
        n++;
      }
    } else if (c==='#') n=text.slice(i).match(/^#[\d\s.:/-]+(?:[ap]m)?#/i)?.[0].length ?? 1;
    if (c===')') depth--;
    out+=depth>0 || c==='"' || n>1 ? NUL.repeat(n) : text.slice(i,i+n);
    if (c==='(') depth++;
    if (depth<0) return null;
    i+=n;
  }
  return depth ? null : out;
}
function unwrap(text) {
  let t=text.trim();
  while (t[0]==='(') {
    const m=outer(t);
    if (!m || m[0]!=='(' || m.indexOf(')')!==t.length-1) break;
    t=t.slice(1,-1).trim();
  }
  return t;
}
// Anything that binds more loosely than arithmetic would change its meaning in
// a Case list.
const plain=text=>{
  const m=outer(text);
  return !!text.trim() && m!==null && !/[=<>,:]|(?<![\w.])(?:And|Or|Xor|Eqv|Imp|Not|Like|Is|To)(?!\w)/i.test(m);
};
// 'tmp = 1' → '1', 'tmp > 5' → 'Is > 5', 'tmp >= 1 And tmp <= 9' → '1 To 9'.
export function caseOf(text, tmp) {
  const t=unwrap(text), m=outer(t);
  if (m===null) return null;
  const parts=[], join=/ And /gi;
  for (let a=0,hit;;) {
    hit=join.exec(m);
    parts.push(unwrap(t.slice(a,hit ? hit.index : undefined)));
    if (!hit) break;
    a=join.lastIndex;
  }
  const tests=parts.map(p=>{
    if (!p.startsWith(tmp+' ')) return null;
    const r=p.slice(tmp.length+1).match(/^(=|<>|<=|>=|<|>) (.+)$/s);
    return r && plain(r[2]) ? [r[1],r[2]] : null;
  });
  if (tests.some(x=>!x)) return null;
  if (tests.length===1) return tests[0][0]==='=' ? tests[0][1] : 'Is '+tests[0].join(' ');
  if (tests.length===2 && tests[0][0]==='>=' && tests[1][0]==='<=') return tests[0][1]+' To '+tests[1][1];
  return null;
}

// Labels are places, and a line number belongs to the statement behind it.
// Both are folded into the next item unless a jump tells them apart.
function normalize(items) {
  const wanted=new Set();
  for (const it of items) {
    if (it.to!==undefined) wanted.add(it.to);
    for (const va of it.targets??[]) wanted.add(va);
    for (const k of ['body','after','exit']) if (it[k]!==undefined) wanted.add(it[k]);
  }
  const list=[], at=new Map();
  const place=va=>{ if (!at.has(va)) at.set(va,list.length); };
  for (let i=0;i<items.length;i++) {
    const it=items[i];
    place(it.va);
    if (it.op==='label') continue;
    if (it.op==='line') {
      let n=i+1, apart=false;
      for (;;n++) {
        const q=items[n];
        if (!q) break;
        if (q.va!==it.va && wanted.has(q.va)) apart=true;
        if (q.op!=='label') break;
      }
      const q=items[n];
      if (!q || q.op==='line' || apart) { list.push({op:'number',va:it.va,number:it.number,issues:it.issues}); continue; }
      while (++i<n) place(items[i].va);
      place(q.va);
      list.push({...q,number:it.number,issues:[...(it.issues??[]),...(q.issues??[])]});
      continue;
    }
    list.push(it);
  }
  return {list,at};
}

// `result` names the frame slot of the function result when it is printed as a
// slot; pass '' when the caller already prints it as the function name.
export function structure(items, {exitText='Exit Sub', result}={}) {
  const {list,at}=normalize(items);
  const count=list.length;
  const pos=va=>va===-1 ? undefined : at.get(va);

  // For and Next are the only blocks that cannot be written with GoTo, so they
  // are paired first and no other block may cut through a pair.
  const pair=new Map(), open=[], owner=new Int32Array(count+1).fill(-1);
  for (let i=0;i<count;i++) {
    const it=list[i];
    if ((it.op==='for' || it.op==='foreach') && open.length<deepest) open.push(i);
    if (it.op!=='next' && it.op!=='nexteach') continue;
    const op=it.op==='next'?'for':'foreach';
    // An address between two items starts the later one.
    const leads=(va,n)=>pos(va)===n || (pos(va)===undefined && va>list[n-1].va && (n===count || va<list[n].va));
    const fits=f=>list[f].op===op && leads(it.body,f+1) && list[f].exit===it.after && leads(it.after,i+1);
    const f=open.findLastIndex(fits);
    if (f<0) continue;
    pair.set(open[f],i); pair.set(i,open[f]);
    open.length=f;
  }
  for (let i=0,stack=[-1];i<=count;i++) {
    owner[i]=stack.at(-1);
    if (i===count || !pair.has(i)) continue;
    if (pair.get(i)>i) stack.push(i); else stack.pop();
  }
  const whole=(a,b)=>owner[a]===owner[b];

  const refs=Array.from({length:count+1},()=>[]), backs=new Map(), hard=new Set(), guards=new Map();
  for (let i=0;i<count;i++) {
    const it=list[i], jumps=it.op==='on' ? it.targets : it.to!==undefined && it.op!=='onerror' && it.op!=='resume' ? [it.to] : [];
    const extra=(it.op==='onerror' && it.mode==='goto') || (it.op==='resume' && it.mode==='label') ? [it.to] : [];
    for (const va of [...jumps,...extra]) {
      const p=pos(va);
      if (p===undefined) continue;
      refs[p].push(i);
      if (it.op!=='if' && it.op!=='goto') hard.add(p);
      else if (p<=i) (backs.get(p) ?? backs.set(p,[]).get(p)).push(i);
    }
    if (it.op==='if' && pos(it.to)===i+2 && list[i+1].op==='goto' && pos(list[i+1].to)>i+2) {
      const x=pos(list[i+1].to);
      (guards.get(x) ?? guards.set(x,[]).get(x)).push(i);
    }
  }
  const stops=i=>{
    const it=list[i];
    return ['goto','return','resume'].includes(it?.op) || (it?.op==='stmt' && /^(?:End|Exit (?:Sub|Function|Property))$/.test(it.text));
  };

  // Is the If at q an ElseIf of the one at p, with every arm leaving for x?
  function follows(p, q, x) {
    let e=p;
    while (e<q && list[e].op==='if') {
      const to=pos(list[e].to), g=list[to-1];
      if (!(to>e+1) || g.op!=='goto' || pos(g.to)!==x) return false;
      e=to;
    }
    return e===q;
  }

  // Does a loop around p end right before x? Then the jump is an Exit.
  const leaves=(p,x)=>pair.get(x-1)<p || (['goto','if'].includes(list[x-1].op) && pos(list[x-1].to)<=p);

  // A compiled loop is closed by its last jump back. An If inside it never
  // jumps past that jump: where one does, the jump back is a GoTo in a branch.
  const closes=new Map();
  function loopAt(i, end) {
    for (const k of (backs.get(i)??[]).toReversed()) {
      if (k>=end || !whole(i,k)) continue;
      const key=i*(count+1)+k;
      if (!closes.has(key)) {
        let fine=true;
        for (let p=i;p<=k && fine;p++) if (list[p].op==='if') {
          const to=pos(list[p].to);
          fine=!(to>k+1 || (to===k+1 && (p!==i || list[k].op==='if')));
        }
        closes.set(key,fine);
      }
      if (closes.get(key)) return k;
    }
    return -1;
  }

  // Select Case: a temporary receives the selector, then tests follow. A match
  // jumps to the body, and the last test of a Case jumps to the next one.
  const used=new Map();
  list.forEach((it,i)=>{
    for (const k of ['text','cond','not','from','limit','step','list','item','counter','index'])
      if (typeof it[k]==='string') for (const [w] of it[k].matchAll(word)) (used.get(w) ?? used.set(w,new Set()).get(w)).add(i);
  });
  const chains=new Map();
  function chainAt(i) {
    if (chains.has(i)) return chains.get(i);
    chains.set(i,null);
    const m=list[i]?.op==='stmt' && list[i].text.match(/^(var_[0-9A-F]+) = (.+)$/s);
    if (!m || new RegExp('\\b'+m[1]+'\\b').test(m[2])) return null;
    const tmp=m[1], links=[], tests=new Set();
    for (let p=i+1;p<count;) {
      const link={first:p,texts:[],tests:[]};
      let jumps=[], done=false;
      for (;list[p]?.op==='if' && !done;p++) {
        const it=list[p], to=pos(it.to);
        // A Case compares; a value that is tested by itself is an If.
        if (it.value || it.number!==undefined && (p!==link.first || !links.length)) break;
        const miss=it.only!=='cond' && caseOf(it.not,tmp), hit=it.only!=='not' && caseOf(it.cond,tmp);
        // Both texts may read as a test, so the target decides.
        if (hit && to>p+1 && pastTests(p+1,to,tmp)) {
          jumps.push(to); link.texts.push(hit);
        } else if (miss && to>p) { link.texts.push(miss); link.next=to; done=true; }
        else break;
        link.tests.push(p);
      }
      if (!done || jumps.some(to=>to!==p)) break;
      link.body=p;
      links.push(link);
      link.tests.forEach(t=>tests.add(t));
      p=link.next;
      if (p<link.body) return null;
    }
    if (!links.length) return null;
    for (const t of tests) if (refs[t].some(r=>!tests.has(r))) return null;
    // A variable converts what it gets, but no variable stands behind Select Case.
    const chain={tmp,expr:list[i].selector??m[2],links,tests};
    chains.set(i,chain);
    return chain;
  }
  function pastTests(p, to, tmp) {
    while (p<to && list[p].op==='if' && !list[p].value && (caseOf(list[p].cond,tmp) || caseOf(list[p].not,tmp))) p++;
    return p===to;
  }
  const tested=new Set(list.flatMap((_,i)=>[...chainAt(i)?.tests??[]]));
  // Dropping the temporary is right only when nothing else reads it.
  const free=new Map();
  function isTemporary(tmp) {
    if (free.has(tmp)) return free.get(tmp);
    let ok=true;
    if (!/^Exit Sub$/i.test(exitText)) {
      if (result!==undefined) ok=tmp!==result;
      else if (/^var_8[68]$/i.test(tmp)) ok=false;
      else if (/^var_(?:8C|90|94)$/i.test(tmp)) ok=used.has('var_88') || used.has('var_86');
    }
    if (ok) {
      const known=new Set();
      for (const i of used.get(tmp)) {
        const c=list[i].op==='stmt' && list[i].text.startsWith(tmp+' = ') && chainAt(i);
        if (c) { known.add(i); c.tests.forEach(t=>known.add(t)); }
      }
      ok=[...used.get(tmp)].every(i=>known.has(i));
    }
    free.set(tmp,ok);
    return ok;
  }
  function selectAt(i, end) {
    const chain=chainAt(i);
    if (!chain || !isTemporary(chain.tmp)) return null;
    const {links}=chain;
    const last=links.at(-1), ends=new Set();
    for (const l of links) {
      const g=list[l.next-1];
      if (l.next>l.body && g.op==='goto') ends.add(pos(g.to));
    }
    const choices=[...ends].filter(x=>x>=last.next && x<=end).sort((a,b)=>a-b);
    if (last.next<=end) choices.push(last.next);
    for (const x of choices) {
      const cases=[];
      for (const l of links) {
        const g=l.next-1;
        let shut=l.next>l.body && list[g].op==='goto' && pos(list[g].to)===x;
        // An empty Else at the end of the last Case looks the same.
        if (shut && l===last && x===l.next && refs[x].some(r=>r>=l.body && r<g)) shut=false;
        // Without a closing jump the body must never reach its end, or it
        // would run into the next Case instead of leaving.
        if (!shut && l.next!==x && (l.next===l.body || !stops(g) || refs[l.next].some(r=>r>=l.body && r<l.next))) break;
        const stop=shut ? g : l.next;
        if (!whole(i,l.body) || !whole(l.body,stop)) break;
        cases.push({link:l,end:stop,shut});
      }
      if (cases.length<links.length || !whole(i,x)) continue;
      const rest=last.next<x || (last.next===x && cases.at(-1).shut) ? last.next : -1;
      return {chain,cases,rest,end:x};
    }
    return null;
  }

  // The loops around a jump decide whether it is an Exit statement.
  function jump(i, to, loops) {
    if (to===-1) return {text:exitText};
    const p=pos(to);
    for (const kind of ['Do','For']) {
      const l=loops[kind];
      if (l && (p===undefined ? to===l.va : p===l.exit)) return {text:'Exit '+kind};
    }
    return {text:'GoTo '+labelOf(to),refs:[to]};
  }

  function parse(i, end, loops, depth=0) {
    const nodes=[], shallow=depth<deepest;
    const inside=(a,b,l=loops)=>parse(a,b,l,depth+1);
    while (i<end) {
      nodes.push({mark:i});
      const it=list[i], k=shallow ? loopAt(i,end) : -1;
      if (k>=0) {
        const inner={...loops,Do:{exit:k+1}}, back=list[k];
        const head=back.op==='goto' && k>i && it.op==='if' && pos(it.to)===k+1;
        const node={op:'do',i,k,head:'Do',tail:'Loop'};
        if (head) node.head+=(it.only ? it.only==='cond' : negated(it.not) && !negated(it.cond)) ? ' Until '+it.cond : ' While '+it.not;
        if (back.op==='if') node.tail+=(back.only ? back.only==='not' : negated(back.cond) && !negated(back.not)) ? ' Until '+back.not : ' While '+back.cond;
        node.top=head;
        node.body=[...inside(head ? i+1 : i,k,inner),...(k>i ? [{mark:k}] : [])];
        nodes.push(node);
        i=k+1; continue;
      }
      if (pair.get(i)>i) {
        const q=pair.get(i), e=list[q];
        const each=it.op==='foreach';
        nodes.push({op:'block',i,k:q,
          head:each ? `For Each ${it.item} In ${it.list}` : `For ${it.counter} = ${it.from} To ${it.limit}`+(it.step ? ' Step '+it.step : ''),
          tail:'Next '+(each ? e.item??it.item : e.counter??it.counter),
          body:[...inside(i+1,q,{...loops,For:{exit:q+1,va:it.exit}}),{mark:q}]});
        i=q+1; continue;
      }
      const sel=shallow && it.op==='stmt' && selectAt(i,end);
      if (sel) {
        nodes.push({op:'select',i,expr:sel.chain.expr,
          cases:sel.cases.map(c=>({link:c.link,shut:c.shut ? c.end : -1,
            body:[...inside(c.link.body,c.end),...(c.shut ? [{mark:c.end}] : [])]})),
          rest:sel.rest<0 ? null : inside(sel.rest,sel.end)});
        i=sel.end; continue;
      }
      if (it.op==='if') {
        const e=pos(it.to);
        if (shallow && e>i && e<=end && whole(i+1,e)) {
          const g=e-1, x=g>i && list[g].op==='goto' ? pos(list[g].to) : undefined;
          let shut=x>=e && x<=end && whole(e,x);
          if (shut && x===e && refs[x].some(r=>r>i && r<g)) shut=false;
          if (shut && g===i+1 && x>e) {
            // Separate tests that skip to one place are GoTos in the source, not
            // a pyramid of empty branches.
            const same=guards.get(x).filter(p=>!tested.has(p) && !leaves(p,x));
            if (hard.has(x) || same.some((p,n)=>n && !follows(same[n-1],p,x))) shut=false;
            else if (it.only!=='not' && same.length===1 && !refs[g].length && list[g].number===undefined && !list[g].issues?.length) {
              nodes.push({op:'if',i,cond:it.cond,then:inside(e,x),shut:-1,other:null});
              i=x; continue;
            }
          }
          const stop=shut ? g : e;
          if (it.only!=='cond') {
            nodes.push({op:'if',i,cond:it.not,then:[...inside(i+1,stop),...(shut ? [{mark:g}] : [])],
              shut:shut ? g : -1,other:shut ? inside(e,x) : null,at:e});
            i=shut ? x : e; continue;
          }
          // Two branches would have to change places. That stays a GoTo.
          if (!shut) { nodes.push({op:'if',i,cond:it.cond,then:[],shut:-1,other:inside(i+1,e),at:e});i=e;continue; }
        }
        const j=jump(i,it.to,loops);
        if (it.only==='not') nodes.push({op:'if',i,then:[],cond:it.not,shut:-1,other:[{op:'line',...j}],at:-1});
        else nodes.push({op:'line',i,...j,text:`If ${it.cond} Then ${j.text}`});
      }
      else if (it.op==='goto') {
        if (!(!depth && i===count-1 && it.to===-1)) nodes.push({op:'line',i,...jump(i,it.to,loops)});
        else if (it.number!==undefined) nodes.push({op:'line',i,text:''});
      }
      else nodes.push({op:'line',i,...simple(it)});
      i++;
    }
    return nodes;
  }
  function simple(it) {
    switch (it.op) {
      case 'stmt': return {text:it.text};
      case 'number': return {text:''};
      case 'gosub': return {text:'GoSub '+labelOf(it.to),refs:[it.to]};
      case 'return': return {text:'Return'};
      case 'on': return {text:`On ${it.index} ${it.gosub ? 'GoSub' : 'GoTo'} ${it.targets.map(labelOf).join(', ')}`,refs:it.targets};
      case 'onerror':
        if (it.mode==='next') return {text:'On Error Resume Next'};
        return it.mode==='goto' ? {text:'On Error GoTo '+labelOf(it.to),refs:[it.to]} : {text:'On Error GoTo 0'};
      case 'resume':
        if (it.mode==='next') return {text:'Resume Next'};
        return it.mode==='label' ? {text:'Resume '+labelOf(it.to),refs:[it.to]} : {text:'Resume'};
      case 'for': return {text:`' For ${it.counter} = ${it.from} To ${it.limit}${it.step ? ' Step '+it.step : ''} (its Next was not found)`,lost:true};
      case 'foreach': return {text:`' For Each ${it.item} In ${it.list} (its Next was not found)`,lost:true};
      case 'next': return {text:`' Next ${it.counter} (its For was not found)`,lost:true};
      case 'nexteach': return {text:`' Next ${it.item} (its For Each was not found)`,lost:true};
      default: return {text:`' ${it.op}`,lost:true};
    }
  }

  const out=[], asked=new Map();
  function emit(text, indent, i, extra={}) {
    const it=i===undefined ? undefined : list[i];
    const line={text:it?.number!==undefined ? (it.number+' '+text).trimEnd() : text,indent};
    if (it) line.va=it.va;
    const issues=[...(it?.issues??[]),...(extra.issues??[])];
    if (extra.lost) { line.kind='comment'; issues.push('untranslated-instruction'); }
    for (const va of extra.refs??[]) {
      const p=pos(va);
      if (p===undefined) issues.push('branch-target');
      else (asked.get(p) ?? asked.set(p,new Set()).get(p)).add(va);
    }
    if (issues.length) line.issues=[...new Set(issues)];
    out.push(line);
  }
  function print(nodes, d) {
    for (const n of nodes) {
      if (n.mark!==undefined) out.push(n);
      else if (n.op==='line') emit(n.text,d,n.i,n);
      else if (n.op==='do') {
        emit(n.head,d,n.top ? n.i : undefined);
        print(n.body,d+1);
        emit(n.tail,d,n.k);
      }
      else if (n.op==='block') { emit(n.head,d,n.i); print(n.body,d+1); emit(n.tail,d,n.k); }
      else if (n.op==='select') {
        emit('Select Case '+n.expr,d,n.i);
        for (const c of n.cases) {
          emit('Case '+c.link.texts.join(', '),d+1,c.link.first,{issues:c.link.tests.slice(1).flatMap(t=>list[t].issues??[])});
          print(c.body,d+2);
          if (c.shut>=0 && list[c.shut].number!==undefined) emit('',d+2,c.shut);
        }
        if (n.rest) { emit('Case Else',d+1); print(n.rest,d+2); }
        emit('End Select',d);
      }
      else {
        let q=n, first='If';
        for (;;) {
          emit(`${first} ${q.cond} Then`,d,q.i);
          print(q.then,d+1);
          if (!q.other) break;
          const next=q.other[1];
          if (q.shut>=0 && q.other.length===2 && next.op==='if' && refs[q.at].every(r=>r===q.i) && list[q.shut].number===undefined && !list[q.shut].issues?.length) {
            q=next; first='ElseIf'; continue;
          }
          emit('Else',d,q.shut);
          print(q.other,d+1);
          break;
        }
        emit('End If',d);
      }
    }
  }
  print(parse(0,count,{}),1);
  out.push({mark:count});

  const placed=new Set();
  return out.flatMap(l=>{
    if (l.mark===undefined) return [l];
    if (placed.has(l.mark) || !asked.has(l.mark)) return [];
    placed.add(l.mark);
    return [...asked.get(l.mark)].map(va=>({text:labelOf(va)+':',va,indent:0,kind:'label'}));
  });
}

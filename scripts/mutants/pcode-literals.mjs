// Single constants, tests of a Variant and the order of calls in P-Code.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/pcode-expr.mjs':[
    ["if (short) node.short=true;","",'pcode-literals'],
    ["for (let n=8;n<10 && Math.fround(+x)!==v;n++) x=String(+v.toPrecision(n));",";",'pcode-literals'],
    ["n.short ? n.x+'!' : n.x;","n.x;",'pcode-literals'],
    ["n.k==='lit' && n.short ? {...n,short:false} : n;","n;",'pcode-literals'],
    ["nullable(n.a) || nullable(n.b))","false)",'pcode-literals'],
    ["nullable(n.a) || nullable(n.b))","nullable(n.a))",'pcode-literals'],
  ],
  'lib/pcode-eval.mjs':[
    ["if ((t||how.type)==='Single') e=unmarked(e);","",'pcode-literals'],
    ["|| nullable(yes) ? exact : ''","&& false ? exact : ''",'pcode-literals'],
    ["exact=jumpWhenTrue?'cond':'not';","exact=jumpWhenTrue?'not':'cond';",'pcode-literals'],
    ["if ([...stack,...pending].some(e=>hasCall(e.n)) || fpu.some(hasCall)) flag('unproven-line');","",'pcode-literals'],
  ],
  'lib/pcode-structure.mjs':[
    ["(it.only ? it.only==='cond' : negated(it.not) && !negated(it.cond))","(negated(it.not) && !negated(it.cond))",'pcode-literals'],
    ["(back.only ? back.only==='not' : negated(back.cond) && !negated(back.not))","(negated(back.cond) && !negated(back.not))",'pcode-literals'],
    ["if (it.only!=='cond') {","if (true) {",'pcode-literals'],
  ],
};

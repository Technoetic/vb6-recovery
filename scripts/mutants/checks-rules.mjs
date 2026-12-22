// Checks of the second reading, marks and names that no test noticed before.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/native-check.mjs':[
    ["/^__vbaStr(?:Text)?Cmp$/.test(name)) result={three:own};","/^__vbaStrCmp$/.test(name)) result={three:own};",'native-compare'],
    ["(halves(e.v).includes(v.c|0)?1:0):-1;","1:-1;",'native-compare'],
    ["if (clash(straight,cross) || clash(cross,straight)) return 'bad';","if (clash(straight,cross)) return 'bad';",'native-compare'],
    ["if (left.length) left.pop();else spare.push(w);","if (left.length) left.shift();else spare.push(w);",'native-compare'],
  ],
  'lib/pcode-eval.mjs':[
    ["if ([...stack,...pending].some(e=>hasCall(e.n))","if (stack.some(e=>hasCall(e.n))",'pcode-marks'],
    ["if (e.w!==w && w!==0) {","if (e.w<w && w!==0) {",'pcode-marks'],
  ],
  'lib/pcode-expr.mjs':[
    ["doubt:narrower(calc,t)}","doubt:false}",'pcode-expression-text'],
    ["hex[1].length>4 ?","hex[1].length>=4 ?",'pcode-expression-text'],
  ],
  'lib/pcode.mjs':[
    ["const inherited=Math.max(0,s.img.i16(o.optInfoVA+0x2a)), links","const inherited=0, links",'pcode-declarations'],
    ["(/R8|Cy|FPR8/.test(m.mn)?8:","(/R8|FPR8/.test(m.mn)?8:",'pcode-eval-statements'],
  ],
  'lib/engine.mjs':[
    ["o.methodNames.map(n=>n==null ? n : decodeName(n,cp))","o.methodNames.map(n=>n)",'pcode-declarations'],
  ],
};

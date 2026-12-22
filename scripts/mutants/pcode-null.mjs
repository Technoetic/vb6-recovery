// Conditions of P-Code whose value can be Null.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/pcode-expr.mjs':[
    ["n.op!=='Is' && (!!n.any || n.t==='Variant' ||","(n.t==='Variant' ||",'pcode-null pcode-literals'],
    ["/^(?:cv|not|un|wrap|paren)$/.test(n.k) ? nullable(n.e) : typeOf(n)==='Variant';","/^(?:cv|wrap|paren)$/.test(n.k) ? nullable(n.e) : typeOf(n)==='Variant';",'pcode-null'],
  ],
  'lib/pcode-eval.mjs':[
    ["variant=/Var/.test(mn);","variant=false;",'pcode-null'],
    ["variant||=made==='CBoolVarNull';","",'pcode-null'],
    ["if (variant) want(under(n),'Variant',3);","",'pcode-null'],
    ["if (made==='CBoolVar') return {yes:cast('Boolean',n.k==='cv'?n.e:n),variant:false,turned};","",'pcode-null'],
    ["do i--; while (/^F?Free/.test(insns[i]?.mn||''));","i--;",'pcode-null'],
    ["n=n.e;turned=!turned;made=before(); }","n=n.e;made=before(); }",'pcode-null'],
    ["while (!variant && /^Not(?:I4|UI1)$/.test(made)","while (false && /^Not(?:I4|UI1)$/.test(made)",'pcode-null'],
    ["if (!variant && early(yes)) doubts.add('unproven-line');","",'pcode-null'],
    ["if (n.any) return inside;","if (n.any) return false;",'pcode-null'],
    ["if (n.t==='Variant') return true;","",'pcode-null'],
    ["if (n.k==='not') return early(n.e,true);","if (n.k==='not') return early(n.e,inside);",'pcode-null'],
    ["n=variant || n.implicit && isNumber(typeOf(n.e)) ? n.e : cast(n.to,n.e);","n=n.e;",'pcode-null'],
  ],
};

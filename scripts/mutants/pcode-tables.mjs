// Small wrong changes in the tables of names, in the way values and operations
// are written, in the records of a frame and in the reading of P-Code bytes:
// [exact text, replacement, test files].
export default {
  'lib/pcode-names.mjs':[
    ["rtcPackDate DateSerial i,i,i >","rtcPackDate TimeSerial i,i,i >",'pcode-name-tables'],
    ["rtcGetMinuteOfHour Minute v >","rtcGetMinuteOfHour Month v >",'pcode-name-tables'],
    ["rtcFileLength LOF i l","rtcFileLength Loc i l",'pcode-name-tables'],
    ["rtcDir Dir v?,l=0 s","rtcDir Dir v?,l=1 s",'pcode-name-tables'],
    ["__vbaVarEqv:'Eqv',__vbaVarImp:'Imp'","__vbaVarEqv:'Imp',__vbaVarImp:'Eqv'",'pcode-name-tables'],
    ["__vbaVarIdiv:'\\\\'","__vbaVarIdiv:'/'",'pcode-name-tables'],
    ["__vbaVarCmpLt:'<',__vbaVarCmpLe:'<='","__vbaVarCmpLt:'<=',__vbaVarCmpLe:'<'",'pcode-name-tables'],
    ["Before:Variant?,After:Variant?","After:Variant?,Before:Variant?",'pcode-name-tables'],
    ["property(0x24,'Source','String')","property(0x24,'Description','String')",'pcode-name-tables'],
    ["x(3,'Left','Single'),x(4,'Top','Single')","x(3,'Top','Single'),x(4,'Left','Single')",'pcode-name-tables'],
    ["x(5,'Width','Single'),x(6,'Height','Single')","x(5,'Height','Single'),x(6,'Width','Single')",'pcode-name-tables'],
    ["|OnError|","|",'pcode-name-tables'],
    ["if (sure) return null;","",'pcode-name-tables'],
  ],
  'lib/pcode-expr.mjs':[
    ["code===10?'vbLf':code===13?'vbCr'","code===10?'vbCr':code===13?'vbLf'",'pcode-expression-text'],
    ["'\\\\':10,Mod:9","'\\\\':9,Mod:9",'pcode-expression-text'],
    ["return least || 'Long';","return 'Long';",'pcode-expression-text'],
    ["n<10 && Math.fround(+x)!==v","n<9 && Math.fround(+x)!==v",'pcode-expression-text'],
    ["Math.abs(n.n)<32768;\n","Math.abs(n.n)<=32768;\n",'pcode-expression-text'],
    ["`${h%12||12}:","`${h%12}:",'pcode-expression-text'],
    ["if (typeOf(r)==='Date') r=cast('Double',r);","",'pcode-expression-text'],
    ["shown(b,p+1)","shown(b,p)",'pcode-expression-text'],
    ["wrap('Not '+shown(operand(n),6),5)","wrap('Not '+shown(operand(n),5),5)",'pcode-expression-text'],
    ["'>':'<=','<=':'>'","'>':'<','<=':'>'",'pcode-expression-text'],
    ["n.e.off>0 && ","",'pcode-expression-text'],
    ["n?.depth>1200","n?.depth>=1200",'pcode-expression-text'],
  ],
  'lib/pcode-frame.mjs':[
    ["6:'Currency',7:'Date'","6:'Date',7:'Currency'",'pcode-frame-records'],
    ["features&0x100?'String':features&0x800?'Variant'","features&0x100?'Variant':features&0x800?'String'",'pcode-frame-records'],
    ["dims>60","dims>59",'pcode-frame-records'],
    ["      }).reverse();","      });",'pcode-frame-records'],
    ["(w>2 || !this.strong.has(other))","!this.strong.has(other)",'pcode-frame-records'],
    ["if (weight>=1) this.strong.add(type);","this.strong.add(type);",'pcode-frame-records'],
  ],
  'lib/pcode-decode.mjs':[
    ["bytes.length-pos<4 && ","bytes.length-pos<5 && ",'pcode-decoding'],
    ["if (v<0xFFFE) furthest=","if (v<0xFFFF) furthest=",'pcode-decoding'],
    ["(v<0?'var_':'arg_')","(v<=0?'var_':'arg_')",'pcode-decoding'],
    ["if (end>bytes.length) {","if (end>=bytes.length) {",'pcode-decoding'],
    ["o.k==='F'?slotName(v)","o.k==='L'?slotName(v)",'pcode-decoding'],
  ],
};

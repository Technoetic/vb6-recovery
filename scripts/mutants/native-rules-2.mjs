// More changes of the second reading of native code, of the review copy and of
// the lines that get the name of an event.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/native-check.mjs':[
    ["{c:-v.c|0}","{c:v.c|0}",'native-check'],
    ["const cy=Math.round(v*10000);","const cy=Math.round(v*1000);",'native-check'],
    ["a.includes(-1) && a.includes(1) && !b.includes(1)","a.includes(-1) && a.includes(1)",'native-operations'],
    ["Xor|Eqv|Imp|Cat|Like)$)/.test(n)?3","Xor|Eqv|Imp|Like)$)/.test(n)?3",'native-reading'],
  ],
  'lib/review.mjs':[
    ["e(?:ax|bx|cx|dx|bp|sp|si|di)","e(?:ax|bx|cx|dx|bp|sp)",'evidence'],
    ["if (after<0 || body[at[0]].manual || body[after].va<next) {","if (after<0) {",'unwind'],
    ["body[at[0]].manual || ","",'unwind'],
    [" || body[after].va<next","",'unwind'],
    ["if (l.manual) aliases.clear();","",'evidence'],
    [" || /^(_?unknown|Method_|DispID_)/i.test(info.name)) continue;",") continue;",'evidence'],
  ],
  'lib/decompile.mjs':[
    ["l.printed=l.text;","",'handler-places'],
  ],
};

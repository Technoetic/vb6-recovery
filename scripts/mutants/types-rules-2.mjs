// Changes that would let a declaration, an event name or a type of a published
// interface go wrong without a word.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/pcode-calls.mjs':[
    ["classes.size===1 ? [...classes][0] : classes.size ? '' : fallback","classes.size ? [...classes][0] : fallback",'pcode-bindings'],
    ["byRef:scalar?stars>0:stars>1","byRef:stars>0",'pcode-bindings'],
  ],
  'lib/engine.mjs':[
    [".sort((a,b)=>b.length-a.length)[0];",".sort((a,b)=>a.length-b.length)[0];",'text-as-code'],
  ],
  'lib/prototypes.mjs':[
    ["|| !usable(name) || e.basis==='conflict') return;","|| !usable(name)) return;",'prototypes'],
    ["'WriteProperties','ReadProperties'","'ReadProperties','WriteProperties'",'code-pages'],
    ["else if (e.name.toUpperCase()!==name.toUpperCase()) Object.assign(e,{name:'',basis:'conflict'});","",'prototypes'],
    ["else if (coordinate.test(type) && !byRef) type='Single';","else if (coordinate.test(type) && !byRef) type='Long';",'code-pages'],
    ["if (f.name!==full && taken(s,f,full)) return false;","",'prototypes'],
    ["if (bytes!==f.argBytes) return;","",'prototypes'],
  ],
};

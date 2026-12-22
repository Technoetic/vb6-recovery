// One entry for both kinds of code. The P-Code reader belongs to this project.
// Native code goes through the bundled engine and is checked afterwards.
import {inspect} from './flow.mjs';
import {readPCode} from './pcode.mjs';
import {eventNames} from './prototypes.mjs';
import {cleanMembers,literalsOf} from './engine.mjs';
import {secondReading} from './native-check.mjs';
import {declareTemporaries} from './native-module.mjs';
import {nameRuntime} from './runtime-names.mjs';

export function decompile(ctx, f) {
  const {s}=ctx;
  if (s.pcode.has(f.va)) return readPCode(ctx,f);
  try {
    const doc=s.decompile(f.va), events=eventNames(s).get(f.obj);
    // The code holds only the number of the event; the class records hold its name.
    for (const l of doc.lines) if (l.text.startsWith('RaiseEvent Event_')) {
      l.printed=l.text;
      l.text=l.text.replace(/^(RaiseEvent )Event_(\d+)\b/,(all,head,n)=>events?.get(+n)?.name?head+events.get(+n).name:all);
    }
    const flow=inspect(s,f);
    secondReading(s,f,doc,flow);
    declareTemporaries(doc);
    const literals=literalsOf(s,flow);
    // A second printing is compared with the first, so the line keeps what the engine printed.
    for (const l of doc.lines) {
      const text=cleanMembers(s,literals,l.text,l.kind!=='decl');
      if (text!==l.text) { l.printed??=l.text;l.text=text; }
    }
    nameRuntime(s,f,flow,doc.lines);
    return {doc,flow};
  } finally { s.decompCache.delete(f.va); }
}

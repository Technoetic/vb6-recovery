// The Option statements of a module. The file does not record them; only the
// instructions that depend on them show what stood there.
//
// text and binary list the comparisons of one module that follow Option Compare
// (=, <>, <, <=, >, >=, Like and Select Case on text or a Variant), in any form
// that lets the caller find the line again. A call that names its compare mode
// belongs to neither.
export function compareOption({text=[],binary=[]}={}) {
  if (!text.length) return {line:'',flagged:[]};
  // One statement holds for the whole module, so both forms together do not come
  // from it. The default stays, and what differs from it needs a look.
  if (binary.length) return {line:"' Option Compare is not settled: the flagged comparisons ignore case, the others do not",flagged:[...text]};
  return {line:'Option Compare Text',flagged:[]};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {flags,levelOf,needsReview} from '../lib/flags.mjs';

// The level decides what --strict refuses and what counts as flagged. A change
// of one is a change of the product, so it has to be written here as well.
const names={
  3:`decompile-failed decode-warning untranslated-instruction unknown-argument unresolved-expression register branch-target
    lost-branch duplicate-label encoding-loss`,
  2:`missing-line-number dispatch error-handler empty-body engine-helper unmapped-range owner-guess missing-owner duplicate-name
    generated-event inferred-member transaction-review transaction-offset embedded-control recovered-edit incomplete-declaration
    unproven-line`,
  1:'inferred-declaration cleanup-range',
};
const levels=Object.fromEntries(Object.entries(names).flatMap(([level,list])=>list.split(/\s+/).map(name=>[name,+level])));

test('every flag has the level of this table and none is left out',()=>{
  assert.deepEqual(Object.fromEntries(Object.entries(flags).map(([name,f])=>[name,f.level])),levels);
  for (const [name,level] of Object.entries(levels)) {
    assert.equal(levelOf(name),level,name);
    assert.equal(needsReview([name]),level>1,name);
  }
});

test('both format documents list the same flags with the same levels and meanings',()=>{
  for (const [file,language] of [['format.md','ko'],['english-format.md','en']]) {
    const text=fs.readFileSync(new URL('../docs/'+file,import.meta.url),'utf8').replaceAll('\r\n','\n');
    const [,list]=text.match(/<!-- flags:start -->([\s\S]*?)<!-- flags:end -->/);
    const rows=[...list.matchAll(/^\| (\d) \| `([\w-]+)` \| (.+) \|$/gm)].map(([,level,name,meaning])=>[name,+level,meaning]);
    assert.equal(new Set(rows.map(([name])=>name)).size,rows.length,file);
    assert.deepEqual(Object.fromEntries(rows.map(([name,level])=>[name,level])),levels,file);
    for (const [name,,meaning] of rows) assert.equal(meaning,flags[name][language],file+': '+name);
  }
});

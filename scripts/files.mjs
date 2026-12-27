// No globs. Release archives never walk the developer's working directory.
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { root, safePart } from '../lib/files.mjs';

export const paths=[
  '.agents/plugins/marketplace.json',
  '.claude-plugin/marketplace.json','.claude-plugin/plugin.json','.codex-plugin/plugin.json',
  'assets/icon.png','assets/icon.svg','plugin.json','package.json','Recover.cmd','bin/vb6-recovery.mjs',
  'skills/vb6-recovery/SKILL.md','skills/vb6-recovery/agents/openai.yaml',
  'README.md','THIRD_PARTY.md','LICENSE',
  ...['recovery-28','format','english','english-filters','english-format'].map(n=>'docs/'+n+'.md'),
  ...[
    'accuracy.svg','accuracy-en.svg','accuracy-v02.svg','accuracy-v02-dark.svg',
    'architecture-layers.svg','architecture-layers-dark.svg',
    'badge-deps.svg','badge-license.svg','badge-node.svg','badge-release.svg',
    'example-recovery.svg','example-recovery-dark.svg',
    'hero.svg','report-index.png','report-index-en.png',
    'review-filters.svg','review-filters-en.svg','review-filters-v2.svg','review-filters-v2-dark.svg',
  ].map(n=>'docs/art/'+n),
  ...['alternatives','arguments','decompile','engine','example','files','flags','flow','frames','gaps','inventory','native-check','native-flow','native-module','options','pcode','pcode-calls','pcode-decode','pcode-eval','pcode-expr','pcode-frame','pcode-names','pcode-structure','prototypes','recover','report','review','rounds','runtime-names','unwind','verify','worker'].map(n=>'lib/'+n+'.mjs'),
  'vendor/engine.json','vendor/pcode-opcodes.json','vendor/vblens.cjs',
  ...['VBLens','fflate','iconv-lite','safer-buffer','visualbasic-Apache-2.0','visualbasic-NOTICE'].map(n=>'vendor/licenses/'+n+'.txt'),
].sort();
export function distribution() {
  const all=new Map();
  for (const file of paths) {
    let current=root;
    for (const part of file.split('/')) {
      assert.ok(safePart(part));
      current=path.join(current,part);
      assert.ok(!fs.lstatSync(current).isSymbolicLink(),file);
    }
    assert.ok(fs.lstatSync(current).isFile() && !all.has(file));
    const data=fs.readFileSync(current);
    if (file.endsWith('.png')) {
      assert.equal(data.readUInt32BE(0),0x89504e47,file);
      assert.ok(data.length<=256*1024,file);
      all.set(file,data);
      continue;
    }
    assert.ok(data.length && !data.includes(0),file);
    const text=new TextDecoder('utf-8',{fatal:true}).decode(data).replace(/\r\n/g,'\n');
    assert.ok(!text.includes('\r'),file);
    all.set(file,Buffer.from(file.endsWith('.cmd')?text.replace(/\n/g,'\r\n'):text));
  }
  return all;
}
export const windows={
  version:'v24.24.0',
  file:'node-v24.24.0-win-x64.zip',
  digest:'97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',
  files:{
    'node.exe':'48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
    'LICENSE':'64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6',
  },
};

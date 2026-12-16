// Maintainer tool. Normal recovery neither imports esbuild nor uses Git.
import { build } from 'esbuild';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const pinned = '24d9dd897fc58c615433c5afc0192d5f214676fb';
const upstream = 'https://github.com/SoWhatNaniv/VBLens.git';
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
if (args.length && (args.length !== 2 || args[0] !== '--source')) {
  throw new Error('Usage: node scripts/build-engine.mjs [--check] [--source LOCAL_GIT_CHECKOUT]');
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb6-build-'));
const out = path.join(root, 'vendor');
const put = (name, content) => {
  const file = path.join(out, name);
  if (check) {
    if (!fs.readFileSync(file).equals(Buffer.from(content))) throw new Error('Out of date: ' + name);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
};
const repo = args.length ? path.resolve(args[1]) : path.join(tmp, 'upstream');
const git = (...params) => execFileSync('git', ['-C', repo, ...params], { windowsHide: true });
const hash = data => createHash('sha256').update(data).digest('hex');
try {
  if (!args.length) {
    fs.mkdirSync(repo);
    git('init', '--quiet');
    git('fetch', '--quiet', '--no-tags', '--depth=1', upstream, pinned);
  }
  const base = pinned + ':';
  if (git('rev-parse', pinned + '^{commit}').toString().trim() !== pinned) throw new Error('Wrong revision');
  const sources = git('ls-tree', '-r', '--name-only', pinned, '--', 'src/core').toString().trim().split('\n');
  for (const rel of sources) {
    if (!/^src\/core\/[a-z0-9_/-]+\.(ts|json)$/i.test(rel)) throw new Error('Unexpected upstream path');
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), git('show', base + rel));
  }
  put('licenses/VBLens.txt', git('show', base + 'LICENSE'));
  put('licenses/visualbasic-Apache-2.0.txt', git('show', base + 'third_party/visualbasic-crate-LICENSE.txt'));
  // Add a per-call ANSI decoder hook. The default path remains unchanged.
  // Keep the workstation's TypeScript tree untouched.
  const formFile=path.join(tmp,'src/core/vb/forms.ts');
  const change=(text,old,next)=>{
    if (text.split(old).length!==2) throw new Error('Unexpected VBLens form parser');
    return text.replace(old,()=>next);
  };
  let forms=fs.readFileSync(formFile,'utf8');
  forms=change(forms,'codepage?: string): ParsedForm','codepage?: string, alternate?: (bytes: Uint8Array, cp: string) => string): ParsedForm');
  const anchor="try { dec = new TextDecoder(cp); } catch { dec = new TextDecoder('windows-1252'); }";
  forms=change(forms,anchor,anchor+"\n  if (alternate) dec = {decode: (b: Uint8Array) => alternate(b, cp)} as TextDecoder;");
  forms=change(forms,'cp: string) => string): ParsedForm','cp: string) => string, retry = 0): ParsedForm');
  forms=change(forms,'if (b[i + 2 + k] !== nm.charCodeAt(k))',
    'if (b[i + k + 2] !== nm.charCodeAt(k) && (!(retry & 1) || String.fromCharCode(b[i+k+2]).toUpperCase() !== nm[k].toUpperCase()))');
  forms=change(forms,'decodeProps(r, c, end);','decodeProps(r, c, end, retry);');
  forms=change(forms,'function decodeProps(r: Reader, c: FormControl, end: number) {',
    'function decodeProps(r: Reader, c: FormControl, end: number, retry: number) {');
  forms=change(forms,'const v = INT16_PROPS.has(name) ? r.i16() : r.u8();',
    'const v = INT16_PROPS.has(name) && !((retry & 2) && tname === "CheckBox" && name === "Value") ? r.i16() : r.u8();');
  forms=change(forms,'const s = r.str();',[
    'let text: string | undefined;',
    'if ((retry & 4) && name === "Tag" && (tname === "Label" || tname === "TextBox")) {',
    '  const n = r.b[r.p] | r.b[r.p + 1] << 8, next = r.p+2+n*2;',
    '  if (n > 0 && n <= 2048 && next < end && dispids[String(65536 + r.b[next])]) {',
    '    const guess = new TextDecoder("utf-16le").decode(r.b.subarray(r.p + 2, next));',
    '    if (/^[\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7a3]+$/u.test(guess)) {text = guess; r.p = next;}',
    '  }',
    '}',
    'const s = text ?? r.str();'
  ].join('\n'));
  fs.writeFileSync(formFile,forms);
  const packages = {};
  for (const lib of ['fflate', 'iconv-lite', 'safer-buffer']) {
    const src = path.join(root, 'node_modules', lib);
    const dest = path.join(tmp, 'node_modules', lib);
    fs.cpSync(src, dest, { recursive: true });
    packages[lib] = JSON.parse(fs.readFileSync(path.join(src, 'package.json'))).version;
    put('licenses/' + lib + '.txt', fs.readFileSync(path.join(src, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n'));
  }
  const input = [
    "export { Session } from './src/core/session';",
    "export { Image } from './src/core/pe/pe';",
    "export { findVBHeader } from './src/core/vb/structures';",
    "export { parseForm } from './src/core/vb/forms';",
    "export { loadTypeLibFromFile, controlClassesFromTypeLib } from './src/core/typelib/msft';",
    "export { NativeDecompiler } from './src/core/decompiler/native';",
    "export { classByName, lookupMember } from './src/core/data/vbclasses';",
    "export { decode } from './src/core/x86/decoder';",
    "export { disassembleFunction } from './src/core/analysis/analysis';",
    "export { zipSync, unzipSync, Zip, ZipPassThrough, ZipDeflate } from 'fflate';",
    "export { default as codec } from 'iconv-lite';",
  ].join('\n');
  const result = await build({
    absWorkingDir: tmp, stdin: { contents: input, resolveDir: tmp, sourcefile: 'core-entry.js' },
    format: 'cjs', bundle: true, platform: 'node', target: 'node22', charset: 'utf8',
    legalComments: 'inline', write: false, metafile: true,
    banner: { js: '// Generated from VBLens v1.1.0. See THIRD_PARTY.md and vendor/licenses/.' },
  });
  for (const source of Object.keys(result.metafile.inputs)) {
    if (!source.startsWith('src/core/') && !source.startsWith('node_modules/') && source !== 'core-entry.js') {
      throw new Error('Outside build sandbox: ' + source);
    }
  }
  const bytes = result.outputFiles[0].contents;
  put('vblens.cjs', bytes);
  put('engine.json', JSON.stringify({
    upstream, tag: 'v1.1.0', commit: pinned, packages, sha256: hash(bytes),
  }, null, 2) + '\n');
  console.log((check ? 'Verified ' : 'Built ') + hash(bytes));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

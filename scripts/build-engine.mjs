// Maintainer tool. Normal recovery neither imports esbuild nor uses Git.
//
// Two pinned sources go in: the VBLens core and the opcode table of the
// "visualbasic" crate. scripts/engine-patches/*.patch holds every change this
// project makes to the core. The result is vendor/, byte for byte.
import { build } from 'esbuild';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const core = {
  url: 'https://github.com/SoWhatNaniv/VBLens.git', tag: 'v1.1.0',
  commit: '24d9dd897fc58c615433c5afc0192d5f214676fb',
};
const opcodes = {
  url: 'https://github.com/ATRAPSLLC/visualbasic-rs.git', tag: 'v0.7.1',
  commit: '8e93622c42f5550309523024a30821b016c6f9d2',
};
const usage = 'Usage: node scripts/build-engine.mjs [--check] [--source VBLENS_GIT_CHECKOUT] [--opcodes VISUALBASIC_RS_GIT_CHECKOUT]';
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
const local = {};
while (args.length) {
  const [flag, value] = args.splice(0, 2);
  if (!['--source', '--opcodes'].includes(flag) || !value || local[flag]) throw new Error(usage);
  local[flag] = path.resolve(value);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb6-build-'));
const out = path.join(root, 'vendor');
const hash = data => createHash('sha256').update(data).digest('hex');
const put = (name, content) => {
  const file = path.join(out, name);
  if (check) {
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(content))) throw new Error('Out of date: ' + name);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
};
const run = (cwd, ...params) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', ...params],
  { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });

// Fetch one commit without its blobs. Files are read one at a time, so the
// sample programs in the opcode repository never reach this machine.
function source(entry, given, name) {
  const repo = given || path.join(tmp, name);
  if (!given) {
    fs.mkdirSync(repo);
    run(repo, 'init', '--quiet');
    run(repo, 'remote', 'add', 'origin', entry.url);
    run(repo, 'fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', entry.commit);
  }
  if (run(repo, 'rev-parse', entry.commit + '^{commit}').toString().trim() !== entry.commit) throw new Error('Wrong revision of ' + name);
  return {
    list: dir => run(repo, 'ls-tree', '-r', '--name-only', entry.commit, '--', dir).toString().trim().split('\n'),
    show: file => run(repo, 'show', entry.commit + ':' + file),
  };
}

function csvRows(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  return rows.filter(r => r.length > 1);
}

// The reader needs lengths, operands and stack effects. Handler addresses and
// the long notes stay in the source repository.
const kept = ['size', 'mnemonic', 'operand_format', 'pops', 'pushes', 'fpu_pops', 'fpu_push', 'stack', 'popped', 'object', 'movement', 'category'];
function opcodeTable(csv) {
  const [header, ...rows] = csvRows(csv.split('\n').filter(l => !l.startsWith('#')).join('\n'));
  const at = Object.fromEntries(header.map((name, i) => [name, i]));
  const tables = Array.from({ length: 6 }, () => Array(256).fill(null));
  for (const r of rows) {
    const table = Number(r[at.table]), op = Number(r[at.opcode]);
    if (!tables[table] || !(op >= 0 && op < 256)) throw new Error('Unexpected opcode row');
    if (r[at.mnemonic] === 'InvalidExcode' || r[at.size] === '0') continue;
    tables[table][op] = kept.map(name => {
      const v = r[at[name]];
      return /^(?:size|pops|pushes|fpu_pops)$/.test(name) ? Number(v) : name === 'fpu_push' && v !== 'c' ? Number(v) : v;
    });
  }
  return tables;
}

try {
  const vblens = source(core, local['--source'], 'vblens');
  const crate = source(opcodes, local['--opcodes'], 'visualbasic');
  for (const rel of vblens.list('src/core')) {
    if (!/^src\/core\/[a-z0-9_/-]+\.(ts|json)$/i.test(rel)) throw new Error('Unexpected upstream path');
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), vblens.show(rel));
  }
  put('licenses/VBLens.txt', vblens.show('LICENSE'));
  const text = file => crate.show(file).toString('utf8').replace(/\r\n/g, '\n');
  put('licenses/visualbasic-Apache-2.0.txt', text('LICENSE'));
  put('licenses/visualbasic-NOTICE.txt', text('NOTICE'));

  const tables = opcodeTable(text('data/opcodes.csv'));
  const table = '{\n' + Object.entries({ source: 'visualbasic ' + opcodes.tag, commit: opcodes.commit, columns: kept })
    .map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v) + ',\n').join('') + '"tables": [\n' +
    tables.map(rows => '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]').join(',\n') + '\n]\n}\n';
  put('pcode-opcodes.json', table);
  // VBLens ships an older copy of the same table. Correct the lengths it uses
  // to walk the code, or every instruction after a wrong one is misread.
  const tableFile = path.join(tmp, 'src/core/data/pcode-opcodes.json');
  const old = JSON.parse(fs.readFileSync(tableFile, 'utf8'));
  const corrected = [];
  old.forEach((rows, t) => rows.forEach((row, op) => {
    const next = tables[t][op];
    if (!next || next[0] === row[0]) return;
    if (row[1] !== next[1]) throw new Error('Opcode names differ');
    corrected.push(row[1]);
    row[0] = next[0];
    row[2] = next[2].replace(/%[NDLF]/g, '').trim();
  }));
  if (corrected.length !== 14) throw new Error('Expected 14 corrected lengths, found ' + corrected.length);
  fs.writeFileSync(tableFile, JSON.stringify(old));

  const patchDir = path.join(root, 'scripts', 'engine-patches');
  const patches = fs.readdirSync(patchDir).filter(f => /^\d\d-[a-z0-9-]+\.patch$/.test(f)).sort();
  for (const name of patches) run(tmp, 'apply', '--whitespace=nowarn', path.join(patchDir, name));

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
    "export { NativeDecompiler, HOSTED } from './src/core/decompiler/native';",
    "export { classByName, lookupMember, INTERFACES_BY_NAME, INTERFACES_BY_GUID, VB_CLASSES_BY_NAME, VB_CLASSES_BY_EVENT_GUID, VB_CLASSES_BY_CLSID } from './src/core/data/vbclasses';",
    "export { decode } from './src/core/x86/decoder';",
    "export { disassembleFunction, probeString, symbolName } from './src/core/analysis/analysis';",
    "export { runtimeOrdinalName } from './src/core/analysis/runtime';",
    "export { vbRuntimeName } from './src/core/decompiler/runtime';",
    "export { zipSync, unzipSync, Zip, ZipPassThrough, ZipDeflate } from 'fflate';",
    "export { default as codec } from 'iconv-lite';",
  ].join('\n');
  const result = await build({
    absWorkingDir: tmp, stdin: { contents: input, resolveDir: tmp, sourcefile: 'core-entry.js' },
    format: 'cjs', bundle: true, platform: 'node', target: 'node22', charset: 'utf8',
    legalComments: 'inline', write: false, metafile: true,
    banner: { js: '// Generated from VBLens v1.1.0. See THIRD_PARTY.md and vendor/licenses/.' },
  });
  for (const file of Object.keys(result.metafile.inputs)) {
    if (!file.startsWith('src/core/') && !file.startsWith('node_modules/') && file !== 'core-entry.js') {
      throw new Error('Outside build sandbox: ' + file);
    }
  }
  const bytes = result.outputFiles[0].contents;
  put('vblens.cjs', bytes);
  put('engine.json', JSON.stringify({
    upstream: core.url, tag: core.tag, commit: core.commit,
    patches: Object.fromEntries(patches.map(name => [name, hash(fs.readFileSync(path.join(patchDir, name), 'utf8').replace(/\r\n/g, '\n'))])),
    opcodes: { upstream: opcodes.url, tag: opcodes.tag, commit: opcodes.commit, sha256: hash(table), corrected },
    packages, sha256: hash(bytes),
  }, null, 2) + '\n');
  console.log((check ? 'Verified ' : 'Built ') + hash(bytes));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}

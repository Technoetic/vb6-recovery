import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(fs.readFileSync(path.join(root,'package.json'), 'utf8')).version;
export const hash = data => createHash('sha256').update(data).digest('hex');
export const addr = n => Number.isInteger(n) ? '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0') : '';
export const oneLine = s => String(s ?? '').replace(/[\x00-\x1f\x7f\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ');
export const quote = s => oneLine(s).replace(/"/g, '""');
export const json = obj => JSON.stringify(obj, null, 2) + '\n';
export const pretty = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export class Problem extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export function need(condition, code, message) {
  if (!condition) throw new Problem(code, message);
}
const device = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/i;
export function safePart(name) {
  return typeof name === 'string' && name !== '' && !/[\x00-\x1f\x7f/\\:*?"<>|]/.test(name)
    && !/[ .]$/.test(name) && !device.test(name) && Buffer.byteLength(name) <= 238;
}
export function localPath(name) {
  need(typeof name === 'string' && name.length && !/^[\\/]{2}/.test(name) && !name.includes('\0'),
    'PATH','Use a local file or directory.');
  const out = path.resolve(name);
  const tail = out.slice(path.parse(out).root.length);
  need(!/^[\\/]{2}/.test(out) && (process.platform !== 'win32' || tail.split(path.sep).every(safePart)),
    'PATH','Use a local path without device names or alternate streams.');
  return out;
}
export function readLimited(file, max = 256 * 1024 * 1024) {
  const p = localPath(file);
  const st = fs.lstatSync(p);
  need(st.isFile() && st.size > 0 && st.size <= max, 'INPUT', 'Expected a non-empty regular file within the size limit.');
  const fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const actual = fs.fstatSync(fd);
    need(actual.isFile() && actual.size === st.size && actual.ino === st.ino, 'INPUT', 'Input changed while opening.');
    const b = Buffer.allocUnsafe(st.size);
    let n = 0;
    while (n < st.size) {
      const got = fs.readSync(fd, b, n, st.size - n, n);
      need(got, 'INPUT','Input changed during read.');
      n += got;
    }
    const end = fs.fstatSync(fd);
    need(end.size === actual.size && end.mtimeMs === actual.mtimeMs, 'INPUT','Input changed during read.');
    return b;
  } finally { fs.closeSync(fd); }
}
export function checkEngine() {
  const entry = JSON.parse(fs.readFileSync(path.join(root,'vendor','engine.json'), 'utf8'));
  need(entry.sha256 === hash(fs.readFileSync(path.join(root,'vendor','vblens.cjs'))), 'ENGINE','Engine hash mismatch. Reinstall the release.');
  return entry;
}
export function names() {
  const seen = new Set();
  return (name, fallback) => {
    const clean = oneLine(name).normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, '_');
    let base = [...clean].slice(0, 46).join('') || fallback;
    if (device.test(base) || /^\d/.test(base) || /^resources$/i.test(base)) base = '_' + base;
    let value = base, n = 1;
    while (seen.has(value.toUpperCase())) value = base + '_' + (++n);
    seen.add(value.toUpperCase());
    return value;
  };
}
export function csvCell(x) {
  let s = x == null ? '' : String(x);
  if (typeof x !== 'number' && /^[\s\u0000-\u001f\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]/u.test(s)) s = "'" + s;
  s = oneLine(s);
  return /[",]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
}
export class Output {
  constructor(dir) {
    this.dir = dir;
    this.tables = new Map();
    this.dirs = new Set();
    this.total = 0;
  }
  resolve(rel) {
    need(rel.split('/').every(safePart), 'OUTPUT','Invalid generated file name.');
    const file = path.join(this.dir, rel);
    const folder = path.dirname(file);
    if (!this.dirs.has(folder)) {
      fs.mkdirSync(folder, {recursive:true, mode:0o700});
      this.dirs.add(folder);
    }
    return file;
  }
  budget(data) {
    this.total += Buffer.byteLength(data);
    need(this.total <= 1024 ** 3, 'LIMIT','Output exceeds the 1 GiB recovery limit.');
  }
  put(rel, bytes) {
    this.budget(bytes);
    fs.writeFileSync(this.resolve(rel), bytes, {mode:0o600, flag:'wx'});
  }
  table(name, fields) {
    need(!this.tables.has(name), 'OUTPUT','Duplicate table.');
    const fd = fs.openSync(this.resolve('evidence/' + name + '.csv'), 'wx', 0o600);
    let buf = '\ufeff' + fields.join(',') + '\r\n';
    const flush = () => {
      if (buf) { this.budget(buf); fs.writeFileSync(fd, buf); buf = ''; }
    };
    const state = {rows:0, close:()=>{try { flush(); } finally { fs.closeSync(fd); }}};
    this.tables.set(name,state);
    return (...row) => {
      need(row.length === fields.length, 'OUTPUT','Column count mismatch in ' + name);
      buf += row.map(csvCell).join(',') + '\r\n';
      state.rows++;
      if (buf.length >= 65536) flush();
    };
  }
  finish() {
    let failure;
    for (const t of this.tables.values()) try {t.close();} catch (e) {failure ??= e;}
    if (failure) throw failure;
    return Object.fromEntries([...this.tables].map(([name,t])=>[name,t.rows]));
  }
}
export function filesIn(dir) {
  const files = [];
  let entries = 0;
  function scan(at, parts) {
    need(parts.length < 10, 'VERIFY','Directory tree too deep.');
    for (const ent of fs.readdirSync(at,{withFileTypes:true})) {
      need(++entries <= 60000 && safePart(ent.name) && !ent.isSymbolicLink(), 'VERIFY','Unexpected file, link or name.');
      const name = [...parts, ent.name];
      if (ent.isDirectory()) scan(path.join(at,ent.name), name);
      else {
        need(ent.isFile(), 'VERIFY','Unexpected special file.');
        files.push(name.join('/'));
      }
    }
  }
  need(fs.lstatSync(dir).isDirectory(), 'VERIFY','Expected a local recovery directory.');
  scan(dir,[]);
  return files.sort();
}
export function begin(destination) {
  const target = localPath(destination);
  const parent = path.dirname(target);
  need(target !== parent && safePart(path.basename(target)), 'OUTPUT','Invalid output directory.');
  fs.mkdirSync(parent, {recursive:true, mode:0o700});
  let exists = true;
  try {fs.lstatSync(target);} catch(e) { if (e.code !== 'ENOENT') throw e; exists = false; }
  need(!exists,'EXISTS','Destination already exists. Choose a new directory with --out.');
  const stage = fs.mkdtempSync(path.join(parent,'.vb6-'));
  const stageStat = fs.lstatSync(stage);
  return {
    stage, target,
    publish() {
      // Reserve the exact name without replacing even an empty user directory.
      fs.mkdirSync(target,{mode:0o700});
      const list = fs.readdirSync(stage).sort((a,b)=>Number(a==='SHA256SUMS')-Number(b==='SHA256SUMS'));
      for (const file of list) fs.renameSync(path.join(stage,file),path.join(target,file));
      fs.rmdirSync(stage);
    },
    cleanup() {
      if (!fs.existsSync(stage)) return;
      const st = fs.lstatSync(stage);
      if (st.isDirectory() && st.ino === stageStat.ino && st.dev === stageStat.dev && path.dirname(stage) === parent) {
        fs.rmSync(stage,{recursive:true,force:true,maxRetries:3});
      }
    },
  };
}

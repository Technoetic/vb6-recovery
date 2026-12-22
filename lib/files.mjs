import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(fs.readFileSync(path.join(root,'package.json'), 'utf8')).version;
export const hash = data => createHash('sha256').update(data).digest('hex');
export const addr = n => Number.isInteger(n) ? '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0') : '';
// Half a surrogate pair cannot be written as UTF-8, so U+FFFD takes its place here
// and not only in the file.
export const oneLine = s => String(s ?? '').toWellFormed().replace(/[\x00-\x1f\x7f\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ');
export const quote = s => oneLine(s).replace(/"/g, '""');
export const json = obj => JSON.stringify(obj, null, 2) + '\n';
export const pretty = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export class Problem extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fileErrors = {
  ENOENT:'File or folder not found.',
  ENOTDIR:'A part of the path is not a folder.',
  EACCES:'Access was denied by the system.',
  EPERM:'Access was denied, or another program is using the file.',
  EBUSY:'Another program is using the file.',
  EEXIST:'The name is already in use.',
  ENOSPC:'The disk is full.',
  ENAMETOOLONG:'The path is too long for the system.',
  EMFILE:'Too many open files.',
};
export const fileProblem = err => typeof err?.code === 'string' && Object.hasOwn(fileErrors,err.code)
  ? new Problem(err.code, fileErrors[err.code]) : null;
// The exception name and our own file:line. The message may quote the input and
// other frames may show private folders, so neither is repeated.
export function fault(err) {
  const name = /^[A-Za-z]\w{0,40}$/.test(err?.name ?? '') ? err.name : 'Error';
  const message = String(err?.message ?? '');
  const stack = String(err?.stack ?? '');
  const from = message ? stack.indexOf(message) + message.length : 0;
  const base = root.replaceAll('\\','/').toLowerCase();
  const frames = [];
  for (const row of stack.slice(from).split('\n')) {
    const hit = /^\s*at (?:.*? \()?((?:file:\/\/|[A-Za-z]:[\\/]|\/).*?):(\d+):\d+\)?$/.exec(row);
    if (!hit) continue;
    let file = hit[1];
    try { if (file.startsWith('file:')) file = fileURLToPath(file); } catch { continue; }
    file = file.replaceAll('\\','/');
    if (!file.toLowerCase().startsWith(base)) continue;
    const own = /^(?:lib|bin|vendor)\/[\w-]+\.[mc]js$/.exec(file.slice(base.length));
    if (own) frames.push(own[0] + ':' + hit[2]);
  }
  const caller = frames[0]?.startsWith('vendor/') && frames.find(f=>!f.startsWith('vendor/'));
  return name + (frames.length ? ' at ' + frames[0] + (caller ? ', called from ' + caller : '') : '');
}
export function need(condition, code, message) {
  if (!condition) throw new Problem(code, message);
}
const device = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/i;
const nameLimit = 238;
export const suffix = '.recovered';
export function safePart(name) {
  return typeof name === 'string' && name !== '' && !/[\x00-\x1f\x7f/\\:*?"<>|]/.test(name)
    && !/[ .]$/.test(name) && !device.test(name) && Buffer.byteLength(name) <= nameLimit;
}
function shortEnough(name, code) {
  const n = Buffer.byteLength(name);
  need(n <= nameLimit, code, 'A name in the path is too long: ' + n + ' bytes in UTF-8, limit ' + nameLimit
    + '. The default output name adds ' + suffix.length + " bytes ('" + suffix + "'). Rename the file or give a shorter name with --out.");
}
export function localPath(name) {
  const remote = 'Network and device paths are not supported. Copy the file to a folder on this computer first, then use that copy.';
  need(typeof name === 'string' && name.length && !name.includes('\0'), 'PATH','Use a local file or directory.');
  need(!/^[\\/]{2}/.test(name), 'PATH', remote);
  const out = path.resolve(name);
  need(!/^[\\/]{2}/.test(out), 'PATH', remote);
  if (process.platform === 'win32') {
    const parts = out.slice(path.parse(out).root.length).split(path.sep).filter(Boolean);
    for (const part of parts) shortEnough(part,'PATH');
    need(parts.every(safePart), 'PATH','Use a local path without device names or alternate streams.');
  }
  return out;
}
// Explorer starts a script as cmd.exe /c ""<script>" <file> <file>" and quotes
// only the paths that contain a space. Returns the paths after the script.
export function droppedPaths(line) {
  const text = String(line ?? '');
  const at = text.search(/ \/c ""/i);
  if (at < 0 || !text.endsWith('"')) return [];
  const words = [];
  let word = '', quoted = false;
  for (const ch of text.slice(at + 5, -1) + ' ') {
    if (ch === '"') quoted = !quoted;
    else if (ch === ' ' && !quoted) { if (word) words.push(word); word = ''; }
    else word += ch;
  }
  return quoted ? [] : words.slice(1);
}
export function inputStat(file, max = 256 * 1024 * 1024) {
  const st = fs.lstatSync(localPath(file));
  need(st.isFile() && st.size > 0 && st.size <= max, 'INPUT', 'Expected a non-empty regular file within the size limit.');
  return st;
}
export function readLimited(file, max = 256 * 1024 * 1024) {
  const p = localPath(file);
  const st = inputStat(p, max);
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
  for (const [file,expected] of [['vblens.cjs',entry.sha256],['pcode-opcodes.json',entry.opcodes.sha256]]) {
    need(expected === hash(fs.readFileSync(path.join(root,'vendor',file))), 'ENGINE','Engine hash mismatch in '+file+'. Reinstall the release.');
  }
  return entry;
}
export function names() {
  const seen = new Set();
  return (name, fallback) => {
    const clean = oneLine(name).normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_]/gu, '_');
    let base = [...clean].slice(0, 46).join('') || fallback;
    if (device.test(base) || /^[\d\p{M}]/u.test(base) || /^resources$/i.test(base)) base = '_' + base;
    let value = base, n = 1;
    while (seen.has(value.toUpperCase())) value = base + '_' + (++n);
    seen.add(value.toUpperCase());
    return value;
  };
}
// Where a spreadsheet would read a formula: at the start of a cell, and after a
// semicolon, because some versions split there and ignore the quotes around a
// cell. An apostrophe goes in front. A text that already has one gets another, so
// taking one away again always gives the text back.
const formula = /(^|;)(?=[\s"']*[=+\-@\uff1d\uff0b\uff0d\uff20])/gu;
export function csvCell(x) {
  let s = oneLine(x);
  if (typeof x !== 'number') s = s.replace(formula,"$1'");
  return /[",]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
}
export class Output {
  constructor(dir) {
    this.dir = dir;
    this.tables = new Map();
    this.dirs = new Set();
    this.sums = new Map();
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
    this.sums.set(rel,hash(bytes));
  }
  table(name, fields) {
    need(!this.tables.has(name), 'OUTPUT','Duplicate table.');
    const rel = 'evidence/' + name + '.csv', sha = createHash('sha256');
    const fd = fs.openSync(this.resolve(rel), 'wx', 0o600);
    let buf = '\ufeff' + fields.join(',') + '\r\n';
    const flush = () => {
      if (buf) { this.budget(buf); fs.writeFileSync(fd, buf); sha.update(buf); buf = ''; }
    };
    const state = {rows:0, close:()=>{try { flush(); } finally { fs.closeSync(fd); } this.sums.set(rel,sha.digest('hex'));}};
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
// Folders without any entry go to empty, with a slash at the end.
export function filesIn(dir, empty = []) {
  const files = [];
  let entries = 0;
  function scan(at, parts) {
    need(parts.length < 10, 'VERIFY','Directory tree too deep.');
    const list = fs.readdirSync(at,{withFileTypes:true});
    if (parts.length && !list.length) empty.push(parts.join('/') + '/');
    for (const ent of list) {
      const name = [...parts, ent.name];
      need(++entries <= 60000, 'VERIFY','Too many files.');
      need(safePart(ent.name) && !ent.isSymbolicLink(), 'VERIFY','Unexpected link or file name: ' + oneLine(name.join('/')));
      if (ent.isDirectory()) scan(path.join(at,ent.name), name);
      else {
        need(ent.isFile(), 'VERIFY','Unexpected special file: ' + oneLine(name.join('/')));
        files.push(name.join('/'));
      }
    }
  }
  need(fs.lstatSync(dir).isDirectory(), 'VERIFY','Expected a local recovery directory.');
  scan(dir,[]);
  return files.sort();
}
const present = file => {
  try { return fs.lstatSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
};
// Another program (a virus scanner, an indexer, an open folder window) can hold a
// new file for a moment. About 20 seconds in total.
const pauses = [100,200,400,800,1500,2500,4000,5000,5500];
export const busy = err => ['EPERM','EACCES','EBUSY'].includes(err?.code);
// Repeats a file operation while another program holds the file. All operations
// of one caller share the waiting time. Blocks the thread, so use it in the worker.
export function patience(waits = pauses) {
  const clock = new Int32Array(new SharedArrayBuffer(4));
  let used = 0;
  return action => {
    for (;;) {
      try { return action(); }
      catch (e) {
        if (process.platform !== 'win32' || !busy(e) || used >= waits.length) throw e;
        Atomics.wait(clock,0,0,waits[used++]);
      }
    }
  };
}
const tooLong = '출력 경로가 너무 깁니다. --out으로 더 짧은 폴더를 정하세요. '
  + 'The output path is too long. Choose a shorter folder with --out.';
const notWritable = 'Nothing can be written in the folder for the result. Choose another folder with --out.';
const running = pid => {
  try { process.kill(pid,0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};
// Folders of earlier runs that ended in the middle. A folder with run.json holds a
// complete analysis, perhaps the only copy of it, so it is not one of them.
function interrupted(folder) {
  try {
    return fs.readdirSync(folder,{withFileTypes:true}).filter(ent=>{
      const pid = /^\.vb6-(\d{1,10})-\w{6}$/.exec(ent.name)?.[1];
      return pid && ent.isDirectory() && !running(+pid) && !present(path.join(folder,ent.name,'run.json'));
    }).map(ent=>ent.name).sort();
  } catch { return []; }
}
export function begin(destination) {
  const target = localPath(destination);
  const parent = path.dirname(target);
  shortEnough(path.basename(target),'OUTPUT');
  need(target !== parent && safePart(path.basename(target)), 'OUTPUT','Invalid output directory.');
  need(!present(target),'EXISTS','Destination already exists. Choose a new directory with --out.');
  // The topmost folder this run creates, if any.
  let made, stage;
  const removeParents = () => {
    if (made) for (let at=parent; at.length>=made.length && at!==path.dirname(at); at=path.dirname(at)) {
      try { fs.rmdirSync(at); } catch { break; }
    }
  };
  try {
    // Windows refuses to make the root of a drive, although it is there.
    if (!fs.statSync(parent,{throwIfNoEntry:false})?.isDirectory()) {
      made = fs.mkdirSync(parent, {recursive:true, mode:0o700})?.replace(/^\\\\\?\\/,'');
    }
    // The process number tells a later run whether this one still works.
    stage = fs.mkdtempSync(path.join(parent,'.vb6-' + process.pid + '-'));
  } catch (e) {
    // Windows makes the long parent folders, but for the temporary one it only
    // says that the path is missing.
    const long = e.code==='ENAMETOOLONG' || e.code==='ENOENT' && process.platform==='win32' && present(parent);
    removeParents();
    need(!long,'OUTPUT',tooLong);
    // Here the name in use is that of a file where the path needs a folder.
    need(e.code!=='EEXIST','ENOTDIR',fileErrors.ENOTDIR);
    need(!['EPERM','EACCES','EROFS'].includes(e.code),'OUTPUT',notWritable);
    need(e.code!=='ENOENT','OUTPUT','The folder for the result cannot be made. Check the drive and the path given to --out.');
    throw e;
  }
  const stageStat = fs.lstatSync(stage);
  let finished = false;
  function move() {
    if (process.platform === 'win32') {
      // Windows refuses to rename a folder onto a folder, but replaces a file.
      if (present(target)) throw new Problem('EXISTS','');
      fs.renameSync(stage,target);
      return;
    }
    // Elsewhere a rename replaces an empty folder, so take the name first.
    fs.mkdirSync(target,{mode:0o700});
    try { fs.renameSync(stage,target); }
    catch (e) { try { fs.rmdirSync(target); } catch {} throw e; }
  }
  return {
    stage, target, interrupted:interrupted(parent),
    // The analysis is complete. From here on the stage is never deleted.
    keep() { finished = true; },
    // Call only with a verified stage. An aborted signal ends the waiting.
    async publish(waits = pauses, signal) {
      finished = true;
      for (let i=0;;i++) {
        try { move(); return; }
        catch (e) {
          const taken = ['EXISTS','EEXIST','ENOTEMPTY'].includes(e.code);
          if (!taken && busy(e) && i < waits.length && !signal?.aborted) {
            await new Promise(done=>{
              const timer = setTimeout(done,waits[i]);
              signal?.addEventListener('abort',()=>{ clearTimeout(timer); done(); },{once:true});
            });
            continue;
          }
          if (!present(stage)) throw e;
          const problem = new Problem('PUBLISH','The recovery is complete and verified, but '
            + (taken ? 'the destination name was taken in the meantime' : 'its folder could not be renamed (' + e.code + ')')
            + '. The result is kept in "' + stage + '". '
            + (taken ? 'Rename that folder to a free name.' : 'Close programs that use it, then rename that folder to "' + path.basename(target) + '".'));
          problem.kept = stage;
          throw problem;
        }
      }
    },
    // Removes an unfinished stage and the empty parents created for it.
    cleanup() {
      if (finished) return;
      const st = present(stage);
      if (st?.isDirectory() && st.ino === stageStat.ino && st.dev === stageStat.dev && path.dirname(stage) === parent) {
        fs.rmSync(stage,{recursive:true,force:true,maxRetries:5,retryDelay:100});
      }
      removeParents();
    },
  };
}

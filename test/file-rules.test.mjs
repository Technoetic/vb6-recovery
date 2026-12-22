import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {Output,Problem,addr,begin,csvCell,droppedPaths,fileProblem,filesIn,hash,inputStat,localPath,names,need,oneLine,patience,pretty,quote,readLimited,safePart} from '../lib/files.mjs';
import {workspace} from './support/run.mjs';

const temp=workspace('vb6-rules-'), at=(...s)=>path.join(temp,...s);
const windows=process.platform==='win32';

test('the names of Windows devices are refused in every spelling, longer names are not',()=>{
  const digits=[...'0123456789\u00b9\u00b2\u00b3'];
  const devices=['con','prn','aux','nul','clock$','conin$','conout$',...digits.flatMap(d=>['com'+d,'lpt'+d])];
  for (const d of devices) for (const name of [d,d.toUpperCase(),d+'.txt',d+' .txt',d+'.tar.gz']) assert.equal(safePart(name),false,name);
  for (const name of ['cons','xcon','com','com10','lpt','lptx','clock','conin','nul_','a.con','aux-1']) assert.equal(safePart(name),true,name);
  const one=names();
  for (const d of ['CON','aux','Com1','lpt9']) assert.equal(one(d,'x'),'_'+d);
  assert.deepEqual([one('Resources','x'),one('9a','x'),one('\u0301a','x'),one('Coms','x')],['_Resources','_9a','_\u0301a','Coms']);
});

test('a file name has no separator, wildcard, control character or loose end, and fits the limit',()=>{
  for (const c of ['\0','\x1f','\x7f','/','\\',':','*','?','"','<','>','|']) for (const name of [c,'a'+c+'b']) assert.equal(safePart(name),false,JSON.stringify(name));
  for (const name of ['','a.','a ','.','..',undefined,5]) assert.equal(safePart(name),false,String(name));
  for (const name of ['a','.a','a b','a.b','\uacc4\uc0b0','x'.repeat(238),'\uac00'.repeat(79)]) assert.equal(safePart(name),true,name);
  for (const name of ['x'.repeat(239),'\uac00'.repeat(80)]) assert.equal(safePart(name),false);
});

test('names of files are unique whatever the case, and keep letters of every language',()=>{
  const next=names();
  assert.deepEqual(['Main','main','MAIN','Main_2'].map(n=>next(n,'x')),['Main','main_2','MAIN_3','Main_2_2']);
  assert.deepEqual([next('a-b c','x'),next('','fall'),next('\uacc4\uc0b0','x'),next('e\u0301','x')],['a_b_c','fall','\uacc4\uc0b0','\u00e9']);
  assert.equal(next('y'.repeat(60),'x'),'y'.repeat(46));
  assert.equal(next('y'.repeat(46),'x'),'y'.repeat(46)+'_2');
});

test('one line stays one line and shows no hidden direction',()=>{
  for (const c of ['\0','\t','\n','\r','\x1f','\x7f','\x85','\u2028','\u2029','\u202a','\u202e','\u2066','\u2069']) assert.equal(oneLine('a'+c+'b'),'a b',JSON.stringify(c));
  for (const c of [' ','~','\x80','\u2027','\u202f','\u2065','\u206a']) assert.equal(oneLine('a'+c),'a'+c,JSON.stringify(c));
  assert.deepEqual([oneLine(undefined),oneLine(null),oneLine(0),oneLine('\ud800')],['','','0','\ufffd']);
  assert.equal(quote('a"b\n'),'a""b ');
  assert.equal(pretty('<a href="x">\'&'),'&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.deepEqual([addr(0x401000),addr(-1),addr(1.5),addr(undefined),addr(0)],['0x00401000','0xFFFFFFFF','','','0x00000000']);
});

test('a cell never starts a formula, and only a text with a comma or a quotation mark is quoted',()=>{
  for (const c of ['=','+','-','@','\uff1d','\uff0b','\uff0d','\uff20']) {
    assert.equal(csvCell(c+'1'),"'"+c+'1');
    assert.equal(csvCell(' '+c),"' "+c);
    assert.equal(csvCell('a;'+c),"a;'"+c);
    assert.equal(csvCell('a'+c),'a'+c);
  }
  assert.deepEqual([csvCell("'=1"),csvCell('"=1'),csvCell(-5),csvCell('-5'),csvCell('a,b'),csvCell('a"b'),csvCell('a b'),csvCell(undefined)],["''=1",'"\'""=1"','-5',"'-5",'"a,b"','"a""b"','a b','']);
});

test('the paths behind a dropped file are taken from the line of Explorer',()=>{
  const line=rest=>'C:\\Windows\\system32\\cmd.exe /c ""C:\\my tool\\Recover.cmd"'+rest+'"';
  assert.deepEqual(droppedPaths(line(' C:\\a.exe')),['C:\\a.exe']);
  assert.deepEqual(droppedPaths(line(' "C:\\b c.exe" C:\\a&b.exe')),['C:\\b c.exe','C:\\a&b.exe']);
  assert.deepEqual(droppedPaths(line('')),[]);
  assert.deepEqual(droppedPaths(line('  C:\\a.exe  ').replace('/c','/C')),['C:\\a.exe']);
  // No such line, no closing mark, or an odd number of marks.
  for (const bad of [undefined,'','cmd.exe','cmd.exe /c "x" y',line(' C:\\a.exe').slice(0,-1),line(' "C:\\a.exe')]) assert.deepEqual(droppedPaths(bad),[],String(bad));
});

test('each fault of the system has its own words, an unknown one has none',()=>{
  const words={ENOENT:/not found/,ENOTDIR:/not a folder/,EACCES:/denied by the system/,EPERM:/denied, or another/,EBUSY:/Another program/,EEXIST:/already in use/,ENOSPC:/disk is full/,ENAMETOOLONG:/too long/,EMFILE:/Too many open/};
  for (const [code,want] of Object.entries(words)) {const p=fileProblem({code});assert.ok(p instanceof Problem);assert.equal(p.code,code);assert.match(p.message,want);}
  for (const other of [undefined,null,{},{code:5},{code:'EOTHER'},{code:'toString'}]) assert.equal(fileProblem(other),null);
  assert.doesNotThrow(()=>need(1,'X','y'));
  assert.throws(()=>need(0,'X','y'),{code:'X',message:'y'});
});

test('a path is local and has no device in it',()=>{
  for (const bad of ['',undefined,'a\0b','\\\\server\\share\\a','//server/share/a','\\\\?\\C:\\a','/\\server\\a']) assert.throws(()=>localPath(bad),{code:'PATH'},String(bad));
  assert.equal(localPath(at('a','..','b')),at('b'));
  if (windows) for (const bad of ['nul','a:b','a?','x'.repeat(239)]) assert.throws(()=>localPath(at(bad,'c')),{code:'PATH'},bad);
});

test('an input is a file that is not empty and within the limit',()=>{
  fs.writeFileSync(at('five'),'12345');fs.writeFileSync(at('none'),'');fs.mkdirSync(at('folder'));
  assert.equal(readLimited(at('five'),5).toString(),'12345');
  assert.equal(inputStat(at('five')).size,5);
  assert.throws(()=>readLimited(at('five'),4),{code:'INPUT'});
  for (const bad of ['none','folder']) assert.throws(()=>inputStat(at(bad)),{code:'INPUT'},bad);
  assert.throws(()=>inputStat(at('missing')),{code:'ENOENT'});
});

test('what is written is counted, hashed and never replaced',()=>{
  const dir=at('out');
  fs.mkdirSync(dir);
  const out=new Output(dir), row=out.table('t',['a','b']);
  out.put('x/y.txt','one');
  assert.throws(()=>out.put('x/y.txt','two'),{code:'EEXIST'});
  for (const bad of ['../z','x/nul','x//y','/z','x/a:b']) assert.throws(()=>out.put(bad,''),{code:'OUTPUT'},bad);
  assert.throws(()=>out.table('t',['a']),{code:'OUTPUT'});
  row(1,'=2');row('a,b','');
  assert.throws(()=>row(1),{code:'OUTPUT'});
  assert.throws(()=>row(1,2,3),{code:'OUTPUT'});
  assert.deepEqual(out.finish(),{t:2});
  const text="\ufeffa,b\r\n1,'=2\r\n\"a,b\",\r\n";
  assert.equal(fs.readFileSync(path.join(dir,'evidence/t.csv'),'utf8'),text);
  assert.deepEqual([...out.sums],[['x/y.txt',hash('one')],['evidence/t.csv',hash(text)]]);
  assert.equal(out.total,6+Buffer.byteLength(text));
  assert.deepEqual(filesIn(dir),['evidence/t.csv','x/y.txt']);
  out.total=1024**3-1;
  out.budget('a');
  assert.throws(()=>out.budget('a'),{code:'LIMIT'});
});
test('a long table is written in parts and its hash covers all of them',()=>{
  const dir=at('long');
  fs.mkdirSync(dir);
  const out=new Output(dir), row=out.table('t',['a']);
  for (let i=0;i<9;i++) row('x'.repeat(10000));
  assert.ok(fs.statSync(path.join(dir,'evidence/t.csv')).size>=65536);
  out.finish();
  const data=fs.readFileSync(path.join(dir,'evidence/t.csv'));
  assert.deepEqual([data.length,out.sums.get('evidence/t.csv'),out.total],[3+3+9*10002,hash(data),data.length]);
});

test('a tree of files may be nine folders deep',()=>{
  const deep=at('deep'), parts=n=>Array.from({length:n},(_,i)=>'d'+i);
  fs.mkdirSync(path.join(deep,...parts(9)),{recursive:true});
  fs.writeFileSync(path.join(deep,...parts(9),'f'),'');
  assert.deepEqual(filesIn(deep),[[...parts(9),'f'].join('/')]);
  fs.mkdirSync(path.join(deep,...parts(10)));
  assert.throws(()=>filesIn(deep),{code:'VERIFY',message:'Directory tree too deep.'});
  assert.throws(()=>filesIn(at('five')),{code:'VERIFY'});
});

test('a held file is tried again as often as there are pauses, any other fault ends it',{skip:!windows},()=>{
  const wait=patience([1,1,1]), run=(n,code)=>{let k=0;try {return [wait(()=>{if (k++<n) throw Object.assign(new Error(code),{code});return 'done';}),k];} catch (e) {return [e.code,k];}};
  assert.deepEqual(run(2,'EBUSY'),['done',3]);
  // One pause is left for all that follows.
  assert.deepEqual([run(5,'EPERM'),run(1,'EACCES')],[['EPERM',2],['EACCES',1]]);
  assert.deepEqual([(()=>{const w=patience([1,1]);let k=0;try {w(()=>{k++;throw Object.assign(new Error('x'),{code:'ENOENT'});});} catch (e) {return [e.code,k];}})()],[['ENOENT',1]]);
});

const failing=(t,codes)=>{const real=fs.renameSync;let k=0;return t.mock.method(fs,'renameSync',(...a)=>{const code=codes[k++];if (code) throw Object.assign(new Error(code),{code});return real(...a);}).mock;};
test('a finished folder is published under its name, after waiting for a program that holds it',async t=>{
  const b=begin(at('new','deep','result'));
  fs.writeFileSync(path.join(b.stage,'run.json'),'{}');
  const m=failing(t,['EPERM','EBUSY']);
  await b.publish([1,1]);
  m.restore();
  assert.deepEqual([filesIn(b.target),fs.existsSync(b.stage)],[['run.json'],false]);
  b.cleanup();
  assert.equal(fs.existsSync(b.target),true,'cleanup leaves a result');
  assert.throws(()=>begin(b.target),{code:'EXISTS'});
});
test('a result that cannot get its name is kept and says where it is',async t=>{
  for (const [codes,waits,why] of [[['EPERM','EPERM'],[1],/could not be renamed \(EPERM\).*then rename that folder to "kept"/],[['EXDEV'],[1],/could not be renamed \(EXDEV\)/]]) {
    const b=begin(at('kept')), m=failing(t,codes);
    await assert.rejects(b.publish(waits),e=>e.code==='PUBLISH' && e.kept===b.stage && why.test(e.message));
    m.restore();
    b.cleanup();
    assert.equal(fs.existsSync(b.stage),true);
    fs.rmSync(b.stage,{recursive:true});
  }
  const b=begin(at('taken'));
  fs.mkdirSync(at('taken'));fs.writeFileSync(at('taken','mine'),'');
  await assert.rejects(b.publish([1,1]),e=>e.code==='PUBLISH' && /name was taken in the meantime.*Rename that folder to a free name\.$/.test(e.message));
  assert.deepEqual(filesIn(at('taken')),['mine']);
});
test('an unfinished folder goes away with the parents that were made for it, and with no other',()=>{
  fs.mkdirSync(at('mine'));
  const b=begin(at('mine','a','b','out'));
  fs.writeFileSync(path.join(b.stage,'x'),'');
  b.cleanup();
  assert.deepEqual(fs.readdirSync(at('mine')),[]);
  const kept=begin(at('mine','a','out'));
  kept.keep();kept.cleanup();
  assert.equal(fs.existsSync(kept.stage),true);
  const other=begin(at('mine','c','out'));
  fs.writeFileSync(at('mine','c','note'),'');
  other.cleanup();
  assert.deepEqual(fs.readdirSync(at('mine','c')),['note']);
});

// Rules for the published files, as functions over text so that the tests can
// try them on small cases. scripts/check-package.mjs applies them.
import path from 'node:path';

export const builtins=new Set(['node:fs','node:path','node:crypto','node:url','node:module','node:worker_threads']);

// Replace comments with a blank and every quoted text with a numbered mark, so
// that a word in a message is not mistaken for code and the other way round.
export function tokens(source) {
  const texts=[];
  let i=source.startsWith('#!')?source.indexOf('\n'):0;
  const mark=text=>'\u0001'+(texts.push(text)-1)+'\u0002';
  const quoted=end=>{
    let text='';
    for (i++;i<source.length && source[i]!==end;i++) {
      if (source[i]!=='\\') {text+=source[i];continue;}
      const long=source.slice(i).match(/^\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|u\{([0-9a-f]+)\})/i);
      if (long) {text+=String.fromCodePoint(parseInt(long[1]||long[2]||long[3],16));i+=long[0].length-1;}
      else if (source[++i]!=='\n') text+=source[i];
    }
    i++;
    return mark(text);
  };
  const template=()=>{
    let text='', out='';
    for (i++;i<source.length && source[i]!=='`';) {
      if (source[i]==='\\') {text+=source[i+1];i+=2;}
      else if (source.startsWith('${',i)) {
        i+=2;
        out+=mark(text)+'+('+scan('}')+')+';
        text='';
      } else text+=source[i++];
    }
    i++;
    return out+mark(text);
  };
  const expression=before=>/(?:^|[=(,:[!&|?{};+\-*%<>~^]|=>|\b(?:return|typeof|case|in|of|else|do|void|delete|throw|new|await|yield))\s*$/.test(before);
  function scan(end) {
    let out='', depth=0;
    while (i<source.length) {
      const c=source[i];
      if (c===end && !depth) {i++;return out;}
      if (source.startsWith('//',i)) {while (i<source.length && source[i]!=='\n') i++;}
      else if (source.startsWith('/*',i)) {const to=source.indexOf('*/',i+2);i=to<0?source.length:to+2;out+=' ';}
      else if (c==='"' || c==="'") out+=quoted(c);
      else if (c==='`') out+=template();
      else if (c==='/' && expression(out.slice(-24))) {
        let set=false;
        for (i++;i<source.length && (set || source[i]!=='/');i++) {
          if (source[i]==='\\') i++;
          else if (source[i]==='[') set=true;
          else if (source[i]===']') set=false;
        }
        i++;
        out+=mark('');
      } else {
        if (c==='{') depth++;
        if (c==='}') depth--;
        out+=c;i++;
      }
    }
    return out;
  }
  return {code:scan(),texts};
}

// Every way one of our modules can load another one. Anything this reader
// cannot follow to a literal name is a problem in itself.
export function importProblems(file,source,files,allowed=builtins) {
  const {code,texts}=tokens(source);
  const problems=[];
  const say=text=>problems.push(file+': '+text);
  const check=name=>{
    if (allowed.has(name)) return;
    if (!/^\.\.?\//.test(name)) {say('import of '+name);return;}
    const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),name));
    if (!files.has(target)) say('import of a file outside the package: '+name);
  };
  const literal=/^\s*\u0001(\d+)\u0002\s*(?:,\s*\{[^}]*\}\s*)?,?\s*\)/;
  for (const m of code.matchAll(/(?<![.\w$])(?:from|import)\s*\u0001(\d+)\u0002/g)) check(texts[m[1]]);
  for (const m of code.matchAll(/(?<![.\w$])(import|require)\s*(\??\.?)\s*\(/g)) {
    const name=code.slice(m.index+m[0].length).match(literal);
    if (name) check(texts[name[1]]); else say(m[1]+'() of a computed name');
  }
  for (const m of code.matchAll(/(?<![\w$])createRequire(?![\w$])/g)) {
    const rest=code.slice(m.index+m[0].length);
    if (/^\s*(?:,[^}()]*)?\}\s*from\b/.test(rest)) continue;
    const call=rest.match(/^\s*\(\s*import\.meta\.url\s*\)\s*\(/);
    const name=call && rest.slice(call[0].length).match(literal);
    if (name) check(texts[name[1]]); else say('createRequire is not called with a literal name at once');
  }
  // node:module can load anything, so only the one function used here may come from it.
  for (const m of code.matchAll(/(?<![.\w$])import\b([^\u0001;]*?)\bfrom\s*\u0001(\d+)\u0002/g)) {
    if (texts[m[2]]==='node:module' && !/^\s*\{\s*createRequire\s*,?\s*\}\s*$/.test(m[1])) say('node:module may only provide createRequire');
  }
  for (const m of code.matchAll(/(?<![.\w$])export\b[^\u0001;]*?\bfrom\s*\u0001(\d+)\u0002/g)) {
    if (texts[m[1]]==='node:module') say('node:module may only provide createRequire');
  }
  for (const m of code.matchAll(/(?<![\w$])(?:getBuiltinModule|_linkedBinding|binding|dlopen|mainModule|eval|Function|fetch|WebSocket|EventSource|XMLHttpRequest)(?![\w$])/g)) {
    say('use of '+m[0]);
  }
  for (const m of code.matchAll(/(?<![\w$])process\s*(?:\?\.)?\[/g)) say('computed property of process at '+m.index);
  if (/\brequire\b(?!\s*(?:\?\.)?\s*\()/.test(code.replace(/\.\s*require\b/g,'.require'))) say('require is passed around');
  return problems;
}

export function listProblems(folder,actual,listed) {
  const inside=listed.filter(p=>p.startsWith(folder+'/'));
  return [...actual.filter(p=>!inside.includes(p)).map(p=>'Not in scripts/files.mjs: '+p),
    ...inside.filter(p=>!actual.includes(p)).map(p=>'Listed but missing: '+p)];
}

// Install commands, downloads and source links of this project name a release.
// It has to be the one in package.json. A branch name is refused as well,
// because what it points to changes after the release.
export function versionProblems(file,text,version) {
  return [
    /Technoetic\/vb6-recovery(?:@|\/(?:blob|tree|releases\/(?:tag|download))\/)([\w-]+(?:\.[\w-]+)*)/g,
    /vb6-recovery-(v\d[\w.]*?)(?:-win-x64)?\.zip/g,
    /alt="Release ([^"]*)"/g,
    /marketplace add\s+Technoetic\/vb6-recovery(?![\w.@/-])()/g,
  ].flatMap(use=>[...text.matchAll(use)]).filter(m=>m[1]!=='v'+version)
    .map(m=>file+': "'+m[0]+'" does not name v'+version);
}

// A number between "<!-- count:tables -->" and "<!-- /count -->" has to equal
// the one in the code.
export function countProblems(file,text,counts) {
  const problems=[];
  const marks=[...text.matchAll(/<!--\s*count:([\w-]*)\s*-->([\s\S]*?)<!--\s*\/count\s*-->/g)];
  for (const [,key,value] of marks) {
    if (!Object.hasOwn(counts,key)) problems.push(file+': unknown count "'+key+'"');
    else if (value.trim()!==String(counts[key])) problems.push(file+': '+key+' is '+counts[key]+', the text says "'+value.trim()+'"');
  }
  const loose=(text.match(/<!--\s*\/?count\b/g)||[]).length-marks.length*2;
  if (loose) problems.push(file+': a count mark is not closed');
  return {problems,keys:marks.map(m=>m[1])};
}

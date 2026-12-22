// Changes to how a result folder is begun, sealed, checked and handed over.
export default {
  'lib/files.mjs':[
    ["String(s ?? '').toWellFormed().replace(","String(s ?? '').replace(",'files'],
    ["if (!fs.statSync(parent,{throwIfNoEntry:false})?.isDirectory()) {","if (true) {",'files'],
    ["    need(e.code!=='EEXIST','ENOTDIR',fileErrors.ENOTDIR);\n","",'files','win32'],
    ["    need(!['EPERM','EACCES','EROFS'].includes(e.code),'OUTPUT',notWritable);\n","",'files'],
    ["!['EPERM','EACCES','EROFS'].includes","!['EPERM','EACCES'].includes",'files'],
    ["    if (parts.length && !list.length) empty.push(parts.join('/') + '/');\n","",'files'],
    ["if (parts.length && !list.length)","if (!list.length)",'files'],
    [" && !running(+pid)","",'files'],
    [" && !present(path.join(folder,ent.name,'run.json'))","",'files'],
    ["return pid && ent.isDirectory()","return pid",'files'],
    ["return e.code !== 'ESRCH';","return true;",'files'],
    ["'.vb6-' + process.pid + '-'","'.vb6-0-'",'files','win32'],
    ["    this.sums.set(rel,hash(bytes));\n","",'files'],
    [" sha.update(buf);","",'files'],
  ],
  'lib/engine.mjs':[
    ["const text = source.toWellFormed();","const text = source;",'files'],
  ],
  'lib/recover.mjs':[
    ["    ...(opts.zip && {zip:true}),\n","",'files'],
  ],
  'lib/verify.mjs':[
    [",...empty];","];",'files'],
    ["(sums?.get(rel)??digest(path.join(dir,rel)))","digest(path.join(dir,rel))",'files'],
    ["[...sums.keys()].sort()","[...sums.keys()]",'files'],
    ["sums?[...sums.keys()].sort():filesIn(dir)","filesIn(dir)",'last-check'],
  ],
  'lib/worker.mjs':[
    ["seal(stage,opts.zip,r.sums);","seal(stage,opts.zip);",'last-check'],
  ],
  'bin/vb6-recovery.mjs':[
    ["if(m.step==='verify') sealed=true;","sealed=true;",'files','win32'],
    ["if (left && !opts.json)","if (left)",'files'],
    ["      if (left) result.interrupted=build.interrupted;\n","",'files'],
  ],
};

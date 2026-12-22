// Changes to the command, the report, the worker and the checks before a release.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/recover.mjs':[
    ["if (levelOf(k)>1) doubtful++;","if (levelOf(k)>2) doubtful++;",'exit-codes'],
  ],
  'bin/vb6-recovery.mjs':[
    ["result.flagged || result.flaggedDeclarations || ","result.flagged || ",'exit-codes'],
  ],
  'lib/report.mjs':[
    ["level=Math.max(0,...kinds.map(k=>flags[k]?.level??2))","level=Math.min(3,...kinds.map(k=>flags[k]?.level??2))",'report'],
    ["} ${r.partialControls} ","} ${r.formErrors} ",'report'],
  ],
  'lib/worker.mjs':[
    ["flaggedDeclarations:r.flaggedDeclarations","flaggedDeclarations:0",'exit-codes'],
  ],
  'scripts/check-package.mjs':[
    ["assert.ok(all.has(resolved),'Missing local link '+target);","",'package'],
    ["for (const k of keys) counted.add(k);","",'package'],
  ],
  'scripts/files.mjs':[
    ["assert.ok(!fs.lstatSync(current).isSymbolicLink(),file);","",'package'],
    ["file.endsWith('.cmd')?text.replace(/\\n/g,'\\r\\n'):text","text",'package'],
  ],
  'scripts/figures.mjs':[
    ["const percent=v=>(v>0 && v<0.1?'<0.1':v.toFixed(1))+'%';","const percent=v=>v.toFixed(1)+'%';",'package'],
  ],
};

// The conditions of the review filters, the checks for damaged files and the
// checks of a release.
// file: [exact text (must occur once), replacement, test files]
export default {
  'lib/recover.mjs':[
    ["parameters:parameterCount(review[start-1]), ","",'filters'],
    ["parameterCount(review[start-1])","parameterCount(header)",'filters'],
    ["const code=masked(header);","const code=header;",'filters'],
    ["flag('lost-branch',lineNos[id],addr(jump));","flag('lost-branch',lineNos[0],addr(jump));",'result-rows'],
  ],
  'lib/alternatives.mjs':[
    ["after.holes>=before.holes","after.holes>before.holes",'inventory-rows'],
  ],
  'lib/engine.mjs':[
    ["from + size <= bytes.length && total","total",'library-binding'],
    ["need(img.u32(info+0x10) <= img.imageBase + img.sizeOfImage, 'FORMAT','The code range ends outside the image.');","",'edit-guards'],
    ["if (o.methodNames) o.methodNames = o.methodNames.map(n=>n==null ? n : decodeName(n,cp));","",'code-pages'],
  ],
  'lib/unwind.mjs':[
    [" || img.u32(resumeTable+4+4*n)!==0) return no('resume-table');",") return no('resume-table');",'unwind'],
    ["if (resume.length && resume.length!==n) return no('line-table');","",'unwind'],
  ],
  'lib/frames.mjs':[
    ["(lines[0].text===text || lines[0].text===text+'()')","true",'frames'],
    [" || lines[0].text===text+'()'","",'frames'],
  ],
  'bin/vb6-recovery.mjs':[
    ["opts.timeout>=10","opts.timeout>=1",'time-limit'],
    ["opts.timeout<=7200","opts.timeout<=7201",'time-limit'],
  ],
  'scripts/release.mjs':[
    ["name.startsWith('bin/')?0o100755:0o100644","0o100644",'package'],
  ],
  'scripts/check-package.mjs':[
    ["assert.deepEqual(Object.keys(pkg.dependencies||{}),[]);","",'package'],
  ],
  'lib/rounds.mjs':[
    ["'@tx fields+arithmetic'","'@tx fields+arithmetic fields+totals'",'filters'],
    ["'variants loops+arithmetic'","'variants loops+arithmetic loops+totals'",'filters'],
    ["errors !error-handler","errors !handler-error",'filters'],
    ["q.kind==='event'","q.kind==='main'",'filters'],
    ["q.parameters>0","q.params>0",'filters'],
  ],
};

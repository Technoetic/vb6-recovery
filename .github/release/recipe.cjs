'use strict';

// What is special to this repository. release.cjs does the rest. See docs/releasing.md.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const version = text => JSON.parse(text).version;

module.exports = {
  branch: 'main',
  versionFile: 'package.json',
  readVersion: version,
  versions: read => ({
    'plugin.json': version(read('plugin.json')),
    '.claude-plugin/plugin.json': version(read('.claude-plugin/plugin.json')),
    '.codex-plugin/plugin.json': version(read('.codex-plugin/plugin.json')),
    '.claude-plugin/marketplace.json': JSON.parse(read('.claude-plugin/marketplace.json')).plugins[0].version,
    'README.md download link': read('README.md').match(/\/vb6-recovery-v([\d.]+)-win-x64\.zip/)?.[1],
    'docs/english.md download link': read('docs/english.md').match(/\/vb6-recovery-v([\d.]+)-win-x64\.zip/)?.[1],
  }),
  checks: [{ workflow: 'verify.yml' }],
  wait: 40,
  titleInBody: false,
  assets: v => [`vb6-recovery-v${v}.zip`, `vb6-recovery-v${v}-win-x64.zip`, 'SHA256SUMS'],
  build({ root, out, run }) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb6-release-'));
    // scripts/release.mjs refuses this file unless it has the SHA-256 pinned in scripts/files.mjs.
    const files = pathToFileURL(path.join(root, 'scripts/files.mjs')).href;
    const runtime = String(run(process.execPath, ['--input-type=module', '-e',
      `import {windows} from ${JSON.stringify(files)}; process.stdout.write(windows.version + '/' + windows.file)`]));
    if (!/^v[\d.]+\/node-v[\d.]+-win-x64\.zip$/.test(runtime)) throw new Error('Unexpected Node.js file name in scripts/files.mjs');
    run('curl', ['-fsSL', '--proto', '=https', '--retry', '3', '-o', path.join(temp, 'node.zip'), `https://nodejs.org/dist/${runtime}`]);
    run(process.execPath, ['scripts/release.mjs', '--windows', path.join(temp, 'node.zip'), '--out', path.join(temp, 'files')]);
    for (const name of fs.readdirSync(path.join(temp, 'files'))) fs.copyFileSync(path.join(temp, 'files', name), path.join(out, name));
  },
  baseline: { tag: 'v0.1.0' },
};

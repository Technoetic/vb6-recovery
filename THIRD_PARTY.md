# Third-party notices and reproducible build

The wrapper, CLI, review passes, local report, packaging and original tests in this repository are under the [MIT license](LICENSE). Bundled dependencies retain their own licenses. This project is independent of the respective upstream authors and Microsoft.

## Bundled engine

[`vendor/engine.json`](vendor/engine.json) records the source commit, package versions and SHA-256 of the unminified CommonJS bundle. The CLI checks that hash before loading the engine. A hash in the same package helps detect accidental damage. It does not authenticate an altered distribution.

| Component | Source and modifications | License included |
|---|---|---|
| VBLens v1.1.0 | [SoWhatNaniv/VBLens at 24d9dd8](https://github.com/SoWhatNaniv/VBLens/tree/24d9dd897fc58c615433c5afc0192d5f214676fb). Core TypeScript and JSON only. The build introduces an optional decoder hook and opt-in form retries for case, checkbox value width and CJK tag encoding. The engine is transpiled and bundled. | [MIT](vendor/licenses/VBLens.txt) |
| visualbasic 0.2.1 | [Rust crate](https://crates.io/crates/visualbasic/0.2.1). VBLens converted the opcode CSV to a reduced JSON table of mnemonics, sizes, formats, stack effects and categories. We bundle that table as JavaScript. See [upstream notices](https://github.com/SoWhatNaniv/VBLens/blob/24d9dd897fc58c615433c5afc0192d5f214676fb/THIRD_PARTY_NOTICES.md). | [Apache-2.0](vendor/licenses/visualbasic-Apache-2.0.txt) |
| iconv-lite 0.7.3 | [Character conversion](https://www.npmjs.com/package/iconv-lite/v/0.7.3) | [MIT](vendor/licenses/iconv-lite.txt) |
| safer-buffer 2.1.2 | [Buffer support](https://www.npmjs.com/package/safer-buffer/v/2.1.2) | [MIT](vendor/licenses/safer-buffer.txt) |
| fflate 0.8.3 | [ZIP writer and reader](https://www.npmjs.com/package/fflate/v/0.8.3) | [MIT](vendor/licenses/fflate.txt) |

The VBLens interoperability data describes public Visual Basic interfaces, their members and runtime export names. We ship neither a VB runtime nor the VBLens desktop application. No user binaries, type libraries, recovered business source or extracted resources form part of a release.

## Maintainers

Normal recovery uses the checked-in bundle. Rebuilding it requires Git, Node.js and npm. The build uses the lockfile for the toolchain and reads only pinned Git objects from the upstream tree.

```sh
npm ci --ignore-scripts
node scripts/build-engine.mjs --check
node scripts/build-engine.mjs --check --source /path/to/local/VBLens
```

The first check fetches the pinned commit. The second uses an existing Git checkout instead. To regenerate the files drop `--check`. Review the [build script](https://github.com/Technoetic/vb6-recovery/blob/v0.1.0/scripts/build-engine.mjs), engine hash and all license texts together.

```sh
npm test
npm run check
npm run release -- --out dist/portable
```

The release script packs an explicit list of runtime files with fixed timestamps. The output folder must be new. It verifies every entry and writes `SHA256SUMS`. Source checkouts include the build and test tools. The compact ZIP files include the runtime, plugin files and user documentation.

## Optional Windows x64 distribution

Only the Windows release ZIP adds unmodified `runtime/node.exe` and `runtime/LICENSE` from [Node.js v24.24.0](https://nodejs.org/en/blog/release/v24.24.0). The included license contains notices for Node.js and its dependencies. The binaries stay out of the Git tree. Download the [official archive](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) and compare it with the [published SHA-256 list](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt). The release script verifies both the pinned archive digest and the two extracted file digests before packaging.

```sh
npm run release -- --windows /path/to/node-v24.24.0-win-x64.zip --out dist/both
```

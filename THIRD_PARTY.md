# Third-party notices and reproducible build

The CLI, P-Code decoder, review filters, local report, packaging and tests in this repository are under the [MIT license](LICENSE). Bundled dependencies keep their own licenses. This project is independent of the upstream authors and of Microsoft.

## Bundled components

[`vendor/engine.json`](vendor/engine.json) records the source commits, package versions, the SHA-256 of each engine patch and the SHA-256 of the unminified CommonJS bundle and of the opcode table. The CLI checks both files before it loads the engine. A hash in the same package detects accidental damage. It does not authenticate an altered distribution.

| Component | Source and modifications | License included |
|---|---|---|
| VBLens v1.1.0 | [SoWhatNaniv/VBLens at 24d9dd8](https://github.com/SoWhatNaniv/VBLens/tree/24d9dd897fc58c615433c5afc0192d5f214676fb). Core TypeScript and JSON only, transpiled and bundled. The changes are kept as one patch per subject in [`scripts/engine-patches`](https://github.com/Technoetic/vb6-recovery/tree/v0.2.0/scripts/engine-patches): form decoding, and the native code fixes. | [MIT](vendor/licenses/VBLens.txt) |
| visualbasic 0.7.1 | [ATRAPSLLC/visualbasic-rs at 8e93622](https://github.com/ATRAPSLLC/visualbasic-rs/tree/8e93622c42f5550309523024a30821b016c6f9d2). [`vendor/pcode-opcodes.json`](vendor/pcode-opcodes.json) is a reduced copy of its P-Code opcode table: mnemonic, size, operand format, stack effect and category. The build corrects the length of the instructions listed under `opcodes.corrected` in `engine.json`. No Rust code is included. | [Apache-2.0](vendor/licenses/visualbasic-Apache-2.0.txt), [NOTICE](vendor/licenses/visualbasic-NOTICE.txt) |
| iconv-lite 0.7.3 | [Character conversion](https://www.npmjs.com/package/iconv-lite/v/0.7.3) | [MIT](vendor/licenses/iconv-lite.txt) |
| safer-buffer 2.1.2 | [Buffer support](https://www.npmjs.com/package/safer-buffer/v/2.1.2) | [MIT](vendor/licenses/safer-buffer.txt) |
| fflate 0.8.3 | [ZIP writer and reader](https://www.npmjs.com/package/fflate/v/0.8.3) | [MIT](vendor/licenses/fflate.txt) |

VBLens carries three tables of interface facts: the Visual Basic intrinsic classes, the export names of MSVBVM50/60, and the ActiveX controls that shipped with Visual Basic (MSCOMCTL, COMCTL32, MSWINSCK, COMDLG32, RICHTX32 and others). They hold class, member and event names, identifiers and offsets. The [upstream notices](https://github.com/SoWhatNaniv/VBLens/blob/24d9dd897fc58c615433c5afc0192d5f214676fb/THIRD_PARTY_NOTICES.md) state that the control table was generated from the controls' type libraries. Visual Basic, its runtime and these controls are Microsoft products. We ship no VB runtime, ActiveX control, type library or VBLens desktop application, and no Microsoft code. No user binaries, recovered business source or extracted resources form part of a release.

## Test programs

The accuracy measurement compares recovered code with the published sources of 30 small programs in [`tests/fixtures` of visualbasic-rs](https://github.com/ATRAPSLLC/visualbasic-rs/tree/8e93622c42f5550309523024a30821b016c6f9d2/tests/fixtures) (Apache-2.0). They are fetched at the pinned commit when the measurement runs. This repository and its releases contain neither the compiled programs nor their sources, except for one procedure (`GoSubs` in `flow/Program.bas`) quoted next to its recovered form in `README.md` and `docs/english.md`. For the tests the repository keeps two things made from the compiled programs: what the recovery reads of them, as text ([`test/corpus/exports`](https://github.com/Technoetic/vb6-recovery/tree/v0.2.0/test/corpus/exports)), and the source recovered from it ([`test/corpus/recovered`](https://github.com/Technoetic/vb6-recovery/tree/v0.2.0/test/corpus/recovered)). Both are under the license of the programs ([Apache-2.0](vendor/licenses/visualbasic-Apache-2.0.txt), [NOTICE](vendor/licenses/visualbasic-NOTICE.txt)). The releases do not contain them.

## Maintainers

Normal recovery uses the checked-in bundle. The commands below need a checkout of the repository, Git, Node.js and npm. The release ZIPs contain neither the scripts nor the tests. The build uses the lockfile for the toolchain and reads only pinned Git objects from the two upstream trees.

```sh
npm ci --ignore-scripts
node scripts/build-engine.mjs --check
node scripts/build-engine.mjs --check --source /path/to/VBLens --opcodes /path/to/visualbasic-rs
```

The first check fetches the pinned commits. The second uses existing Git checkouts. To regenerate the files drop `--check`. Review the [build script](https://github.com/Technoetic/vb6-recovery/blob/v0.2.0/scripts/build-engine.mjs), the patches, the engine hash and the license texts together.

```sh
npm test
npm run check
npm run release -- --out dist/portable
```

The release script packs an explicit list of files with fixed timestamps into a new folder, verifies every entry and writes `SHA256SUMS`.

## Optional Windows x64 distribution

Only the Windows release ZIP adds unmodified `runtime/node.exe` and `runtime/LICENSE` from [Node.js v24.24.0](https://nodejs.org/en/blog/release/v24.24.0). The included license contains the notices for Node.js and its dependencies. The binaries stay out of the Git tree. Download the [official archive](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) and compare it with the [published SHA-256 list](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt). The release script verifies the pinned archive digest and the two extracted files before packaging.

```sh
npm run release -- --windows /path/to/node-v24.24.0-win-x64.zip --out dist/both
```

# VB6 Recovery

Recover a local, authorized Visual Basic 5/6 executable, DLL or OCX and review the evidence in an offline browser report. The bundled engine supports classic 32-bit x86 native code and P-Code. It does not run the target, register COM components or contact a server.

[Windows x64 portable ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0-win-x64.zip) · [Universal ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0.zip) · [Release checksums](https://github.com/Technoetic/vb6-recovery/releases/tag/v0.1.0) · [Korean guide](../README.md)

## Quick start

Extract the ZIP into a new local directory. On Windows x64, drop one file on `Recover.cmd` or double-click the launcher and select it. The Windows portable release includes Node.js. Open `index.html` inside the adjacent `<file>.recovered` directory.

For macOS, Linux or an existing Node.js installation, use Node.js 22.16+ in the unpacked folder. No dependency install, API key, VB6 IDE or separate decompiler is needed for recovery.

```sh
node bin/vb6-recovery.mjs "Sample.exe" --out sample.recovered --zip
```

Try the local parser fixtures before using a real application. The P-Code example assigns 42 to a temporary. The native example contains just a return and should trigger a review flag.

```sh
node bin/vb6-recovery.mjs doctor
node bin/vb6-recovery.mjs demo --out example.recovered --zip
node bin/vb6-recovery.mjs demo --native --out native.recovered
node bin/vb6-recovery.mjs verify example.recovered
```

Use `--help` for options. The CLI rejects an existing destination, including an empty directory. Recovery verifies the output before publishing it locally. `--json` returns a summary. Exit 4 means a recovery was written but no procedures were found, a body failed, or `--strict` reported review findings or warnings.

## Read the evidence

- Search by procedure, file, address or flag. A procedure link opens its source line. The report uses Korean for CP949 projects and English otherwise. Table headers and the bilingual pass guide in `evidence/rounds.csv` work across locales.
- The 28 review passes are filters over the same run. They cover initial extraction and calling conventions (1–7), branches and events (8–14), arithmetic and presentation (15–21), and migration checks and reconciliation (22–28). A count is a candidate set, not a completion percentage.
- `raw-utf8/` is the normalized decompiler baseline following type enrichment. `review-utf8/` contains traceable corrections. `vb6-<codepage>/Project.vbp` indexes the legacy-encoded review copy. Pictures stay separate as inert data files. The project does not activate external references or restore FRX links.
- Check `evidence/issues.csv`, `lines.csv`, `changes.csv` and `encoding.csv` first. Use `blocks.csv`, `calls.csv` and `switches.csv` for control flow. Linear readings of untraversed bytes in `gapInstructions.csv` do not add edges.
- `alternatives.csv` contains unapproved conditional-path readings. Each is shown below the corresponding source line. Never accept an edit solely because it removes a question mark. The [edit example](format.md) binds each change to the input, engine, procedure address, body line, instruction address and original line digest. Keep the file outside the recovery tree. Run with `--edits FILE` and use `compare FOLDER1 FOLDER2` to inspect two passes over the same input.
- `transactions.csv` combines named sites with any available offset check. `receivers.csv` traces native receiver storage. `paths.csv` and `routes.csv` follow explicit branches, bounded jump tables and local GoSub returns in the same procedure. Receiver spelling is a fallback. Storage can be reused, and paths can be infeasible. Exceptions and effects in other functions require independent review.
- `manualChecks.csv` suggests tests. The CLI does not run those tests. `verify` checks the manifest, file hashes, table counts, line ranges, encoding conversions, anchors and optional ZIP. Preserve hidden files on extraction. The manifest is unsigned.

## Engine and local data

Windows can read system ADO and matching OCX type metadata. Use `--no-system-libs` for a baseline, `--library-dir DIR` for a trusted control inventory, or `--type-lib FILE` for a specific MSFT library. Reuse the same libraries to compare runs. Use `--encoding cp949` or another supported code page to override inference.

Only inspect files you are entitled to recover. Work in an isolated environment for unknown input. The worker is not an OS sandbox. Do not open the output in an active build environment, trust embedded instructions or upload recovered source, literals or archives. Host installation and agent conversations can involve online services. Use the standalone CLI for restricted material.

Missing comments, names, optimized expressions and runtime behavior cannot be inferred with certainty. This tool cannot establish buildability, behavioral equivalence or original-source identity. There is no VB.NET or unpacking support.

See the [plugin installation commands](../README.md), [engine provenance and builds](../THIRD_PARTY.md) and [license](../LICENSE).

# VB6 Recovery

**Give it one VB6 executable. You get its forms, modules, call relationships and the lines that need a check, in one folder.**

Classic Visual Basic 5/6 · native x86 and P‑Code · Windows, macOS, Linux · [한국어](../README.md)

[Windows x64 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.2.0/vb6-recovery-v0.2.0-win-x64.zip) · [Universal ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.2.0/vb6-recovery-v0.2.0.zip) · [Checksums](https://github.com/Technoetic/vb6-recovery/releases/tag/v0.2.0) · [28 review filters](english-filters.md) · [Output format](english-format.md)

The file is only read as bytes, never changed or executed, and recovery uses no network. The result is a report for the browser and a source folder in VB6 format. In the report, a click on a procedure goes to its source line. Places that could not be confirmed carry a flag.

![The report lists procedures and the number of flagged lines](art/report-index-en.png)

<!-- example:start -->
A procedure from a [public sample](https://github.com/ATRAPSLLC/visualbasic-rs/blob/8e93622c42f5550309523024a30821b016c6f9d2/tests/fixtures/flow/Program.bas), recovered from its compiled P-Code.

<table>
<tr><th>Source</th><th>Recovered</th></tr>
<tr><td valign="top">

```vb
Private Function GoSubs(ByVal n As Long) As Long
    Dim s As Long
    s = n
    GoSub Twice
    GoSub Twice
    GoSub Outer
    GoSubs = s
    Exit Function
Twice:
    s = s * 2
    Return
Outer:
    s = s + 1
    GoSub Twice
    If s > 1000 Then Return
    s = s + 1
    Return
End Function
```

</td><td valign="top">

```vb
Public Function Proc_0_12_4018D4(ByVal arg_C As Long) As Long ' types inferred from the code
    Dim var_8C As Long
    var_8C = arg_C
    GoSub Label_4018ED
    GoSub Label_4018ED
    GoSub Label_4018FB
    Proc_0_12_4018D4 = var_8C
    Exit Function
Label_4018ED:
    var_8C = var_8C * 2
    Return
Label_4018FB:
    var_8C = var_8C + 1
    GoSub Label_4018ED
    If var_8C > 1000 Then
        Return
    End If
    var_8C = var_8C + 1
    Return
End Function
```

</td></tr>
</table>

The file does not keep the names of locals, or the name and scope of a private procedure. Structure, arithmetic and types match the source.
<!-- example:end -->

## How accurate is it

The 30 public sample programs used here come with both their source and their compiled file. The recovered code was compared with the source, statement by statement. VB6 compiles a program to machine code (native) or to P-Code, an intermediate code that the VB runtime interprets.

![Comparison with the sources of 30 public VB6 programs](art/accuracy-en.svg)

<!-- accuracy:start -->
| Code | Version | Source statements | Same as the source | Different, flagged | Different, not flagged | Lines not in the source | Procedure declarations equal | Variable types equal |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| P-Code | v0.1.0 | 2,193 | 942 (43.0%) | 314 (14.3%) | 937 (42.7%) | 1,068 (550 not flagged) | 116 / 413 (166 differ without a flag) | 13 / 241 (228 differ without a flag) |
| P-Code | v0.2.0 | 2,193 | 2,147 (97.9%) | 43 (2.0%) | 3 (0.1%) | 3 (1 not flagged) | 390 / 413 (0 differ without a flag) | 416 / 459 (0 differ without a flag) |
| Native | v0.1.0 | 496 | 105 (21.2%) | 236 (47.6%) | 155 (31.3%) | 506 (319 not flagged) | 16 / 79 (27 differ without a flag) | 8 / 17 (9 differ without a flag) |
| Native | v0.2.0 | 496 | 459 (92.5%) | 3 (0.6%) | 34 (6.9%) | 2 (2 not flagged) | 73 / 79 (0 differ without a flag) | 53 / 59 (0 differ without a flag) |

Declarations of variables (`Dim`, module variables, `Type`) are not counted as statements, and the last column compares the types of the variables only. The native figures come from 3 of the 30 programs, the P-Code figures from 27.
<!-- accuracy:end -->

- **Same as the source**: the statement is equal except for what a compiled file does not keep, such as the names of locals and constants, and comments. The [comparison rules](https://github.com/Technoetic/vb6-recovery/blob/v0.2.0/test/corpus/README.md) say exactly what counts as equal.
- **Different, flagged**: the result says that the line is not certain.
- **Different, not flagged**: a difference a reader is unlikely to notice. Reducing this number comes first. The <!-- count:silent -->40<!-- /count --> lines left in this version, lines not in the source included, were each compared with the source. They write the same calculation in another form (for example a value in place of a variable, another order of a sum, another variable for the result, a loop written in another form, a temporary variable).

The samples are small programs. Do not read these percentages as the recovery rate of a business application. For your own file, the flag counts and `issues.csv` show how much there is to check. The measurement [runs in GitHub Actions](https://github.com/Technoetic/vb6-recovery/actions/workflows/accuracy.yml) on every change and fails when fewer statements, declarations or variable types are equal or more of them differ without a flag. The samples come from [visualbasic-rs](https://github.com/ATRAPSLLC/visualbasic-rs/tree/8e93622c42f5550309523024a30821b016c6f9d2/tests/fixtures) (Apache-2.0).

## Quick start

**Windows x64:** extract the Windows ZIP and drop one `.exe`, `.dll` or `.ocx` on `Recover.cmd`, or double-click it and choose a file. The official Node.js program is included ([source](../THIRD_PARTY.md)), so nothing is installed and no administrator rights are needed. `Get-FileHash` in PowerShell lets you compare the ZIP with `SHA256SUMS` on the release page. Windows can warn at the first start because the script is not signed. Then open `index.html` in the new folder next to the original, for example `Sample.exe.recovered`.

- If the result folder already exists or the folder of the original is read-only, use the command below and name a new place with `--out`.
- Copy files from a network share (`\\server\…`) to this computer first.
- Dropping a file can close the window at once when its path has no space and a folder or file name in it has an `&` directly before an opening parenthesis or a word such as `if` or `for`, as in `A&(1).exe`, `a&if=1.exe` or `a&for;x.exe`. Rename it, or double-click `Recover.cmd` and choose the file.
- Run the commands below in the unpacked folder, with `runtime\node.exe` in place of `node`.

**macOS, Linux, or Windows with a Node.js of your own:** extract the universal ZIP and run the commands in that folder. Node.js must be 22.16 or later. No package install, API key, VB6 IDE or other decompiler is needed.

```sh
node bin/vb6-recovery.mjs "Sample.exe" --out sample.recovered --zip
```

Recovery also checks the files it wrote. `--zip` adds a checked `recovery.zip` to the result folder. To try it without a file of your own, let `doctor` check the program itself, `demo` recover a built-in example and `verify` check a result folder:

```sh
node bin/vb6-recovery.mjs doctor
node bin/vb6-recovery.mjs demo --out demo.recovered --zip
node bin/vb6-recovery.mjs verify demo.recovered
```

An existing destination is never overwritten. `--help` lists all options.

## Reading the result

| To do this | Start here |
|---|---|
| Read forms, modules and classes | `index.html`, `viewer/`, `review-utf8/` |
| Find what to check | `evidence/issues.csv` or `To check` in the report |
| Compare a change with the first reading | `raw-utf8/`, `evidence/changes.csv`, `alternatives.csv` |
| Check a declaration | `prototypes.csv`, `bindings.csv`, `events.csv` |
| Check an error handler | `handlers.csv`, `labels.csv` |
| Check where database transactions begin, commit and roll back | `transactions.csv`, `paths.csv`, `routes.csv`, `receivers.csv` |
| Use the project in the character set of VB6, for example cp949 | `vb6-<codepage>/Project.vbp`, `encoding.csv` |
| Verify files and totals | `run.json`, `SHA256SUMS`, `verify` |

Flags have three levels: 3 for lines that must not be used as they stand, 2 for lines to confirm, 1 for notes. Of the flags, `To check` in the report and `--strict` count only levels 2 and 3. A line without a flag is not proven equal to the source: [these are the known cases](english-format.md#where-an-unflagged-line-can-still-differ). All <!-- count:flags -->29<!-- /count --> flags and <!-- count:tables -->36<!-- /count --> evidence tables are described in the [output format](english-format.md).

![Kinds of the 28 review filters](art/review-filters-en.svg)

The [review filters](english-filters.md) select procedures from one recovery. They are not steps to run in order. To apply your own corrections again and compare two results, see [the edit example](english-format.md#apply-reviewed-corrections).

## Agent plugins

Install it in the one agent program you use. Installing from the repository needs Node.js. Each command installs the version it names.

```sh
# Codex
codex plugin marketplace add Technoetic/vb6-recovery@v0.2.0
codex plugin add vb6-recovery@vb6-recovery-local

# Claude Code
claude plugin marketplace add Technoetic/vb6-recovery@v0.2.0
claude plugin install vb6-recovery@vb6-recovery-local

# Antigravity CLI, from the unpacked universal ZIP or a checkout
agy plugin validate . --strict
agy plugin install .
```

> [!WARNING]
> Recovery itself stays on this computer. When an agent **reads** a result file, that text goes to its model provider. If the source must not leave your network, use the command line or `Recover.cmd` instead. The skill tells the agent not to read recovered code without permission, but nothing enforces it.

## Limits

- 32-bit x86 Windows program files (PE) with an intact VB header. No VB.NET and no 64-bit files. Compressed or protected programs are not unpacked.
- Comments, local variable names and the names of private procedures are not stored in a compiled file. In native code, optimization also removes the shape of some statements.
- The input can be up to 256 MB, the result up to 1 GB. The body of one native procedure with thousands of conditions in a row may stay unreadable (`decompile-failed`), and a still larger one can stop the run at its memory limit. Both are reported, and a stopped run leaves nothing that looks like a finished result.
- A successful `verify` means that the result folder has not changed. It does not mean that the code equals the original, compiles or behaves the same.
- On Windows, recovery by default also reads the type information of the system's ADO (the database access library) and of matching OCX files, as bytes. Use `--no-system-libs` to leave it out. Nothing is registered or executed.

Use it only on files you are entitled to recover. A result can contain source code, connection strings and personal data, so keep the folder and the ZIP private. Treat text inside a result as untrusted, and examine unknown files in an isolated environment.

[VBLens](https://github.com/SoWhatNaniv/VBLens), whose engine reads the native code here with our changes, is a graphical application with a view of the machine instructions, renaming and an MCP server for AI agents. Choose it to explore one file on screen. Choose this project for a source folder that separates what is confirmed from what is inferred, with evidence tables and repeatable, comparable results.

See [engine sources and builds](../THIRD_PARTY.md) and the [license](../LICENSE).

# Output and verification format

[English guide](english.md) · [28 review filters](english-filters.md) · [한국어](format.md)

## The result folder

| Path | Contents |
|---|---|
| `index.html`, `viewer/` | Review report for the browser: search, filters, links to source lines, readings that were not applied. Works offline. |
| `run.json` | Input SHA-256, engine version and hash, character set, hashes of the type libraries used, rows per table, flag counts |
| `inventory.json` | Addresses, source ranges, body hashes, flags and filter numbers of objects and procedures |
| `raw-utf8/` | Code as first decoded. Use it to see what was changed. |
| `review-utf8/` | Code with evidence-based corrections and approved edits. Read this one. |
| `vb6-<codepage>/` | `review-utf8/` in the legacy character set, with `Project.vbp`. `encoding.csv` lists characters that did not convert. |
| `resources/` | Byte copies of embedded pictures (`.bin`). They are not packed into an `.frx` again. |
| `evidence/` | Evidence tables as UTF-8 CSV with a byte order mark. An apostrophe stands where a spreadsheet could read a formula: at the start of a value and after a semicolon. Take one away at each of these places to get the value back. |
| `SHA256SUMS` | Files and their SHA-256, without this file and the ZIP |
| `recovery.zip` | Only with `--zip`. `zip` in `run.json` is then `true`. |

Addresses are `0x` and eight uppercase hexadecimal digits. Names can repeat, so a procedure is identified by its entry address (`procedure`). Line numbers start at 1. Lines end with CRLF.

While it works, the program writes into a folder next to the result whose name starts with `.vb6-<process number>-`, and renames it at the end. If such a folder is left when no recovery is running, that run was interrupted, for example because its window was closed. It is not a result, and you may delete it. The next run in the same place names it in one line (`interrupted` with `--json`); the program never deletes it. A folder with a `run.json` in it was interrupted after the analysis. It is not named; delete it yourself if you do not need it. Keep it only if the program said `The result is kept in` (`kept` with `--json`): the finished folder could not be renamed, or its last check did not finish. The message also says what to do next.

## Flags

| Level | What to do |
|---:|---|
| 3 | Do not use the line as it stands. A value or an instruction is missing. |
| 2 | Confirm before use. The line contains an inference, or some code was not checked. |
| 1 | Note. The cause is known. |

`flagged` in `run.json` counts procedures with a level 2 or 3 flag, `noted` those with level 1 only. `flaggedDeclarations` counts the lines with a level 2 flag among the declarations above the first procedure. `--strict` exits with 4 when `flagged` or `flaggedDeclarations` is not zero. A line without a flag is not proven equal to the source. The [accuracy table](english.md) shows how often an unflagged line was wrong in public programs.

<!-- flags:start -->
| Level | Flag | Meaning |
|---:|---|---|
| 3 | `decompile-failed` | The engine could not produce this body. |
| 3 | `decode-warning` | The decoder reported a problem. |
| 3 | `untranslated-instruction` | An instruction has no source form here. The comment keeps its name and address. |
| 3 | `unknown-argument` | A question mark occupies a value or argument position. |
| 3 | `unresolved-expression` | An unresolved expression remains outside quoted text. |
| 3 | `register` | A low-level register survives in the expression. |
| 3 | `branch-target` | A branch or handler target has no unique local label. |
| 3 | `lost-branch` | The code jumps through a table or a local subroutine that the text does not show. |
| 3 | `duplicate-label` | Two labels use the same identifier. |
| 3 | `encoding-loss` | A legacy encoding cannot represent this line. Use the UTF-8 copy. |
| 2 | `missing-line-number` | The file records a line number whose place in the text is not known. Erl can return it. |
| 2 | `dispatch` | A late-bound member or interface slot lacks a confirmed name. |
| 2 | `error-handler` | The error destination requires a separate source or table check. |
| 2 | `empty-body` | No statement was recovered. Check the instruction record. |
| 2 | `engine-helper` | A compiler or runtime helper remains visible. |
| 2 | `unmapped-range` | Code outside the control-flow walk needs a separate check. |
| 2 | `owner-guess` | Container attribution was inferred from layout. |
| 2 | `missing-owner` | This procedure has no matched object. |
| 2 | `duplicate-name` | Two procedures of one object have the same name, or two modules of the project do. The later module got a number behind its name. |
| 2 | `generated-event` | An event slot still has a generic name. |
| 2 | `inferred-member` | A member name comes from context, not from a type record. |
| 2 | `transaction-review` | An explicit path ends or changes context before a matching action. |
| 2 | `transaction-offset` | The displayed transaction name and the call offset disagree. |
| 2 | `embedded-control` | A name or a line contained characters that cannot stand there, such as control characters. A space, an underscore or U+FFFD stands in their place. A name that does not start with a letter got an n in front. |
| 2 | `recovered-edit` | An input-bound manual edit needs independent review. |
| 2 | `incomplete-declaration` | The type of a parameter, a result or a variable is not known. |
| 2 | `unproven-line` | The machine code allows another reading of this line, or does not agree with it. |
| 1 | `inferred-declaration` | The file has no record of this declaration. Its types come from the code, and its scope is not known. |
| 1 | `cleanup-range` | Compiler cleanup code that releases temporary values. |
<!-- flags:end -->

### Where an unflagged line can still differ

These are the cases found so far. There may be others.

| Where | What can differ |
|---|---|
| A variable of unknown type | Only its declaration has the flag (`' type not known`). A calculation with it has none, but its result can depend on the type in the source. |
| A `Single` constant in native code | Stored in a variable of unknown type, it can appear as an integer with the same bits. `x = &H40000000&` may mean `x = 2!`. |
| An integer stored in a `Variant` (P-Code) | `v = CLng(i) And 2` is printed as `v = i And 2`. The value is the same, only `VarType(v)` differs. |
| A `Declare` named like a runtime function | Both calls look the same, for example `Beep`. If a procedure has that name, the runtime function is printed as `VBA.Beep`. |
| A calculation on one byte in native code | When it overflows and the value is used as four bytes after a branch, the text does not show the overflow. This was found with random machine code, not in a VB6 program. |
| The second reading of native code | Every recovered line is compared with the instructions again, but not every difference is found. Addition and subtraction count as one kind, for example. |

## Follow one line back to its evidence

1. Find the procedure address, file and line in `issues.csv` or in the report.
2. `reviewLine` in `lines.csv` is that line. In the same row, `rawLine` is the line before changes, `va` the address of the instruction, `block` its instruction block. `bodyLine` counts body lines without the declaration and the end line.
3. For a changed line, `changes.csv` holds the rule and the hashes before and after. An empty `rawLine` means an inserted label.
4. `alternatives.csv` holds other readings. Fewer question marks do not make a reading right, so none is applied automatically.
5. `start` and `targets` in `blocks.csv` give the order of execution. `gaps.csv` lists ranges the control flow does not reach: `fill-pattern` is padding, `table-and-fill` a jump table with padding, `cleanup` releases temporary values and carries the level 1 flag `cleanup-range`. The rest keeps an `unmapped-range` flag.

For a declaration see `prototypes.csv`. The `basis` column says where it comes from. Each value begins with one of the words below. An address or an explanation can follow, as in `type-record at 0x004031E8` or `frame; result of 4 bytes, type not recorded`.

| `basis` | Source |
|---|---|
| `type-record` | The type record of a public procedure, stored in the executable: parameter names, types, ByVal or ByRef, optional parameters and their defaults. |
| `event-interface` | The type information of the event. Parameter names are the names given there. |
| `frame` | Argument size and use. Names are positions (`arg_8`). An unknown type is left out. |

The executable does not keep the names of private procedures. They appear as `Proc_<address>`. The names of local variables are not stored either. Their types are read from what the code does with a value. If several types fit or nothing tells the type, the `Dim` line ends with a remark such as `' or Date` or `' type not known` and has the flag `inferred-declaration`.

Variables that belong to no procedure are declared above the first one, and so are `Implements` and `WithEvents`. Their original names are gone. The name tells where a variable lies:

| Name | Meaning |
|---|---|
| `m_34` | A variable of a form or class, 34 (hexadecimal) bytes into the object. |
| `Program_var_0`, `global_403004` | A variable of a standard module, by its place in the data of the module `Program` or by its address. |
| `tmp1` | Machine code only: a value that the program computed and kept without a variable of its own, or never used. |

The type comes from the records of the file or from the code of all procedures. Without evidence the line reads `As Variant ' type not known` and has the flag `incomplete-declaration`. `Option Compare Text` is printed when the machine code of a module compares text that way. When a module seems to do both, there is no such line and its text comparisons have the flag `unproven-line`.

Lines read from P-Code carry a few more marks.

| Mark | Meaning |
|---|---|
| `Option Compare Text`, `Option Base 1` | Not recorded in the file, but all comparisons and `Array` calls of the module work that way. When some comparisons ignore case and others do not, a comment says so and the lines that ignore case get an `unproven-line` flag. |
| `7&`, `0.1!`, `CByte(7)` | The type of a constant that goes into a Variant, written only where the plain number would have another type. |
| `arg_C: Double or Date` | The types the code leaves open for a parameter or for the result (`result`). The declaration uses the first one and gets an `incomplete-declaration` flag. |
| `ByVal` in the call of a Declare function | The argument is passed by value. Without the mark its address is passed (ByRef). |

## Automatic changes

A rule applies only when all its conditions hold. Every changed line is listed in `changes.csv`.

| Rule | Condition |
|---|---|
| `declared-signature` | The argument size in the type record or event description equals the argument size of the procedure. If the last line (`End Sub` and the like) changes too, it has a row of its own. |
| `parameter-name` | The declaration above was confirmed, so `arg_8` in the body becomes the declared name. |
| `form-retry`, `form-codepage` | A second reading of the form keeps the same controls and has fewer errors. |
| `handler-table`, `handler-number` | The error record of the procedure names the target of each `On Error` line. With several handlers, every number is looked up on its own. |
| `handler-label`, `insert-label`, `label-address` | A label is placed on, or renamed to match, the line at the target address. |
| `line-number` | A number in the line table belongs to exactly one statement. When the code cannot tell an `Exit` from the statement after it, the number is printed on the `Exit` with an `unproven-line` flag. The others stay in `labels.csv` as `not-placed`. |
| `control-member`, `single-type-alias` | The class of the control is known and the member number matches its type information. |
| `split-frame` | A conditional jump lies between the pushes and the call, and the stack is the same on both sides. The line of question marks becomes the call. |
| `manual-review` | An edit supplied through `--edits`. The line gets a `recovered-edit` flag. |

## Transactions and branches

- `evidence` in `transactions.csv` says why a line counts as a transaction. A slot number alone is never enough.

  | `evidence` | Meaning |
  |---|---|
  | `name-and-offset` | The name and the call slot agree. |
  | `offset-conflict` | The type of the object is known, but the name and the slot differ. The line has the flag `transaction-offset`. |
  | `type-unknown` | The type of the object is not known, so the slot could not be checked. |
  | `name-only` | The slot could not be read. |
  | `text-only` | An SQL text contains `BEGIN TRAN`, `COMMIT` or `ROLLBACK`. `action` starts with `sql-`, and paths do not use these rows. |

- `paths.csv` lists every action that can follow each `BeginTrans` inside the same procedure. `routes.csv` holds one route per action. The search stops at 100,000 states per start and 16 nested `GoSub` calls.
- `receivers.csv` shows where the object of a call is stored. The same storage can hold another object later.
- Paths taken on errors, effects in other procedures and the state of the database are outside these tables.
- `index` in `switches.csv` is a position in the jump table. It can differ from the `Case` value in the source.

## Apply reviewed corrections

An edit applies only if the input, the engine, the procedure address, the body line, the instruction address and the hash of the original line all match. The bundled example is enough to try it.

```sh
node bin/vb6-recovery.mjs demo --out pass1.recovered
```

Save this as `prepare-edit.mjs`, outside the result folder.

```js
import fs from 'node:fs';
const read = name => fs.readFileSync('pass1.recovered/' + name, 'utf8');
const run = JSON.parse(read('run.json'));
if (run.sample !== 'pcode') throw Error('Demo only');
// The bundled example has no quoted fields, so a plain split is enough here.
const rows = read('evidence/lines.csv').trim().split('\r\n').slice(1).map(row => row.split(','));
const [procedure, , , , ordinal, va, , , before] = rows[0];
const edit = { procedure, line: Number(ordinal), va, before, text: "var_14 = 42 ' reviewed" };
const doc = { schema: 'vb6-recovery/edits/1', input: run.input, engine: run.engine.sha256, edits: [edit] };
fs.writeFileSync('edits.json', JSON.stringify(doc, null, 2), { flag: 'wx' });
```

```sh
node prepare-edit.mjs
node bin/vb6-recovery.mjs demo --edits edits.json --out pass2.recovered
node bin/vb6-recovery.mjs compare pass1.recovered pass2.recovered
node bin/vb6-recovery.mjs verify pass2.recovered
```

In a real result, expand the edit record under a line in the report to get an entry in the same form. Add only what you have confirmed to the `edits` array. One line can only be replaced with one line. Limits: 16 MiB, 20,000 edits, 4,000 characters per line.

## Verify and compare

`verify` recalculates the file list and hashes, table rows, procedure ranges and hashes, report anchors, character conversion and totals. It names the files that changed, disappeared or were added, and empty folders that were added. If there is a ZIP it is built again and compared. If the result was made with `--zip` and the ZIP is gone, it says so. On Windows it waits up to 20 seconds in total for files that another program holds, and then names the file. An unpacked archive can be verified too, as long as the hidden `.gitignore` is still there. It does not look at NTFS alternate data streams, which is extra data that Windows can attach to a file. `SHA256SUMS` is not signed, so keep a copy elsewhere if you need to prove later that nothing changed.

`compare` verifies both folders first and requires the same input. It lists the procedures that were added, removed or changed. Every difference is the second folder minus the first:

- For the whole result: question marks (`unknownDelta`) and procedures to check, which are those with a level 2 or 3 flag (`flaggedDelta`).
- For each changed procedure: question marks (`unknownDelta`), kinds of flags (`flagsDelta`) and its rows of level 2 or 3 in `issues.csv` (`reviewRowsDelta`).
- `flags` counts the procedures that have more (`up`), fewer (`down`) or as many (`same`) such rows as before.

Folders made by an earlier version can be compared as well.

## Exit codes

| Code | Meaning |
|---:|---|
| 0 | Done. Flags can remain. |
| 1 | Problem with the input, a library, a path, an edit file, the time limit or processing. Also when the result is complete, but the folder could not be renamed (`PUBLISH`) or the last check did not finish. The result is not deleted, and the message gives its location. If the ZIP or `SHA256SUMS` could not be finished, the message says that the folder cannot be verified, and to delete it and run again. |
| 2 | Wrong argument or option |
| 3 | Verification or comparison failed |
| 4 | A result exists, but a body failed or no procedure was found. With `--strict` also for flags, form warnings and conversion losses. |
| 130 | Stopped by the user |

With `--json` an error is one line: `{"ok":false,"code":…,"error":…}`. `kept` is the folder of a complete result, `unfinished` a working folder that could not be removed. Each appears only when it applies.

## Limits

Input 256 MiB, 64 MiB per type library and 512 MiB in total, output 1 GiB without the ZIP, 1,200 seconds (`--timeout` 10 to 7,200). They keep a damaged file from blocking the computer. They are not a sandbox for malicious files.

## Evidence tables

There are <!-- count:tables -->36<!-- /count -->. A table without rows holds only its header.

<!-- tables:start -->
| Table | Contents | Columns |
|---|---|---|
| `rounds` | Condition, candidate count and related tables of each review filter | round, mode, subject, subjectKo, candidates, selectors, tables |
| `objects` | Forms, classes and modules with their procedure and control counts | object, kind, file, originalName, descriptor, methods, controls, procedures, formErrors, partialControls |
| `procedures` | Address range, kind, flags and body hash of each procedure | procedure, file, start, end, name, kind, mode, instructions, blocks, findings, unknownArguments, hash |
| `lines` | Which raw line and which instruction each reviewed line comes from | procedure, file, rawLine, reviewLine, bodyLine, va, block, kind, before |
| `blocks` | Instruction blocks and the places they can continue to | procedure, start, last, kind, instructionCount, offset, length, targets, tail |
| `switches` | Bounds, default and targets of native jump tables | procedure, jump, compare, guard, fallback, index, byteMap, slot, pointer, target |
| `receivers` | Storage behind the object of each database call | procedure, va, storage, mode, loads, vtableLoad, receiverPush |
| `routes` | Routes that start at a transaction and how they end | procedure, begin, outcome, last, blocks, path |
| `gaps` | Bytes the control flow does not reach, and what they are | procedure, start, end, offset, bytes, sha256, kind, candidateBytes, tableBytes, candidateInstructions |
| `gapInstructions` | A linear reading of those bytes, not confirmed as an execution path | procedure, rangeStart, va, offset, length, mnemonic, runtime |
| `calls` | Calls the engine linked directly | procedure, site, target, class |
| `members` | Names, slots and addresses of public methods and fields | object, category, name, slot, target, field |
| `resolved` | Member numbers replaced with names, with the basis | procedure, file, line, va, slot, member, type, basis |
| `bindings` | Event procedures checked against type information | procedure, classGuid, eventSlot, shift, actualArguments, libraryArguments, proposed, verdict |
| `events` | Control events and the procedures that handle them | object, control, array, slot, name, stub, handler |
| `controls` | Name, class, array index and event count of each control | object, name, class, library, controlId, array, fieldOffset, events |
| `layout` | Position and size on screen | object, control, class, index, left, top, width, height, partial, properties |
| `pictures` | Type, size and hash of embedded pictures | object, control, property, mime, file, bytes, sha256 |
| `declarations` | External functions used through Declare | entry, library, member |
| `forms` | Second reading of a form compared with the first | file, variant, controlsBefore, controlsAfter, errorsBefore, errorsAfter, partialBefore, partialAfter |
| `components` | Referenced ActiveX components and matching type information | index, guid, library, filename, matchedLibrary |
| `libraryNames` | Procedure names changed by type information | procedure, before, after, result |
| `issues` | Flagged lines. One line can appear more than once | procedure, file, line, va, kind |
| `changes` | Rule and hashes before and after for each changed line | procedure, file, rawLine, reviewLine, va, rule, before, after |
| `alternatives` | Other readings that were not applied | procedure, file, reviewLine, va, predecessor, basis, beforeCount, afterCount, bodyLine, before, proposedText |
| `arguments` | Calls confirmed to have no arguments | procedure, file, line, va, countSite, member, cleanupBytes, headerWords, basis |
| `handlers` | Error records and their destinations | procedure, loadSite, descriptor, flags, number, target, label, verdict |
| `labels` | Address and basis of each label used by GoTo or On Error | procedure, line, va, kind, destination, basis |
| `transactions` | Begin, commit and rollback calls with their basis | procedure, file, line, va, block, receiver, action, slot, evidence, storage |
| `paths` | Possible next actions after each transaction start | procedure, begin, line, receiver, possibleNext, nextAddresses, visitedStates, storage, observed |
| `encoding` | Lines the legacy character set cannot represent | file, line, codepage |
| `prototypes` | Declared name, parameters and return type, with the basis | procedure, kind, scope, name, parameters, returns, basis |
| `signatures` | Argument size, event arguments and inferred owner | procedure, argumentBytes, eventArguments, aliases, inferredOwner |
| `usage` | Lines found for each filter topic | procedure, line, va, topic |
| `manualChecks` | Places for a person to check, with suggested tests | procedure, file, line, reason, beforeAction, expectedEvidence |
| `diagnostics` | Warnings and errors reported while reading the file | source, object, message |
<!-- tables:end -->

`diagnostics.csv` holds the original text of every name that was changed because VB does not allow it. `originalName` in `objects.csv` is the name in the file. For a module name that cannot be a file name, such as `Resources` or `Con`, only the file name differs and `VB_Name` stays.

# 28 review filters

[English guide](english.md) · [Output and verification format](english-format.md) · [한국어](recovery-28.md)

Extraction runs once. A filter selects the procedures to read together from that one result. The filters are not steps to run in order, so use only the numbers you need. The numbering follows the order in which real VB6 programs were checked over several recovery rounds. No code, screen names or data from those programs is included.

Pick a number in `index.html` to list its procedures and evidence tables. To check a month-end total, use filter 15 for the procedures that handle dates, then filter 22 for the ones with transactions or with calculations on record fields. A total that the SQL itself calculates is not counted as a calculation.

- **Read from the file** (`inventory`): structure, addresses and hashes taken from the binary.
- **Changed only on evidence** (`guarded`): the review copy already contains changes whose evidence agreed. Check the places that still carry a flag.
- **Needs a person** (`review`): the filter only selects related procedures. Whether a business rule or a formula is right needs separate evidence.

`evidence/rounds.csv` lists the condition, the number of candidates and the tables for each filter. One matching term is enough. `a+b` needs both. `!` is a flag, `@` a property such as calls, events, transactions or parameters, `*` everything, and any other word a topic found in the code. The definition is in [rounds.mjs](../lib/rounds.mjs).

Zero candidates does not mean that the program lacks the feature. Names may be gone or calls may be indirect. A procedure can appear under several filters, so do not add the counts up as progress.

## 01–07 · Project and calls

| No. | Kind | What to check |
|---|---|---|
| 01 | Read | Native or P-Code, character set, number of forms, classes and modules. `encoding` lists the characters that did not convert. |
| 02 | Changed | Error handler destinations. Native code is linked through the number and address in the procedure's error record, P-Code through the address in the instruction. An `error-handler` flag marks a destination that could not be confirmed. |
| 03 | Read | Database calls and transactions. `transactions` lists begin, commit and rollback, `paths` the ways that end without either. |
| 04 | Changed | Control arrays and grid cells. `resolved` gives the basis of a member name, `layout` the position on screen. |
| 05 | Changed | Branches and calls inside a form. A `branch-target` flag marks a destination that could not be confirmed. |
| 06 | Person | Order of string concatenation, empty strings, separators, quoting. |
| 07 | Changed | Procedures with parameters and calls with missing arguments. `prototypes` gives the basis for names, types and ByVal/ByRef. |

## 08–14 · Branches, types and events

| No. | Kind | What to check |
|---|---|---|
| 08 | Person | Which value each branch stores in a form variable, and which write comes last. |
| 09 | Read | Procedures with an empty body or with instructions that could not be translated. `gaps` and `gapInstructions` show the remaining bytes. Ordinary cleanup code is marked `cleanup-range` and is not listed here. |
| 10 | Person | Array dimensions and bounds, empty arrays and arrays with one element. |
| 11 | Changed | Event names and arguments. `generated-event` marks an event without a confirmed name. |
| 12 | Read | Routines called from several places, and external references. Calls decided at run time can be missing. |
| 13 | Read | Calls by name and 32-bit external libraries. |
| 14 | Person | Whether messages and status text are still right after a failure. |

## 15–21 · Calculation and screens

| No. | Kind | What to check |
|---|---|---|
| 15 | Person | Month start and end, leap days, and dates that depend on the regional settings. |
| 16 | Person | Allocation and grid writes with division or rounding. Work out examples with zero, ties and remainders by hand. |
| 17 | Person | Calculations that call other routines: units and types of the arguments. |
| 18 | Person | Calendar position, focus changes, state before and after printing. |
| 19 | Person | Recordset fields against report cells, Null and empty rows. |
| 20 | Person | Which branch a button takes and what it hides or enables. |
| 21 | Person | Whether the value shown differs from the value stored, and where input is rejected. |

## 22–28 · Before migration

| No. | Kind | What to check |
|---|---|---|
| 22 | Person | Order of saves and totals inside a transaction, and what remains after a failure halfway. |
| 23 | Person | No rows, one row, the edge of a batch, the same key twice. |
| 24 | Person | A workbook that does not open, an empty sheet, chart ranges, cleanup at the end. |
| 25 | Person | Data types used for quantities, places that mix numbers and text, accumulation in loops. |
| 26 | Person | Order of division and rounding, remaining quantity, waiting time. |
| 27 | Changed | Which control a property belongs to. `inferred-member` marks a name taken from the way a variable is used. |
| 28 | Read | Total procedures, paths and checksums. Plan the tests from `manualChecks`. |

## Decide the expected result separately

Running the recovered formula again to get the expected value repeats the same mistake. Take the expected value from a specification, the original source or an approved result first. For example, make the first save succeed and the second one fail, write down what should remain, then compare.

If one path from a `BeginTrans` reaches `CommitTrans` and another reaches `RollbackTrans`, `paths.csv` shows `commit|rollback`. This table alone does not cover paths taken on errors, the same connection under another name, effects in called procedures or the state of the database.

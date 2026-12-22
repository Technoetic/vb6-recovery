# Accuracy measurement

`measure.mjs` compares recovered trees with the original Visual Basic source of 30 small programs
(ATRAPSLLC/visualbasic-rs, Apache-2.0, commit and blob ids in `programs.json`). The programs and their sources are not
part of this repository. CI checks them out, reads them as bytes and never starts them.

```
node test/corpus/recover-all.mjs <samples> <recovered-root>      # CI only: needs the compiled samples
node test/corpus/measure.mjs <recovered-root> <sources-root> [--program NAME] [--show N] [--json FILE] [--summary FILE] [--check]
```

`--check` compares the totals with `floor.json` and ends with exit code 1 when one of them is worse. The number of source
statements is fixed there too, so that a change of the parser cannot drop statements unnoticed.

## What the numbers mean

A statement is one logical source line after the splitting described below. Block lines (`If`, `Else`, `End If`, `Do`,
`Loop`, `Next`), labels that something jumps to and source line numbers count as statements, because a wrong place
changes the program. Declarations (`Dim`, `Static`, `Const`, `Type`, `Declare`) do not count as statements; the types of
variables are measured on their own, see below.

| Word | Meaning |
|---|---|
| exact | Equal after normalisation, names included. |
| renamed | Equal, but a name that the file does not hold differs. The renaming is one to one. |
| equal | exact + renamed, as a share of the source statements. This is the headline share. |
| different | Both sides have a statement in this place and they do not agree. |
| missing | Only the source has it. |
| invented | Only the recovered text has it. |
| silent | different, missing or invented without a flag of level 2 or 3. This is the number that has to reach zero. |
| flaggedEqual | Equal although the line is flagged: the price of caution. |

A `different` or `invented` row is flagged when that recovered line has a flag of level 2 or 3 in `evidence/issues.csv`.
A `missing` row is flagged when a line between its nearest matched neighbours has one, or when the procedure header has a
level 3 flag, `empty-body` or `unmapped-range`. Levels come from the tree's `run.json`, otherwise from `lib/flags.mjs`.

Signatures are compared per field: kind, parameter count, names, types, passing (`ByVal`, `ByRef`, `Optional`,
`ParamArray`), default values and result. Each field is exact, different or unknown (the recovered text does not say).
A missing parameter name alone does not make a signature unknown.

## Types of variables

Every local and every module variable of the source is looked up under the name that the aligned statements gave it.

| Word | Meaning |
|---|---|
| exact | The same type, array or not, and the same length of a fixed string. |
| unknown | The recovered declaration says that it does not know: a remark such as `' or Date` that names the right type, `type not proven`, `class not recorded` for an object, `element type not recorded`, or `record of 32 bytes` when the `Type` of the source has that size. |
| different | Another type, or no declaration. A name without a declaration is a Variant. |
| absent | No recovered statement uses the variable: the source declares it and never uses it, every statement with it differs, or optimised native code has no place for it. Not counted as wrong. |
| silent | different, without a remark in the declaration and without a flag of level 2 or 3 on that line. |
| own | Only the recovered text declares the variable: no source variable got this name. The source has nothing to compare it with. |
| ownSilent | An own variable whose type cannot hold what the recovered text assigns to it (`Dim var_74 As Single`, then `var_74 = F()` with a function that returns a Long), without a remark in the declaration and without a flag of level 2 or 3 on that line. |

What an own variable gets is judged by the declared types of the recovered text: names, function results, literals and
calculations with them, in assignments and as the first and last value of a `For`. Every value of that type has to fit: a
Single holds an Integer but not every Long, a Double no Currency, a Date no Double, a String no number. A literal is
judged by its value. A Variant and an unknown type prove nothing.

These numbers are in the JSON result as `variables`, per program and per mode. `ownSilent` is part of `silentDifferent`, which
`maxSilentVariables` in `floor.json` limits.

## The same programs in npm test

`exports/` holds, for each of the 30 programs, what the recovery reads of it, as text: the project tables, the bytes of the
P-Code procedures with their constants, or the decoded instructions of native code, and the parsed type library. No program is
in it. `export.mjs` writes these files in CI from the compiled samples; the Accuracy workflow stops when they are out of date.
`recovered/` holds the source that this version recovers from them and a hash of every evidence table.

`npm test` recovers all of them again and names the first line that is not the same. A change is not an error by itself. After
one that you want, write the new text and read the difference before you commit it:

```
node test/corpus/replay.mjs --update
git diff test/corpus/recovered
```

The exports and the recovered text come from ATRAPSLLC/visualbasic-rs, `tests/fixtures` (Apache-2.0, see `THIRD_PARTY.md`).

## Matching

Procedures are matched inside the same object: first by name and kind; then by the source position that P-Code names
carry (`Proc_<object>_<index>_<va>`, where Declare statements come first), by the slot of an implemented interface, or,
in native code, by address order between two named neighbours when both sides have the same number of unnamed
procedures. Content is never used. What stays unmatched counts as missing or invented in full. It counts as flagged only
when the recovered procedure is itself flagged as having no confirmed name or owner.

Statements are aligned in order with a dynamic program that prefers equal statements. Names are then settled by the
aligned statements: one source name, one recovered name, in both directions. A statement that breaks this is `different`.

## Normalisations

Applied to both sides. Each is something the compiled file cannot hold, or two spellings that behave the same.

1. Letter case, spacing, line continuations, comments, colon-separated statements, `Let`, `Call`, `Me.`, a module name
   before its own member, the library name before a type (`VBA.Collection` = `Collection`; two different names never match).
   An `OLE_` type (`OLE_COLOR`, `OLE_XPOS_CONTAINER`, …) is the basic type it stands for.
2. A single-line `If` is a block `If`. `Else` followed by one `If` is `ElseIf`.
3. Constants: names from `constants.json` (only those the 30 programs use), the program's own `Const` and `Enum`, `True`
   and `False` become values. Number spelling (`&H`, `&O`, type suffixes, exponents) and `#dates#` become numbers.
   `+ - * / ^` and the sign on two literals are calculated. A conversion of
   a constant that keeps the value is a constant of that type: `CByte(7)`, `CLng(7)` = `7&`.
   Two constants have to have the same value. `0.1!` is the Single nearest to 0.1, so `d * 0.1!` is not `d * 0.1`. Only where the
   place is known to be a Single (a Single variable, property or parameter), real constants with the same nearest Single are
   equal. Integer constants have to be equal everywhere: `16777217` is never `16777216`.
   The type of a constant counts where it stays visible: stored in a Variant, passed as a Variant (also to a member that is
   called late), in a calculation with a Variant, and where it decides how a calculation is done (`i * 200&` is a Long
   calculation, `i * 200` an Integer one). `7` is Integer, `70000` and `7&` Long, `1.5` Double, `1.5!` Single, `1.5@` Currency; a
   named constant has the type of its declaration, an `Enum` member and a `vb` constant are Long.
4. Type suffixes on names and string functions (`Left$` = `Left`).
5. Parentheses that only group. Around a single variable argument they pass a copy, and are kept.
6. `ByVal` in a call, except in a call of a `Declare`d function whose declaration does not say it: `CopyMemory a, ByVal b, 4`
   passes another address than `CopyMemory a, b, 4`. The recovered text may say it in the call or in the declaration.
   Empty arguments at the end of a call, `()` without arguments, the dimension 1 in `LBound(x, 1)`.
7. The default member of a form control (`Text1` = `Text1.Text`, `Label1` = `Label1.Caption`, according to the control's
   class in the form) and `.Item(x)` of a local Collection.
8. `While`/`Wend` = `Do While`/`Loop`. `Until c` = `While Not c`. `Not` before a comparison reverses the comparison; `Not Not`
   on a Boolean disappears. All this only where the declared types of the source rule out Null, see below. `Step 1` and the variable after `Next` may be left out; a wrong variable after `Next` is an error.
9. `Select Case x` is an assignment to a hidden variable followed by `If`/`ElseIf`; `Case a, b` is `Or`, `Case a To b` is
   `>= a And <= b`.
10. `With x` puts `x` before every member that starts with a dot, when `x` is a variable, an element of an array or of a
    Collection, or a chain of properties. Any other `x` (a function, `New`) is evaluated once: it is an assignment to a hidden
    variable, which counts as a statement. The recovered text may name that variable: `Set var_8C = Fn(1)`, then `var_8C.Add 1`.
11. Jumps: a `GoTo` to the place just after a loop is `Exit For`/`Exit Do`; `Do` with `If c Then Exit Do` as its first or last
    statement is `Do While`/`Loop While`; a label, an `If` and a `GoTo` back to the label is `Do While`; `If c Then GoTo L` with
    `L` further on in the same block is `If Not c`. Labels that nothing jumps to are dropped.
12. `Debug.Print` and `Debug.Assert` are not compiled. They are removed and counted as `droppedByCompiler`.
13. Conversions (`CLng`, `CStr`, …) that only one side writes, on either side: accepted only where the declared types of the
    source make them the same. That is the case when the operand has that type already, when the whole value goes to a
    place of that type (assigned variable or property, `ByVal` parameter, argument of a runtime function, loop bound, array
    index, condition), and when the operation converts this operand to that type by itself (`n * d` with a Long and a Double,
    `CStr` in front of or after `&`; a Date is calculated as a Double). `CInt(n / 3) * 3` is not `n / 3 * 3` and
    `CByte(n) > 300` is not `n > 300`. A variable handed to a `ByRef` parameter never equals its conversion, which is a copy.
    An unknown type is not accepted. `types.mjs` holds the types of operations, runtime functions and control properties.
    `Int` and `Fix` of a Byte, Integer or Long are that number; the compiler drops them.
    Two different conversions never match. Rows equal on this ground are counted as `conversions`.
14. Names the file does not hold: locals, labels, module variables, fields of a `Type` and procedures without a recorded
    name. A parameter `arg_<hex>` must be at the frame offset that the declaration gives, a field `m_<hex>` at its offset in
    the `Type`, and a procedure must be the one matched above. In a standard module, a Function that returns a Variant
    receives the address of its result first, so its parameters start 4 bytes later.
15. `Exit Sub`, `Exit Function` and `Exit Property` are one statement. A wrong procedure kind shows in the signature.
16. A `Declare` is known by its `Alias`. `ReDim a(n)` is `ReDim a(0 To n)`. `ReDim` and `Erase` of several arrays are one
    statement each.
17. Optional arguments that the compiler fills in for runtime functions (`Replace`, `InStr`, `Split`, `Format`, … ; the list is
    `FILLED` in `vbtext.mjs`) are written out. The compare argument follows the file's own `Option Compare`.
18. `Me.Print x` = `Print x`. `Print #1, x` stays another statement than `Print 1, x`.

Not normalised, because the program behaves differently:

- A condition with a Variant or with a part of unknown type can be Null, and Null is neither True nor False. `Do Until v > 3` goes
  on with Null, `Do While v <= 3` ends, so they are different. The same holds for `If v > 3 Then GoTo L` against `If v <= 3 Then`,
  for `Until c` against `While Not c`, and for `Not (v > 3)` against `v <= 3`. With known types other than Variant they are equal.
- A `Static` local never equals a `Dim` local. It may be a module variable in the recovered text, which lives as long.
- When `Option Compare` of a module differs, every statement of the module that compares texts is `different`: `= <> < > <= >=`
  and `Case` with a String, a Variant or an operand of unknown type on both sides, `Like`, and `InStr` or `StrComp` without a
  compare argument. A comparison with a number is not affected.

## Known limits of the comparison

- `With x` over a variable or a chain of properties is written out even when the block gives `x`, an index or a property another
  value. A Property Get runs once in the source and may run several times in the recovered text; that is not reported either.
  A name without arguments that is not declared in the program counts as a variable.
- The rules for Null and for constants are strict on purpose. `Not (v > 3)` and `v <= 3` are both Null for Null and count as
  different all the same; so do `0.1!` and `0.1` in a Currency place, where both become 0.1. `Left$` and `Left` are one function here, so
  `Left(v, 1)` can be Null.
- An own variable is checked against assignments only: `Input #`, `Get` and a `ByRef` argument are not looked at. An undeclared name
  is a Variant and is not counted as own.
- A local that occurs in one statement only can be any local of the procedure.
- The types of operands come from the source on both sides. A recovered variable of a wrong type shows under
  "Types of variables", not in the statements that calculate with it.
- The type of a constant is not compared where the type of the place is unknown: members of library classes and of controls,
  `Print`, `Write` and `RaiseEvent`. `DefInt` and its relatives are not read.
- A type from the source is the only judge of a Variant. The recovered remark `' or Date` counts as unknown, not as exact.
- Declarations of a `Type`, an `Event` and a `Declare` are not compared, except for the size of a record.
- A reason for a difference (`reason` in the JSON result) is the first one found in the statement, not all of them.
- Which statement of several equal ones is missing is not always certain; the count is.
- A source line that is equal is not proof of equal behaviour in every environment.

`test/accuracy.test.mjs` feeds the comparison known errors and requires that each one is reported.

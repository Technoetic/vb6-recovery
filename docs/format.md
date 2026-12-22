# 출력과 검증 형식

[처음으로](../README.md) · [28가지 검토 필터](recovery-28.md) · [English](english-format.md)

## 결과 폴더

| 위치 | 내용 |
|---|---|
| `index.html`, `viewer/` | 브라우저로 여는 검토 화면. 검색, 필터, 소스 행 이동, 반영하지 않은 다른 해석. 인터넷 연결이 필요 없습니다. |
| `run.json` | 실행 정보. 입력의 SHA-256, 엔진 버전과 해시, 문자셋, 사용한 형식 라이브러리의 해시, 표별 행 수, 표식 수 |
| `inventory.json` | 객체와 프로시저의 주소, 소스 범위, 본문 해시, 표식, 필터 번호 |
| `raw-utf8/` | 해석 직후의 코드. 고치기 전 상태를 비교할 때 봅니다. |
| `review-utf8/` | 근거가 있는 보정과 사람이 승인한 수정을 반영한 코드. 읽을 때는 이 폴더를 봅니다. |
| `vb6-<codepage>/` | `review-utf8/`을 옛 문자표로 바꾼 사본과 `Project.vbp`. 바꾸지 못한 글자는 `encoding.csv`에 있습니다. |
| `resources/` | 폼에 든 그림의 바이트 사본(`.bin`). `.frx`로 다시 묶지는 않습니다. |
| `evidence/` | 근거 표. UTF-8(BOM) CSV이며, 스프레드시트가 수식으로 읽을 수 있는 자리(값의 처음과 세미콜론 뒤)에는 작은따옴표를 붙입니다. 그 자리의 작은따옴표를 하나씩 빼면 원래 값이 됩니다. |
| `SHA256SUMS` | 결과 파일의 목록과 SHA-256. 이 파일 자신과 ZIP은 빠집니다. |
| `recovery.zip` | `--zip`을 쓸 때만 생깁니다. 그때 `run.json`의 `zip`은 `true`입니다. |

주소는 `0x`와 대문자 16진수 8자리입니다. 프로시저는 이름이 겹칠 수 있으므로 진입 주소(`procedure`)로 구분합니다. 줄 번호는 1부터 셉니다. 줄 끝은 CRLF입니다.

복원하는 동안에는 결과 폴더 옆에 이름이 `.vb6-<프로세스 번호>-`로 시작하는 폴더를 만들어 쓰고, 끝나면 이름을 바꿉니다. 실행 중인 복원이 없는데 이런 폴더가 남아 있으면 창을 닫는 등의 이유로 중간에 끊긴 것입니다. 결과가 아니므로 지워도 됩니다. 같은 자리에서 다시 복원하면 그 이름을 한 줄로 알려 주고(`--json`에서는 `interrupted`), 프로그램이 직접 지우지는 않습니다. 안에 `run.json`이 있는 폴더는 분석을 마친 뒤 끊긴 것이라 알려 주지 않습니다. 필요 없으면 직접 지웁니다. 다만 프로그램이 `The result is kept in`(`--json`에서는 `kept`)이라고 알린 폴더는 지우지 마세요. 다 만든 폴더의 이름을 바꾸지 못했거나 마지막 확인을 끝내지 못한 경우입니다. 다음에 할 일도 그 메시지에 있습니다.

## 표식

| 단계 | 할 일 |
|---:|---|
| 3 | 그대로 쓰면 안 됩니다. 빠진 값이나 옮기지 못한 명령이 있습니다. |
| 2 | 쓰기 전에 확인합니다. 추정이 들어 있거나 확인하지 못한 코드가 있습니다. |
| 1 | 참고입니다. 이유를 아는 자리입니다. |

`run.json`의 `flagged`는 2단계나 3단계 표식이 있는 프로시저 수, `noted`는 1단계만 있는 프로시저 수입니다. `flaggedDeclarations`는 첫 프로시저 위의 선언 가운데 2단계 표식이 있는 줄 수입니다. `--strict`는 `flagged`나 `flaggedDeclarations`가 0이 아니면 종료 코드 4를 냅니다. 표식이 없다고 해서 원본과 같다는 뜻은 아닙니다. 공개 프로그램에서 표식 없이 틀린 비율은 [첫 화면의 정확도 표](../README.md)에 있습니다.

<!-- flags:start -->
| 단계 | 표식 | 뜻 |
|---:|---|---|
| 3 | `decompile-failed` | 본문을 만들지 못했습니다. |
| 3 | `decode-warning` | 명령을 읽는 중에 문제가 있었습니다. |
| 3 | `untranslated-instruction` | 소스로 옮기지 못한 명령입니다. 이름과 주소를 주석으로 남겼습니다. |
| 3 | `unknown-argument` | 값이나 인수 자리에 물음표가 남았습니다. |
| 3 | `unresolved-expression` | 풀지 못한 식이 남았습니다. |
| 3 | `register` | 식에 CPU 레지스터 이름이 남았습니다. |
| 3 | `branch-target` | 이동할 자리의 레이블이 없거나 둘 이상입니다. |
| 3 | `lost-branch` | 분기표나 GoSub가 있는데 소스에는 나타나지 않았습니다. 갈래들이 차례로 이어져 보입니다. |
| 3 | `duplicate-label` | 같은 이름의 레이블이 둘 이상입니다. |
| 3 | `encoding-loss` | 이 행을 옛 문자표로 옮길 수 없습니다. UTF-8 사본을 쓰세요. |
| 2 | `missing-line-number` | 기록된 행 번호를 놓을 자리를 정하지 못했습니다. Erl이 그 번호를 돌려줄 수 있습니다. |
| 2 | `dispatch` | 멤버 이름을 확정하지 못했습니다. |
| 2 | `error-handler` | 오류 처리 목적지를 확정하지 못했습니다. |
| 2 | `empty-body` | 복원된 문장이 없습니다. 명령 기록을 확인하세요. |
| 2 | `engine-helper` | 컴파일러 보조 함수가 그대로 남았습니다. |
| 2 | `unmapped-range` | 흐름으로 도달하지 못한 코드가 있습니다. |
| 2 | `owner-guess` | 속한 파일을 배치 순서로 추정했습니다. |
| 2 | `missing-owner` | 속한 객체를 찾지 못했습니다. |
| 2 | `duplicate-name` | 한 객체의 두 프로시저나 프로젝트의 두 모듈이 같은 이름을 씁니다. 뒤에 나오는 모듈은 이름 끝에 번호를 붙였습니다. |
| 2 | `generated-event` | 이벤트 이름을 확정하지 못했습니다. |
| 2 | `inferred-member` | 형식 기록이 아니라 앞뒤 문맥으로 정한 멤버 이름입니다. |
| 2 | `transaction-review` | 커밋이나 롤백 없이 끝나는 경로가 있습니다. |
| 2 | `transaction-offset` | 거래 호출의 이름과 호출 자리가 다릅니다. |
| 2 | `embedded-control` | 이름이나 행에 쓸 수 없는 문자(제어 문자 등)가 있었습니다. 그 자리에 빈칸, 밑줄이나 U+FFFD를 적었습니다. 글자로 시작하지 않는 이름에는 앞에 n을 붙였습니다. |
| 2 | `recovered-edit` | 사람이 고친 행입니다. 다른 사람이 확인해야 합니다. |
| 2 | `incomplete-declaration` | 매개변수나 반환값, 변수의 형식을 정하지 못했습니다. |
| 2 | `unproven-line` | 기계어를 다르게 읽을 수 있거나, 기계어와 이 줄이 서로 맞지 않습니다. |
| 1 | `inferred-declaration` | 파일에 기록이 없는 선언입니다. 형식은 명령의 쓰임으로 정했고 공개 범위는 알 수 없습니다. |
| 1 | `cleanup-range` | 임시 값을 해제하는 컴파일러 정리 코드입니다. |
<!-- flags:end -->

### 표식이 없어도 다를 수 있는 곳

지금까지 확인한 경우입니다. 이것이 전부라는 뜻은 아닙니다.

| 어디 | 무엇이 다른가 |
|---|---|
| 형식을 정하지 못한 변수 | 표식은 선언(`' type not known`)에만 있습니다. 그 변수로 계산하는 줄에는 표식이 없지만, 원본의 형식에 따라 계산 결과가 다를 수 있습니다. |
| 네이티브 코드의 `Single` 상수 | 형식을 모르는 변수에 넣은 값은 비트 그대로 정수로 나올 수 있습니다. `x = &H40000000&`는 `x = 2!`일 수 있습니다. |
| `Variant`에 넣는 정수(P-Code) | `v = CLng(i) And 2`가 `v = i And 2`로 나옵니다. 값은 같고 `VarType(v)`만 다릅니다. |
| 런타임 함수와 이름이 같은 `Declare` | `Beep`처럼 이름이 같으면 두 호출이 같은 글자로 나옵니다. 프로시저와 이름이 같을 때는 `VBA.Beep`으로 구분합니다. |
| 네이티브 코드의 한 바이트 계산 | 1바이트로 계산해 넘친 값을 분기 뒤에서 4바이트로 쓰면 넘침이 글에 나타나지 않습니다. 임의로 만든 기계어에서 찾은 경우이고 VB6 프로그램에서 본 것은 아닙니다. |
| 네이티브 코드의 재확인 | 복원한 줄을 명령과 한 번 더 대조하지만 모든 차이를 찾지는 못합니다. 예를 들어 덧셈과 뺄셈은 같은 종류로 셉니다. |

## 한 줄의 근거를 따라가기

1. `issues.csv`나 검토 화면에서 프로시저 주소, 파일, 행을 찾습니다.
2. `lines.csv`의 `reviewLine`이 그 행입니다. 같은 행의 `rawLine`은 고치기 전 줄, `va`는 원래 명령의 주소, `block`은 명령 묶음입니다. `bodyLine`은 선언 줄과 끝 줄을 뺀 본문 순번입니다.
3. 줄이 바뀌었으면 `changes.csv`에 규칙과 전후 해시가 있습니다. `rawLine`이 비어 있으면 새로 넣은 레이블입니다.
4. 다른 해석이 있으면 `alternatives.csv`에 있습니다. 물음표가 적다고 맞는 해석은 아니므로 자동으로 반영하지 않습니다.
5. 실행 순서는 `blocks.csv`의 `start`와 `targets`로 따라갑니다. `gaps.csv`는 흐름으로 도달하지 못한 구간입니다. `fill-pattern`은 채움 바이트, `table-and-fill`은 분기표와 채움 바이트, `cleanup`은 임시 값을 해제하는 코드이고 1단계 표식 `cleanup-range`가 붙습니다. 나머지는 `unmapped-range` 표식을 남깁니다.

선언은 `prototypes.csv`에서 확인합니다. `basis`가 근거입니다. 값은 아래 낱말 가운데 하나로 시작하고, 뒤에 주소나 설명이 붙을 수 있습니다. 예를 들면 `type-record at 0x004031E8`, `frame; result of 4 bytes, type not recorded`입니다.

| `basis` | 근거 |
|---|---|
| `type-record` | 공개 프로시저의 형식 기록이 실행 파일에 남아 있습니다. 매개변수 이름, 형식, ByVal/ByRef, 선택 여부와 기본값까지 파일에서 읽은 것입니다. |
| `event-interface` | 이벤트의 형식 정보에서 읽었습니다. 매개변수 이름은 그 정보에 적힌 이름입니다. |
| `frame` | 인수 크기와 쓰임으로 정했습니다. 이름은 자리 번호(`arg_8`)이고, 형식을 알 수 없으면 비워 둡니다. |

비공개 프로시저의 이름은 실행 파일에 남지 않으므로 `Proc_<주소>`로 표시합니다. 지역 변수의 이름도 남지 않습니다. 형식은 명령이 값을 다루는 방식에서 읽습니다. 그 방식이 여러 형식에 맞거나 근거가 없으면 `Dim` 줄 끝에 `' or Date`나 `' type not known`처럼 적고 `inferred-declaration`을 붙입니다.

프로시저에 속하지 않는 변수는 `Implements`, `WithEvents`와 함께 첫 프로시저 위에 선언합니다. 원래 이름은 남지 않으므로 이름은 변수가 놓인 자리를 나타냅니다.

| 이름 | 뜻 |
|---|---|
| `m_34` | 폼이나 클래스의 변수입니다. 객체의 시작에서 16진수로 34바이트 떨어진 자리에 있습니다. |
| `Program_var_0`, `global_403004` | 표준 모듈의 변수입니다. 모듈 `Program`의 데이터 안 위치나 주소로 이름을 붙였습니다. |
| `tmp1` | 기계어로 컴파일한 프로그램에만 나옵니다. 계산한 뒤 이름 있는 변수에 넣지 않고 들고 있거나 쓰지 않은 값입니다. |

형식은 파일의 기록이나 모든 프로시저의 코드에서 정합니다. 근거가 없으면 `As Variant ' type not known`으로 적고 `incomplete-declaration` 표식을 붙입니다. 모듈의 기계어가 대소문자를 가리지 않는 방식으로 문자열을 비교하면 `Option Compare Text`를 적습니다. 한 모듈에 두 방식이 섞여 보이면 이 줄을 적지 않고, 그 방식으로 비교하는 줄에 `unproven-line` 표식을 붙입니다.

P-Code에서 읽은 줄에는 다음 표시가 더 있습니다.

| 표시 | 뜻 |
|---|---|
| `Option Compare Text`, `Option Base 1` | 파일에 기록은 없지만 모듈의 비교 명령과 `Array` 명령이 모두 그렇게 되어 있습니다. 대소문자를 가리는 비교와 가리지 않는 비교가 섞여 있으면 주석으로 알리고, 가리지 않는 줄에 `unproven-line`을 붙입니다. |
| `7&`, `0.1!`, `CByte(7)` | Variant에 들어가는 상수의 형식입니다. 형식이 달라질 때만 적습니다. |
| `arg_C: Double or Date` | 코드만으로 가릴 수 없는 매개변수나 반환값(`result`)의 형식입니다. 선언에는 앞의 형식을 적고 `incomplete-declaration`을 붙입니다. |
| `ByVal` (Declare 함수 호출) | 값을 넘기는 인수입니다. 표시가 없으면 주소를 넘깁니다(ByRef). |

## 자동으로 고치는 규칙

규칙마다 조건이 모두 맞을 때만 고치고, 고친 줄은 `changes.csv`에 남깁니다.

| 규칙 | 조건 |
|---|---|
| `declared-signature` | 형식 기록이나 이벤트 정보의 인수 크기가 프로시저의 실제 인수 크기와 같을 때 선언을 그것으로 씁니다. 끝 줄(`End Sub` 등)도 달라지면 그 줄도 한 행으로 적습니다. |
| `parameter-name` | 위 선언이 확정됐을 때 본문의 `arg_8`을 선언의 이름으로 바꿉니다. |
| `form-retry`, `form-codepage` | 폼을 다시 읽어 컨트롤 대응이 그대로이고 오류가 줄었을 때만 바꿉니다. |
| `handler-table`, `handler-number` | 프로시저의 오류 처리 기록에서 번호를 찾아 `On Error`의 목적지를 정합니다. 처리부가 여럿이면 번호마다 따로 찾습니다. |
| `handler-label`, `insert-label`, `label-address` | 목적지 주소에 놓인 줄에 레이블을 붙이거나 레이블 이름을 그 주소에 맞춥니다. |
| `line-number` | 줄 번호 표의 번호가 한 문장에만 대응할 때 번호를 되살립니다. `Exit` 문과 그다음 문장 중 어느 쪽의 번호인지 기계어로 가릴 수 없으면 `Exit`에 적고 `unproven-line`을 붙입니다. 정하지 못한 번호는 `labels.csv`에 `not-placed`로 남습니다. |
| `control-member`, `single-type-alias` | 컨트롤의 종류를 알고 멤버 번호가 형식 정보와 맞을 때 이름을 씁니다. |
| `split-frame` | 조건 분기가 인수를 준비하는 명령과 호출 사이에 끼어 있고 양쪽의 스택이 같을 때 물음표로 남은 줄을 호출로 바꿉니다. |
| `manual-review` | `--edits`로 넘긴 수정입니다. `recovered-edit` 표식이 붙습니다. |

## 거래와 분기 표

- `transactions.csv`의 `evidence`는 거래라고 본 근거입니다. 호출 자리 숫자만으로 거래라고 보지 않습니다.

  | `evidence` | 뜻 |
  |---|---|
  | `name-and-offset` | 이름과 호출 자리가 모두 맞습니다. |
  | `offset-conflict` | 객체의 형식을 아는데 이름과 호출 자리가 다릅니다. `transaction-offset` 표식이 붙습니다. |
  | `type-unknown` | 객체의 형식을 몰라 호출 자리를 대조하지 못했습니다. |
  | `name-only` | 호출 자리를 읽지 못해 이름만 봤습니다. |
  | `text-only` | SQL 문장에 `BEGIN TRAN`, `COMMIT`, `ROLLBACK`이 들어 있습니다. `action`은 `sql-`로 시작하며 경로 계산에는 넣지 않습니다. |

- `paths.csv`는 `BeginTrans`마다 같은 프로시저 안에서 그다음에 올 수 있는 동작을 모두 적습니다. `routes.csv`에는 동작마다 경로 하나가 있습니다. 한 시작에서 살펴보는 상태는 100,000개, `GoSub` 중첩은 16단계까지입니다.
- `receivers.csv`는 호출 대상 객체가 어디에 저장된 것인지 적습니다. 저장된 자리가 같아도 실행 중에 다른 객체로 바뀔 수 있습니다.
- 오류로 건너뛰는 경로, 다른 프로시저 안의 동작, 데이터베이스의 실제 상태는 이 표로 알 수 없습니다.
- `switches.csv`의 `index`는 분기표 안의 순번입니다. 소스의 `Case` 값과 다를 수 있습니다.

## 확인한 수정을 다시 적용하기

입력 파일과 엔진이 같고, 프로시저 주소, 본문 순번, 명령 주소, 원래 줄의 해시가 모두 맞아야 적용합니다. 예제로 먼저 연습할 수 있습니다.

```sh
node bin/vb6-recovery.mjs demo --out pass1.recovered
```

다음을 `prepare-edit.mjs`로 저장합니다. 결과 폴더 바깥에 두세요.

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

실제 결과에서는 검토 화면의 해당 행 아래 `수정 레코드`를 펼치면 같은 형식의 기록이 있습니다. 확인한 것만 `edits` 배열에 넣으세요. 한 줄은 한 줄로만 바꿀 수 있습니다. 파일은 16 MiB, 20,000건, 줄당 4,000자까지입니다.

## 검증과 비교

`verify`는 파일 목록과 해시, 표의 행 수, 프로시저 범위와 해시, 화면의 행 이동, 문자셋 변환, 집계 수치를 다시 계산합니다. 다른 점이 있으면 바뀐 파일, 없어진 파일, 늘어난 파일과 새로 생긴 빈 폴더를 이름으로 알려 줍니다. ZIP이 있으면 다시 압축해 비교하고, `--zip`으로 만든 결과에서 ZIP이 없어졌으면 알려 줍니다. Windows에서 다른 프로그램이 파일을 잡고 있으면 모두 합해 20초까지 기다린 뒤 그 파일을 알려 줍니다. 압축을 푼 폴더도 검증할 수 있지만 숨김 파일 `.gitignore`가 빠지면 실패합니다. Windows가 파일에 따로 덧붙일 수 있는 데이터(NTFS 대체 데이터 스트림)는 보지 않습니다. `SHA256SUMS`에는 서명이 없으므로, 나중에 대조할 사본은 다른 곳에 보관하세요.

`compare`는 두 폴더를 먼저 검증하고, 입력이 같을 때만 비교합니다. 새로 생기거나 없어지거나 바뀐 프로시저를 적습니다. 차이는 모두 둘째 폴더의 수에서 첫째 폴더의 수를 뺀 값입니다.

- 결과 전체: 물음표 수(`unknownDelta`)와 확인할 프로시저 수(`flaggedDelta`). 확인할 프로시저는 2단계나 3단계 표식이 있는 프로시저입니다.
- 바뀐 프로시저마다: 물음표 수(`unknownDelta`), 표식 종류의 수(`flagsDelta`), `issues.csv`에 있는 2·3단계 행의 수(`reviewRowsDelta`).
- `flags`는 이 행이 전보다 많은(`up`), 적은(`down`), 그대로인(`same`) 프로시저의 수입니다.

이전 버전으로 만든 폴더와도 비교할 수 있습니다.

## 종료 코드

| 코드 | 뜻 |
|---:|---|
| 0 | 끝났습니다. 표식이 남아 있어도 기본은 0입니다. |
| 1 | 입력, 라이브러리, 경로, 수정 파일, 시간 제한, 처리 오류. 결과를 다 만들었지만 폴더 이름을 바꾸지 못했거나(`PUBLISH`) 마지막 확인을 끝내지 못한 경우도 1이며, 결과를 지우지 않고 남은 위치를 알려 줍니다. ZIP이나 `SHA256SUMS`를 끝내지 못했으면, 그 폴더는 검증할 수 없으니 지우고 다시 복원하라고 알려 줍니다. |
| 2 | 잘못된 인수나 옵션 |
| 3 | 검증이나 비교 실패 |
| 4 | 결과는 만들었지만 본문 실패가 있거나 프로시저가 0개입니다. `--strict`에서는 표식, 폼 경고, 문자 손실이 있어도 4입니다. |
| 130 | 사용자가 멈췄습니다. |

`--json`을 쓰면 오류도 `{"ok":false,"code":…,"error":…}` 한 줄로 냅니다. `kept`는 다 만든 결과가 남은 폴더이고, `unfinished`는 지우지 못한 작업 중 폴더입니다. 해당할 때만 들어 있습니다.

## 한도

입력 256 MiB, 형식 라이브러리 하나당 64 MiB와 전부 512 MiB, 결과 1 GiB(ZIP 제외), 시간 1,200초(`--timeout`으로 10~7,200초)입니다. 손상된 파일 때문에 컴퓨터가 멈추는 일을 줄이기 위한 것이며, 악성 파일을 가두는 격리 장치는 아닙니다.

## 근거 표

<!-- count:tables -->36<!-- /count -->개입니다. 해당하는 내용이 없으면 첫 줄만 있습니다.

<!-- tables:start -->
| 표 | 내용 | 열 |
|---|---|---|
| `rounds` | 검토 필터마다 조건, 후보 프로시저 수, 함께 볼 표 | round, mode, subject, subjectKo, candidates, selectors, tables |
| `objects` | 폼·클래스·모듈과 각각의 프로시저·컨트롤 수 | object, kind, file, originalName, descriptor, methods, controls, procedures, formErrors, partialControls |
| `procedures` | 프로시저의 주소 범위, 종류, 표식, 본문 해시 | procedure, file, start, end, name, kind, mode, instructions, blocks, findings, unknownArguments, hash |
| `lines` | 검토본 한 행이 원래 해석의 어느 행, 어느 명령에서 왔는지 | procedure, file, rawLine, reviewLine, bodyLine, va, block, kind, before |
| `blocks` | 명령 묶음과 그다음에 갈 수 있는 자리 | procedure, start, last, kind, instructionCount, offset, length, targets, tail |
| `switches` | 네이티브 분기표의 상한, 기본 목적지, 대상 블록 | procedure, jump, compare, guard, fallback, index, byteMap, slot, pointer, target |
| `receivers` | 데이터베이스 호출 대상 객체가 저장된 자리 | procedure, va, storage, mode, loads, vtableLoad, receiverPush |
| `routes` | 거래 시작에서 출발한 경로와 그 끝 | procedure, begin, outcome, last, blocks, path |
| `gaps` | 흐름으로 도달하지 못한 바이트와 그 정체 | procedure, start, end, offset, bytes, sha256, kind, candidateBytes, tableBytes, candidateInstructions |
| `gapInstructions` | 위 구간을 차례로 읽어 본 명령. 실행 경로로 확인한 것은 아님 | procedure, rangeStart, va, offset, length, mnemonic, runtime |
| `calls` | 엔진이 직접 연결한 호출 관계 | procedure, site, target, class |
| `members` | 객체의 공개 메서드와 필드의 이름, 자리, 주소 | object, category, name, slot, target, field |
| `resolved` | 멤버 번호를 이름으로 바꾼 곳과 근거 | procedure, file, line, va, slot, member, type, basis |
| `bindings` | 이벤트 프로시저의 인수 수를 형식 정보와 대조한 결과 | procedure, classGuid, eventSlot, shift, actualArguments, libraryArguments, proposed, verdict |
| `events` | 컨트롤 이벤트와 이를 처리하는 프로시저 | object, control, array, slot, name, stub, handler |
| `controls` | 컨트롤의 이름, 종류, 배열 번호, 이벤트 수 | object, name, class, library, controlId, array, fieldOffset, events |
| `layout` | 화면 위치와 크기 | object, control, class, index, left, top, width, height, partial, properties |
| `pictures` | 폼에 든 그림의 형식, 크기, 해시 | object, control, property, mime, file, bytes, sha256 |
| `declarations` | Declare로 쓰는 외부 함수 | entry, library, member |
| `forms` | 폼을 다시 읽어 본 결과와 전후 비교 | file, variant, controlsBefore, controlsAfter, errorsBefore, errorsAfter, partialBefore, partialAfter |
| `components` | 참조한 ActiveX와 찾은 형식 정보 | index, guid, library, filename, matchedLibrary |
| `libraryNames` | 형식 정보로 바뀐 프로시저 이름 | procedure, before, after, result |
| `issues` | 표식이 붙은 행. 한 행에 여러 개일 수 있음 | procedure, file, line, va, kind |
| `changes` | 검토본에서 바뀐 행의 규칙과 전후 해시 | procedure, file, rawLine, reviewLine, va, rule, before, after |
| `alternatives` | 반영하지 않은 다른 해석 | procedure, file, reviewLine, va, predecessor, basis, beforeCount, afterCount, bodyLine, before, proposedText |
| `arguments` | 인수 없는 호출로 확인해 고친 자리 | procedure, file, line, va, countSite, member, cleanupBytes, headerWords, basis |
| `handlers` | 오류 처리 기록과 목적지의 대조 결과 | procedure, loadSite, descriptor, flags, number, target, label, verdict |
| `labels` | GoTo·On Error가 가리키는 레이블의 주소와 근거 | procedure, line, va, kind, destination, basis |
| `transactions` | BeginTrans, CommitTrans, RollbackTrans 호출과 근거 | procedure, file, line, va, block, receiver, action, slot, evidence, storage |
| `paths` | 거래 시작마다 그다음에 올 수 있는 동작 | procedure, begin, line, receiver, possibleNext, nextAddresses, visitedStates, storage, observed |
| `encoding` | 옛 문자표로 옮기지 못한 행 | file, line, codepage |
| `prototypes` | 선언의 이름, 매개변수, 반환 형식과 근거 | procedure, kind, scope, name, parameters, returns, basis |
| `signatures` | 인수 크기와 이벤트 인수, 추정한 소속 | procedure, argumentBytes, eventArguments, aliases, inferredOwner |
| `usage` | 필터가 찾은 주제별 행 | procedure, line, va, topic |
| `manualChecks` | 사람이 확인할 자리와 시험 제안 | procedure, file, line, reason, beforeAction, expectedEvidence |
| `diagnostics` | 파일을 읽는 동안 나온 경고와 오류 | source, object, message |
<!-- tables:end -->

VB가 허용하지 않아 바꾼 이름은 `diagnostics.csv`에 원래 글자가 모두 있습니다. `objects.csv`의 `originalName`은 파일에 적힌 이름입니다. `Resources`나 `Con`처럼 파일 이름으로 쓸 수 없는 모듈 이름은 파일 이름만 바뀌고 `VB_Name`은 그대로입니다.

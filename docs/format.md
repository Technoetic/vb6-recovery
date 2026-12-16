# 출력과 검증 형식

[처음으로](../README.md) · [검토 순서](recovery-28.md)

## 폴더 읽기

| 위치 | 내용 |
|---|---|
| `index.html`, `viewer/` | 오프라인 검색, 28개 검토 필터, 소스 행 앵커, 적용 전 해석 후보 |
| `run.json` | `vb6-recovery/run/1` 실행 정보, 입력 SHA-256, 엔진 버전·해시, 문자셋, 사용한 라이브러리 해시, 표별 행 수 |
| `inventory.json` | 객체와 프로시저의 주소, 소스 범위, 본문 해시, 표식, 검토 차수 |
| `raw-utf8/` | 타입 정보를 읽고 디컴파일한 직후의 표현을 보존한 검토 기준본. 프로젝트 틀과 안전한 파일명, 정리된 줄바꿈이 포함됩니다. |
| `review-utf8/` | 자동 보정과 승인된 수정이 반영된 UTF-8 소스 |
| `vb6-<codepage>/` | 검토본을 해당 코드 페이지로 변환한 사본. 손실 행은 `encoding.csv`에서 확인합니다. |
| `resources/` | 폼에서 추출한 그림의 바이트 사본. `.bin`으로 분리하며 `.frx` 연결은 생성하지 않습니다. |
| `evidence/` | BOM이 있는 UTF-8 CSV. 스프레드시트 수식으로 해석될 수 있는 문자열에는 앞에 작은따옴표를 붙입니다. |
| `SHA256SUMS` | 체크섬 파일 자체와 선택적 ZIP을 제외한 파일 목록과 SHA-256 |
| `recovery.zip` | `--zip`에서 생성합니다. 체크섬 파일과 해당 파일들을 포함합니다. |

소스는 CRLF를 씁니다. 주소는 `0x`와 대문자 16진수 8자리로 표기합니다. 주소가 없는 행은 빈칸입니다. 프로시저의 기본 키는 이름 대신 `procedure`(진입 주소)입니다. `inventory.json`에서 같은 키의 이름은 `id`입니다. 모든 줄 번호는 1부터 시작합니다.

## 근거를 추적하는 순서

1. `procedures.csv` 또는 `issues.csv`에서 프로시저 키와 파일, 검토 행을 찾습니다.
2. `lines.csv`의 `reviewLine`을 `rawLine`, `bodyLine`, `va`, `block`과 연결합니다. `bodyLine`은 헤더와 푸터를 제외한 디컴파일 본문의 순번입니다. 새로 삽입한 레이블은 `changes.csv`에 따로 표시합니다.
3. `blocks.csv`의 `start`와 `targets`로 명시적인 제어 흐름을 추적합니다. `gaps.csv`는 도달하지 못한 범위입니다. 표에서 `fill-pattern`은 채움 바이트의 형태, `table-and-fill`은 검증한 분기표와 채움 바이트입니다. 나머지는 `unmapped-range` 검토 표식을 남깁니다. `gapInstructions.csv`는 이들 구간의 선형 디코딩 후보로, 실제 실행 경로에는 더하지 않습니다. `calls.csv`는 엔진이 직접 연결한 참조만 수집합니다.
4. `changes.csv`에서 변경 규칙과 전후 해시를 확인합니다. `before`는 표시용 들여쓰기와 줄바꿈을 붙이기 전 UTF-8 본문 해시입니다. `form-retry`는 폼 전체 헤더의 교체를 나타냅니다.
5. `alternatives.csv`는 조건 분기 전의 스택과 부동소수점 상태를 유지해 다시 읽어 본 결과입니다. 후보는 한 출발 블록에서 들어오는 전방 분기와 같은 명령 주소에 대응하는 한 줄로 제한합니다. 물음표가 줄어도 그 해석이 맞는지는 별도 검토가 필요합니다. 이 표는 검토본을 변경하지 않습니다.

### 보정 규칙

| 규칙 | 조건과 한계 |
|---|---|
| `form-retry`, `form-codepage` | 대소문자, 체크박스 값의 폭, 일부 CJK 태그 길이, 왕복 가능한 문자 변환을 확인합니다. 기존 컨트롤의 대응 관계가 달라지거나 오류 수가 늘면 폼 재시도를 버립니다. |
| `handler-descriptor`, `insert-label` | 유일한 네이티브 오류 테이블과 실제 블록 주소를 확인합니다. 새 레이블을 만들 때는 재출력한 본문에서 레이블을 빼고 모든 행을 대조합니다. |
| `local-target`, `local-vtable` | 명시적인 내부 목적지 또는 메서드 오프셋을 대조합니다. 숫자로 된 줄 번호를 주소로 간주하지 않습니다. |
| `control-member`, `single-type-alias` | 연결된 컨트롤 타입의 DISPID 또는 슬롯을 확인합니다. 지역 변수의 직접 대입을 추적하는 보수적인 추정이며 전체 별칭 분석은 수행하지 않습니다. |
| `shared-cleanup` | 네이티브 지연 바인딩 호출의 인수 수가 0이고, 이름 없는 멤버 번호와 호출 주소, 초과 정리 크기와 전체 물음표 인수 목록이 일치해야 빈 괄호로 고칩니다. |
| `split-frame` | 조건 분기로 갈라진 호출의 네 단어 헤더, 0개 인수, 한 선행 블록, 런타임 호출, 다시 분석한 대상 행을 대조합니다. |
| `manual-review` | 사용자가 제공한 한 줄 수정을 적용합니다. `recovered-edit` 표식은 그대로 남습니다. |

타입 정보로 바뀐 절차명과 이벤트는 `libraryNames.csv`와 `bindings.csv`에 기록합니다. 일부 표는 지원하는 패턴이 없으면 헤더만 있습니다.

### 수치와 거래 경로

- `procedures`는 엔진이 찾은 프로시저 수입니다. `failed`는 본문 복원 실패, `flagged`는 하나 이상의 표식이 있는 프로시저 수입니다. `empty-body`는 별도 표식입니다.
- `rawUnknownArguments`와 `unknownArguments`는 각각 기준본과 검토본의 값·인수 위치에 놓인 물음표의 개수입니다. 문자열과 주석은 제외합니다. 한 줄에 여러 표식이 있을 수 있습니다. `findings["unknown-argument"]`는 해당 표식이 있는 행을 셉니다.
- `tables.alternatives`는 미반영 후보의 수입니다. `candidatesByRound`는 각각의 필터로 찾은 프로시저 수입니다. 중복이 있으므로 더해서 복원율을 계산하지 않습니다.
- `transactions.csv`의 `name-and-offset`은 이름과 호출 슬롯의 일치, `name-only`는 이름만 확인, `offset-conflict`는 충돌입니다. 숫자 슬롯만으로 거래 호출을 만들어내지 않습니다.
- `paths.csv`는 각 `BeginTrans`에서 같은 절차 안의 각 명시적 경로를 따라 같은 수신자에 대한 다음 거래 동작을 찾습니다. `receivers.csv`는 호출할 때 넣은 객체와 메서드 표의 출처가 같은 전역 저장 위치인지 대조합니다. 양쪽 저장 위치를 추적하지 못하면 변수 표기를 참고합니다. 같은 저장 위치여도 실행 중 객체가 바뀔 수 있습니다. 종료, 반복, 미확인 목적지와 수신자, 다른 시작, 탐색 한도도 결과로 남깁니다. 서비스 호출과 예외 전파, 별칭, 중첩 트랜잭션의 의미는 별도 확인합니다.

`switches.csv`에는 네이티브 분기 상한과 기본 목적지, 연속 또는 바이트 재매핑 방식으로 대조한 대상 블록이 기록됩니다. `index`는 내부 배열 순번입니다. 원래 소스의 `Case` 값은 별도로 확인해야 합니다. `GoSub`는 복귀 위치를 보관했다가 해당 지역 반환 명령을 만났을 때만 따라갑니다. 최대 중첩은 16단계, 시작당 방문 상태는 100,000개입니다.

`routes.csv`는 시작점과 후속 동작·종료 유형별로 찾은 경로 하나를 기록합니다. `observed`는 이 결과를 요약합니다. `padding`, `external`, `trap` 등은 탐색이 끝난 위치의 명령 형태입니다. 이 위치가 업무상 정상 종료인지 또는 오류 경로인지는 별도 판단이 필요합니다.

## 검토자가 확인한 한 줄을 다시 적용하기

입력 파일과 엔진이 동일하고 지정한 프로시저, 본문 순번, 명령 주소, 기존 줄 해시가 모두 일치해야 합니다. 원본 검토 폴더 바깥에 편집 파일을 만드세요. 먼저 합성 예제로 연습할 수 있습니다.

```sh
node bin/vb6-recovery.mjs demo --out pass1.recovered
```

다음을 `prepare-edit.mjs`로 저장하고 실행하면 예제의 한 줄에 검토 주석을 붙일 준비가 됩니다. 실파일에는 확인한 변경만 입력하세요.

```js
import fs from 'node:fs';
const read = name => fs.readFileSync('pass1.recovered/' + name, 'utf8');
const run = JSON.parse(read('run.json'));
if (run.sample !== 'pcode') throw Error('Demo only');
// The bundled example contains a single row, without quoted fields.
const [procedure, , , , ordinal, va, , , before] =
  read('evidence/lines.csv').split('\r\n')[1].split(',');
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

실제 결과의 검토 대안은 해당 소스 행 아래의 `수정 레코드`를 펼쳐 한 건씩 읽을 수 있습니다. 별도로 확인한 레코드만 `edits` 배열에 넣습니다. 입력과 엔진은 그 결과의 `run.json`에서 가져옵니다. 앞뒤 공백과 빈 주소를 유지하고 원문을 여러 줄로 늘리지 마세요. 편집 파일은 최대 16 MiB, 20,000건, 줄당 4,000자입니다. 같은 줄을 두 번 지정하거나 해시가 맞지 않으면 적용을 중단합니다.

## 검증 범위와 제한

`verify`는 파일 목록과 SHA-256, CSV 행 수, 프로젝트 항목과 프로시저 범위·해시, 뷰어 앵커, 문자셋 재변환, 집계 수치를 다시 확인합니다. ZIP이 있으면 같은 순서로 다시 압축해 해시를 비교합니다. 압축을 푼 폴더도 검증할 수 있습니다. 숨김 파일인 `.gitignore`도 유지하세요. 체크섬 파일은 서명되지 않았습니다. 신뢰할 수 있는 곳에 사본을 별도로 보관하세요.

`compare`는 같은 입력 해시로 실행한 두 폴더를 먼저 검증하고 프로시저 단위의 변경, 추가·삭제, 미확인 표식과 검토 대상 증감을 반환합니다. 폼의 레이아웃만 달라진 경우에는 `forms.csv`와 각 파일의 체크섬도 확인하세요.

| 종료 코드 | 뜻 |
|---|---|
| 0 | 해당 명령 완료. 기본 실행에서는 검토 표식이 남아도 성공할 수 있습니다. |
| 1 | 입력 형식, 라이브러리, 경로, 편집 파일, 시간 또는 처리 오류 |
| 2 | 잘못된 인수 또는 옵션 |
| 3 | 무결성 검사 또는 비교 실패 |
| 4 | 결과는 생성했으나 본문 실패 또는 프로시저 0개. `--strict`는 표식, 폼·파서 경고 또는 인코딩 손실에도 이 코드를 사용합니다. |
| 130 | 사용자 중단 |

기본 제한은 입력 256 MiB, 라이브러리당 64 MiB 및 총 512 MiB, 출력 1 GiB(선택적 ZIP 별도), 작업 스레드의 기본 제한 시간 1,200초입니다. `--timeout`은 10~7,200초입니다. 스레드와 크기 제한은 손상된 파일 처리의 위험을 줄이기 위한 것으로 보안 격리 환경을 제공하지 않습니다.

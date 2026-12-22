![VB6 RECOVERY](docs/art/hero.svg)

<div align="center">

<img src="assets/icon.svg" width="76" height="76" alt="VB6 Recovery icon">

# VB6 Recovery

**VB6 실행 파일 하나를 넣으면 폼, 모듈, 호출 관계와 검토할 코드를 한 폴더에 정리합니다.**

Classic Visual Basic 5/6 · 네이티브 x86 / P‑Code · Windows, macOS, Linux

<p>
  <a href="https://github.com/Technoetic/vb6-recovery/releases/tag/v0.2.0"><img src="docs/art/badge-release.svg" alt="Release v0.2.0"></a>
  <a href="https://github.com/Technoetic/vb6-recovery/actions/workflows/verify.yml"><img src="https://github.com/Technoetic/vb6-recovery/actions/workflows/verify.yml/badge.svg?branch=main" height="28" alt="시험 상태"></a>
  <a href="https://github.com/Technoetic/vb6-recovery/actions/workflows/accuracy.yml"><img src="https://github.com/Technoetic/vb6-recovery/actions/workflows/accuracy.yml/badge.svg?branch=main" height="28" alt="정확도 측정 상태"></a>
  <a href="package.json"><img src="docs/art/badge-node.svg" alt="Node.js 22.16 이상"></a>
  <a href="package.json"><img src="docs/art/badge-deps.svg" alt="실행에 필요한 외부 패키지 없음"></a>
  <a href="LICENSE"><img src="docs/art/badge-license.svg" alt="MIT License"></a>
</p>

[📦 Windows x64용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.2.0/vb6-recovery-v0.2.0-win-x64.zip) · [🌐 공용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.2.0/vb6-recovery-v0.2.0.zip) · [🇺🇸 English](docs/english.md) · [📋 28가지 검토 필터](docs/recovery-28.md) · [🧾 출력·검증 형식](docs/format.md)

</div>

---

## 무엇을 얻나

파일을 실행하지 않고 바이트로만 읽어, 브라우저로 열어 보는 검토 화면과 VB6 형식의 소스 폴더를 만듭니다.

![검토 화면. 프로시저 목록과 검토할 항목의 수를 보여 준다](docs/art/report-index.png)

프로시저 이름을 누르면 해당 소스 행으로 이동합니다. 확정하지 못한 곳에는 표식이 붙습니다.

<!-- example:start -->
[공개 예제](https://github.com/ATRAPSLLC/visualbasic-rs/blob/8e93622c42f5550309523024a30821b016c6f9d2/tests/fixtures/flow/Program.bas)를 P-Code로 컴파일한 파일에서 복원한 프로시저입니다.

<table>
<tr><th>원본</th><th>복원한 소스</th></tr>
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

지역 변수의 이름, 비공개 프로시저의 이름과 공개 범위는 실행 파일에 남지 않습니다. 나머지 구조와 계산, 형식은 원본과 같습니다.
<!-- example:end -->

---

## 얼마나 맞나

공개된 VB6 예제 프로그램 30개에는 원본 소스와 컴파일된 파일이 함께 있습니다. 복원한 소스를 원본과 문장 단위로 대조했습니다. VB6는 프로그램을 기계어(네이티브)나 P-Code(VB 런타임이 읽어 실행하는 중간 코드)로 컴파일합니다.

![공개 VB6 프로그램 30개의 원본 소스와 대조한 결과](docs/art/accuracy.svg)

<!-- accuracy:start -->
| 코드 | 버전 | 원본 문장 | 원본과 같음 | 다르지만 표식 있음 | 다른데 표식 없음 | 원본에 없는 줄 | 프로시저 선언 일치 | 변수 형식 일치 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| P-Code | v0.1.0 | 2,193 | 942 (43.0%) | 314 (14.3%) | 937 (42.7%) | 1,068 (표식 없음 550) | 116 / 413 (표식 없이 다름 166) | 13 / 241 (표식 없이 다름 228) |
| P-Code | v0.2.0 | 2,193 | 2,147 (97.9%) | 43 (2.0%) | 3 (0.1%) | 3 (표식 없음 1) | 390 / 413 (표식 없이 다름 0) | 416 / 459 (표식 없이 다름 0) |
| 네이티브 | v0.1.0 | 496 | 105 (21.2%) | 236 (47.6%) | 155 (31.3%) | 506 (표식 없음 319) | 16 / 79 (표식 없이 다름 27) | 8 / 17 (표식 없이 다름 9) |
| 네이티브 | v0.2.0 | 496 | 459 (92.5%) | 3 (0.6%) | 34 (6.9%) | 2 (표식 없음 2) | 73 / 79 (표식 없이 다름 0) | 53 / 59 (표식 없이 다름 0) |

변수 선언(`Dim`, 모듈 변수, `Type`)은 문장으로 세지 않고, 변수의 형식만 마지막 열에서 따로 대조했습니다. 네이티브 수치는 프로그램 30개 중 3개에서, P-Code 수치는 27개에서 나왔습니다.
<!-- accuracy:end -->

- **원본과 같음**: 파일에 남지 않는 이름(지역 변수, 상수 등)과 주석을 빼면 그 문장이 원본과 같습니다. 무엇을 같다고 보는지는 [비교 기준](https://github.com/Technoetic/vb6-recovery/blob/v0.2.0/test/corpus/README.md)에 적었습니다.
- **다르지만 표식 있음**: 확정하지 못했다고 결과에 표시한 문장입니다.
- **다른데 표식 없음**: 읽는 사람이 알아차리기 어려운 차이입니다. 이 도구가 가장 먼저 줄이려는 수입니다. 이번 버전에 남은 <!-- count:silent -->40<!-- /count -->줄(원본에 없는 줄 포함)은 원본과 하나씩 대조했으며, 같은 계산을 다른 모양으로 적은 줄이었습니다(변수 대신 적힌 값, 더하는 순서, 결과를 담는 변수, 모양이 다른 반복문, 임시 변수 등).

> [!IMPORTANT]
> 예제는 작은 프로그램입니다. 이 비율을 실제 업무 프로그램의 복원율로 읽지 마세요. 실제 파일에서는 표식 수와 `issues.csv`가 확인할 양을 알려 줍니다.

측정은 [GitHub Actions](https://github.com/Technoetic/vb6-recovery/actions/workflows/accuracy.yml)에서 변경할 때마다 다시 실행하며, 원본과 같은 문장·선언·변수 형식이 줄거나 표식 없이 다른 곳이 늘면 실패합니다. 예제의 출처는 [visualbasic-rs](https://github.com/ATRAPSLLC/visualbasic-rs/tree/8e93622c42f5550309523024a30821b016c6f9d2/tests/fixtures)(Apache-2.0)입니다.

---

## 🪟 Windows에서 시작하기

1. [릴리스 페이지](https://github.com/Technoetic/vb6-recovery/releases/tag/v0.2.0)에서 `vb6-recovery-v0.2.0-win-x64.zip`을 받아 압축을 풉니다. Node.js 공식 실행 파일이 들어 있어([출처](THIRD_PARTY.md)) 설치도 관리자 권한도 필요 없습니다. 받은 ZIP은 PowerShell의 `Get-FileHash`로 같은 페이지의 `SHA256SUMS`와 대조할 수 있습니다.
2. 분석 권한이 있는 `.exe`, `.dll`, `.ocx` 한 개를 **<kbd>Recover.cmd</kbd>에 끌어다 놓습니다.** 더블클릭하면 파일 선택창이 열립니다. 서명이 없는 스크립트라서 Windows가 처음에 경고할 수 있습니다.
3. 원본 옆에 생긴 폴더(예: `Sample.exe.recovered`)에서 **`index.html`**을 엽니다.

> [!TIP]
> 결과 폴더가 이미 있거나 원본 위치가 읽기 전용이면 아래 명령에서 <kbd>--out</kbd>으로 새 위치를 지정합니다. 네트워크 폴더(`\\서버\…`)의 파일은 먼저 이 컴퓨터로 복사하세요.
>
> 폴더나 파일 이름에서 `&` 바로 뒤에 여는 괄호나 `if`, `for` 같은 낱말이 오고 경로에 빈칸이 없으면(예: `A&(1).exe`, `a&if=1.exe`, `a&for;x.exe`) 끌어다 놓을 때 창이 바로 닫힐 수 있습니다. 이름을 바꾸거나, <kbd>Recover.cmd</kbd>를 더블클릭해서 고르세요.

## ⚡ 명령으로 실행하기

압축을 푼 폴더에서 실행합니다. Windows x64용 ZIP에서는 아래의 `node`를 `runtime\node.exe`로 바꿔 쓰세요. 공용 ZIP이나 내려받은 저장소에서는 **Node.js 22.16 이상**이 필요합니다. `npm install`, VB6 IDE, 별도 디컴파일러, API 키는 필요 없습니다.

```powershell
node bin/vb6-recovery.mjs "C:\Legacy\Sample.exe" --out "D:\Review\Sample-01" --zip
```

복원과 파일 검증을 한 번에 수행합니다. <kbd>--zip</kbd>은 결과 폴더 안에 검증한 `recovery.zip`을 만듭니다. 대상 파일은 읽기만 하고 실행하거나 바꾸지 않으며, 복원 명령은 네트워크를 사용하지 않습니다.

파일 없이 먼저 시험해 볼 수 있습니다. `doctor`는 프로그램 자체를 점검하고, `demo`는 들어 있는 예제를 복원하고, `verify`는 결과 폴더를 검증합니다.

```sh
node bin/vb6-recovery.mjs doctor
node bin/vb6-recovery.mjs demo --out demo.recovered --zip
node bin/vb6-recovery.mjs verify demo.recovered
```

---

## 결과를 읽는 순서

| 하려는 일 | 먼저 볼 곳 |
|---|---|
| 폼, 모듈, 클래스 읽기 | `index.html`, `viewer/`, `review-utf8/` |
| 확인할 곳 찾기 | `evidence/issues.csv` 또는 화면의 `확인할 프로시저`(영어 화면은 `To check`) |
| 고친 곳을 원래 해석과 비교 | `raw-utf8/`, `evidence/changes.csv`, `alternatives.csv` |
| 선언의 근거 확인 | `prototypes.csv`, `bindings.csv`, `events.csv` |
| 오류 처리 목적지 확인 | `handlers.csv`, `labels.csv` |
| 데이터베이스 거래(트랜잭션)의 시작과 커밋·롤백 확인 | `transactions.csv`, `paths.csv`, `routes.csv`, `receivers.csv` |
| VB6가 쓰는 문자 코드(예: cp949)로 바꾼 프로젝트 쓰기 | `vb6-<codepage>/Project.vbp`, `encoding.csv` |
| 파일과 수치 대조 | `run.json`, `SHA256SUMS`, `verify` |

근거 표 <!-- count:tables -->36<!-- /count -->개는 모두 `evidence/`에 CSV로 있습니다. 표식은 세 단계입니다.

| 단계 | 뜻 | 예 |
|---|---|---|
| 3 | 그대로 쓰면 안 됩니다. 빠진 값이나 옮기지 못한 명령이 있습니다. | `unknown-argument`, `untranslated-instruction` |
| 2 | 쓰기 전에 확인해야 합니다. 추정이 들어 있습니다. | `dispatch`, `inferred-member`, `unmapped-range` |
| 1 | 참고입니다. 이유를 아는 자리입니다. | `cleanup-range` |

화면의 `확인할 프로시저`와 <kbd>--strict</kbd>는 표식 가운데 2단계와 3단계만 셉니다. 표식이 없다고 해서 원본과 같다는 뜻은 아닙니다. 표식 <!-- count:flags -->29<!-- /count -->종과 자동 보정 규칙, [표식이 없어도 다를 수 있는 곳](docs/format.md#표식이-없어도-다를-수-있는-곳)은 [출력과 검증 형식](docs/format.md)에 있습니다.

<a id="passes-28"></a>

### <!-- count:filters -->28<!-- /count -->가지 검토 필터

복원은 한 번만 합니다. 필터는 같은 결과에서 볼 프로시저를 골라 주는 목록이며, 차례로 실행하는 단계가 아닙니다. 한 프로시저가 여러 필터에 나올 수 있으므로 수를 더해 진행률을 계산하지 마세요.

![28가지 검토 필터의 성격](docs/art/review-filters.svg)

실제 VB6 프로그램을 여러 차례 복원하면서 확인한 순서를 정리했습니다. 각 필터에서 무엇을 봐야 하는지는 [검토 필터 안내](docs/recovery-28.md)에 있습니다.

### 확인한 수정을 다시 적용하기

```mermaid
flowchart LR
    A["1차 결과 폴더"] --> B["소스와 근거 확인"]
    B --> C["edits.json 작성<br>입력·엔진·주소·원래 줄의 해시"]
    C --> D["--edits로 새 폴더에 복원"]
    D --> E["compare로 달라진 프로시저 확인"]
```

입력 파일, 엔진, 프로시저 주소, 원래 줄의 해시가 모두 맞을 때만 적용합니다. 기존 폴더는 덮어쓰지 않습니다. [작성 예제](docs/format.md#확인한-수정을-다시-적용하기)를 보세요.

---

<a id="agent-plugins"></a>

## 🤖 에이전트 플러그인으로 설치하기

쓰는 에이전트 프로그램 한 곳에만 설치하면 됩니다. 저장소에서 설치할 때는 Node.js가 필요합니다. 명령에 적힌 버전이 그대로 설치됩니다.

**Codex**

```sh
codex plugin marketplace add Technoetic/vb6-recovery@v0.2.0
codex plugin add vb6-recovery@vb6-recovery-local
```

**Claude Code**

```sh
claude plugin marketplace add Technoetic/vb6-recovery@v0.2.0
claude plugin install vb6-recovery@vb6-recovery-local
```

**Antigravity CLI**는 압축을 푼 공용 ZIP 또는 저장소 루트에서 실행합니다.

```sh
agy plugin validate . --strict
agy plugin install .
```

설치 후 새 세션에서 다음처럼 요청할 수 있습니다.

> vb6-recovery로 내가 관리하는 VB6 파일을 새 폴더에 복원해. 소스와 문자열은 읽지 말고, 검증 결과와 표식 수만 알려줘.

> [!WARNING]
> 복원 자체는 이 컴퓨터에서만 이루어집니다. 그러나 에이전트가 결과 파일을 **읽으면 그 내용은 모델 제공자에게 전송됩니다.** 소스를 밖으로 보낼 수 없는 환경에서는 플러그인 대신 명령이나 `Recover.cmd`를 쓰세요. 스킬은 허락 없이 소스를 읽지 않도록 안내하지만, 강제 장치는 아닙니다.

---

## 자주 쓰는 옵션

| 옵션 | 쓰는 경우 |
|---|---|
| <kbd>--encoding cp949</kbd> | 한국어 폼의 자동 문자셋 추정이 맞지 않을 때 |
| <kbd>--no-system-libs</kbd> | Windows의 ADO와 OCX 형식 정보를 쓰지 않을 때 |
| <kbd>--library-dir DIR</kbd> | 폴더에서 이름과 GUID가 일치하는 OCX를 찾을 때 |
| <kbd>--type-lib FILE</kbd> | 신뢰할 수 있는 형식 라이브러리(`.tlb` 등)를 지정할 때 |
| <kbd>--no-resources</kbd> | 그림 목록과 해시만 필요할 때 |
| <kbd>--edits FILE</kbd> | 확인한 수정을 다시 적용할 때 |
| <kbd>--json</kbd>, <kbd>--strict</kbd> | 프로그램에서 결과를 읽거나, 확인할 프로시저가 남으면 실패로 처리할 때 |
| <kbd>--debug</kbd> | 처리에 실패한 원인을 이 컴퓨터의 화면에만 자세히 볼 때 |

---

## 해석 범위와 주의사항

- 온전한 VB 헤더가 있는 **32비트 x86 Windows 실행 파일**(PE)이 대상입니다. VB.NET과 64비트 파일은 지원하지 않고, 압축되거나 보호된 실행 파일을 풀지도 않습니다.
- 주석, 지역 변수 이름, 비공개 프로시저 이름은 실행 파일에 남지 않습니다. 네이티브 코드에서는 최적화로 원래 모양이 사라진 문장도 있습니다.
- 입력은 256MB, 결과는 1GB까지입니다. 네이티브 프로시저 하나에 조건문이 수천 개 이어지면 그 본문을 복원하지 못할 수 있고(`decompile-failed`), 더 크면 메모리 한도로 복원이 중단됩니다. 두 경우 모두 화면에 알리고, 중단된 결과를 완성된 결과처럼 남기지 않습니다.
- `verify` 통과는 결과 폴더가 바뀌지 않았다는 뜻입니다. 원본과 같거나, 컴파일되거나, 똑같이 동작한다는 뜻이 아닙니다.
- Windows에서는 기본으로 시스템의 ADO(데이터베이스 연결 라이브러리)와 참조된 일부 OCX의 형식 정보를 바이트로 읽습니다. <kbd>--no-system-libs</kbd>를 쓰면 읽지 않습니다. COM 등록이나 프로그램 실행은 하지 않습니다.

> [!CAUTION]
> **복원 권한이 있는 파일**만 사용하세요. 결과에는 소스, 데이터베이스 접속 문자열, 개인정보가 남을 수 있으므로 **폴더와 ZIP 전체를 비공개로 보관하세요.** 결과 안의 글은 신뢰하지 않는 데이터로 다루고, 알 수 없는 파일은 격리된 환경에서 검토하세요.

### 어떤 도구를 고를까

네이티브 코드 해석에는 [VBLens](https://github.com/SoWhatNaniv/VBLens)의 엔진을 고쳐 씁니다. VBLens는 화면이 있는 앱이며 디스어셈블리(기계어 명령) 보기, 이름 바꾸기, AI 에이전트용 MCP 서버를 제공합니다.

| 필요한 것 | 알맞은 도구 |
|---|---|
| 한 파일을 화면에서 탐색하며 명령어까지 보기 | VBLens |
| 확정한 것과 추정한 것을 구분한 소스 폴더, 근거 표, 재현되는 결과와 비교 | VB6 Recovery |
| 명령줄이나 자동 빌드에서 반복 실행 | VB6 Recovery |

---

## 개발과 출처

- 네이티브 코드: [VBLens v1.1.0](https://github.com/SoWhatNaniv/VBLens/tree/24d9dd897fc58c615433c5afc0192d5f214676fb)(MIT). 고친 내용은 [scripts/engine-patches](https://github.com/Technoetic/vb6-recovery/tree/v0.2.0/scripts/engine-patches)에 주제별 패치로 있습니다.
- P-Code: 이 저장소의 해석기(`lib/pcode*.mjs`)입니다. 명령 표는 [visualbasic-rs v0.7.1](https://github.com/ATRAPSLLC/visualbasic-rs/tree/8e93622c42f5550309523024a30821b016c6f9d2)(Apache-2.0)에서 가져왔습니다.
- 라이선스 전문과 재빌드 방법: [THIRD_PARTY.md](THIRD_PARTY.md)

아래 명령은 저장소를 내려받은 폴더에서만 됩니다. ZIP에는 `scripts/`와 `test/`가 없습니다.

```sh
npm test            # 시험
npm run check       # 배포 파일, 문서의 수치, 그림이 코드와 맞는지 확인
npm run mutants     # 코드를 일부러 망가뜨려 시험이 잡아내는지 확인
npm run release     # ZIP과 SHA256SUMS 만들기
```

| 폴더 | 내용 |
|---|---|
| `bin/`, `lib/` | 명령과 복원 코드. 외부 패키지를 쓰지 않습니다. |
| `vendor/` | 해시로 고정한 엔진, P-Code 명령 표, 제3자 라이선스 |
| `scripts/` | 엔진 재빌드, 배포 파일 검사, 그림 만들기 |
| `test/` | 시험. `test/corpus/`는 공개 프로그램과 대조하는 정확도 측정 |
| `docs/`, `skills/` | 안내서와 에이전트 스킬 |

코드와 문서는 [MIT](LICENSE)로 제공합니다. 제3자 구성 요소는 각 라이선스를 따릅니다.

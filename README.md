<!-- md-viz:start:hero -->
![VB6 RECOVERY — Offline VB5/6 Native x86 & P-Code Static Analysis](docs/art/hero.svg)
<!-- md-viz:end:hero -->

<div align="center">

<img src="assets/icon.svg" width="76" height="76" alt="VB6 Recovery icon">

# VB6 Recovery

**VB6 실행 파일 하나를 넣으면 폼, 모듈, 호출 관계와 검토할 코드를 한 폴더에 정리합니다.**

Classic Visual Basic 5/6 · Native x86 / P‑Code · Windows, macOS, Linux

<p>
  <a href="https://github.com/Technoetic/vb6-recovery/releases/tag/v0.1.0"><img src="docs/art/badge-release.svg" alt="Release v0.1.0"></a>
  <a href="#passes-28"><img src="docs/art/badge-target.svg" alt="VB5/6 Native x86 and P-Code"></a>
  <a href="package.json"><img src="docs/art/badge-node.svg" alt="Node.js >= 22.16.0"></a>
  <a href="package.json"><img src="docs/art/badge-deps.svg" alt="0 Runtime Dependencies Offline"></a>
  <a href="LICENSE"><img src="docs/art/badge-license.svg" alt="MIT License"></a>
</p>
<p>
  <a href="docs/recovery-28.md"><img src="docs/art/badge-passes.svg" alt="28 Review Passes"></a>
  <a href="docs/format.md"><img src="docs/art/badge-tables.svg" alt="31 Evidence CSV Tables"></a>
  <a href="https://github.com/Technoetic/vb6-recovery/actions"><img src="docs/art/badge-tests.svg" alt="36 Passing Offline Tests"></a>
  <a href="#agent-plugins"><img src="docs/art/badge-hosts.svg" alt="Codex, Claude Code, Antigravity Hosts"></a>
  <a href="THIRD_PARTY.md"><img src="docs/art/badge-core.svg" alt="VBLens v1.1.0 Core Engine"></a>
</p>

[📦 Windows x64용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0-win-x64.zip) · [🌐 공용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0.zip) · [🇺🇸 English](docs/english.md) · [📋 1~28차 검토 가이드](docs/recovery-28.md) · [🧾 출력·검증 형식](docs/format.md)

</div>

<!-- md-viz:start:kpi -->
![VB6 Recovery v0.1.0 — Verified Offline Footprint](docs/art/kpi.svg)
<!-- md-viz:end:kpi -->

---

## 🌊 오프라인 정적 복원 파이프라인

```mermaid
flowchart LR
    IN["📦 PE32 바이너리\n.exe · .dll · .ocx\n(최대 256 MiB)"]:::src --> CORE["⚙️ VBLens v1.1.0\nNative x86 / P-Code\n워커 격리 추출"]:::cyan
    CORE --> RAW["🧱 raw-utf8/\n디컴파일 기준본 보존"]:::slate
    CORE --> GUARD["🛡️ 조건부 보정 6차\n오류테이블 · 컨트롤 · 프레임"]:::lime
    CORE --> FLOW["🧭 흐름·거래 분석\n블록 · Switch · GoSub · 경로"]:::magenta
    RAW & GUARD & FLOW --> OUT["🗂️ review-utf8/ · vb6-<cp>/\n31개 evidence/*.csv\nindex.html · SHA256SUMS"]:::amber
    OUT --> CHK["✅ verify / compare\n결정적 ZIP · 해시 재검증"]:::violet

    classDef src fill:#131621,stroke:#38bdf8,color:#f8fafc,stroke-width:2px
    classDef cyan fill:#083344,stroke:#00f5d4,color:#ccfbf1,stroke-width:2px
    classDef slate fill:#1e293b,stroke:#94a3b8,color:#f8fafc,stroke-width:2px
    classDef lime fill:#1a2e05,stroke:#c8ff00,color:#ecfccb,stroke-width:2px
    classDef magenta fill:#500724,stroke:#ff2e93,color:#fce7f3,stroke-width:2px
    classDef amber fill:#451a03,stroke:#ffbb54,color:#fef3c7,stroke-width:2px
    classDef violet fill:#2e1065,stroke:#c084fc,color:#f3e8ff,stroke-width:2px
```

---

## 🪟 Windows에서 파일 하나로 시작하기

1. [휴대용 ZIP과 SHA256SUMS](https://github.com/Technoetic/vb6-recovery/releases/tag/v0.1.0)를 받아 압축을 풉니다. Windows x64용에는 Node.js가 들어 있습니다.
2. 분석 권한이 있는 `.exe`, `.dll`, `.ocx` 한 개를 **<kbd>Recover.cmd</kbd>에 끌어다 놓습니다.** 더블클릭하면 파일 선택창이 열립니다.
3. 원본 옆 `파일명.recovered` 폴더에서 **`index.html`**을 엽니다. 프로시저를 고르면 해당 소스 행으로 이동합니다. 먼저 검토 표식과 인수, 거래 호출을 확인하세요.

> [!TIP]
> 결과 폴더가 이미 있거나 원본 위치가 읽기 전용이면 아래 명령에서 <kbd>--out</kbd>으로 새 위치를 지정합니다. Windows 휴대용은 `node` 대신 `.\runtime\node.exe`를 사용할 수 있습니다.

---

## ⚡ 명령 한 번으로 복원하기

> [!IMPORTANT]
> 공용 ZIP이나 소스 체크아웃에서는 **Node.js 22.16 이상**이 필요합니다. 압축을 푼 폴더에서 실행하세요. 일반 사용에는 `npm install`, VB6 IDE, 별도 디컴파일러, API 키가 필요 없습니다.

```powershell
node bin/vb6-recovery.mjs "C:\Legacy\Sample.exe" --out "D:\Review\Sample-01" --zip
```

복원과 파일 검증을 한 번에 수행합니다. <kbd>--zip</kbd>은 선택 사항으로 결과 폴더 안에 검증한 `recovery.zip`을 만듭니다. 대상은 실행하지 않으며 복원 명령은 네트워크를 사용하지 않습니다.

### 🧪 파일 없이 먼저 시험하기

```sh
node bin/vb6-recovery.mjs doctor
node bin/vb6-recovery.mjs demo --out demo.recovered --zip
node bin/vb6-recovery.mjs verify demo.recovered
```

> [!NOTE]
> 예제는 실행할 수 없는 합성 데이터로 실제 파서를 통과합니다. `demo.recovered/index.html`에서 `Quantity`를 클릭하면 `var_14 = 42`가 보입니다. `demo --native`는 단일 반환 명령을 가진 빈 본문이 검토 대상으로 남는 사례입니다.

---

<a id="passes-28"></a>

## 🔬 28차례의 복원 경험을 어떻게 담았나

한 번의 추출에서 **28가지 관점으로 같은 결과를 검토**합니다. 원시 추출본을 보존하고 증거가 충분한 변경만 검토본에 기록합니다. 예를 들어 오류 처리 목적지는 함수 내부의 블록 주소와 유일한 오류 테이블이 일치해야 연결합니다. 조건 분기 앞의 스택 상태를 반영한 별도 해석은 해당 행 아래에서 검토할 수 있습니다.

<details open>
<summary><strong>📊 28차 검토 관점 · 자동화 분포 · 오프라인 안전 한도 대시보드 (Pure-SVG)</strong></summary>

<br>

| 🍩 28차 처리 모드 구성 (`lib/rounds.mjs`) | 🔥 4개 구간 × 3모드 분포 매트릭스 |
|:---:|:---:|
| ![28 Review Passes by Automation Mode](docs/art/rounds-donut.svg) | ![4 Review Phases x 3 Automation Modes](docs/art/rounds-heatmap.svg) |

| 🌊 구간 → 처리 모드 배분 흐름 (`28` passes) | 📏 Fail-Closed 오프라인 용량 상한 (`docs/format.md`) |
|:---:|:---:|
| ![Phase-to-Mode Allocation Across 28 Passes](docs/art/evidence-sankey.svg) | ![Fail-Closed Offline Safety Caps](docs/art/limits-bar.svg) |

</details>

<!-- md-viz:start:rounds-timeline -->
![28-Pass Review Matrix (Passes 1 to 28 in lib/rounds.mjs)](docs/art/rounds-timeline.svg)
<!-- md-viz:end:rounds-timeline -->

### 🎬 1~28차 관점 스캔 시퀀서 (`lib/rounds.mjs` 실측 패턴)

<!-- md-viz:start:recovery-loop -->
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/art/recovery-loop.png">
  <img src="docs/art/recovery-loop.gif" width="840" alt="VB6 Recovery 28-Pass Sequencer (Passes 1 to 28 across inventory, guarded, and review modes)">
</picture>
<!-- md-viz:end:recovery-loop -->

> 🟦 **Track 1 — 추출 (`inventory`, 6개 차수):** `1, 3, 9, 12, 13, 28` · 🟩 **Track 2 — 조건부 보정 (`guarded`, 6개 차수):** `2, 4, 5, 7, 11, 27` · 🟥 **Track 3 — 직접 검토 (`review`, 16개 차수):** `6, 8, 10, 14–26`

### 🧮 28차 후보 합집합과 Fail-Closed 검증 조건

각 차수 $r \in \{1, \dots, 28\}$ 는 필터 집합 $F_r$ 의 합집합으로 후보 프로시저를 선별하므로 한 프로시저가 여러 차수에 중복 속할 수 있습니다(`lib/rounds.mjs`). 또한 승인 편집 `--edits` 와 제어 흐름 탐색은 아래 불변 조건을 모두 만족해야 실행됩니다(`docs/format.md`):

$$R(p) = \left\{\, r \in \{1,\dots,28\} \;\middle|\; \exists\, k \in F_r,\; \text{match}(p, k) \,\right\}, \qquad \sum_{r=1}^{28} |C_r| \ge \left|\bigcup_{r=1}^{28} C_r\right|$$

$$\text{Apply}(e) \iff H(\text{in}) = e.\text{input} \;\land\; H(\text{eng}) = e.\text{engine} \;\land\; H(\text{line}_{p,\ell,\text{va}}) = e.\text{before}, \qquad d_{\text{GoSub}} \le 16,\quad |S| \le 10^5$$

### 🗂️ 산출물 바로 찾기

| 하려는 일 | 먼저 볼 곳 |
|---|---|
| 폼, 모듈, 클래스 읽기 | `review-utf8/`, `viewer/`, `index.html` |
| 보정 전후 비교 | `raw-utf8/`, `evidence/changes.csv`, `evidence/alternatives.csv` |
| VB6 문자셋으로 내보낸 프로젝트 확인 | `vb6-<codepage>/Project.vbp`, `evidence/encoding.csv` |
| 이벤트와 외부 라이브러리 추적 | `controls.csv`, `events.csv`, `bindings.csv`, `components.csv` |
| 거래 시작과 커밋·롤백 후보 확인 | `transactions.csv`, `receivers.csv`, `paths.csv`, `routes.csv` |
| 이관 테스트 계획 세우기 | `rounds.csv`, `manualChecks.csv`, `issues.csv` |
| 파일과 수치 대조 | `run.json`, `inventory.json`, `SHA256SUMS`, `verify` |

CSV는 모두 `evidence/`에 있습니다. [28차 검토 가이드](docs/recovery-28.md)는 단계별 자동화 범위와 별도 확인 항목을 설명합니다. [출력과 검증 형식](docs/format.md)에는 변경 승인, 재실행, 비교 예제가 있습니다.

### 🔁 검토자 승인 편집(`--edits`) 및 전후 비교(`compare`) 루프

```mermaid
sequenceDiagram
    autonumber
    participant R as 👤 검토자
    participant C as ⚙️ vb6-recovery CLI
    participant D as 🗂️ pass1.recovered / pass2.recovered

    R->>C: demo / recover 실행 (원본 바이너리)
    C->>D: raw-utf8 · review-utf8 · 31개 evidence CSV · SHA256SUMS 기록
    R->>D: index.html 및 evidence/alternatives.csv 확인
    R->>C: edits.json 작성 (입력·엔진·VA·before 해시 바인딩) + --edits 재실행
    C->>D: 해시 일치 시에만 새 폴더(pass2.recovered)에 반영 (기존 폴더 덮어쓰기 금지)
    R->>C: compare pass1.recovered pass2.recovered && verify pass2.recovered
    C-->>R: 프로시저 단위 변경·미확인 표식 증감 및 SHA-256 무결성 확인
```

---

<a id="agent-plugins"></a>

## 🤖 에이전트 플러그인으로 설치하기

필요한 호스트 한 곳에만 설치하면 됩니다. 저장소에서 설치할 때는 Node.js를 준비하세요. 호스트의 설치와 대화에는 각 서비스의 네트워크 및 데이터 정책이 적용됩니다. 소스 반출이 제한된 환경에서는 독립 실행기를 사용하세요.

<kbd>Codex</kbd> · <kbd>Claude Code</kbd> · <kbd>Antigravity CLI</kbd>

**Codex**

```sh
codex plugin marketplace add Technoetic/vb6-recovery@v0.1.0
codex plugin add vb6-recovery@vb6-recovery-local
```

**Claude Code**

```sh
claude plugin marketplace add Technoetic/vb6-recovery
claude plugin install vb6-recovery@vb6-recovery-local
```

**Antigravity CLI**는 압축을 푼 공용 ZIP 또는 저장소 루트에서 실행합니다.

```sh
agy plugin validate . --strict
agy plugin install .
```

설치 후 새 세션에서 다음처럼 요청할 수 있습니다.

> vb6-recovery로 내가 관리하는 VB6 파일을 새 폴더에 복원해. 원문과 문자열은 밖으로 보내지 말고, 검증 결과와 먼저 검토할 항목만 알려줘.

---

## 🎛️ 자주 쓰는 옵션

| 옵션 | 쓰는 경우 |
|---|---|
| <kbd>--encoding cp949</kbd> | 한국어 폼의 자동 문자셋 추정이 맞지 않을 때 |
| <kbd>--no-system-libs</kbd> | Windows의 ADO와 OCX 메타데이터를 사용하지 않을 때 |
| <kbd>--library-dir DIR</kbd> | 로컬 폴더에서 이름과 GUID가 일치하는 OCX를 찾을 때 |
| <kbd>--type-lib FILE</kbd> | 신뢰할 수 있는 MSFT 형식의 타입 라이브러리를 명시할 때 |
| <kbd>--no-resources</kbd> | 그림 목록과 해시만 필요할 때 |
| <kbd>--edits FILE</kbd> | 같은 입력에 대해 검토자가 승인한 변경을 재적용할 때 |
| <kbd>--json</kbd>, <kbd>--strict</kbd> | 기계 판독 결과나 검토 표식에 따른 종료 코드가 필요할 때 |

`node bin/vb6-recovery.mjs --help`로 전체 옵션을 볼 수 있습니다.

---

## 🛡️ 해석 범위와 주의사항

> [!WARNING]
> 원본 주석, 지역 변수명, 최적화로 사라진 로직은 실행 파일만으로 확정할 수 없습니다. 프로시저 개수나 `verify` 통과는 원본 일치율을 뜻하지 않으며, `candidatesByRound`는 차수 간 중복이 있으므로 합산해 복원율을 계산하지 마세요. 컴파일 가능성과 동작 동일성은 별도 시험이 필요합니다.

> [!CAUTION]
> **복원 권한이 있는 로컬 파일**만 사용하세요. 결과에는 소스, 데이터베이스 관련 문자열, 개인정보 등이 남을 수 있으므로 **폴더와 ZIP 전체를 비공개로 보관하세요.** 보고서와 추출물은 신뢰하지 않는 데이터로 다루고 업무 환경에서 실행하지 마세요. 알 수 없는 파일은 격리된 환경에서만 정적 검토하세요.

- 온전한 VB 헤더가 있는 **32비트 x86 PE**가 대상입니다. VB.NET, 64비트, 보호 해제나 패킹 해제는 지원하지 않습니다.
- Windows 기본 모드에서는 시스템 ADO와 참조된 일부 OCX의 타입 정보를 바이트로 읽습니다. COM 등록이나 프로그램 실행은 하지 않습니다. 외부 참조와 서명, 이미지 리소스 연결은 사람이 확인해야 합니다.

---

## 🗂️ 저장소 구조

<details>
<summary><strong>📁 실제 저장소 디렉터리 트리 펼치기 (<code>tree_gen.py</code> 자동 생성)</strong></summary>

<br>

<!-- md-viz:start:repo-tree -->
```text
vb6-recovery/              ← VB6 Recovery 루트 (오프라인 정적 복원·3호스트 플러그인)
├── .agents/               ← Codex 로컬 마켓플레이스 등록 매니페스트
│   └── plugins/           ← Codex 플러그인 마켓플레이스 정의
├── .claude-plugin/        ← Claude Code 플러그인·마켓플레이스 매니페스트
│   ├── marketplace.json   ← Claude Code 마켓플레이스 색인
│   └── plugin.json        ← Claude Code 플러그인 메타데이터
├── .codex-plugin/         ← Codex 플러그인 매니페스트
│   └── plugin.json        ← Codex 플러그인 메타데이터
├── .github/               ← GitHub Actions 오프라인 CI 워크플로
│   └── workflows/         ← Win/Linux × Node 22.16/24 검증·코어 재빌드 CI
├── assets/                ← 플러그인 아이콘 (SVG/PNG)
│   ├── icon.png           ← 3개 호스트 공통 PNG 아이콘
│   └── icon.svg           ← 저장소 벡터 로고 아이콘
├── bin/                   ← CLI 실행 진입점
│   └── vb6-recovery.mjs   ← recover · demo · verify · compare · doctor 진입점
├── docs/                  ← 다국어 문서·28차 가이드·출력 형식·README 시각 자산
│   ├── art/               ← 무설치 stdlib 생성 네온 배지·SVG 차트·GIF/PNG
│   ├── english.md         ← 영문 사용 설명서
│   ├── format.md          ← 출력 폴더·31개 CSV·승인 편집·종료 코드 명세
│   └── recovery-28.md     ← 1~28차 관점별 자동화 범위 및 검토 가이드
├── lib/                   ← 무의존성 ESM 오프라인 복원·흐름·검증 모듈 (16종)
│   ├── alternatives.mjs   ← 조건 분기 스택 보존 미반영 해석 후보 수집
│   ├── arguments.mjs      ← 실제 인수·초과 정리 크기·ByRef 판별
│   ├── engine.mjs         ← 고정 해시 VBLens 코어 로더
│   ├── example.mjs        ← 실행 불가 합성 P-Code/Native 데모 픽스처
│   ├── files.mjs          ← 안전 경로·SHA-256·CSV 수식 이스케이프·주소 포맷
│   ├── flow.mjs           ← 블록·거래 시작점·수신자·경로·라우트 탐색
│   ├── frames.mjs         ← 분할 호출 프레임(split-frame) 보정 규칙
│   ├── gaps.mjs           ← 미도달 구간(fill/table/gapInstructions) 분류
│   ├── inventory.mjs      ← 객체·프로시저·인코딩·체크섬 인벤토리 구성
│   ├── native-flow.mjs    ← 네이티브 x86 분기표·GoSub·오류 핸들러 해석
│   ├── recover.mjs        ← 단일 추출·28차 분류·산출물 생성 오케스트레이터
│   ├── report.mjs         ← 오프라인 HTML 뷰어(`index.html`·`viewer/`) 생성
│   ├── review.mjs         ← 조건부 보정 규칙 및 승인 편집(`--edits`) 적용
│   ├── rounds.mjs         ← 1~28차 검토 일정·필터 조건·근거 표 정의
│   ├── verify.mjs         ← 무결성 검증(`verify`) 및 전후 비교(`compare`)
│   └── worker.mjs         ← 타임아웃 격리 워커 스레드 실행기
├── scripts/               ← 패키지 검증·엔진 재빌드·결정적 릴리스 패키징
│   ├── build-engine.mjs   ← VBLens v1.1.0 고정 코어 결정적 재빌드·검증
│   ├── check-package.mjs  ← 매니페스트·링크·문법·doctor 정합성 게이트
│   ├── files.mjs          ← 무글롭 명시 배포 파일 목록 및 바이너리 검증
│   └── release.mjs        ← 공용·Windows x64 휴대용 ZIP 및 SHA256SUMS 생성
├── skills/                ← 에이전트 스킬 정의 (`$vb6-recovery`)
│   └── vb6-recovery/      ← SKILL.md 및 OpenAI/Codex 에이전트 메타데이터
├── test/                  ← 오프라인 자동화 테스트 6개 스위트 (36건)
│   ├── cli.test.mjs       ← CLI·ZIP 결정성·편집 재적용·덮어쓰기 방지 시험
│   ├── evidence.test.mjs  ← 안전 파일명·오류 핸들러·거래 경로 시험
│   ├── frames.test.mjs    ← 분할 프레임·후보 격리 시험
│   ├── gaps.test.mjs      ← 미도달 구간·채움 바이트 분류 시험
│   ├── native.test.mjs    ← 네이티브 보정·폼 재시도·CJK 왕복 시험
│   └── paths.test.mjs     ← Select Case 분기표·GoSub·수신자 동일성 시험
├── vendor/                ← 고정 해시 번들 엔진 및 제3자 라이선스
│   ├── licenses/          ← VBLens · fflate · iconv-lite · Apache-2.0 고지
│   ├── engine.json        ← 번들 코어 패키지 버전 및 SHA-256 고정표
│   └── vblens.cjs         ← 번들된 VBLens v1.1.0 정적 디컴파일 코어
├── LICENSE                ← MIT 오픈소스 라이선스
├── package-lock.json      ← 개발·재빌드 도구 고정 잠금표
├── package.json           ← Node >= 22.16.0 무런타임의존성 패키지 정의
├── plugin.json            ← Antigravity CLI 플러그인 매니페스트
├── README.md              ← 한국어 대표 안내서 및 시각화 대시보드
├── Recover.cmd            ← Windows 드래그 앤 드롭 실행기
└── THIRD_PARTY.md         ← 제3자 구성 요소·라이선스·재빌드 안내
```
<!-- md-viz:end:repo-tree -->

</details>

---

## 🧰 개발과 출처

정적 디컴파일 엔진은 [VBLens v1.1.0](https://github.com/SoWhatNaniv/VBLens/tree/24d9dd897fc58c615433c5afc0192d5f214676fb)의 코어를 사용합니다. 이 프로젝트는 별도 도구로, 폼 보정과 근거 추적, 검토 화면, 검증 및 3개 호스트용 플러그인 구성을 제공합니다. [라이선스와 재빌드](THIRD_PARTY.md)에서 원본과 수정 범위를 확인하세요.

아래 개발 명령은 Git 저장소를 내려받은 폴더에서 실행합니다.

```sh
npm test
npm run check
npm run release
```

코드와 문서는 [MIT](LICENSE)로 제공합니다. 제3자 구성 요소는 각 라이선스를 따릅니다.

<img src="assets/icon.svg" width="76" height="76" alt="">

# VB6 Recovery

**VB6 실행 파일 하나를 넣으면 폼, 모듈, 호출 관계와 검토할 코드를 한 폴더에 정리합니다.**

Classic Visual Basic 5/6 · Native x86 / P‑Code · Windows, macOS, Linux

[Windows x64용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0-win-x64.zip) · [공용 ZIP](https://github.com/Technoetic/vb6-recovery/releases/download/v0.1.0/vb6-recovery-v0.1.0.zip) · [English](docs/english.md) · [1~28차 검토 가이드](docs/recovery-28.md)

## Windows에서 파일 하나로 시작하기

1. [휴대용 ZIP과 SHA256SUMS](https://github.com/Technoetic/vb6-recovery/releases/tag/v0.1.0)를 받아 압축을 풉니다. Windows x64용에는 Node.js가 들어 있습니다.
2. 분석 권한이 있는 `.exe`, `.dll`, `.ocx` 한 개를 **`Recover.cmd`에 끌어다 놓습니다.** 더블클릭하면 파일 선택창이 열립니다.
3. 원본 옆 `파일명.recovered` 폴더에서 **`index.html`**을 엽니다. 프로시저를 고르면 해당 소스 행으로 이동합니다. 먼저 검토 표식과 인수, 거래 호출을 확인하세요.

결과 폴더가 이미 있거나 원본 위치가 읽기 전용이면 아래 명령에서 `--out`으로 새 위치를 지정합니다. Windows 휴대용은 `node` 대신 `.\runtime\node.exe`를 사용할 수 있습니다.

## 명령 한 번으로 복원하기

공용 ZIP이나 소스 체크아웃에서는 **Node.js 22.16 이상**이 필요합니다. 압축을 푼 폴더에서 실행하세요. 일반 사용에는 npm 설치, VB6 IDE, 별도 디컴파일러, API 키가 필요 없습니다.

```powershell
node bin/vb6-recovery.mjs "C:\Legacy\Sample.exe" --out "D:\Review\Sample-01" --zip
```

복원과 파일 검증을 한 번에 수행합니다. `--zip`은 선택 사항으로 결과 폴더 안에 검증한 `recovery.zip`을 만듭니다. 대상은 실행하지 않으며 복원 명령은 네트워크를 사용하지 않습니다.

### 파일 없이 먼저 시험하기

```sh
node bin/vb6-recovery.mjs doctor
node bin/vb6-recovery.mjs demo --out demo.recovered --zip
node bin/vb6-recovery.mjs verify demo.recovered
```

예제는 실행할 수 없는 합성 데이터로 실제 파서를 통과합니다. `demo.recovered/index.html`에서 `Quantity`를 클릭하면 `var_14 = 42`가 보입니다. `demo --native`는 단일 반환 명령을 가진 빈 본문이 검토 대상으로 남는 사례입니다.

## 28차례의 복원 경험을 어떻게 담았나

한 번의 추출에서 **28가지 관점으로 같은 결과를 검토**합니다. 원시 추출본을 보존하고 증거가 충분한 변경만 검토본에 기록합니다. 예를 들어 오류 처리 목적지는 함수 내부의 블록 주소와 유일한 오류 테이블이 일치해야 연결합니다. 조건 분기 앞의 스택 상태를 반영한 별도 해석은 해당 행 아래에서 검토할 수 있습니다.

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

## 에이전트 플러그인으로 설치하기

필요한 호스트 한 곳에만 설치하면 됩니다. 저장소에서 설치할 때는 Node.js를 준비하세요. 호스트의 설치와 대화에는 각 서비스의 네트워크 및 데이터 정책이 적용됩니다. 소스 반출이 제한된 환경에서는 독립 실행기를 사용하세요.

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

## 자주 쓰는 옵션

| 옵션 | 쓰는 경우 |
|---|---|
| `--encoding cp949` | 한국어 폼의 자동 문자셋 추정이 맞지 않을 때 |
| `--no-system-libs` | Windows의 ADO와 OCX 메타데이터를 사용하지 않을 때 |
| `--library-dir DIR` | 로컬 폴더에서 이름과 GUID가 일치하는 OCX를 찾을 때 |
| `--type-lib FILE` | 신뢰할 수 있는 MSFT 형식의 타입 라이브러리를 명시할 때 |
| `--no-resources` | 그림 목록과 해시만 필요할 때 |
| `--edits FILE` | 같은 입력에 대해 검토자가 승인한 변경을 재적용할 때 |
| `--json`, `--strict` | 기계 판독 결과나 검토 표식에 따른 종료 코드가 필요할 때 |

`node bin/vb6-recovery.mjs --help`로 전체 옵션을 볼 수 있습니다.

## 해석 범위와 주의사항

- **복원 권한이 있는 로컬 파일**만 사용하세요. 온전한 VB 헤더가 있는 32비트 x86 PE가 대상입니다. VB.NET, 64비트, 보호 해제나 패킹 해제는 지원하지 않습니다.
- 원본 주석, 지역 변수명, 최적화로 사라진 로직은 실행 파일만으로 확정할 수 없습니다. 프로시저 개수나 검증 통과는 원본 일치율을 뜻하지 않습니다. 컴파일 가능성과 동작 동일성은 별도 시험이 필요합니다.
- 결과에는 소스, 데이터베이스 관련 문자열, 개인정보 등이 남을 수 있습니다. **폴더와 ZIP 전체를 비공개로 보관하세요.** 보고서와 추출물은 신뢰하지 않는 데이터로 다루고 업무 환경에서 실행하지 마세요. 알 수 없는 파일은 격리된 환경에서만 정적 검토하세요.
- Windows 기본 모드에서는 시스템 ADO와 참조된 일부 OCX의 타입 정보를 바이트로 읽습니다. COM 등록이나 프로그램 실행은 하지 않습니다. 외부 참조와 서명, 이미지 리소스 연결은 사람이 확인해야 합니다.

## 개발과 출처

정적 디컴파일 엔진은 [VBLens v1.1.0](https://github.com/SoWhatNaniv/VBLens/tree/24d9dd897fc58c615433c5afc0192d5f214676fb)의 코어를 사용합니다. 이 프로젝트는 별도 도구로, 폼 보정과 근거 추적, 검토 화면, 검증 및 3개 호스트용 플러그인 구성을 제공합니다. [라이선스와 재빌드](THIRD_PARTY.md)에서 원본과 수정 범위를 확인하세요.

아래 개발 명령은 Git 저장소를 내려받은 폴더에서 실행합니다.

```sh
npm test
npm run check
npm run release
```

코드와 문서는 [MIT](LICENSE)로 제공합니다. 제3자 구성 요소는 각 라이선스를 따릅니다.

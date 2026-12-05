# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | [简体中文](README.zh.md) | [日本語](README.ja.md) | **한국어** | [Español](README.es.md) | [Français](README.fr.md)

OpenCode **Rune**(네이티브 Rust 데스크톱 클라이언트) 플러그인입니다. 세션 composer의 거친 초안을 **현재 모델**로 더 명확하고 실행 가능한 프롬프트로 바꿉니다.

Electron 데스크톱 플러그인
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
를 Rune 데스크톱 플러그인 시스템용으로 JavaScript에 이식한 것입니다. 플러그인 계약 1.14에서 추가된 composer 초안 API(`Composer:Text` / `Composer:SetText`)를 사용하며 계약 **1.15**를 대상으로 합니다.

## 스크린샷

**1. 플러그인 활성화** — Rune이 플러그인을 처음 발견할 때(또는 파일이 변경된 후) 신뢰 확인을 요청합니다. **Enable**을 클릭합니다:

![플러그인 활성화](docs/images/trust-dialog.png)

**2. 초안 작성** — 세션 composer에 거친 초안을 입력합니다. 위쪽에 **Enhance**, **Enhance 2**, **Undo** 필이 표시됩니다:

![초안과 필](docs/images/composer-pills.png)

**3. 강화** — **Enhance**를 클릭합니다(또는 `/enhance` 실행). 초안은 그 자리에서 구조화된 프롬프트로 바뀌고, 성공 토스트에 **Undo**가 표시됩니다:

![강화됨](docs/images/enhanced.png)

**4. 실행 취소** — **Undo**(또는 토스트 버튼, `/enhance-undo`)를 클릭해 원래 초안으로 되돌립니다:

![실행 취소](docs/images/undo.png)

## 기능

- **두 가지 재작성 스타일**:
  - **Enhance**(`/enhance`, **Enhance** 필): 초안이 4개 섹션 프롬프트가 됩니다 — `## Goal` / `## Context` / `## Constraints` / `## Output Requirements`.
  - **Enhance 2**(`/enhance2`, **Enhance 2** 필): 초안이 안내형 프롬프트가 됩니다 — `## Goal` / `## Context` / `## Done Looks Like` / `## Avoid` / `## Check Your Work` — 끝에 대상 에이전트가 시작 전에 최대 5개의 확인 질문을 하라는 지시가 붙습니다.
- **현재 모델**: 재작성에는 composer에서 선택한 모델(variant 포함)을 사용합니다. 처음 사용할 때 모델 카탈로그가 아직 로딩 중일 수 있으며, 플러그인은 카탈로그가 준비될 때까지 기다렸다가 거부된 요청을 다시 시도합니다.
- **자동 교체**: 결과는 곧바로 composer에 기록됩니다 — 미리보기나 확인 대화상자가 없습니다. 후회되면 토스트의 **Undo**, **Undo** 필, 또는 `/enhance-undo`(세션마다 최근 1회)를 사용합니다.
- **세션 바인딩**: 실행은 시작한 세션에 묶입니다. 실행 중 세션을 바꾸면 결과가 보류되고 원래 세션으로 돌아올 때 전달됩니다. 다른 세션의 초안에는 절대 기록되지 않습니다.
- **언어 제어**: `/enhance-lang auto|zh|en`으로 재작성 결과의 언어를 고릅니다 — `auto`는 초안의 주 언어를 따르고(기본), `zh`는 중국어 간체, `en`은 영어를 강제합니다. 선택은 저장됩니다.
- **오류 보고**: 실패 시 구체적인 이유를 표시합니다 — 서버 오류는 그대로, 연결 수준 오류(시간 초과, 연결 재설정, DNS 실패)는 쉬운 말로 설명하고 원시 오류는 상세 정보로 남깁니다.
- 초안이 비어 있으면 → 안내 토스트(오류 아님). 현재 모델이 없거나 결과가 비어 있으면 → 토스트를 표시하고 초안은 그대로 둡니다. 생성 중에는 두 명령이 모두 비활성화됩니다.
- **자동 전송 없음** — 전송은 사용자가 합니다.

## 요구 사항

- 플러그인 계약 **1.15**의 OpenCode **Rune** 데스크톱 클라이언트(composer 초안 API는 1.14 이상 필요).
- OpenCode 서버가 `POST /api/experimental/generate/text`를 제공해야 합니다.

## 설치

### 방법 1: 사용자 플러그인 폴더(권장)

이 폴더를 Rune의 사용자 플러그인 디렉터리로 복사합니다:

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

Windows의 전체 경로는 보통 다음과 같습니다:

```text
C:\Users\<you>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

Rune을 다시 시작합니다. 첫 실행 시 서드파티 플러그인 신뢰 확인이 한 번 표시되면 **Enable**을 선택합니다. 이후 플러그인은 Settings → Plugins에 나타납니다.

> 참고: Rune의 데스크톱 데이터 디렉터리는 `%APPDATA%\rune-opencode`입니다. OpenCode CLI의 데이터 디렉터리(`~/.local/share/opencode`)가 아닙니다.

### 방법 2: 개발 폴더

`--plugin-dir`로 이 폴더를 지정해 Rune을 실행합니다. 개발 플러그인은 신뢰 확인 없이 로드됩니다:

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

`--plugin-hot`을 추가하면 저장 시 다시 로드합니다.

## 동작 방식

플러그인은 하나의 JavaScript window half(`init.js`)와 두 개의 메시지 카탈로그로 구성됩니다. **Enhance** / **Enhance 2**를 누르면:

1. `Composer:Text()`가 초안을 읽습니다. 비어 있으면 → 안내 토스트.
2. `Composer:Model()`이 현재 모델(id, provider, variant)을 확인합니다. 카탈로그가 아직 로딩 중이면 기다리고, 세션 레코드의 모델을 검증된 대체값으로 사용합니다.
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")`가 선택한 스타일의 고정 구조화 프롬프트로 초안을 다시 씁니다. Rune은 페이로드를 `{ data = { text } }`로 감싸 반환하며, 플러그인은 맨 `{ text }` 응답도 받아들입니다. "Model not found"가 오면 서버 카탈로그가 안정될 때까지 몇 번 재시도합니다.
4. 세션 가드가 호출 전후의 라우팅 세션을 비교합니다. 바뀌었다면 결과를 보류하고 돌아올 때 `Sessions.RoutedChanged`를 통해 전달합니다.
5. `Composer:SetText()`가 결과를 기록합니다. 기록을 확인한 뒤 성공 토스트를 표시하고, 토스트의 **Undo**가 저장한 원문을 다시 `Composer:SetText()`로 복원합니다.

Electron → Rune API 매핑과 세션 간 전달 설계는 [docs/MIGRATION.md](docs/MIGRATION.md)를 참고하십시오.

## 라이선스

MIT — [LICENSE](LICENSE)를 참고하십시오.
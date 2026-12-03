# opencode-desktop-prompt-enhancer — Rune

**English** | [简体中文](README.zh.md)

OpenCode **Rune** (the native Rust desktop client) plugin: turn a rough draft in
the session composer into a clearer, more actionable prompt using the **current
model**.

This is a full port of the Electron desktop plugin
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
(v0.3.1) to Rune's desktop plugin system (JavaScript). It uses the composer draft APIs added in
plugin contract 1.14 (`Composer:Text` / `Composer:SetText`) and targets contract
**1.15**.

## Screenshots

**1. Enable the plugin** — the first time Rune discovers the plugin (or after its files
change), it asks for trust. Click **Enable**:

![Enable the plugin](docs/images/trust-dialog.png)

**2. Write a draft** — type a rough draft in the session composer. The **Enhance** and
**Undo** pills sit above it:

![Draft and pills](docs/images/composer-pills.png)

**3. Enhance** — click **Enhance** (or run `/enhance`). The draft is rewritten in place
into the four-section structure, and a success toast offers **Undo**:

![Enhanced](docs/images/enhanced.png)

**4. Undo** — click **Undo** (or the toast button, or `/enhance-undo`) to restore the
original draft:

![Undo](docs/images/undo.png)

## Features

- **Enhance**: the `/enhance` command or the **Enhance / 增强** pill above the
  composer.
  - Reads the current draft (plain text) and generates an enhanced version with
    the **current model**, including its variant.
  - **Automatic replacement**: the result is written straight into the composer
    — no preview/confirm dialog. Regret it? Use **Undo** in the toast, the
    **Undo** pill, or `/enhance-undo`.
  - **Structured output**: the result always has four sections — `## Goal` /
    `## Context` / `## Constraints` / `## Output Requirements`.
  - **Session binding**: the run is bound to the session it started in. If you
    switch sessions while it runs, the result is held and delivered when you
    return to the original session; it is never written into another session's
    draft.
  - After a successful replacement the toast carries an **Undo** button;
    `/enhance-undo` or the **Undo / 撤销** pill restores the pre-enhancement text
    (most recent enhancement only).
- **Language control**: `/enhance-lang auto|zh|en` chooses the rewritten
  prompt's language — `auto` follows the draft's dominant language (default),
  `zh` forces Simplified Chinese, `en` forces English. The choice is persisted.
- **Error reporting**: failures show the concrete reason (HTTP status, server
  error, or network error) instead of failing silently.
- Empty draft → a guidance toast (not an error); no current model or empty
  result → toast, draft untouched. The command is disabled while generating.
- **Never auto-sends** — sending stays yours.

## Requirements

- OpenCode **Rune** desktop client with plugin contract **1.15** (the composer
  draft APIs require 1.14 or newer).
- The OpenCode server must expose `POST /api/experimental/generate/text`.

## Installation

### Option 1: user plugin folder (recommended)

Copy this folder to Rune's user plugin directory:

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

On Windows the full path is normally:

```text
C:\Users\<you>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

Restart Rune. The first launch shows a one-time trust prompt for a third-party
plugin; choose **Enable**. The plugin then appears under Settings → Plugins.

> Note: Rune's desktop data directory is `%APPDATA%\rune-opencode`. It is not
> the OpenCode CLI data directory (`~/.local/share/opencode`).

### Option 2: development folder

Launch Rune with `--plugin-dir` pointing at this folder. Dev plugins load
without the trust prompt:

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

Add `--plugin-hot` to reload on save.

## How it works

The plugin is a single Luau window half (`init.js`) plus two message catalogs.
On `/enhance`:

1. `Composer:Text()` reads the draft; empty → guidance toast.
2. `Composer:Model()` resolves the current model (id, provider, variant).
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` rewrites the
   draft with a fixed structured prompt (identical to the Electron version's).
   Rune returns the payload wrapped as `{ data = { text } }`; the plugin also
   accepts a bare `{ text }` response.
4. A session guard compares the routed session before and after the call. If it
   changed, the result is held and delivered on return via
   `Sessions.RoutedChanged`.
5. `Composer:SetText()` writes the result back; a success toast offers **Undo**,
   which restores the saved original via `Composer:SetText()` again.

See [docs/MIGRATION.md](docs/MIGRATION.md) for the full Electron → Rune API
mapping and the cross-session delivery design.

## License

MIT — see [LICENSE](LICENSE).

### 2026-12-04 2026-12-04 01:46:24 — 插件失效诊断与 JS 移植（会话续）

`	ext
请调用无头windows mcp来测试并升级代码
这是我点reload并打开的时候出现的提示，打不开 [image.png]
`

诊断结论：Rune dev 构建（12月3日更新）的插件宿主已从 Luau 运行时迁移到 JavaScript 模块
（contract 1.15：entry 字段 pattern 为 \.js$，默认 init.js；DLL 内无 .luau 加载逻辑）。
已安装插件的 init.luau 因此报 "the script has no init.luau" → Failed。

修复与升级：
1. init.luau → init.js（plugin.defineWindow JS API 完整移植，逻辑不变）。
2. plugin.toml entry = "init.js"。
3. 修复模型引用：Composer.Model().modelId 可能带 provider 前缀
   （numes/amazon/ergo-1.0:free），服务器要求裸目录 id —— 发送前剥离前缀。
4. 增加 120s 请求超时守卫（Promise.race + task.delay），避免 pill 永久卡在"增强中"。
5. README/README.zh/MIGRATION.md 同步更新。
6. 验证（windows-mcp 无头驱动真实 Rune 窗口）：信任对话框 Enable → 增强/撤销 pill 渲染 →
   输入 "fix the login bug" 点增强 → composer 变为 "## Goal…" 结构化提示 → 点撤销 →
   composer 恢复原文。端到端通过。
7. 提交 168807d 推送到 origin/main。

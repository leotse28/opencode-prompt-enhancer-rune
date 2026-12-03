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

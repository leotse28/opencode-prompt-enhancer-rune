# opencode-desktop-prompt-enhancer — Rune

**English** | [简体中文](README.zh.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md)

OpenCode **Rune** (the native Rust desktop client) plugin: turn a rough draft in
the session composer into a clearer, more actionable prompt using the **current
model**.

A JavaScript port of the Electron desktop plugin
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
to Rune's desktop plugin system. It uses the composer draft APIs added in plugin
contract 1.14 (`Composer:Text` / `Composer:SetText`) and targets contract
**1.15**.

## Screenshots

**1. Enable the plugin** — the first time Rune discovers the plugin (or after its files
change), it asks for trust. Click **Enable**:

![Enable the plugin](docs/images/trust-dialog.png)

**2. Write a draft** — type a rough draft in the session composer. The **Enhance**,
**Enhance 2** and **Undo** pills sit above it:

![Draft and pills](docs/images/composer-pills.png)

**3. Enhance** — click **Enhance** (or run `/enhance`). The draft is rewritten in place
into a structured prompt, and a success toast offers **Undo**:

![Enhanced](docs/images/enhanced.png)

**4. Undo** — click **Undo** (or the toast button, or `/enhance-undo`) to restore the
original draft:

![Undo](docs/images/undo.png)

## Features

- **Two rewrite styles**:
  - **Enhance** (`/enhance`, the **Enhance** pill): the draft becomes a
    four-section prompt — `## Goal` / `## Context` / `## Constraints` /
    `## Output Requirements`.
  - **Enhance 2** (`/enhance2`, the **Enhance 2** pill): the draft becomes a
    guided prompt — `## Goal` / `## Context` / `## Done Looks Like` /
    `## Avoid` / `## Check Your Work` — ending with an instruction for the
    target agent to ask up to five clarifying questions before starting.
- **Current model**: the rewrite uses the model selected in the composer,
  including its variant. On first use, while model catalogs are still loading,
  the plugin waits for them and retries a rejected request instead of failing.
- **Automatic replacement**: the result is written straight into the composer —
  no preview/confirm dialog. Regret it? Use **Undo** in the toast, the
  **Undo** pill, or `/enhance-undo` (most recent enhancement per session).
- **Session binding**: a run is bound to the session it started in. If you
  switch sessions while it runs, the result is held and delivered when you
  return to the original session; it is never written into another session's
  draft.
- **Language control**: `/enhance-lang auto|zh|en` chooses the rewritten
  prompt's language — `auto` follows the draft's dominant language (default),
  `zh` forces Simplified Chinese, `en` forces English. The choice is persisted.
- **Error reporting**: failures show the concrete reason — server errors verbatim,
  connection-level errors (timeouts, resets, DNS failures) as a plain-language
  cause with the raw error kept as detail.
- Empty draft → a guidance toast (not an error); no current model or empty
  result → toast, draft untouched. Both commands are disabled while generating.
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

The plugin is a single JavaScript window half (`init.js`) plus two message
catalogs. On **Enhance** / **Enhance 2**:

1. `Composer:Text()` reads the draft; empty → guidance toast.
2. `Composer:Model()` resolves the current model (id, provider, variant); while
   the catalogs are still loading the plugin waits, and the session record's
   model is used as a validated fallback.
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` rewrites the
   draft with a fixed structured prompt for the chosen style. Rune returns the
   payload wrapped as `{ data = { text } }`; the plugin also accepts a bare
   `{ text }` response. A "Model not found" answer is retried a few times while
   the server's catalog settles.
4. A session guard compares the routed session before and after the call. If it
   changed, the result is held and delivered on return via
   `Sessions.RoutedChanged`.
5. `Composer:SetText()` writes the result back; the write is confirmed before
   the success toast, and the toast offers **Undo**, which restores the saved
   original via `Composer:SetText()` again.

See [docs/MIGRATION.md](docs/MIGRATION.md) for the full Electron → Rune API
mapping and the cross-session delivery design.

## License

MIT — see [LICENSE](LICENSE).

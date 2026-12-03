# Migrating the Electron GUI plugin to Rune

This document records how each feature of the Electron plugin
([opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
v0.3.1, `src/gui.tsx`) maps onto Rune's Luau plugin API. It targets Rune plugin
contract **1.15** and was loaded and exercised with the Windows build
`0.0.0-dev-1381`.

## Background

The Electron desktop app loads a plugin's `./gui-experimental` export
(TypeScript/SolidJS, `@opencode/plugin/gui`). Rune embeds a Luau runtime and
loads `--!strict` Luau plugin folders (`plugin.toml` + `init.luau`). The two
APIs differ, but contract 1.14 added the composer draft methods this plugin
needs, and contract 1.15 is the version targeted here.

## Feature mapping

| Electron (`gui.tsx`) | Rune (this plugin) | Notes |
|---|---|---|
| `composer.text()` | `Composer:Text()` | since 1.14 |
| `composer.setText(x)` | `Composer:SetText(x)` | since 1.14 |
| `composer.focus()` | `Composer:Focus()` | since 1.14 |
| `composer.model()` → `{ modelID, providerID, variant }` | `Composer:Model()` → `{ modelId, providerId, variant }` | field names differ; wire format is `Model.Ref = { id, providerID, variant? }` |
| `ctx.client.experimental.generate.text({ prompt, model })` | `Server:RequestAsync("POST", "/api/experimental/generate/text", { prompt, model })` | same endpoint the Electron client wraps; Rune returns the payload wrapped as `{ data = { text } }` |
| `ctx.toast.show({ title, variant, actions })` | `Toast:Show({ title, variant, actions })` | `ToastAction.run` is the Undo button |
| `ctx.t(key)` + inline i18n tables | `I18n:T(key)` + `locales/{en,zh}.json` | same strings, verbatim |
| `Store.global(Prefs, { language: "auto" })` | `Store:Value("language", "auto")` + `[[stores]]` in `plugin.toml` | persisted in the app database |
| plain `lastOriginal` / `pending` locals | plain locals + `ctx:BindHotState(save, load)` | survives hot reload |
| `createSignal(busy)` | plain `busy` + `ctx:CreateSignal()`; consumers read `changed:Version()` | Rune's host cannot observe plain-local writes; the signal drives re-evaluation of the pill label and command `enabled` |
| `Command` `section: "prompt"`, `slash: { name }` | `ctx:AddCommand({ section = "prompt", slash = { name } })` | identical section value |
| `ComposerPill` | `ctx:AddComposerPill({ show, run })` | icons `"prompt"` and `"outline-undo"` |
| session binding: `ctx.sessions.current()?.key` | `Sessions:Routed()` + `serverId .. ":" .. id` | same guard semantics, with server id added to avoid cross-server id collisions |
| `createKeyed(...)` delivery on return | `Sessions.RoutedChanged:Connect(...)` + `Composer:SetText` | see below |

## Cross-session delivery

The Electron plugin parks a finished result when the user switches sessions
mid-enhancement (`pending` map), and writes it into the composer when the user
returns to the original session (`enhance.held` / `enhance.delivered`).

Rune can do the same without a per-session composer API:

1. When the routed session changes while a request is in flight, store
   `{ original, enhanced }` in `pending`, keyed by `serverId .. ":" .. sessionId`,
   and show `enhance.held`.
2. `Sessions.RoutedChanged` fires when the user returns. The handler waits for
   the new screen's composer to become active (`Composer:Active()`, with a few
   short retries), then calls `Composer:SetText(enhanced)` on the now-active
   composer.
3. The delivered result sets `lastOriginal` / `lastOriginalKey`, so the toast's
   Undo action, the Undo pill, and `/enhance-undo` all work exactly as they do
   for a same-session enhancement.

The session guard still prevents the failure mode the original guards against:
a result is never written into a different session's draft.

## Additions over the original

- `/enhance-lang auto|zh|en` — the Electron version stores the language
  preference but ships no switcher UI in v0.3.1; the Rune version adds a
  slash command so the stored preference is reachable.
- Hot-state persistence for `lastOriginal` and `pending`, so a hot reload does
  not lose an undo or a held result.

## Installation paths (Windows)

Rune's desktop data directory is **`%APPDATA%\rune-opencode`**, not the
OpenCode CLI's `~/.local/share/opencode`. User Luau plugins are discovered in:

```text
%APPDATA%\rune-opencode\plugins\<plugin-id>\plugin.toml
```

For development, launch the desktop binary with `--plugin-dir <folder>`; this
loads the folder as a `Dev` plugin and does not require the trust prompt.

## Verification

Verified against `C:\A1 soft\opencode-rune\opencode-desktop.exe` (the native
Rune binary, window title `OpenCode (Rune)`), using `--plugin-dir`:

- [x] `plugin.toml` parses against the contract 1.15 schema.
- [x] Plugin loads as a Dev-tier plugin; `/enhance`, `/enhance-undo`, and
      `/enhance-lang` register as commands.
- [x] The **Enhance / 增强** and **Undo / 撤销** pills render in a session
      composer.
- [x] End-to-end `/enhance`: the draft was replaced with the four-section
      rewrite from the current model.
- [x] Undo: the pre-enhancement draft was restored.
- [x] Cross-session delivery: switching away mid-run and returning to the
      original session delivered the enhanced text there.
- [x] `Composer:Text` / `SetText` / `Model` / `Focus` and
      `Sessions.RoutedChanged` are present in contract 1.15.

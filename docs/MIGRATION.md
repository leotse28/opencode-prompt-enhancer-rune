# Migrating the Electron prompt-enhancer to OpenCode Rune

This note maps the Electron GUI plugin (leotse28/opencode-desktop-prompt-enhancer
v0.3.1, `src/gui.tsx`) onto OpenCode Rune's desktop plugin API. It targets Rune plugin
contract **1.15**.

## Host model

Rune desktop plugins are JavaScript modules loaded by the app's plugin host
(OpenCode Electron's TypeScript/SolidJS `@opencode/plugin/gui` equivalent). A plugin
folder is `plugin.toml` + `init.js` (the window half; `app.js` optional). The manifest
schema: https://raw.githubusercontent.com/anomalyco/opencode-rune/dev/plugins/plugin.schema.json
The API typings: https://raw.githubusercontent.com/anomalyco/opencode-rune/dev/plugins/opencode.d.ts

## Layout

```
prompt-enhancer/
├─ plugin.toml     # id, name, version, contract, entry = "init.js", stores
├─ init.js         # window half: commands, composer pills, enhance/undo logic
└─ locales/
   ├─ en.json
   └─ zh.json
```

## Concept mapping (Electron → Rune)

| Electron (v0.3.1) | Rune (contract 1.15) |
|---|---|
| `/enhance` command | `ctx.AddCommand({ id, slash: { name: "enhance" }, run })` |
| Composer pill | `ctx.AddComposerPill({ id, show, run })` |
| Read draft | `ctx.GetService("Composer").Text()` |
| Write draft | `Composer.SetText(text)` + `Composer.Focus()` |
| Current model | `Composer.Model()` → `{ providerId, modelId, variant? }` |
| Model call | `Server.RequestAsync("POST", "/api/experimental/generate/text", { prompt, model })` |
| Toast with action | `Toast.Show({ title, variant, actions: [{ label, run }] })` |
| Settings persistence | `Store.Value("language", "auto")` (`[[stores]]` in `plugin.toml`) |
| i18n | `I18n.T(key)` + `locales/{en,zh}.json` |
| Session switch guard | `Sessions.Routed()` / `Sessions.RoutedChanged` |

## Rune-specific behaviors

- **Session binding**: the run is bound to `serverId + ":" + sessionId`. If the user
  switches sessions while the model runs, the result is held in `pending` and delivered
  when that session is routed again (`Sessions.RoutedChanged` + `Composer.Active()`
  polling, up to 5 × 50 ms).
- **Redraw signaling**: the host cannot observe writes to plain locals. Every redraw
  consumer (pill label, command enabled) reads `changed.Version()`, and every write to
  busy/undo state fires the `changed` signal afterwards.
- **Hot reload**: `ctx.BindHotState(save, load)` carries the undo/pending state across
  plugin reloads.
- **Response shape**: Rune wraps the generate payload as `{ data: { text } }`; the
  plugin also accepts bare `{ text }` and `{ data: "..." }`.

## History

- v0.3.1: Electron GUI plugin (TypeScript/SolidJS).
- Rune port 1.0.0: first as a Luau window half (`init.luau`); after Rune's plugin host
  moved from Luau to JavaScript modules (contract 1.15, entry pattern `.js`), rewritten
  as `init.js` against the JS API. Behavior unchanged.

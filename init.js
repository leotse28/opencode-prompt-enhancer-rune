// Prompt Enhancer for OpenCode Rune.
// Full port of the Electron GUI plugin (leotse28/opencode-desktop-prompt-enhancer v0.3.1),
// rewritten from the earlier Luau window half to the contract 1.15 JS plugin API:
//   /enhance + "Enhance" pill      read the composer draft, rewrite it with the current
//                                  model, write the result straight back into the composer
//   /enhance-undo + "Undo" pill    restore the pre-enhancement draft (last run only)
//   toast with an Undo action      after a successful replacement
//   language control               auto / zh / en, persisted (Store)
//   bilingual i18n                 en / zh
//   session binding                the run is bound to the session it started in; if the
//                                  user switches sessions mid-run, the result is held and
//                                  delivered when that session is routed again
//
// The original's cross-session delivery is preserved: Rune's Sessions.RoutedChanged signal
// tells us when the user returns, and Composer.SetText writes into the then-active composer.

const plugin = require("@opencode/plugin");

// The rewrite instruction sent to the current model (buildPrompt in the Luau half).
function buildPrompt(draft, language) {
    const lines = [
        "You are a prompt engineer for coding agents. Rewrite the user's draft below into a precise, self-contained instruction that an AI coding agent can execute directly.",
        "Preserve the user's intent and language, make the goal and constraints explicit, and do not invent requirements, file paths, or facts.",
    ];
    if (language === "zh") {
        lines.push("Write the rewritten prompt in Simplified Chinese.");
    } else if (language === "en") {
        lines.push("Write the rewritten prompt in English.");
    } else {
        lines.push("Write the rewritten prompt in the same language as the dominant language of the draft.");
    }
    lines.push("Structure the rewritten prompt with exactly these four sections, in this order, each starting with its header on its own line:");
    lines.push("## Goal");
    lines.push("## Context");
    lines.push("## Constraints");
    lines.push("## Output Requirements");
    lines.push("Fill each section with concise prose or bullets; omit a section's content only when it genuinely does not apply, leaving its header in place.");
    lines.push("Return only the rewritten prompt (the four sections above), with no preamble, commentary, or code fences.");
    lines.push("");
    lines.push("---");
    lines.push(draft);
    lines.push("---");
    return lines.join("\n");
}

module.exports = plugin.defineWindow((ctx) => {
    const Composer = ctx.GetService("Composer");
    const Sessions = ctx.GetService("Sessions");
    const Server = ctx.GetService("Server");
    const Toast = ctx.GetService("Toast");
    const I18n = ctx.GetService("I18n");
    const Store = ctx.GetService("Store");

    const language = Store.Value("language", "auto");

    let busy = false;
    let lastOriginal = null;
    let lastOriginalKey = null;
    const pending = {};

    // The host cannot observe writes to plain locals: every redraw consumer
    // (pill label, command enabled) reads changed.Version(), and every write
    // to busy/undo state fires the signal afterwards.
    const changed = ctx.CreateSignal();

    // Runs one enhance request and settles it once (pcall + task.spawn in the Luau half).
    function guard(request, done, failed) {
        task.spawn(async () => {
            let res;
            try {
                res = await request();
            } catch (err) {
                failed(String(err));
                return;
            }
            done(res);
        });
    }

    function keyFor(session) {
        if (session == null) {
            return null;
        }
        return session.serverId + ":" + session.id;
    }

    function routedKey() {
        return keyFor(Sessions.Routed());
    }

    function setBusy(value) {
        if (busy === value) {
            return;
        }
        busy = value;
        changed.Fire();
    }

    function oneLine(value) {
        const raw = typeof value === "string" ? value : String(value);
        const cleaned = raw.replace(/\s+/g, " ").trim();
        if (cleaned.length > 200) {
            return cleaned.slice(0, 197) + "\u2026";
        }
        return cleaned;
    }

    function responseError(res) {
        if (typeof res.error === "string" && res.error.length > 0) {
            return oneLine(res.error);
        }
        const json = res.json;
        if (json !== null && typeof json === "object") {
            const err = json.error;
            if (err !== null && typeof err === "object" && typeof err.message === "string") {
                return oneLine(err.message);
            }
            if (typeof err === "string") {
                return oneLine(err);
            }
            if (typeof json.message === "string") {
                return oneLine(json.message);
            }
        }
        if (typeof res.text === "string" && res.text.length > 0) {
            return oneLine(res.text);
        }
        return "HTTP " + String(res.status);
    }

    function deliverPending(session) {
        const key = keyFor(session);
        if (key == null) {
            return;
        }
        const held = pending[key];
        if (held == null) {
            return;
        }
        if (!Composer.Active()) {
            return;
        }
        delete pending[key];
        lastOriginal = held.original;
        lastOriginalKey = key;
        Composer.SetText(held.enhanced);
        Composer.Focus();
        changed.Fire();
        Toast.Show({
            title: I18n.T("enhance.delivered"),
            description: I18n.T("enhance.delivered.description"),
            variant: "success",
            actions: [
                { label: I18n.T("enhance.undo.pill"), run: () => undo() },
            ],
        });
    }

    function deliverWhenReady(session, attempt) {
        if (keyFor(Sessions.Routed()) !== keyFor(session)) {
            return;
        }
        if (Composer.Active()) {
            deliverPending(session);
            return;
        }
        // The route can change before the new screen's composer is mounted.
        if (attempt < 5) {
            task.delay(0.05, () => deliverWhenReady(session, attempt + 1));
        }
    }

    Sessions.RoutedChanged.Connect((session) => {
        if (session != null) {
            task.defer(() => deliverWhenReady(session, 0));
        }
    });

    function enhance() {
        if (busy) {
            return;
        }
        if (!Composer.Active()) {
            return;
        }
        setBusy(true);

        const sessionKey = routedKey();
        const draft = Composer.Text();
        const trimmed = (draft || "").trim();
        if (trimmed.length === 0) {
            Toast.Info(I18n.T("enhance.empty"));
            setBusy(false);
            return;
        }

        const model = Composer.Model();
        if (model == null) {
            Toast.Error(I18n.T("enhance.model-unavailable"));
            setBusy(false);
            return;
        }

        // Model.Ref wire format: { id, providerID, variant? }
        // The catalog id of nested providers may already carry the provider prefix
        // ("numes/amazon/ergo-1.0:free"); the server wants the bare catalog id.
        const bareId = model.modelId.startsWith(model.providerId + "/")
            ? model.modelId.slice(model.providerId.length + 1)
            : model.modelId;
        const modelRef = { id: bareId, providerID: model.providerId };
        if (model.variant != null) {
            modelRef.variant = model.variant;
        }

        guard(
            () => Promise.race([
                Server.RequestAsync("POST", "/api/experimental/generate/text", {
                    prompt: buildPrompt(draft, language.Get()),
                    model: modelRef,
                }),
                new Promise((_, reject) => {
                    task.delay(120, () => reject(new Error("Timed out after 120 s")));
                }),
            ]),
            (res) => {
                if (!res.ok) {
                    Toast.Error(I18n.T("enhance.failed"), responseError(res));
                    setBusy(false);
                    return;
                }
                const json = res.json;
                let text = "";
                if (json !== null && typeof json === "object") {
                    if (typeof json.text === "string") {
                        text = json.text;
                    } else if (json.data !== null && typeof json.data === "object" && typeof json.data.text === "string") {
                        text = json.data.text;
                    } else if (typeof json.data === "string") {
                        text = json.data;
                    }
                }
                const enhanced = text.trim();
                if (enhanced.length === 0) {
                    Toast.Error(I18n.T("enhance.empty-result"));
                    setBusy(false);
                    return;
                }

                // Session changed while the model ran: hold the result for the
                // original session instead of writing into another session's draft.
                if (routedKey() !== sessionKey) {
                    if (sessionKey != null) {
                        pending[sessionKey] = { original: draft, enhanced };
                        Toast.Info(I18n.T("enhance.held"));
                    }
                    setBusy(false);
                    return;
                }

                // Auto-replace: no confirmation dialog. The session guard above is
                // the safety net; undo (toast action / pill / command) covers regret.
                lastOriginal = draft;
                lastOriginalKey = sessionKey;
                Composer.SetText(enhanced);
                Composer.Focus();
                changed.Fire();
                setBusy(false);
                Toast.Show({
                    title: I18n.T("enhance.done"),
                    variant: "success",
                    actions: [
                        { label: I18n.T("enhance.undo.pill"), run: () => undo() },
                    ],
                });
            },
            (message) => {
                Toast.Error(I18n.T("enhance.failed"), oneLine(message));
                setBusy(false);
            },
        );
    }

    function undo() {
        if (lastOriginal == null) {
            Toast.Info(I18n.T("enhance.undo.empty"));
            return;
        }
        if (routedKey() !== lastOriginalKey) {
            Toast.Error(I18n.T("enhance.undo.wrong-session"));
            return;
        }
        if (!Composer.Active()) {
            Toast.Error(I18n.T("enhance.failed"), "No active composer");
            return;
        }
        const original = lastOriginal;
        lastOriginal = null;
        lastOriginalKey = null;
        Composer.SetText(original);
        Composer.Focus();
        changed.Fire();
        Toast.Success(I18n.T("enhance.undo.done"));
    }

    // Carries the undo/pending state across a hot reload.
    ctx.BindHotState(
        () => ({ lastOriginal, lastOriginalKey, pending }),
        (state) => {
            if (state == null || typeof state !== "object") {
                return;
            }
            lastOriginal = typeof state.lastOriginal === "string" ? state.lastOriginal : null;
            lastOriginalKey = typeof state.lastOriginalKey === "string" ? state.lastOriginalKey : null;
            if (state.pending !== null && typeof state.pending === "object") {
                for (const [key, value] of Object.entries(state.pending)) {
                    if (typeof key === "string" && value !== null && typeof value === "object" &&
                        typeof value.original === "string" && typeof value.enhanced === "string") {
                        pending[key] = { original: value.original, enhanced: value.enhanced };
                    }
                }
            }
        },
    );

    // /enhance - rewrite the current draft in place
    ctx.AddCommand({
        id: "enhance",
        title: I18n.T("enhance.title"),
        description: I18n.T("enhance.description"),
        section: "prompt",
        enabled: () => {
            changed.Version();
            return !busy;
        },
        slash: { name: "enhance" },
        run: () => {
            enhance();
        },
    });

    // /enhance-undo - restore the pre-enhancement draft
    ctx.AddCommand({
        id: "enhance-undo",
        title: I18n.T("enhance.undo.title"),
        description: I18n.T("enhance.undo.description"),
        section: "prompt",
        slash: { name: "enhance-undo" },
        run: () => {
            undo();
        },
    });

    // /enhance-lang <auto|zh|en> - output language, remembered
    ctx.AddCommand({
        id: "enhance-lang",
        title: "Enhance: set output language",
        description: "Choose the rewritten prompt's language: auto (follow the draft), zh or en",
        section: "prompt",
        slash: { name: "enhance-lang", arguments: true },
        run: (input) => {
            const value = input != null ? input.trim() : "";
            if (value !== "auto" && value !== "zh" && value !== "en") {
                Toast.Error("Usage: /enhance-lang auto|zh|en (current: " + String(language.Get()) + ")");
                return;
            }
            language.Set(value);
            Toast.Success("Enhance language: " + value);
        },
    });

    // "Enhance" pill: label flips to "Enhancing..." while busy
    ctx.AddComposerPill({
        id: "enhance",
        show: () => {
            changed.Version();
            return {
                icon: "prompt",
                label: busy ? I18n.T("enhance.pill.busy") : I18n.T("enhance.pill"),
            };
        },
        run: () => {
            enhance();
        },
    });

    // "Undo" pill
    ctx.AddComposerPill({
        id: "enhance-undo",
        show: () => {
            return {
                icon: "outline-undo",
                label: I18n.T("enhance.undo.pill"),
            };
        },
        run: () => {
            undo();
        },
    });

    // A hot reload may have restored a pending result for the current session.
    const routed = Sessions.Routed();
    if (routed != null) {
        task.defer(() => deliverWhenReady(routed, 0));
    }
});

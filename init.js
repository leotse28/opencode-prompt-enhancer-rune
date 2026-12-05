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
// Two rewrite styles, chosen by which button the user pressed:
// - "classic": the original four sections (Goal / Context / Constraints / Output Requirements).
// - "guided": the user's template - Goal with why, Context with files to read first, a verifiable
//   "Done looks like", an Avoid list of past mistakes, a "Check your work" self-test, and an
//   instruction for the TARGET agent to ask up to five clarifying questions before starting.
function buildPrompt(draft, language, mode) {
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
    if (mode === "guided") {
        lines.push("Structure the rewritten prompt with exactly these five sections, in this order, each starting with its header on its own line:");
        lines.push("## Goal");
        lines.push("## Context");
        lines.push("## Done Looks Like");
        lines.push("## Avoid");
        lines.push("## Check Your Work");
        lines.push("Fill each section with concise prose or bullets; omit a section's content only when it genuinely does not apply, leaving its header in place.");
        lines.push("In Goal, state what is wanted and why it matters. In Context, name who this is for, what already exists, and which files to read first. In Done Looks Like, spell out the exact expected output, its format and its length. In Avoid, list mistakes to watch out for and unwanted behavior. In Check Your Work, say how to test the result before delivering it.");
        lines.push("End the rewritten prompt with this line on its own line: Before you start, ask me up to five questions about anything unclear.");
    } else {
        lines.push("Structure the rewritten prompt with exactly these four sections, in this order, each starting with its header on its own line:");
        lines.push("## Goal");
        lines.push("## Context");
        lines.push("## Constraints");
        lines.push("## Output Requirements");
        lines.push("Fill each section with concise prose or bullets; omit a section's content only when it genuinely does not apply, leaving its header in place.");
    }
    lines.push("Return only the rewritten prompt (the sections above), with no preamble, commentary, or code fences.");
    lines.push("");
    lines.push("---");
    lines.push(draft);
    lines.push("---");
    return lines.join("\n");
}

// Pure undo decision (separated like buildPrompt): undo state is kept per session,
// so the only question is whether this session has an entry. Host I/O — the composer
// write, focus, and toasts — stays with the caller inside defineWindow.
function undoAction(lastOriginal) {
    if (lastOriginal == null) {
        return { action: "empty" };
    }
    return { action: "restore", original: lastOriginal };
}

module.exports = plugin.defineWindow((ctx) => {
    const Composer = ctx.GetService("Composer");
    const Sessions = ctx.GetService("Sessions");
    const Server = ctx.GetService("Server");
    const Toast = ctx.GetService("Toast");
    const I18n = ctx.GetService("I18n");
    const Store = ctx.GetService("Store");
    const Models = ctx.GetService("Models");

    const language = Store.Value("language", "auto");

    // Enhancing state, per session: a run only marks its own session busy, so
    // other sessions' pills stay clickable while the model runs elsewhere.
    const busy = new Set();
    // Undo state, per session: each session keeps the draft its own last
    // enhancement replaced, so the Undo pill never answers for another session.
    const undoByKey = new Map();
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
        const key = keyFor(Sessions.Routed());
        if (key != null) {
            return key;
        }
        // A draft has no routed session; its composer still belongs to one folder.
        return Composer.Active() ? "draft:" + Composer.Directory() : null;
    }

    function setBusy(sessionKey, value) {
        if (value ? busy.has(sessionKey) : !busy.has(sessionKey)) {
            return;
        }
        if (value) {
            busy.add(sessionKey);
        } else {
            busy.delete(sessionKey);
        }
        changed.Fire();
    }

    function isBusy(sessionKey) {
        return sessionKey != null && busy.has(sessionKey);
    }

    function oneLine(value) {
        const raw = typeof value === "string" ? value : String(value);
        // Keep the reason intact: the host caps a toast description at 240 chars,
        // and cutting earlier only hides what the server said.
        return raw.replace(/\s+/g, " ").trim();
    }

    // Connection-level failures (the request never completed) mapped to a cause a
    // user can act on. Bun's fetch reports these as "CODE: words" (ECONNRESET,
    // ECONNREFUSED, ...); browsers throw TypeError "Failed to fetch" / "NetworkError
    // when attempting to fetch resource"; Node uses "fetch failed" with a cause.
    const NETWORK_ERRORS = [
        { code: "ECONNRESET", cause: "The connection was closed before the request finished." },
        { code: "ECONNREFUSED", cause: "The server refused the connection." },
        { code: "EHOSTUNREACH", cause: "The server could not be reached." },
        { code: "ENETUNREACH", cause: "The network could not be reached." },
        { code: "ETIMEDOUT", cause: "The connection timed out." },
        { code: "EAI_AGAIN", cause: "The server address could not be resolved - check the network or DNS." },
        { code: "ENOTFOUND", cause: "The server address could not be resolved - check the network or DNS." },
        { code: "EPROTO", cause: "The secure connection could not be established." },
        { code: "CERT", cause: "The secure connection could not be verified." },
    ];

    function networkCause(message) {
        const raw = typeof message === "string" ? message : String(message);
        for (const e of NETWORK_ERRORS) {
            if (raw.includes(e.code)) {
                return e.cause;
            }
        }
        if (/failed to fetch|networkerror|network error|fetch failed|socket connection|connection closed|connection error|load failed/i.test(raw)) {
            return "The network request did not complete.";
        }
        return null;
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

    // Writes the enhanced text and confirms it landed: the host queues SetText
    // (app.later) and silently skips it when the composer is not editable, and a
    // tab switch between the call and the host's flush would send the words to
    // another session's composer. So after writing, poll until the composer
    // really holds the text and the route still names this session; a route
    // change parks the result as pending again instead of losing it.
    function writeEnhanced(key, original, enhanced) {
        Composer.SetText(enhanced);
        Composer.Focus();
        task.spawn(async () => {
            for (let attempt = 0; attempt < 20; attempt++) {
                await task.wait(0.05);
                const routed = routedKey();
                if (routed !== key) {
                    // The user left before the write landed: hold it for this session.
                    pending[key] = { original, enhanced };
                    changed.Fire();
                    Toast.Info(I18n.T("enhance.held"));
                    return;
                }
                if (Composer.Text() === enhanced) {
                    undoByKey.set(key, original);
                    changed.Fire();
                    Toast.Show({
                        title: I18n.T("enhance.delivered"),
                        description: I18n.T("enhance.delivered.description"),
                        variant: "success",
                        actions: [
                            { label: I18n.T("enhance.undo.pill"), run: () => undo() },
                        ],
                    });
                    return;
                }
                if (attempt === 9) {
                    // Half the budget gone and nothing landed: write again once.
                    Composer.SetText(enhanced);
                    Composer.Focus();
                }
            }
            // Never landed while still routed: report it instead of claiming success.
            Toast.Error(I18n.T("enhance.failed"), "The enhanced text could not be written into the composer.");
            changed.Fire();
        });
    }

    function deliverPending(key) {
        const held = pending[key];
        if (held == null) {
            return false;
        }
        if (!Composer.Active()) {
            return false;
        }
        delete pending[key];
        writeEnhanced(key, held.original, held.enhanced);
        return true;
    }

    function deliverWhenReady(session, attempt) {
        if (session == null || typeof session.id !== "string") {
            return;
        }
        // The RoutedChanged payload carries no serverId (the host's session_data
        // omits it), so keying the payload directly would miss every pending
        // entry. Resolve the key from the routed session once it names this id.
        const routed = Sessions.Routed();
        const key = routed != null && routed.id === session.id ? keyFor(routed) : null;
        if (key != null) {
            if (pending[key] == null) {
                return; // routed to this session, nothing held for it
            }
            if (deliverPending(key)) {
                return;
            }
        }
        // Not routed to this session yet, or its composer is not mounted:
        // RoutedChanged can fire before the route commits. Wait for it.
        if (attempt < 40) {
            task.delay(0.05, () => deliverWhenReady(session, attempt + 1));
        }
    }

    Sessions.RoutedChanged.Connect((session) => {
        if (session != null) {
            task.defer(() => deliverWhenReady(session, 0));
        }
    });

    function enhance(mode) {
        const style = mode === "guided" ? "guided" : "classic";
        const sessionKey = routedKey();
        if (isBusy(sessionKey)) {
            return;
        }
        if (!Composer.Active()) {
            return;
        }
        setBusy(sessionKey, true);
        const draft = Composer.Text();
        const trimmed = (draft || "").trim();
        if (trimmed.length === 0) {
            Toast.Info(I18n.T("enhance.empty"));
            setBusy(sessionKey, false);
            return;
        }

        // The composer's picker catalog loads asynchronously, and the server's own model
        // catalog can lag behind it: on a fresh install's first open the picker may name a
        // model the generate endpoint does not resolve yet ("Model not found"), and the
        // session record's fallback can be stale the same way. So: wait briefly for the
        // picker before falling back, validate the fallback against the host catalog, and
        // on a "Model not found" answer retry a few times, re-resolving the model each
        // time - by then the catalogs have settled and the same ref (or a corrected one)
        // resolves. The second click always worked because both catalogs had loaded by then.
        const session = Sessions.Routed();
        guard(
            async () => {
                const MAX_TRIES = 4;
                for (let triesLeft = MAX_TRIES; ; triesLeft--) {
                    let picked = Composer.Model();
                    for (let attempt = 0; picked == null && attempt < 30; attempt++) {
                        await task.wait(0.1);
                        picked = Composer.Model();
                    }
                    const model = picked != null
                        ? { providerId: picked.providerId, modelId: picked.modelId, variant: picked.variant }
                        : session != null && session.providerId != null && session.modelId != null
                            ? { providerId: session.providerId, modelId: session.modelId, variant: session.variant }
                            : null;
                    if (model == null) {
                        return { unavailable: true };
                    }
                    if (picked == null) {
                        // A stale session record may name a model the loaded catalog does not
                        // have; sending it would only produce the server's "Model not found".
                        const bare = model.modelId.startsWith(model.providerId + "/")
                            ? model.modelId.slice(model.providerId.length + 1)
                            : model.modelId;
                        const known = Models.List().some((entry) =>
                            entry.providerId === model.providerId &&
                            (entry.modelId === bare || entry.modelId === model.modelId));
                        if (!known) {
                            return { unavailable: true };
                        }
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
                    const res = await Promise.race([
                        Server.RequestAsync("POST", "/api/experimental/generate/text", {
                            prompt: buildPrompt(draft, language.Get(), style),
                            model: modelRef,
                        }),
                        new Promise((_, reject) => {
                            task.delay(120, () => reject(new Error("Timed out after 120 s")));
                        }),
                    ]);
                    if (res.ok || triesLeft <= 1 || !/model not found/i.test(responseError(res))) {
                        return res;
                    }
                    // The server's catalog has not settled yet: give it a moment and
                    // re-resolve (the picker may now offer a corrected ref).
                    await task.wait(0.8);
                }
            },
            (res) => {
                if (res.unavailable) {
                    Toast.Error(
                        I18n.T("enhance.model-unavailable"),
                        "No model in the composer picker or the routed session (session " +
                            String(sessionKey) + ", composer " +
                            (Composer.Active() ? "active" : "inactive") + ").",
                    );
                    setBusy(sessionKey, false);
                    return;
                }
                if (!res.ok) {
                    const raw = responseError(res);
                    // Gateway/unavailable answers mean the path to the model is down,
                    // not the plugin: name the cause in words a user can act on.
                    const gateway = { 502: "The server gateway returned an error.", 503: "The server is temporarily unavailable.", 504: "The server gateway timed out." }[res.status];
                    if (gateway != null || networkCause(raw) != null) {
                        Toast.Error(I18n.T("enhance.network-failed"), (gateway ?? networkCause(raw)) + " (" + raw + ")");
                    } else {
                        Toast.Error(I18n.T("enhance.failed"), raw);
                    }
                    setBusy(sessionKey, false);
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
                    setBusy(sessionKey, false);
                    return;
                }

                // Session changed while the model ran: hold the result for the
                // original session instead of writing into another session's draft.
                if (routedKey() !== sessionKey) {
                    if (sessionKey != null) {
                        pending[sessionKey] = { original: draft, enhanced };
                        Toast.Info(I18n.T("enhance.held"));
                    }
                    setBusy(sessionKey, false);
                    return;
                }

                // Auto-replace: no confirmation dialog. The session guard above is
                // the safety net; undo (toast action / pill / command) covers regret.
                // The write is confirmed before the success toast: the host queues
                // SetText, so a tab switch right now would otherwise lose the words
                // while the toast claimed success.
                setBusy(sessionKey, false);
                writeEnhanced(sessionKey, draft, enhanced);
            },
            (message) => {
                const raw = oneLine(message);
                const cause = networkCause(raw);
                if (cause != null) {
                    // The request never completed (connection-level): say why in
                    // words a user can act on, keep the raw error as the detail.
                    Toast.Error(I18n.T("enhance.network-failed"), cause + " (" + raw + ")");
                } else {
                    Toast.Error(I18n.T("enhance.failed"), raw);
                }
                setBusy(sessionKey, false);
            },
        );
    }

    function undo() {
        const key = routedKey();
        const step = undoAction(key != null ? undoByKey.get(key) : null);
        if (step.action === "empty") {
            Toast.Info(I18n.T("enhance.undo.empty"));
            return;
        }
        if (!Composer.Active()) {
            Toast.Error(I18n.T("enhance.failed"), "No active composer");
            return;
        }
        undoByKey.delete(key);
        Composer.SetText(step.original);
        Composer.Focus();
        changed.Fire();
        Toast.Success(I18n.T("enhance.undo.done"));
    }

    // Carries the undo/pending state across a hot reload.
    ctx.BindHotState(
        () => ({ busy: Array.from(busy), undo: Array.from(undoByKey), pending }),
        (state) => {
            if (state == null || typeof state !== "object") {
                return;
            }
            busy.clear();
            if (Array.isArray(state.busy)) {
                for (const key of state.busy) {
                    if (typeof key === "string") {
                        busy.add(key);
                    }
                }
            }
            undoByKey.clear();
            if (Array.isArray(state.undo)) {
                for (const entry of state.undo) {
                    if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") {
                        undoByKey.set(entry[0], entry[1]);
                    }
                }
            }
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
            return !isBusy(routedKey());
        },
        slash: { name: "enhance" },
        run: () => {
            enhance();
        },
    });

    // /enhance2 - guided rewrite: Goal / Context / Done Looks Like / Avoid / Check Your Work,
    // ending with an instruction for the target agent to ask up to five clarifying questions
    ctx.AddCommand({
        id: "enhance2",
        title: I18n.T("enhance.title2"),
        description: I18n.T("enhance.description2"),
        section: "prompt",
        enabled: () => {
            changed.Version();
            return !isBusy(routedKey());
        },
        slash: { name: "enhance2" },
        run: () => {
            enhance("guided");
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
                label: isBusy(routedKey()) ? I18n.T("enhance.pill.busy") : I18n.T("enhance.pill"),
            };
        },
        run: () => {
            enhance();
        },
    });

    // "Enhance 2" pill: the guided template
    ctx.AddComposerPill({
        id: "enhance2",
        show: () => {
            changed.Version();
            return {
                icon: "prompt",
                label: isBusy(routedKey()) ? I18n.T("enhance.pill.busy") : I18n.T("enhance.pill2"),
            };
        },
        run: () => {
            enhance("guided");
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

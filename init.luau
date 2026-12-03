--!strict
-- Prompt Enhancer for OpenCode Rune.
-- Full port of the Electron GUI plugin (leotse28/opencode-desktop-prompt-enhancer v0.3.1):
--   /enhance + "Enhance" pill      read the composer draft, rewrite it with the current
--                                  model, write the result straight back into the composer
--   /enhance-undo + "Undo" pill    restore the pre-enhancement draft (last run only)
--   toast with an Undo action      after a successful replacement
--   language control               auto / zh / en, persisted (Store)
--   bilingual i18n                 en / zh
--   session binding                the run is bound to the session it started in; if the
--                                  user switches sessions mid-run, the result is held and
--                                  delivered when that session is routed again
--
-- The original's cross-session delivery is preserved: Rune's Sessions.RoutedChanged signal
-- tells us when the user returns, and Composer:SetText writes into the then-active composer.

local plugin = require("@opencode/plugin")

type Language = "auto" | "zh" | "en"
type Pending = { original: string, enhanced: string }

local function buildPrompt(draft: string, language: Language): string
	local lines: { string } = {
		"You are a prompt engineer for coding agents. Rewrite the user's draft below into a precise, self-contained instruction that an AI coding agent can execute directly.",
		"Preserve the user's intent and language, make the goal and constraints explicit, and do not invent requirements, file paths, or facts.",
	}
	if language == "zh" then
		table.insert(lines, "Write the rewritten prompt in Simplified Chinese.")
	elseif language == "en" then
		table.insert(lines, "Write the rewritten prompt in English.")
	else
		table.insert(lines, "Write the rewritten prompt in the same language as the dominant language of the draft.")
	end
	table.insert(lines, "Structure the rewritten prompt with exactly these four sections, in this order, each starting with its header on its own line:")
	table.insert(lines, "## Goal")
	table.insert(lines, "## Context")
	table.insert(lines, "## Constraints")
	table.insert(lines, "## Output Requirements")
	table.insert(lines, "Fill each section with concise prose or bullets; omit a section's content only when it genuinely does not apply, leaving its header in place.")
	table.insert(lines, "Return only the rewritten prompt (the four sections above), with no preamble, commentary, or code fences.")
	table.insert(lines, "")
	table.insert(lines, "---")
	table.insert(lines, draft)
	table.insert(lines, "---")
	return table.concat(lines, "\n")
end

return plugin.defineWindow(function(ctx)
	local Composer = ctx:GetService("Composer")
	local Sessions = ctx:GetService("Sessions")
	local Server = ctx:GetService("Server")
	local Toast = ctx:GetService("Toast")
	local I18n = ctx:GetService("I18n")
	local Store = ctx:GetService("Store")

	local language = Store:Value("language", "auto" :: any) :: StoreValue<Language>

	local busy = false
	local lastOriginal: string? = nil
	local lastOriginalKey: string? = nil
	local pending: { [string]: Pending } = {}

	-- The host cannot observe writes to plain locals: every redraw consumer
	-- (pill label, command enabled) reads changed:Version(), and every write
	-- to busy/undo state fires the signal afterwards.
	local changed = ctx:CreateSignal()

	local undo: () -> ()

	ctx:BindHotState(function()
		return {
			lastOriginal = lastOriginal,
			lastOriginalKey = lastOriginalKey,
			pending = pending,
		}
	end, function(state)
		if type(state) ~= "table" then
			return
		end
		lastOriginal = if type(state.lastOriginal) == "string" then state.lastOriginal else nil
		lastOriginalKey = if type(state.lastOriginalKey) == "string" then state.lastOriginalKey else nil
		if type(state.pending) == "table" then
			for key, value in pairs(state.pending) do
				if type(key) == "string" and type(value) == "table" and type(value.original) == "string" and type(value.enhanced) == "string" then
					pending[key] = { original = value.original, enhanced = value.enhanced }
				end
			end
		end
	end)

	local function keyFor(session: Session?): string?
		if session == nil then
			return nil
		end
		return session.serverId .. ":" .. session.id
	end

	local function routedKey(): string?
		return keyFor(Sessions:Routed())
	end

	local function setBusy(value: boolean)
		if busy == value then
			return
		end
		busy = value
		changed:Fire()
	end

	local function oneLine(value: any): string
		local raw = if type(value) == "string" then value else tostring(value)
		local cleaned = raw:gsub("%s+", " ")
		if #cleaned > 200 then
			return cleaned:sub(1, 197) .. "…"
		end
		return cleaned
	end

	local function responseError(res: ServerResponse): string
		if type(res.error) == "string" and #res.error > 0 then
			return oneLine(res.error)
		end
		local json = res.json
		if type(json) == "table" then
			local err = json.error
			if type(err) == "table" and type(err.message) == "string" then
				return oneLine(err.message)
			end
			if type(err) == "string" then
				return oneLine(err)
			end
			if type(json.message) == "string" then
				return oneLine(json.message)
			end
		end
		if type(res.text) == "string" and #res.text > 0 then
			return oneLine(res.text)
		end
		return "HTTP " .. tostring(res.status)
	end

	local function deliverPending(session: Session?)
		local key = keyFor(session)
		if key == nil then
			return
		end
		local held = pending[key]
		if held == nil then
			return
		end
		if not Composer:Active() then
			return
		end
		pending[key] = nil
		lastOriginal = held.original
		lastOriginalKey = key
		Composer:SetText(held.enhanced)
		Composer:Focus()
		changed:Fire()
		Toast:Show({
			title = I18n:T("enhance.delivered"),
			description = I18n:T("enhance.delivered.description"),
			variant = "success",
			actions = {
				{ label = I18n:T("enhance.undo.pill"), run = function()
					undo()
				end },
			},
		})
	end

	local function deliverWhenReady(session: Session?, attempt: number)
		if keyFor(Sessions:Routed()) ~= keyFor(session) then
			return
		end
		if Composer:Active() then
			deliverPending(session)
			return
		end
		-- The route can change before the new screen's composer is mounted.
		if attempt < 5 then
			task.delay(0.05, function()
				deliverWhenReady(session, attempt + 1)
			end)
		end
	end

	Sessions.RoutedChanged:Connect(function(session)
		if session ~= nil then
			task.defer(function()
				deliverWhenReady(session, 0)
			end)
		end
	end)

	local function enhance()
		if busy then
			return
		end
		if not Composer:Active() then
			return
		end
		setBusy(true)

		local sessionKey = routedKey()
		local draft = Composer:Text()
		local trimmed = draft:match("^%s*(.-)%s*$") or ""
		if #trimmed == 0 then
			Toast:Info(I18n:T("enhance.empty"))
			setBusy(false)
			return
		end

		local model = Composer:Model()
		if model == nil then
			Toast:Error(I18n:T("enhance.model-unavailable"))
			setBusy(false)
			return
		end

		-- Model.Ref wire format: { id, providerID, variant? }
		local modelRef: { [string]: any } = { id = model.modelId, providerID = model.providerId }
		if model.variant ~= nil then
			modelRef.variant = model.variant
		end

		task.spawn(function()
			local ok, result = pcall(function()
				return Server:RequestAsync("POST", "/api/experimental/generate/text", {
					prompt = buildPrompt(draft, language:Get()),
					model = modelRef,
				})
			end)
			if not ok then
				Toast:Error(I18n:T("enhance.failed"), oneLine(result))
				setBusy(false)
				return
			end
			local res = result :: ServerResponse
			if not res.ok then
				Toast:Error(I18n:T("enhance.failed"), responseError(res))
				setBusy(false)
				return
			end
			local json = res.json
			local text = ""
			if type(json) == "table" then
				if type(json.text) == "string" then
					text = json.text
				elseif type(json.data) == "table" and type(json.data.text) == "string" then
					text = json.data.text
				elseif type(json.data) == "string" then
					text = json.data
				end
			end
			local enhanced = text:match("^%s*(.-)%s*$") or ""
			if #enhanced == 0 then
				Toast:Error(I18n:T("enhance.empty-result"))
				setBusy(false)
				return
			end

			-- Session changed while the model ran: hold the result for the
			-- original session instead of writing into another session's draft.
			if routedKey() ~= sessionKey then
				if sessionKey ~= nil then
					pending[sessionKey] = { original = draft, enhanced = enhanced }
					Toast:Info(I18n:T("enhance.held"))
				end
				setBusy(false)
				return
			end

			-- Auto-replace: no confirmation dialog. The session guard above is
			-- the safety net; undo (toast action / pill / command) covers regret.
			lastOriginal = draft
			lastOriginalKey = sessionKey
			Composer:SetText(enhanced)
			Composer:Focus()
			changed:Fire()
			setBusy(false)
			Toast:Show({
				title = I18n:T("enhance.done"),
				variant = "success",
				actions = {
					{ label = I18n:T("enhance.undo.pill"), run = function()
						undo()
					end },
				},
			})
		end)
	end

	function undo()
		if lastOriginal == nil then
			Toast:Info(I18n:T("enhance.undo.empty"))
			return
		end
		if routedKey() ~= lastOriginalKey then
			Toast:Error(I18n:T("enhance.undo.wrong-session"))
			return
		end
		if not Composer:Active() then
			Toast:Error(I18n:T("enhance.failed"), "No active composer")
			return
		end
		local original = lastOriginal :: string
		lastOriginal = nil
		lastOriginalKey = nil
		Composer:SetText(original)
		Composer:Focus()
		changed:Fire()
		Toast:Success(I18n:T("enhance.undo.done"))
	end

	-- /enhance - rewrite the current draft in place
	ctx:AddCommand({
		id = "enhance",
		title = I18n:T("enhance.title"),
		description = I18n:T("enhance.description"),
		section = "prompt",
		enabled = function()
			local _ = changed:Version()
			return not busy
		end,
		slash = { name = "enhance" },
		run = function(_input: string?)
			enhance()
		end,
	})

	-- /enhance-undo - restore the pre-enhancement draft
	ctx:AddCommand({
		id = "enhance-undo",
		title = I18n:T("enhance.undo.title"),
		description = I18n:T("enhance.undo.description"),
		section = "prompt",
		slash = { name = "enhance-undo" },
		run = function(_input: string?)
			undo()
		end,
	})

	-- /enhance-lang <auto|zh|en> - output language, remembered
	ctx:AddCommand({
		id = "enhance-lang",
		title = "Enhance: set output language",
		description = "Choose the rewritten prompt's language: auto (follow the draft), zh or en",
		section = "prompt",
		slash = { name = "enhance-lang", arguments = true },
		run = function(input: string?)
			local value = if input ~= nil then input:match("^%s*(.-)%s*$") or "" else ""
			if value ~= "auto" and value ~= "zh" and value ~= "en" then
				Toast:Error("Usage: /enhance-lang auto|zh|en (current: " .. tostring(language:Get()) .. ")")
				return
			end
			language:Set(value :: Language)
			Toast:Success("Enhance language: " .. value)
		end,
	})

	-- "Enhance" pill: label flips to "Enhancing..." while busy
	ctx:AddComposerPill({
		id = "enhance",
		show = function(_props)
			local _ = changed:Version()
			return {
				icon = "prompt",
				label = if busy then I18n:T("enhance.pill.busy") else I18n:T("enhance.pill"),
			}
		end,
		run = function(_props)
			enhance()
		end,
	})

	-- "Undo" pill
	ctx:AddComposerPill({
		id = "enhance-undo",
		show = function(_props)
			return {
				icon = "outline-undo",
				label = I18n:T("enhance.undo.pill"),
			}
		end,
		run = function(_props)
			undo()
		end,
	})

	-- A hot reload may have restored a pending result for the current session.
	local routed = Sessions:Routed()
	if routed ~= nil then
		task.defer(function()
			deliverWhenReady(routed, 0)
		end)
	end
end)

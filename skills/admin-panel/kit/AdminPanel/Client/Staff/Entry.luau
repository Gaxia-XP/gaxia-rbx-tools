--!strict
-- Entry (ModuleScript, client) — AdminPanel/Staff
-- The command line without its looks: reads a typed line, says which argument is being typed,
-- suggests values, completes and submits. bind() wires all of that to a TextBox; a layout only
-- draws the View it is handed.

local UserInputService = game:GetService("UserInputService")

local client = script.Parent.Parent
local modules = client:WaitForChild("Shared")
local ui = client:WaitForChild("ui")
local Args = require(modules:WaitForChild("Args"))
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local State = require(script.Parent.State)

export type View = {
	text: string,
	name: string, -- the command word typed so far, lower-case
	def: State.Command?, -- set once the word is a known command followed by a space
	typingName: boolean,
	argIndex: number, -- argument under the cursor (0 while typing the name)
	partial: string, -- its text so far
	suggestions: { Args.Suggestion },
	hint: string, -- RichText
}

export type Controller = {
	view: View,
	selected: number, -- index into view.suggestions, 0 = none
	active: boolean, -- set false while the bar is hidden: it stops taking focus back
	accept: (index: number) -> (),
	opened: () -> (), -- a layout calls it when it shows the bar
	destroy: () -> (),
}

local Entry = {}

local function escape(text: string): string
	return (string.gsub(string.gsub(string.gsub(text, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"))
end

--- "<b>kick</b> <player> [reason]  ·  what it does", argument `index` in the accent colour.
function Entry.usage(def: State.Command, index: number): string
	local accent = Theme.get().accent:ToHex()
	local parts = { `<b>{def.name}</b>` }
	for i, spec in def.args do
		local shown = escape(if spec.optional then `[{spec.name}]` else `<{spec.name}>`)
		table.insert(parts, if i == index then `<font color="#{accent}"><b>{shown}</b></font>` else shown)
	end
	return `{table.concat(parts, " ")}  ·  {escape(def.desc)}`
end

--- Reads a typed line.
function Entry.analyze(text: string): View
	local word, rest = string.match(text, "^%s*(%S*)(.*)$")
	local name = string.lower(word or "")
	local view: View = { text = text, name = name, def = nil, typingName = rest == "", argIndex = 0, partial = "", suggestions = {}, hint = "" }

	if view.typingName then
		local exact: { Args.Suggestion }, loose: { Args.Suggestion } = {}, {}
		for _, def in State.hello.commands do
			local at = string.find(def.name, name, 1, true)
			if at then
				local category = Kit.category(def.category)
				table.insert(if at == 1 then exact else loose, { value = def.name, desc = def.desc, tag = category.short, tagColor = category.color })
			end
		end
		view.suggestions = table.move(loose, 1, #loose, #exact + 1, exact)
		local first = view.suggestions[1]
		view.hint = if name == "" then "Type a command. <b>Tab</b> completes, <b>Enter</b> runs, <b>Esc</b> closes."
			elseif first then Entry.usage(State.byName[first.value], 0)
			else `No command called "{escape(name)}"`
		return view
	end

	local def = State.byName[name]
	if not def then
		view.hint = `No command called "{escape(name)}"`
		return view
	end
	view.def = def
	view.argIndex, view.partial = Args.cursor(def.args, string.sub(rest :: string, 2))
	local spec = def.args[view.argIndex]
	if spec then
		view.suggestions = Args.suggest(spec, view.partial, State.players, State.hello.choices)
	end
	view.hint = Entry.usage(def, view.argIndex)
	return view
end

--- The line after taking `suggestion` for the word under the cursor.
function Entry.accept(view: View, suggestion: Args.Suggestion): string
	if view.typingName then
		return `{suggestion.value} `
	end
	return `{string.sub(view.text, 1, #view.text - #view.partial)}{suggestion.value} `
end

--- Sends a typed line to the server. Yields. Returns success and the server's message.
function Entry.submit(text: string): (boolean, string)
	local word, rest = string.match(text, "^%s*(%S*)(.*)$")
	local def = State.byName[string.lower(word or "")]
	if not def then
		return false, `No command called "{word or ""}"`
	end
	return State.run(def.name, Args.tokenize(rest or "", Args.greedyIndex(def.args)))
end

-- true when the command can run with nothing after its name
local function runsBare(def: State.Command): boolean
	for _, spec in def.args do
		if not spec.optional then
			return false
		end
	end
	return true
end

--- Wires a TextBox as a command line. `onView(view, selected)` runs after every change.
--- Keys while it has focus: Tab completes, Up / Down select (or walk the history), Enter runs,
--- Esc calls `onClose`.
function Entry.bind(box: TextBox, onView: (View, number) -> (), onClose: () -> ()): Controller
	local controller: Controller = { view = Entry.analyze(""), selected = 0, active = true, accept = nil :: any, opened = nil :: any, destroy = nil :: any }
	local history: { string } = {}
	local historyAt = 0

	local function refresh(): ()
		local text = box.Text
		if string.find(text, "\t", 1, true) then
			box.Text = string.gsub(text, "\t", "") -- Tab is a key here, never a character
			return
		end
		controller.view = Entry.analyze(text)
		controller.selected = if #controller.view.suggestions > 0 then 1 else 0
		onView(controller.view, controller.selected)
	end

	function controller.accept(index: number): ()
		local suggestion = controller.view.suggestions[index]
		if suggestion then
			box.Text = Entry.accept(controller.view, suggestion)
			box:CaptureFocus()
			box.CursorPosition = #box.Text + 1
		end
	end

	--- Reloads the live pick lists: a currency or a custom choice may have appeared since the last time.
	function controller.opened(): ()
		task.spawn(function()
			State.refreshChoices()
			-- a value is being typed: show the new ones, unless one was already picked with the arrows
			if controller.active and controller.view.def and controller.selected <= 1 then
				refresh()
			end
		end)
	end

	local function run(): ()
		local text = box.Text
		if string.match(text, "^%s*$") then
			return
		end
		table.insert(history, 1, text)
		historyAt = 0
		local ok, message = Entry.submit(text)
		if ok then
			box.Text = ""
		else
			controller.view.hint = `<font color="#{Theme.get().bad:ToHex()}">{escape(message)}</font>`
			onView(controller.view, controller.selected)
		end
	end

	local connections = {
		box:GetPropertyChangedSignal("Text"):Connect(refresh),
		UserInputService.InputBegan:Connect(function(input: InputObject)
			if not box:IsFocused() then
				return
			end
			local code = input.KeyCode
			local count = #controller.view.suggestions
			if code == Enum.KeyCode.Tab then
				controller.accept(math.max(controller.selected, 1))
			elseif code == Enum.KeyCode.Down or code == Enum.KeyCode.Up then
				local step = if code == Enum.KeyCode.Down then 1 else -1
				if count > 0 then
					controller.selected = (controller.selected + step - 1) % count + 1
					onView(controller.view, controller.selected)
				else
					historyAt = math.clamp(historyAt - step, 0, #history)
					box.Text = if historyAt > 0 then history[historyAt] else ""
				end
			elseif code == Enum.KeyCode.Escape then
				onClose()
			end
		end),
		box.FocusLost:Connect(function(enterPressed: boolean)
			if not enterPressed then
				return
			end
			local view = controller.view
			local suggestion = view.suggestions[controller.selected]
			-- Enter on a half-typed name (or one that still needs arguments) completes it first
			if view.typingName and suggestion and (suggestion.value ~= view.name or not runsBare(State.byName[suggestion.value])) then
				controller.accept(controller.selected)
				return
			end
			task.spawn(function()
				run()
				if controller.active then
					box:CaptureFocus()
				end
			end)
		end),
	}

	function controller.destroy(): ()
		controller.active = false
		for _, connection in connections do
			connection:Disconnect()
		end
	end

	task.defer(refresh)
	return controller
end

return Entry

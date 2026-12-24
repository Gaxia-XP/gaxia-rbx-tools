--!strict
-- Pages (ModuleScript, client) — AdminPanel/Staff
-- The pieces every layout shows, each built into a parent the layout gives it: the launcher,
-- suggestion rows, command cards, the players list, a player's actions, the log and the server page.


local client = script.Parent.Parent
local modules = client:WaitForChild("Shared")
local ui = client:WaitForChild("ui")
local Args = require(modules:WaitForChild("Args"))
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local State = require(script.Parent.State)

local Pages = {}

local WHITE = Color3.new(1, 1, 1)

local function chip(parent: Instance, text: string, color: Color3, size: Vector2, position: UDim2): TextLabel
	local label: TextLabel = Kit.new("TextLabel", {
		Name = "Chip",
		Size = UDim2.fromOffset(size.X, size.Y),
		Position = position,
		BackgroundColor3 = color,
		BorderSizePixel = 0,
		Text = text,
		FontFace = Kit.commandFont(),
		TextSize = 17,
		TextColor3 = WHITE,
		Parent = parent,
	})
	Kit.corner(label, 12)
	return label
end

--- The always-visible button that opens the panel.
function Pages.launcher(stage: Frame, onClick: () -> ()): Frame
	local launcher = Kit.surface(stage, { Name = "Launcher", Size = UDim2.fromOffset(76, 76), Position = UDim2.fromOffset(24, 84) })
	Kit.label(launcher, ">_", 30, { Size = UDim2.fromScale(1, 1), TextXAlignment = Enum.TextXAlignment.Center, Mono = true, TextColor3 = Theme.get().accent })
	Kit.hit(launcher, onClick)
	return launcher
end

--- The ">" chip in front of a command line.
function Pages.prompt(parent: Instance, position: UDim2): TextLabel
	local accent = Theme.get().accent
	local label = chip(parent, ">", accent, Vector2.new(52, 52), position)
	label.TextSize = 30
	label.TextColor3 = Theme.onColor(accent)
	return label
end

--- A command-line TextBox in the command font.
function Pages.box(parent: Instance, placeholder: string, size: number, props: Kit.Props): TextBox
	local box: TextBox = Kit.new("TextBox", props)
	box.BackgroundTransparency = 1
	box.Text = ""
	box.PlaceholderText = placeholder
	box.PlaceholderColor3 = Kit.dim()
	box.FontFace = Kit.commandFont()
	Kit.ink(box, size)
	box.TextSize = size
	box.TextColor3 = Theme.get().text
	box.TextXAlignment = Enum.TextXAlignment.Left
	box.ClearTextOnFocus = false
	box.Parent = parent
	return box
end

--- One suggestion row, 68 px: a player (avatar, name, role), a command (chip, name, what it does)
--- or a plain value.
function Pages.suggestion(parent: Instance, suggestion: Args.Suggestion, selected: boolean, order: number, onClick: () -> ()): Frame
	local t = Theme.get()
	local row = Kit.flat(parent, { Name = "Suggestion", Size = UDim2.new(1, 0, 0, 68), LayoutOrder = order }, if selected then t.card else nil)
	local x = 14
	if selected then
		Kit.new("Frame", { Name = "Mark", Size = UDim2.new(0, 5, 1, -20), Position = UDim2.fromOffset(0, 10), BackgroundColor3 = t.accent, BorderSizePixel = 0, Parent = row })
		Kit.key(row, "Tab", { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -14, 0.5, 0) })
	end
	if suggestion.userId then
		Kit.avatar(row, suggestion.userId, 48, { Position = UDim2.fromOffset(x, 10) })
		Kit.label(row, suggestion.value, 26, { Position = UDim2.fromOffset(x + 62, 0), Size = UDim2.new(1, -x - 62 - 190, 1, 0) })
		Kit.tag(row, suggestion.tag or "Player", suggestion.tagColor, { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, if selected then -78 else -14, 0.5, 0) })
	else
		if suggestion.tag then
			chip(row, suggestion.tag, suggestion.tagColor or t.muted, Vector2.new(64, 40), UDim2.fromOffset(x, 14))
			x += 78
		end
		Kit.label(row, suggestion.value, 26, { Position = UDim2.fromOffset(x, 0), Size = UDim2.new(0, 200, 1, 0), Mono = true })
		if suggestion.desc then
			Kit.label(row, suggestion.desc, 19, { Position = UDim2.fromOffset(x + 208, 0), Size = UDim2.new(1, -x - 208 - 78, 1, 0), Dim = true })
		end
	end
	Kit.hit(row, onClick)
	return row
end

--- One command as a card, 102 px tall: category chip, name, what it does, its arguments.
function Pages.commandCard(parent: Instance, def: State.Command, order: number, onPick: (State.Command) -> ()): Frame
	local category = Kit.category(def.category)
	local card = Kit.flat(parent, { Name = def.name, Size = UDim2.new(1, 0, 0, 102), LayoutOrder = order }, Theme.get().card, true)
	chip(card, category.short, category.color, Vector2.new(56, 56), UDim2.fromOffset(14, 23))
	Kit.label(card, def.name, 26, { Position = UDim2.fromOffset(84, 10), Size = UDim2.new(1, -96, 0, 32), Mono = true })
	Kit.label(card, def.desc, 18, { Position = UDim2.fromOffset(84, 42), Size = UDim2.new(1, -96, 0, 24), Dim = true })
	Kit.label(card, string.sub(def.usage, #def.name + 2), 15, { Position = UDim2.fromOffset(84, 68), Size = UDim2.new(1, -96, 0, 22), Dim = true, Mono = true })
	Kit.hit(card, function()
		onPick(def)
	end)
	return card
end

--- A scrolling grid of command cards.
function Pages.commands(parent: Instance, props: Kit.Props, columns: number, defs: { State.Command }, onPick: (State.Command) -> ()): ScrollingFrame
	local scroll = Kit.scroll(parent, props)
	local stacked = scroll:FindFirstChildOfClass("UIListLayout")
	if stacked then
		stacked:Destroy()
	end
	Kit.new("UIGridLayout", {
		CellSize = UDim2.new(1 / columns, -12, 0, 102),
		CellPadding = UDim2.fromOffset(12, 12),
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = scroll,
	})
	Kit.pad(scroll, 2, 2, 12, 2) -- room for the card borders and the scroll bar
	for order, def in defs do
		Pages.commandCard(scroll, def, order, onPick)
	end
	if #defs == 0 then
		Kit.label(scroll, "No commands here", 20, { Dim = true })
	end
	return scroll
end

--- The players online, one row each; refreshes itself when the list changes.
function Pages.players(parent: Instance, props: Kit.Props, onPick: (Args.PlayerInfo) -> ()): ScrollingFrame
	local scroll = Kit.scroll(parent, props)
	Kit.pad(scroll, 10, 4, 12, 4)
	local function refresh(): ()
		if not scroll.Parent then
			return
		end
		Kit.clear(scroll)
		for order, info in State.players do
			local row = Kit.flat(scroll, { Name = info.name, Size = UDim2.new(1, 0, 0, 64), LayoutOrder = order })
			Kit.avatar(row, info.userId, 44, { Position = UDim2.fromOffset(8, 10) })
			local name = Kit.label(row, info.name, 23, { Position = UDim2.fromOffset(64, 0), Size = UDim2.new(1, -64 - 60, 1, 0) })
			if info.roleColor then
				name.TextColor3 = info.roleColor:Lerp(Theme.get().text, 0.25)
			end
			local more = Kit.label(row, "...", 22, { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -8, 0.5, 0), Size = UDim2.fromOffset(44, 44), TextXAlignment = Enum.TextXAlignment.Center, Dim = true, BackgroundTransparency = 0, BackgroundColor3 = Theme.get().card })
			Kit.corner(more, 10)
			Kit.new("Frame", { Name = "Line", Size = UDim2.new(1, 0, 0, 2), Position = UDim2.new(0, 0, 1, -2), BackgroundColor3 = Kit.line(), BorderSizePixel = 0, Parent = row })
			Kit.hit(row, function()
				onPick(info)
			end)
		end
	end
	State.listen(refresh)
	refresh()
	task.spawn(State.refreshPlayers)
	return scroll
end

--- One player's header and the commands that take a player first; picking one hands it back.
function Pages.playerActions(parent: Instance, props: Kit.Props, columns: number, info: Args.PlayerInfo, onBack: () -> (), onPick: (State.Command) -> ()): Frame
	local frame: Frame = Kit.new("Frame", props)
	frame.BackgroundTransparency = 1
	Kit.ghost(frame, "<", 24, { Size = UDim2.fromOffset(44, 44), Position = UDim2.fromOffset(12, 6) }, onBack)
	Kit.avatar(frame, info.userId, 44, { Position = UDim2.fromOffset(66, 6) })
	Kit.label(frame, info.name, 23, { Position = UDim2.fromOffset(120, 6), Size = UDim2.new(1, -120 - 110, 0, 44) })
	Kit.tag(frame, info.role or "Player", info.roleColor, { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -12, 0, 14) })
	local defs: { State.Command } = {}
	for _, def in State.hello.commands do
		local first = def.args[1]
		if first and (first.type == "player" or first.type == "players" or first.type == "user") then
			table.insert(defs, def)
		end
	end
	Pages.commands(frame, { Position = UDim2.fromOffset(10, 60), Size = UDim2.new(1, -12, 1, -64) }, columns, defs, onPick)
	frame.Parent = parent
	return frame
end

--- What staff did on this server, newest first.
function Pages.logs(parent: Instance, props: Kit.Props): ScrollingFrame
	local scroll = Kit.scroll(parent, props, 4)
	Kit.pad(scroll, 16, 6, 14, 6)
	local loading = Kit.label(scroll, "Loading...", 18, { Dim = true })
	task.spawn(function()
		local entries = State.logs()
		if not scroll.Parent then
			return
		end
		loading.Text = "Nothing yet on this server"
		loading.Visible = #entries == 0
		local t = Theme.get()
		for index = #entries, 1, -1 do
			local entry = entries[index]
			local row: Frame = Kit.new("Frame", { Size = UDim2.new(1, 0, 0, 52), BackgroundTransparency = 1, LayoutOrder = #entries - index + 1, Parent = scroll })
			Kit.label(row, entry.command, 18, { Size = UDim2.new(0, 130, 0, 26), Mono = true, TextColor3 = if entry.ok then t.accent else t.bad })
			Kit.label(row, entry.args, 18, { Position = UDim2.fromOffset(134, 0), Size = UDim2.new(1, -134, 0, 26), Mono = true, Dim = true })
			Kit.label(row, `{entry.actor} · {os.date("%H:%M", entry.time)} · {entry.message}`, 15, { Position = UDim2.fromOffset(0, 26), Size = UDim2.new(1, 0, 0, 22), Dim = true })
		end
	end)
	return scroll
end

--- Layout and theme switches, and who you are. `rebuild` redraws the whole staff UI.
function Pages.server(parent: Instance, props: Kit.Props, rebuild: () -> ()): ScrollingFrame
	local scroll = Kit.scroll(parent, props, 10)
	Kit.pad(scroll, 16, 10, 16, 10)
	local order = 0
	local function nextOrder(): number
		order += 1
		return order
	end
	local function choice(title: string, options: { string }, key: "layout" | "theme"): ()
		Kit.label(scroll, title, 17, { Dim = true, LayoutOrder = nextOrder() })
		local row: Frame = Kit.new("Frame", { Size = UDim2.new(1, 0, 0, 52), BackgroundTransparency = 1, LayoutOrder = nextOrder(), Parent = scroll }, {
			Kit.new("UIGridLayout", { CellSize = UDim2.new(1 / #options, -8, 1, 0), CellPadding = UDim2.fromOffset(12, 0), SortOrder = Enum.SortOrder.LayoutOrder }),
		})
		for index, option in options do
			local function pick(): ()
				if State.prefs[key] ~= option then
					State.prefs[key] = option
					rebuild()
				end
			end
			if State.prefs[key] == option then
				Kit.button(row, option, 19, { LayoutOrder = index }, pick)
			else
				Kit.ghost(row, option, 19, { LayoutOrder = index }, pick)
			end
		end
	end
	choice("LAYOUT", { "Cards", "Palette", "Window", "Guided" }, "layout")
	choice("THEME", { "Studs", "Cartoon", "Clean", "Neon" }, "theme")
	Kit.label(scroll, "YOU", 17, { Dim = true, LayoutOrder = nextOrder() })
	Kit.label(scroll, `{State.hello.role} · {#State.hello.commands} commands · {#State.players} online`, 19, { LayoutOrder = nextOrder() })
	Kit.label(scroll, `{State.hello.panelKey} panel · {State.hello.commandKey} command bar`, 17, { Dim = true, LayoutOrder = nextOrder() })
	return scroll
end

return Pages

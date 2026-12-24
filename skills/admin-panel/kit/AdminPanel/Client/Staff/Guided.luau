--!strict
-- Guided (ModuleScript, client) — AdminPanel/Staff layout "Guided"
-- The command line split into slots: pick a category on the rail, a command in the tray, then fill
-- each argument by tapping a value (or typing in its slot) and press RUN. Made for touch: nothing
-- has to be typed except free text.

local UserInputService = game:GetService("UserInputService")

local client = script.Parent.Parent
local modules = client:WaitForChild("Shared")
local ui = client:WaitForChild("ui")
local Args = require(modules:WaitForChild("Args"))
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local Entry = require(script.Parent.Entry)
local Pages = require(script.Parent.Pages)
local State = require(script.Parent.State)

local BAR_WIDTH = 1104
local RAIL_LABELS: { [string]: string } = { moderation = "PLAYERS", comms = "MESSAGE" }
local GREEN = Color3.fromRGB(46, 170, 110)

local Guided = {}

function Guided.build(stage: Frame, rebuild: () -> ())
	local t = Theme.get()
	local categories = State.categories()

	local def: State.Command? = nil
	local values: { [number]: string } = {}
	local active = 1 -- the argument slot being filled
	local category: string? = categories[1]
	local page = "commands" -- "commands" | "logs" | "setup"
	local filter = "" -- typed while picking a command

	local root: Frame = Kit.new("Frame", { Name = "Guided", Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Visible = false, Parent = stage })
	local rail: Frame = Kit.new("Frame", { Name = "Rail", Position = UDim2.fromOffset(18, 56), Size = UDim2.fromOffset(114, 600), BackgroundTransparency = 1, Parent = root })
	local bar = Kit.surface(root, { Name = "Bar", Position = UDim2.fromOffset(152, 56), Size = UDim2.fromOffset(BAR_WIDTH, 100) })
	local tray = Kit.surface(root, { Name = "Tray", Position = UDim2.fromOffset(152, 176), Size = UDim2.fromOffset(BAR_WIDTH, 254) })
	local title = Kit.label(tray, "", 21, { Name = "Title", Position = UDim2.fromOffset(18, 10), Size = UDim2.new(1, -36, 0, 34) })
	local trayBody: Frame = Kit.new("Frame", { Name = "Body", Position = UDim2.fromOffset(14, 50), Size = UDim2.new(1, -24, 1, -60), BackgroundTransparency = 1, ClipsDescendants = true, Parent = tray })
	local hintCard = Kit.surface(root, { Name = "Hint", Position = UDim2.fromOffset(152, 444), Size = UDim2.fromOffset(BAR_WIDTH, 60) })
	local hintDot: Frame = Kit.new("Frame", { Size = UDim2.fromOffset(14, 14), Position = UDim2.fromOffset(20, 23), BackgroundColor3 = t.accent, BorderSizePixel = 0, Parent = hintCard }, {
		Kit.new("UICorner", { CornerRadius = UDim.new(1, 0) }),
	})
	local hint = Kit.label(hintCard, "", 20, { Position = UDim2.fromOffset(48, 0), Size = UDim2.new(1, -64, 1, 0), RichText = true })

	local renderBar: () -> ()
	local renderTray: () -> ()
	local runButton: TextButton? = nil

	local function ready(): boolean
		local command = def
		if not command then
			return false
		end
		for index, spec in command.args do
			if not spec.optional and (values[index] or "") == "" then
				return false
			end
		end
		return true
	end

	local function paintRun(): ()
		if runButton then
			Theme.surface(runButton, if ready() then t.good else t.muted)
		end
	end

	local function render(): ()
		renderBar()
		renderTray()
	end

	local function run(): ()
		local command = def
		if not command or not ready() then
			return
		end
		local tokens = table.create(#command.args, "")
		for index in command.args do
			tokens[index] = values[index] or ""
		end
		task.spawn(function()
			if State.run(command.name, tokens) and def == command then
				values = {}
				active = 1
				render()
			end
		end)
	end

	local function advance(): ()
		local command = def
		if not command then
			return
		end
		if active >= #command.args then
			run()
		else
			active += 1
		end
		render()
	end

	local function pickCommand(command: State.Command?): ()
		def = command
		values = {}
		active = 1
		filter = ""
		page = "commands"
		render()
	end

	local launcher: Frame

	local function close(): ()
		root.Visible = false
		launcher.Visible = true
	end

	-- ── Bar: the command and one slot per argument ──
	function renderBar(): ()
		Kit.clear(bar)
		local command = def
		local box: TextBox
		local right = BAR_WIDTH - 14 - 52 - 12 - 150 -- left edge of RUN
		if not command then
			local slot = Kit.flat(bar, { Name = "Search", Position = UDim2.fromOffset(14, 16), Size = UDim2.fromOffset(right - 14 - 12, 68) }, t.card, true)
			Kit.label(slot, "COMMAND", 15, { Position = UDim2.fromOffset(14, 6), Size = UDim2.new(1, -28, 0, 20), Dim = true })
			box = Pages.box(slot, "type to search, or pick one below", 24, { Position = UDim2.fromOffset(14, 26), Size = UDim2.new(1, -28, 0, 36) })
			box.Text = filter
			box:GetPropertyChangedSignal("Text"):Connect(function()
				filter = string.lower(box.Text)
				renderTray()
			end)
			box.FocusLost:Connect(function(enterPressed: boolean)
				local first = State.commandsIn(category, filter)[1]
				if enterPressed and first then
					pickCommand(first)
				end
			end)
		else
			local x = 14
			local name = Kit.button(bar, command.name, 26, { Name = "Command", Position = UDim2.fromOffset(x, 16), Size = UDim2.fromOffset(160, 68) }, function()
				pickCommand(nil)
			end, Kit.category(command.category).color)
			name.FontFace = Kit.commandFont()
			x += 172
			local count = #command.args
			local width = if count > 0 then math.min(420, math.floor((right - x - 12 * count) / count)) else 0
			for index, spec in command.args do
				local isActive = index == active
				local slot = Kit.flat(bar, { Name = spec.name, Position = UDim2.fromOffset(x, 16), Size = UDim2.fromOffset(width, 68) }, t.card, true)
				Kit.label(slot, string.upper(spec.name), 15, { Position = UDim2.fromOffset(14, 6), Size = UDim2.new(1, -28, 0, 20), Dim = true })
				local typed = values[index] or ""
				if isActive then
					-- the slot being filled is the one with the accent border (a borderless look gets one too)
					local border = slot:FindFirstChildOfClass("UIStroke") or Kit.stroke(slot, t.accent, 3)
					border.Color = t.accent
					border.Thickness = 3
					box = Pages.box(slot, if spec.optional then "optional" else "", 24, { Position = UDim2.fromOffset(14, 26), Size = UDim2.new(1, -28, 0, 36) })
					box.Text = typed
					box:GetPropertyChangedSignal("Text"):Connect(function()
						values[index] = box.Text
						paintRun()
						renderTray()
					end)
					box.FocusLost:Connect(function(enterPressed: boolean)
						if enterPressed then
							advance()
						end
					end)
				else
					Kit.label(slot, if typed ~= "" then typed elseif spec.optional then "optional" else "...", 24, { Position = UDim2.fromOffset(14, 26), Size = UDim2.new(1, -28, 0, 36), Mono = true, Dim = typed == "" or nil })
					Kit.hit(slot, function()
						active = index
						render()
					end)
				end
				x += width + 12
			end
		end
		runButton = Kit.button(bar, "RUN", 30, { Name = "Run", Position = UDim2.fromOffset(right, 14), Size = UDim2.fromOffset(150, 72) }, run, if ready() then t.good else t.muted)
		Kit.ghost(bar, "X", 24, { Position = UDim2.fromOffset(BAR_WIDTH - 14 - 52, 24), Size = UDim2.fromOffset(52, 52) }, close)
		-- with a keyboard the slot is ready to type in; on touch the on-screen keyboard stays away
		if box and root.Visible and UserInputService.KeyboardEnabled then
			box:CaptureFocus()
			box.CursorPosition = #box.Text + 1
		end
	end

	-- ── Tray: what can go into the active slot ──
	function renderTray(): ()
		Kit.clear(trayBody)
		local full = { Size = UDim2.fromScale(1, 1) }
		local command = def
		hintDot.BackgroundColor3 = if command then Kit.category(command.category).color else t.accent
		if page == "logs" then
			title.Text = "Logs"
			hint.Text = "What staff did on this server, newest first."
			Pages.logs(trayBody, full)
			return
		elseif page == "setup" then
			title.Text = "Setup"
			hint.Text = "Layout and theme change for you only."
			Pages.server(trayBody, full, rebuild)
			return
		end
		if not command then
			title.Text = `Pick a command · {if category then Kit.category(category).label else "All"}`
			hint.Text = "Pick a command, fill its slots, then press <b>RUN</b>."
			Pages.commands(trayBody, full, 3, State.commandsIn(category, filter), pickCommand)
			return
		end
		hint.Text = Entry.usage(command, active)
		local spec = command.args[active]
		if not spec then
			title.Text = "Press RUN"
			return
		end
		if spec.type == "text" then
			title.Text = `Type the {spec.name} in its slot, then press RUN`
			return
		end
		local suggestions = Args.suggest(spec, values[active] or "", State.players, State.hello.choices)
		title.Text = if #suggestions > 0 then `Pick {spec.name} · tap one or keep typing` else `Nothing matches. Type the {spec.name} in its slot.`
		local scroll = Kit.scroll(trayBody, full)
		local stacked = scroll:FindFirstChildOfClass("UIListLayout")
		if stacked then
			stacked:Destroy()
		end
		Kit.new("UIGridLayout", { CellSize = UDim2.new(1 / 3, -12, 0, 80), CellPadding = UDim2.fromOffset(12, 12), SortOrder = Enum.SortOrder.LayoutOrder, Parent = scroll })
		Kit.pad(scroll, 2, 2, 12, 2)
		for order, suggestion in suggestions do
			local card = Kit.flat(scroll, { Name = suggestion.value, LayoutOrder = order }, t.card, true)
			local x = 14
			if suggestion.userId then
				Kit.avatar(card, suggestion.userId, 48, { Position = UDim2.fromOffset(12, 16) })
				x = 74
			end
			Kit.label(card, suggestion.value, 24, { Position = UDim2.fromOffset(x, 0), Size = UDim2.new(1, -x - 110, 1, 0), Mono = suggestion.userId == nil or nil })
			if suggestion.tag then
				Kit.tag(card, suggestion.tag, suggestion.tagColor, { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -12, 0.5, 0) })
			elseif suggestion.desc then
				Kit.label(card, suggestion.desc, 17, { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -12, 0, 0), Size = UDim2.new(0, 100, 1, 0), TextXAlignment = Enum.TextXAlignment.Right, Dim = true })
			end
			Kit.hit(card, function()
				values[active] = suggestion.value
				advance()
			end)
		end
	end

	-- ── Rail: categories, logs, setup ──
	local function railButton(order: number, label: string, color: Color3, onClick: () -> ()): ()
		Kit.button(rail, label, 19, { Name = label, Position = UDim2.fromOffset(0, (order - 1) * 100), Size = UDim2.fromOffset(114, 88) }, onClick, color)
	end
	for order, name in categories do
		local info = Kit.category(name)
		local label = RAIL_LABELS[name] or (if #info.label <= 7 then string.upper(info.label) else info.short)
		railButton(order, label, info.color, function()
			category = name
			pickCommand(nil)
		end)
	end
	railButton(#categories + 1, "LOGS", GREEN, function()
		page = "logs"
		renderTray()
	end)
	railButton(#categories + 2, "SETUP", t.muted, function()
		page = "setup"
		renderTray()
	end)

	local function open(): ()
		root.Visible = true
		launcher.Visible = false -- the rail takes its place
		task.spawn(State.refreshChoices)
		render()
	end

	launcher = Pages.launcher(stage, open)

	return {
		destroy = function(): () end,
		isOpen = function(): boolean
			return root.Visible
		end,
		togglePanel = function(): ()
			if root.Visible then
				close()
			else
				open()
			end
		end,
		openBar = function(prefill: string?): ()
			-- a typed line ("kick Bob ") becomes the command and its filled slots
			local view = Entry.analyze(prefill or "")
			local command = view.def
			if command then
				local rest = string.match(prefill or "", "^%s*%S+(.*)$") or ""
				def = command
				values = Args.tokenize(rest, Args.greedyIndex(command.args))
				active = math.clamp(view.argIndex, 1, math.max(#command.args, 1))
				page = "commands"
			end
			open()
		end,
	}
end

return Guided

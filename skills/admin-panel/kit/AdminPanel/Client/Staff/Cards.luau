--!strict
-- Cards (ModuleScript, client) — AdminPanel/Staff layout "Cards"
-- One window in the middle of the screen: a white studded title bar, then a grid of big cards, one
-- per command (name, icon, a green + button). A card opens that command's page: one bar per
-- argument (the first one bigger), a yellow list of values to tap for the bar being typed, and a
-- green button under the last bar that runs it. Players, Logs and Settings are cards too, built
-- from the same pieces. The look is ui/Blocks; the card colour is picked on the Settings page.

local UserInputService = game:GetService("UserInputService")

local client = script.Parent.Parent
local modules = client:WaitForChild("Shared")
local ui = client:WaitForChild("ui")
local Args = require(modules:WaitForChild("Args"))
local Blocks = require(ui:WaitForChild("Blocks"))
local Icons = require(ui:WaitForChild("Icons"))
local Kit = require(ui:WaitForChild("Kit"))
local State = require(script.Parent.State)

local PANEL = Vector2.new(768, 432)
local HEADER = 65
local COLORS = { "Orange", "Blue", "Green", "Red", "White", "Grey" }
local LAYOUTS = { "Cards", "Palette", "Window", "Guided" }
local CREDIT = Color3.fromRGB(255, 230, 0)
local FAILED = Color3.fromRGB(255, 130, 130)
local WORKED = Color3.fromRGB(140, 255, 120)

local Cards = {}

local function title(name: string): string
	return string.upper(string.sub(name, 1, 1)) .. string.sub(name, 2)
end

-- the colour of cards and bars: the one picked on the Settings page
local function accent(): ColorSequence
	return Blocks.THEMES[State.prefs.color] or Blocks.BLUE
end

-- a block holding a scrolling list of text rows
local function listBox(parent: Instance, props: Kit.Props, colors: ColorSequence): (Frame, ScrollingFrame)
	local box = Blocks.block(parent, props, colors)
	local rows = Kit.scroll(box, { Name = "Rows", Size = UDim2.new(1, -12, 1, -8), Position = UDim2.fromOffset(6, 4), ZIndex = 3 }, 2)
	rows.ScrollBarImageColor3 = Blocks.BLACK
	return box, rows
end

local function listRow(rows: ScrollingFrame, value: string, order: number, onClick: (() -> ())?): TextLabel
	local label = Blocks.text(rows, value, { Size = UDim2.new(1, -10, 0, 28), LayoutOrder = order })
	if onClick then
		Kit.hit(label, onClick)
	end
	return label
end

function Cards.build(stage: Frame, rebuild: () -> ())
	local panel, header = Blocks.window(stage, {
		Name = "Cards",
		Size = UDim2.fromOffset(PANEL.X, PANEL.Y),
		Position = UDim2.fromOffset((Kit.STAGE.X - PANEL.X) / 2, (Kit.STAGE.Y - PANEL.Y) / 2),
		Visible = false,
	}, State.hello.name, "panel", HEADER)
	panel.BackgroundTransparency = State.prefs.transparency
	local closeBlock = Blocks.block(header, { Name = "Close", Size = UDim2.fromOffset(HEADER, HEADER), AnchorPoint = Vector2.new(1, 0), Position = UDim2.fromScale(1, 0) }, Blocks.RED)
	Icons.icon(closeBlock, "close", { Size = UDim2.fromScale(0.84, 0.84), Position = UDim2.fromScale(0.08, 0.08) })
	-- the yellow line under the window (Settings.Credit)
	Blocks.text(panel, State.hello.credit or "", { Name = "Credit", Size = UDim2.new(1, 0, 0, 22), Position = UDim2.new(0, 0, 1, 8) }).TextColor3 = CREDIT

	local body: Frame = Kit.new("Frame", { Name = "Body", Size = UDim2.new(1, 0, 1, -HEADER), Position = UDim2.fromOffset(0, HEADER), BackgroundTransparency = 1, ClipsDescendants = true, Parent = panel })

	-- the launcher: a studded square on the right edge
	local launcher = Blocks.block(stage, { Name = "Launcher", Size = UDim2.fromOffset(72, 72), AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -12, 0.5, 0) }, accent())
	Icons.icon(launcher, "panel", { Size = UDim2.fromScale(0.8, 0.8), Position = UDim2.fromScale(0.1, 0.1) })

	local showGrid: () -> ()

	-- the red button in the corner of every page that is not the grid
	local function backButton(onBack: (() -> ())?): ()
		local back = Blocks.block(body, { Name = "Back", Size = UDim2.fromOffset(56, 56), AnchorPoint = Vector2.new(1, 1), Position = UDim2.new(1, -6, 1, -6), ZIndex = 6 }, Blocks.RED)
		Icons.icon(back, "back", { Size = UDim2.fromScale(0.84, 0.84), Position = UDim2.fromScale(0.08, 0.08), ZIndex = 7 })
		Kit.hit(back, onBack or showGrid).ZIndex = 8
	end

	-- a grid of cards filling the body from `top` down
	local function newGrid(top: number): ScrollingFrame
		local scroll = Kit.scroll(body, { Name = "Grid", Size = UDim2.new(1, -8, 1, -8 - top), Position = UDim2.fromOffset(4, 4 + top) })
		local stacked = scroll:FindFirstChildOfClass("UIListLayout")
		if stacked then
			stacked:Destroy()
		end
		Kit.new("UIGridLayout", { CellSize = UDim2.new(0.3, 0, 0, 73), CellPadding = UDim2.new(0.03, 0, 0, 16), HorizontalAlignment = Enum.HorizontalAlignment.Center, SortOrder = Enum.SortOrder.LayoutOrder, Parent = scroll })
		Kit.pad(scroll, 6, 12, 14, 12)
		return scroll
	end

	-- one card: name on the left, a green + on the right; the caller adds the picture behind them
	local function card(scroll: ScrollingFrame, order: number, name: string, onOpen: () -> ()): Frame
		local frame = Blocks.block(scroll, { Name = name, LayoutOrder = order }, accent())
		Blocks.text(frame, name, { Size = UDim2.new(0.62, 0, 0.6, 0), Position = UDim2.new(0, 8, 0.2, 0), TextXAlignment = Enum.TextXAlignment.Left })
		local plus = Blocks.block(frame, { Name = "Open", Size = UDim2.fromOffset(50, 50), AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -8, 0.5, 0), ZIndex = 4 }, Blocks.GREEN)
		Icons.icon(plus, "plus", { Size = UDim2.fromScale(0.84, 0.84), Position = UDim2.fromScale(0.08, 0.08), ZIndex = 5 })
		Kit.hit(frame, onOpen).ZIndex = 6
		return frame
	end

	local function commandCard(scroll: ScrollingFrame, order: number, def: State.Command, onOpen: () -> ()): ()
		local frame = card(scroll, order, title(def.name), onOpen)
		Icons.icon(frame, def.name, { Size = UDim2.fromOffset(64, 64), AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.52, 0.5), ImageTransparency = 0.2, TextTransparency = 0.2 })
	end

	-- ── A command's page ──
	local function showForm(def: State.Command, first: string?, onBack: (() -> ())?): ()
		Kit.clear(body)
		local count = #def.args
		local big, small = 62, 44
		if count >= 4 then
			big, small = 50, 38
		end
		local form: Frame = Kit.new("Frame", { Name = "Form", Size = UDim2.new(1, -40, 1, 0), Position = UDim2.fromOffset(20, 0), BackgroundTransparency = 1, Parent = body }, {
			Kit.new("UIListLayout", { HorizontalAlignment = Enum.HorizontalAlignment.Center, VerticalAlignment = Enum.VerticalAlignment.Center, Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder }),
		})
		local info = Blocks.text(form, def.desc, { Name = "Info", Size = UDim2.new(0.8, 0, 0, 24), LayoutOrder = 0 })
		local boxes: { TextBox } = {}
		local values, rows = listBox(form, { Name = "Values", Size = UDim2.new(0.6, 0, 0, 84), LayoutOrder = count + 1, Visible = false }, Blocks.YELLOW)

		-- values to tap for the bar being typed in
		local function suggest(index: number): ()
			Kit.clear(rows)
			local spec = def.args[index]
			local box = boxes[index]
			local found = if spec and box and spec.type ~= "text" then Args.suggest(spec, box.Text, State.players, State.hello.choices) else {}
			values.Visible = #found > 0
			for order = 1, math.min(#found, 20) do
				local value = found[order].value
				listRow(rows, value, order, function()
					box.Text = value
					values.Visible = false
					local nextBox = boxes[index + 1]
					if nextBox then
						nextBox:CaptureFocus()
					end
				end)
			end
		end

		for index, spec in def.args do
			local bar = Blocks.block(form, { Name = spec.name, Size = UDim2.new(0.8, 0, 0, if index == 1 then big else small), LayoutOrder = index }, accent())
			local box: TextBox = Kit.new("TextBox", {
				Size = UDim2.new(1, -16, 0.76, 0),
				Position = UDim2.new(0, 8, 0.12, 0),
				BackgroundTransparency = 1,
				Text = if index == 1 and first then first else "",
				PlaceholderText = title(spec.name) .. (if spec.optional then " (optional)" else ""),
				PlaceholderColor3 = Blocks.WHITE,
				FontFace = Blocks.HEAVY,
				TextColor3 = Blocks.WHITE,
				TextScaled = true,
				ClearTextOnFocus = false,
				ZIndex = 3,
				Parent = bar,
			}, {
				Kit.new("UIStroke", { Color = Blocks.BLACK, Thickness = 3, LineJoinMode = Enum.LineJoinMode.Round }),
			})
			boxes[index] = box
			box.Focused:Connect(function()
				suggest(index)
			end)
			box:GetPropertyChangedSignal("Text"):Connect(function()
				if box:IsFocused() then
					suggest(index)
				end
			end)
		end

		local run = Blocks.block(form, { Name = "Run", Size = UDim2.new(0.34, 0, 0, 44), LayoutOrder = count + 2 }, Blocks.GREEN)
		Blocks.text(run, title(def.name), { Size = UDim2.new(1, -16, 0.8, 0), Position = UDim2.new(0, 8, 0.1, 0) })
		Kit.hit(run, function()
			local tokens = table.create(count, "")
			for index, box in boxes do
				tokens[index] = box.Text
			end
			task.spawn(function()
				local ok, message = State.run(def.name, tokens)
				if info.Parent then
					info.Text = message
					info.TextColor3 = if ok then WORKED else FAILED
				end
			end)
		end)
		backButton(onBack)
	end

	-- ── Players: a card per player, then the commands that take a player ──
	local showPlayers: () -> ()

	local function showPlayer(info: Args.PlayerInfo): ()
		Kit.clear(body)
		Blocks.text(body, `{info.name}  ·  {info.role or "Player"}`, { Name = "Who", Size = UDim2.new(1, -40, 0, 30), Position = UDim2.fromOffset(20, 6) })
		local scroll = newGrid(34)
		local order = 0
		for _, def in State.hello.commands do
			local spec = def.args[1]
			if spec and (spec.type == "player" or spec.type == "players" or spec.type == "user") then
				order += 1
				commandCard(scroll, order, def, function()
					showForm(def, info.name, function()
						showPlayer(info)
					end)
				end)
			end
		end
		backButton(showPlayers)
	end

	function showPlayers(): ()
		Kit.clear(body)
		local scroll = newGrid(0)
		local function refresh(): ()
			if not scroll.Parent then
				return
			end
			Kit.clear(scroll)
			for order, info in State.players do
				local frame = card(scroll, order, info.name, function()
					showPlayer(info)
				end)
				Kit.avatar(frame, info.userId, 58, { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.52, 0.5), ImageTransparency = 0.35, ZIndex = 2 })
			end
		end
		State.listen(refresh)
		refresh()
		task.spawn(State.refreshPlayers)
		backButton()
	end

	-- ── Logs: what staff did on this server, newest first ──
	local function showLogs(): ()
		Kit.clear(body)
		local _, rows = listBox(body, { Name = "Logs", Size = UDim2.new(1, -90, 1, -24), Position = UDim2.fromOffset(14, 12) }, Blocks.YELLOW)
		local loading = listRow(rows, "Loading...", 0)
		task.spawn(function()
			local entries = State.logs()
			if not rows.Parent then
				return
			end
			loading.Text = "Nothing yet on this server"
			loading.Visible = #entries == 0
			for index = #entries, 1, -1 do
				local entry = entries[index]
				local label = listRow(rows, `{os.date("%H:%M", entry.time)}  {entry.actor}: {entry.command} {entry.args}  ({entry.message})`, #entries - index + 1)
				label.TextScaled = false
				label.TextSize = 20
				label.TextTruncate = Enum.TextTruncate.AtEnd
				label.TextXAlignment = Enum.TextXAlignment.Left
				if not entry.ok then
					label.TextColor3 = FAILED
				end
			end
		end)
		backButton()
	end

	-- ── Settings: card colour, window transparency, the open / close key, the layout ──
	local function showSettings(): ()
		Kit.clear(body)
		local LEFT, WIDTH = 40, 620
		local function heading(text: string, y: number): TextLabel
			return Blocks.text(body, text, { Size = UDim2.fromOffset(WIDTH, 26), Position = UDim2.fromOffset(LEFT, y), TextXAlignment = Enum.TextXAlignment.Left })
		end
		-- a row of equal blocks, one per name
		local function row(y: number, names: { string }, colorOf: (string) -> ColorSequence, onPick: (string) -> ()): { [string]: Frame }
			local made = {}
			local width = (WIDTH - (#names - 1) * 8) / #names
			for index, name in names do
				local block = Blocks.block(body, { Name = name, Size = UDim2.fromOffset(width, 40), Position = UDim2.fromOffset(LEFT + (index - 1) * (width + 8), y) }, colorOf(name))
				Blocks.text(block, name, { Size = UDim2.new(1, -10, 0.7, 0), Position = UDim2.new(0, 5, 0.15, 0) })
				Kit.hit(block, function()
					onPick(name)
				end)
				made[name] = block
			end
			return made
		end

		heading("Theme", 10)
		row(38, COLORS, function(name: string): ColorSequence
			return Blocks.THEMES[name]
		end, function(name: string)
			State.prefs.color = name
			Blocks.recolor(launcher, accent())
			showSettings()
		end)

		local shown = heading(`Transparency  {State.prefs.transparency}`, 98)
		local track = Blocks.block(body, { Name = "Transparency", Size = UDim2.fromOffset(WIDTH, 34), Position = UDim2.fromOffset(LEFT, 126) }, accent())
		local knob: Frame = Kit.new("Frame", { Name = "Knob", Size = UDim2.new(0, 16, 1, 8), AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(State.prefs.transparency, 0.5), BackgroundColor3 = Blocks.WHITE, BorderSizePixel = 0, ZIndex = 4, Parent = track })
		Kit.stroke(knob, Blocks.BLACK, 3)
		local slide = Kit.hit(track, function() end)
		local held = false
		local function drag(input: InputObject): ()
			local value = math.clamp((input.Position.X - track.AbsolutePosition.X) / track.AbsoluteSize.X, 0, 1)
			value = math.floor(value * 20 + 0.5) / 20
			State.prefs.transparency = value
			panel.BackgroundTransparency = value
			knob.Position = UDim2.fromScale(value, 0.5)
			shown.Text = `Transparency  {value}`
		end
		slide.InputBegan:Connect(function(input: InputObject)
			if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
				held = true
				drag(input)
			end
		end)
		slide.InputChanged:Connect(function(input: InputObject)
			if held and (input.UserInputType == Enum.UserInputType.MouseMovement or input.UserInputType == Enum.UserInputType.Touch) then
				drag(input)
			end
		end)
		slide.InputEnded:Connect(function(input: InputObject)
			if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
				held = false
			end
		end)
		slide.MouseLeave:Connect(function()
			held = false
		end)

		heading("Open / Close Key", 180)
		local keyBlock = Blocks.block(body, { Name = "Key", Size = UDim2.fromOffset(300, 40), Position = UDim2.fromOffset(LEFT, 208) }, accent())
		local keyText = Blocks.text(keyBlock, State.prefs.panelKey, { Size = UDim2.new(1, -10, 0.7, 0), Position = UDim2.new(0, 5, 0.15, 0) })
		Kit.hit(keyBlock, function()
			keyText.Text = "Press a key..."
			local connection: RBXScriptConnection
			connection = UserInputService.InputBegan:Connect(function(input: InputObject)
				if input.UserInputType ~= Enum.UserInputType.Keyboard then
					return
				end
				connection:Disconnect()
				if keyText.Parent then -- still on this page
					State.prefs.panelKey = input.KeyCode.Name
					keyText.Text = input.KeyCode.Name
				end
			end)
		end)

		heading("Layout", 262)
		row(290, LAYOUTS, function(name: string): ColorSequence
			return if name == State.prefs.layout then Blocks.GREEN else accent()
		end, function(name: string)
			if name ~= State.prefs.layout then
				State.prefs.layout = name
				rebuild()
			end
		end)
		backButton()
	end

	-- ── The grid ──
	function showGrid(): ()
		Kit.clear(body)
		local scroll = newGrid(0)
		local pages: { { name: string, open: () -> () } } = {
			{ name = "Players", open = showPlayers },
			{ name = "Logs", open = showLogs },
			{ name = "Settings", open = showSettings },
		}
		for order, page in pages do
			local frame = card(scroll, order, page.name, page.open)
			Icons.icon(frame, string.lower(page.name), { Size = UDim2.fromOffset(64, 64), AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.52, 0.5), ImageTransparency = 0.2, TextTransparency = 0.2 })
		end
		for index, def in State.hello.commands do
			commandCard(scroll, #pages + index, def, function()
				showForm(def)
			end)
		end
	end

	local function setOpen(open: boolean): ()
		panel.Visible = open
		if open then
			task.spawn(State.refreshChoices)
			showGrid()
		end
	end
	Kit.hit(closeBlock, function()
		setOpen(false)
	end)
	Kit.hit(launcher, function()
		setOpen(not panel.Visible)
	end)

	return {
		destroy = function(): () end,
		isOpen = function(): boolean
			return panel.Visible
		end,
		togglePanel = function(): ()
			setOpen(not panel.Visible)
		end,
		openBar = function(prefill: string?): ()
			-- a typed line ("kick Bob") opens that command's page with its first value filled in;
			-- "players", "logs" and "settings" open those pages
			setOpen(true)
			local word, rest = string.match(prefill or "", "^%s*(%S*)%s*(.-)%s*$")
			local name = string.lower(word or "")
			local def = State.byName[name]
			if def then
				showForm(def, if rest ~= "" then rest else nil)
			elseif name == "players" then
				showPlayers()
			elseif name == "logs" then
				showLogs()
			elseif name == "settings" then
				showSettings()
			end
		end,
	}
end

return Cards

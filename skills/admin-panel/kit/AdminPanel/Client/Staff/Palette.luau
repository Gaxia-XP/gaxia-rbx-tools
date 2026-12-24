--!strict
-- Palette (ModuleScript, client) — AdminPanel/Staff layout "Palette"
-- A command palette at the top centre (type, Tab, Enter) and a small drawer on the right with
-- Players, Logs and Server. The palette is the main tool; the drawer is for looking around.


local ui = script.Parent.Parent:WaitForChild("ui")
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local Entry = require(script.Parent.Entry)
local Pages = require(script.Parent.Pages)
local State = require(script.Parent.State)

local MAX_ROWS = 5
local TABS = { "Players", "Logs", "Server" }

local Palette = {}

function Palette.build(stage: Frame, rebuild: () -> ())
	local t = Theme.get()
	local hello = State.hello
	local controller: Entry.Controller
	local page = "Players"

	-- ── Palette ──
	local card = Kit.surface(stage, { Name = "Palette", Size = UDim2.fromOffset(664, 0), AutomaticSize = Enum.AutomaticSize.Y, Position = UDim2.fromOffset(236, 56), Visible = false })
	Kit.new("UIListLayout", { SortOrder = Enum.SortOrder.LayoutOrder, Parent = card })

	local inputRow: Frame = Kit.new("Frame", { Name = "Input", Size = UDim2.new(1, 0, 0, 88), BackgroundTransparency = 1, LayoutOrder = 1, Parent = card })
	Pages.prompt(inputRow, UDim2.fromOffset(18, 18))
	local box = Pages.box(inputRow, "Type a command", 32, { Name = "Box", Position = UDim2.fromOffset(86, 0), Size = UDim2.new(1, -86 - 112, 1, 0) })
	Kit.key(inputRow, "Enter", { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -18, 0.5, 0) })

	local hint = Kit.label(card, "", 19, { Name = "Hint", Size = UDim2.new(1, 0, 0, 44), BackgroundTransparency = 0, BackgroundColor3 = t.header, BorderSizePixel = 0, RichText = true, Mono = true, LayoutOrder = 2 })
	Kit.pad(hint, 20, 0)

	local list: Frame = Kit.new("Frame", { Name = "List", Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1, LayoutOrder = 3, Parent = card }, {
		Kit.new("UIListLayout", { Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }),
	})
	Kit.pad(list, 10, 6, 10, 2)

	local footer: Frame = Kit.new("Frame", { Name = "Footer", Size = UDim2.new(1, 0, 0, 54), BackgroundTransparency = 1, LayoutOrder = 4, Parent = card }, {
		Kit.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, VerticalAlignment = Enum.VerticalAlignment.Center, Padding = UDim.new(0, 10), SortOrder = Enum.SortOrder.LayoutOrder }),
	})
	Kit.pad(footer, 18, 0)
	for order, item in { "Tab", "complete", "Up", "Down", "select", "Esc", "close" } do
		if string.match(item, "^%u") then
			Kit.key(footer, item, { LayoutOrder = order })
		else
			Kit.label(footer, `{item}   `, 18, { AutomaticSize = Enum.AutomaticSize.X, Size = UDim2.fromOffset(0, 30), Dim = true, TextTruncate = Enum.TextTruncate.None, LayoutOrder = order })
		end
	end

	local function setBar(open: boolean, prefill: string?): ()
		card.Visible = open
		controller.active = open
		if open then
			controller.opened()
		end
		if open and prefill then
			box:CaptureFocus()
			-- deferred: the key that opened the bar must not end up typed into it
			task.defer(function()
				box.Text = prefill
				box.CursorPosition = #prefill + 1
			end)
		elseif not open then
			box:ReleaseFocus()
		end
	end

	controller = Entry.bind(box, function(view: Entry.View, selected: number)
		hint.Text = view.hint
		Kit.clear(list)
		local first = math.max(0, selected - MAX_ROWS)
		for row = 1, math.min(#view.suggestions - first, MAX_ROWS) do
			local index = first + row
			Pages.suggestion(list, view.suggestions[index], index == selected, row, function()
				controller.accept(index)
			end)
		end
	end, function()
		setBar(false)
	end)

	-- ── Drawer ──
	local drawer = Kit.surface(stage, { Name = "Drawer", Size = UDim2.fromOffset(332, 608), Position = UDim2.fromOffset(924, 56), Visible = false })
	local head = Kit.flat(drawer, { Name = "Head", Size = UDim2.new(1, 0, 0, 76) }, t.header)
	Kit.label(head, string.upper(hello.name), 28, { Position = UDim2.fromOffset(20, 0), Size = UDim2.new(1, -190, 1, 0) })
	Kit.tag(head, hello.role, hello.roleColor, { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -76, 0.5, 0) })

	local tabs: Frame = Kit.new("Frame", { Name = "Tabs", Size = UDim2.new(1, 0, 0, 60), Position = UDim2.fromOffset(0, 76), BackgroundTransparency = 1, Parent = drawer }, {
		Kit.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, VerticalAlignment = Enum.VerticalAlignment.Center, Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder }),
	})
	Kit.pad(tabs, 14, 0)
	local body: Frame = Kit.new("Frame", { Name = "Body", Size = UDim2.new(1, 0, 1, -140), Position = UDim2.fromOffset(0, 136), BackgroundTransparency = 1, ClipsDescendants = true, Parent = drawer })

	local showPage: (string) -> ()

	local function showActions(info: any): ()
		Kit.clear(body)
		Pages.playerActions(body, { Size = UDim2.fromScale(1, 1) }, 1, info, function()
			showPage("Players")
		end, function(def: State.Command)
			setBar(true, `{def.name} {info.name} `)
		end)
	end

	function showPage(name: string): ()
		page = name
		Kit.clear(tabs)
		for order, tab in TABS do
			local label = if tab == "Players" then `Players {#State.players}` else tab
			local function open(): ()
				showPage(tab)
			end
			local button: TextButton
			if tab == page then
				button = Kit.button(tabs, label, 20, { Size = UDim2.fromOffset(0, 44), AutomaticSize = Enum.AutomaticSize.X, LayoutOrder = order }, open)
			else
				button = Kit.new("TextButton", { Size = UDim2.fromOffset(0, 44), AutomaticSize = Enum.AutomaticSize.X, BackgroundTransparency = 1, Text = label, TextSize = 20, FontFace = t.font, TextColor3 = Kit.dim(), LayoutOrder = order, Parent = tabs })
				button.Activated:Connect(open)
			end
			Kit.pad(button, 14, 0)
		end
		Kit.clear(body)
		local props = { Size = UDim2.fromScale(1, 1) }
		if page == "Players" then
			Pages.players(body, props, showActions)
		elseif page == "Logs" then
			Pages.logs(body, props)
		else
			Pages.server(body, props, rebuild)
		end
	end

	local function setPanel(open: boolean): ()
		drawer.Visible = open
		if open then
			showPage(page)
		end
	end

	Kit.ghost(head, "X", 24, { Size = UDim2.fromOffset(52, 52), AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -12, 0.5, 0) }, function()
		setPanel(false)
		setBar(false)
	end)

	local function togglePanel(): ()
		local open = not drawer.Visible
		setPanel(open)
		setBar(open)
	end
	Pages.launcher(stage, togglePanel)

	return {
		destroy = function(): ()
			controller.destroy()
		end,
		isOpen = function(): boolean
			return drawer.Visible
		end,
		togglePanel = togglePanel,
		openBar = function(prefill: string?): ()
			setBar(true, prefill or "")
		end,
	}
end

return Palette

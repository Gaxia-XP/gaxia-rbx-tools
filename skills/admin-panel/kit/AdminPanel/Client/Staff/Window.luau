--!strict
-- Window (ModuleScript, client) — AdminPanel/Staff layout "Window"
-- One window: the command line is its header, categories and pages are on the left, and the right
-- side shows command cards (typing filters them) or the values for the argument being typed.

local Players = game:GetService("Players")

local ui = script.Parent.Parent:WaitForChild("ui")
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local Entry = require(script.Parent.Entry)
local Pages = require(script.Parent.Pages)
local State = require(script.Parent.State)

type SideEntry = { id: string, label: string, color: Color3?, count: number? }

local Window = {}

function Window.build(stage: Frame, rebuild: () -> ())
	local t = Theme.get()
	local hello = State.hello
	local controller: Entry.Controller
	local page = "all" -- "all" | a category | "players" | "logs" | "server"
	local picked: any = nil -- the player whose actions are shown on the players page

	local win = Kit.surface(stage, { Name = "Window", Size = UDim2.fromOffset(924, 608), Position = UDim2.fromOffset(178, 56), Visible = false })
	local top = Kit.flat(win, { Name = "Top", Size = UDim2.new(1, 0, 0, 92) }, t.header)
	Pages.prompt(top, UDim2.fromOffset(18, 20))
	local box = Pages.box(top, "Type a command or pick one", 28, { Name = "Box", Position = UDim2.fromOffset(86, 0), Size = UDim2.new(1, -86 - 180, 1, 0) })
	Kit.key(top, "Enter", { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -84, 0.5, 0) })

	local side = Kit.scroll(win, { Name = "Side", Position = UDim2.fromOffset(0, 92), Size = UDim2.new(0, 240, 1, -92 - 88) }, 4)
	Kit.pad(side, 10, 12, 10, 4)
	Kit.new("Frame", { Name = "Divider", Position = UDim2.fromOffset(240, 92), Size = UDim2.new(0, 2, 1, -92), BackgroundColor3 = Kit.line(), BorderSizePixel = 0, Parent = win })

	local me = Kit.flat(win, { Name = "Me", Position = UDim2.new(0, 10, 1, -80), Size = UDim2.fromOffset(220, 68) }, t.card, true)
	Kit.avatar(me, Players.LocalPlayer.UserId, 44, { Position = UDim2.fromOffset(10, 12) })
	Kit.label(me, "You", 20, { Position = UDim2.fromOffset(64, 0), Size = UDim2.new(1, -64 - 96, 1, 0) })
	Kit.tag(me, hello.role, hello.roleColor, { AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -10, 0.5, 0) })

	local heading = Kit.label(win, "", 19, { Name = "Heading", Position = UDim2.fromOffset(262, 100), Size = UDim2.new(1, -262 - 20, 0, 34), RichText = true, Dim = true })
	local content: Frame = Kit.new("Frame", { Name = "Content", Position = UDim2.fromOffset(254, 138), Size = UDim2.new(1, -254 - 8, 1, -138 - 12), BackgroundTransparency = 1, ClipsDescendants = true, Parent = win })

	local function fill(text: string): ()
		box.Text = text
		box:CaptureFocus()
		box.CursorPosition = #text + 1
	end

	local function pickCommand(def: State.Command): ()
		fill(`{def.name} `)
	end

	local renderMain: () -> ()

	function renderMain(): ()
		Kit.clear(content)
		local view = controller.view
		local full = { Size = UDim2.fromScale(1, 1) }
		if view.def then
			heading.Text = view.hint
			local list = Kit.scroll(content, full, 6)
			Kit.pad(list, 4, 2, 12, 2)
			for index, suggestion in view.suggestions do
				Pages.suggestion(list, suggestion, index == controller.selected, index, function()
					controller.accept(index)
				end)
			end
		elseif view.name ~= "" then
			heading.Text = view.hint
			Pages.commands(content, full, 2, State.commandsIn(nil, view.name), pickCommand)
		elseif page == "players" and picked then
			heading.Text = "PLAYER"
			local info = picked
			Pages.playerActions(content, full, 2, info, function()
				picked = nil
				renderMain()
			end, function(def: State.Command)
				fill(`{def.name} {info.name} `)
			end)
		elseif page == "players" then
			heading.Text = "PLAYERS"
			Pages.players(content, full, function(info)
				picked = info
				renderMain()
			end)
		elseif page == "logs" then
			heading.Text = "LOGS"
			Pages.logs(content, full)
		elseif page == "server" then
			heading.Text = "SERVER"
			Pages.server(content, full, rebuild)
		else
			local category = if page == "all" then nil else page
			heading.Text = if category then string.upper(Kit.category(category).label) else "ALL COMMANDS"
			Pages.commands(content, full, 2, State.commandsIn(category), pickCommand)
		end
	end

	local renderSide: () -> ()

	function renderSide(): ()
		Kit.clear(side)
		local entries: { SideEntry } = { { id = "all", label = "All", count = #hello.commands } }
		for _, name in State.categories() do
			local category = Kit.category(name)
			table.insert(entries, { id = name, label = category.label, color = category.color, count = #State.commandsIn(name) })
		end
		table.insert(entries, { id = "players", label = "Players", count = #State.players })
		table.insert(entries, { id = "logs", label = "Logs" })
		table.insert(entries, { id = "server", label = "Server" })
		for order, entry in entries do
			local active = entry.id == page
			local ink = if active then Theme.onColor(t.accent) else nil
			local row = Kit.flat(side, { Name = entry.id, Size = UDim2.new(1, 0, 0, 46), LayoutOrder = order }, if active then t.accent else nil)
			local x = 14
			if entry.color then
				Kit.new("Frame", { Size = UDim2.fromOffset(14, 14), Position = UDim2.fromOffset(14, 16), BackgroundColor3 = entry.color, BorderSizePixel = 0, Parent = row }, {
					Kit.new("UICorner", { CornerRadius = UDim.new(1, 0) }),
				})
				x = 40
			end
			local label = Kit.label(row, entry.label, 21, { Position = UDim2.fromOffset(x, 0), Size = UDim2.new(1, -x - 52, 1, 0) })
			if ink then
				label.TextColor3 = ink
			end
			if entry.count then
				local count = Kit.label(row, tostring(entry.count), 17, { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -12, 0, 0), Size = UDim2.new(0, 40, 1, 0), TextXAlignment = Enum.TextXAlignment.Right, Mono = true, Dim = true })
				if ink then
					count.TextColor3 = ink
				end
			end
			Kit.hit(row, function()
				page = entry.id
				picked = nil
				box.Text = ""
				renderSide()
				renderMain()
			end)
		end
	end

	controller = Entry.bind(box, function()
		renderMain()
	end, function()
		box:ReleaseFocus()
	end)

	local function setOpen(open: boolean): ()
		win.Visible = open
		controller.active = open
		if open then
			controller.opened()
			renderSide()
			renderMain()
		else
			box:ReleaseFocus()
		end
	end

	Kit.ghost(top, "X", 24, { Size = UDim2.fromOffset(52, 52), AnchorPoint = Vector2.new(1, 0.5), Position = UDim2.new(1, -16, 0.5, 0) }, function()
		setOpen(false)
	end)

	local function togglePanel(): ()
		setOpen(not win.Visible)
	end
	Pages.launcher(stage, togglePanel)

	return {
		destroy = function(): ()
			controller.destroy()
		end,
		isOpen = function(): boolean
			return win.Visible
		end,
		togglePanel = togglePanel,
		openBar = function(prefill: string?): ()
			setOpen(true)
			box:CaptureFocus()
			-- deferred: the key that opened the bar must not end up typed into it
			task.defer(function()
				box.Text = prefill or ""
				box.CursorPosition = #box.Text + 1
			end)
		end,
	}
end

return Window

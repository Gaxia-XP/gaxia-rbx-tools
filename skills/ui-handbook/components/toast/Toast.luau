--!strict
-- Toast (ModuleScript, client) — ui-handbook component
-- Short messages that slide in, stack, and leave by themselves: "+50 coins", "Not enough gems",
-- "Quest complete", "Inventory full". Colour by kind, at most `max` on screen (the oldest leaves
-- first), the same text twice in a row refreshes the one shown instead of stacking a copy.
--
-- Drop in: ReplicatedStorage/<your folder>/Toast. Optional siblings: Motion (pop in), Theme (look),
-- SafeArea (short-screen test).
--
--   local toast = Toast.new({ parent = hud.Screen })   -- a full-size frame in a CoreUISafeInsets gui
--   toast:show("Saved!", "good")
--   toast:show("Not enough coins", "bad", 4)
--
-- Default place: top centre, under the Roblox top bar: on a phone the bottom corners belong to the
-- thumbstick and the jump button, and the middle to the game.

local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

export type Kind = string -- "info" | "good" | "bad" | "warn" or your own key in `kinds`

export type Spec = {
	parent: GuiObject,
	anchor: ("Top" | "TopRight" | "TopLeft")?,
	max: number?, -- toasts on screen at once (default 3, at least 1)
	duration: number?, -- seconds (default 3)
	width: number?, -- share of the parent's width (default 0.42)
	height: number?, -- one toast's share of the parent's height (default 0.075)
	kinds: { [string]: Color3 }?, -- background per kind
	font: Font?,
	modalAttribute: string?, -- LocalPlayer attribute that is true while a window is open (default "ModalOpen", WindowStack's)
}

export type Toast = {
	show: (self: Toast, text: string, kind: Kind?, duration: number?) -> (),
	clear: (self: Toast) -> (),
	destroy: (self: Toast) -> (),
}

local Toast = {}

Toast.DEFAULT_KINDS = {
	info = Color3.fromRGB(46, 52, 78),
	good = Color3.fromRGB(38, 140, 86),
	bad = Color3.fromRGB(176, 52, 60),
	warn = Color3.fromRGB(196, 130, 30),
}

local function sibling(name: string): any?
	local m = script.Parent and script.Parent:FindFirstChild(name)
	if m and m:IsA("ModuleScript") then
		return require(m) :: any
	end
	return nil
end

local Motion = sibling("Motion")
local Theme = sibling("Theme")
local SafeArea = sibling("SafeArea")

type Item = { frame: Frame, label: TextLabel, text: string, token: number }

function Toast.new(spec: Spec): Toast
	local anchor = spec.anchor or "Top"
	local max = math.max(spec.max or 3, 1)
	local kinds = spec.kinds or Toast.DEFAULT_KINDS
	local font = spec.font or Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold)
	local height = spec.height or 0.075

	local stack = Instance.new("Frame")
	stack.Name = "ToastStack"
	stack.BackgroundTransparency = 1
	stack.Size = UDim2.fromScale(spec.width or 0.42, height * max * 1.25)
	local list = Instance.new("UIListLayout")
	list.SortOrder = Enum.SortOrder.LayoutOrder
	list.HorizontalAlignment = if anchor == "TopRight"
		then Enum.HorizontalAlignment.Right
		elseif anchor == "TopLeft" then Enum.HorizontalAlignment.Left
		else Enum.HorizontalAlignment.Center
	list.Padding = UDim.new(0.04, 0)
	list.Parent = stack
	stack.Parent = spec.parent

	-- top of the screen normally; while a window is open, at the bottom (where the window's own tabs
	-- and header aren't, and the bottom bars are hidden): a toast never covers what was just clicked.
	-- On a short phone the window fills the height and its buy buttons sit at the bottom, so there the
	-- toast stays at the top, in the middle of the window's title bar (title left, close right).
	local function place(): ()
		local player = Players.LocalPlayer
		local short = if SafeArea then SafeArea.get():isShort() else false
		local modal = not short and (if player then player:GetAttribute(spec.modalAttribute or "ModalOpen") == true else false)
		local x = if anchor == "TopRight" then 0.985 elseif anchor == "TopLeft" then 0.015 else 0.5
		local ax = if anchor == "TopRight" then 1 elseif anchor == "TopLeft" then 0 else 0.5
		stack.AnchorPoint = Vector2.new(ax, if modal then 1 else 0)
		stack.Position = UDim2.fromScale(x, if modal then 0.985 else 0.03)
		list.VerticalAlignment = if modal then Enum.VerticalAlignment.Bottom else Enum.VerticalAlignment.Top
	end
	place()
	local modalConnection: RBXScriptConnection? = nil
	if Players.LocalPlayer then
		modalConnection = Players.LocalPlayer:GetAttributeChangedSignal(spec.modalAttribute or "ModalOpen"):Connect(place)
	end
	local shortConnection: RBXScriptConnection? = if SafeArea then SafeArea.get():onChanged(place) else nil

	local items: { Item } = {}
	local order = 0
	local self = {} :: any

	local function remove(item: Item): ()
		local i = table.find(items, item)
		if not i then
			return
		end
		table.remove(items, i)
		local fade: Tween
		if Theme then
			fade = Theme.fade(item.frame, 1) -- background, text, outline and shadows together
		else
			fade = TweenService:Create(item.label, TweenInfo.new(0.2), { TextTransparency = 1 })
			TweenService:Create(item.frame, TweenInfo.new(0.2), { BackgroundTransparency = 1 }):Play()
			fade:Play()
		end
		fade.Completed:Connect(function()
			item.frame:Destroy()
		end)
	end

	local function arm(item: Item, seconds: number): ()
		item.token += 1
		local mine = item.token
		task.delay(seconds, function()
			if item.token == mine then
				remove(item)
			end
		end)
	end

	function self.show(_: Toast, message: string, kind: Kind?, duration: number?): ()
		local seconds = duration or spec.duration or 3
		local last = items[#items]
		if last and last.text == message then -- the same text again: refresh it, don't stack a copy
			arm(last, seconds)
			if Motion then
				Motion.bump(last.frame)
			end
			return
		end
		while #items >= max do
			remove(items[1])
		end
		order += 1
		local frame = Instance.new("Frame")
		frame.Name = "Toast"
		frame.LayoutOrder = order
		frame.BackgroundColor3 = kinds[kind or "info"] or kinds.info or Toast.DEFAULT_KINDS.info
		frame.Size = UDim2.fromScale(1, 1 / (max * 1.25))
		frame.AutomaticSize = Enum.AutomaticSize.None
		local floor = Instance.new("UISizeConstraint")
		floor.MinSize = Vector2.new(0, 30) -- a short phone: 7.5 % of 183 px would be 13 px
		floor.Parent = frame
		if not Theme then
			local corner = Instance.new("UICorner")
			corner.CornerRadius = UDim.new(0.3, 0)
			corner.Parent = frame
			local stroke = Instance.new("UIStroke")
			stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
			stroke.Color = Color3.fromRGB(18, 16, 26)
			stroke.Thickness = 2
			stroke.Parent = frame
		end
		local label = Instance.new("TextLabel")
		label.BackgroundTransparency = 1
		label.Size = UDim2.fromScale(0.92, 0.7)
		label.AnchorPoint = Vector2.new(0.5, 0.5)
		label.Position = UDim2.fromScale(0.5, 0.5)
		label.FontFace = font
		label.TextScaled = true
		label.TextColor3 = Color3.new(1, 1, 1)
		label.Text = message
		local limit = Instance.new("UITextSizeConstraint")
		limit.MinTextSize = 14
		limit.MaxTextSize = 40
		limit.Parent = label
		label.Parent = frame
		if Theme then
			local t = Theme.get()
			local themed = (t :: any)[kind or "info"]
			local fill = if spec.kinds then frame.BackgroundColor3 else themed or t.header
			Theme.surface(frame, fill)
			Theme.text(label, "button", fill)
			label.FontFace = spec.font or t.font
		end
		frame.Parent = stack
		if not label.TextFits then -- too long for one line at 14 px: room for two
			floor.MinSize = Vector2.new(0, 50)
		end
		local item: Item = { frame = frame, label = label, text = message, token = 0 }
		table.insert(items, item)
		if Motion then
			Motion.pop(frame)
		end
		arm(item, seconds)
	end

	function self.clear(_: Toast): ()
		for i = #items, 1, -1 do
			remove(items[i])
		end
	end

	function self.destroy(_: Toast): ()
		if modalConnection then
			modalConnection:Disconnect()
		end
		if shortConnection then
			shortConnection:Disconnect()
		end
		stack:Destroy()
		table.clear(items)
	end

	return self :: Toast
end

return Toast

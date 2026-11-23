--!strict
-- Toast (ModuleScript, client) — ui-handbook component
-- Short messages that slide in, stack, and leave by themselves: "+50 coins", "Not enough gems",
-- "Quest complete", "Inventory full". Colour by kind, at most `max` on screen (the oldest leaves
-- first), the same text twice in a row refreshes the one shown instead of stacking a copy.
--
-- Drop in: ReplicatedStorage/<your folder>/Toast. Optional sibling: Motion (pop in).
--
--   local toast = Toast.new({ parent = hud.Screen })   -- a full-size frame in a CoreUISafeInsets gui
--   toast:show("Saved!", "good")
--   toast:show("Not enough coins", "bad", 4)
--
-- Default place: top centre, under the Roblox top bar: on a phone the bottom corners belong to the
-- thumbstick and the jump button, and the middle to the game.

local TweenService = game:GetService("TweenService")

export type Kind = string -- "info" | "good" | "bad" | "warn" or your own key in `kinds`

export type Spec = {
	parent: GuiObject,
	anchor: ("Top" | "TopRight" | "TopLeft")?,
	max: number?, -- toasts on screen at once (default 3)
	duration: number?, -- seconds (default 3)
	width: number?, -- share of the parent's width (default 0.42)
	height: number?, -- one toast's share of the parent's height (default 0.075)
	kinds: { [string]: Color3 }?, -- background per kind
	font: Font?,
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

type Item = { frame: Frame, label: TextLabel, text: string, token: number }

function Toast.new(spec: Spec): Toast
	local anchor = spec.anchor or "Top"
	local max = spec.max or 3
	local kinds = spec.kinds or Toast.DEFAULT_KINDS
	local font = spec.font or Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold)
	local height = spec.height or 0.075

	local stack = Instance.new("Frame")
	stack.Name = "ToastStack"
	stack.BackgroundTransparency = 1
	stack.Size = UDim2.fromScale(spec.width or 0.42, height * max * 1.25)
	if anchor == "TopRight" then
		stack.AnchorPoint = Vector2.new(1, 0)
		stack.Position = UDim2.fromScale(0.985, 0.03)
	elseif anchor == "TopLeft" then
		stack.AnchorPoint = Vector2.new(0, 0)
		stack.Position = UDim2.fromScale(0.015, 0.03)
	else
		stack.AnchorPoint = Vector2.new(0.5, 0)
		stack.Position = UDim2.fromScale(0.5, 0.03)
	end
	local list = Instance.new("UIListLayout")
	list.SortOrder = Enum.SortOrder.LayoutOrder
	list.HorizontalAlignment = if anchor == "TopRight"
		then Enum.HorizontalAlignment.Right
		elseif anchor == "TopLeft" then Enum.HorizontalAlignment.Left
		else Enum.HorizontalAlignment.Center
	list.Padding = UDim.new(0.04, 0)
	list.Parent = stack
	stack.Parent = spec.parent

	local items: { Item } = {}
	local order = 0
	local self = {} :: any

	local function remove(item: Item): ()
		local i = table.find(items, item)
		if not i then
			return
		end
		table.remove(items, i)
		local fade = TweenService:Create(item.label, TweenInfo.new(0.2), { TextTransparency = 1 })
		TweenService:Create(item.frame, TweenInfo.new(0.2), { BackgroundTransparency = 1 }):Play()
		fade.Completed:Connect(function()
			item.frame:Destroy()
		end)
		fade:Play()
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
		local corner = Instance.new("UICorner")
		corner.CornerRadius = UDim.new(0.3, 0)
		corner.Parent = frame
		local stroke = Instance.new("UIStroke")
		stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
		stroke.Color = Color3.fromRGB(18, 16, 26)
		stroke.Thickness = 2
		stroke.Parent = frame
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
		limit.MinTextSize = 12
		limit.MaxTextSize = 28
		limit.Parent = label
		label.Parent = frame
		frame.Parent = stack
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
		stack:Destroy()
		table.clear(items)
	end

	return self :: Toast
end

return Toast

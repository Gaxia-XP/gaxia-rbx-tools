--!strict
-- Panel (ModuleScript, client) — ui-handbook component
-- The window chrome: a centred panel with a title bar, a close button and a Body to fill. It sizes
-- itself in px from its parent every time the screen changes: narrower on PC (so side menus stay
-- visible), nearly full screen on short phones, and only as tall as its content (`fitHeight`), so a
-- window with one row of cards is not a big empty box.
--
-- Drop in: ReplicatedStorage/<your folder>/Panel. Optional siblings: Theme (the look), SafeArea
-- (short-screen test).
--
-- Put every panel in ONE always-enabled ScreenGui ("Windows", CoreUISafeInsets, DisplayOrder above
-- the HUD) and show/hide the panel itself (WindowStack root = panel.frame). A ScreenGui that is
-- disabled while closed reports a stale size when it opens.
--
--   local shop = Panel.new({ parent = windowsScreen, title = "Shop" })
--   local win = WindowStack.new({ name = "Shop", root = shop.frame })
--   shop.close.Activated:Connect(function() win:close() end)
--   CardGrid.new({ parent = shop.body, ..., onContentHeight = function(h) shop:fitHeight(h) end })

export type Spec = {
	parent: GuiObject, -- a full-size frame in an always-enabled CoreUISafeInsets ScreenGui
	title: string,
	width: number?, -- share of the parent's width on PC (default 0.6: side rails stay clear)
	shortWidth: number?, -- the same on short screens (default 0.94)
	maxHeight: number?, -- share of the parent's height (default 0.82; short screens 0.96)
	headerPx: number?, -- title bar height (default: 11 % of the panel's max height, at least 46 px)
}

export type Panel = {
	frame: Frame, -- show/hide this (WindowStack root)
	body: Frame, -- put your content here
	header: Frame,
	title: TextLabel,
	close: TextButton,
	fitHeight: (self: Panel, contentPx: number?) -> (), -- nil = use the max height
	relayout: (self: Panel) -> (),
	destroy: (self: Panel) -> (),
}

local Panel = {}

local function sibling(name: string): any?
	local m = script.Parent and script.Parent:FindFirstChild(name)
	if m and m:IsA("ModuleScript") then
		return require(m) :: any
	end
	return nil
end

local Theme = sibling("Theme")
local SafeArea = sibling("SafeArea")

local PAD = 10 -- px around the body

local function isShort(): boolean
	if SafeArea then
		return SafeArea.get():isShort()
	end
	return workspace.CurrentCamera.ViewportSize.Y < 560
end

function Panel.new(spec: Spec): Panel
	local frame = Instance.new("Frame")
	frame.Name = spec.title .. "Panel"
	frame.AnchorPoint = Vector2.new(0.5, 0.5)
	frame.Position = UDim2.fromScale(0.5, 0.5)
	frame.BackgroundColor3 = Color3.fromRGB(30, 28, 44)
	frame.Visible = false
	frame.Active = true -- clicks on the panel don't fall through to the world

	local header = Instance.new("Frame")
	header.Name = "Header"
	header.BackgroundColor3 = Color3.fromRGB(44, 40, 62)
	header.Parent = frame

	local title = Instance.new("TextLabel")
	title.Name = "Title"
	title.BackgroundTransparency = 1
	title.Text = string.upper(spec.title)
	title.TextScaled = true
	title.TextXAlignment = Enum.TextXAlignment.Left
	title.TextColor3 = Color3.new(1, 1, 1)
	title.AnchorPoint = Vector2.new(0, 0.5)
	title.Position = UDim2.new(0, PAD + 4, 0.5, 0)
	title.Parent = header
	local titleLimit = Instance.new("UITextSizeConstraint")
	titleLimit.MinTextSize = 14
	titleLimit.MaxTextSize = 34
	titleLimit.Parent = title

	local close = Instance.new("TextButton")
	close.Name = "Close"
	close.Text = "X"
	close.TextScaled = true
	close.AutoButtonColor = false
	close.BackgroundColor3 = Color3.fromRGB(220, 60, 70)
	close.TextColor3 = Color3.new(1, 1, 1)
	close.AnchorPoint = Vector2.new(1, 0.5)
	close.Parent = header
	local closeText = Instance.new("UIPadding")
	closeText.PaddingTop = UDim.new(0.2, 0)
	closeText.PaddingBottom = UDim.new(0.2, 0)
	closeText.Parent = close

	local body = Instance.new("Frame")
	body.Name = "Body"
	body.BackgroundTransparency = 1
	body.ClipsDescendants = false
	body.Parent = frame

	if Theme then
		local t = Theme.get()
		Theme.surface(frame, t.panel)
		Theme.surface(header, t.header)
		Theme.text(title, "title")
		Theme.surface(close, t.bad)
		Theme.text(close, "button", t.bad)
	else
		local c = Instance.new("UICorner")
		c.CornerRadius = UDim.new(0, 12)
		c.Parent = frame
		local hc = Instance.new("UICorner")
		hc.CornerRadius = UDim.new(0, 12)
		hc.Parent = header
		local cc = Instance.new("UICorner")
		cc.CornerRadius = UDim.new(0, 10)
		cc.Parent = close
	end
	frame.Parent = spec.parent

	local wanted: number? = nil
	local self = { frame = frame, body = body, header = header, title = title, close = close } :: any

	function self.relayout(_: Panel): ()
		local size = spec.parent.AbsoluteSize
		if size.X <= 0 or size.Y <= 0 then
			return
		end
		local short = isShort()
		local w = math.floor(size.X * (if short then spec.shortWidth or 0.94 else spec.width or 0.6))
		local maxH = math.floor(size.Y * (spec.maxHeight or (if short then 0.96 else 0.82)))
		local headH = spec.headerPx or math.max(46, math.floor(maxH * 0.11))
		local h = maxH
		if wanted then
			h = math.clamp(headH + PAD * 2 + math.ceil(wanted :: number), headH + 80, maxH)
		end
		frame.Size = UDim2.fromOffset(w, h)
		header.Size = UDim2.fromOffset(w, headH)
		title.Size = UDim2.new(1, -(headH + PAD * 3), 0.56, 0)
		local closeSide = headH - 10
		close.Size = UDim2.fromOffset(closeSide, closeSide)
		close.Position = UDim2.new(1, -PAD / 2 - 2, 0.5, 0)
		body.Position = UDim2.fromOffset(PAD, headH + PAD)
		body.Size = UDim2.fromOffset(w - PAD * 2, h - headH - PAD * 2)
	end

	--- Makes the panel only as tall as `contentPx` of body content needs (capped at the max height).
	function self.fitHeight(_: Panel, contentPx: number?): ()
		if wanted == contentPx then
			return
		end
		wanted = contentPx
		self:relayout()
	end

	local connections = {
		spec.parent:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
			self:relayout()
		end),
	}
	if SafeArea then
		table.insert(connections, SafeArea.get():onChanged(function()
			self:relayout()
		end))
	end

	function self.destroy(_: Panel): ()
		for _, c in connections do
			c:Disconnect()
		end
		frame:Destroy()
	end

	self:relayout()
	return self :: Panel
end

return Panel

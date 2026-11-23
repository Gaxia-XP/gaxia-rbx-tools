--!strict
-- SideRail (ModuleScript, client) — ui-handbook component
-- A column of square menu buttons at the side of the screen (Shop, Inventory, Daily, Settings...),
-- in rows of N, with a label, an icon, a colour per button and a badge count. On phones it splits
-- itself so nothing sits where the thumbstick is: the first `touchKeep` buttons stay on the left,
-- the rest move to a rail at the top right. Sized from the screen height only (Scale), so it is
-- the same share of the screen on a phone and a monitor. `header` items (the currency pills) stack
-- directly above the left buttons as one block, the way popular simulators place them: left side,
-- mid-height, never in the top centre of the play view.
--
-- Drop in: ReplicatedStorage/<your folder>/SideRail. Optional siblings: Motion (press squash),
-- SafeArea (touch detection that follows PreferredInput; without it, UserInputService is read).
--
--   local rail = SideRail.new({
--       parent = hud.Screen,                       -- a full-size frame in a CoreUISafeInsets gui
--       buttons = {
--           { id = "Shop", label = "Shop", icon = "rbxassetid://...", color = Color3.fromRGB(255, 170, 60),
--             onClick = function() shopWindow:toggle() end },
--           { id = "Bag", label = "Bag", onClick = function() bagWindow:toggle() end },
--       },
--   })
--   rail:setBadge("Shop", 3)   -- nil or 0 hides it
--   SideRail.new({ parent = hud.Screen, header = { coinsPill, gemsPill }, buttons = {...} })

local UserInputService = game:GetService("UserInputService")

export type ButtonSpec = {
	id: string,
	label: string?,
	icon: string?,
	color: Color3?,
	onClick: () -> (),
}

export type Style = {
	buttonHeight: number, -- one button's height as a share of the parent's height
	shortButtonHeight: number, -- the same on short screens (landscape phones)
	minButtonPx: number, -- touch floor: a button is never shorter than this, whatever the share says
	headerPill: number, -- a header item's height as a share of one button
	minHeaderPx: number, -- and never shorter than this
	gap: number, -- gap between buttons, as a share of one button
	perRow: number,
	edge: number, -- distance from the screen side, as a share of the parent's width
	centerY: number, -- vertical centre of the left rail (0..1)
	touchMargin: number, -- touch: gap under the top bar and above the thumbstick, as a share of the parent's height
	touchSpace: number, -- touch: gap between stacked rows (pills, pills -> buttons), as a share of the parent's height
	minTouchSpacePx: number, -- and at least this many px (shrinks only when the phone is too short for it)
	touchTopY: number, -- top of the right rail on touch (0..1)
	corner: number, -- corner radius, as a share of the button
	stroke: Color3,
	text: Color3,
	defaultColor: Color3,
	badgeColor: Color3,
	font: Font,
}

export type Spec = {
	parent: GuiObject,
	buttons: { ButtonSpec },
	header: { GuiObject }?, -- stacked above the left buttons, as wide as them (currency pills); SideRail sets their Size
	touchKeep: number?, -- on touch, how many buttons stay on the left (default: all on PC; on touch perRow*2, one row (perRow) on short screens)
	style: { [string]: any }?, -- any Style fields to override
}

export type SideRail = {
	button: (self: SideRail, id: string) -> TextButton?,
	setBadge: (self: SideRail, id: string, count: number?) -> (),
	relayout: (self: SideRail) -> (),
	destroy: (self: SideRail) -> (),
}

local SideRail = {}

SideRail.DEFAULT_STYLE = {
	buttonHeight = 0.105,
	shortButtonHeight = 0.15, -- ~46 px on a 800x360 phone; the floor below covers smaller ones
	minButtonPx = 44, -- a 600x262 phone has a ~183 px Core height: 0.15 alone would give 27 px
	headerPill = 0.4,
	minHeaderPx = 20,
	gap = 0.28, -- room for a badge breaking out of the button below
	perRow = 2,
	edge = 0.012,
	centerY = 0.5,
	touchMargin = 0.03,
	touchSpace = 0.04,
	minTouchSpacePx = 10,
	touchTopY = 0.16,
	corner = 0.22,
	stroke = Color3.fromRGB(30, 24, 40),
	text = Color3.new(1, 1, 1),
	defaultColor = Color3.fromRGB(88, 101, 242),
	badgeColor = Color3.fromRGB(235, 64, 72),
	font = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold),
} :: Style

local function sibling(name: string): any?
	local m = script.Parent and script.Parent:FindFirstChild(name)
	if m and m:IsA("ModuleScript") then
		return require(m) :: any
	end
	return nil
end

local Motion = sibling("Motion")
local SafeArea = sibling("SafeArea")
local Theme = sibling("Theme")

local function isShort(): boolean
	if SafeArea then
		return SafeArea.get():isShort()
	end
	local camera = workspace.CurrentCamera
	return camera.ViewportSize.Y < 560
end

local function isTouch(): boolean
	if SafeArea then
		return SafeArea.get():isTouch()
	end
	return UserInputService.PreferredInput == Enum.PreferredInput.Touch
end

local function makeRail(name: string, parent: GuiObject): (Frame, UIGridLayout, UIAspectRatioConstraint)
	local frame = Instance.new("Frame")
	frame.Name = name
	frame.BackgroundTransparency = 1
	local aspect = Instance.new("UIAspectRatioConstraint")
	aspect.AspectType = Enum.AspectType.FitWithinMaxSize -- keeps the height from Size, width from the ratio
	aspect.DominantAxis = Enum.DominantAxis.Height
	aspect.Parent = frame
	local grid = Instance.new("UIGridLayout")
	grid.SortOrder = Enum.SortOrder.LayoutOrder
	grid.FillDirection = Enum.FillDirection.Horizontal
	grid.Parent = frame
	frame.Parent = parent
	return frame, grid, aspect
end

local function makeButton(spec: ButtonSpec, style: Style, order: number): TextButton
	local b = Instance.new("TextButton")
	b.Name = spec.id
	b.LayoutOrder = order
	b.Text = ""
	b.AutoButtonColor = false
	b.BackgroundColor3 = spec.color or style.defaultColor
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(style.corner, 0)
	corner.Parent = b
	local stroke = Instance.new("UIStroke")
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	stroke.Color = style.stroke
	stroke.Thickness = 2
	stroke.Parent = b
	-- everything visible sits in Face, so a press squash can scale it without moving the hit box
	local face = Instance.new("Frame")
	face.Name = "Face"
	face.BackgroundTransparency = 1
	face.Size = UDim2.fromScale(1, 1)
	face.Parent = b
	if spec.icon then
		local icon = Instance.new("ImageLabel")
		icon.Name = "Icon"
		icon.BackgroundTransparency = 1
		icon.Image = spec.icon
		icon.ScaleType = Enum.ScaleType.Fit
		icon.AnchorPoint = Vector2.new(0.5, 0)
		icon.Position = UDim2.fromScale(0.5, 0.1)
		icon.Size = UDim2.fromScale(0.62, if spec.label then 0.58 else 0.8)
		icon.Parent = face
	end
	if spec.label then
		local label = Instance.new("TextLabel")
		label.Name = "Label"
		label.BackgroundTransparency = 1
		label.Text = spec.label
		label.TextColor3 = style.text
		label.FontFace = style.font
		label.TextScaled = true
		label.AnchorPoint = Vector2.new(0.5, 1)
		label.Position = UDim2.fromScale(0.5, 0.95)
		label.Size = UDim2.fromScale(0.9, if spec.icon then 0.26 else 0.5)
		local outline = Instance.new("UIStroke")
		outline.Color = style.stroke
		outline.Thickness = 1.5
		outline.Parent = label
		label.Parent = face
	end
	local badge = Instance.new("TextLabel")
	badge.Name = "Badge"
	badge.Visible = false
	badge.BackgroundColor3 = style.badgeColor
	badge.TextColor3 = Color3.new(1, 1, 1)
	badge.FontFace = style.font
	badge.TextScaled = true
	badge.AnchorPoint = Vector2.new(0.5, 0.5)
	badge.Position = UDim2.fromScale(0.92, 0.08) -- breaks out of the corner on purpose
	badge.Size = UDim2.fromScale(0.36, 0.36)
	badge.ZIndex = 3
	local badgeCorner = Instance.new("UICorner")
	badgeCorner.CornerRadius = UDim.new(0.5, 0)
	badgeCorner.Parent = badge
	badge.Parent = b
	if Theme then
		-- the look goes on Face, so the press squash moves the whole button, shadow included
		b.BackgroundTransparency = 1
		for _, child in b:GetChildren() do
			if child:IsA("UICorner") or child:IsA("UIStroke") then
				child:Destroy()
			end
		end
		local fill = spec.color or Theme.get().accent
		Theme.surface(face, fill)
		local label = face:FindFirstChild("Label")
		if label and label:IsA("TextLabel") then
			local old = label:FindFirstChildOfClass("UIStroke")
			if old then
				old:Destroy()
			end
			Theme.text(label, "button", fill)
		end
		Theme.text(badge, "button")
		badge.TextColor3 = Color3.new(1, 1, 1)
	end
	b.Activated:Connect(spec.onClick)
	if Motion then
		Motion.bindPress(b, face)
	end
	return b
end

--- Builds the rail(s) under `spec.parent`.
function SideRail.new(spec: Spec): SideRail
	local style: Style = table.clone(SideRail.DEFAULT_STYLE)
	for k, v in (spec.style or {}) :: { [string]: any } do
		(style :: any)[k] = v
	end
	local left, leftGrid, leftAspect = makeRail("SideRailLeft", spec.parent)
	local right, rightGrid, rightAspect = makeRail("SideRailRight", spec.parent)
	local buttons: { [string]: TextButton } = {}
	local order: { string } = {}
	for i, b in spec.buttons do
		buttons[b.id] = makeButton(b, style, i)
		table.insert(order, b.id)
	end

	local headerFrame: Frame? = nil
	local headerList: UIListLayout? = nil
	if spec.header and #spec.header > 0 then
		local f = Instance.new("Frame")
		f.Name = "SideRailHeader"
		f.BackgroundTransparency = 1
		local list = Instance.new("UIListLayout")
		list.SortOrder = Enum.SortOrder.LayoutOrder
		list.Parent = f
		for i, item in spec.header do
			item.LayoutOrder = i
			item.Parent = f
		end
		f.Parent = spec.parent
		headerFrame, headerList = f, list
	end

	-- returns one button's height and the rail's height and width, in px (0 when empty)
	local function shape(frame: Frame, grid: UIGridLayout, aspect: UIAspectRatioConstraint, count: number, anchorX: number, posX: number, posY: number, anchorY: number, perRow: number?): (number, number, number)
		-- WindowStack.hideWhileModal marks what it hid: a relayout must not show it again
		frame.Visible = count > 0 and frame:GetAttribute("HiddenWhileModal") ~= true
		local parentH = spec.parent.AbsoluteSize.Y
		local share = if isShort() then style.shortButtonHeight else style.buttonHeight
		if parentH > 0 then
			share = math.max(share, style.minButtonPx / parentH) -- the 44 px floor, reached from Scale
		end
		if count == 0 then
			return share * parentH, 0, 0
		end
		local per = perRow or style.perRow
		local cols = math.min(per, count)
		local rows = math.ceil(count / per)
		local g = style.gap
		local w = cols + (cols - 1) * g -- in button units
		local h = rows + (rows - 1) * g
		frame.AnchorPoint = Vector2.new(anchorX, anchorY)
		frame.Position = UDim2.fromScale(posX, posY)
		frame.Size = UDim2.fromScale(1, share * h) -- X 1 = room; the aspect constraint sets the width (an X of 0 renders 0x0)
		aspect.AspectRatio = w / h
		grid.CellSize = UDim2.fromScale(1 / w, 1 / h)
		grid.CellPadding = UDim2.fromScale(g / w, g / h)
		local railH = share * parentH * h
		return share * parentH, railH, railH * w / h
	end

	-- px from the parent's top to the top of a touch control: "stick" (the drawn thumbstick) or "jump"
	local function controlTop(which: "stick" | "jump", parentH: number): number
		if SafeArea then
			local origin = spec.parent.AbsolutePosition.Y
			for _, r in SafeArea.get():touchKeepOut() do
				local isStick = r.name == "Thumbstick" or r.name == "ThumbstickFrame"
				local isJump = r.name == "Jump" or r.name == "JumpButton"
				if (which == "stick" and isStick) or (which == "jump" and isJump) then
					return r.min.Y - origin
				end
			end
		end
		local size = spec.parent.AbsoluteSize
		local small = math.min(size.X, size.Y) <= 500
		if which == "jump" then
			return parentH - (if small then 140 else 230)
		end
		return parentH - (if small then 93 else 190)
	end

	-- the left block: the header (currency) on top, the buttons under it. PC: centred at centerY.
	-- Touch: centred in the free band between the top bar and the thumbstick, with a margin at both
	-- ends so nothing touches Roblox's buttons or the stick. If a stacked header doesn't fit there (a
	-- short phone with two currencies), its pills go side by side in one row.
	local function placeLeft(touch: boolean, btn: number, railH: number, railW: number): ()
		local parentH = spec.parent.AbsoluteSize.Y
		if parentH <= 0 then
			return
		end
		local f, list = headerFrame, headerList
		local n = if spec.header then #spec.header else 0
		local gap = btn * style.gap
		local margin = math.max(4, parentH * style.touchMargin)
		local pill = math.max(btn * style.headerPill, style.minHeaderPx)
		local itemW = math.max(railW, pill * 4) -- room for "999,999"
		local badgeRoom = if f and railH > 0 then btn * 0.12 else 0 -- a badge breaks out of a button's top
		local bandTop = margin
		local bandBottom = if touch then controlTop("stick", parentH) - margin else parentH - margin
		local bandH = bandBottom - bandTop
		-- the space between stacked rows (pills, pills -> buttons): PC keeps its proportions; a phone
		-- gets a px gap that reads as separate rows, shrunk only when the band is too short for it
		local space = if touch
			then math.max(style.minTouchSpacePx, parentH * style.touchSpace)
			else math.max(gap / 2, pill * 0.3)
		local function gaps(isRow: boolean): number
			if not f then
				return 0
			end
			return (if isRow then 0 else n - 1) + (if railH > 0 then 1 else 0)
		end
		local row = false
		local content = (if f then n * pill else 0) + railH
		if touch and f and content + badgeRoom + gaps(false) * space > bandH then
			row = true -- a stack doesn't fit: the pills go side by side
			content = pill + railH
		end
		if touch and gaps(row) > 0 and content + badgeRoom + gaps(row) * space > bandH then
			space = math.max(4, (bandH - content - badgeRoom) / gaps(row))
		end
		local headerH = if f then (if row then pill else n * pill + (n - 1) * space) else 0
		local railGap = if f and railH > 0 then (if touch then space else gap) + badgeRoom else 0
		local blockH = headerH + railGap + railH
		local top = if touch
			then bandTop + math.max(0, (bandH - blockH) / 2)
			else style.centerY * parentH - blockH / 2
		if f and list then
			f.Visible = f:GetAttribute("HiddenWhileModal") ~= true
			list.FillDirection = if row then Enum.FillDirection.Horizontal else Enum.FillDirection.Vertical
			list.Padding = UDim.new(0, space)
			for _, item in spec.header :: { GuiObject } do
				item.Size = UDim2.fromOffset(itemW, pill)
			end
			f.AnchorPoint = Vector2.new(0, 0)
			f.Position = UDim2.new(style.edge, 0, 0, top)
			f.Size = UDim2.fromOffset(if row then n * itemW + (n - 1) * space else itemW, headerH)
		end
		left.AnchorPoint = Vector2.new(0, 0)
		left.Position = UDim2.new(style.edge, 0, 0, top + headerH + railGap)
	end

	local self = {} :: any

	function self.relayout(_: SideRail): ()
		local keep = #order
		local touch = isTouch()
		if touch then
			-- a short phone has room above the thumbstick for one row only
			local default = if isShort() then style.perRow else style.perRow * 2
			keep = math.min(#order, spec.touchKeep or default)
		end
		for i, id in order do
			buttons[id].Parent = if i <= keep then left else right
		end
		local btn, railH, railW = shape(left, leftGrid, leftAspect, keep, 0, style.edge, style.centerY, 0.5)
		placeLeft(touch, btn, railH, railW)
		-- the right rail (touch only) must end above the jump button: as many rows as fit there, the
		-- rest go sideways
		local rightCount = #order - keep
		local perRight = style.perRow
		local parentH = spec.parent.AbsoluteSize.Y
		if touch and rightCount > 0 and parentH > 0 then
			local g = style.gap
			local room = controlTop("jump", parentH) - math.max(6, parentH * style.touchMargin) - style.touchTopY * parentH
			local maxRows = math.max(1, math.floor((room + btn * g) / (btn * (1 + g))))
			perRight = math.max(perRight, math.ceil(rightCount / maxRows))
		end
		shape(right, rightGrid, rightAspect, rightCount, 1, 1 - style.edge, style.touchTopY, 0, perRight)
	end

	function self.button(_: SideRail, id: string): TextButton?
		return buttons[id]
	end

	function self.setBadge(_: SideRail, id: string, count: number?): ()
		local b = buttons[id]
		local badge = b and b:FindFirstChild("Badge")
		if badge and badge:IsA("TextLabel") then
			local n = count or 0
			badge.Visible = n > 0
			badge.Text = if n > 99 then "99+" else tostring(n)
		end
	end

	local connections = {
		UserInputService:GetPropertyChangedSignal("PreferredInput"):Connect(function()
			self:relayout()
		end),
		spec.parent:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
			self:relayout()
		end),
	}
	if SafeArea then
		-- the camera can report a new size before SafeArea's probes do (isShort still old): lay out again
		-- once SafeArea has measured the new screen
		table.insert(connections, SafeArea.get():onChanged(function()
			self:relayout()
		end))
	end
	local camera = workspace.CurrentCamera
	if camera then
		table.insert(connections, camera:GetPropertyChangedSignal("ViewportSize"):Connect(function()
			self:relayout()
		end))
	end

	function self.destroy(_: SideRail): ()
		for _, c in connections do
			c:Disconnect()
		end
		left:Destroy()
		right:Destroy()
		if headerFrame then
			headerFrame:Destroy()
		end
	end

	self:relayout()
	return self :: SideRail
end

return SideRail

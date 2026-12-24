--!strict
-- StudNotify (ModuleScript, client) — ui-handbook component, studs style
-- Two kinds of message in one look: small toasts that stack at the top right (dark plate, studded
-- colour cap with an icon) and one announcement band that runs edge to edge (dark plate between two
-- studded rails). Text always sits on the plain dark plate, never on studs.
--
-- Drop in: ReplicatedStorage/<your folder>/StudNotify. Optional sibling: Motion (toast pop in / out).
-- Upload assets/*.png to the game's owner first (README, "Set up"); without images the caps and rails
-- are plain colour and everything still works.
--
--   local notify = StudNotify.new({ images = { stud = "rbxassetid://1", check = "rbxassetid://2" } })
--   notify:toast("+50 Coins", "good", "coin")
--   notify:toast("Not enough coins", "bad")
--   notify:announce("DOUBLE COINS", "10:00")
--
-- Keep one per client: two would draw over each other.

const GuiService = game:GetService("GuiService")
const Players = game:GetService("Players")
const TweenService = game:GetService("TweenService")

export type Kind = { color: Color3, icon: string }

export type Spec = {
	images: { [string]: string }?, -- "stud" plus one per icon name: check, alert, cross, coin, bag, horn
	kinds: { [string]: Kind }?, -- added to DEFAULT_KINDS; the same name replaces one
	anchor: ("TopRight" | "Top" | "TopLeft")?, -- where toasts stack (default "TopRight")
	max: number?, -- toasts on screen at once (default 3)
	duration: number?, -- seconds a toast stays (default 3)
	bandColor: Color3?, -- the band's rails
	displayOrder: number?, -- default 50: above windows, below debug tools
	modalAttribute: string?, -- LocalPlayer attribute that is true while a window is open (default "ModalOpen")
	parent: Instance?, -- default PlayerGui
}

export type StudNotify = {
	toast: (self: StudNotify, text: string, kind: string?, icon: string?, duration: number?) -> (),
	announce: (self: StudNotify, text: string, detail: string?, duration: number?) -> (),
	clear: (self: StudNotify) -> (),
	destroy: (self: StudNotify) -> (),
}

type Item = { frame: GuiObject, text: string, kind: string, token: number }
type Announcement = { text: string, detail: string?, duration: number }

const StudNotify = {}

StudNotify.DEFAULT_KINDS = {
	good = { color = Color3.fromRGB(75, 145, 86), icon = "check" },
	info = { color = Color3.fromRGB(74, 127, 208), icon = "horn" },
	warn = { color = Color3.fromRGB(208, 119, 58), icon = "alert" },
	bad = { color = Color3.fromRGB(194, 81, 79), icon = "cross" },
} :: { [string]: Kind }

const INK = Color3.fromRGB(30, 27, 42) -- outlines and hard shadows
const PLATE = Color3.fromRGB(39, 36, 56) -- the calm body the text sits on
const DETAIL = Color3.fromRGB(255, 239, 168) -- the band's number
const FONT = Font.new("rbxasset://fonts/families/FredokaOne.json")

-- px on a 390 px tall phone; scaleFor() grows them on bigger screens
const BAND_HEIGHT, RAIL_HEIGHT, LINE = 50, 11, 2
const TOAST_HEIGHT, TOAST_MAX_WIDTH, TOAST_GAP = 34, 300, 11 -- the gap holds two outlines and a shadow
const TOP_GAP, SIDE_GAP, UNDER_BAND = 4, 10, 12
const TOAST_TEXT, BAND_TEXT = 16, 20
const MIN_BAND_SCALE = 14 / BAND_TEXT -- a long announcement shrinks to 14 px, no further

const SLIDE = TweenInfo.new(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
const CLOSE_SECONDS = 0.14 -- Motion's close

const motionModule = script.Parent and script.Parent:FindFirstChild("Motion")
const Motion = if motionModule and motionModule:IsA("ModuleScript") then require(motionModule) :: any else nil

--- From the screen's short side: 1 on a phone either way up, 1.5 at 720 px, 2 from 1050 px.
local function scaleFor(screen: Vector2): number
	return math.clamp(1 + (math.min(screen.X, screen.Y) - 390) / 660, 1, 2)
end

local function makeGui(name: string, order: number, parent: Instance): ScreenGui
	const gui = Instance.new("ScreenGui")
	gui.Name = name
	gui.ResetOnSpawn = false
	gui.DisplayOrder = order
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
	gui.Parent = parent
	return gui
end

local function box(name: string, color: Color3?, parent: Instance): Frame
	const frame = Instance.new("Frame")
	frame.Name = name
	frame.BorderSizePixel = 0
	if color then
		frame.BackgroundColor3 = color
	else
		frame.BackgroundTransparency = 1
	end
	frame.Parent = parent
	return frame
end

--- The hard 3 px shadow under a plate. A client without UIShadow only loses the shadow.
local function hardShadow(parent: GuiObject, outline: number): ()
	pcall(function()
		const shadow = Instance.new("UIShadow")
		shadow.Offset = UDim2.fromOffset(0, 3 + outline)
		shadow.BlurRadius = UDim.new(0, 0)
		shadow.Color = INK
		shadow.Transparency = 0
		shadow.Parent = parent
	end)
end

local function textLabel(text: string, size: number, parent: Instance): TextLabel
	const label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.AutomaticSize = Enum.AutomaticSize.XY
	label.FontFace = FONT
	label.TextSize = size
	label.TextColor3 = Color3.new(1, 1, 1)
	label.Text = text
	label.Parent = parent
	return label
end

function StudNotify.new(spec: Spec?): StudNotify
	const options: Spec = spec or {}
	const images: { [string]: string } = options.images or {}
	const kinds = table.clone(StudNotify.DEFAULT_KINDS)
	for name, kind in (options.kinds or {}) :: { [string]: Kind } do
		kinds[name] = kind
	end
	const anchor = options.anchor or "TopRight"
	const max = math.max(options.max or 3, 1)
	const order = options.displayOrder or 50
	const modalAttribute = options.modalAttribute or "ModalOpen"
	const player = Players.LocalPlayer
	const parent = options.parent or player:WaitForChild("PlayerGui")

	-- Two guis, because no single one reaches the screen edges AND keeps text off the notch. Both stay
	-- enabled: a disabled ScreenGui keeps a stale size, and relayout() measures them.
	const backGui = makeGui("StudBandBack", order, parent)
	backGui.ScreenInsets = Enum.ScreenInsets.None
	backGui.IgnoreGuiInset = true
	backGui.ClipToDeviceSafeArea = false -- on by default, and it would cut the band off at the notch
	const frontGui = makeGui("StudNotify", order + 1, parent)
	frontGui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets

	-- the band: background in backGui, text in frontGui
	const band = box("Band", PLATE, backGui)
	band.AnchorPoint = Vector2.new(0, 0.5)
	band.Visible = false
	hardShadow(band, 0)
	const rails: { ImageLabel } = {}
	for _, side in { "Top", "Bottom" } do
		const y = if side == "Top" then 0 else 1
		const rail = box(side .. "Rail", INK, band) -- shows as a 2 px line above and below the fill
		rail.AnchorPoint = Vector2.new(0, y)
		rail.Position = UDim2.fromScale(0, y)
		rail.Size = UDim2.fromScale(1, (RAIL_HEIGHT + 2 * LINE) / BAND_HEIGHT)
		const fill = box("Fill", options.bandColor or StudNotify.DEFAULT_KINDS.warn.color, rail)
		fill.AnchorPoint = Vector2.new(0.5, 0.5)
		fill.Position = UDim2.fromScale(0.5, 0.5)
		fill.Size = UDim2.fromScale(1, RAIL_HEIGHT / (RAIL_HEIGHT + 2 * LINE))
		if images.stud then
			const studs = Instance.new("ImageLabel")
			studs.Name = "Studs"
			studs.BackgroundTransparency = 1
			studs.Size = UDim2.fromScale(1, 1)
			studs.Image = images.stud
			studs.ScaleType = Enum.ScaleType.Tile
			studs.Parent = fill
			table.insert(rails, studs)
		end
	end

	const bandText = box("BandText", nil, frontGui)
	bandText.AnchorPoint = Vector2.new(0.5, 0.5)
	bandText.AutomaticSize = Enum.AutomaticSize.XY
	bandText.Visible = false
	const bandList = Instance.new("UIListLayout")
	bandList.FillDirection = Enum.FillDirection.Horizontal
	bandList.VerticalAlignment = Enum.VerticalAlignment.Center
	bandList.SortOrder = Enum.SortOrder.LayoutOrder
	bandList.Padding = UDim.new(0, 10)
	bandList.Parent = bandText
	const bandScale = Instance.new("UIScale")
	bandScale.Parent = bandText
	if images.horn then
		const horn = Instance.new("ImageLabel")
		horn.Name = "Icon"
		horn.BackgroundTransparency = 1
		horn.Image = images.horn
		horn.Size = UDim2.fromScale(0, 0) -- the limit below is its size
		const limit = Instance.new("UISizeConstraint")
		limit.MinSize = Vector2.new(26, 26)
		limit.Parent = horn
		horn.Parent = bandText
	end
	const title = textLabel("", BAND_TEXT, bandText)
	title.Name = "Title"
	title.LayoutOrder = 1
	const detailLabel = textLabel("", BAND_TEXT, bandText)
	detailLabel.Name = "Detail"
	detailLabel.TextColor3 = DETAIL
	detailLabel.LayoutOrder = 2

	-- the toasts
	const stack = box("Toasts", nil, frontGui)
	stack.AutomaticSize = Enum.AutomaticSize.XY
	const stackScale = Instance.new("UIScale")
	stackScale.Parent = stack
	const stackList = Instance.new("UIListLayout")
	stackList.SortOrder = Enum.SortOrder.LayoutOrder
	stackList.Padding = UDim.new(0, TOAST_GAP)
	stackList.Parent = stack

	local bandShown = false
	local slides: { Tween } = {}

	-- where the band's centre is, in frontGui px (0 = the bottom of Roblox's top bar)
	local function bandCentre(scale: number): number
		return if bandShown then (TOP_GAP + BAND_HEIGHT / 2) * scale else -(BAND_HEIGHT + 90) * scale
	end

	local function placeBand(animate: boolean): ()
		const full, safe = backGui.AbsoluteSize, frontGui.AbsoluteSize
		if full.Y <= 0 or safe.Y <= 0 then
			return
		end
		const scale = scaleFor(full)
		const y = bandCentre(scale)
		-- both guis' AbsolutePositions share one space, so their difference lines the two halves up
		const offset = frontGui.AbsolutePosition.Y - backGui.AbsolutePosition.Y
		const backGoal = { Position = UDim2.fromScale(0, (offset + y) / full.Y) }
		const textGoal = { Position = UDim2.fromScale(0.5, y / safe.Y) }
		for _, slide in slides do
			slide:Cancel() -- a running slide would overwrite the position set below
		end
		table.clear(slides)
		if animate and not GuiService.ReducedMotionEnabled then
			slides = { TweenService:Create(band, SLIDE, backGoal), TweenService:Create(bandText, SLIDE, textGoal) }
			for _, slide in slides do
				slide:Play()
			end
		else
			band.Position = backGoal.Position
			bandText.Position = textGoal.Position
		end
	end

	local function relayout(): ()
		const full, safe = backGui.AbsoluteSize, frontGui.AbsoluteSize
		if full.Y <= 0 or safe.Y <= 0 then
			return
		end
		const scale = scaleFor(full)
		band.Size = UDim2.fromScale(1, BAND_HEIGHT * scale / full.Y)
		for _, studs in rails do
			studs.TileSize = UDim2.new(0, math.round(RAIL_HEIGHT * scale), 1, 0) -- one row of square studs
		end
		-- the row's own width at scale 1, then the scale that fits it into the safe area
		const width = bandText.AbsoluteSize.X / bandScale.Scale
		const room = safe.X - 2 * SIDE_GAP
		const fit = if width > 0 then math.max(math.min(scale, room / width), MIN_BAND_SCALE) else scale
		if math.abs(fit - bandScale.Scale) > 0.01 then -- setting it fires AbsoluteSize, which calls this again
			bandScale.Scale = fit
		end

		stackScale.Scale = scale
		const short = full.Y < 560
		const modal = player:GetAttribute(modalAttribute) == true
		-- a window is open: leave the corner its close button is in. A phone's window fills the height, with
		-- its buy buttons at the bottom, so there the toasts sit in the middle of its title bar.
		const side = if modal then "Top" else anchor
		const bottom = modal and not short
		const x = if side == "TopRight" then 1 elseif side == "TopLeft" then 0 else 0.5
		const inset = if side == "TopRight" then -SIDE_GAP elseif side == "TopLeft" then SIDE_GAP else 0
		const top = TOP_GAP + (if bandShown then BAND_HEIGHT + UNDER_BAND else 0)
		stack.AnchorPoint = Vector2.new(x, if bottom then 1 else 0)
		stack.Position = if bottom
			then UDim2.new(x, inset * scale, 1, -SIDE_GAP * scale)
			else UDim2.new(x, inset * scale, 0, top * scale)
		stackList.HorizontalAlignment = if side == "TopRight"
			then Enum.HorizontalAlignment.Right
			elseif side == "TopLeft" then Enum.HorizontalAlignment.Left
			else Enum.HorizontalAlignment.Center
	end

	local function refresh(): ()
		relayout()
		placeBand(false)
	end
	const connections = {
		backGui:GetPropertyChangedSignal("AbsoluteSize"):Connect(refresh),
		frontGui:GetPropertyChangedSignal("AbsoluteSize"):Connect(refresh),
		frontGui:GetPropertyChangedSignal("AbsolutePosition"):Connect(refresh),
		bandText:GetPropertyChangedSignal("AbsoluteSize"):Connect(relayout),
		player:GetAttributeChangedSignal(modalAttribute):Connect(relayout),
	}
	refresh()

	const items: { Item } = {}
	local serial = 0

	local function remove(item: Item): ()
		const i = table.find(items, item)
		if not i then
			return
		end
		table.remove(items, i)
		if Motion and not GuiService.ReducedMotionEnabled then
			Motion.show(item.frame, false)
			task.delay(CLOSE_SECONDS, item.frame.Destroy, item.frame)
		else
			item.frame:Destroy()
		end
	end

	local function arm(item: Item, seconds: number): ()
		item.token += 1
		const mine = item.token
		task.delay(seconds, function()
			if item.token == mine then
				remove(item)
			end
		end)
	end

	-- The toast itself is the studded colour, and the plate covers all of it but the cap: a cap frame with a
	-- Scale height inside an automatically sized toast keeps the height of one line (or grows without end).
	local function makeToast(text: string, kind: Kind, icon: string): ImageLabel
		const toast = Instance.new("ImageLabel")
		toast.Name = "Toast"
		toast.BackgroundColor3 = kind.color
		toast.BorderSizePixel = 0
		toast.Image = images.stud or ""
		toast.ScaleType = Enum.ScaleType.Tile
		toast.TileSize = UDim2.fromOffset(TOAST_HEIGHT / 3, TOAST_HEIGHT / 3)
		toast.AutomaticSize = Enum.AutomaticSize.XY
		toast.LayoutOrder = serial
		const corner = Instance.new("UICorner")
		corner.CornerRadius = UDim.new(0, 8)
		corner.Parent = toast
		const outline = Instance.new("UIStroke")
		outline.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
		outline.Color = INK
		outline.Thickness = 2
		outline.Parent = toast
		hardShadow(toast, 2)
		const row = Instance.new("UIListLayout")
		row.FillDirection = Enum.FillDirection.Horizontal
		row.VerticalAlignment = Enum.VerticalAlignment.Center
		row.SortOrder = Enum.SortOrder.LayoutOrder
		row.Parent = toast

		const cap = box("Cap", nil, toast)
		const capSize = Instance.new("UISizeConstraint")
		capSize.MinSize = Vector2.new(TOAST_HEIGHT, TOAST_HEIGHT)
		capSize.Parent = cap
		if images[icon] then
			const picture = Instance.new("ImageLabel")
			picture.Name = "Icon"
			picture.BackgroundTransparency = 1
			picture.AnchorPoint = Vector2.new(0.5, 0.5)
			picture.Position = UDim2.fromScale(0.5, 0.5)
			picture.Size = UDim2.fromScale(0.65, 0.65)
			picture.ScaleType = Enum.ScaleType.Fit
			picture.Image = images[icon]
			picture.Parent = cap
		end

		const body = box("Body", PLATE, toast)
		body.AutomaticSize = Enum.AutomaticSize.XY
		body.LayoutOrder = 1
		const bodyCorner = Instance.new("UICorner")
		bodyCorner.CornerRadius = UDim.new(0, 8)
		pcall(function() -- a client without per-corner radii only rounds the inner corners too
			bodyCorner.TopLeftRadius = UDim.new(0, 0)
			bodyCorner.BottomLeftRadius = UDim.new(0, 0)
		end)
		bodyCorner.Parent = body
		const pad = Instance.new("UIPadding")
		pad.PaddingLeft = UDim.new(0, 12)
		pad.PaddingRight = UDim.new(0, 13)
		pad.PaddingTop = UDim.new(0, 6)
		pad.PaddingBottom = UDim.new(0, 6)
		pad.Parent = body
		const label = textLabel(text, TOAST_TEXT, body)
		label.Name = "Message"
		label.TextWrapped = true
		label.TextXAlignment = Enum.TextXAlignment.Left
		const limit = Instance.new("UISizeConstraint")
		limit.MinSize = Vector2.new(0, TOAST_HEIGHT - 12) -- one line plus the padding is the cap's height
		limit.MaxSize = Vector2.new(TOAST_MAX_WIDTH - TOAST_HEIGHT - 25, math.huge)
		limit.Parent = label
		return toast
	end

	const queue: { Announcement } = {}
	local bandThread: thread? = nil

	local function runBand(): ()
		while #queue > 0 do
			const nextUp = table.remove(queue, 1) :: Announcement
			title.Text = nextUp.text
			detailLabel.Text = nextUp.detail or ""
			detailLabel.Visible = nextUp.detail ~= nil
			band.Visible = true
			bandText.Visible = true
			bandShown = true
			relayout()
			placeBand(true)
			task.wait(nextUp.duration)
			bandShown = false
			placeBand(true)
			task.wait(SLIDE.Time)
			band.Visible = false
			bandText.Visible = false
			relayout()
		end
		bandThread = nil
	end

	const self = {} :: any

	--- Shows a toast. `kind`: good, info (default), warn, bad, or your own key in `kinds`. `icon`: an
	--- icon name in `images` instead of the kind's own. The same text and kind twice in a row restarts
	--- the shown toast; past `max`, the oldest leaves first.
	function self.toast(_: StudNotify, text: string, kindName: string?, icon: string?, duration: number?): ()
		const key = kindName or "info"
		const kind = kinds[key]
		assert(kind, `StudNotify: no kind "{key}"`)
		const seconds = duration or options.duration or 3
		const last = items[#items]
		if last and last.text == text and last.kind == key then
			arm(last, seconds)
			if Motion and not GuiService.ReducedMotionEnabled then
				Motion.bump(last.frame)
			end
			return
		end
		while #items >= max do
			remove(items[1])
		end
		serial += 1
		const item: Item = { frame = makeToast(text, kind, icon or kind.icon), text = text, kind = key, token = 0 }
		item.frame.Parent = stack
		table.insert(items, item)
		if Motion and not GuiService.ReducedMotionEnabled then
			Motion.pop(item.frame)
		end
		arm(item, seconds)
	end

	--- Shows the band for `duration` seconds (default 5). `detail` is the gold part (a time, a number).
	--- Calls made while one is showing wait their turn.
	function self.announce(_: StudNotify, text: string, detail: string?, duration: number?): ()
		table.insert(queue, { text = text, detail = detail, duration = duration or 5 })
		if not bandThread then
			bandThread = task.spawn(runBand)
		end
	end

	local function stopBand(): ()
		table.clear(queue)
		if bandThread then
			task.cancel(bandThread)
			bandThread = nil
		end
		bandShown = false
		band.Visible = false
		bandText.Visible = false
	end

	--- Takes every toast and the band away, and empties the queue.
	function self.clear(_: StudNotify): ()
		for i = #items, 1, -1 do
			remove(items[i])
		end
		stopBand()
		refresh()
	end

	function self.destroy(_: StudNotify): ()
		stopBand()
		for _, connection in connections do
			connection:Disconnect()
		end
		table.clear(items)
		backGui:Destroy()
		frontGui:Destroy()
	end

	return self :: StudNotify
end

return StudNotify

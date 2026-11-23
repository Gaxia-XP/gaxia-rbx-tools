--!strict
-- SafeArea (ModuleScript, client) — ui-handbook component
-- Measures the screen the way the player really sees it: the full screen, the area under the Roblox
-- top bar, the device safe area (notch, rounded corners, home bar), the phone touch controls, and
-- whether the screen is "short" (a landscape phone). Every number comes from always-on probe guis,
-- so it is right even in the frame a window is enabled (a disabled ScreenGui keeps a stale size).
--
-- Drop in: ReplicatedStorage/<your folder>/SafeArea. No other module needed.
--
--   local SafeArea = require(path.SafeArea)
--   local area = SafeArea.get()                       -- one shared instance per client
--   local pos, size = area:rect("Core")               -- "Full" | "Core" | "Device"
--   area:onChanged(function() relayout() end)          -- screen, insets or orientation changed
--   area:isShort()                                     -- true on landscape phones (height < 560 px)
--   area:touchKeepOut()                                -- rects the thumbstick / jump button cover
--   SafeArea.sinkToBottom(screenGui, frame)            -- slide a bottom bar into the bottom inset
--
-- All rects are in one absolute space: the space every ScreenGui's AbsolutePosition uses, so you can
-- subtract them from any gui's AbsolutePosition/AbsoluteSize.

local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")

export type Mode = "Full" | "Core" | "Device"
export type Rect = { name: string, min: Vector2, max: Vector2 }
export type Insets = { top: number, bottom: number, left: number, right: number }

export type SafeArea = {
	rect: (self: SafeArea, mode: Mode?) -> (Vector2, Vector2),
	insets: (self: SafeArea, mode: Mode?) -> Insets,
	isShort: (self: SafeArea, threshold: number?) -> boolean,
	isTouch: (self: SafeArea) -> boolean,
	touchKeepOut: (self: SafeArea) -> { Rect },
	onChanged: (self: SafeArea, callback: () -> ()) -> RBXScriptConnection,
	fitsOutside: (self: SafeArea, guiObject: GuiObject, rects: { Rect }?) -> boolean,
}

local SafeArea = {}

-- A screen counts as short (phone in landscape) below this many px of full height. Pick your own
-- value if your layouts need it; 560 matches the common phone landscape heights (330-430 px).
SafeArea.SHORT_HEIGHT = 560

local PROBE_PREFIX = "SafeAreaProbe_"

local shared: SafeArea? = nil

local function makeProbe(parent: Instance, mode: Mode): Frame
	local gui = Instance.new("ScreenGui")
	gui.Name = PROBE_PREFIX .. mode
	gui.ResetOnSpawn = false
	gui.DisplayOrder = -1000 -- under everything; it draws nothing anyway
	gui.Enabled = true -- never disable a probe: it would keep a stale size
	if mode == "Full" then
		gui.ScreenInsets = Enum.ScreenInsets.None
		gui.IgnoreGuiInset = true
	elseif mode == "Core" then
		gui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets
		gui.IgnoreGuiInset = false
	else
		gui.ScreenInsets = Enum.ScreenInsets.DeviceSafeInsets
		gui.IgnoreGuiInset = true
	end
	local area = Instance.new("Frame")
	area.Name = "Area"
	area.Size = UDim2.fromScale(1, 1)
	area.BackgroundTransparency = 1
	area.Active = false
	area.Parent = gui
	gui.Parent = parent
	return area
end

-- Conservative keep-out boxes for the default touch controls when no TouchGui can be measured
-- (PlayerModule: "small" = the short screen side <= 500 px). Coordinates are in the Core area.
local function estimatedKeepOut(size: Vector2): { Rect }
	local w, h = size.X, size.Y
	if math.min(w, h) <= 500 then
		return {
			{ name = "Thumbstick", min = Vector2.new(0, h - 184), max = Vector2.new(math.min(w * 0.4, 300), h) },
			{ name = "Jump", min = Vector2.new(w - 140, h - 140), max = Vector2.new(w, h) },
		}
	end
	return {
		{ name = "Thumbstick", min = Vector2.new(0, h - 260), max = Vector2.new(math.min(w * 0.4, 360), h) },
		{ name = "Jump", min = Vector2.new(w - 210, h - 230), max = Vector2.new(w, h) },
	}
end

local function rectOf(name: string, gui: GuiObject): Rect
	return { name = name, min = gui.AbsolutePosition, max = gui.AbsolutePosition + gui.AbsoluteSize }
end

local function overlaps(a: Rect, bMin: Vector2, bMax: Vector2): boolean
	return a.min.X < bMax.X and bMin.X < a.max.X and a.min.Y < bMax.Y and bMin.Y < a.max.Y
end

--- The shared SafeArea of this client (the probes are made once, in PlayerGui).
function SafeArea.get(): SafeArea
	if shared then
		return shared
	end
	local player = Players.LocalPlayer
	assert(player, "SafeArea runs on the client only")
	local playerGui = player:WaitForChild("PlayerGui")
	local full = makeProbe(playerGui, "Full")
	local core = makeProbe(playerGui, "Core")
	local device = makeProbe(playerGui, "Device")
	local function areaOf(mode: Mode?): Frame
		return if mode == "Full" then full elseif mode == "Device" then device else core
	end
	local changed = Instance.new("BindableEvent")
	local queued = false
	local function fire(): ()
		if queued then
			return
		end
		queued = true
		task.defer(function()
			queued = false
			changed:Fire()
		end)
	end
	for _, area in { full, core, device } do
		area:GetPropertyChangedSignal("AbsoluteSize"):Connect(fire)
		area:GetPropertyChangedSignal("AbsolutePosition"):Connect(fire)
	end
	UserInputService:GetPropertyChangedSignal("PreferredInput"):Connect(fire)

	local self = {} :: any

	function self.rect(_: SafeArea, mode: Mode?): (Vector2, Vector2)
		local area = areaOf(mode)
		return area.AbsolutePosition, area.AbsoluteSize
	end

	--- How far `mode`'s area sits inside the full screen on each side, in px.
	function self.insets(_: SafeArea, mode: Mode?): Insets
		local area = areaOf(mode or "Device")
		local fMin, fMax = full.AbsolutePosition, full.AbsolutePosition + full.AbsoluteSize
		local aMin, aMax = area.AbsolutePosition, area.AbsolutePosition + area.AbsoluteSize
		return {
			top = math.max(0, aMin.Y - fMin.Y),
			bottom = math.max(0, fMax.Y - aMax.Y),
			left = math.max(0, aMin.X - fMin.X),
			right = math.max(0, fMax.X - aMax.X),
		}
	end

	function self.isShort(_: SafeArea, threshold: number?): boolean
		return full.AbsoluteSize.Y < (threshold or SafeArea.SHORT_HEIGHT)
	end

	function self.isTouch(_: SafeArea): boolean
		return UserInputService.PreferredInput == Enum.PreferredInput.Touch
	end

	--- Rects the phone's touch controls cover, measured from Roblox's TouchGui when it exists,
	--- else estimated. Empty when the player is not on touch.
	function self.touchKeepOut(this: SafeArea): { Rect }
		if not this:isTouch() then
			return {}
		end
		local touchGui = playerGui:FindFirstChild("TouchGui")
		local frame = touchGui and touchGui:FindFirstChild("TouchControlFrame")
		local found: { Rect } = {}
		if frame then
			for _, child in frame:GetChildren() do
				if child:IsA("GuiObject") and child.Visible and child.AbsoluteSize.X > 0 then
					table.insert(found, rectOf(child.Name, child))
				end
			end
		end
		if #found > 0 then
			return found
		end
		local pos, size = this:rect("Core")
		local list = estimatedKeepOut(size)
		for _, r in list do
			r.min += pos
			r.max += pos
		end
		return list
	end

	--- True when `guiObject` does not overlap any of `rects` (default: the touch controls).
	function self.fitsOutside(this: SafeArea, guiObject: GuiObject, rects: { Rect }?): boolean
		local bMin = guiObject.AbsolutePosition
		local bMax = bMin + guiObject.AbsoluteSize
		for _, r in rects or this:touchKeepOut() do
			if overlaps(r, bMin, bMax) then
				return false
			end
		end
		return true
	end

	function self.onChanged(_: SafeArea, callback: () -> ()): RBXScriptConnection
		return changed.Event:Connect(callback)
	end

	shared = self :: SafeArea
	return self :: SafeArea
end

--- Slides `frame` (a full-size child frame of `gui`, e.g. the root of a bottom bar) down by the gap
--- between `gui`'s bottom and the real screen bottom. A CoreUISafeInsets gui stops above the device's
--- bottom inset (about 20 px on many phones), so a bar at the bottom of it floats. The gui keeps its
--- insets for the sides. Turns `ClipToDeviceSafeArea` off so the moved bar still draws. PCs: 0, no
--- change. Returns a function that stops it.
function SafeArea.sinkToBottom(gui: ScreenGui, frame: GuiObject): () -> ()
	local area = SafeArea.get()
	gui.ClipToDeviceSafeArea = false
	local base = frame.Position
	local function apply(): ()
		local fullPos, fullSize = area:rect("Full")
		-- `gui` must be enabled when this runs (a disabled gui keeps a stale size); for a gui you
		-- toggle, measure an always-on twin with the same insets instead
		local gap = (fullPos.Y + fullSize.Y) - (gui.AbsolutePosition.Y + gui.AbsoluteSize.Y)
		frame.Position = base + UDim2.fromOffset(0, math.max(0, math.floor(gap)))
	end
	local connections = {
		area:onChanged(apply),
		gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(apply),
		gui:GetPropertyChangedSignal("AbsolutePosition"):Connect(apply),
	}
	apply()
	return function()
		for _, c in connections do
			c:Disconnect()
		end
		frame.Position = base
	end
end

--- Tags each of `frames` "Short" while the screen is short (style `.X.Short` rules, or read the tag).
--- Returns a function that stops it.
function SafeArea.bindShort(frames: { Instance }, threshold: number?): () -> ()
	local area = SafeArea.get()
	local function apply(): ()
		local short = area:isShort(threshold)
		for _, f in frames do
			if short then
				f:AddTag("Short")
			else
				f:RemoveTag("Short")
			end
		end
	end
	local c = area:onChanged(apply)
	apply()
	return function()
		c:Disconnect()
	end
end

return SafeArea

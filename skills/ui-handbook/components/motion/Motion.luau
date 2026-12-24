--!strict
-- Motion (ModuleScript, client) — ui-handbook component
-- One motion language for a whole UI: windows pop open and closed the same way, buttons squash
-- while pressed, numbers count up, things bump for attention. Only UIScale children are tweened,
-- so Motion never fights your layout (Position/Size/Visible stay yours, or your StyleSheet's).
--
-- Drop in: ReplicatedStorage/<your folder>/Motion. No other module needed.
--
--   Motion.show(panel, true)                 -- pop in (make visible first, or pass a `root`)
--   Motion.show(panel, false, root)          -- pop out, then hide `root` (Visible / Enabled)
--   Motion.bindPress(button)                 -- squash while held
--   Motion.bump(icon)                        -- one attention bump
--   Motion.countTo(label, 1200)              -- count the label's number up to 1,200
--
-- Tune the feel in one place: Motion.T (TweenInfos) and Motion.SCALE.

local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")

local Motion = {}

Motion.T = {
	open = TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
	close = TweenInfo.new(0.14, Enum.EasingStyle.Quad, Enum.EasingDirection.In),
	press = TweenInfo.new(0.07, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
	release = TweenInfo.new(0.18, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
	bump = TweenInfo.new(0.16, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
	count = TweenInfo.new(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
}
Motion.SCALE = { openFrom = 0.85, closeTo = 0.9, press = 0.94, bump = 1.08 }

local IS_CLIENT = RunService:IsClient()

local serials: { [Instance]: number } = setmetatable({}, { __mode = "k" }) :: any

--- 12345.4 -> "12,345" (the default number format).
function Motion.formatNumber(value: number): string
	local n = math.floor(value + 0.5)
	local digits = tostring(math.abs(n))
	local grouped = string.reverse((string.gsub(string.reverse(digits), "(%d%d%d)", "%1,")))
	if string.sub(grouped, 1, 1) == "," then
		grouped = string.sub(grouped, 2)
	end
	return if n < 0 then "-" .. grouped else grouped
end

--- The UIScale Motion animates on `target` (named `name`, made if missing). Returns nil when the
--- target already has a different UIScale: two scales would multiply, so Motion leaves it alone.
function Motion.scaleOf(target: GuiObject, name: string?): UIScale?
	local key = name or "Pop"
	local found = target:FindFirstChild(key)
	if found and found:IsA("UIScale") then
		return found
	end
	for _, child in target:GetChildren() do
		if child:IsA("UIScale") then
			return nil
		end
	end
	local scale = Instance.new("UIScale")
	scale.Name = key
	scale.Parent = target
	return scale
end

local function setRootShown(root: Instance, on: boolean): ()
	if root:IsA("LayerCollector") then
		root.Enabled = on
	elseif root:IsA("GuiObject") then
		root.Visible = on
	end
end

--- Pops `panel` open (`open` true) or closed. `root` (default: the panel) is what gets shown or
--- hidden: a ScreenGui (Enabled) or a GuiObject (Visible), e.g. a dim backdrop holding the panel.
--- Closing hides the root when the pop-out ends, unless a newer call came first.
function Motion.show(panel: GuiObject, open: boolean, root: Instance?): ()
	local holder = root or panel
	local serial = (serials[panel] or 0) + 1
	serials[panel] = serial
	local scale = if IS_CLIENT then Motion.scaleOf(panel) else nil
	if open then
		setRootShown(holder, true)
		if scale then
			scale.Scale = Motion.SCALE.openFrom
			TweenService:Create(scale, Motion.T.open, { Scale = 1 }):Play()
		end
		return
	end
	if not scale then
		setRootShown(holder, false)
		return
	end
	local tween = TweenService:Create(scale, Motion.T.close, { Scale = Motion.SCALE.closeTo })
	tween.Completed:Connect(function()
		if serials[panel] == serial then
			setRootShown(holder, false)
			scale.Scale = 1
		end
	end)
	tween:Play()
end

--- One-shot pop-in of `target` from `from` (default SCALE.openFrom), e.g. a new card or a page.
function Motion.pop(target: GuiObject, from: number?): ()
	local scale = if IS_CLIENT then Motion.scaleOf(target) else nil
	if scale then
		scale.Scale = from or Motion.SCALE.openFrom
		TweenService:Create(scale, Motion.T.open, { Scale = 1 }):Play()
	end
end

--- One-shot attention bump of `target` to `peak` (default SCALE.bump) and back.
function Motion.bump(target: GuiObject, peak: number?): ()
	local scale = if IS_CLIENT then Motion.scaleOf(target) else nil
	if scale then
		scale.Scale = peak or Motion.SCALE.bump
		TweenService:Create(scale, Motion.T.bump, { Scale = 1 }):Play()
	end
end

type Counter = { value: NumberValue, format: (number) -> string, tween: Tween? }
local counters: { [TextLabel]: Counter } = setmetatable({}, { __mode = "k" }) :: any

--- Counts `label`'s number to `to`. The first call shows `to` at once (nothing counts up from 0 when
--- the player joins) unless `from` is given; later calls count from the number shown. A newer target
--- cancels a count still running.
function Motion.countTo(label: TextLabel, to: number, format: ((number) -> string)?, from: number?): ()
	local counter = counters[label]
	if not counter then
		local value = Instance.new("NumberValue")
		value.Value = from or to
		local made: Counter = { value = value, format = format or Motion.formatNumber, tween = nil }
		value.Changed:Connect(function(n: number)
			label.Text = made.format(math.round(n))
		end)
		counters[label] = made
		counter = made
		label.Text = made.format(math.round(value.Value))
	else
		if format then
			counter.format = format
		end
		if from then
			counter.value.Value = from
		end
	end
	local c = counter :: Counter
	if c.tween then
		c.tween:Cancel()
		c.tween = nil
	end
	if not IS_CLIENT or c.value.Value == to then
		c.value.Value = to
		label.Text = c.format(math.round(to))
		return
	end
	local tween = TweenService:Create(c.value, Motion.T.count, { Value = to })
	c.tween = tween
	tween:Play()
end

local pressed: { [UIScale]: boolean } = {}

local function release(scale: UIScale): ()
	if pressed[scale] then
		pressed[scale] = nil
		TweenService:Create(scale, Motion.T.release, { Scale = 1 }):Play()
	end
end

if IS_CLIENT then
	-- a finger or the mouse let go anywhere (even off the button): every squashed button springs back
	UserInputService.InputEnded:Connect(function(input: InputObject)
		local kind = input.UserInputType
		if kind == Enum.UserInputType.MouseButton1 or kind == Enum.UserInputType.Touch then
			for scale in pressed do
				release(scale)
			end
		end
	end)
end

--- Squashes `target` (default: the button) to SCALE.press while `button` is held, then springs back.
--- Uses its own UIScale named "Press", so a pop on the same object still works (put the press on
--- an inner frame when the button already has another UIScale).
function Motion.bindPress(button: GuiButton, target: GuiObject?): ()
	if not IS_CLIENT then
		return
	end
	local holder = target or button
	local found = holder:FindFirstChild("Press")
	local scale: UIScale
	if found and found:IsA("UIScale") then
		scale = found
	else
		scale = Instance.new("UIScale")
		scale.Name = "Press"
		scale.Parent = holder
	end
	button.InputBegan:Connect(function(input: InputObject)
		local kind = input.UserInputType
		if kind == Enum.UserInputType.MouseButton1 or kind == Enum.UserInputType.Touch then
			pressed[scale] = true
			TweenService:Create(scale, Motion.T.press, { Scale = Motion.SCALE.press }):Play()
		end
	end)
	button.MouseLeave:Connect(function()
		release(scale)
	end)
	button.Destroying:Connect(function()
		pressed[scale] = nil
	end)
end

return Motion

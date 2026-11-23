--!strict
-- Theme (ModuleScript, client) — ui-handbook component
-- One look for the whole UI, shared by every component in the folder. Three ready presets, picked by
-- genre; or copy one and change the tokens. Depth comes from Roblox's own styling objects on the
-- element itself (UIStroke outline, UIShadow drop shadow and inset lip, UIGradient tone), never from
-- extra Frames laid over or under it, and never from shine bands or white top gradients (they read
-- as fake reflections and look cheap). See guide/styling.md.
--
-- Drop in: ReplicatedStorage/<your folder>/Theme. SideRail, CardGrid, Toast and Panel use it when it
-- is there; without it they stay plain.
--
--   Theme.use("Cartoon")                -- before building anything: "Cartoon" | "Clean" | "Neon"
--   Theme.surface(frame, Color3...)     -- fill + outline + tone + lip + shadow on any Frame/button
--   Theme.text(label, "title")          -- font, colour and outline by role
--   Outlines, shadows and corners shrink with the screen (Theme.pxScale): thinner on phones.
--
-- Pick by genre: Cartoon = simulator, tycoon, obby, pets, kids; Clean = social, roleplay, RPG menus,
-- puzzle; Neon = racing, sci-fi, shooter, rhythm.

export type Tokens = {
	name: string,
	font: Font,
	text: Color3, -- text on panels
	textOnColor: Color3, -- text on coloured buttons
	textOutline: Color3?, -- outline around text (nil = none)
	panel: Color3,
	header: Color3, -- window title bar
	card: Color3,
	accent: Color3, -- main buttons
	good: Color3,
	bad: Color3,
	warn: Color3,
	muted: Color3, -- locked / disabled
	outline: Color3,
	outlinePx: number,
	outlineAlpha: number, -- UIStroke transparency
	shadow: Color3,
	shadowAlpha: number,
	shadowPx: number, -- drop shadow offset down, below the outline; 0 = none
	shadowBlur: number, -- drop shadow blur in px: 0 = a hard cartoon shadow; with shadowPx 0 = a glow
	tone: number, -- how much darker the bottom is than the top (UIGradient), 0..0.3; 0 = flat
	lip: number, -- px of darker inset along the bottom edge (UIShadow Inset); 0 = none
	corner: number, -- corner radius in px (the same on every size reads cleaner than a scale)
}

local Theme = {}

local function family(name: string, weight: Enum.FontWeight?): Font
	return Font.new(`rbxasset://fonts/families/{name}.json`, weight or Enum.FontWeight.Bold)
end

Theme.PRESETS = {
	Cartoon = {
		name = "Cartoon",
		font = family("FredokaOne", Enum.FontWeight.Regular),
		text = Color3.fromRGB(52, 38, 74),
		textOnColor = Color3.new(1, 1, 1),
		textOutline = Color3.fromRGB(38, 26, 58),
		panel = Color3.fromRGB(255, 247, 232),
		header = Color3.fromRGB(255, 176, 48),
		card = Color3.fromRGB(255, 255, 255),
		accent = Color3.fromRGB(76, 190, 92),
		good = Color3.fromRGB(76, 190, 92),
		bad = Color3.fromRGB(240, 82, 82),
		warn = Color3.fromRGB(255, 176, 48),
		muted = Color3.fromRGB(176, 168, 190),
		outline = Color3.fromRGB(38, 26, 58),
		outlinePx = 3,
		outlineAlpha = 0,
		shadow = Color3.fromRGB(38, 26, 58),
		shadowAlpha = 0,
		shadowPx = 4,
		shadowBlur = 0,
		tone = 0.1,
		lip = 5,
		corner = 14,
	} :: Tokens,
	Clean = {
		name = "Clean",
		font = family("Montserrat"),
		text = Color3.fromRGB(32, 36, 48),
		textOnColor = Color3.new(1, 1, 1),
		textOutline = nil,
		panel = Color3.fromRGB(248, 249, 252),
		header = Color3.fromRGB(235, 238, 246),
		card = Color3.fromRGB(255, 255, 255),
		accent = Color3.fromRGB(64, 118, 255),
		good = Color3.fromRGB(46, 170, 110),
		bad = Color3.fromRGB(232, 72, 86),
		warn = Color3.fromRGB(240, 160, 40),
		muted = Color3.fromRGB(196, 200, 212),
		outline = Color3.fromRGB(20, 24, 40),
		outlinePx = 1,
		outlineAlpha = 0.85,
		shadow = Color3.fromRGB(20, 24, 40),
		shadowAlpha = 0.8,
		shadowPx = 3,
		shadowBlur = 12,
		tone = 0.03,
		lip = 0,
		corner = 12,
	} :: Tokens,
	Neon = {
		name = "Neon",
		font = family("TitilliumWeb"),
		text = Color3.fromRGB(236, 244, 255),
		textOnColor = Color3.fromRGB(10, 12, 24),
		textOutline = nil,
		panel = Color3.fromRGB(14, 17, 32),
		header = Color3.fromRGB(22, 27, 50),
		card = Color3.fromRGB(24, 30, 54),
		accent = Color3.fromRGB(0, 224, 255),
		good = Color3.fromRGB(60, 255, 160),
		bad = Color3.fromRGB(255, 60, 120),
		warn = Color3.fromRGB(255, 200, 40),
		muted = Color3.fromRGB(70, 80, 110),
		outline = Color3.fromRGB(0, 224, 255),
		outlinePx = 2,
		outlineAlpha = 0.25,
		shadow = Color3.fromRGB(0, 224, 255), -- a cyan glow around panels and buttons
		shadowAlpha = 0.6,
		shadowPx = 0,
		shadowBlur = 14,
		tone = 0.18,
		lip = 0,
		corner = 6,
	} :: Tokens,
}

local current: Tokens = Theme.PRESETS.Cartoon

--- Picks the look: a preset name or your own token table (copy a preset and change it).
function Theme.use(preset: string | Tokens): Tokens
	if type(preset) == "string" then
		current = assert((Theme.PRESETS :: any)[preset], `Theme: no preset {preset}`)
	else
		current = preset
	end
	return current
end

function Theme.get(): Tokens
	return current
end

--- Dark or light text for a surface colour, whichever reads (outlined themes keep white).
function Theme.onColor(c: Color3, tokens: Tokens?): Color3
	local t = tokens or current
	if t.textOutline then
		return t.textOnColor
	end
	local function luminance(x: Color3): number
		return 0.299 * x.R + 0.587 * x.G + 0.114 * x.B
	end
	-- the theme's darker text colour (Clean: `text`; Neon: `textOnColor`, its panel text is light)
	local dark = if luminance(t.text) < luminance(t.textOnColor) then t.text else t.textOnColor
	return if luminance(c) > 0.62 then dark else Color3.new(1, 1, 1)
end

--- A darker version of `c` (lip, pressed states).
function Theme.shade(c: Color3, amount: number?): Color3
	local h, s, v = c:ToHSV()
	return Color3.fromHSV(h, math.min(1, s * 1.08), v * (1 - (amount or 0.22)))
end

-- Strokes, shadows and corners are px, and px don't shrink with the screen: a 3 px outline that suits
-- a monitor is a heavy border on a 44 px phone button. Every px token is multiplied by
-- `Theme.pxScale()` (1 from REFERENCE_HEIGHT px of screen height up, down to MIN_PX_SCALE on small
-- phones), and everything styled is re-scaled when the screen size changes.
Theme.REFERENCE_HEIGHT = 800
Theme.MIN_PX_SCALE = 0.5

function Theme.pxScale(): number
	local camera = workspace.CurrentCamera
	local h = if camera then camera.ViewportSize.Y else Theme.REFERENCE_HEIGHT
	return math.clamp(h / Theme.REFERENCE_HEIGHT, Theme.MIN_PX_SCALE, 1)
end

-- styling objects with a px size, kept by weak key; their base px sit in attributes
local scaled: { [Instance]: boolean } = setmetatable({}, { __mode = "k" }) :: any

local function applyPx(o: Instance, k: number): ()
	local base = (o:GetAttribute("ThemePx") or 0) :: number
	if o:IsA("UIStroke") then
		o.Thickness = if base > 0 then math.max(1, base * k) else 0
	elseif o:IsA("UICorner") then
		o.CornerRadius = UDim.new(0, base * k)
	elseif o.ClassName == "UIShadow" then
		local shadow = o :: any
		shadow.Offset = UDim2.fromOffset(0, base * k)
		shadow.BlurRadius = UDim.new(0, ((o:GetAttribute("ThemeBlur") or 0) :: number) * k)
	end
end

local watching = false
local function watchScreen(): ()
	if watching then
		return
	end
	watching = true
	local queued = false
	local function rescale(): ()
		if queued then
			return
		end
		queued = true
		task.defer(function()
			queued = false
			local k = Theme.pxScale()
			for o in scaled do
				if o.Parent then
					applyPx(o, k)
				end
			end
		end)
	end
	local connection: RBXScriptConnection? = nil
	local function hook(): ()
		if connection then
			connection:Disconnect()
		end
		local camera = workspace.CurrentCamera
		if camera then
			connection = camera:GetPropertyChangedSignal("ViewportSize"):Connect(rescale)
		end
		rescale()
	end
	workspace:GetPropertyChangedSignal("CurrentCamera"):Connect(hook)
	hook()
end

-- sets `o`'s px size (Thickness, CornerRadius or a shadow's Y offset + blur) from base px, scaled
local function px(o: Instance, base: number, blur: number?): ()
	o:SetAttribute("ThemePx", base)
	if blur then
		o:SetAttribute("ThemeBlur", blur)
	end
	scaled[o] = true
	watchScreen()
	applyPx(o, Theme.pxScale())
end

-- The child `name` of `target`, made from `class` the first time. nil when the class can't be made
-- (a client without UIShadow yet): the look loses that layer and nothing breaks.
local function styler(target: Instance, class: string, name: string): any
	local found = target:FindFirstChild(name)
	if found then
		return found
	end
	local ok, made = pcall((Instance.new :: any), class)
	if not ok then
		return nil
	end
	made.Name = name
	made.Parent = target
	return made
end

--- Gives `target` the theme's surface with Roblox's own styling objects, never extra Frames:
---   UICorner "ThemeCorner"   rounded corners
---   UIStroke "ThemeBorder"   the outline (ApplyStrokeMode Border)
---   UIGradient "ThemeTone"   a few % darker toward the bottom (tints the target's own text too)
---   UIShadow "ThemeLip"      Inset shadow pushed up from the bottom edge: the darker lip
---   UIShadow "ThemeShadow"   the drop shadow (hard for Cartoon, soft for Clean, a glow for Neon)
--- The target keeps its own background and text, so nothing covers its Text. Call again to recolour.
--- A UICorner of your own stays (a round button stays round); a border UIStroke of your own is
--- removed, since two outlines draw as one thick one.
function Theme.surface(target: GuiObject, fill: Color3?, tokens: Tokens?): ()
	local t = tokens or current
	local color = fill or t.panel
	target.BackgroundColor3 = color
	target.BackgroundTransparency = 0
	target.BorderSizePixel = 0

	local ownCorner = false
	for _, child in target:GetChildren() do
		if child:IsA("UIStroke") and child.Name ~= "ThemeBorder" and child.ApplyStrokeMode == Enum.ApplyStrokeMode.Border then
			child:Destroy()
		elseif child:IsA("UICorner") and child.Name ~= "ThemeCorner" then
			ownCorner = true
		end
	end
	if not ownCorner then
		local corner = styler(target, "UICorner", "ThemeCorner")
		px(corner, t.corner)
	end

	local border = styler(target, "UIStroke", "ThemeBorder")
	border.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	border.Color = t.outline
	px(border, t.outlinePx)
	border.Transparency = t.outlineAlpha
	border.Enabled = t.outlinePx > 0

	local tone = styler(target, "UIGradient", "ThemeTone")
	tone.Rotation = 90
	tone.Color = ColorSequence.new(Color3.new(1, 1, 1), Color3.new(1 - t.tone, 1 - t.tone, 1 - t.tone))
	tone.Enabled = t.tone > 0

	local lip = styler(target, "UIShadow", "ThemeLip")
	if lip then
		lip.Inset = true
		px(lip, -t.lip, 0)
		lip.Color = Theme.shade(color, 0.3)
		lip.Transparency = 0
		lip.Enabled = t.lip > 0
	end

	local drop = styler(target, "UIShadow", "ThemeShadow")
	if drop then
		-- below the outline, not under it: the stroke sits outside the target's box
		px(drop, if t.shadowPx > 0 then t.shadowPx + t.outlinePx else 0, t.shadowBlur)
		drop.Color = t.shadow
		drop.Transparency = t.shadowAlpha
		drop.Enabled = t.shadowPx > 0 or t.shadowBlur > 0
	end
end

--- Fades a themed surface and its text out (1) or back in (0): background, text, outline, shadows.
function Theme.fade(target: GuiObject, to: number, seconds: number?): Tween
	local TweenService = game:GetService("TweenService")
	local info = TweenInfo.new(seconds or 0.2)
	local last: Tween = TweenService:Create(target, info, { BackgroundTransparency = to })
	for _, d in target:GetDescendants() do
		if d:IsA("UIStroke") or d.ClassName == "UIShadow" then
			TweenService:Create(d, info, { Transparency = to } :: any):Play()
		elseif d:IsA("TextLabel") or d:IsA("TextButton") then
			TweenService:Create(d, info, { TextTransparency = to } :: any):Play()
		end
	end
	last:Play()
	return last
end

export type Role = "title" | "body" | "value" | "button" | "dim"

--- Font, colour and outline for a text by its role. "button" text sits on a coloured surface.
--- `on`: the surface colour behind a "button" text, so it picks dark or light text that reads.
function Theme.text(target: TextLabel | TextButton, role: Role?, on: Color3?, tokens: Tokens?): ()
	local label: TextLabel = target :: any -- the text properties are the same on both classes
	local t = tokens or current
	local r = role or "body"
	label.FontFace = t.font
	label.TextColor3 = if r == "button" then (if on then Theme.onColor(on, t) else t.textOnColor)
		elseif r == "dim" then t.muted
		else t.text
	local outline = label:FindFirstChild("ThemeOutline") :: UIStroke?
	local wants = t.textOutline ~= nil and (r == "button" or r == "title" or r == "value")
	if wants then
		if not outline then
			local made = Instance.new("UIStroke")
			made.Name = "ThemeOutline"
			made.Parent = label
			outline = made
		end
		local o = outline :: UIStroke
		o.ApplyStrokeMode = Enum.ApplyStrokeMode.Contextual
		o.Color = t.textOutline :: Color3
		px(o, if r == "title" then 2.5 else 2)
		if r ~= "button" then
			label.TextColor3 = Color3.new(1, 1, 1) -- outlined text reads best white
		end
	elseif outline then
		outline:Destroy()
	end
end

return Theme

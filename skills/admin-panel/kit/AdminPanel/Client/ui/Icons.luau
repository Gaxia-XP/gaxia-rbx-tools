--!strict
-- Icons (ModuleScript, client) — AdminPanel/ui
-- The pictures the Cards layout uses: one icon per command and the stud tile. Each entry is an
-- image id ("rbxassetid://123") or, while there is no image for it, an emoji shown as text, so the
-- kit works with no uploads at all. Give your own commands an icon by adding their name here.

local Icons = {}

--- A white seamless stud tile, tinted by what it sits on. "" = no texture (flat colour).
Icons.STUDS = ""

--- Command name (or page name, lower-case) -> an image id or an emoji.
Icons.MAP = {
	panel = "🔨",
	players = "👥",
	logs = "📜",
	settings = "⚙️",
	kick = "👢",
	ban = "⛔",
	unban = "🔓",
	warn = "⚠️",
	freeze = "🧊",
	unfreeze = "🔥",
	to = "🧭",
	bring = "🧲",
	spectate = "👀",
	respawn = "🔄",
	heal = "❤️",
	role = "👑",
	announce = "📢",
	countdown = "⏱️",
	poll = "📊",
	msg = "💬",
	give = "💰",
	set = "✏️",
	item = "🎁",
	data = "📋",
	resetdata = "🗑️",
	speed = "⚡",
	jump = "🦘",
	size = "📏",
	morph = "🎭",
	unmorph = "🙂",
	sound = "🔊",
	event = "🎉",
	stopevents = "🛑",
	-- events (the card players see while one runs)
	night = "🌙",
	lowgravity = "🪐",
	disco = "🪩",
} :: { [string]: string }

Icons.FALLBACK = "⭐"

local function isImage(value: string): boolean
	return string.sub(value, 1, 3) == "rbx" or string.sub(value, 1, 4) == "http"
end

--- Lays the stud tile over `target` (nothing when Icons.STUDS is empty).
function Icons.studs(target: Instance): ()
	if Icons.STUDS == "" then
		return
	end
	local tile = Instance.new("ImageLabel")
	tile.Name = "Studs"
	tile.Size = UDim2.fromScale(1, 1)
	tile.BackgroundTransparency = 1
	tile.Image = Icons.STUDS
	tile.ImageTransparency = 0.82
	tile.ScaleType = Enum.ScaleType.Tile
	tile.TileSize = UDim2.fromOffset(42, 42)
	tile.Parent = target
end

--- The icon for `key` in `parent`: an ImageLabel, or a TextLabel holding the emoji.
--- props may carry ImageTransparency / TextTransparency; each is applied to the class that has it.
function Icons.icon(parent: Instance, key: string, props: { [string]: any }): GuiObject
	local value = Icons.MAP[key] or Icons.FALLBACK
	local made: any
	if isImage(value) then
		made = Instance.new("ImageLabel")
		made.Image = value
		made.ScaleType = Enum.ScaleType.Fit
	else
		made = Instance.new("TextLabel")
		made.Text = value
		made.TextScaled = true
	end
	made.Name = "Icon"
	made.BackgroundTransparency = 1
	made.ZIndex = 2
	for name, setting in props do
		local isOther = (name == "ImageTransparency" and made:IsA("TextLabel")) or (name == "TextTransparency" and made:IsA("ImageLabel"))
		if not isOther then
			made[name] = setting
		end
	end
	made.Parent = parent
	return made
end

return Icons

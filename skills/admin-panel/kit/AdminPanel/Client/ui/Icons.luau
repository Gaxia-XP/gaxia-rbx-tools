--!strict
-- Icons (ModuleScript, client) — AdminPanel/ui
-- The pictures the Cards layout uses: one icon per command and the stud tile. Each entry is an
-- image id ("rbxassetid://123") or an emoji shown as text. The ids here are the kit's own toy icons;
-- give your own commands an icon by adding their name with an image id of yours, or an emoji.
-- If your game can't load the kit's images, swap them for your own uploads or for emoji.

local Icons = {}

--- A seamless tile of small faint studs (2 x 2 per tile), laid over every block. "" = no texture (flat colour).
Icons.STUDS = "rbxassetid://118039419791303"

--- Command name (or page name, lower-case) -> an image id or an emoji.
Icons.MAP = {
	-- the window: title bar and launcher, the green open button, the red close and back buttons
	panel = "rbxassetid://102803536804216",
	plus = "rbxassetid://94830410222443",
	close = "rbxassetid://100214573706745",
	back = "rbxassetid://95932363570121",
	-- pages and commands
	players = "rbxassetid://75931503833636",
	logs = "rbxassetid://93043325620175",
	settings = "rbxassetid://81573830727694",
	kick = "rbxassetid://128031377376851",
	ban = "rbxassetid://130924480436284",
	unban = "rbxassetid://92768061715278",
	warn = "rbxassetid://129080069622039",
	freeze = "rbxassetid://128544417956227",
	unfreeze = "rbxassetid://118447510134527",
	to = "rbxassetid://80472072580201",
	bring = "rbxassetid://125459001697523",
	spectate = "rbxassetid://113004268938285",
	respawn = "rbxassetid://79691793871816",
	heal = "rbxassetid://97498460380639",
	role = "rbxassetid://128797126144386",
	announce = "rbxassetid://118019223821699",
	countdown = "rbxassetid://121599977982775",
	poll = "rbxassetid://136871748918784",
	msg = "rbxassetid://136128891817740",
	give = "rbxassetid://119717159115169",
	set = "rbxassetid://79551024428095",
	item = "rbxassetid://91386078986683",
	data = "rbxassetid://79032589484524",
	resetdata = "rbxassetid://129128394399069",
	speed = "rbxassetid://82874634598525",
	jump = "rbxassetid://104421467220047",
	size = "rbxassetid://89155227094945",
	morph = "rbxassetid://114723694192172",
	unmorph = "rbxassetid://128866636494648",
	sound = "rbxassetid://106709721366108",
	event = "rbxassetid://80031253267095",
	stopevents = "rbxassetid://137414980913687",
	-- events (the card players see while one runs)
	night = "rbxassetid://109083446638410",
	lowgravity = "rbxassetid://123078179354251",
	disco = "rbxassetid://109847832683121",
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
	tile.ImageTransparency = 0 -- the tile's own alpha keeps it faint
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

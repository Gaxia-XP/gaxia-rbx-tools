--!strict
-- Hazard rules (Gaxia Crew's, spec 8.3): a part is a kill part by its name, a whole-name hazard folder above it,
-- the GaxiaHazard attribute, a CollectionService tag, or a child script that kills on touch.
local Hazards = {}

local NAME_WORDS = { "kill", "lava", "spike", "hazard", "laser" }

-- Folder names that make every part inside a hazard. Only whole names: a "LavaStage" also holds floors.
local FOLDER_NAMES: { [string]: boolean } = {}
for _, n in
	{
		"killbrick",
		"killbricks",
		"kill brick",
		"kill bricks",
		"killpart",
		"killparts",
		"kill part",
		"kill parts",
		"hazard",
		"hazards",
		"lava",
		"laser",
		"lasers",
		"spike",
		"spikes",
	}
do
	FOLDER_NAMES[n] = true
end

function Hazards.byName(name: string): boolean
	local lower = string.lower(name)
	for _, word in NAME_WORDS do
		if string.find(lower, word, 1, true) then
			return true
		end
	end
	return false
end

function Hazards.byFolder(name: string): boolean
	return FOLDER_NAMES[string.lower(name)] == true
end

-- `Health = 0` (not 0.5, not 05): some match whose next character is neither a digit nor a dot.
local function setsHealthZero(source: string): boolean
	local from = 1
	while true do
		local _, last = string.find(source, "Health%s*=%s*0", from)
		if not last then
			return false
		end
		local nextChar = string.sub(source, last + 1, last + 1)
		if not string.find(nextChar, "[%d%.]") then
			return true
		end
		from = last + 1
	end
end

-- A script that kills or damages on touch: a .Touched handler plus Health = 0, :TakeDamage( or :BreakJoints(.
function Hazards.scriptKills(source: string): boolean
	if not string.find(source, "%.Touched") then
		return false
	end
	return setsHealthZero(source)
		or string.find(source, ":TakeDamage%s*%(") ~= nil
		or string.find(source, ":BreakJoints%s*%(") ~= nil
end

-- What a pad does to the character on touch: a push, a speed or jump change, a teleport.
local PADS = {
	"Velocity%s*=[^=]",
	":ApplyImpulse%s*%(",
	"WalkSpeed%s*=[^=]",
	"JumpPower%s*=[^=]",
	"JumpHeight%s*=[^=]",
	"%.CFrame%s*=[^=]",
	":PivotTo%s*%(",
	":MoveTo%s*%(",
}
-- A part moved over and over: a loop or a frame event, and a CFrame, Position or pivot set.
local LOOPS = {
	"%f[%w]while%s",
	"%f[%w]repeat%s",
	"%f[%w]for%s",
	"Heartbeat",
	"RenderStepped",
	"Stepped",
	"Simulation",
}
local MOVES = {
	"%.CFrame%s*[%*%+%-]?=[^=]",
	"%.Position%s*[%+%-]?=[^=]",
	"%.Orientation%s*[%+%-]?=[^=]",
	":PivotTo%s*%(",
	"SetPrimaryPartCFrame",
}

local function any(source: string, patterns: { string }): boolean
	for _, p in patterns do
		if string.find(source, p) then
			return true
		end
	end
	return false
end

-- `CanCollide =` set to anything but true (not a `==` test): the part may stop being a floor.
local function dropsCollision(source: string): boolean
	local from = 1
	while true do
		local _, last = string.find(source, "CanCollide%s*=", from)
		if not last then
			return false
		end
		if not string.find(source, "^=", last + 1) and not string.find(source, "^%s*true", last + 1) then
			return true
		end
		from = last + 1
	end
end

-- What a part's script makes it that Edit mode can't judge (spec 8.3, 8.7), as the item's "<what> isn't
-- planned yet": a pad (on touch: a push, a speed or jump change, a teleport), a part that comes and goes
-- (CanCollide set off or toggled; destroyed or unanchored on touch), a part that moves (tweened, or moved in a
-- loop). `collides`: the part is CanCollide; one that isn't is no floor, so only its pad counts.
function Hazards.unjudgedKind(source: string, collides: boolean): string?
	local touched = string.find(source, "%.Touched") ~= nil
	if touched and any(source, PADS) then
		return "using pads"
	end
	if not collides then
		return nil
	end
	if
		dropsCollision(source)
		or (touched and (string.find(source, ":Destroy%s*%(") ~= nil or string.find(source, "Anchored%s*=%s*false") ~= nil))
	then
		return "timing vanishing parts"
	end
	if string.find(source, "TweenService") or (any(source, LOOPS) and any(source, MOVES)) then
		return "riding moving parts"
	end
	return nil
end

export type Facts = { name: string, folders: { string }, attribute: boolean, tags: { string }, scripts: { string } }

function Hazards.isHazard(f: Facts): boolean
	if f.attribute or Hazards.byName(f.name) then
		return true
	end
	for _, folder in f.folders do
		if Hazards.byFolder(folder) then
			return true
		end
	end
	for _, tag in f.tags do
		if Hazards.byName(tag) then
			return true
		end
	end
	for _, source in f.scripts do
		if Hazards.scriptKills(source) then
			return true
		end
	end
	return false
end

return Hazards

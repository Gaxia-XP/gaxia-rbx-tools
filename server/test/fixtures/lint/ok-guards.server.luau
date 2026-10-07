-- No issues: guards written as elseif and else exits, `not (a or b)`
-- allow-lists, typeof results kept in a local, if-expressions, boolean
-- coercions, the t library, ownership reads of the player's own data, and an
-- allow-listed key that goes through a string method.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local t = require(ReplicatedStorage.Packages.t)
local Remotes = ReplicatedStorage.Remotes
local Profiles: { [Player]: any } = {}
local EMOTES = { wave = true, dance = true }

-- an exit in an elseif
Remotes.Throw.OnServerEvent:Connect(function(player, power)
	if not player.Character then
		return
	elseif typeof(power) ~= "number" or power < 0 or power > 1 then
		return
	end
	player:SetAttribute("ThrowPower", power)
end)

-- an else that exits after a positive check
Remotes.Walk.OnServerEvent:Connect(function(player, level)
	if typeof(level) == "number" and level >= 1 and level <= 3 then
		print("walk mode", level)
	else
		return
	end
	player:SetAttribute("WalkMode", level)
end)

-- `not (a or b)` is an exact allow-list
Remotes.Mode.OnServerEvent:Connect(function(player, mode)
	if typeof(mode) ~= "string" then
		return
	end
	if not (mode == "Easy" or mode == "Hard") then
		return
	end
	local data = Profiles[player]
	if not data then
		return
	end
	data.Modes[mode] = true
end)

-- typeof kept in a local; an if-expression; truthiness
Remotes.Profile.OnServerEvent:Connect(function(player, bio, name, sprinting)
	local isText = typeof(bio) == "string"
	if not isText or #bio > 120 then
		return
	end
	local clean = if typeof(name) == "string" then name else ""
	local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
	if not humanoid then
		return
	end
	humanoid.WalkSpeed = sprinting and 24 or 16
	player:SetAttribute("Bio", bio)
	player:SetAttribute("Nickname", clean)
end)

-- boolean and string coercions are no numbers
Remotes.SetPref.OnServerEvent:Connect(function(player, enabled, theme)
	player:SetAttribute("AutoSell", enabled == true)
	player:SetAttribute("Music", not not enabled)
	player:SetAttribute("Theme", if theme == "Dark" then "Dark" else "Light")
end)

-- the t library
Remotes.Title.OnServerEvent:Connect(function(player, title)
	assert(t.string(title))
	assert(#title <= 20)
	player:SetAttribute("Title", title)
end)

-- the player owns the pet: a read of their own data with a nil exit
Remotes.Equip.OnServerEvent:Connect(function(player, petId)
	if typeof(petId) ~= "string" then
		return
	end
	local data = Profiles[player]
	if not data then
		return
	end
	local pet = data.Pets[petId]
	if not pet then
		return
	end
	data.EquippedPet = petId
end)

-- the player owns the trail
Remotes.Trail.OnServerEvent:Connect(function(player, trailName)
	if typeof(trailName) ~= "string" then
		return
	end
	local owned = player:FindFirstChild("OwnedTrails")
	if not owned or not owned:FindFirstChild(trailName) then
		return
	end
	player:SetAttribute("Trail", trailName)
end)

-- an allow-listed key used with a string method
Remotes.Emote.OnServerEvent:Connect(function(player, emote)
	if typeof(emote) ~= "string" or not EMOTES[emote:lower()] then
		return
	end
	player:SetAttribute("Emote", emote:lower())
end)

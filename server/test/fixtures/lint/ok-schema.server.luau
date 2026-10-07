-- No issues: a table-schema validator is called first.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local SaveOutfit = ReplicatedStorage.Remotes.SaveOutfit

local OUTFIT_SCHEMA = { name = "string", slot = "number" }

local function validateOutfit(payload: unknown): boolean
	if typeof(payload) ~= "table" then
		return false
	end
	for key, kind in OUTFIT_SCHEMA do
		if typeof((payload :: any)[key]) ~= kind then
			return false
		end
	end
	return true
end

SaveOutfit.OnServerEvent:Connect(function(player, payload)
	if not validateOutfit(payload) then
		return
	end
	local slot = math.clamp(math.floor(payload.slot), 1, 5)
	player:SetAttribute("OutfitSlot", slot)
	player:SetAttribute("OutfitName", string.sub(payload.name, 1, 20))
end)

local DataStoreService = game:GetService("DataStoreService")
local store = DataStoreService:GetDataStore("PlayerData")
local function load(userId: number)
	local ok, data = pcall(function()
		return store:GetAsync("Player_" .. userId)
	end)
	return if ok then data else nil
end
local function save(userId: number, data)
	pcall(function()
		store:SetAsync("Player_" .. userId, data)
	end)
end
return { load = load, save = save }

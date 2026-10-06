-- computed keys on plain tables are never a property write
local cache = {}
local function remember(userId: number, data: any)
	cache["Player_" .. userId] = data
	cache[userId] = data
end
local config = { HttpEnabled = true, ["Sandboxed"] = false }
remember(1, config)

--!strict
-- Adapter (ModuleScript, server) — AdminPanel
-- The bridge between the data commands (give, set, item, data, resetdata) and YOUR game's data.
-- The default below reads and writes `leaderstats` and hands out Tools from
-- ServerStorage.<Settings.ToolsFolder>. A game with its own save system replaces the functions it
-- needs with Api.setAdapter({ ... }) (see README), so admin changes go through that system.

local Players = game:GetService("Players")
local ServerStorage = game:GetService("ServerStorage")

local Settings = require(script.Parent.Settings)

export type Adapter = {
	--- Currency / stat names the data commands offer.
	currencies: () -> { string },
	--- The player's amount, or nil when the game has no such currency for them.
	get: (player: Player, currency: string) -> number?,
	--- Sets the amount. Returns false when it can't.
	set: (player: Player, currency: string, value: number) -> boolean,
	--- Item names the `item` command offers.
	items: () -> { string },
	--- Gives one item. Returns false when it can't.
	giveItem: (player: Player, item: string) -> boolean,
	--- What the `data` command shows about a player.
	view: (player: Player) -> { [string]: string | number },
	--- Wipes the player's progress. Returns false when it can't.
	reset: (player: Player) -> boolean,
}

local function stat(player: Player, name: string): (IntValue | NumberValue)?
	local leaderstats = player:FindFirstChild("leaderstats")
	local value = if leaderstats then leaderstats:FindFirstChild(name) else nil
	if value and value:IsA("IntValue") then
		return value
	elseif value and value:IsA("NumberValue") then
		return value
	end
	return nil
end

-- IntValue and NumberValue share no typed base with a Value, so each is written in its own branch
local function write(value: IntValue | NumberValue, amount: number): ()
	if value:IsA("IntValue") then
		value.Value = math.floor(amount)
	elseif value:IsA("NumberValue") then
		value.Value = amount
	end
end

local function children(parent: Instance?): { Instance }
	return if parent then parent:GetChildren() else {}
end

local function tools(): Instance?
	return ServerStorage:FindFirstChild(Settings.ToolsFolder)
end

local Adapter: Adapter = {
	currencies = function(): { string }
		local seen: { [string]: boolean } = {}
		local names: { string } = {}
		for _, player in Players:GetPlayers() do
			local leaderstats = player:FindFirstChild("leaderstats")
			for _, value in children(leaderstats) do
				if (value:IsA("IntValue") or value:IsA("NumberValue")) and not seen[value.Name] then
					seen[value.Name] = true
					table.insert(names, value.Name)
				end
			end
		end
		return names
	end,
	get = function(player: Player, currency: string): number?
		local value = stat(player, currency)
		return if value then value.Value else nil
	end,
	set = function(player: Player, currency: string, amount: number): boolean
		local value = stat(player, currency)
		if not value then
			return false
		end
		write(value, amount)
		return true
	end,
	items = function(): { string }
		local names: { string } = {}
		local folder = tools()
		for _, tool in children(folder) do
			if tool:IsA("Tool") then
				table.insert(names, tool.Name)
			end
		end
		return names
	end,
	giveItem = function(player: Player, item: string): boolean
		local folder = tools()
		local tool = if folder then folder:FindFirstChild(item) else nil
		local backpack = player:FindFirstChildOfClass("Backpack")
		if not tool or not tool:IsA("Tool") or not backpack then
			return false
		end
		tool:Clone().Parent = backpack
		return true
	end,
	view = function(player: Player): { [string]: string | number }
		local out: { [string]: string | number } = {}
		local leaderstats = player:FindFirstChild("leaderstats")
		for _, value in children(leaderstats) do
			if value:IsA("ValueBase") then
				out[value.Name] = tostring((value :: any).Value)
			end
		end
		return out
	end,
	reset = function(player: Player): boolean
		local leaderstats = player:FindFirstChild("leaderstats")
		if not leaderstats then
			return false
		end
		for _, value in leaderstats:GetChildren() do
			if value:IsA("IntValue") or value:IsA("NumberValue") then
				write(value, 0)
			end
		end
		return true
	end,
}

return Adapter

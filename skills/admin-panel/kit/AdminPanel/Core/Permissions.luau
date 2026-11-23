--!strict
-- Permissions (ModuleScript, server) — AdminPanel
-- Who is staff and what each role may run. Roles come from Settings.Roles; a role given in game is
-- saved per user in a DataStore and wins over the Settings rules.
-- Cost: load() yields once per player (group rank + one GetAsync); everything else reads a cache.

local DataStoreService = game:GetService("DataStoreService")
local GroupService = game:GetService("GroupService")
local RunService = game:GetService("RunService")

local Settings = require(script.Parent.Parent.Settings)

export type Members = { creator: boolean?, studio: boolean?, users: { number }?, group: { id: number, minRank: number }? }
export type Role = { name: string, rank: number, color: Color3, permissions: { string }, members: Members? }

local Permissions = {}

local ROLES: { Role } = Settings.Roles
local NONE = "none"

local byName: { [string]: Role } = {}
for _, role in ROLES do
	byName[string.lower(role.name)] = role
end

local cache: { [Player]: Role } = {} -- staff only; a normal player has no entry
local listeners: { (Player) -> () } = {}
local store: DataStore? = nil
local storeTried = false

local function getStore(): DataStore?
	if not storeTried then
		storeTried = true
		local ok, result = pcall(function()
			return DataStoreService:GetDataStore(Settings.RolesDataStore)
		end)
		if ok then
			store = result
		else
			warn(`[AdminPanel] roles are not saved in this session: {result}`)
		end
	end
	return store
end

-- The player's highest rank (0-255) in a group; 0 when not a member or when Roblox can't say.
local function rankInGroup(player: Player, groupId: number): number
	local ok, result = pcall(function()
		return GroupService:GetRolesInGroupAsync(player.UserId, groupId)
	end)
	if not ok then
		-- an engine without GetRolesInGroupAsync: the older call it replaces
		local fine, rank = pcall(function(): number
			return (player :: any):GetRankInGroupAsync(groupId)
		end)
		return if fine and type(rank) == "number" then rank else 0
	end
	local best = 0
	local roles = if type(result) == "table" then result.Roles else nil
	if type(roles) == "table" then
		for _, role in roles do
			if type(role) == "table" and type(role.Rank) == "number" then
				best = math.max(best, role.Rank)
			end
		end
	end
	return best
end

local function matches(role: Role, player: Player): boolean
	local members = role.members
	if not members then
		return false
	end
	if members.studio and Settings.StudioIsOwner and RunService:IsStudio() then
		return true
	end
	if members.creator then
		if game.CreatorType == Enum.CreatorType.User then
			if player.UserId == game.CreatorId then
				return true
			end
		elseif rankInGroup(player, game.CreatorId) == 255 then
			return true
		end
	end
	if members.users and table.find(members.users, player.UserId) then
		return true
	end
	local group = members.group
	return group ~= nil and group.id > 0 and rankInGroup(player, group.id) >= group.minRank
end

--- Works out `player`'s role and caches it. Yields. Call once when the player joins.
function Permissions.load(player: Player): ()
	local best: Role? = nil
	for _, role in ROLES do
		if (not best or role.rank > best.rank) and matches(role, player) then
			best = role
		end
	end
	local data = getStore()
	if data then
		local ok, saved = pcall(function()
			return data:GetAsync(`u_{player.UserId}`)
		end)
		if ok and type(saved) == "string" then
			local given = byName[string.lower(saved)]
			-- a saved role never lowers a role the Settings rules give (the creator stays Owner)
			if given and (not best or given.rank > best.rank) then
				best = given
			end
		end
	end
	if player.Parent then
		cache[player] = best :: Role -- nil clears it
	end
end

--- Forgets a player who left.
function Permissions.forget(player: Player): ()
	cache[player] = nil :: any
end

--- The player's role, or nil for a normal player (and for one still loading).
function Permissions.roleOf(player: Player): Role?
	return cache[player]
end

--- The player's rank; 0 for a normal player.
function Permissions.rankOf(player: Player): number
	local role = cache[player]
	return if role then role.rank else 0
end

--- True when the player's role allows `permission` ("category.command").
function Permissions.can(player: Player, permission: string): boolean
	local role = cache[player]
	if not role then
		return false
	end
	local category = string.match(permission, "^([^.]+)%.")
	local allowed = false
	for _, rule in role.permissions do
		if rule == `-{permission}` or (category and rule == `-{category}.*`) then
			return false
		end
		if rule == "*" or rule == permission or (category and rule == `{category}.*`) then
			allowed = true
		end
	end
	return allowed
end

--- Role names for pickers, highest first, then "none".
function Permissions.roleNames(): { string }
	local sorted = table.clone(ROLES)
	table.sort(sorted, function(a: Role, b: Role): boolean
		return a.rank > b.rank
	end)
	local names = table.create(#sorted + 1)
	for _, role in sorted do
		table.insert(names, role.name)
	end
	table.insert(names, NONE)
	return names
end

--- The rank of a role by name (case-insensitive); nil when there is no such role. "none" is 0.
function Permissions.rankOfRole(name: string): number?
	if string.lower(name) == NONE then
		return 0
	end
	local role = byName[string.lower(name)]
	return if role then role.rank else nil
end

--- Gives `player` the role `name` ("none" removes it) and saves it. Yields.
--- Returns whether it was saved; the role applies to this session either way.
function Permissions.assign(player: Player, name: string): boolean
	local role = byName[string.lower(name)]
	-- the Settings rules still count: a given role never lowers the creator or a listed user
	local best: Role? = role
	for _, candidate in ROLES do
		if (not best or candidate.rank > best.rank) and matches(candidate, player) then
			best = candidate
		end
	end
	cache[player] = best :: Role -- nil clears it
	local saved = false
	local data = getStore()
	if data then
		saved = pcall(function()
			if role then
				data:SetAsync(`u_{player.UserId}`, role.name)
			else
				data:RemoveAsync(`u_{player.UserId}`)
			end
		end)
	end
	for _, listener in listeners do
		task.spawn(listener, player)
	end
	return saved
end

--- Calls `listener(player)` after a role changes in game.
function Permissions.onChanged(listener: (Player) -> ()): ()
	table.insert(listeners, listener)
end

return Permissions

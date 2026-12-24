--!strict
-- Permissions (ModuleScript, server) — AdminPanel
-- Who is staff and what each role may run. Roles come from Settings.Roles; a role given in game is
-- saved per user in a DataStore and wins over the Settings rules.
-- Cost: load() yields once per player (group rank + one GetAsync), and rankOfUser() does the same for
-- someone who is not here; everything else reads a cache.

local DataStoreService = game:GetService("DataStoreService")
local GroupService = game:GetService("GroupService")
local Players = game:GetService("Players")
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
local loaded: { [Player]: boolean } = {} -- set once load() has finished; true = every lookup answered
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

-- The user's highest rank (0-255) in a group, 0 when not a member; nil when Roblox can't say.
local function rankInGroup(userId: number, groupId: number): number?
	local ok, result = pcall(function(): any
		return GroupService:GetRolesInGroupAsync(userId, groupId)
	end)
	-- a member without a listed role holds a private one: the other call knows its rank
	if ok and type(result) == "table" and type(result.Roles) == "table" and (result.IsMember ~= true or #result.Roles > 0) then
		local best = 0
		for _, role in result.Roles do
			if type(role) == "table" and type(role.Rank) == "number" then
				best = math.max(best, role.Rank)
			end
		end
		return best
	end
	-- also for an engine without GetRolesInGroupAsync: the user's groups list the rank too
	local fine, groups = pcall(function(): any
		return GroupService:GetGroupsAsync(userId)
	end)
	if not fine or type(groups) ~= "table" then
		return nil
	end
	for _, group in groups do
		if type(group) == "table" and group.Id == groupId then
			return if type(group.Rank) == "number" then group.Rank else nil
		end
	end
	return 0
end

-- Whether a `members` rule of `role` covers the user; nil when a group lookup failed.
-- `present`: they are on this server (the Studio rule is only about people in the test).
local function matches(role: Role, userId: number, present: boolean): boolean?
	local members = role.members
	if not members then
		return false
	end
	if present and members.studio and Settings.StudioIsOwner and RunService:IsStudio() then
		return true
	end
	if members.users and table.find(members.users, userId) then
		return true
	end
	local sure = true
	if members.creator then
		if game.CreatorType == Enum.CreatorType.User then
			if userId == game.CreatorId then
				return true
			end
		else
			local rank = rankInGroup(userId, game.CreatorId)
			if rank == 255 then
				return true
			end
			sure = rank ~= nil
		end
	end
	local group = members.group
	if group and group.id > 0 then
		local rank = rankInGroup(userId, group.id)
		if rank and rank >= group.minRank then
			return true
		end
		sure = sure and rank ~= nil
	end
	return if sure then false else nil
end

-- The highest role the Settings rules give, and whether every rule that could give more was answered.
local function roleByRules(userId: number, present: boolean): (Role?, boolean)
	local best: Role? = nil
	local sure = true
	for _, role in ROLES do
		if not best or role.rank > best.rank then
			local covered = matches(role, userId, present)
			if covered then
				best = role
			elseif covered == nil then
				sure = false
			end
		end
	end
	return best, sure
end

-- The role given in game, and whether the DataStore answered. A place without DataStores has none.
local function savedRole(userId: number): (Role?, boolean)
	local data = getStore()
	if not data then
		return nil, true
	end
	local ok, saved = pcall(function(): any
		return data:GetAsync(`u_{userId}`)
	end)
	if not ok then
		return nil, false
	end
	return if type(saved) == "string" then byName[string.lower(saved)] else nil, true
end

--- Works out `player`'s role and caches it. Yields. Call once when the player joins.
function Permissions.load(player: Player): ()
	local best, sure = roleByRules(player.UserId, true)
	local given, read = savedRole(player.UserId)
	-- a saved role never lowers a role the Settings rules give (the creator stays Owner)
	if given and (not best or given.rank > best.rank) then
		best = given
	end
	if player.Parent then
		cache[player] = best :: Role -- nil clears it
		loaded[player] = sure and read
	end
end

--- Forgets a player who left.
function Permissions.forget(player: Player): ()
	cache[player] = nil :: any
	loaded[player] = nil :: any
end

--- False until the player's role was looked up.
function Permissions.isLoaded(player: Player): boolean
	return loaded[player] ~= nil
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

--- The rank of any user, also one who is not on this server; 0 for a normal user. Yields.
--- nil when a group or the saved roles couldn't be read: refuse then, don't guess.
function Permissions.rankOfUser(userId: number): number?
	local player = Players:GetPlayerByUserId(userId)
	if player and loaded[player] then
		return Permissions.rankOf(player)
	end
	local byRules, sure = roleByRules(userId, player ~= nil)
	local given, read = savedRole(userId)
	if not sure or not read then
		return nil
	end
	return math.max(if byRules then byRules.rank else 0, if given then given.rank else 0)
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
	local best: Role? = roleByRules(player.UserId, true)
	if role and (not best or role.rank > best.rank) then
		best = role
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

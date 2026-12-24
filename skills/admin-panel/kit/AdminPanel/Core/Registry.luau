--!strict
-- Registry (ModuleScript, server) — AdminPanel
-- Every command lives here. execute() is the one door a request goes through: permission, argument
-- parsing (the client is never trusted), rank guard, run, log.

local Players = game:GetService("Players")

local Root = script.Parent.Parent
local Args = require(Root.Client.Shared.Args)
local Host = require(script.Parent.Host)
local Logs = require(script.Parent.Logs)
local Permissions = require(script.Parent.Permissions)

export type Context = { actor: Player, host: typeof(Host) }
export type ArgSpec = Args.ArgSpec

--- A `user` argument: someone who may be offline.
export type User = { userId: number, name: string }

export type Command = {
	name: string,
	category: string, -- "moderation" | "comms" | "data" | "fun" or your own
	desc: string,
	args: { Args.ArgSpec }?,
	permission: string?, -- default "<category>.<name>"
	guarded: boolean?, -- default true: can't target someone with the same or a higher role
	--- Gets one value per argument (Player, { Player }, User, number, string; nil when left out).
	--- Returns the message shown to the staff member; error("text", 0) reports a failure.
	run: (ctx: Context, ...any) -> string?,
}

--- What clients receive about a command.
export type Public = { name: string, category: string, desc: string, args: { Args.ArgSpec }, usage: string }

local MAX_TOKEN = 300

local Registry = {}

local commands: { [string]: Command } = {}
local order: { Command } = {}
local choiceLists: { [string]: () -> { string } } = {}

--- Adds a command (or replaces the one with the same name).
function Registry.register(def: Command): ()
	assert(type(def.name) == "string" and string.match(def.name, "^%l[%l%d]*$"), "command name: lower-case letters and digits")
	assert(type(def.run) == "function", `command {def.name}: run must be a function`)
	def.args = def.args or {}
	def.permission = def.permission or `{def.category}.{def.name}`
	local old = commands[def.name]
	local index = if old then table.find(order, old) else nil
	if index then
		order[index] = def
	else
		table.insert(order, def)
	end
	commands[def.name] = def
end

--- Registers a live list for `choice` arguments whose `choices` is the string `key`.
function Registry.choices(key: string, provider: () -> { string }): ()
	choiceLists[key] = provider
end

--- Every live list, resolved now.
function Registry.choiceValues(): { [string]: { string } }
	local out: { [string]: { string } } = {}
	for key, provider in choiceLists do
		local ok, list = pcall(provider)
		out[key] = if ok and type(list) == "table" then list else {}
	end
	return out
end

--- The commands `player` may run, in registration order.
function Registry.visibleTo(player: Player): { Public }
	local out: { Public } = {}
	for _, def in order do
		if Permissions.can(player, def.permission :: string) then
			local specs = def.args :: { Args.ArgSpec }
			table.insert(out, { name = def.name, category = def.category, desc = def.desc, args = specs, usage = Args.usage(def.name, specs) })
		end
	end
	return out
end

-- ── Argument parsing ────────────────────────────────────────────

-- Why `actor` may not touch `target`; nil when they may.
local function protected(target: Player, actor: Player): string?
	if target == actor then
		return nil
	elseif not Permissions.isLoaded(target) then
		return `{target.Name} is still joining. Try again`
	elseif Permissions.rankOf(target) >= Permissions.rankOf(actor) then
		return `{target.Name} has the same or a higher role`
	end
	return nil
end

-- The players a typed name can mean. A whole username means one player (second result true); else a
-- whole display name, else the start of either.
local function matchPlayers(actor: Player, token: string): ({ Player }, boolean)
	local query = string.lower(token)
	if query == "me" then
		return { actor }, true
	end
	local displayed: { Player }, started: { Player } = {}, {}
	for _, player in Players:GetPlayers() do
		local name, display = string.lower(player.Name), string.lower(player.DisplayName)
		if name == query then
			return { player }, true
		elseif display == query then
			table.insert(displayed, player)
		elseif string.sub(name, 1, #query) == query or string.sub(display, 1, #query) == query then
			table.insert(started, player)
		end
	end
	return if #displayed > 0 then displayed else started, false
end

local function findPlayer(actor: Player, token: string): (Player?, string)
	local found = matchPlayers(actor, token)
	if #found == 1 then
		return found[1], ""
	end
	return nil, if #found == 0 then `No player called "{token}"` else `"{token}" matches {#found} players`
end

-- A user, who may be offline: a whole username or a user id. Part of a name is refused, because the
-- same text can be someone else's whole username, and a ban follows it to every server.
local function findUser(actor: Player, token: string): (User?, string)
	local found, whole = matchPlayers(actor, token)
	if whole then
		return { userId = found[1].UserId, name = found[1].Name }, ""
	end
	if string.match(token, "^%d+$") then
		local id = tonumber(token) :: number
		if id < 1 or id > 2 ^ 53 then
			return nil, `No user with the id {token}`
		end
		return { userId = id, name = token }, ""
	end
	if #found > 0 then
		return nil, `"{token}" is not a whole username. Did you mean {found[1].Name}? Type the whole name, or a user id`
	end
	local ok, id = pcall(function(): number
		return Players:GetUserIdFromNameAsync(token)
	end)
	if not ok then
		return nil, `No user called "{token}"`
	end
	return { userId = id, name = token }, ""
end

local function parse(actor: Player, def: Command, spec: Args.ArgSpec, token: string): (any, string?)
	local guarded = def.guarded ~= false
	local kind = spec.type
	if kind == "player" then
		local target, problem = findPlayer(actor, token)
		if not target then
			return nil, problem
		end
		local why = if guarded then protected(target, actor) else nil
		if why then
			return nil, why
		end
		return target, nil
	elseif kind == "players" then
		local query = string.lower(token)
		if query == "all" or query == "others" then
			local list: { Player } = {}
			for _, player in Players:GetPlayers() do
				if (query == "all" or player ~= actor) and not (guarded and protected(player, actor)) then
					table.insert(list, player)
				end
			end
			if #list == 0 then
				return nil, "Nobody to target"
			end
			return list, nil
		end
		local target, problem = findPlayer(actor, token)
		if not target then
			return nil, problem
		end
		local why = if guarded then protected(target, actor) else nil
		if why then
			return nil, why
		end
		return { target }, nil
	elseif kind == "user" then
		local user, problem = findUser(actor, token)
		if not user then
			return nil, problem
		end
		if guarded and spec.target ~= false then
			local isCreator = game.CreatorType == Enum.CreatorType.User and user.userId == game.CreatorId
			-- they may be offline, so their role is looked up, not read from this server's list
			local rank = if user.userId == actor.UserId then 0 else Permissions.rankOfUser(user.userId)
			if isCreator or (rank and rank >= Permissions.rankOf(actor)) then
				return nil, `{user.name} has the same or a higher role`
			end
			if not rank then
				return nil, `Couldn't check {user.name}'s staff role, so nothing was done. Try again`
			end
		end
		return user, nil
	elseif kind == "number" then
		local value = tonumber(token)
		if not value or value ~= value or math.abs(value) == math.huge then
			return nil, `<{spec.name}> must be a number`
		end
		if (spec.min and value < spec.min) or (spec.max and value > spec.max) then
			return nil, `<{spec.name}> must be {spec.min or "-"} to {spec.max or "-"}`
		end
		return value, nil
	elseif kind == "choice" then
		local values: { string } = spec.choices or {}
		local provider = if spec.list then choiceLists[spec.list] else nil
		if provider then
			local ok, result = pcall(provider)
			values = if ok and type(result) == "table" then result else {}
		end
		local query = string.lower(token)
		local prefix: string? = nil
		local count = 0
		for _, value in values do
			local lower = string.lower(value)
			if lower == query then
				return value, nil
			end
			if string.sub(lower, 1, #query) == query then
				prefix = value
				count += 1
			end
		end
		if count == 1 then
			return prefix, nil
		end
		if #values == 0 then
			return nil, `Nothing to pick for <{spec.name}> in this game yet`
		end
		return nil, `<{spec.name}> must be one of: {table.concat(values, ", ", 1, math.min(#values, 12))}`
	end
	return string.sub(token, 1, spec.max or 200), nil
end

-- ── Execution ──────────────────────────────────────────────────

--- Runs the command `name` for `actor` with text `tokens`, one per argument. `name` and `tokens`
--- are untrusted. Yields when the command does. Returns success and the message for the actor.
function Registry.execute(actor: Player, name: unknown, tokens: unknown): (boolean, string)
	if type(name) ~= "string" or #name > 32 or type(tokens) ~= "table" then
		return false, "Bad request"
	end
	local def = commands[string.lower(name)]
	if not def then
		return false, `No command called "{name}"`
	end
	if not Permissions.can(actor, def.permission :: string) then
		return false, `Your role can't use {def.name}`
	end

	local specs = def.args :: { Args.ArgSpec }
	local values = table.create(#specs)
	local shown = table.create(#specs)
	for index, spec in specs do
		local token = (tokens :: { [number]: unknown })[index]
		if type(token) == "string" and token ~= "" and #token <= MAX_TOKEN then
			local value, problem = parse(actor, def, spec, token)
			if problem then
				return false, problem
			end
			values[index] = value
			table.insert(shown, token)
		elseif not spec.optional then
			return false, `Missing <{spec.name}>. Usage: {Args.usage(def.name, specs)}`
		end
	end

	local context: Context = { actor = actor, host = Host }
	local ok, result = pcall(def.run, context, table.unpack(values, 1, #specs))
	local message = if ok then (if type(result) == "string" then result else "Done") else tostring(result)
	Logs.add({
		time = os.time(),
		actor = actor.Name,
		actorId = actor.UserId,
		command = def.name,
		args = string.sub(table.concat(shown, " "), 1, 120),
		ok = ok,
		message = string.sub(message, 1, 200),
	})
	return ok, message
end

return Registry

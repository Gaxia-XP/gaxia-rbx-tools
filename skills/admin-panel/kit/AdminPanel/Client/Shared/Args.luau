--!strict
-- Args (ModuleScript, shared) — AdminPanel
-- Command arguments as text: splitting a typed line into tokens, finding the argument under the
-- cursor and suggesting values for it. The server turns tokens into real values (Core/Registry).

export type ArgSpec = {
	name: string,
	type: string, -- "player" | "players" | "user" | "number" | "choice" | "text"
	optional: boolean?,
	min: number?, -- number: lowest value
	max: number?, -- number: highest value; text: most characters
	presets: { number }?, -- number: shortcuts a picker shows
	choices: { string }?, -- choice: the values, written here
	target: boolean?, -- user: false = the command does nothing to them (whose look to copy), so any role may be named
	list: string?, -- choice: or the key of a live list ("role", "currency"...; Api.registerChoices)
}

export type PlayerInfo = {
	userId: number,
	name: string,
	displayName: string,
	role: string?,
	roleColor: Color3?,
}

export type Suggestion = {
	value: string, -- the token to insert
	desc: string?,
	userId: number?, -- player suggestions: for the avatar
	tag: string?,
	tagColor: Color3?,
}

local Args = {}

--- Index of the trailing free-text argument (it swallows the rest of the line), if any.
function Args.greedyIndex(specs: { ArgSpec }): number?
	local last = specs[#specs]
	return if last and last.type == "text" then #specs else nil
end

--- Splits `text` on spaces. From token number `greedyAt` on, the rest of the line is one token.
function Args.tokenize(text: string, greedyAt: number?): { string }
	local tokens: { string } = {}
	local pos = 1
	while true do
		local first, last = string.find(text, "%S+", pos)
		if not first or not last then
			break
		end
		if greedyAt and #tokens + 1 >= greedyAt then
			table.insert(tokens, (string.gsub(string.sub(text, first), "%s+$", "")))
			break
		end
		table.insert(tokens, string.sub(text, first, last))
		pos = last + 1
	end
	return tokens
end

--- The argument being typed at the end of `rest` (the line after the command name) and its text so far.
function Args.cursor(specs: { ArgSpec }, rest: string): (number, string)
	local greedy = Args.greedyIndex(specs)
	local tokens = Args.tokenize(rest, greedy)
	if greedy and #tokens >= greedy then
		return greedy, tokens[greedy]
	end
	if rest == "" or string.match(rest, "%s$") then
		return #tokens + 1, ""
	end
	return math.max(#tokens, 1), tokens[#tokens] or ""
end

--- "kick <player> [reason]"
function Args.usage(name: string, specs: { ArgSpec }): string
	local parts = { name }
	for _, spec in specs do
		table.insert(parts, if spec.optional then `[{spec.name}]` else `<{spec.name}>`)
	end
	return table.concat(parts, " ")
end

local function starts(text: string, query: string): boolean
	return string.sub(string.lower(text), 1, #query) == query
end

--- Values for `spec` that match `partial`, best first. `choices` holds the live lists by key.
function Args.suggest(spec: ArgSpec, partial: string, players: { PlayerInfo }, choices: { [string]: { string } }): { Suggestion }
	local query = string.lower(partial)
	local out: { Suggestion } = {}
	if spec.type == "player" or spec.type == "players" or spec.type == "user" then
		for _, info in players do
			if starts(info.name, query) or starts(info.displayName, query) then
				table.insert(out, { value = info.name, userId = info.userId, tag = info.role or "Player", tagColor = info.roleColor })
			end
		end
		local words: { string } = if spec.type == "players" then { "me", "all", "others" } elseif spec.type == "player" then { "me" } else {}
		for _, word in words do
			if starts(word, query) then
				table.insert(out, { value = word, desc = if word == "me" then "yourself" elseif word == "all" then "everyone" else "everyone else" })
			end
		end
	elseif spec.type == "choice" then
		local values: { string } = if spec.list then (choices[spec.list] or {}) else (spec.choices or {})
		for _, value in values do
			if starts(value, query) then
				table.insert(out, { value = value, desc = spec.name })
			end
		end
	elseif spec.type == "number" then
		local presets: { number } = spec.presets or {}
		for _, value in presets do
			if starts(tostring(value), query) then
				table.insert(out, { value = tostring(value), desc = spec.name })
			end
		end
	end
	return out
end

return Args

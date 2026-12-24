--!strict
-- Data (ModuleScript, server) — AdminPanel built-in commands
-- give, set, item, data, resetdata. They only talk to the Adapter, so they work with any save
-- system: replace the Adapter's functions with Api.setAdapter and these commands follow.

local Root = script.Parent.Parent
local Api = require(Root.Api)
local Settings = require(Root.Settings)

type Context = Api.Context

local MAX = Settings.Limits.MaxAmount

Api.registerChoices("currency", function(): { string }
	return Api.adapter().currencies()
end)
Api.registerChoices("item", function(): { string }
	return Api.adapter().items()
end)

Api.registerCommand({
	name = "give",
	category = "data",
	desc = "Add to a player's currency (negative takes)",
	args = {
		{ name = "player", type = "player" },
		{ name = "currency", type = "choice", list = "currency" },
		{ name = "amount", type = "number", min = -MAX, max = MAX, presets = { 100, 1000, 10000 } },
	},
	guarded = false,
	run = function(_ctx: Context, target: Player, currency: string, amount: number): string?
		local adapter = Api.adapter()
		local before = adapter.get(target, currency)
		if not before then
			error(`{target.Name} has no {currency}`, 0)
		end
		local after = math.clamp(before + math.floor(amount), -MAX, MAX)
		if not adapter.set(target, currency, after) then
			error(`Could not change {currency}`, 0)
		end
		return `{target.Name}: {currency} {before} -> {after}`
	end,
})

Api.registerCommand({
	name = "set",
	category = "data",
	desc = "Set a player's currency to a value",
	args = {
		{ name = "player", type = "player" },
		{ name = "currency", type = "choice", list = "currency" },
		{ name = "value", type = "number", min = -MAX, max = MAX, presets = { 0, 100, 1000 } },
	},
	guarded = false,
	run = function(_ctx: Context, target: Player, currency: string, value: number): string?
		local adapter = Api.adapter()
		local before = adapter.get(target, currency)
		if not before or not adapter.set(target, currency, math.floor(value)) then
			error(`Could not set {currency} for {target.Name}`, 0)
		end
		return `{target.Name}: {currency} {before} -> {math.floor(value)}`
	end,
})

Api.registerCommand({
	name = "item",
	category = "data",
	desc = "Give a player an item",
	args = { { name = "player", type = "player" }, { name = "item", type = "choice", list = "item" } },
	guarded = false,
	run = function(_ctx: Context, target: Player, item: string): string?
		if not Api.adapter().giveItem(target, item) then
			error(`Could not give {item} to {target.Name}`, 0)
		end
		return `Gave {item} to {target.Name}`
	end,
})

Api.registerCommand({
	name = "data",
	category = "data",
	desc = "Show a player's saved values",
	args = { { name = "player", type = "player" } },
	guarded = false,
	run = function(_ctx: Context, target: Player): string?
		local parts: { string } = {}
		for key, value in Api.adapter().view(target) do
			table.insert(parts, `{key} {value}`)
		end
		table.sort(parts)
		return `{target.Name}: {if #parts > 0 then table.concat(parts, ", ") else "nothing to show"}`
	end,
})

Api.registerCommand({
	name = "resetdata",
	category = "data",
	desc = "Wipe a player's progress",
	args = { { name = "player", type = "player" } },
	run = function(_ctx: Context, target: Player): string?
		if not Api.adapter().reset(target) then
			error(`Could not reset {target.Name}`, 0)
		end
		return `Reset {target.Name}'s data`
	end,
})

return true

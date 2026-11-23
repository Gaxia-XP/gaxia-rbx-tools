--!strict
-- Events (ModuleScript, server) — AdminPanel
-- Server-wide timed events ("night", "lowgravity"...). An event is a start function that returns its
-- own cleanup. Add yours with Api.registerEvent.

local Host = require(script.Parent.Host)

export type Start = () -> () -> ()

local Events = {}

local starts: { [string]: Start } = {}
local running: { [string]: { cleanup: () -> (), token: number } } = {}
local nextToken = 0

--- Registers (or replaces) the event `name`.
function Events.register(name: string, start: Start): ()
	starts[string.lower(name)] = start
end

--- Event names, sorted, for pickers.
function Events.names(): { string }
	local names = {}
	for name in starts do
		table.insert(names, name)
	end
	table.sort(names)
	return names
end

--- Stops one running event. Returns false when it wasn't running.
function Events.stop(name: string): boolean
	local entry = running[name]
	if not entry then
		return false
	end
	running[name] = nil
	task.spawn(entry.cleanup)
	Host.push({ kind = "eventEnd", name = name })
	return true
end

--- Starts `name` for `seconds` (restarts it when already running). Returns false for an unknown name.
function Events.start(name: string, seconds: number): boolean
	local key = string.lower(name)
	local start = starts[key]
	if not start then
		return false
	end
	Events.stop(key)
	nextToken += 1
	local token = nextToken
	running[key] = { cleanup = start(), token = token }
	Host.push({ kind = "event", name = key, seconds = seconds }) -- players see a card with a timer
	task.delay(seconds, function()
		local entry = running[key]
		if entry and entry.token == token then
			Events.stop(key)
		end
	end)
	return true
end

--- Stops every running event. Returns how many.
function Events.stopAll(): number
	local count = 0
	for name in table.clone(running) do
		if Events.stop(name) then
			count += 1
		end
	end
	return count
end

return Events

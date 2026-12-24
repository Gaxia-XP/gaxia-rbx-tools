--!strict
-- Logs (ModuleScript, server) — AdminPanel
-- What staff did on this server, newest last, kept in memory (Settings.Limits.LogEntries).
-- Persist them yourself with Api.onLog.

local Settings = require(script.Parent.Parent.Settings)

export type Entry = {
	time: number, -- os.time()
	actor: string,
	actorId: number,
	command: string,
	args: string,
	ok: boolean,
	message: string,
}

local Logs = {}

local entries: { Entry } = {}
local listeners: { (Entry) -> () } = {}

--- Adds one entry and tells the listeners. Drops the oldest past the limit.
function Logs.add(entry: Entry): ()
	table.insert(entries, entry)
	if #entries > Settings.Limits.LogEntries then
		table.remove(entries, 1)
	end
	for _, listener in listeners do
		task.spawn(listener, entry)
	end
end

--- The last `count` entries, oldest first.
function Logs.recent(count: number): { Entry }
	return table.move(entries, math.max(1, #entries - count + 1), #entries, 1, {})
end

--- Calls `listener` for every new entry (save it to a DataStore, send it to a webhook...).
function Logs.onAdd(listener: (Entry) -> ()): ()
	table.insert(listeners, listener)
end

return Logs

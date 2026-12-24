--!strict
-- State (ModuleScript, client) — AdminPanel/Staff
-- What the staff UI knows: who you are, the commands you may run, the players online, your layout
-- and theme. All of it comes from the server; State.run is the only way a command is sent.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local shared = ReplicatedStorage:WaitForChild("AdminPanel")
local modules = script.Parent.Parent:WaitForChild("Shared")
local Args = require(modules:WaitForChild("Args"))
local runRemote = shared:WaitForChild("Run") :: RemoteFunction
local queryRemote = shared:WaitForChild("Query") :: RemoteFunction

export type Command = { name: string, category: string, desc: string, args: { Args.ArgSpec }, usage: string }
export type LogEntry = { time: number, actor: string, command: string, args: string, ok: boolean, message: string }
export type Hello = {
	name: string,
	role: string,
	roleColor: Color3,
	commands: { Command },
	choices: { [string]: { string } },
	players: { Args.PlayerInfo },
	layout: string,
	theme: string,
	panelKey: string,
	commandKey: string,
	credit: string?,
}

local State = {
	hello = (nil :: any) :: Hello,
	players = {} :: { Args.PlayerInfo },
	byName = {} :: { [string]: Command },
	-- what this staff member picked this session: layout and theme, and for the Cards layout the
	-- card colour, the window transparency and the key that opens the panel
	prefs = { layout = "Cards", theme = "Studs", color = "Blue", transparency = 0.5, panelKey = "" },
}

local listeners: { () -> () } = {}

local function query(what: string): any
	local ok, result = pcall(function()
		return queryRemote:InvokeServer(what)
	end)
	return if ok then result else nil
end

--- Shows a short card on this player's screen (drawn by the Player script).
function State.notice(text: string, level: string): ()
	local playerGui = Players.LocalPlayer:FindFirstChildOfClass("PlayerGui")
	local gui = if playerGui then playerGui:FindFirstChild("AdminPanelPlayer") else nil
	local event = if gui then gui:FindFirstChild("Notice") else nil
	if event and event:IsA("BindableEvent") then
		event:Fire(text, level)
	end
end

--- Calls `listener` whenever the player list was refreshed. Cleared by unlistenAll (a rebuild).
function State.listen(listener: () -> ()): ()
	table.insert(listeners, listener)
end

function State.unlistenAll(): ()
	table.clear(listeners)
end

--- Reloads the online players (and their roles) from the server. Yields.
function State.refreshPlayers(): ()
	local list = query("players")
	if type(list) == "table" then
		State.players = list
		for _, listener in listeners do
			task.spawn(listener)
		end
	end
end

--- Reloads the live pick lists (currencies, items, events...). Yields.
function State.refreshChoices(): ()
	local choices = query("choices")
	if type(choices) == "table" then
		State.hello.choices = choices
	end
end

--- The recent staff actions on this server, oldest first. Yields.
function State.logs(): { LogEntry }
	local list = query("logs")
	return if type(list) == "table" then list else {}
end

--- Sends one command to the server and shows its answer as a notice. Yields.
function State.run(name: string, tokens: { string }): (boolean, string)
	local ok, result = pcall(function()
		return runRemote:InvokeServer(name, tokens)
	end)
	local success = ok and type(result) == "table" and result.ok == true
	local message = if ok and type(result) == "table" then tostring(result.message) else "No answer from the server"
	State.notice(message, if success then "good" else "bad")
	if success then
		task.spawn(State.refreshPlayers) -- roles and the list may have changed
	end
	return success, message
end

--- Commands in `category` (nil = all) whose name contains `text` (nil = all), in server order.
function State.commandsIn(category: string?, text: string?): { Command }
	local out: { Command } = {}
	for _, def in State.hello.commands do
		if (not category or def.category == category) and (not text or text == "" or string.find(def.name, string.lower(text), 1, true)) then
			table.insert(out, def)
		end
	end
	return out
end

--- Category names in the order they first appear.
function State.categories(): { string }
	local seen: { [string]: boolean } = {}
	local out: { string } = {}
	for _, def in State.hello.commands do
		if not seen[def.category] then
			seen[def.category] = true
			table.insert(out, def.category)
		end
	end
	return out
end

--- Asks the server who you are. Returns false when you are not staff. Yields. Call once.
function State.init(): boolean
	local hello = query("hello")
	if type(hello) ~= "table" then
		return false
	end
	State.hello = hello
	State.players = hello.players
	State.prefs.layout = hello.layout
	State.prefs.theme = hello.theme
	State.prefs.panelKey = hello.panelKey
	for _, def in hello.commands do
		State.byName[def.name] = def
	end
	local pending = false
	local function changed(): ()
		if pending then
			return
		end
		pending = true
		task.delay(1, function()
			pending = false
			State.refreshPlayers()
		end)
	end
	Players.PlayerAdded:Connect(changed)
	Players.PlayerRemoving:Connect(changed)
	return true
end

return State

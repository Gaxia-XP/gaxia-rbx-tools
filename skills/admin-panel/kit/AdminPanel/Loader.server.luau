--!strict
-- Loader (Script, server) — AdminPanel
-- Boots the kit: remotes in ReplicatedStorage.AdminPanel, built-in and custom commands, the two
-- request handlers, and the client GUIs (each with the modules its script needs). The staff UI code is cloned only into
-- staff members' PlayerGui; other players never receive it.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

-- The clients find the kit by this name. A second one would leave them waiting on the wrong folder.
local SHARED = "AdminPanel"
local taken = ReplicatedStorage:FindFirstChild(SHARED)
if taken then
	error(`[AdminPanel] not started: ReplicatedStorage already has a {taken.ClassName} called "{SHARED}". Rename it, or remove the second copy of this kit.`, 0)
end

local Root = script.Parent
local Settings = require(Root.Settings)
local Host = require(Root.Core.Host)
local Logs = require(Root.Core.Logs)
local Permissions = require(Root.Core.Permissions)
local Polls = require(Root.Core.Polls)
local Registry = require(Root.Core.Registry)

local PLAYER_GUI = "AdminPanelPlayer"
local STAFF_GUI = "AdminPanelStaff"
local LIMITS = Settings.Limits

-- ── Shared folder and remotes ──────────────────────────────────────────

local shared = Instance.new("Folder")
shared.Name = SHARED
shared:SetAttribute("Theme", Settings.Theme)

local function remote(class: string, name: string): any
	local made = Instance.new(class)
	made.Name = name
	made.Parent = shared
	return made
end

local runRemote: RemoteFunction = remote("RemoteFunction", "Run")
local queryRemote: RemoteFunction = remote("RemoteFunction", "Query")
local pushRemote: RemoteEvent = remote("RemoteEvent", "Push")
local voteRemote: RemoteEvent = remote("RemoteEvent", "Vote")

shared.Parent = ReplicatedStorage

Host.bind(pushRemote)
Polls.bind(voteRemote)

-- ── Commands ────────────────────────────────────────────────────

for _, folder in { Root.Commands, Root.CustomCommands } do
	for _, module in folder:GetChildren() do
		if module:IsA("ModuleScript") then
			local ok, problem = pcall(function()
				return (require :: any)(module)
			end)
			if not ok then
				warn(`[AdminPanel] {folder.Name}.{module.Name} failed to load: {problem}`)
			end
		end
	end
end

-- ── Requests ────────────────────────────────────────────────────

-- token bucket per player: RequestsPerSecond refill, Burst capacity
local buckets: { [Player]: { tokens: number, at: number } } = {}

local function allow(player: Player): boolean
	local now = os.clock()
	local bucket = buckets[player]
	if not bucket then
		bucket = { tokens = LIMITS.Burst, at = now }
		buckets[player] = bucket
	end
	bucket.tokens = math.min(LIMITS.Burst, bucket.tokens + (now - bucket.at) * LIMITS.RequestsPerSecond)
	bucket.at = now
	if bucket.tokens < 1 then
		return false
	end
	bucket.tokens -= 1
	return true
end

local function playerList(): { { [string]: any } }
	local list = {}
	for _, player in Players:GetPlayers() do
		local role = Permissions.roleOf(player)
		table.insert(list, {
			userId = player.UserId,
			name = player.Name,
			displayName = player.DisplayName,
			role = if role then role.name else nil,
			roleColor = if role then role.color else nil,
		})
	end
	return list
end

-- Run(name, tokens): the only way a client runs a command. Staff check, then rate, then
-- Registry.execute validates everything else.
runRemote.OnServerInvoke = function(player: Player, name: unknown, tokens: unknown): { ok: boolean, message: string }
	if not Permissions.roleOf(player) then
		return { ok = false, message = "Staff only" }
	end
	if not allow(player) then
		return { ok = false, message = "Slow down" }
	end
	if type(name) ~= "string" or type(tokens) ~= "table" then
		return { ok = false, message = "Bad request" }
	end
	local ok, message = Registry.execute(player, name, tokens)
	return { ok = ok, message = message }
end

-- Query(what): read-only data for the staff UI.
queryRemote.OnServerInvoke = function(player: Player, what: unknown): any
	local role = Permissions.roleOf(player)
	if not role or not allow(player) then
		return nil
	end
	if what == "hello" then
		return {
			name = Settings.Name,
			role = role.name,
			roleColor = role.color,
			commands = Registry.visibleTo(player),
			choices = Registry.choiceValues(),
			players = playerList(),
			layout = Settings.Layout,
			theme = Settings.Theme,
			panelKey = Settings.PanelKey,
			commandKey = Settings.CommandKey,
			credit = Settings.Credit,
		}
	elseif what == "players" then
		return playerList()
	elseif what == "choices" then
		return Registry.choiceValues()
	elseif what == "logs" then
		return Logs.recent(60)
	end
	return nil
end

-- ── Client GUIs ─────────────────────────────────────────────────

local function give(player: Player, guiName: string, parts: { Instance }, order: number): ()
	local playerGui = player:FindFirstChildOfClass("PlayerGui") or player:WaitForChild("PlayerGui", 10)
	if not playerGui or playerGui:FindFirstChild(guiName) then
		return
	end
	local gui = Instance.new("ScreenGui")
	gui.Name = guiName
	gui.ResetOnSpawn = false
	gui.IgnoreGuiInset = true
	gui.DisplayOrder = order
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
	-- the script and the module folders it requires travel together, so `script.Parent.ui` is the
	-- same path here as in the AdminPanel.Client folder in Studio
	for _, part in parts do
		part:Clone().Parent = gui
	end
	gui.Parent = playerGui
end

local function refreshStaffGui(player: Player): ()
	local playerGui = player:FindFirstChildOfClass("PlayerGui")
	local old = if playerGui then playerGui:FindFirstChild(STAFF_GUI) else nil
	if old then
		old:Destroy()
	end
	if Permissions.roleOf(player) then
		give(player, STAFF_GUI, { Root.Client.ui, Root.Client.Shared, Root.Client.Staff }, 900)
	end
end

local function onPlayer(player: Player): ()
	give(player, PLAYER_GUI, { Root.Client.ui, Root.Client.Player }, 910)
	Permissions.load(player)
	refreshStaffGui(player)
end

Permissions.onChanged(function(player: Player)
	refreshStaffGui(player)
	local role = Permissions.roleOf(player)
	Host.notify(player, if role then `You are now {role.name}` else "Your staff role was removed", "info")
end)

Players.PlayerAdded:Connect(onPlayer)
for _, player in Players:GetPlayers() do
	task.spawn(onPlayer, player)
end

Players.PlayerRemoving:Connect(function(player: Player)
	Permissions.forget(player)
	buckets[player] = nil
end)

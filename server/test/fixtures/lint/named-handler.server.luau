-- A handler wired through a named local function, and a RemoteFunction set the same way.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Remotes = ReplicatedStorage:WaitForChild("Remotes")
local Equip = Remotes:WaitForChild("Equip") :: UnreliableRemoteEvent
local GetLevel = Remotes:WaitForChild("GetLevel") :: RemoteFunction

local Profiles: { [Player]: { Pets: { [string]: boolean }, Level: number } } = {}

local function onEquip(player: Player, petName: string)
	local data = Profiles[player]
	if data then
		data.Pets[petName] = true
	end
end

local function getLevel(player: Player): number
	local data = Profiles[player]
	return if data then data.Level else 0
end

Equip.OnServerEvent:Connect(onEquip)
GetLevel.OnServerInvoke = getLevel

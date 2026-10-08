-- R3: a client string is a key into the player's saved settings, with no allow-list.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ChangeSetting = ReplicatedStorage.Remotes.ChangeSetting

local Profiles: { [Player]: { Settings: { [string]: boolean } } } = {}

ChangeSetting.OnServerEvent:Connect(function(player, settingName, enabled)
	if typeof(settingName) ~= "string" or typeof(enabled) ~= "boolean" then
		return
	end
	local profile = Profiles[player]
	if not profile then
		return
	end
	profile.Settings[settingName] = enabled
end)

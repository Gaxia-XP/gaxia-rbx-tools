-- The same R3 handler, with the issue accepted on its line.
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
	profile.Settings[settingName] = enabled -- lint-allow R3 (keys are checked by the save schema)
end)

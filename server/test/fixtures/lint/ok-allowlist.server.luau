-- No issues: the key is looked up in an allow-list before it touches player data.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ChangeSetting = ReplicatedStorage.Remotes.ChangeSetting
local ALLOWED_SETTINGS = { Music = true, Shadows = true, Hints = true }

local Profiles: { [Player]: { Settings: { [string]: boolean } } } = {}

ChangeSetting.OnServerEvent:Connect(function(player, settingName, enabled)
	if not ALLOWED_SETTINGS[settingName] then
		return
	end
	if typeof(enabled) ~= "boolean" then
		return
	end
	local profile = Profiles[player]
	if not profile then
		return
	end
	profile.Settings[settingName] = enabled
end)

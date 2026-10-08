-- No issues: a typeof guard with an early return before the value is used.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local SetEmote = ReplicatedStorage.Remotes.SetEmote

SetEmote.OnServerEvent:Connect(function(player, emote)
	if typeof(emote) ~= "string" then
		return
	end
	if #emote > 30 then
		return
	end
	player:SetAttribute("Emote", emote)
end)

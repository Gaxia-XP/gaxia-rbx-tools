local ReplicatedStorage = game:GetService("ReplicatedStorage")
local remote = ReplicatedStorage:WaitForChild("Events"):WaitForChild("Buy")
remote.OnServerEvent:Connect(function(player: Player, itemName: unknown)
	if type(itemName) ~= "string" or #itemName > 40 then
		return
	end
	print(player.Name, "wants", itemName)
end)

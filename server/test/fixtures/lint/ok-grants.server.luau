-- No issues: handlers that only look like grants (task.spawn, AddTag), and
-- per-player limits kept in the player's data or in an attribute, and a bank
-- transfer between two of the player's own fields.
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Remotes = ReplicatedStorage.Remotes
local Profiles: { [Player]: any } = {}
local DAY = 86400

Remotes.ReadyUp.OnServerEvent:Connect(function(player)
	player:SetAttribute("Ready", true)
	task.spawn(function()
		print(player.Name, "is ready")
	end)
end)

Remotes.Afk.OnServerEvent:Connect(function(player)
	CollectionService:AddTag(player, "Afk")
	player:AddTag("Resting")
end)

-- the last claim time lives in the player's profile
Remotes.Daily.OnServerEvent:Connect(function(player)
	local data = Profiles[player]
	if not data then
		return
	end
	local now = os.time()
	if now - data.LastDaily < DAY then
		return
	end
	data.LastDaily = now
	data.Coins += 100
end)

-- the cooldown is an attribute read into a local
Remotes.Dash.OnServerEvent:Connect(function(player)
	local last = player:GetAttribute("LastDash") or 0
	if os.clock() - last < 2 then
		return
	end
	player:SetAttribute("LastDash", os.clock())
	local trail = Instance.new("Part")
	trail.Anchored = true
	trail.Parent = workspace
end)

-- moving coins between the bank and the wallet grants nothing
Remotes.Withdraw.OnServerEvent:Connect(function(player, amount)
	if typeof(amount) ~= "number" or amount ~= amount or amount < 1 or amount > 1000000 then
		return
	end
	local data = Profiles[player]
	if not data or data.Bank < amount then
		return
	end
	data.Bank -= amount
	data.Coins += amount
end)
